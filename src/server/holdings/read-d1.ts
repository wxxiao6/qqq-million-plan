import { beijingTodayISO } from "@/lib/format";
import { HOLDING_FUNDS_SQL, PENDING_FUNDS_SQL } from "../funds/personal";
import { readDcaDashboardD1, type ReadD1 } from "../dca/read-d1";
import {
  buildPositionDetails, LATEST_NAV_SQL, PRIOR_NAV_SQL, VALUATION_POSITIONS_SQL, NASDAQ_HOLDING_MANAGERS_SQL,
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

/** Read-only valuation inputs shared by the holdings page and the overview. */
export async function readFundHoldingsD1(db: ReadD1, userId?: string) {
  const today = beijingTodayISO();
  const [rows, latest, prior, pendingFunds, funds, managerRows] = await db.batch([
    (db.prepare(VALUATION_POSITIONS_SQL) as D1Statement).bind(userId ?? null),
    ...[LATEST_NAV_SQL, PRIOR_NAV_SQL].map(sql => (db.prepare(sql) as D1Statement).bind(today)),
    ...[PENDING_FUNDS_SQL, HOLDING_FUNDS_SQL, NASDAQ_HOLDING_MANAGERS_SQL].map(sql => (db.prepare(sql) as D1Statement).bind()),
  ]);
  const positions = buildPositionDetails(rows.results.map((row) => mapPosition(row as Parameters<typeof mapPosition>[0])),
    latest.results as NavSnapshot[], prior.results as NavSnapshot[]);
  const catalogManagers = Object.fromEntries((managerRows.results as { code: string; manager: string }[]).map(({ code, manager }) => [code, manager]));
  return assembleFundHoldings(positions, pendingFunds.results as PendingFund[], funds.results as HoldingFund[], catalogManagers);
}

export async function readHoldingsManagementD1(db: ReadD1, userId?: string) {
  const [holdings, dca] = await Promise.all([readFundHoldingsD1(db, userId), readDcaDashboardD1(db)]);
  return { ...holdings, plans: dca.board.plans };
}
