CREATE TABLE IF NOT EXISTS dca_transaction_import_batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('file', 'paste')),
  imported_at TEXT NOT NULL,
  total_rows INTEGER NOT NULL CHECK (total_rows >= 0),
  updated_rows INTEGER NOT NULL CHECK (updated_rows >= 0),
  duplicate_rows INTEGER NOT NULL CHECK (duplicate_rows >= 0),
  conflict_rows INTEGER NOT NULL CHECK (conflict_rows >= 0),
  unmatched_rows INTEGER NOT NULL CHECK (unmatched_rows >= 0),
  error_rows INTEGER NOT NULL CHECK (error_rows >= 0)
);

ALTER TABLE positions ADD COLUMN dca_import_batch_id TEXT REFERENCES dca_transaction_import_batches(id);
CREATE INDEX idx_positions_dca_import_batch ON positions(dca_import_batch_id);
