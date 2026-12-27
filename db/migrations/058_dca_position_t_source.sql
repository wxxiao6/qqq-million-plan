-- Per-installment evidence is independent of the debit and the plan's initial
-- estimate. Do not infer provenance from existing values or verified cash.
ALTER TABLE positions ADD COLUMN t_date_source TEXT CHECK (t_date_source IN ('platform','inferred'));

-- Run after the 056 validation of reversed dates. ABORT rolls back the statement.
CREATE TRIGGER positions_keep_platform_t AFTER UPDATE OF t_date,t_date_source ON positions
WHEN OLD.dca_plan_id IS NOT NULL AND OLD.t_date_source='platform'
  AND (NEW.t_date IS NOT OLD.t_date OR NEW.t_date_source IS NOT OLD.t_date_source)
BEGIN
  SELECT RAISE(ABORT,'conflicting platform subscription date');
END;
