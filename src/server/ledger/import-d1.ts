import { PLATFORM_ORDER } from "@/components/labels";
import { readDelimitedText } from "@/lib/delimited-text";
import { findNamedPlatform } from "@/lib/named-platform";
import { listNamedPlatforms } from "../platforms/named";
import { roundMoney } from "@/lib/decimal";
import { beijingTodayISO, isISODate } from "@/lib/format";
import { portfolioSnapshotStatement } from "../market/nav-d1";
import { autoEstimateStatement, type D1Statement, type ReconcileD1 } from "./reconcile-d1";

type Result = { ok: true } | { ok: false; error: string };
type Holding = { account: string; symbol: string; status: string; dca_plan_id: number | null };
const parse = (csv: string) => csv.trim().split(/\r?\n/).map((line) => line.split(",").map((cell) => cell.trim())).filter((row) => row.some(Boolean));

export async function importPositionsCsvD1(db: ReconcileD1, csv: string, userId?: string, defaultPlatform = ""): Promise<Result> {
  let rows: string[][];
  try {
    rows = readDelimitedText(csv, ",", Number.MAX_SAFE_INTEGER).map(({ cells }) => cells);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "无法读取 CSV" };
  }
  if (!rows.length) return { ok: false, error: "CSV 为空" };
  const data = rows.slice(/^(?:account|购买平台|购买账户|平台|账户)$/i.test(rows[0][0] ?? "") ? 1 : 0);
  const [existing] = await db.batch([db.prepare("SELECT COALESCE(platform_key,account) AS account,symbol,status,dca_plan_id FROM positions WHERE exposure IN ('nasdaq','fund') AND dca_plan_id IS NULL AND status IN ('pending','settled')").bind()]);
  const holdings = existing.results as Holding[];
  const named = userId ? await listNamedPlatforms(db, userId) : [];
  const statements: D1Statement[] = [];
  const now = new Date().toISOString(), today = beijingTodayISO();
  for (const [rawAccount, symbol, sharesRaw, costRaw, statusRaw] of data) {
    const destination = rawAccount || defaultPlatform;
    const platform = findNamedPlatform(destination, named);
    const account = platform ? "other" : PLATFORM_ORDER.find((item) => item === destination);
    if (!account) return { ok: false, error: `购买平台未识别：${destination || "未填写"}` };
    const key = platform?.key ?? account;
    if (!symbol) return { ok: false, error: "基金代码不能为空" };
    const shares = Number(sharesRaw), cost = Number(costRaw), status = statusRaw || "settled";
    if (!Number.isFinite(shares) || shares <= 0) return { ok: false, error: "份额不合法" };
    if (!Number.isFinite(cost) || cost < 0) return { ok: false, error: "成本不合法" };
    if (!["settled", "pending"].includes(status)) return { ok: false, error: "状态不合法" };
    const duplicates = holdings.filter((item) => item.account === key && item.symbol === symbol);
    if (duplicates.length) {
      const message = duplicates.some((item) => item.status === "settled" && item.dca_plan_id == null)
        ? "该购买平台已有此基金的持仓，请在持仓管理中编辑已有持仓"
        : "该购买平台已有此基金的在途申购，请在持仓管理中处理原有记录";
      return { ok: false, error: `${symbol}：${message}` };
    }
    holdings.push({ account: key, symbol, status, dca_plan_id: null });
    statements.push(db.prepare(`INSERT INTO app_kv(key,value) SELECT '__csv_guard__',NULL WHERE EXISTS
      (SELECT 1 FROM positions WHERE exposure IN ('nasdaq','fund') AND COALESCE(platform_key,account)=? AND symbol=? AND dca_plan_id IS NULL AND status IN ('pending','settled'))`).bind(key, symbol));
    statements.push(db.prepare(`INSERT INTO positions (account,exposure,symbol,shares,cost,status,note,recorded_on,updated_at,platform_key,user_id)
      VALUES (?, 'nasdaq', ?, ?, ?, ?, NULL, ?, ?, ?, ?)`).bind(
      account, symbol, shares, roundMoney(cost), status, today, now, platform?.key ?? null, platform ? userId ?? null : null));
  }
  statements.push(portfolioSnapshotStatement(db, today) as D1Statement);
  try { await db.batch(statements); return { ok: true }; }
  catch { return { ok: false, error: "导入失败，请刷新后重试" }; }
}

export async function importNavCsvD1(db: ReconcileD1, csv: string): Promise<Result> {
  const rows = parse(csv);
  if (!rows.length) return { ok: false, error: "CSV 为空" };
  const statements: D1Statement[] = [];
  const now = new Date();
  const symbols = new Set<string>();
  for (const [symbol, asOf, navRaw, currency, shareClass] of rows.slice(/symbol|代码/i.test(rows[0][0] ?? "") ? 1 : 0)) {
    if (!symbol) return { ok: false, error: "基金代码不能为空" };
    if (!isISODate(asOf) || asOf > beijingTodayISO(now)) return { ok: false, error: `日期不合法：${asOf}` };
    if (currency || shareClass) statements.push(db.prepare(`INSERT INTO app_kv(key,value)
      SELECT '__nav_identity_guard__',NULL WHERE NOT EXISTS (
        SELECT 1 FROM nasdaq_funds WHERE code=? AND (? IS NULL OR currency=?) AND (? IS NULL OR share_class=?))`)
      .bind(symbol, currency || null, currency || null, shareClass || null, shareClass || null));
    symbols.add(symbol);
    const nav = Number(navRaw);
    if (!Number.isFinite(nav) || nav <= 0) return { ok: false, error: "净值不合法" };
    statements.push(db.prepare(`INSERT INTO nav_snapshots (symbol,as_of,nav,source,received_at) VALUES (?, ?, ?, 'manual', ?)
      ON CONFLICT(symbol,as_of) DO UPDATE SET nav=excluded.nav,source='manual',received_at=excluded.received_at`).bind(symbol, asOf, nav, now.toISOString()));
  }
  for (const symbol of symbols) statements.push(autoEstimateStatement(db, symbol, beijingTodayISO(now), now.toISOString()));
  statements.push(portfolioSnapshotStatement(db, beijingTodayISO(now)) as D1Statement);
  try { await db.batch(statements); return { ok: true }; }
  catch { return { ok: false, error: "导入失败，请刷新后重试" }; }
}
