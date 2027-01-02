import { sumMoney } from "@/lib/decimal";
import { assembleNasdaqFunds, HISTORY_CATALOG_SQL, QUOTE_CATALOG_SQL, RADAR_CATALOG_SQL, type CatalogRow } from "../funds/catalog";
import { NASDAQ_HOLDING_MANAGERS_SQL } from "../ledger";
import { buildDcaCandidates, buildDcaPlans, dcaHistorySql, dcaPlansSql,
  mapDcaHistory, type DcaRecordedDate, type PlanRow, type UniverseRow } from "./index";
import { LATEST_PAUSE } from "./revision-storage";

type Manager = { code: string; manager: string };
export type ReadD1 = { prepare(sql: string): unknown; batch(statements: unknown[]): Promise<Array<{ results: unknown[] }>> };
type Mode = "add" | "view" | "radar" | "historical";
type Pause = { code: string; share_class: string; channel_kind: string; applies_on: string };

const MARKET = "SELECT substr(key,18) AS day FROM app_kv WHERE key LIKE 'us-market-closed:%'";
const PAUSES = `SELECT DISTINCT q.code,q.share_class,q.channel_kind,q.applies_on
  FROM dca_booking_quotes q WHERE ${LATEST_PAUSE}`;

// Restrict both sides of the booking view to distinct owned destinations.
// Pushing the join inside the UNION avoids materializing the entire view.
const OWNED_PAUSES = `WITH owned AS MATERIALIZED (
  SELECT DISTINCT symbol,share_class,channel_kind FROM dca_plans WHERE user_id=?
), paused AS (
  SELECT c.code,c.share_class,c.channel_kind,c.status,c.observed_at,
    MAX(c.effective_on,date(c.observed_at,'+8 hours')) AS applies_on
  FROM owned p CROSS JOIN quota_current c ON c.code=p.symbol AND c.share_class=p.share_class AND c.channel_kind=p.channel_kind
  WHERE c.currency='CNY' AND c.source_provider<>'seed' AND c.status='paused'
  UNION ALL
  SELECT o.code,o.share_class,o.channel_kind,o.status,o.observed_at,MAX(o.effective_on,date(o.observed_at,'+8 hours'))
  FROM owned p CROSS JOIN quota_observations o ON o.code=p.symbol AND o.share_class=p.share_class AND o.channel_kind=p.channel_kind
  JOIN quota_ingestion_runs r ON r.idempotency_key=o.idempotency_key
  WHERE o.currency='CNY' AND r.status='accepted' AND o.status='paused'
) SELECT DISTINCT q.code,q.share_class,q.channel_kind,q.applies_on FROM paused q WHERE ${LATEST_PAUSE}`;

function inputs(rows: unknown[], days: unknown[], pauses: unknown[], plans?: PlanRow[]) {
  const catalog = assembleNasdaqFunds(rows as CatalogRow[], []);
  const market = [...new Set((days as { day: string }[]).map(r => r.day))];
  const closed = new Map<string, Set<string>>();
  for (const p of pauses as Pause[]) {
    const key = [p.code,p.share_class,p.channel_kind].join(":");
    if (!closed.has(key)) closed.set(key, new Set(market));
    closed.get(key)!.add(p.applies_on);
  }
  const holidays = JSON.stringify(market.sort());
  const dates = (key: string) => closed.has(key) ? JSON.stringify([...closed.get(key)!].sort()) : holidays;
  const wanted = plans && new Set(plans.map(p => p.symbol + ":" + p.share_class));
  const eligible = catalog.filter(f => f.currency === "CNY" && f.marketType === "otc");
  const universe: UniverseRow[] = eligible.filter(f => !wanted || wanted.has(f.code + ":" + f.shareClass))
    .sort((a,b) => a.code.localeCompare(b.code))
    .map(f => ({
      symbol: f.code, share_class: f.shareClass, name: f.name, currency: f.currency, market_type: f.marketType,
      market_closed: holidays, direct_closed: dates(f.code + ":" + f.shareClass + ":direct"),
      agency_closed: dates(f.code + ":" + f.shareClass + ":agency"),
    }));
  // A shared limit may include unowned siblings. Never narrow its scope to the plans on screen.
  return { catalog, candidates: buildDcaCandidates(universe, catalog), emptyUniverse: !eligible.length, dates };
}

export async function readCandidatesD1(db: ReadD1) {
  const [rows, days, pauses] = await db.batch([QUOTE_CATALOG_SQL, MARKET, PAUSES].map(sql => db.prepare(sql)));
  return inputs(rows.results, days.results, pauses.results).candidates;
}

/** One D1 transaction supplies the inputs for all calculations in the view. */
export async function readDcaDashboardD1(db: ReadD1, userId?: string, mode: Mode = "add") {
  const scoped = userId !== undefined;
  const owned = (sql: string) => {
    const statement = db.prepare(sql);
    if (!scoped) return statement;
    return (statement as { bind(...args: string[]): unknown }).bind(userId);
  };
  const summary = mode === "historical" ? HISTORY_CATALOG_SQL : mode === "radar" ? RADAR_CATALOG_SQL : QUOTE_CATALOG_SQL;
  const results = await db.batch([
    db.prepare(summary), db.prepare(MARKET), scoped && mode !== "add" ? owned(OWNED_PAUSES) : db.prepare(PAUSES),
    owned(dcaPlansSql(scoped, false)),
    owned(`SELECT r.plan_id AS dca_plan_id,r.execution_on AS date FROM dca_quota_reviews r
      ${scoped ? "JOIN dca_plans p ON p.id=r.plan_id WHERE p.user_id=?" : ""}`),
    owned(dcaHistorySql(scoped)), db.prepare(NASDAQ_HOLDING_MANAGERS_SQL),
  ]);
  const [rows, days, pauses, planRows, reviews, historyRows, managerRows] = results.map(r => r.results);
  const raw = planRows as PlanRow[];
  const { catalog, candidates, emptyUniverse, dates } = inputs(rows, days, pauses, mode === "add" ? undefined : raw);
  // History includes every permitted position status, including failed and
  // cancelled entries. Merge review-only dates with the same UNION semantics.
  const history = mapDcaHistory(historyRows);
  const executions = history.map(r => ({ dca_plan_id: r.planId, date: r.executionOn ?? r.recordedOn }));
  const unique = new Map([...executions, ...reviews as DcaRecordedDate[]].map(r => [r.dca_plan_id + ":" + r.date, r]));
  const keys = raw.map(p => [p.symbol, p.share_class, p.channel_kind].join(":"));
  const calendar = Object.fromEntries(keys.map(key => [key, dates(key)]));
  const plans = buildDcaPlans(raw.map((p, i) => ({ ...p, closures_json: calendar[keys[i]] })),
    candidates, [...unique.values()].sort((a,b) => (a.date ?? "").localeCompare(b.date ?? "")));
  const board = { plans, candidates, activeCount: plans.filter((plan) => plan.status === "active").length,
    totalInvested: sumMoney(plans.map((plan) => plan.investedTotal)), emptyUniverse };
  const planIds = new Set(plans.map((plan) => plan.id));
  const records = history.filter((record) => planIds.has(record.planId));
  const managers = Object.fromEntries((managerRows as Manager[]).map((row) => [row.code, row.manager]));
  return { board, records, managers, catalog, calendar: JSON.stringify(calendar) };
}
