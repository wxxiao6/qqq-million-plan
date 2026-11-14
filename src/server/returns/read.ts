import { beijingTodayISO, shiftISO } from "@/lib/format";
import {
  buildHoldingReturnHistory, holdingReturnStart, type HistoryBaseline, type HistoryLot, type HistoryNav,
} from "@/lib/holding-return-history";
import { fundDatabase } from "@/server/funds/database";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

const NAV_HISTORY = `WITH symbols AS (
  SELECT p.symbol FROM positions p WHERE p.user_id=? AND p.exposure IN ('nasdaq','fund') AND p.status IN ('settled','pending')
  UNION
  SELECT b.symbol FROM holding_balance_baselines b WHERE b.user_id=?
), provider AS (
  SELECT h.code AS symbol,h.nav_date AS date,h.nav,
    ROW_NUMBER() OVER(PARTITION BY h.code,h.nav_date ORDER BY h.fetched_at DESC,h.source) AS priority
  FROM symbols s JOIN fund_nav_history h ON h.code=s.symbol
  WHERE h.nav_date BETWEEN ? AND ?
    AND NOT EXISTS(SELECT 1 FROM nav_snapshots n WHERE n.symbol=h.code AND n.as_of=h.nav_date)
)
SELECT n.symbol,n.as_of AS date,n.nav FROM symbols s JOIN nav_snapshots n ON n.symbol=s.symbol WHERE n.as_of BETWEEN ? AND ?
UNION ALL SELECT symbol,date,nav FROM provider WHERE priority=1`;

/** The same read-only SQLite/D1 snapshot feeds the overview and holdings filters. */
export async function readHoldingReturnHistory(db: ReconcileD1, userId: string, today: string) {
  const start = shiftISO(holdingReturnStart(today), -3);
  const [lots, baselines, navs] = await db.batch([
    db.prepare(`SELECT c.account,c.platform_key AS platformKey,p.symbol,p.exposure,p.status,p.shares,p.cost,COALESCE(p.cash_debited,p.cost) AS cashDebited,
      p.t_date AS tDate,c.covered_on AS coveredOn,CASE WHEN p.auto_generated=1 OR p.t_nav IS NOT NULL THEN 1 ELSE 0 END AS estimated
      FROM fund_holding_coverage c JOIN positions p ON p.id=c.id WHERE c.user_id=? AND p.status IN ('settled','pending')`).bind(userId),
    db.prepare(`SELECT b.id,b.account,b.platform_key AS platformKey,b.symbol,b.as_of AS asOf,b.shares,CASE WHEN f.is_nasdaq=1 THEN 'nasdaq' ELSE 'fund' END AS exposure
      FROM holding_balance_baselines b JOIN funds f ON f.code=b.symbol WHERE b.user_id=? AND b.as_of<=?`).bind(userId, today),
    db.prepare(NAV_HISTORY).bind(userId, userId, start, today, start, today),
  ]);
  return buildHoldingReturnHistory(lots.results as HistoryLot[], baselines.results as HistoryBaseline[], navs.results as HistoryNav[], today);
}

export async function loadHoldingReturnHistory(userId: string, today = beijingTodayISO()) {
  return readHoldingReturnHistory(await fundDatabase(), userId, today);
}
