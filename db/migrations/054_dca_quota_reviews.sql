-- A quota exception is a scheduled installment, not evidence of a debit.
CREATE TABLE dca_quota_reviews (
  plan_id INTEGER NOT NULL REFERENCES dca_plans(id),
  execution_on TEXT NOT NULL,
  planned_amount REAL NOT NULL,
  daily_limit REAL NOT NULL CHECK (daily_limit >= 0 AND planned_amount > daily_limit),
  outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending','debited','not_debited')),
  PRIMARY KEY (plan_id, execution_on)
);
CREATE INDEX dca_quota_reviews_attention ON dca_quota_reviews(outcome,execution_on);

-- Recover only the two explicitly provisional 30 Nov repairs. Never change their ledger amounts.
WITH repaired AS (
 SELECT p.id,x.execution_on, COALESCE((SELECT r.amount FROM dca_plan_revisions r WHERE r.plan_id=p.id
   AND r.effective_on<=x.execution_on ORDER BY r.effective_on DESC LIMIT 1),p.amount) AS planned,
   (SELECT CASE WHEN q.status='limited' THEN q.daily_limit END FROM quota_observations q WHERE q.code=p.symbol
    AND q.share_class=p.share_class AND q.channel_kind=p.channel_kind AND q.currency='CNY'
    AND date(q.observed_at,'+8 hours')=x.execution_on AND q.effective_on<=x.execution_on
    ORDER BY q.observed_at DESC,q.effective_on DESC,q.rowid DESC LIMIT 1) AS cap
 FROM positions x JOIN dca_plans p ON p.id=x.dca_plan_id
 WHERE x.execution_on='2026-11-30' AND p.symbol IN ('000834','008971') AND p.channel_kind='direct'
   AND x.note='按当日直销上限补记，实际扣款待核对' AND x.status IN ('pending','settled') AND x.auto_generated=1
)
INSERT INTO dca_quota_reviews(plan_id,execution_on,planned_amount,daily_limit)
 SELECT DISTINCT id,execution_on,planned,cap FROM repaired WHERE planned>cap;
