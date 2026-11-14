INSERT INTO users(id,email,password_hash,role,created_at)
VALUES ('t17-fixture-owner','t17-fixture','__FIXTURE_PASSWORD_HASH__','admin','2026-11-01T00:00:00Z');

INSERT INTO nasdaq_funds(code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order)
VALUES ('990001','合成纳指场外 A','合成基金公司','nasdaq_100','index','otc','CNY','https://example.invalid/fund','https://example.invalid/detail','2026-11-09','A','otc',10);

INSERT INTO dca_plans(id,exposure,symbol,share_class,channel_kind,account,amount,frequency,start_date,next_debit_date,status,updated_at,invested_total,imported_through,user_id)
VALUES
  (900001,'nasdaq','990001','A','agency','alipay',100,'daily','2026-11-09','2026-11-10','paused','2026-11-09T00:00:00Z',120,'2026-11-09','t17-fixture-owner'),
  (900002,'nasdaq','990001','A','agency','jd',20,'weekly','2026-11-09','2026-11-16','paused','2026-11-09T00:00:00Z',20,'2026-11-09','t17-fixture-owner');

INSERT INTO positions(id,account,exposure,symbol,shares,cost,status,recorded_on,updated_at,dca_plan_id,cash_debited,fee_amount,execution_on,cutoff_period,t_date,order_origin,user_id)
VALUES
  (910001,'alipay','nasdaq','990001',100,100,'settled','2026-11-09','2026-11-09T00:00:00Z',900001,100,0,'2026-11-09','before_15','2026-11-09','dca','t17-fixture-owner'),
  (910002,'alipay','nasdaq','990001',20,20,'settled','2026-11-09','2026-11-09T00:00:00Z',900001,20,0,'2026-11-09','before_15','2026-11-09','dca','t17-fixture-owner'),
  (910003,'jd','nasdaq','990001',NULL,20,'pending','2026-11-09','2026-11-09T00:00:00Z',900002,20,0,'2026-11-09','before_15',NULL,'dca','t17-fixture-owner');
