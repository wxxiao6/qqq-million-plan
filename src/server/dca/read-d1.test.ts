import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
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
    const insertPlan = db.prepare(`INSERT INTO dca_plans(user_id,exposure,symbol,share_class,channel_kind,account,amount,frequency,weekday,month_day,start_date,status,updated_at)
      VALUES('owner','nasdaq','019547','A',?,?,?,?,?,?,?,?,?)`);
    const frequencies = ["daily", "weekly", "biweekly", "monthly"] as const;
    for (let index = 0; index < 80; index++) {
      const channel = index % 4 === 3 ? "direct" : "agency";
      const account = channel === "direct" ? "gf_direct" : (["alipay", "jd", "cmb"][index % 3]);
      insertPlan.run(channel, account, 50 + index, frequencies[index % frequencies.length], index % 7 + 1, index % 28 + 1,
        "2026-10-01", index % 5 === 0 ? "paused" : "active", "2026-10-01");
    }
    db.prepare(`INSERT INTO dca_plans(user_id,exposure,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at)
      VALUES('other-user','nasdaq','016452','A','agency','alipay',99,'daily','2026-10-08','active','2026-10-08')`).run();

    const runtime = new Miniflare(convertV4MiniflareOptions({
      script: 'export default { fetch() { return new Response("ok"); } }',
      modules: true,
      compatibilityDate: "2026-10-29",
      d1Databases: { DB: "dca-dashboard-read-test" },
    }));
    try {
      const d1 = await runtime.getD1Database("DB");
      const schema = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
        .all() as { name: string; sql: string }[];
      for (const table of schema) await d1.prepare(table.sql).run();
      const pendingTables = [...schema];
      const copiedTables = new Set<string>();
      while (pendingTables.length) {
        const readyIndex = pendingTables.findIndex((table) => {
          const quotedName = table.name.replaceAll('"', '""');
          const references = db.prepare(`PRAGMA foreign_key_list("${quotedName}")`).all() as { table: string }[];
          return references.every((reference) => copiedTables.has(reference.table) || !schema.some((candidate) => candidate.name === reference.table));
        });
        if (readyIndex < 0) throw new Error(`D1 test schema has unresolved foreign key dependencies: ${pendingTables.map((table) => table.name).join(", ")}`);
        const [table] = pendingTables.splice(readyIndex, 1);
        const rows = db.prepare(`SELECT * FROM "${table.name.replaceAll('"', '""')}"`).all() as Record<string, unknown>[];
        if (rows.length) {
          const columns = Object.keys(rows[0]);
          const quotedColumns = columns.map((column) => `"${column.replaceAll('"', '""')}"`).join(",");
          const placeholders = columns.map(() => "?").join(",");
          const insert = d1.prepare(`INSERT INTO "${table.name.replaceAll('"', '""')}" (${quotedColumns}) VALUES (${placeholders})`);
          for (let offset = 0; offset < rows.length; offset += 50) {
            const statements = rows.slice(offset, offset + 50).map((row) => insert.bind(...columns.map((column) => row[column] as string | number | null)));
            try { await d1.batch(statements); }
            catch (error) { throw new Error(`Unable to copy D1 test table ${table.name}`, { cause: error }); }
          }
        }
        copiedTables.add(table.name);
      }

      const result = await readDcaDashboardD1(d1, "owner");
      expect(result.board).toEqual(getDcaBoard("owner"));
      expect(result.board.plans).toHaveLength(81);
      const { summarizeDcaAmounts, summarizeDcaPlanScale } = await import("@/lib/dca-dashboard");
      expect(summarizeDcaAmounts(result.board.plans, result.records, "2026-11-03"))
        .toEqual(summarizeDcaAmounts(getDcaBoard("owner").plans, listDcaExecutionHistory("owner"), "2026-11-03"));
      expect(summarizeDcaPlanScale(result.board.plans, result.managers))
        .toEqual(summarizeDcaPlanScale(getDcaBoard("owner").plans, listNasdaqHoldingManagers()));
      expect(result.records).toEqual(listDcaExecutionHistory("owner"));
      expect(result.board.plans.every((item) => item.symbol !== "016452")).toBe(true);
      expect(result.managers).toEqual(listNasdaqHoldingManagers());
    } finally {
      await runtime.dispose();
    }
  }, 20_000);
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));
