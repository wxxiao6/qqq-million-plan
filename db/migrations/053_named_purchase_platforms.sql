-- Named platforms use the legacy-compatible 'other' account and a stable owner-scoped key.
CREATE TABLE purchase_platforms (
  key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 32),
  normalized_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, normalized_name)
);

ALTER TABLE dca_plans ADD COLUMN platform_key TEXT REFERENCES purchase_platforms(key)
  CHECK(platform_key IS NULL OR account='other');

CREATE TRIGGER dca_platform_insert BEFORE INSERT ON dca_plans
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

CREATE TRIGGER dca_platform_update BEFORE UPDATE OF platform_key,user_id ON dca_plans
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

ALTER TABLE positions ADD COLUMN platform_key TEXT REFERENCES purchase_platforms(key)
  CHECK(platform_key IS NULL OR account='other');

CREATE TRIGGER position_platform_insert BEFORE INSERT ON positions
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

CREATE TRIGGER position_platform_update BEFORE UPDATE OF platform_key,user_id ON positions
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

ALTER TABLE holding_balance_baselines ADD COLUMN platform_key TEXT REFERENCES purchase_platforms(key)
  CHECK(platform_key IS NULL OR account='other');

CREATE TRIGGER balance_platform_insert BEFORE INSERT ON holding_balance_baselines
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

CREATE TRIGGER balance_platform_update BEFORE UPDATE OF platform_key,user_id ON holding_balance_baselines
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

ALTER TABLE platform_reconciliation_rows ADD COLUMN platform_key TEXT REFERENCES purchase_platforms(key)
  CHECK(platform_key IS NULL OR account='other');

CREATE TRIGGER receipt_platform_insert BEFORE INSERT ON platform_reconciliation_rows
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

CREATE TRIGGER receipt_platform_update BEFORE UPDATE OF platform_key,user_id ON platform_reconciliation_rows
WHEN NEW.platform_key IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM purchase_platforms p WHERE p.key=NEW.platform_key AND p.user_id=NEW.user_id
)
BEGIN
  SELECT RAISE(ABORT, 'purchase platform owner mismatch');
END;

CREATE UNIQUE INDEX idx_dca_named_active ON dca_plans(platform_key,symbol)
  WHERE platform_key IS NOT NULL AND exposure='nasdaq' AND ended_at IS NULL;
CREATE INDEX idx_positions_effective_platform ON positions(user_id,COALESCE(platform_key,account),symbol,execution_on);
CREATE INDEX idx_holding_balance_effective_latest ON holding_balance_baselines(user_id,COALESCE(platform_key,account),symbol,as_of DESC,id DESC);

DROP INDEX idx_platform_reconciliation_rows_reference;
CREATE UNIQUE INDEX idx_platform_reconciliation_rows_reference
  ON platform_reconciliation_rows(user_id,COALESCE(platform_key,account),platform_reference) WHERE platform_reference IS NOT NULL;

DROP VIEW portfolio_valuation_positions;
DROP VIEW fund_holding_coverage;
DROP VIEW latest_holding_balances;
CREATE VIEW latest_holding_balances AS
SELECT b.* FROM holding_balance_baselines b
WHERE b.id = (SELECT newer.id FROM holding_balance_baselines newer
  WHERE newer.user_id=b.user_id AND COALESCE(newer.platform_key,newer.account)=COALESCE(b.platform_key,b.account) AND newer.symbol=b.symbol
  ORDER BY newer.as_of DESC, newer.id DESC LIMIT 1);

-- A pending order has no holding units. For estimated units only the economic
-- date is known. Verified orders carry the actual platform confirmation date.
CREATE VIEW fund_holding_coverage AS
SELECT p.id, p.user_id, p.account, p.platform_key, p.symbol,
  CASE
    WHEN p.status <> 'settled' OR p.shares IS NULL THEN NULL
    WHEN p.t_date IS NOT NULL AND p.auto_generated=0 AND p.t_nav IS NULL
      THEN MAX(p.t_date, COALESCE(p.confirmed_on,p.t_date))
    WHEN p.t_date IS NOT NULL THEN p.t_date
    WHEN p.execution_on IS NOT NULL OR p.order_origin IS NOT NULL OR p.dca_plan_id IS NOT NULL
      THEN CASE WHEN p.auto_generated=0 AND p.t_nav IS NULL THEN p.confirmed_on END
    ELSE p.recorded_on
  END AS covered_on
FROM positions p
WHERE p.exposure IN ('nasdaq','fund');

-- Keep the position ledger intact. Only reads of the current portfolio
-- substitute the active platform balance for the history it covers.
CREATE VIEW portfolio_valuation_positions AS
SELECT p.id,p.account,p.exposure,p.symbol,p.shares,p.cost,p.status,p.note,p.recorded_on,p.expected_confirm_on,
  p.dca_plan_id,p.cash_debited,p.fee_amount,p.t_nav,p.confirmed_on,p.execution_on,p.cutoff_period,p.t_date,
  p.order_origin,p.closed_on,p.auto_generated,p.user_id,NULL AS balance_as_of,p.platform_key
FROM positions p
WHERE NOT EXISTS (
  SELECT 1 FROM fund_holding_coverage c JOIN latest_holding_balances b
    ON b.user_id=c.user_id AND COALESCE(b.platform_key,b.account)=COALESCE(c.platform_key,c.account) AND b.symbol=c.symbol
  WHERE c.id=p.id AND c.covered_on<=b.as_of
)
UNION ALL
SELECT -b.id,b.account,CASE WHEN f.is_nasdaq=1 THEN 'nasdaq' ELSE 'fund' END,b.symbol,b.shares,
  b.cost_cents/100.0,'settled',NULL,b.as_of,NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,b.user_id,b.as_of,b.platform_key
FROM latest_holding_balances b JOIN funds f ON f.code=b.symbol
WHERE b.shares>0;
