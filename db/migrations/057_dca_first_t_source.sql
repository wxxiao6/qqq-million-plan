-- A later receipt may correct an inferred T. Older plans have no reliable
-- provenance, so keep their source unknown rather than reclassifying them.
ALTER TABLE dca_plans ADD COLUMN first_t_source TEXT CHECK (first_t_source IN ('platform','inferred'));
