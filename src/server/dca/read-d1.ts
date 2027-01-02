import { sumMoney } from "@/lib/decimal";
import { assembleNasdaqFunds, CATALOG_ROWS_SQL, CATALOG_SELLERS_SQL, type CatalogRow } from "../funds/catalog";
import { NASDAQ_HOLDING_MANAGERS_SQL } from "../ledger";
import { buildDcaCandidates, buildDcaPlans, dcaHistorySql, dcaPlansSql, dcaRecordedDatesSql, DCA_UNIVERSE_SQL,
  mapDcaHistory, type DcaRecordedDate, type PlanRow, type UniverseRow } from "./index";

type Seller = { code: string; seller: string; sourceUrl: string | null };
type Manager = { code: string; manager: string };
export type ReadD1 = { prepare(sql: string): unknown; batch(statements: unknown[]): Promise<Array<{ results: unknown[] }>> };

/** One D1 transaction supplies the inputs for all calculations in the view. */
export async function readDcaDashboardD1(db: ReadD1, userId?: string) {
  const scoped = userId !== undefined;
  const owned = (sql: string, twice = false) => {
    const statement = db.prepare(sql);
    if (!scoped) return statement;
    return (statement as { bind(...args: string[]): unknown }).bind(...(twice ? [userId, userId] : [userId]));
  };
  const results = await db.batch([
    db.prepare(DCA_UNIVERSE_SQL), db.prepare(CATALOG_ROWS_SQL), db.prepare(CATALOG_SELLERS_SQL),
    owned(dcaPlansSql(scoped)), owned(dcaRecordedDatesSql(scoped), true), owned(dcaHistorySql(scoped)),
    db.prepare(NASDAQ_HOLDING_MANAGERS_SQL),
  ]);
  const [universe, catalogRows, sellerRows, planRows, dateRows, historyRows, managerRows] = results.map((result) => result.results);
  const catalog = assembleNasdaqFunds(catalogRows as CatalogRow[], sellerRows as Seller[]);
  const candidates = buildDcaCandidates(universe as UniverseRow[], catalog);
  const plans = buildDcaPlans(planRows as PlanRow[], candidates, dateRows as DcaRecordedDate[]);
  const board = { plans, candidates, activeCount: plans.filter((plan) => plan.status === "active").length,
    totalInvested: sumMoney(plans.map((plan) => plan.investedTotal)), emptyUniverse: candidates.length === 0 };
  const planIds = new Set(plans.map((plan) => plan.id));
  const records = mapDcaHistory(historyRows).filter((record) => planIds.has(record.planId));
  const managers = Object.fromEntries((managerRows as Manager[]).map((row) => [row.code, row.manager]));
  return { board, records, managers };
}
