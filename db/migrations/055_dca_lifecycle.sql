-- A quota exception is a scheduled installment, not evidence of a debit.
CREATE TABLE IF NOT EXISTS dca_quota_reviews (
  plan_id INTEGER NOT NULL REFERENCES dca_plans(id),
  execution_on TEXT NOT NULL,
  planned_amount REAL NOT NULL,
  daily_limit REAL NOT NULL CHECK (daily_limit >= 0 AND planned_amount > daily_limit),
  outcome TEXT NOT NULL DEFAULT 'pending' CHECK(outcome IN ('pending','debited','not_debited')),
  PRIMARY KEY (plan_id, execution_on)
);
CREATE INDEX IF NOT EXISTS dca_quota_reviews_attention ON dca_quota_reviews(outcome,execution_on);

-- Additive only. Leave older records, including previously settled estimates, untouched.
ALTER TABLE positions ADD COLUMN recorded_at TEXT;
ALTER TABLE nav_snapshots ADD COLUMN received_at TEXT;
ALTER TABLE dca_plans ADD COLUMN first_t_date TEXT;
ALTER TABLE positions ADD COLUMN nav_received_at TEXT;
ALTER TABLE dca_quota_reviews ADD COLUMN t_date TEXT;
CREATE INDEX IF NOT EXISTS positions_plan_execution ON positions(dca_plan_id,execution_on);
CREATE INDEX IF NOT EXISTS quota_booking_lookup ON quota_observations(code,share_class,channel_kind,observed_at);

-- Protect new writes without imposing a unique index on historical data.
CREATE TRIGGER dca_single_execution BEFORE INSERT ON positions
WHEN NEW.dca_plan_id IS NOT NULL AND NEW.execution_on IS NOT NULL AND EXISTS (
  SELECT 1 FROM positions p WHERE p.dca_plan_id=NEW.dca_plan_id
    AND COALESCE(p.execution_on,p.recorded_on)=NEW.execution_on
  UNION ALL
  SELECT 1 FROM dca_quota_reviews r WHERE r.plan_id=NEW.dca_plan_id
    AND r.execution_on=NEW.execution_on AND r.outcome='not_debited'
)
BEGIN
  SELECT RAISE(ABORT,'duplicate DCA execution');
END;

-- Today's collection only applies to its own day. A published future rule
-- starts on its effective day. Never apply today's cap to an earlier order.
CREATE VIEW dca_booking_quotes AS
SELECT code,share_class,channel_kind,status,daily_limit,effective_on,observed_at,
       MAX(effective_on,date(observed_at,'+8 hours')) AS applies_on
FROM (
  SELECT code,share_class,channel_kind,status,daily_limit,effective_on,observed_at
  FROM quota_current WHERE currency='CNY' AND source_provider<>'seed'
  UNION ALL
  SELECT q.code,q.share_class,q.channel_kind,q.status,q.daily_limit,q.effective_on,q.observed_at
  FROM quota_observations q JOIN quota_ingestion_runs r USING(idempotency_key)
  WHERE q.currency='CNY' AND r.status='accepted'
);

-- Radar data can precede the first holding. Attach just this order's cached
-- price. A manual price or an existing valuation snapshot stays authoritative.
CREATE TRIGGER dca_attach_cached_nav AFTER INSERT ON positions
WHEN NEW.dca_plan_id IS NOT NULL AND NEW.status='pending' AND NEW.t_date IS NOT NULL
BEGIN
  UPDATE dca_quota_reviews SET outcome='debited'
    WHERE NEW.auto_generated=0 AND plan_id=NEW.dca_plan_id AND execution_on=NEW.execution_on AND outcome='pending';
  INSERT OR IGNORE INTO nav_snapshots(symbol,as_of,nav,source,nav_change_pct,source_url,received_at)
  SELECT code,nav_date,nav,source,daily_change_pct,source_url,fetched_at
    FROM fund_nav_history WHERE code=NEW.symbol AND nav_date=NEW.t_date
    ORDER BY fetched_at DESC LIMIT 1;
END;

-- A cap or suspension published after midnight can still put a provisional entry on hold.
-- Only new, unsettled automatic entries qualify. Do not rewrite earlier books.
CREATE VIEW dca_late_limits AS
SELECT d.id AS plan_id,p.execution_on,p.cash_debited AS planned_amount,p.t_date,d.symbol,d.share_class,d.channel_kind
FROM positions p JOIN dca_plans d ON d.id=p.dca_plan_id AND d.symbol=p.symbol
WHERE p.status='pending' AND p.auto_generated=1 AND p.recorded_at IS NOT NULL;

CREATE TRIGGER dca_quota_insert AFTER INSERT ON quota_current
WHEN NEW.currency='CNY' AND NEW.source_provider<>'seed' AND (NEW.status='paused' OR (NEW.status='limited' AND NEW.daily_limit IS NOT NULL))
BEGIN
  INSERT INTO dca_quota_reviews(plan_id,execution_on,planned_amount,daily_limit,t_date)
    SELECT plan_id,execution_on,planned_amount,CASE WHEN NEW.status='paused' THEN 0 ELSE NEW.daily_limit END,t_date
    FROM dca_late_limits
    WHERE symbol=NEW.code AND share_class=NEW.share_class AND channel_kind=NEW.channel_kind
      AND (NEW.status='paused' OR planned_amount>NEW.daily_limit) AND t_date=MAX(NEW.effective_on,date(NEW.observed_at,'+8 hours'))
    ON CONFLICT(plan_id,execution_on) DO UPDATE SET daily_limit=excluded.daily_limit
    WHERE dca_quota_reviews.outcome='pending' AND dca_quota_reviews.planned_amount>excluded.daily_limit;
END;

CREATE TRIGGER dca_quota_update AFTER UPDATE ON quota_current
WHEN NEW.currency='CNY' AND NEW.source_provider<>'seed' AND (NEW.status='paused' OR (NEW.status='limited' AND NEW.daily_limit IS NOT NULL))
BEGIN
  INSERT INTO dca_quota_reviews(plan_id,execution_on,planned_amount,daily_limit,t_date)
    SELECT plan_id,execution_on,planned_amount,CASE WHEN NEW.status='paused' THEN 0 ELSE NEW.daily_limit END,t_date
    FROM dca_late_limits
    WHERE symbol=NEW.code AND share_class=NEW.share_class AND channel_kind=NEW.channel_kind
      AND (NEW.status='paused' OR planned_amount>NEW.daily_limit) AND t_date=MAX(NEW.effective_on,date(NEW.observed_at,'+8 hours'))
    ON CONFLICT(plan_id,execution_on) DO UPDATE SET daily_limit=excluded.daily_limit
    WHERE dca_quota_reviews.outcome='pending' AND dca_quota_reviews.planned_amount>excluded.daily_limit;
END;

-- A genuine receipt or explicit failure resolves a provisional review on the original row.
CREATE TRIGGER dca_review_outcome AFTER UPDATE OF status,auto_generated ON positions
WHEN NEW.dca_plan_id IS NOT NULL AND (NEW.auto_generated=0 OR NEW.status IN ('failed','cancelled'))
BEGIN
  UPDATE dca_quota_reviews SET outcome=CASE WHEN NEW.status IN ('failed','cancelled') THEN 'not_debited' ELSE 'debited' END
    WHERE plan_id=NEW.dca_plan_id AND execution_on=NEW.execution_on AND outcome='pending';
END;
