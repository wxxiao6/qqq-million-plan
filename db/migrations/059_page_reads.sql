-- All reads also work on 058. No query pins an index by name.
CREATE INDEX quota_announced ON quota_observations(effective_on)
  WHERE effective_on > date(observed_at,'+8 hours') AND source_type IN ('announcement_pdf','official_page');
CREATE INDEX quota_paused ON quota_observations(status,code,share_class,channel_kind,observed_at)
  WHERE currency='CNY' AND status='paused';
CREATE INDEX quota_same_day ON quota_observations(code,share_class,channel_kind,
  MAX(effective_on,date(observed_at,'+8 hours')),observed_at) WHERE currency='CNY';
CREATE INDEX seller_verification ON nasdaq_fund_sales_channels(code,channel_kind,verification_status,checked_at);
CREATE INDEX seller_evidence ON nasdaq_fund_sales_channels(code,(instr(seller,'蚂蚁')>0) DESC,seller)
  WHERE channel_kind='agency' AND verification_status='verified' AND evidence_url IS NOT NULL AND evidence_url<>'';
CREATE INDEX positions_symbol ON positions(symbol,user_id,exposure);
CREATE INDEX positions_recent ON positions(user_id,COALESCE(execution_on,recorded_on) DESC,id DESC);
CREATE INDEX positions_t_date ON positions(user_id,t_date);
