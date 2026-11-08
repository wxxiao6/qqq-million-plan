import { parseCsv } from "@/lib/csv";
import type { Account } from "@/server/ledger";

export const DCA_TRANSACTION_FIELDS = [
  "account", "symbol", "execution_on", "cash_debited", "fee_amount", "shares", "t_date", "confirmed_on", "cutoff_period",
] as const;
export type DcaTransactionField = (typeof DCA_TRANSACTION_FIELDS)[number];
export type DcaCsvColumnMapping = Partial<Record<DcaTransactionField, number>>;

export const DCA_TRANSACTION_FIELD_LABELS: Record<DcaTransactionField, string> = {
  account: "购买平台账户",
  symbol: "基金代码",
  execution_on: "申购日期",
  cash_debited: "实际扣款金额",
  fee_amount: "手续费",
  shares: "平台确认份额",
  t_date: "计价 T 日",
  confirmed_on: "份额确认日期",
  cutoff_period: "受理时段",
};

const DCA_CSV_MAPPING_STORAGE_KEY = "dca-csv-column-mappings-v1";

const HEADER_ALIASES: Record<DcaTransactionField, string[]> = {
  account: ["account", "购买账户代码"],
  symbol: ["symbol", "fund_code", "基金代码", "代码"],
  execution_on: ["execution_on", "申购日期", "申购日", "买入日期"],
  cash_debited: ["cash_debited", "实际扣款金额", "扣款金额"],
  fee_amount: ["fee_amount", "手续费"],
  shares: ["shares", "确认份额", "平台确认份额"],
  t_date: ["t_date", "计价T日", "T日"],
  confirmed_on: ["confirmed_on", "份额确认日期", "确认日期"],
  cutoff_period: ["cutoff_period", "受理时段"],
};

function headerKey(value: string) {
  return value.replace(/[\s_\-:：()（）]/g, "").toLocaleLowerCase("zh-CN");
}

export function dcaCsvHeadersSignature(headers: string[]) {
  return JSON.stringify(headers.map(headerKey));
}

export function isCompleteDcaCsvColumnMapping(headers: string[], mapping: DcaCsvColumnMapping, accountProvided = false) {
  const fields = DCA_TRANSACTION_FIELDS.filter((field) => !(accountProvided && field === "account"));
  const indexes = fields.map((field) => mapping[field]);
  return headers.length > 0 && indexes.every((index) => index != null && Number.isInteger(index) && index >= 0 && index < headers.length)
    && new Set(indexes).size === indexes.length;
}

type MappingProfileStorage = Pick<Storage, "getItem" | "setItem">;

/** Store column positions for a matching header row; never store CSV transaction rows. */
export function loadDcaCsvColumnMapping(headers: string[], storage: MappingProfileStorage | null): DcaCsvColumnMapping | null {
  if (!headers.length || !storage) return null;
  try {
    const profiles = JSON.parse(storage.getItem(DCA_CSV_MAPPING_STORAGE_KEY) ?? "{}");
    const mapping = profiles[dcaCsvHeadersSignature(headers)] as DcaCsvColumnMapping | undefined;
    return mapping && isCompleteDcaCsvColumnMapping(headers, mapping) ? mapping : null;
  } catch { return null; }
}

export function saveDcaCsvColumnMapping(headers: string[], mapping: DcaCsvColumnMapping, storage: MappingProfileStorage | null) {
  if (!storage || !isCompleteDcaCsvColumnMapping(headers, mapping)) return false;
  try {
    const profiles = JSON.parse(storage.getItem(DCA_CSV_MAPPING_STORAGE_KEY) ?? "{}");
    profiles[dcaCsvHeadersSignature(headers)] = Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field) => [field, mapping[field]]));
    storage.setItem(DCA_CSV_MAPPING_STORAGE_KEY, JSON.stringify(profiles));
    return true;
  } catch { return false; }
}

export function forgetDcaCsvColumnMapping(headers: string[], storage: MappingProfileStorage | null) {
  if (!headers.length || !storage) return;
  try {
    const profiles = JSON.parse(storage.getItem(DCA_CSV_MAPPING_STORAGE_KEY) ?? "{}");
    delete profiles[dcaCsvHeadersSignature(headers)];
    storage.setItem(DCA_CSV_MAPPING_STORAGE_KEY, JSON.stringify(profiles));
  } catch { /* Mapping memory is optional when browser storage is unavailable. */ }
}

/** Suggest mappings from known headers; callers must show them for confirmation before preview. */
export function suggestDcaCsvColumnMapping(headers: string[]): DcaCsvColumnMapping {
  const normalized = headers.map(headerKey);
  const result: DcaCsvColumnMapping = {};
  for (const field of DCA_TRANSACTION_FIELDS) {
    const aliases = new Set(HEADER_ALIASES[field].map(headerKey));
    const index = normalized.findIndex((header) => aliases.has(header));
    if (index >= 0) result[field] = index;
  }
  return result;
}

export function mapDcaTransactionCsv(csv: string, mapping: DcaCsvColumnMapping, accountOverride?: Account): { ok: true; csv: string } | { ok: false; error: string } {
  let rows: string[][];
  try { rows = parseCsv(csv); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : "CSV 格式不合法" }; }
  if (rows.length < 2) return { ok: false, error: "CSV 需要包含表头和至少一条流水" };
  if (rows.length - 1 > 500) return { ok: false, error: "单次最多核对 500 行，请拆分文件" };
  const mappedFields = DCA_TRANSACTION_FIELDS.filter((field) => !(accountOverride && field === "account"));
  const indexes = mappedFields.map((field) => mapping[field]);
  if (indexes.some((index) => index == null || !Number.isInteger(index) || index < 0 || index >= rows[0].length)) {
    return { ok: false, error: "请为每个必需字段选择对应列" };
  }
  if (new Set(indexes).size !== indexes.length) return { ok: false, error: "每个必需字段须对应不同的 CSV 列" };

  const quote = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const fieldIndexes = new Map(mappedFields.map((field, index) => [field, indexes[index]]));
  const normalized = [
    DCA_TRANSACTION_FIELDS.join(","),
    ...rows.slice(1).map((row) => DCA_TRANSACTION_FIELDS.map((field) => quote(field === "account" && accountOverride ? accountOverride : row[fieldIndexes.get(field)!] ?? "")).join(",")),
  ].join("\n");
  return { ok: true, csv: normalized };
}

/** Append already-normalized CSV batches without carrying source headers or storing them beyond the current import session. */
export function appendDcaTransactionCsv(current: string | null, next: string): { ok: true; csv: string; rows: number } | { ok: false; error: string } {
  let incoming: string[][];
  let existing: string[][] = [];
  try {
    incoming = parseCsv(next);
    if (current) existing = parseCsv(current);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "CSV 格式不合法" };
  }
  const canonicalHeader = DCA_TRANSACTION_FIELDS as readonly string[];
  const validHeader = (row: string[] | undefined) => row?.length === canonicalHeader.length && row.every((field, index) => field === canonicalHeader[index]);
  if (!validHeader(incoming[0]) || (current && !validHeader(existing[0]))) return { ok: false, error: "流水字段不完整，请重新检查列映射" };
  const existingRows = existing.slice(1);
  const incomingRows = incoming.slice(1);
  const count = existingRows.length + incomingRows.length;
  if (count === 0) return { ok: false, error: "文件中没有可加入的流水" };
  if (count > 500) return { ok: false, error: "本次最多核对 500 行，请分成多个批次" };
  const quote = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const dataRows = [...existingRows, ...incomingRows].map((row) => row.map(quote).join(","));
  return { ok: true, csv: [canonicalHeader.join(","), ...dataRows].join("\n"), rows: count };
}
