import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const tmp = mkdtempSync(path.join(os.tmpdir(), "dca-read-d1-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "ledger.sqlite"));

describe("D1 DCA dashboard read", () => {
  it("matches SQLite's candidates, plans, history and managers", async () => {
    const { getDb } = await import("../db");
    const db = getDb();
    db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES('owner','owner@example.com','test','admin','2026-10-01'),('other-user','other@example.com','test','member','2026-10-01')").run();
    const { upsertDcaPlan, getDcaBoard, listDcaExecutionHistory } = await import("./index");
    const { createPendingSubscription } = await import("../ledger/pending");
    const { listNasdaqHoldingManagers } = await import("../ledger");
    const { readDcaDashboardD1 } = await import("./read-d1");
    const plan = upsertDcaPlan({ symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay", amount: 10, frequency: "daily", startDate: "2026-10-08" });
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error(plan.error);
    expect(createPendingSubscription({ symbol: "019547", account: "alipay", dcaPlanId: plan.id, executionOn: "2026-10-08", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 }).ok).toBe(true);
    const d1 = {
      prepare(sql: string) { return { sql, values: [] as unknown[], bind(...values: unknown[]) { return { sql, values }; } }; },
      async batch(statements: unknown[]) { return db.transaction(() => statements.map((item) => {
        const { sql, values } = item as { sql: string; values: unknown[] };
        return { results: db.prepare(sql).all(...values) };
      }))(); },
    };
    db.prepare(`INSERT INTO dca_plans(user_id,exposure,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at)
      VALUES('other-user','nasdaq','016452','A','agency','alipay',99,'daily','2026-10-08','active','2026-10-08')`).run();
    const result = await readDcaDashboardD1(d1, "owner");
    expect(result.board).toEqual(getDcaBoard("owner"));
    expect(result.records).toEqual(listDcaExecutionHistory("owner"));
    expect(result.board.plans.every((item) => item.symbol !== "016452")).toBe(true);
    expect(result.managers).toEqual(listNasdaqHoldingManagers());
  });
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));
