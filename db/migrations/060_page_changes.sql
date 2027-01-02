-- A monotone invalidation counter, not a snapshot or user cache. Only a
-- single active admin is supported. Never expose private ticks to guests.
-- Coalesce bulk changes within each second. The reader treats an unsettled
-- second as uncacheable. Keep the two seed rows LAST so an incomplete
-- migration cannot make a page appear unchanged.
CREATE TABLE page_changes (
  private INTEGER PRIMARY KEY CHECK (private IN (0,1)),
  touched INTEGER NOT NULL,
  revision INTEGER NOT NULL
);
CREATE TRIGGER page_app_kv_insert AFTER INSERT ON app_kv BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_app_kv_update AFTER UPDATE ON app_kv BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_app_kv_delete AFTER DELETE ON app_kv BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_funds_insert AFTER INSERT ON nasdaq_funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_funds_update AFTER UPDATE ON nasdaq_funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_funds_delete AFTER DELETE ON nasdaq_funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_sales_channels_insert AFTER INSERT ON nasdaq_fund_sales_channels BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_sales_channels_update AFTER UPDATE ON nasdaq_fund_sales_channels BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_sales_channels_delete AFTER DELETE ON nasdaq_fund_sales_channels BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_observations_insert AFTER INSERT ON nasdaq_fund_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_observations_update AFTER UPDATE ON nasdaq_fund_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nasdaq_fund_observations_delete AFTER DELETE ON nasdaq_fund_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_history_insert AFTER INSERT ON fund_nav_history BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_history_update AFTER UPDATE ON fund_nav_history BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_history_delete AFTER DELETE ON fund_nav_history BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_current_insert AFTER INSERT ON quota_current BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_current_update AFTER UPDATE ON quota_current BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_current_delete AFTER DELETE ON quota_current BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_observations_insert AFTER INSERT ON quota_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_observations_update AFTER UPDATE ON quota_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_observations_delete AFTER DELETE ON quota_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_exchange_observations_insert AFTER INSERT ON quota_exchange_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_exchange_observations_update AFTER UPDATE ON quota_exchange_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_exchange_observations_delete AFTER DELETE ON quota_exchange_observations BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_ingestion_runs_insert AFTER INSERT ON quota_ingestion_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_ingestion_runs_update AFTER UPDATE ON quota_ingestion_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_ingestion_runs_delete AFTER DELETE ON quota_ingestion_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_collection_runs_insert AFTER INSERT ON quota_collection_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_collection_runs_update AFTER UPDATE ON quota_collection_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_quota_collection_runs_delete AFTER DELETE ON quota_collection_runs BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=0 AND touched<>unixepoch();
END;
CREATE TRIGGER page_funds_insert AFTER INSERT ON funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_funds_update AFTER UPDATE ON funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_funds_delete AFTER DELETE ON funds BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nav_snapshots_insert AFTER INSERT ON nav_snapshots BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nav_snapshots_update AFTER UPDATE ON nav_snapshots BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_nav_snapshots_delete AFTER DELETE ON nav_snapshots BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_positions_insert AFTER INSERT ON positions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_positions_update AFTER UPDATE ON positions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_positions_delete AFTER DELETE ON positions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plans_insert AFTER INSERT ON dca_plans BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plans_update AFTER UPDATE ON dca_plans BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plans_delete AFTER DELETE ON dca_plans BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plan_revisions_insert AFTER INSERT ON dca_plan_revisions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plan_revisions_update AFTER UPDATE ON dca_plan_revisions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_plan_revisions_delete AFTER DELETE ON dca_plan_revisions BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_quota_reviews_insert AFTER INSERT ON dca_quota_reviews BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_quota_reviews_update AFTER UPDATE ON dca_quota_reviews BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_dca_quota_reviews_delete AFTER DELETE ON dca_quota_reviews BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_purchase_platforms_insert AFTER INSERT ON purchase_platforms BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_purchase_platforms_update AFTER UPDATE ON purchase_platforms BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_purchase_platforms_delete AFTER DELETE ON purchase_platforms BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_user_settings_insert AFTER INSERT ON user_settings BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_user_settings_update AFTER UPDATE ON user_settings BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_user_settings_delete AFTER DELETE ON user_settings BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_platform_reconciliation_rows_insert AFTER INSERT ON platform_reconciliation_rows BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_platform_reconciliation_rows_update AFTER UPDATE ON platform_reconciliation_rows BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_platform_reconciliation_rows_delete AFTER DELETE ON platform_reconciliation_rows BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_holding_balance_baselines_insert AFTER INSERT ON holding_balance_baselines BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_holding_balance_baselines_update AFTER UPDATE ON holding_balance_baselines BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_holding_balance_baselines_delete AFTER DELETE ON holding_balance_baselines BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_sync_insert AFTER INSERT ON fund_nav_sync BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_sync_update AFTER UPDATE ON fund_nav_sync BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
CREATE TRIGGER page_fund_nav_sync_delete AFTER DELETE ON fund_nav_sync BEGIN
  UPDATE page_changes SET touched=unixepoch(), revision=revision+1 WHERE private=1 AND touched<>unixepoch();
END;
INSERT INTO page_changes VALUES(0,0,0),(1,0,0);
