import { DCA_ACCOUNT_LABELS, DCA_FREQUENCY_LABELS, WEEKDAY_LABELS } from "@/components/labels";
import { DCA_AGENCY_ACCOUNTS, DCA_DIRECT_ACCOUNTS, DCA_FREQUENCIES, validateDcaInput, type DcaAccount, type DcaFrequency, type DcaInput } from "./dca";
import { previewDcaCreation, type DcaCreationMode } from "./dca-creation";
import { readDelimitedText } from "./delimited-text";
import { findNamedPlatform, isNamedPlatformKey, type NamedPlatform } from "./named-platform";
import { isISODate } from "./format";

export const MAX_DCA_BULK_ROWS = 100;
export const MAX_DCA_BULK_TEXT = 64_000;
export const DCA_BULK_CHUNK = 8;

const COLUMNS = {
  account: "购买平台", symbol: "基金代码", amount: "每期金额", frequency: "频率",
  period: "周期日", startDate: "起始日期", mode: "补录方式", cutoff: "受理时段",
  feeKind: "手续费类型", feeValue: "手续费", note: "备注", appliedAt: "首期申请时间", tDate: "平台申购归属日",
} as const;
type Field = keyof typeof COLUMNS;
const FIELDS = Object.keys(COLUMNS) as Field[];
const REQUIRED: Field[] = ["symbol", "amount", "frequency", "startDate"];
export const DCA_BULK_TEMPLATE = Object.values(COLUMNS).join(",");
export const DCA_BULK_ACCOUNTS = [...DCA_AGENCY_ACCOUNTS, ...DCA_DIRECT_ACCOUNTS];

export type DcaBulkSource = { text: string; defaultAccount: string };
export type BackfillReceipt = { count: number; total: number; through: string };
export type DcaBulkSelection = { line: number; confirmedBackfill?: BackfillReceipt };
export type DcaBulkRow = {
  line: number; symbol: string; account: string; label?: string; platformName?: string;
  state: "ready" | "skipped" | "invalid"; reason?: string;
  amount?: number; frequency?: string; startDate?: string;
  firstDate?: string; nextDate?: string; receipt?: BackfillReceipt;
  historicalCount?: number; requiresConfirmation?: boolean;
};
export type DcaBulkOutcome = { line: number; state: "created" | "skipped" | "failed"; reason?: string };
export type DcaBulkDraft = { line: number; cells: Record<Field, string>; error?: string };

export function readDcaBulkSource(source: DcaBulkSource): DcaBulkDraft[] {
  if (!source || typeof source.text !== "string" || source.text.length > MAX_DCA_BULK_TEXT) throw new Error("表格内容为空或超出大小限制");
  if (typeof source.defaultAccount !== "string" || (source.defaultAccount !== "" && !isNamedPlatformKey(source.defaultAccount) && !DCA_BULK_ACCOUNTS.includes(source.defaultAccount as DcaAccount))) {
    throw new Error("请选择有效的默认购买平台");
  }
  const headerLine = source.text.replace(/^\uFEFF/, "").split(/\r\n?|\n/).find((line) => line.trim());
  const [header, ...body] = readDelimitedText(source.text, headerLine?.includes("\t") ? "\t" : ",", MAX_DCA_BULK_ROWS + 1);
  if (!header || !body.length) throw new Error("请使用模板表头，并填写至少一项定投计划");
  const columns = header.cells.map((column) => FIELDS.find((field) => column === COLUMNS[field]));
  if (columns.includes(undefined) || new Set(columns).size !== columns.length || !REQUIRED.every((field) => columns.includes(field))) {
    throw new Error("表头与模板不匹配，请保留基金代码、每期金额、频率、起始日期等列名");
  }
  if (!columns.includes("account") && !source.defaultAccount) throw new Error("请填写购买平台列，或先选择默认平台");
  return body.map(({ line, cells }) => ({
    line,
    cells: Object.fromEntries(FIELDS.map((field) => [field, cells[columns.indexOf(field)] ?? ""])) as DcaBulkDraft["cells"],
    ...(cells.length > header.cells.length && { error: "数据列多于表头，请检查逗号或制表符" }),
  }));
}

export function dcaBulkAccount(value: string): DcaAccount | undefined {
  return DCA_BULK_ACCOUNTS.find((account) => value === account || value === DCA_ACCOUNT_LABELS[account] ||
    (account === "cmb" && value === "招商银行") || (account === "gf_direct" && value === "基金公司直销"));
}

export function dcaBulkDestination(value: string, platforms: readonly NamedPlatform[] = []) {
  const account = dcaBulkAccount(value);
  if (account) return { account, platformKey: undefined, platformName: undefined };
  const platform = findNamedPlatform(value, platforms);
  return platform ? { account: "other" as const, platformKey: platform.key, platformName: platform.name } : null;
}

export function normalizeDcaBulkDraft(draft: DcaBulkDraft, defaultAccount: string, shareClass: string, today: string, platforms?: readonly NamedPlatform[], closedDays?: string[]) {
  if (draft.error) return { error: draft.error };
  const cells = draft.cells;
  if (FIELDS.some((field) => cells[field].length > 160)) return { error: "字段超过 160 字" };
  const destination = dcaBulkDestination(cells.account || defaultAccount, platforms);
  if (!destination) return { error: "请选择有效的购买平台" };
  const { account, platformKey } = destination;
  if (!/^\d{6}$/.test(cells.symbol)) return { error: "基金代码须为六位数字，请保留前导零" };
  if (!/^\d+(\.\d{1,2})?$/.test(cells.amount)) return { error: "每期金额须为数字，最多两位小数" };
  if (!isISODate(cells.startDate)) return { error: "起始日期须为有效的 YYYY-MM-DD 日期" };
  const frequency = DCA_FREQUENCIES.find((value) => cells.frequency === value || cells.frequency === DCA_FREQUENCY_LABELS[value]);
  if (!frequency) return { error: "频率须为每日、每周、每两周或每月" };
  const [weekday] = Object.entries(WEEKDAY_LABELS).find(([, label]) => label === cells.period) ?? [];
  const period = weekday ? Number(weekday) : /^\d{1,2}$/.test(cells.period) ? Number(cells.period) : null;
  const weekly = frequency === "weekly" || frequency === "biweekly";
  if (cells.period && (frequency === "daily" || (frequency === "monthly" && weekday))) return { error: "周期日与频率不匹配" };
  const mode = cells.mode === "history" || cells.mode === "补录已有" ? "history"
    : !cells.mode || cells.mode === "now" || cells.mode === "从现在开始" ? "now" : null;
  if (!mode) return { error: "补录方式须为从现在开始或补录已有" };
  if (mode === "now" && cells.startDate < today) return { error: "过去的起始日期需选择「补录已有」" };
  if (mode === "history" && cells.startDate > today) return { error: "补录起始日期不能晚于今天" };
  const cutoff = !cells.cutoff || ["15:00 前", "15:00前", "before_15"].includes(cells.cutoff) ? "before_15"
    : ["15:00 起", "15:00 后", "15:00后", "after_15"].includes(cells.cutoff) ? "after_15" : null;
  if (!cutoff) return { error: "受理时段须为 15:00 前或 15:00 起" };
  const feeKind = !cells.feeKind ? null
    : ["费率", "rate"].includes(cells.feeKind) ? "rate" : ["固定金额", "fixed"].includes(cells.feeKind) ? "fixed" : undefined;
  if (feeKind === undefined || Boolean(feeKind) !== Boolean(cells.feeValue) || (cells.feeValue && !/^\d+(\.\d+)?$/.test(cells.feeValue))) {
    return { error: "手续费类型和值须同时填写，类型可为费率或固定金额" };
  }
  const input: DcaInput & { frequency: DcaFrequency; account: DcaAccount | "other"; creationMode: DcaCreationMode } = {
    account, ...(platformKey && { platformKey }), symbol: cells.symbol, shareClass, channelKind: account === "gf_direct" ? "direct" : "agency",
    amount: Number(cells.amount), frequency, startDate: cells.startDate, weekday: weekly ? period : null,
    monthDay: frequency === "monthly" ? period : null, cutoffPeriod: cutoff,
    appliedAt: cells.appliedAt.replace(" ", "T") || null, tDate: cells.tDate || null,
    feeKind, feeValue: feeKind ? Number(cells.feeValue) : null, note: cells.note || null, creationMode: mode,
  };
  const error = validateDcaInput(input);
  if (error) return { error };
  const preview = previewDcaCreation(input, today, closedDays);
  return preview.ok ? { input, preview } : { error: preview.error };
}
