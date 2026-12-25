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

// Carry the last available quote into the calendar even across a long closure.
const OPENING_NAV = `
UNION ALL SELECT s.symbol,n.as_of AS date,n.nav FROM symbols s JOIN nav_snapshots n ON n.symbol=s.symbol
  AND n.as_of=(SELECT MAX(as_of) FROM nav_snapshots WHERE symbol=s.symbol AND as_of<?)
UNION ALL SELECT s.symbol,h.nav_date AS date,h.nav FROM symbols s JOIN fund_nav_history h ON h.rowid=(
  SELECT rowid FROM fund_nav_history WHERE code=s.symbol AND nav_date<? ORDER BY nav_date DESC,fetched_at DESC,source LIMIT 1)
  WHERE NOT EXISTS(SELECT 1 FROM nav_snapshots n WHERE n.symbol=s.symbol AND n.as_of=h.nav_date)`;

type HistoryOptions = { includeAssets?: boolean };

/** The same read-only SQLite/D1 snapshot feeds the overview and holdings filters. */
export async function readHoldingReturnHistory(db: ReconcileD1, userId: string, today: string, { includeAssets = false }: HistoryOptions = {}) {
  const firstDay = holdingReturnStart(today);
  const start = shiftISO(firstDay, -3);
  const assetFields = includeAssets ? `p.execution_on AS executionOn,p.recorded_on AS recordedOn,p.confirmed_on AS confirmedOn,p.closed_on AS closedOn,` : "";
  const closed = includeAssets ? `OR (p.status IN ('failed','cancelled') AND p.closed_on>? AND p.closed_on>COALESCE(p.execution_on,p.recorded_on))` : "";
  const [lots, baselines, navs] = await db.batch([
    db.prepare(`SELECT c.account,c.platform_key AS platformKey,p.symbol,p.exposure,p.status,p.shares,p.cost,COALESCE(p.cash_debited,p.cost) AS cashDebited,
      ${assetFields}
      p.t_date AS tDate,c.covered_on AS coveredOn,CASE WHEN p.auto_generated=1 OR p.t_nav IS NOT NULL THEN 1 ELSE 0 END AS estimated
      FROM fund_holding_coverage c JOIN positions p ON p.id=c.id WHERE c.user_id=? AND (p.status IN ('settled','pending') ${closed})`)
      .bind(userId, ...(includeAssets ? [firstDay] : [])),
    db.prepare(`SELECT b.id,b.account,b.platform_key AS platformKey,b.symbol,b.as_of AS asOf,b.shares,CASE WHEN f.is_nasdaq=1 THEN 'nasdaq' ELSE 'fund' END AS exposure
      FROM holding_balance_baselines b JOIN funds f ON f.code=b.symbol WHERE b.user_id=? AND b.as_of<=?`).bind(userId, today),
    db.prepare(NAV_HISTORY + (includeAssets ? OPENING_NAV : "")).bind(userId, userId, start, today, start, today, ...(includeAssets ? [start, start] : [])),
  ]);
  return buildHoldingReturnHistory(lots.results as HistoryLot[], baselines.results as HistoryBaseline[], navs.results as HistoryNav[], today, includeAssets);
}

export async function loadHoldingReturnHistory(userId: string, today = beijingTodayISO(), options?: HistoryOptions) {
  return readHoldingReturnHistory(await fundDatabase(), userId, today, options);
}
