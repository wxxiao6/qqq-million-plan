import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const tmp = mkdtempSync(path.join(os.tmpdir(), "catalog-d1-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "ledger.sqlite"));

describe("D1 catalog", () => {
  it("matches the local SQLite catalog, including seller and quota projections", async () => {
    // Load DB-dependent modules only after setting the isolated database path.
    const { getDb } = await import("../db");
    const { listNasdaqFunds } = await import("./catalog");
    const { listNasdaqFundsD1 } = await import("./catalog-runtime");
    const db = getDb();
    db.prepare(`INSERT INTO quota_current (code, share_class, channel_kind, status, daily_limit, currency, quota_scope, effective_on, observed_at, source_url, source_provider, updated_at)
      VALUES ('016452','A','direct','limited',123,'CNY','test','2026-10-29','2026-10-29T00:00:00Z','https://example.com','test','2026-10-29T00:00:00Z')
      ON CONFLICT(code,share_class,channel_kind) DO UPDATE SET status=excluded.status, daily_limit=excluded.daily_limit,
        effective_on=excluded.effective_on, observed_at=excluded.observed_at`).run();
    db.exec(`
      INSERT INTO nasdaq_fund_observations(code,nav,nav_date,daily_change_pct,source_url,updated_at)
      VALUES ('016452',2.1,'2026-11-13',1.2,'https://example.com','2026-11-14')
      ON CONFLICT(code) DO UPDATE SET nav=excluded.nav,nav_date=excluded.nav_date,daily_change_pct=excluded.daily_change_pct;
      INSERT INTO fund_nav_history(code,nav_date,nav,daily_change_pct,source,source_url,fetched_at)
      VALUES ('016452','2026-11-16',2.2,NULL,'tiantian','https://example.com','2026-11-17T01:00:00Z');
      INSERT INTO nav_snapshots(symbol,as_of,nav,source) VALUES ('016452','2026-11-17',3,'manual');
    `);
    const d1 = {
      prepare(sql: string) { return sql; },
      async batch(statements: unknown[]) {
        return db.transaction(() => statements.map((sql) => ({ results: db.prepare(sql as string).all() })))();
      },
    };
    const expected = listNasdaqFunds(db);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.find((fund) => fund.code === "016452")).toMatchObject({
      directDailyLimit: 123, directQuoteEffectiveOn: "2026-10-29", directQuoteObservedAt: "2026-10-29T00:00:00Z",
      nav: 2.2, navDate: "2026-11-16", dailyChangePct: null,
    });
    expect(await listNasdaqFundsD1(d1)).toEqual(expected);
    expect(expected.filter((fund) => fund.theme === "sp500").map((fund) => fund.code)).toEqual(["007721", "007722"]);
    expect(db.prepare("SELECT code,is_nasdaq FROM funds WHERE code IN ('007721','007722') ORDER BY code").all()).toEqual([
      { code: "007721", is_nasdaq: 0 }, { code: "007722", is_nasdaq: 0 },
    ]);
    expect(db.prepare("SELECT code FROM nav_sync_funds WHERE code IN ('007721','007722') ORDER BY code").all()).toEqual([
      { code: "007721" }, { code: "007722" },
    ]);
  });
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));
