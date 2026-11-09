import { decimal, isMoneyAmount } from "@/lib/decimal";
import { roundDcaMoney } from "@/lib/dca";
import { investedTotalDeltaSql } from "@/lib/sql-money";
import { isISODate, beijingTodayISO } from "@/lib/format";
import { getDb } from "../db";
import { portfolioSnapshotStatement } from "../market/nav-d1";
import type { D1Statement, ReconcileD1 } from "./reconcile-d1";
import { parseCsv } from "./csv";

const HEADERS = ["account", "symbol", "execution_on", "cash_debited", "fee_amount", "shares", "t_date", "confirmed_on", "cutoff_period"] as const;
type Input = { account: string; symbol: string; executionOn: string; cash: number; fee: number; shares: number; tDate: string; confirmedOn: string; cutoff: string };
export type DcaImportSourceKind = "file" | "paste";
type Candidate = { id: number; account: string; symbol: string; execution_on: string; status: string; dca_plan_id: number; cost: number; cash_debited: number | null; fee_amount: number | null; shares: number | null; t_date: string | null; confirmed_on: string | null; updated_at: string; fingerprint: string };
type Line = { line: number; input: Input | null; result: "matched" | "duplicate" | "conflict" | "unmatched" | "error"; message: string; candidateId?: number; candidateUpdatedAt?: string; candidateFingerprint?: string; planId?: number; oldCost?: number };
export type DcaTransactionPreview = { rows: Line[]; counts: { total: number; matched: number; duplicate: number; conflict: number; unmatched: number; error: number } };
type Outcome = DcaTransactionPreview | { ok: false; error: string };

function parseInputs(csv: string): Array<{ line: number; input: Input | null; error?: string }> | { error: string } {
  let rows: string[][];
  try { rows = parseCsv(csv); } catch (error) { return { error: error instanceof Error ? error.message : "CSV 格式不合法" }; }
  if (!rows.length) return { error: "CSV 为空" };
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const indexes = HEADERS.map((name) => header.indexOf(name));
  if (indexes.some((index) => index < 0)) return { error: `请使用标准表头：${HEADERS.join(",")}` };
  const data = rows.slice(1);
  if (data.length > 500) return { error: "单次最多核对 500 行，请拆分文件" };
  return data.map((cells, index) => {
    const line = index + 2;
    const values = indexes.map((column) => cells[column]?.trim() ?? "");
    if (values.length !== HEADERS.length || cells.length !== header.length) return { line, input: null, error: "列数与表头不一致" };
    const [account, symbol, executionOn, cashRaw, feeRaw, sharesRaw, tDate, confirmedOn, cutoff] = values;
    const cash = Number(cashRaw), fee = Number(feeRaw), shares = Number(sharesRaw);
    if (!["alipay", "gf_direct", "cmb", "jd", "other"].includes(account)) return { line, input: null, error: "购买平台不合法" };
    if (!symbol) return { line, input: null, error: "基金代码不能为空" };
    if (![executionOn, tDate, confirmedOn].every(isISODate)) return { line, input: null, error: "申购日、T 日和确认日须为 YYYY-MM-DD" };
    if (!Number.isFinite(cash) || cash <= 0 || !Number.isFinite(fee) || fee < 0 || fee >= cash) return { line, input: null, error: "扣款金额须大于手续费，手续费不能为负数" };
    if (!isMoneyAmount(cash) || !isMoneyAmount(fee)) return { line, input: null, error: "扣款金额和手续费最多保留两位小数" };
    if (!Number.isFinite(shares) || shares <= 0) return { line, input: null, error: "确认份额须大于 0" };
    if (!(["before_15", "after_15"].includes(cutoff))) return { line, input: null, error: "受理时间须为 before_15 或 after_15" };
    if (tDate < executionOn || (cutoff === "after_15" && tDate <= executionOn) || confirmedOn < tDate) return { line, input: null, error: "申购、T 日和确认日顺序不合法" };
    return { line, input: { account, symbol, executionOn, cash, fee, shares, tDate, confirmedOn, cutoff } };
  });
}

function key(input: Input) { return `${input.account}\u0000${input.symbol}\u0000${input.executionOn}`; }
function sameAmount(a: number | null, b: number) { return a != null && Math.round(a * 100) === Math.round(b * 100); }
function settledDifferences(row: Candidate, input: Input) {
  const differences: string[] = [];
  if (!sameAmount(row.cash_debited ?? row.cost, input.cash)) differences.push("扣款金额");
  if (!sameAmount(row.fee_amount ?? 0, input.fee)) differences.push("手续费");
  if (row.shares == null || Math.abs(row.shares - input.shares) >= 0.00005) differences.push("确认份额");
  if (row.t_date !== input.tDate) differences.push("T 日");
  if (row.confirmed_on !== input.confirmedOn) differences.push("确认日期");
  return differences;
}

function classify(csv: string, candidates: Candidate[]): Outcome {
  const parsed = parseInputs(csv);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  const byKey = new Map<string, Candidate[]>();
  for (const item of candidates) {
    const itemKey = `${item.account}\u0000${item.symbol}\u0000${item.execution_on}`;
    const bucket = byKey.get(itemKey) ?? [];
    bucket.push(item);
    byKey.set(itemKey, bucket);
  }
  const usedCandidates = new Set<number>(), seenFiles = new Set<string>();
  const lines: Line[] = parsed.map(({ line, input, error }) => {
    if (error || !input) return { line, input, result: "error", message: error ?? "格式不合法" };
    const signature = [key(input), input.cash, input.fee, input.shares, input.tDate, input.confirmedOn].join("\u0000");
    if (seenFiles.has(signature)) return { line, input, result: "duplicate", message: "文件内重复行，已跳过" };
    seenFiles.add(signature);
    const matches = byKey.get(key(input)) ?? [];
    const settled = matches.filter((row) => row.status === "settled");
    if (settled.length) {
      const same = settled.some((row) => settledDifferences(row, input).length === 0);
      if (same) return { line, input, result: "duplicate", message: "平台流水已核对过，跳过" };
      const differences = [...new Set(settled.flatMap((row) => settledDifferences(row, input)))];
      return { line, input, result: "conflict", message: `本地已有同日记录；以下字段不一致：${differences.join("、")}。请核对平台流水` };
    }
    const pending = matches.filter((row) => row.status === "pending");
    if (pending.length > 1) return { line, input, result: "conflict", message: "同平台、基金和日期对应多条待确认计划，无法安全匹配" };
    if (!pending.length) return { line, input, result: "unmatched", message: "没有对应的待确认定投记录；本次不会新增或改写交易" };
    const candidate = pending[0];
    if (usedCandidates.has(candidate.id)) return { line, input, result: "conflict", message: "同一待确认记录已被文件中的另一行占用" };
    usedCandidates.add(candidate.id);
    return { line, input, result: "matched", message: `匹配待确认定投 #${candidate.dca_plan_id}，确认后更新本期实际扣款与份额`, candidateId: candidate.id, candidateUpdatedAt: candidate.updated_at, candidateFingerprint: candidate.fingerprint, planId: candidate.dca_plan_id, oldCost: candidate.cost };
  });
  return { rows: lines, counts: { total: lines.length, matched: lines.filter((row) => row.result === "matched").length, duplicate: lines.filter((row) => row.result === "duplicate").length, conflict: lines.filter((row) => row.result === "conflict").length, unmatched: lines.filter((row) => row.result === "unmatched").length, error: lines.filter((row) => row.result === "error").length } };
}

const POSITION_FINGERPRINT = "json_array(p.id,p.user_id,p.account,p.symbol,p.execution_on,p.status,p.dca_plan_id,p.dca_import_batch_id,p.cost,p.cash_debited,p.fee_amount,p.shares,p.t_date,p.confirmed_on,p.updated_at)";
const selectSql = `SELECT p.id,p.account,p.symbol,p.execution_on,p.status,p.dca_plan_id,p.cost,p.cash_debited,p.fee_amount,p.shares,p.t_date,p.confirmed_on,p.updated_at,${POSITION_FINGERPRINT} AS fingerprint
  FROM positions p JOIN dca_plans d ON d.id=p.dca_plan_id
  WHERE d.user_id=? AND p.user_id=d.user_id AND p.status IN ('pending','settled') AND p.exposure='nasdaq' AND p.execution_on IS NOT NULL`;

export async function previewDcaTransactionsD1(db: ReconcileD1, csv: string, userId: string): Promise<Outcome> {
  const [result] = await db.batch([db.prepare(selectSql).bind(userId)]);
  return classify(csv, result.results as Candidate[]);
}

export async function importDcaTransactionsD1(db: ReconcileD1, csv: string, userId: string, sourceKind: DcaImportSourceKind = "paste"): Promise<{ ok: true; updated: number; batchId: string } | { ok: false; error: string }> {
  const [result] = await db.batch([db.prepare(selectSql).bind(userId)]);
  const preview = classify(csv, result.results as Candidate[]);
  if ("ok" in preview) return preview;
  const rows = preview.rows.filter((row) => row.result === "matched" && row.input && row.candidateId && row.candidateUpdatedAt && row.candidateFingerprint && row.planId);
  if (!rows.length) return { ok: false, error: "没有可安全匹配的待确认定投记录" };
  const now = new Date().toISOString(), batchId = crypto.randomUUID(), statements: D1Statement[] = [];
  statements.push(db.prepare(`INSERT INTO dca_transaction_import_batches
    (id,user_id,source_kind,imported_at,total_rows,updated_rows,duplicate_rows,conflict_rows,unmatched_rows,error_rows)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(batchId, userId, sourceKind, now, preview.counts.total, rows.length,
    preview.counts.duplicate, preview.counts.conflict, preview.counts.unmatched, preview.counts.error));
  for (const row of rows) {
    const input = row.input!;
    statements.push(db.prepare(`INSERT INTO app_kv(key,value) SELECT '__dca_import_guard__',NULL WHERE NOT EXISTS (
      SELECT 1 FROM positions p JOIN dca_plans d ON d.id=p.dca_plan_id
      WHERE p.id=? AND p.user_id=? AND ${POSITION_FINGERPRINT}=? AND d.id=? AND d.user_id=?)`)
      .bind(row.candidateId!, userId, row.candidateFingerprint!, row.planId!, userId));
    statements.push(db.prepare(`UPDATE positions SET status='settled',shares=?,execution_on=?,cutoff_period=?,t_date=?,recorded_on=?,confirmed_on=?,cash_debited=?,fee_amount=?,cost=?,dca_import_batch_id=?,updated_at=?
      WHERE id=? AND user_id=? AND status='pending' AND updated_at=? AND account=? AND symbol=? AND execution_on=?
        AND EXISTS (SELECT 1 FROM dca_plans d WHERE d.id=positions.dca_plan_id AND d.id=? AND d.user_id=?)`)
      .bind(input.shares, input.executionOn, input.cutoff, input.tDate, input.tDate, input.confirmedOn, input.cash, input.fee, roundDcaMoney(decimal(input.cash).minus(input.fee).toNumber()), batchId, now, row.candidateId!, userId, row.candidateUpdatedAt!, input.account, input.symbol, input.executionOn, row.planId!, userId));
    const diff = roundDcaMoney(decimal(input.cash).minus(input.fee).minus(row.oldCost!).toNumber());
    if (diff !== 0) statements.push(db.prepare(`UPDATE dca_plans SET invested_total=MAX(0,${investedTotalDeltaSql(diff > 0 ? "add" : "subtract")}),updated_at=? WHERE id=? AND user_id=?
      AND EXISTS (SELECT 1 FROM positions p WHERE p.id=? AND p.status='settled' AND p.updated_at=? AND p.user_id=?)`)
      .bind(Math.abs(diff), now, row.planId!, userId, row.candidateId!, now, userId));
  }
  statements.push(portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement);
  try { await db.batch(statements); return { ok: true, updated: rows.length, batchId }; }
  catch { return { ok: false, error: "流水核对失败，记录可能已变化；请刷新后重新预览" }; }
}

export function previewDcaTransactions(csv: string, userId: string): Outcome {
  const rows = getDb().prepare(selectSql).all(userId) as Candidate[];
  return classify(csv, rows);
}

export function importDcaTransactions(csv: string, userId: string, sourceKind: DcaImportSourceKind = "paste"): { ok: true; updated: number; batchId: string } | { ok: false; error: string } {
  const db = getDb();
  try {
    const update = db.transaction(() => {
      const candidates = db.prepare(selectSql).all(userId) as Candidate[];
      const preview = classify(csv, candidates);
      if ("ok" in preview) throw new Error(preview.error);
      const rows = preview.rows.filter((row) => row.result === "matched" && row.input && row.candidateId && row.planId);
      if (!rows.length) throw new Error("没有可安全匹配的待确认定投记录");
      const now = new Date().toISOString(), batchId = crypto.randomUUID();
      db.prepare(`INSERT INTO dca_transaction_import_batches
        (id,user_id,source_kind,imported_at,total_rows,updated_rows,duplicate_rows,conflict_rows,unmatched_rows,error_rows)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(batchId, userId, sourceKind, now, preview.counts.total, rows.length,
        preview.counts.duplicate, preview.counts.conflict, preview.counts.unmatched, preview.counts.error);
      const updatePosition = db.prepare(`UPDATE positions SET status='settled',shares=?,execution_on=?,cutoff_period=?,t_date=?,recorded_on=?,confirmed_on=?,cash_debited=?,fee_amount=?,cost=?,dca_import_batch_id=?,updated_at=?
        WHERE id=? AND user_id=? AND status='pending'`);
      const updatePlanAdd = db.prepare(`UPDATE dca_plans SET invested_total=MAX(0,${investedTotalDeltaSql("add")}),updated_at=? WHERE id=? AND user_id=?`);
      const updatePlanSubtract = db.prepare(`UPDATE dca_plans SET invested_total=MAX(0,${investedTotalDeltaSql("subtract")}),updated_at=? WHERE id=? AND user_id=?`);
      for (const row of rows) {
        const input = row.input!;
        const result = updatePosition.run(input.shares, input.executionOn, input.cutoff, input.tDate, input.tDate, input.confirmedOn, input.cash, input.fee, roundDcaMoney(decimal(input.cash).minus(input.fee).toNumber()), batchId, now, row.candidateId!, userId);
        if (result.changes !== 1) throw new Error("记录已变化，请重新预览后再核对");
        const diff = roundDcaMoney(decimal(input.cash).minus(input.fee).minus(row.oldCost!).toNumber());
        if (diff > 0) updatePlanAdd.run(diff, now, row.planId!, userId);
        else if (diff < 0) updatePlanSubtract.run(Math.abs(diff), now, row.planId!, userId);
      }
      return { updated: rows.length, batchId };
    });
    const result = update.immediate();
    return { ok: true, ...result };
  } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "流水核对失败" }; }
}
