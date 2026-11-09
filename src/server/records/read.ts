import { getDb } from "@/server/db";
import { PENDING_FUNDS_SQL } from "@/server/funds/personal";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import type { Account, CutoffPeriod, PositionStatus } from "@/server/ledger";
import { dcaFrequencyLabel, type DcaFrequency } from "@/lib/dca";
import type { RecordFilters, RecordState } from "@/lib/record-filters";

export const RECORDS_PAGE_SIZE = 40;

export type InvestmentRecord = {
  id: number;
  account: Account;
  symbol: string;
  name: string;
  manager: string | null;
  planId: number | null;
  executionOn: string | null;
  recordedOn: string | null;
  cutoffPeriod: CutoffPeriod | null;
  tDate: string | null;
  confirmedOn: string | null;
  cashDebited: number;
  feeAmount: number;
  shares: number | null;
  status: PositionStatus;
  state: RecordState;
  automatic: number;
};

type Totals = { count: number; estimatedCents: number; pendingCents: number; confirmedCents: number };
type PickerFund = { code: string; name: string; manager: string | null };
type PickerPlan = {
  id: number;
  symbol: string;
  account: string | null;
  amount: number;
  frequency: DcaFrequency;
  weekday: number | null;
  monthDay: number | null;
  status: "active" | "paused";
};

// t_nav is only written by the automatic NAV settlement path in this ledger.
const STATE = `CASE
  WHEN p.status IN ('failed','cancelled') THEN p.status
  WHEN p.auto_generated=1 OR (p.status='settled' AND p.t_nav IS NOT NULL) THEN 'estimated'
  ELSE p.status END`;
const EXECUTION_DATE = "COALESCE(p.execution_on,p.recorded_on)";
const DEBIT = "COALESCE(p.cash_debited,p.cost)";
const DEBIT_CENTS = `CAST(ROUND((${DEBIT})*100,0) AS INTEGER)`;

const PICKER_PLANS_SQL = `SELECT id,symbol,account,amount,frequency,weekday,month_day AS monthDay,status
  FROM dca_plans WHERE user_id=? AND exposure='nasdaq' AND ended_at IS NULL AND status IN ('active','paused') ORDER BY id`;

function recordQuery(userId: string, filters: RecordFilters) {
  const terms = [
    "p.user_id=?",
    "p.exposure IN ('nasdaq','fund')",
    // Opening balances without execution provenance are holdings, not acquisitions.
    "(p.execution_on IS NOT NULL OR p.order_origin IS NOT NULL OR p.dca_plan_id IS NOT NULL OR p.t_date IS NOT NULL OR p.status='pending')",
  ];
  const values: (string | number)[] = [userId];
  if (filters.account) { terms.push("p.account=?"); values.push(filters.account); }
  if (filters.month) { terms.push(`SUBSTR(${EXECUTION_DATE},1,7)=?`); values.push(filters.month); }
  if (filters.fund) {
    terms.push("(INSTR(LOWER(p.symbol),LOWER(?))>0 OR INSTR(LOWER(f.name),LOWER(?))>0)");
    values.push(filters.fund, filters.fund);
  }
  if (filters.batch) {
    terms.push("EXISTS (SELECT 1 FROM platform_reconciliation_rows r WHERE r.batch_id=? AND r.user_id=p.user_id AND r.position_id=p.id)");
    values.push(filters.batch);
  }
  if (filters.status) { terms.push(`(${STATE})=?`); values.push(filters.status); }

  const from = `FROM positions p LEFT JOIN funds f ON f.code=p.symbol WHERE ${terms.join(" AND ")}`;
  return {
    values,
    list: `SELECT p.id,p.account,p.symbol,COALESCE(f.name,p.symbol) AS name,f.manager,
      p.dca_plan_id AS planId,p.execution_on AS executionOn,p.recorded_on AS recordedOn,
      p.cutoff_period AS cutoffPeriod,p.t_date AS tDate,p.confirmed_on AS confirmedOn,
      ${DEBIT} AS cashDebited,COALESCE(p.fee_amount,0) AS feeAmount,p.shares,p.status,
      ${STATE} AS state,p.auto_generated AS automatic
      ${from} ORDER BY ${EXECUTION_DATE} DESC,p.id DESC`,
    totals: `SELECT COUNT(*) AS count,
      COALESCE(SUM(CASE WHEN p.auto_generated=1 AND p.status IN ('pending','settled') THEN ${DEBIT_CENTS} END),0) AS estimatedCents,
      COALESCE(SUM(CASE WHEN (${STATE})='pending' THEN ${DEBIT_CENTS} END),0) AS pendingCents,
      COALESCE(SUM(CASE WHEN (${STATE})='settled' THEN ${DEBIT_CENTS} END),0) AS confirmedCents ${from}`,
  };
}

function assembleRecords(rows: InvestmentRecord[], totals: Totals, funds: PickerFund[], plans: PickerPlan[]) {
  return {
    rows,
    totals,
    names: Object.fromEntries(funds.map((fund) => [fund.code, fund.name])),
    managers: Object.fromEntries(funds.flatMap((fund) => fund.manager ? [[fund.code, fund.manager]] : [])),
    plans: plans.map((plan) => ({
      ...plan,
      frequencyLabel: dcaFrequencyLabel(plan.frequency, plan.weekday, plan.monthDay),
    })),
  };
}

export async function readInvestmentRecords(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const { list, totals, values } = recordQuery(userId, filters);
  const paginated = `${list} LIMIT ? OFFSET ?`;
  const page = [RECORDS_PAGE_SIZE, (filters.page - 1) * RECORDS_PAGE_SIZE];
  if (d1) {
    const [rows, aggregate, funds, plans] = await d1.batch([
      d1.prepare(paginated).bind(...values, ...page),
      d1.prepare(totals).bind(...values),
      d1.prepare(PENDING_FUNDS_SQL).bind(),
      d1.prepare(PICKER_PLANS_SQL).bind(userId),
    ]);
    return assembleRecords(rows.results as InvestmentRecord[], aggregate.results[0] as Totals,
      funds.results as PickerFund[], plans.results as PickerPlan[]);
  }

  const db = getDb();
  return db.transaction(() => assembleRecords(
    db.prepare(paginated).all(...values, ...page) as InvestmentRecord[],
    db.prepare(totals).get(...values) as Totals,
    db.prepare(PENDING_FUNDS_SQL).all() as PickerFund[],
    db.prepare(PICKER_PLANS_SQL).all(userId) as PickerPlan[],
  ))();
}

export async function readInvestmentRecordsForExport(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const { list, values } = recordQuery(userId, filters);
  if (!d1) return getDb().prepare(list).all(...values) as InvestmentRecord[];
  const [rows] = await d1.batch([d1.prepare(list).bind(...values)]);
  return rows.results as InvestmentRecord[];
}

export async function investmentRecordsD1(): Promise<ReconcileD1 | undefined> {
  if (process.env.CLOUDFLARE_RUNTIME !== "1") return;
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: ReconcileD1 }).DB;
}
