import { closuresSql } from "./revision-storage";
import {
  DCA_BULK_CHUNK, dcaBulkDestination, normalizeDcaBulkDraft, readDcaBulkSource,
  type DcaBulkOutcome, type DcaBulkRow, type DcaBulkSelection, type DcaBulkSource,
} from "@/lib/dca-bulk";
import { dcaFrequencyLabel } from "@/lib/dca";
import { validateDcaCreation } from "@/lib/dca-creation";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import { listNamedPlatforms } from "../platforms/named";
import { createDcaPlanD1 } from "./create-d1";

type CreationInput = Extract<ReturnType<typeof normalizeDcaBulkDraft>, { input: unknown }>["input"];
type ReviewedRow = { row: DcaBulkRow; closedDays?: string[]; input?: CreationInput };
type Fund = { symbol: string; share_class: string; name: string; direct: string; agency: string };
type Identity = { symbol: string; account: string | null };

function planKey(symbol: string, account: string | null) { return JSON.stringify([symbol, account]); }

async function reviewDcaBulk(db: ReconcileD1, source: DcaBulkSource, today: string, userId?: string): Promise<ReviewedRow[]> {
  const drafts = readDcaBulkSource(source);
  const [query, platforms] = await Promise.all([db.batch([
    db.prepare(`SELECT f.code AS symbol,f.share_class,f.name,
      ${closuresSql("f.code","f.share_class","'direct'")} AS direct, ${closuresSql("f.code","f.share_class","'agency'")} AS agency
      FROM nasdaq_funds f WHERE f.currency='CNY' AND f.market_type='otc'`).bind(),
    db.prepare("SELECT symbol,COALESCE(platform_key,account) AS account FROM dca_plans WHERE exposure='nasdaq' AND ended_at IS NULL").bind(),
  ]), userId ? listNamedPlatforms(db, userId) : []]);
  const [catalog, plans] = query;
  const funds = new Map((catalog.results as Fund[]).map((fund) => [fund.symbol, fund]));
  const existing = new Set((plans.results as Identity[]).map(({ symbol, account }) => planKey(symbol, account)));
  const seen = new Set<string>();
  return drafts.map((draft) => {
    const { symbol, account: rawAccount } = draft.cells;
    const destination = dcaBulkDestination(rawAccount || source.defaultAccount, platforms);
    const fund = funds.get(symbol);
    const identity = { line: draft.line, symbol, account: destination?.platformKey ?? destination?.account ?? (rawAccount || source.defaultAccount), label: fund?.name, platformName: destination?.platformName };
    const closedDays = JSON.parse((destination?.account === "gf_direct" ? fund?.direct : fund?.agency) ?? "[]");
    const normalized = normalizeDcaBulkDraft(draft, source.defaultAccount, fund?.share_class ?? "A", today, platforms, closedDays);
    if (!normalized.input) return { row: { ...identity, state: "invalid", reason: normalized.error } };
    if (!fund) return { row: { ...identity, state: "invalid", reason: "请选择支持定投的人民币场外基金代码" } };
    const { input, preview } = normalized;
    const details = { ...identity, amount: input.amount, startDate: input.startDate,
      frequency: dcaFrequencyLabel(input.frequency, input.weekday ?? null, input.monthDay ?? null),
      firstDate: preview.firstDate, nextDate: preview.nextDate };
    const key = planKey(input.symbol, input.platformKey ?? input.account);
    if (existing.has(key)) return { row: { ...details, state: "skipped", reason: "该平台已有进行中或暂停的同基金计划" } };
    if (seen.has(key)) return { row: { ...details, state: "skipped", reason: "与本次表格中的计划重复" } };
    seen.add(key);
    return { input, closedDays, row: {
      ...details, state: "ready", receipt: { count: preview.count, total: preview.total, through: today },
      historicalCount: preview.historicalCount, requiresConfirmation: input.creationMode === "history",
    } };
  });
}

export async function previewDcaBulk(db: ReconcileD1, source: DcaBulkSource, today: string, userId?: string) {
  return { today, rows: (await reviewDcaBulk(db, source, today, userId)).map(({ row }) => row) };
}

export async function commitDcaBulk(db: ReconcileD1, source: DcaBulkSource, selections: DcaBulkSelection[], previewedOn: string, today: string, userId?: string): Promise<DcaBulkOutcome[]> {
  if (!Array.isArray(selections) || !selections.length || selections.length > DCA_BULK_CHUNK ||
      selections.some((selection) => !selection || !Number.isSafeInteger(selection.line) || selection.line < 2) ||
      new Set(selections.map(({ line }) => line)).size !== selections.length) throw new Error("选择的计划行无效，请重新预览");
  if (previewedOn !== today) throw new Error("日期已更新，请重新预览计划及补录范围");
  const review = new Map((await reviewDcaBulk(db, source, today, userId)).map((entry) => [entry.row.line, entry]));
  return Promise.all(selections.map(async ({ line, confirmedBackfill }): Promise<DcaBulkOutcome> => {
    const entry = review.get(line);
    if (!entry) return { line, state: "failed", reason: "找不到表格中的计划，请重新预览" };
    if (!entry.input) return { line, state: entry.row.state === "skipped" ? "skipped" : "failed", reason: entry.row.reason };
    const { input, row } = entry;
    const receipt = row.receipt!;
    const creationError = validateDcaCreation({ ...input, confirmedBackfill }, today, entry.closedDays);
    if (creationError) return { line, state: "failed", reason: creationError };
    if (row.requiresConfirmation && (!confirmedBackfill || confirmedBackfill.count !== receipt.count ||
        confirmedBackfill.total !== receipt.total || confirmedBackfill.through !== receipt.through)) {
      return { line, state: "failed", reason: "请核对并确认这项计划的补录范围" };
    }
    try {
      const result = await createDcaPlanD1(db, input, today, userId);
      if (result.ok) return { line, state: "created" };
      const [duplicates] = await db.batch([db.prepare(
        "SELECT 1 FROM dca_plans WHERE exposure='nasdaq' AND symbol=? AND COALESCE(platform_key,account)=? AND ended_at IS NULL LIMIT 1",
      ).bind(input.symbol, input.platformKey ?? input.account)]);
      if (duplicates.results.length) return { line, state: "skipped", reason: "该平台的计划已存在" };
      return { line, state: "failed", reason: result.error };
    } catch {
      return { line, state: "failed", reason: "暂时无法核实这项计划的保存结果，请重试剩余计划" };
    }
  }));
}
