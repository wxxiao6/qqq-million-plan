import { quotaEvidenceUrl, type QuotaSummaryRow, QUOTA_CHANNELS, quotaRule } from '@/lib/nasdaq-quota-summary';
import { shiftISO } from '@/lib/format';
import type { ReconcileD1 } from '@/server/ledger/reconcile-d1';

type PriorQuote = { observed: number; id: number; code: string; shareClass: string; currency: string; channel: 'direct' | 'agency';
  state: 'limited' | 'paused' | 'open'; amount: number | null; day: string; source: string };

// Compare only actual observations, never a future notice or a missing quote.
export async function readQuotaChanges(db: ReconcileD1, funds: (QuotaSummaryRow & { name: string })[], today: string) {
  const [result] = await db.batch([db.prepare(`
    SELECT julianday(o.observed_at) AS observed,o.id,o.code,o.share_class AS shareClass,o.currency,o.channel_kind AS channel,o.status AS state,
      o.daily_limit AS amount,date(o.observed_at,'+8 hours') AS day,o.source_url AS source
    FROM quota_ingestion_runs r CROSS JOIN quota_observations o ON r.idempotency_key=o.idempotency_key
    WHERE r.status='accepted' AND date(r.observed_at,'+8 hours') BETWEEN ? AND ?
      AND date(o.observed_at,'+8 hours') BETWEEN ? AND ? AND o.effective_on <= date(o.observed_at,'+8 hours')
  `).bind(shiftISO(today,-7), shiftISO(today,-1), shiftISO(today,-7), shiftISO(today,-1))]);
  const previous = new Map<string, PriorQuote>();
  for (const quote of result.results as PriorQuote[]) {
    const key = `${quote.code}:${quote.shareClass}:${quote.currency}:${quote.channel}`;
    const last = previous.get(key);
    if (!last || quote.observed > last.observed || (quote.observed === last.observed && quote.id > last.id)) previous.set(key, quote);
  }
  return funds.flatMap(fund => QUOTA_CHANNELS.flatMap(channel => {
    const current = quotaRule(fund, channel, today);
    const last = previous.get(`${fund.code}:${fund.shareClass}:${fund.currency}:${channel}`);
    if (current.state === 'unknown' || !last || !quotaEvidenceUrl(last.source)) return [];
    const before = last.state === 'paused' ? 'paused' : last.amount == null ? 'open' : 'limited';
    if ((last.state === 'limited' && last.amount == null) || (current.state === before && (before !== 'limited' || last.amount === current.limit))) return [];
    const label = (state: string, limit: number | null) => state === 'paused' ? '暂停申购' : state === 'open' ? '开放，未披露上限' : `${fund.currency === 'USD' ? '$' : '¥'}${limit?.toLocaleString('zh-CN')}`;
    return [{ code: fund.code, name: fund.name, channel, day: last.day, source: last.source, currentSource: current.source!,
      before: label(before, last.amount), after: label(current.state, current.limit) }];
  }));
}
