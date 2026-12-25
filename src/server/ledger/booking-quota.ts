import { quotaBookingStart, scheduledMarketClosure } from '@/lib/us-stock-session';

export function bookingQuotaQuery(forPlan = false) {
  const identity = forPlan ? "code=p.symbol AND share_class=p.share_class AND channel_kind=p.channel_kind" : "code=? AND share_class=? AND channel_kind=?";
  return `SELECT status,daily_limit FROM quota_observations
  WHERE ${identity} AND currency='CNY'
    AND date(observed_at,'+8 hours')=? AND effective_on<=?
    AND NOT EXISTS(SELECT 1 FROM app_kv WHERE key='us-market-closed:'||?)
  ORDER BY observed_at DESC,effective_on DESC,rowid DESC LIMIT 1`;
}
export type BookingQuota = {status: string; daily_limit: number | null};
export function bookingDecision(date: string, today: string, amount: number, quota?: BookingQuota) {
  // Preserve historical imports preceding the change. Later installments only book on their own day.
  if (date < quotaBookingStart) return 'book';
  if (date < today || scheduledMarketClosure(date)) return 'skip';
  if (!quota) return 'wait';
  if (quota.status === 'limited' && quota.daily_limit != null && amount > quota.daily_limit) return 'review';
  return quota.status === 'open' || (quota.status === 'limited' && quota.daily_limit != null && amount <= quota.daily_limit) ? 'book' : 'skip';
}

export function quotaReviewInsert(planIdSql = "?") {
  return `INSERT INTO dca_quota_reviews(plan_id,execution_on,planned_amount,daily_limit)
    VALUES (${planIdSql},?,?,?) ON CONFLICT(plan_id,execution_on) DO NOTHING`;
}
