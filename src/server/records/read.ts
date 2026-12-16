import { getDb } from "@/server/db";
import { PENDING_FUNDS_SQL } from "@/server/funds/personal";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import type { Account, CutoffPeriod, PositionStatus } from "@/server/ledger";
import { dcaFrequencyLabel, type DcaFrequency } from "@/lib/dca";
import { directPlatformKey, directPlatformOptions, parseDirectPlatformKey } from "@/lib/purchase-platform";
import type { RecordFilters, RecordState } from "@/lib/record-filters";

export const RECORDS_PAGE_SIZE = 40;

export type InvestmentRecord = {
  id: number;
  account: Account;
  platformKey?: string | null;
  platformName?: string | null;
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
  platformKey?: string | null;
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

const PICKER_PLANS_SQL = `SELECT id,symbol,account,platform_key AS platformKey,amount,frequency,weekday,month_day AS monthDay,status
  FROM dca_plans WHERE user_id=? AND exposure='nasdaq' AND ended_at IS NULL AND status IN ('active','paused') ORDER BY id`;

// Opening balances without execution provenance are holdings, not acquisitions.
const RECORD_TERMS = [
  "p.user_id=?",
  "p.exposure IN ('nasdaq','fund')",
  "(p.execution_on IS NOT NULL OR p.order_origin IS NOT NULL OR p.dca_plan_id IS NOT NULL OR p.t_date IS NOT NULL OR p.status='pending')",
];

type DirectRecordFund = { symbol: string; manager: string | null };
const DIRECT_RECORD_FUNDS_SQL = `SELECT DISTINCT p.symbol,f.manager
  FROM positions p LEFT JOIN funds f ON f.code=p.symbol
  WHERE ${RECORD_TERMS.join(" AND ")} AND p.account='gf_direct'`;

function recordQuery(userId: string, filters: RecordFilters, directFunds: DirectRecordFund[]) {
  const terms = [...RECORD_TERMS];
  const values: (string | number)[] = [userId];
  const company = parseDirectPlatformKey(filters.account);
  if (company) {
    const symbols = directFunds.filter(({ manager }) => directPlatformKey(manager) === company).map(({ symbol }) => symbol);
    terms.push("p.account='gf_direct'", "p.symbol IN (SELECT value FROM json_each(?))");
    values.push(JSON.stringify(symbols));
  } else if (filters.account) {
    terms.push("COALESCE(p.platform_key,p.account)=?");
    values.push(filters.account);
  }
  if (filters.month) { terms.push(`SUBSTR(${EXECUTION_DATE},1,7)=?`); values.push(filters.month); }
  if (filters.fund) {
    terms.push("(INSTR(LOWER(p.symbol),LOWER(?))>0 OR INSTR(LOWER(f.name),LOWER(?))>0)");
    values.push(filters.fund, filters.fund);
  }
  if (filters.batch) {
    terms.push("EXISTS (SELECT 1 FROM platform_reconciliation_rows r WHERE r.batch_id=? AND r.user_id=p.user_id AND r.position_id=p.id)");
    values.push(filters.batch);
  }
  if (filters.status) {
    // The overview counts unsettled orders even when their debit is a plan estimate.
    terms.push(filters.status === "pending" ? "p.status=?" : `(${STATE})=?`);
    values.push(filters.status);
  }

  const from = `FROM positions p LEFT JOIN funds f ON f.code=p.symbol
    LEFT JOIN purchase_platforms n ON n.key=p.platform_key AND n.user_id=p.user_id WHERE ${terms.join(" AND ")}`;
  return {
    values,
    list: `SELECT p.id,p.account,p.platform_key AS platformKey,n.name AS platformName,p.symbol,COALESCE(f.name,p.symbol) AS name,f.manager,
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

function assembleRecords(rows: InvestmentRecord[], totals: Totals, funds: PickerFund[], plans: PickerPlan[], directFunds: DirectRecordFund[]) {
  return {
    rows,
    totals,
    directPlatforms: directPlatformOptions(
      directFunds.map(({ symbol }) => ({ symbol, account: "gf_direct" })),
      Object.fromEntries(directFunds.map(({ symbol, manager }) => [symbol, manager])),
    ),
    names: Object.fromEntries(funds.map((fund) => [fund.code, fund.name])),
    managers: Object.fromEntries(funds.flatMap((fund) => fund.manager ? [[fund.code, fund.manager]] : [])),
    plans: plans.map((plan) => ({
      ...plan,
      frequencyLabel: dcaFrequencyLabel(plan.frequency, plan.weekday, plan.monthDay),
    })),
  };
}

async function readDirectFundsD1(db: ReconcileD1, userId: string) {
  const [funds] = await db.batch([db.prepare(DIRECT_RECORD_FUNDS_SQL).bind(userId)]);
  return funds.results as DirectRecordFund[];
}

export async function readInvestmentRecords(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const page = [RECORDS_PAGE_SIZE, (filters.page - 1) * RECORDS_PAGE_SIZE];
  if (d1) {
    const directFunds = await readDirectFundsD1(d1, userId);
    const { list, totals, values } = recordQuery(userId, filters, directFunds);
    const [rows, aggregate, funds, plans] = await d1.batch([
      d1.prepare(`${list} LIMIT ? OFFSET ?`).bind(...values, ...page),
      d1.prepare(totals).bind(...values),
      d1.prepare(PENDING_FUNDS_SQL).bind(),
      d1.prepare(PICKER_PLANS_SQL).bind(userId),
    ]);
    return assembleRecords(rows.results as InvestmentRecord[], aggregate.results[0] as Totals,
      funds.results as PickerFund[], plans.results as PickerPlan[], directFunds);
  }

  const db = getDb();
  return db.transaction(() => {
    const directFunds = db.prepare(DIRECT_RECORD_FUNDS_SQL).all(userId) as DirectRecordFund[];
    const { list, totals, values } = recordQuery(userId, filters, directFunds);
    return assembleRecords(
      db.prepare(`${list} LIMIT ? OFFSET ?`).all(...values, ...page) as InvestmentRecord[],
      db.prepare(totals).get(...values) as Totals,
      db.prepare(PENDING_FUNDS_SQL).all() as PickerFund[],
      db.prepare(PICKER_PLANS_SQL).all(userId) as PickerPlan[],
      directFunds,
    );
  })();
}

export async function readInvestmentRecordsForExport(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const byCompany = parseDirectPlatformKey(filters.account) != null;
  if (d1) {
    const directFunds = byCompany ? await readDirectFundsD1(d1, userId) : [];
    const { list, values } = recordQuery(userId, filters, directFunds);
    const [rows] = await d1.batch([d1.prepare(list).bind(...values)]);
    return rows.results as InvestmentRecord[];
  }
  const db = getDb();
  return db.transaction(() => {
    const directFunds = byCompany ? db.prepare(DIRECT_RECORD_FUNDS_SQL).all(userId) as DirectRecordFund[] : [];
    const { list, values } = recordQuery(userId, filters, directFunds);
    return db.prepare(list).all(...values) as InvestmentRecord[];
  })();
}

export async function investmentRecordsD1(): Promise<ReconcileD1 | undefined> {
  if (process.env.CLOUDFLARE_RUNTIME !== "1") return;
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: ReconcileD1 }).DB;
}
