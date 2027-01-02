import { matchFundQuery } from "@/lib/fund-search";
import { getDb } from "@/server/db";
import { PENDING_FUNDS_SQL } from "@/server/funds/personal";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import type { Account, CutoffPeriod, PositionStatus } from "@/server/ledger";
import { dcaFrequencyLabel, type DcaFrequency } from "@/lib/dca";
import { directPlatformKey, directPlatformOptions, parseDirectPlatformKey } from "@/lib/purchase-platform";
import { parseRecordFilters, type RecordFilters } from "@/lib/record-filters";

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
  applicationOn?: string | null;
  executionOn: string | null;
  recordedOn: string | null;
  recordedAt?: string | null;
  navReceivedAt?: string | null;
  cutoffPeriod: CutoffPeriod | null;
  tDate: string | null;
  confirmedOn: string | null;
  cashDebited: number;
  feeAmount: number;
  shares: number | null;
  status: PositionStatus;
  automatic: number;
  debitVerified?: number;
  sharesEstimated: number;
  hasReceipt?: number;
};

type Totals = { count: number; settledCents: number; pendingCents: number; verifiedDebitCents: number };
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

// NAV settlement can estimate shares even for a manually recorded debit.
const ESTIMATED_SETTLEMENT = "(p.auto_generated=1 OR p.t_nav IS NOT NULL)";
const EXECUTION_DATE = "COALESCE(p.execution_on,p.recorded_on)";
const DEBIT = "COALESCE(p.cash_debited,p.cost)";
const VERIFIED_DEBIT = "(p.auto_generated=0 AND p.cash_debited IS NOT NULL)";
const DEBIT_CENTS = `CAST(ROUND((${DEBIT})*100,0) AS INTEGER)`;

const PICKER_PLANS_SQL = `SELECT id,symbol,account,platform_key AS platformKey,amount,frequency,weekday,month_day AS monthDay,status
  FROM dca_plans WHERE user_id=? AND exposure='nasdaq' AND ended_at IS NULL AND status IN ('active','paused') ORDER BY id`;

// Opening balances without execution provenance are holdings, not acquisitions.
const RECORD_TERMS = [
  "p.user_id=?",
  "p.exposure IN ('nasdaq','fund')",
  "(p.execution_on IS NOT NULL OR p.order_origin IS NOT NULL OR p.dca_plan_id IS NOT NULL OR p.t_date IS NOT NULL OR p.status='pending')",
];

type RecordFund = { symbol: string; manager: string | null; direct: number; name?: string | null; shareClass?: string | null };

function exactFundCode(query: string) {
  const code = query.normalize("NFKC").trim();
  return /^\d{6}$/.test(code) ? code : null;
}

// Reuse the platform lookup for text searches. Only read identities from this owner's acquisitions.
function recordFundsSql(query: string) {
  if (!query || exactFundCode(query)) return `SELECT DISTINCT p.symbol,f.manager,1 AS direct
    FROM positions p LEFT JOIN funds f ON f.code=p.symbol
    WHERE ${RECORD_TERMS.join(" AND ")} AND p.account='gf_direct'`;
  return `SELECT p.symbol,f.manager,f.name,r.share_class AS shareClass,MAX(p.account='gf_direct') AS direct
    FROM positions p LEFT JOIN funds f ON f.code=p.symbol LEFT JOIN nasdaq_funds r ON r.code=p.symbol
    WHERE ${RECORD_TERMS.join(" AND ")} GROUP BY p.symbol`;
}

function recordQuery(userId: string, filters: RecordFilters, recordFunds: RecordFund[]) {
  const terms = [...RECORD_TERMS];
  const values: (string | number)[] = [userId];
  const company = parseDirectPlatformKey(filters.account);
  if (company) {
    const symbols = recordFunds.filter(({ direct, manager }) => direct && directPlatformKey(manager) === company).map(({ symbol }) => symbol);
    terms.push("p.account='gf_direct'", "p.symbol IN (SELECT value FROM json_each(?))");
    values.push(JSON.stringify(symbols));
  } else if (filters.account) {
    terms.push("COALESCE(p.platform_key,p.account)=?");
    values.push(filters.account);
  }
  if (filters.month) { terms.push(`SUBSTR(${EXECUTION_DATE},1,7)=?`); values.push(filters.month); }
  const code = exactFundCode(filters.fund);
  if (code) {
    terms.push("p.symbol=?");
    values.push(code);
  } else if (filters.fund) {
    const matching = recordFunds.filter(matchFundQuery(filters.fund)).map(fund => fund.symbol);
    terms.push("p.symbol IN (SELECT value FROM json_each(?))");
    values.push(JSON.stringify(matching));
  }
  if (filters.batch) {
    terms.push("EXISTS (SELECT 1 FROM platform_reconciliation_rows r WHERE r.batch_id=? AND r.user_id=p.user_id AND r.position_id=p.id)");
    values.push(filters.batch);
  }
  if (filters.status) {
    terms.push("p.status=?");
    values.push(filters.status);
  }

  if (filters.debit) {
    terms.push("p.status IN ('pending','settled')", filters.debit === "verified" ? VERIFIED_DEBIT : `NOT ${VERIFIED_DEBIT}`);
  }
  if (filters.shares) {
    terms.push("p.status='settled'", filters.shares === "estimated" ? ESTIMATED_SETTLEMENT
      : `NOT ${ESTIMATED_SETTLEMENT} AND p.shares IS NOT NULL AND p.execution_on IS NOT NULL AND p.confirmed_on IS NOT NULL`);
  }

  const from = `FROM positions p LEFT JOIN funds f ON f.code=p.symbol
    LEFT JOIN purchase_platforms n ON n.key=p.platform_key AND n.user_id=p.user_id WHERE ${terms.join(" AND ")}`;
  return {
    values,
    list: `SELECT p.id,p.account,p.platform_key AS platformKey,n.name AS platformName,p.symbol,COALESCE(f.name,p.symbol) AS name,f.manager,
      p.dca_plan_id AS planId,p.execution_on AS executionOn,COALESCE(p.application_on,p.execution_on) AS applicationOn,p.recorded_on AS recordedOn,p.recorded_at AS recordedAt,p.nav_received_at AS navReceivedAt,
      p.cutoff_period AS cutoffPeriod,p.t_date AS tDate,p.confirmed_on AS confirmedOn,
      ${DEBIT} AS cashDebited,COALESCE(p.fee_amount,0) AS feeAmount,p.shares,p.status,
      p.auto_generated AS automatic,${VERIFIED_DEBIT} AS debitVerified,(p.status='settled' AND ${ESTIMATED_SETTLEMENT}) AS sharesEstimated,
      EXISTS (SELECT 1 FROM platform_reconciliation_rows r WHERE r.position_id=p.id AND r.user_id=p.user_id) AS hasReceipt
      ${from} ORDER BY ${EXECUTION_DATE} DESC,p.id DESC`,
    totals: `SELECT COUNT(*) AS count,
      COALESCE(SUM(CASE WHEN p.status='settled' THEN ${DEBIT_CENTS} END),0) AS settledCents,
      COALESCE(SUM(CASE WHEN p.status='pending' THEN ${DEBIT_CENTS} END),0) AS pendingCents,
      COALESCE(SUM(CASE WHEN p.status IN ('pending','settled') AND ${VERIFIED_DEBIT} THEN ${DEBIT_CENTS} END),0) AS verifiedDebitCents ${from}`,
  };
}

function assembleRecords(rows: InvestmentRecord[], totals: Totals, funds: PickerFund[], plans: PickerPlan[], recordFunds: RecordFund[]) {
  const directFunds = recordFunds.filter(fund => fund.direct);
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

async function readRecordFundsD1(db: ReconcileD1, userId: string, query: string) {
  const [funds] = await db.batch([db.prepare(recordFundsSql(query)).bind(userId)]);
  return funds.results as RecordFund[];
}

export async function readRecentInvestmentRecords(userId: string, db: ReconcileD1) {
  const { list, values } = recordQuery(userId, parseRecordFilters({}), []);
  const [rows] = await db.batch([db.prepare(list + " LIMIT 4").bind(...values)]);
  return rows.results as InvestmentRecord[];
}

export async function readInvestmentRecords(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const page = [RECORDS_PAGE_SIZE, (filters.page - 1) * RECORDS_PAGE_SIZE];
  if (d1) {
    const recordFunds = await readRecordFundsD1(d1, userId, filters.fund);
    const { list, totals, values } = recordQuery(userId, filters, recordFunds);
    const [rows, aggregate, funds, plans] = await d1.batch([
      d1.prepare(`${list} LIMIT ? OFFSET ?`).bind(...values, ...page),
      d1.prepare(totals).bind(...values),
      d1.prepare(PENDING_FUNDS_SQL).bind(),
      d1.prepare(PICKER_PLANS_SQL).bind(userId),
    ]);
    return assembleRecords(rows.results as InvestmentRecord[], aggregate.results[0] as Totals,
      funds.results as PickerFund[], plans.results as PickerPlan[], recordFunds);
  }

  const db = getDb();
  return db.transaction(() => {
    const recordFunds = db.prepare(recordFundsSql(filters.fund)).all(userId) as RecordFund[];
    const { list, totals, values } = recordQuery(userId, filters, recordFunds);
    return assembleRecords(
      db.prepare(`${list} LIMIT ? OFFSET ?`).all(...values, ...page) as InvestmentRecord[],
      db.prepare(totals).get(...values) as Totals,
      db.prepare(PENDING_FUNDS_SQL).all() as PickerFund[],
      db.prepare(PICKER_PLANS_SQL).all(userId) as PickerPlan[],
      recordFunds,
    );
  })();
}

export async function readInvestmentRecordsForExport(userId: string, filters: RecordFilters, d1?: ReconcileD1) {
  const needsFunds = parseDirectPlatformKey(filters.account) != null || (filters.fund && !exactFundCode(filters.fund));
  if (d1) {
    const recordFunds = needsFunds ? await readRecordFundsD1(d1, userId, filters.fund) : [];
    const { list, values } = recordQuery(userId, filters, recordFunds);
    const [rows] = await d1.batch([d1.prepare(list).bind(...values)]);
    return rows.results as InvestmentRecord[];
  }
  const db = getDb();
  return db.transaction(() => {
    const recordFunds = needsFunds ? db.prepare(recordFundsSql(filters.fund)).all(userId) as RecordFund[] : [];
    const { list, values } = recordQuery(userId, filters, recordFunds);
    return db.prepare(list).all(...values) as InvestmentRecord[];
  })();
}

export async function investmentRecordsD1(): Promise<ReconcileD1 | undefined> {
  if (process.env.CLOUDFLARE_RUNTIME !== "1") return;
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: ReconcileD1 }).DB;
}
