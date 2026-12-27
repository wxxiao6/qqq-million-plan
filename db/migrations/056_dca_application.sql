-- Keep the scheduled period as the idempotency key. Never infer missing history.
ALTER TABLE positions ADD COLUMN application_on TEXT;
ALTER TABLE dca_plans ADD COLUMN first_application_on TEXT;
ALTER TABLE dca_plans ADD COLUMN first_cutoff_period TEXT CHECK (first_cutoff_period IN ('before_15','after_15'));
ALTER TABLE dca_plans ADD COLUMN first_execution_on TEXT;
CREATE INDEX idx_positions_application ON positions(user_id,COALESCE(platform_key,account),symbol,COALESCE(application_on,execution_on));

-- Block reversed dates even when a caller bypasses the preview or updates a receipt directly.
CREATE TRIGGER positions_application_insert BEFORE INSERT ON positions
WHEN NEW.exposure IN ('nasdaq','fund') AND NEW.t_date < COALESCE(NEW.application_on,NEW.execution_on)
BEGIN
  SELECT RAISE(ABORT,'T precedes application');
END;
CREATE TRIGGER positions_application_update BEFORE UPDATE OF application_on,execution_on,t_date ON positions
WHEN NEW.exposure IN ('nasdaq','fund') AND NEW.t_date < COALESCE(NEW.application_on,NEW.execution_on)
BEGIN
  SELECT RAISE(ABORT,'T precedes application');
END;
