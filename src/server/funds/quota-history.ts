import { isISODate, shiftISO } from "@/lib/format";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import { currentQuotaRows, QUOTA_CHANNELS, type QuotaSummaryRow } from "@/lib/nasdaq-quota-summary";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import type { CatalogRow } from "./catalog";

type HistoricalRow = QuotaSummaryRow & Pick<CatalogRow, "theme" | "code" | "currency" | "shareClass" | "name" | "manager">;
export type QuotaHistory = { day: string; receipt: boolean; catalogMatches: boolean; rows: HistoricalRow[] };
type Quote = {
  expected: number; code: string | null; shareClass: string; channel: "direct" | "agency"; currency: string;
  status: "limited" | "paused" | "open"; amount: number | null; scope: string | null;
  source: string; observed: string; effective: string;
};

// The calendar, not the last successful receipt, determines the comparison day.
async function previousUpdateDay(db: ReconcileD1, today: string) {
  const prefix = "us-market-closed:";
  const [rows] = await db.batch([db.prepare("SELECT key FROM app_kv WHERE key >= ? AND key < ?")
    .bind(prefix, prefix + today)]);
  const closed = new Set((rows.results as { key: string }[]).map(row => row.key.slice(prefix.length)));
  let day = shiftISO(today, -1);
  while (scheduledMarketClosure(day) || closed.has(day)) day = shiftISO(day, -1);
  return day;
}

// Drive the lookup from the indexed business day and receipt keys. Do not
// search the observations table for an arbitrary most recent usable date.
export const HISTORY_SQL = `
  WITH receipts AS MATERIALIZED (
    SELECT c.expected_count AS expected, r.idempotency_key
    FROM quota_collection_runs c
    JOIN quota_ingestion_runs r ON r.collection_run_id=c.run_id
    WHERE c.biz_date=? AND r.status='accepted' AND r.accepted_count>0
      AND date(r.observed_at,'+8 hours')=c.biz_date
  )
  SELECT r.expected,o.code,o.share_class AS shareClass,o.currency,o.channel_kind AS channel,
    o.status,o.daily_limit AS amount,o.quota_scope AS scope,o.source_url AS source,
    o.observed_at AS observed,o.effective_on AS effective
  FROM receipts r LEFT JOIN quota_observations o ON o.idempotency_key=r.idempotency_key
    AND date(o.observed_at,'+8 hours')=? AND o.effective_on<=?
  ORDER BY julianday(o.observed_at) DESC,o.id DESC`;

export async function readQuotaHistory(db: ReconcileD1, catalog: CatalogRow[], today: string): Promise<QuotaHistory> {
  const day = await previousUpdateDay(db, today);
  const [result] = await db.batch([db.prepare(HISTORY_SQL).bind(day, day, day)]);
  const quotes = result.results as Quote[];
  const known = catalog.filter(fund => isISODate(fund.observedOn) && fund.observedOn <= day);
  const expected = known.reduce((n, fund) => n + (fund.venue === "otc" ? 2 : 1), 0);
  const catalogMatches = expected > 0 && quotes.every(row => row.expected === expected);
  const latest = new Map<string, Quote>();
  for (const row of quotes) {
    if (!row.code) continue;
    const key = [row.code, row.shareClass, row.currency, row.channel].join(":");
    if (!latest.has(key)) latest.set(key, row);
  }
  const rows = known.filter(fund => fund.venue === "otc").map(fund => {
    // Start empty. Neither today's quote nor a later seller verification can
    // establish a historical amount. Keep the historical data out of trial inputs.
    const { code, shareClass, currency, theme, name, manager } = fund;
    const row: HistoricalRow = { code, shareClass, currency, theme, name, manager,
      directStatus: null, agencyStatus: null, directDailyLimit: null, agencyDailyLimit: null,
      directTradeStatus: null, agencyTradeStatus: null, directLimitScope: null, agencyLimitScope: null,
      directQuoteSourceUrl: null, agencyQuoteSourceUrl: null };
    for (const channel of QUOTA_CHANNELS) {
      const verified = fund[`${channel}VerifiedOn`]?.slice(0, 10);
      const unavailable = fund[`${channel}UnavailableOn`]?.slice(0, 10);
      row[`${channel}Status`] = verified && isISODate(verified) && verified <= day ? "verified" :
        unavailable && isISODate(unavailable) && unavailable <= day ? "unavailable" : "unverified";
      const quote = latest.get([code, shareClass, currency, channel].join(":"));
      if (!quote) continue;
      row[`${channel}TradeStatus`] = quote.status;
      row[`${channel}DailyLimit`] = quote.amount;
      row[`${channel}QuoteSourceUrl`] = quote.source;
      row[`${channel}QuoteObservedAt`] = quote.observed;
      row[`${channel}QuoteEffectiveOn`] = quote.effective;
      row[`${channel}LimitScope`] = quote.scope;
    }
    return row;
  });
  return { day, receipt: quotes.length > 0, catalogMatches, rows: currentQuotaRows(rows, day) };
}
