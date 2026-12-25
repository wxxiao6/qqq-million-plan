import { beijingTodayISO } from "@/lib/format";
import { resolveHoldingNumbers } from "@/lib/holding-input";
import { portfolioSnapshotStatement } from "../market/nav-d1";
import { resolveNamedPlatform } from "../platforms/named";
import type { Account, Exposure, PositionStatus } from "./index";
import type { D1Statement, ReconcileD1 } from "./reconcile-d1";

export type PositionInput = { id?: number; account: Account; platformKey?: string | null; exposure?: Exposure; symbol: string; shares?: number | null;
  cost?: number | null; unitCost?: number | null; status: PositionStatus; note?: string };
type Result = { ok: true } | { ok: false; error: string };
type Existing = { status: PositionStatus; dca_plan_id: number | null; account: string; platform_key?: string | null; user_id?: string | null; symbol: string; exposure: Exposure; fingerprint: string };
const ROW_SIGNATURE = `SELECT json_array(id,account,platform_key,user_id,exposure,symbol,shares,cost,status,note,recorded_on,updated_at,dca_plan_id) FROM positions WHERE id=?`;

function duplicateMessage(rows: Array<{ status: string }>): string | null {
  if (!rows.length) return null;
  if (rows.some((row) => row.status === "settled")) return "该购买平台已有此基金的持仓，请在持仓管理中编辑已有持仓";
  return "该购买平台已有此基金的待确认申购，请在持仓管理中处理原有记录";
}

export async function savePositionD1(db: ReconcileD1, input: PositionInput, userId?: string): Promise<Result> {
  if (!["alipay", "gf_direct", "cmb", "jd", "other"].includes(input.account)) return { ok: false, error: "账户不合法" };
  const destination = await resolveNamedPlatform(db, userId, input.account, input.platformKey);
  if (!destination.ok) return destination;
  const exposure = input.exposure ?? "nasdaq";
  if (destination.platformKey && !["nasdaq", "fund"].includes(exposure)) return { ok: false, error: "自定义购买平台仅适用于基金持仓" };
  if (!["nasdaq", "fund", "gold", "crypto"].includes(exposure)) return { ok: false, error: "敞口不合法" };
  const symbol = input.symbol.trim();
  if (!symbol) return { ok: false, error: "基金代码不能为空" };
  if (!["settled", "pending"].includes(input.status)) return { ok: false, error: "状态不合法" };
  if (input.status === "pending") return { ok: false, error: "请使用“补录待确认申购”录入扣款" };
  const amounts = resolveHoldingNumbers(input);
  if (!amounts.ok) return amounts;
  const id = input.id ?? -1;
  const bind = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).bind(...args);
  const [existingRows, duplicates] = await db.batch([
    bind(`SELECT status,dca_plan_id,account,platform_key,user_id,symbol,exposure,(${ROW_SIGNATURE}) AS fingerprint FROM positions WHERE id=?`, id, id),
    bind("SELECT status FROM positions WHERE exposure IN ('nasdaq','fund') AND COALESCE(platform_key,account)=? AND symbol=? AND dca_plan_id IS NULL AND status IN ('pending','settled')", destination.effectiveKey, symbol),
  ]);
  const existing = existingRows.results[0] as Existing | undefined;
  if (input.id && !existing) return { ok: false, error: "找不到持仓" };
  if (existing && (existing.status !== "settled" || existing.dca_plan_id != null)) return { ok: false, error: "请使用待确认处理操作；定投持仓不可在此改写" };
  if (existing && (existing.platform_key || destination.platformKey) &&
      ((existing.platform_key ?? null) !== destination.platformKey || existing.user_id !== userId)) {
    return { ok: false, error: "已有持仓的购买平台不可更改" };
  }
  const keyChanged = !existing || (existing.platform_key ?? existing.account) !== destination.effectiveKey || existing.symbol !== symbol || existing.exposure !== exposure;
  if ((exposure === "nasdaq" || exposure === "fund") && keyChanged) {
    const message = duplicateMessage(duplicates.results as Array<{ status: string }>);
    if (message) return { ok: false, error: message };
  }
  const guard = bind(`INSERT INTO app_kv(key,value) SELECT '__position_guard__',NULL WHERE
    (?=1 AND (${ROW_SIGNATURE}) IS NOT ?) OR (?=1 AND EXISTS (SELECT 1 FROM positions
      WHERE exposure IN ('nasdaq','fund') AND COALESCE(platform_key,account)=? AND symbol=? AND dca_plan_id IS NULL AND status IN ('pending','settled')))`,
  existing ? 1 : 0, id, existing?.fingerprint ?? null, (exposure === "nasdaq" || exposure === "fund") && keyChanged ? 1 : 0, destination.effectiveKey, symbol);
  const now = new Date().toISOString();
  const write = existing
    ? bind(`UPDATE positions SET account=?,exposure=?,symbol=?,shares=?,cost=?,status=?,note=?,updated_at=? WHERE id=?`,
      input.account, exposure, symbol, amounts.shares, amounts.cost, input.status, input.note?.trim() || null, now, id)
    : bind(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,updated_at,platform_key,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      input.account, exposure, symbol, amounts.shares, amounts.cost, input.status, input.note?.trim() || null, beijingTodayISO(), now, destination.platformKey, destination.platformKey ? userId ?? null : null);
  try {
    await db.batch([guard, write, portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement]);
    return { ok: true };
  } catch { return { ok: false, error: "保存持仓失败，请刷新后重试" }; }
}

export async function deletePositionD1(db: ReconcileD1, id: number): Promise<Result> {
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "找不到持仓" };
  const [rows] = await db.batch([db.prepare(`SELECT status,dca_plan_id,(${ROW_SIGNATURE}) AS fingerprint FROM positions WHERE id=?`).bind(id, id)]);
  const row = rows.results[0] as Pick<Existing, "status" | "dca_plan_id" | "fingerprint"> | undefined;
  if (!row) return { ok: false, error: "找不到持仓" };
  if (row.status === "pending" || row.dca_plan_id != null) return { ok: false, error: "待确认申购请标记失败或撤单；定投持仓不可直接删除" };
  try {
    await db.batch([
      db.prepare(`INSERT INTO app_kv(key,value) SELECT '__position_delete_guard__',NULL WHERE (${ROW_SIGNATURE}) IS NOT ?`).bind(id, row.fingerprint),
      db.prepare("DELETE FROM positions WHERE id=?").bind(id),
      portfolioSnapshotStatement(db, beijingTodayISO()) as D1Statement,
    ]);
    return { ok: true };
  } catch { return { ok: false, error: "删除持仓失败，请刷新后重试" }; }
}
