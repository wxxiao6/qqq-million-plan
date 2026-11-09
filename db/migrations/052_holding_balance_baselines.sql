CREATE TABLE holding_balance_baselines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id),
  account TEXT NOT NULL CHECK(account IN ('alipay','gf_direct','cmb','jd','other')),
  symbol TEXT NOT NULL REFERENCES funds(code),
  as_of TEXT NOT NULL,
  shares REAL NOT NULL CHECK(shares >= 0),
  cost_cents INTEGER NOT NULL CHECK(cost_cents >= 0 AND (shares > 0 OR cost_cents = 0)),
  created_at TEXT NOT NULL,
  preview_token TEXT NOT NULL,
  UNIQUE(user_id, preview_token)
);

CREATE INDEX idx_holding_balance_latest ON holding_balance_baselines(user_id, account, symbol, as_of DESC, id DESC);

CREATE VIEW latest_holding_balances AS
SELECT b.* FROM holding_balance_baselines b
WHERE b.id = (SELECT newer.id FROM holding_balance_baselines newer
  WHERE newer.user_id=b.user_id AND newer.account=b.account AND newer.symbol=b.symbol
  ORDER BY newer.as_of DESC, newer.id DESC LIMIT 1);

-- A pending order has no holding units. For estimated units only the economic
-- date is known. Verified orders carry the actual platform confirmation date.
CREATE VIEW fund_holding_coverage AS
SELECT p.id, p.user_id, p.account, p.symbol,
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
  p.order_origin,p.closed_on,p.auto_generated,p.user_id,NULL AS balance_as_of
FROM positions p
WHERE NOT EXISTS (
  SELECT 1 FROM fund_holding_coverage c JOIN latest_holding_balances b
    ON b.user_id=c.user_id AND b.account=c.account AND b.symbol=c.symbol
  WHERE c.id=p.id AND c.covered_on<=b.as_of
)
UNION ALL
SELECT -b.id,b.account,CASE WHEN f.is_nasdaq=1 THEN 'nasdaq' ELSE 'fund' END,b.symbol,b.shares,
  b.cost_cents/100.0,'settled',NULL,b.as_of,NULL,NULL,0,0,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,b.user_id,b.as_of
FROM latest_holding_balances b JOIN funds f ON f.code=b.symbol
WHERE b.shares>0;

DROP VIEW nav_sync_funds;
CREATE VIEW nav_sync_funds AS
SELECT code FROM nasdaq_funds
UNION
SELECT f.code FROM funds f JOIN portfolio_valuation_positions p ON p.symbol=f.code
WHERE p.exposure IN ('nasdaq','fund') AND p.status IN ('settled','pending')
UNION
SELECT f.code FROM funds f JOIN dca_plans p ON p.symbol=f.code
WHERE p.exposure='nasdaq' AND p.status='active' AND p.ended_at IS NULL;
