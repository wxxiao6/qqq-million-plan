CREATE TABLE platform_reconciliation_batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  updated_rows INTEGER NOT NULL,
  duplicate_rows INTEGER NOT NULL,
  conflict_rows INTEGER NOT NULL,
  unmatched_rows INTEGER NOT NULL,
  invalid_rows INTEGER NOT NULL
);
CREATE INDEX idx_platform_reconciliation_batches_user ON platform_reconciliation_batches(user_id,created_at DESC);

CREATE TABLE platform_reconciliation_rows (
  batch_id TEXT NOT NULL REFERENCES platform_reconciliation_batches(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  position_id INTEGER NOT NULL,
  account TEXT NOT NULL,
  symbol TEXT NOT NULL,
  execution_on TEXT NOT NULL,
  platform_reference TEXT,
  input_signature TEXT NOT NULL,
  cash_cents INTEGER NOT NULL,
  fee_cents INTEGER NOT NULL,
  shares REAL NOT NULL,
  t_date TEXT NOT NULL,
  confirmed_on TEXT NOT NULL,
  cutoff_period TEXT NOT NULL,
  PRIMARY KEY (user_id,position_id)
);
CREATE INDEX idx_platform_reconciliation_rows_batch ON platform_reconciliation_rows(batch_id,user_id,position_id);
CREATE UNIQUE INDEX idx_platform_reconciliation_rows_reference
  ON platform_reconciliation_rows(user_id,account,platform_reference) WHERE platform_reference IS NOT NULL;
