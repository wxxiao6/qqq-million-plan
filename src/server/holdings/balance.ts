import { PLATFORM_ORDER } from "@/components/labels";
import { decimal, sumDecimal, sumMoney } from "@/lib/decimal";
import { beijingTodayISO, isISODate } from "@/lib/format";
import { fundDatabase } from "../funds/database";
import type { Account } from "../ledger";
import { resolveNamedPlatform } from "../platforms/named";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

export type HoldingBalanceInput = { account: string; platformKey?: string | null; symbol: string; asOf: string; shares: string; cost: string };
export type HoldingBalanceBaseline = {
  id: number; account: Account; platformKey?: string | null; symbol: string; asOf: string; shares: number; cost: number; createdAt: string;
};

const BASELINE_FIELDS = "id,account,platform_key AS platformKey,symbol,as_of AS asOf,shares,cost_cents/100.0 AS cost,created_at AS createdAt";
const LATEST_BASELINE = "SELECT id FROM latest_holding_balances WHERE user_id=? AND COALESCE(platform_key,account)=? AND symbol=?";
const FUND = "SELECT name FROM funds WHERE code=? AND currency='CNY' AND venue='otc'";
const LOTS = `SELECT p.id,p.status,p.shares,p.cost,COALESCE(p.cash_debited,p.cost) AS cashDebited,c.covered_on AS coveredOn,
    CASE WHEN p.auto_generated=1 OR p.t_nav IS NOT NULL THEN 1 ELSE 0 END AS estimated
  FROM fund_holding_coverage c JOIN positions p ON p.id=c.id
  WHERE c.user_id=? AND COALESCE(c.platform_key,c.account)=? AND c.symbol=? AND p.status IN ('settled','pending') ORDER BY p.id`;
const LOT_SIGNATURE = `SELECT json_group_array(json_array(id,status,shares,cost,cashDebited,coveredOn,estimated)) FROM (${LOTS})`;

type Lot = {
  id: number; status: "settled" | "pending"; shares: number | null;
  cost: number; cashDebited: number; coveredOn: string | null; estimated: number;
};

type Balance = { shares: number; cost: number };
export type HoldingBalancePreview = {
  input: HoldingBalanceInput;
  fundName: string;
  baseline: HoldingBalanceBaseline | null;
  before: Balance;
  after: Balance;
  covered: Balance & { count: number; estimatedCount: number };
  later: Balance & { count: number };
  undated: Balance & { count: number };
  pending: { count: number; cash: number };
  token: string;
};

class BalanceError extends Error {}

function validate(input: HoldingBalanceInput, now: Date) {
  if (!input || !PLATFORM_ORDER.some((key) => key === input.account)) throw new BalanceError("请选择购买平台。");
  if (typeof input.symbol !== "string" || !/^\d{6}$/.test(input.symbol)) throw new BalanceError("请输入六位基金份额代码。");
  if (typeof input.asOf !== "string" || !isISODate(input.asOf) || input.asOf > beijingTodayISO(now)) {
    throw new BalanceError("请选择有效的覆盖截止日，最晚为北京时间今天。");
  }
  if (typeof input.shares !== "string" || !/^\d{1,8}(\.\d{1,8})?$/.test(input.shares)) throw new BalanceError("份额最多支持 8 位整数和 8 位小数。");
  if (typeof input.cost !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(input.cost)) throw new BalanceError("总成本最多支持 12 位整数和 2 位小数。");
  const shares = decimal(input.shares);
  const cents = decimal(input.cost).times(100);
  if (shares.times(100_000_000).gt(Number.MAX_SAFE_INTEGER) || !decimal(shares.toNumber()).eq(shares)) throw new BalanceError("持有份额超出可精确保存的范围。");
  if (shares.isZero() && !cents.isZero()) throw new BalanceError("份额为 0 时，总成本也应为 0。");
  return { shares: shares.toNumber(), cents: cents.toNumber() };
}

function lotTotals(lots: Lot[]) {
  return { count: lots.length, shares: sumDecimal(lots.map((lot) => lot.shares ?? 0)), cost: sumMoney(lots.map((lot) => lot.cost)) };
}

async function readPreview(db: ReconcileD1, userId: string, input: HoldingBalanceInput, now: Date) {
  const { shares, cents } = validate(input, now);
  const destination = await resolveNamedPlatform(db, userId, input.account, input.platformKey);
  if (!destination.ok) throw new BalanceError(destination.error);
  const key = [userId, destination.effectiveKey, input.symbol] as const;
  const [fund, baselines, rows, signature] = await db.batch([
    db.prepare(FUND).bind(input.symbol),
    db.prepare(`SELECT ${BASELINE_FIELDS} FROM latest_holding_balances WHERE user_id=? AND COALESCE(platform_key,account)=? AND symbol=?`).bind(...key),
    db.prepare(LOTS).bind(...key),
    db.prepare(`SELECT (${LOT_SIGNATURE}) AS value`).bind(...key),
  ]);
  const identity = fund.results[0] as { name: string } | undefined;
  if (!identity) throw new BalanceError("仅可校准目录中已收录的人民币场外基金，请检查份额代码。");
  const baseline = (baselines.results[0] as HoldingBalanceBaseline | undefined) ?? null;
  if (baseline && input.asOf < baseline.asOf) throw new BalanceError(`当前基准已覆盖至 ${baseline.asOf}，请选择该日或更晚的日期。`);
  const lots = rows.results as Lot[];
  const settled = lots.filter(({ status }) => status === "settled");
  const pending = lots.filter(({ status }) => status === "pending");
  const covered = settled.filter(({ coveredOn }) => coveredOn && coveredOn <= input.asOf);
  const later = settled.filter(({ coveredOn }) => coveredOn && coveredOn > input.asOf);
  const undated = settled.filter(({ coveredOn }) => !coveredOn);
  const current = lotTotals(settled.filter(({ coveredOn }) => !baseline || !coveredOn || coveredOn > baseline.asOf));
  const coveredTotals = lotTotals(covered);
  const laterTotals = lotTotals(later);
  const undatedTotals = lotTotals(undated);
  const lotSignature = (signature.results[0] as { value: string }).value;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(
    JSON.stringify([key, input.asOf, shares, cents, baseline?.id ?? null, lotSignature]),
  ));
  const token = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const preview: HoldingBalancePreview = {
    input: { account: input.account, ...(destination.platformKey && { platformKey: destination.platformKey }), symbol: input.symbol, asOf: input.asOf, shares: input.shares, cost: input.cost },
    fundName: identity.name,
    baseline,
    before: { shares: sumDecimal([baseline?.shares ?? 0, current.shares]), cost: sumMoney([baseline?.cost ?? 0, current.cost]) },
    after: { shares: sumDecimal([shares, laterTotals.shares, undatedTotals.shares]), cost: sumMoney([cents / 100, laterTotals.cost, undatedTotals.cost]) },
    covered: { ...coveredTotals, estimatedCount: covered.filter(({ estimated }) => estimated).length },
    later: laterTotals,
    undated: undatedTotals,
    pending: { count: pending.length, cash: sumMoney(pending.map(({ cashDebited }) => cashDebited)) },
    token,
  };
  return { key, shares, cents, preview, lotSignature };
}

export async function previewHoldingBalance(db: ReconcileD1, userId: string, input: HoldingBalanceInput, now = new Date()) {
  try {
    return { ok: true as const, preview: (await readPreview(db, userId, input, now)).preview };
  } catch (error) {
    if (error instanceof BalanceError) return { ok: false as const, error: error.message };
    throw error;
  }
}

export async function confirmHoldingBalance(db: ReconcileD1, userId: string, input: HoldingBalanceInput, token: string, now = new Date()) {
  const stale = { ok: false as const, error: "持仓或基准已变化，请重新预览再保存。" };
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return stale;
  try {
    validate(input, now);
    const replay = db.prepare(`SELECT ${BASELINE_FIELDS} FROM holding_balance_baselines
      WHERE user_id=? AND preview_token=? AND account=? AND platform_key IS ? AND symbol=? AND as_of=? AND shares=? AND cost_cents=?`)
      .bind(userId, token, input.account, input.platformKey ?? null, input.symbol, input.asOf, Number(input.shares), decimal(input.cost).times(100).toNumber());
    const [previous] = await db.batch([replay]);
    if (previous.results[0]) return { ok: true as const, baseline: previous.results[0] as HoldingBalanceBaseline };
    const { key, shares, cents, preview, lotSignature } = await readPreview(db, userId, input, now);
    if (preview.token !== token) return stale;
    const active = preview.baseline;
    if (active?.asOf === input.asOf && active.shares === shares && active.cost === cents / 100) {
      return { ok: true as const, baseline: active };
    }
    // Compare the same scoped inputs in the insert itself. A reconciliation
    // arriving between preview and confirm cannot silently change coverage.
    const [saved, retried] = await db.batch([
      db.prepare(`INSERT INTO holding_balance_baselines (user_id,account,symbol,as_of,shares,cost_cents,created_at,preview_token,platform_key)
        SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (${FUND})
        AND (${LATEST_BASELINE}) IS ? AND (${LOT_SIGNATURE})=?
        ON CONFLICT(user_id,preview_token) DO NOTHING RETURNING ${BASELINE_FIELDS}`)
        .bind(userId, input.account, input.symbol, input.asOf, shares, cents, now.toISOString(), token, input.platformKey ?? null, input.symbol, ...key, active?.id ?? null, ...key, lotSignature),
      replay,
    ]);
    const baseline = (saved.results[0] ?? retried.results[0]) as HoldingBalanceBaseline | undefined;
    return baseline ? { ok: true as const, baseline } : stale;
  } catch (error) {
    if (error instanceof BalanceError) return { ok: false as const, error: error.message };
    throw error;
  }
}

/** Dated inputs for portfolio history. For a given cutoff, the highest id is the active revision. */
export async function readHoldingBalanceBaselines(db: ReconcileD1, userId: string) {
  const [rows] = await db.batch([db.prepare(`SELECT ${BASELINE_FIELDS} FROM holding_balance_baselines
    WHERE user_id=? ORDER BY as_of DESC,id DESC`).bind(userId)]);
  return rows.results as HoldingBalanceBaseline[];
}

export async function loadHoldingBalanceBaselines(userId: string) {
  return readHoldingBalanceBaselines(await fundDatabase(), userId);
}
