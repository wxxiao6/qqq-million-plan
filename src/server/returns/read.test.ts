import { expect, it } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { localFundDatabase } from "@/server/funds/database";
import { summarizeHoldingAssets } from "@/lib/holding-asset-history";
import { summarizeHoldingReturnHistory } from "@/lib/holding-return-history";
import { readHoldingReturnHistory } from "./read";

const fixture = isolatedLedger();

it("reads owner-scoped raw holdings, authoritative NAVs, and the dated baseline through the shared D1 adapter", async () => {
  fixture.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at) VALUES
    ('trend-owner','owner@example.invalid','fixture','admin','2026-11-01'),
    ('trend-member','member@example.invalid','fixture','member','2026-11-01');
    INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,t_date,confirmed_on,user_id)
    VALUES ('jd','nasdaq','016452',100,1000,'settled','2026-11-02','2026-11-02','2026-11-02','2026-11-03','trend-owner'),
      ('alipay','nasdaq','016452',50,500,'settled','2026-11-02','2026-11-02','2026-11-02','2026-11-03','trend-member'),
      ('jd','nasdaq','016452',NULL,100,'pending','2026-11-02','2026-11-02','2026-11-02',NULL,'trend-owner');
    INSERT INTO holding_balance_baselines(user_id,account,symbol,as_of,shares,cost_cents,created_at,preview_token)
    VALUES ('trend-owner','jd','016452','2026-11-03',120,120000,'2026-11-03','test');
    INSERT INTO nav_snapshots(symbol,as_of,nav,source) VALUES ('016452','2026-11-02',10,'manual'),('016452','2026-11-03',11,'manual');
    INSERT INTO fund_nav_history(code,nav_date,nav,source,source_url,fetched_at) VALUES
      ('016452','2026-11-03',99,'secondary','fixture','2026-11-04T06:00:00Z'),
      ('016452','2026-11-04',2,'older','fixture','2026-11-05T04:00:00Z'),
      ('016452','2026-11-04',12,'newer','fixture','2026-11-05T06:00:00Z');
  `);
  const before = fixture.db.prepare("SELECT total_changes() AS n").get();
  const result = await readHoldingReturnHistory(localFundDatabase(fixture.db), "trend-owner", "2026-11-06");
  const trend = summarizeHoldingReturnHistory(result.dates, result.series);
  expect(result.series.map(({ account }) => account)).toEqual(["jd"]);
  expect(trend.points.map(({ daily }) => daily)).toEqual([0, 100, 120]);
  expect(trend.pendingCash).toBe(100);
  expect(result.series[0].assets).toBeUndefined();
  const holdings = await readHoldingReturnHistory(localFundDatabase(fixture.db), "trend-owner", "2026-11-06", { includeAssets: true });
  expect(summarizeHoldingReturnHistory(holdings.dates, holdings.series)).toEqual(trend);
  expect(summarizeHoldingAssets(holdings.series, 7).points.map(p => p.total)).toEqual([100, 1420, 1540, 1540, 1540]);
  expect(fixture.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
});

it("keeps each named platform's units and dated calibrations separate from legacy other", async () => {
  const a = "named:11111111-1111-4111-8111-111111111111";
  const b = "named:22222222-2222-4222-8222-222222222222";
  fixture.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at)
    VALUES ('trend-owner','owner@example.invalid','fixture','admin','2026-11-01');`);
  const savePlatform = fixture.db.prepare(`INSERT INTO purchase_platforms(key,user_id,name,normalized_name,created_at)
    VALUES (?,'trend-owner',?,?,'2026-11-01')`);
  savePlatform.run(a, "第一渠道", "第一渠道");
  savePlatform.run(b, "第二渠道", "第二渠道");
  const addPosition = fixture.db.prepare(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,user_id,platform_key)
    VALUES ('other','nasdaq','016452',?,?,'settled','2026-11-02','2026-11-02','trend-owner',?)`);
  addPosition.run(100, 1000, a);
  addPosition.run(20, 200, b);
  addPosition.run(7, 70, null);
  fixture.db.prepare(`INSERT INTO holding_balance_baselines(user_id,account,symbol,as_of,shares,cost_cents,created_at,preview_token,platform_key)
    VALUES ('trend-owner','other','016452','2026-11-03',120,120000,'2026-11-03','test',?)`).run(a);
  fixture.db.exec(`INSERT INTO nav_snapshots(symbol,as_of,nav,source)
    VALUES ('016452','2026-11-02',10,'manual'),('016452','2026-11-03',11,'manual'),('016452','2026-11-04',12,'manual');`);

  const result = await readHoldingReturnHistory(localFundDatabase(fixture.db), "trend-owner", "2026-11-06");
  expect(result.series).toHaveLength(3);
  expect(result.series.every(({ account }) => account === "other")).toBe(true);
  const last = (key: string | undefined) => summarizeHoldingReturnHistory(result.dates,
    result.series.filter(({ platformKey }) => platformKey === key)).points.at(-1);
  expect(last(a)).toMatchObject({ daily: 120, cumulative: 220 });
  expect(last(b)).toMatchObject({ daily: 20, cumulative: 40 });
  expect(last(undefined)).toMatchObject({ daily: 7, cumulative: 14 });
});

it("carries a pre-window NAV, with a closed subscription counted only during its pending interval", async () => {
  fixture.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('asset-owner','asset@example.invalid','fixture','admin','2026-09-01');
    INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,execution_on,closed_on,user_id)
    VALUES ('jd','nasdaq','016452',10,100,'settled','2026-09-01','2026-09-01',NULL,NULL,'asset-owner'),
      ('jd','nasdaq','016452',NULL,17,'cancelled','2026-11-03','2026-11-05','2026-11-03','2026-11-05','asset-owner');
    INSERT INTO nav_snapshots(symbol,as_of,nav,source) VALUES ('016452','2026-09-21',13,'manual');`);
  const history = await readHoldingReturnHistory(localFundDatabase(fixture.db), "asset-owner", "2026-11-06", { includeAssets: true });
  expect(summarizeHoldingAssets(history.series, 30).points).toHaveLength(30);
  expect(summarizeHoldingAssets(history.series, 7).points.map(p => p.total)).toEqual([130, 130, 130, 147, 147, 130, 130]);
});
