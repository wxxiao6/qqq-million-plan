ALTER TABLE dca_plans ADD COLUMN schedule_revision INTEGER NOT NULL DEFAULT 0;

CREATE TABLE dca_plan_revisions (
  plan_id INTEGER NOT NULL REFERENCES dca_plans(id) ON DELETE CASCADE,
  effective_on TEXT NOT NULL,
  schedule_start_on TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'biweekly', 'monthly')),
  weekday INTEGER,
  month_day INTEGER,
  fee_kind TEXT CHECK (fee_kind IN ('fixed', 'rate')),
  fee_value REAL,
  cutoff_period TEXT NOT NULL CHECK (cutoff_period IN ('before_15', 'after_15')),
  note TEXT,
  PRIMARY KEY (plan_id, effective_on)
);
