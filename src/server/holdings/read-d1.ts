import { beijingTodayISO } from "@/lib/format";
import { holdingFundsSql, PENDING_FUNDS_SQL } from "../funds/personal";
import { dcaFrequencyLabel } from "@/lib/dca";
import { dcaTermsOn } from "@/lib/dca-schedule";
import { dcaPlansSql, type PlanRow } from "../dca";
import { readDcaSchedule } from "../dca/revision-storage";
import type { ReadD1 } from "../dca/read-d1";
import {
  buildPositionDetails, OWNED_VALUATION_SQL, VALUATION_POSITIONS_SQL, NASDAQ_HOLDING_MANAGERS_SQL,
  mapPosition, type NavSnapshot, type PositionDetail,
} from "../ledger";
import type { D1Statement } from "../ledger/reconcile-d1";
import { isQdiiFund } from "@/lib/holdings-dashboard";
import { classifyHoldingFund } from "@/lib/fund-category";

type PendingFund = { code: string; name: string; manager: string | null };
type HoldingFund = PendingFund & { shareClass?: string | null; fundType: string | null; isNasdaq: number; syncError: string | null };

export function assembleFundHoldings(
  allPositions: PositionDetail[],
  pendingFunds: PendingFund[],
  funds: HoldingFund[],
  catalogManagers: Record<string, string>,
) {
  const positions = allPositions.filter((position) => position.exposure === "nasdaq" || position.exposure === "fund");
  const pendingNames = Object.fromEntries(pendingFunds.map((row) => [row.code, row.name]));
  const names = Object.fromEntries(funds.map((fund) => [fund.code, fund.name]));
  const managers = {
    ...Object.fromEntries([...pendingFunds, ...funds].flatMap((fund) => fund.manager ? [[fund.code, fund.manager] as const] : [])),
    ...catalogManagers,
  };
  const syncErrors = Object.fromEntries(funds.flatMap((fund) => fund.syncError ? [[fund.code, fund.syncError] as const] : []));
  const qdiiFunds = Object.fromEntries(funds.map((fund) => [fund.code, isQdiiFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))]));
  const fundCategories = Object.fromEntries(funds.map((fund) => [fund.code, classifyHoldingFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))]));
  const shareClasses = Object.fromEntries(funds.flatMap(fund => fund.shareClass ? [[fund.code, fund.shareClass] as const] : []));
  return { positions, names, managers, shareClasses, syncErrors, qdiiFunds, fundCategories, pendingNames };
}

// Only today's latest and its predecessor are used by buildPositionDetails.
const VALUATION_NAV = `WITH symbols AS (
  SELECT symbol FROM positions WHERE user_id IS COALESCE(?, user_id)
  UNION SELECT symbol FROM holding_balance_baselines WHERE user_id IS COALESCE(?, user_id)
) SELECT n.symbol,n.as_of AS asOf,n.nav,n.nav_change_pct AS navChangePct
  FROM symbols s CROSS JOIN nav_snapshots n ON n.rowid IN (
    SELECT rowid FROM nav_snapshots WHERE symbol=s.symbol AND as_of<=? ORDER BY as_of DESC LIMIT 2
  ) ORDER BY s.symbol,n.as_of DESC`;

/** Read-only valuation inputs shared by the holdings page and the overview. */
export async function readFundHoldingsD1(db: ReadD1, userId?: string) {
  const today = beijingTodayISO();
  const [rows, navs, pendingFunds, funds, managerRows] = await db.batch([
    userId === undefined ? (db.prepare(VALUATION_POSITIONS_SQL) as D1Statement).bind(null)
      : (db.prepare(OWNED_VALUATION_SQL) as D1Statement).bind(userId, userId, userId),
    (db.prepare(VALUATION_NAV) as D1Statement).bind(userId ?? null, userId ?? null, today),
    (db.prepare(PENDING_FUNDS_SQL) as D1Statement).bind(),
    (db.prepare(holdingFundsSql(userId !== undefined)) as D1Statement).bind(...(userId === undefined ? [] : [userId, userId, userId])),
    (db.prepare(NASDAQ_HOLDING_MANAGERS_SQL) as D1Statement).bind(),
  ]);
  const history = navs.results as NavSnapshot[];
  const positions = buildPositionDetails(rows.results.map((row) => mapPosition(row as Parameters<typeof mapPosition>[0])),
    history.filter((row, i) => row.symbol !== history[i-1]?.symbol), history);
  const catalogManagers = Object.fromEntries((managerRows.results as { code: string; manager: string }[]).map(({ code, manager }) => [code, manager]));
  return assembleFundHoldings(positions, pendingFunds.results as PendingFund[], funds.results as HoldingFund[], catalogManagers);
}

export async function readHoldingsManagementD1(db: ReadD1, userId?: string) {
  // The pending-order picker only needs the current terms of non-ended plans.
  const statement = db.prepare(dcaPlansSql(userId !== undefined, false)) as D1Statement;
  const [holdings, [plans]] = await Promise.all([
    readFundHoldingsD1(db, userId), db.batch([userId === undefined ? statement : statement.bind(userId)]),
  ]);
  const today = beijingTodayISO();
  return { ...holdings, plans: (plans.results as PlanRow[]).filter(p => !p.ended_at).map(p => {
    const terms = dcaTermsOn(readDcaSchedule(p), today);
    return {
      id: p.id, symbol: p.symbol, account: p.account, platformKey: p.platform_key ?? undefined, status: p.status,
      amount: terms.amount, frequencyLabel: dcaFrequencyLabel(terms.frequency, terms.weekday, terms.monthDay),
    };
  }) };
}
