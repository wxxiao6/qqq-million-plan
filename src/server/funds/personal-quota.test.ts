import { mkdtempSync, rmSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

const tmp = mkdtempSync(path.join(os.tmpdir(), "personal-quota-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "ledger.sqlite"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

it("uses the same read-only, user-scoped SQL for SQLite and D1, excluding paused/ended plans and old holdings", async () => {
  const { getDb } = await import("../db");
  const { localFundDatabase } = await import("./database");
  const { readPersonalQuota } = await import("./personal-quota");
  const { listNasdaqFunds } = await import("./catalog");
  const db = getDb();
  for (const id of ["owner", "other-user"]) db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member','2026-11-04')").run(id, id, "test");
  const insertPlan = db.prepare(`INSERT INTO dca_plans(user_id,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,ended_at,updated_at)
    VALUES(?,'016452','A','agency','alipay',?,'daily','2026-11-04',?,?,'2026-11-04')`);
  const ownerPlanId = Number(insertPlan.run("owner", 20, "active", null).lastInsertRowid);
  insertPlan.run("other-user", 90, "active", null);
  insertPlan.run("owner", 30, "paused", null);
  insertPlan.run("owner", 40, "active", "2026-11-03");
  const insertOrder = db.prepare(`INSERT INTO positions(user_id,account,exposure,symbol,shares,cost,cash_debited,fee_amount,status,execution_on,cutoff_period,updated_at,dca_plan_id)
    VALUES(?,'alipay','nasdaq','016452',NULL,?,?,?,'pending',?,'before_15','2026-11-04',?)`);
  insertOrder.run("owner", 9, 10, 1, "2026-11-04", ownerPlanId);
  insertOrder.run("other-user", 50, 50, 0, "2026-11-04", null);
  insertOrder.run("owner", 40, 40, 0, "2026-10-30", null);
  // A starting holding snapshot is not a purchase placed today.
  db.prepare("INSERT INTO positions(user_id,account,exposure,symbol,cost,status,recorded_on,t_date,updated_at) VALUES('owner','alipay','nasdaq','016452',1000,'settled','2026-11-04','2026-11-04','2026-11-04')").run();
  const funds = listNasdaqFunds(db).map((fund) => fund.code === "016452" ? { ...fund, agencyTradeStatus: "limited" as const, agencyStatus: "verified" as const, agencyDailyLimit: 100, agencyLimitScope: null,
    agencyQuoteEffectiveOn: "2026-11-04", agencyQuoteObservedAt: "2026-11-04T01:00:00.000Z" } : fund);
  db.prepare(`INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at)
    VALUES('quota-old','test','2026-11-03T01:00:00.000Z','old',1,1,'accepted','2026-11-03T01:00:00.000Z')`).run();
  db.prepare(`INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,created_at)
    VALUES('quota-old','016452','A','agency','limited',200,'CNY','2026-11-03','2026-11-03T01:00:00.000Z','https://example.com','test','2026-11-03T01:00:00.000Z')`).run();
  db.prepare(`INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at)
    VALUES('quota-current','test','2026-11-04T01:00:00.000Z','current',1,1,'accepted','2026-11-04T01:00:00.000Z')`).run();
  db.prepare(`INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,created_at)
    VALUES('quota-current','016452','A','agency','limited',100,'CNY','2026-11-04','2026-11-04T01:00:00.000Z','https://example.com','test','2026-11-04T01:00:00.000Z')`).run();
  db.prepare(`UPDATE quota_current SET status='limited',daily_limit=100,effective_on='2026-11-04',observed_at='2026-11-04T01:00:00.000Z',source_url='https://example.com',source_provider='test',updated_at='2026-11-04T01:00:00.000Z'
    WHERE code='016452' AND share_class='A' AND channel_kind='agency'`).run();
  const changesBefore = db.prepare("SELECT total_changes() AS count").get();
  const local = await readPersonalQuota(localFundDatabase(db), "owner", funds, "2026-11-04");
  const runtime = new Miniflare(convertV4MiniflareOptions({
    script: 'export default { fetch() { return new Response("ok"); } }', modules: true, compatibilityDate: "2026-10-29", d1Databases: { DB: "personal-quota-test" },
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
    if (readyIndex < 0) throw new Error(`Unable to order personal quota D1 tables: ${pendingTables.map((table) => table.name).join(", ")}`);
    const [table] = pendingTables.splice(readyIndex, 1);
    const rows = db.prepare(`SELECT * FROM "${table.name.replaceAll('"', '""')}"`).all() as Record<string, unknown>[];
    if (rows.length) {
      const columns = Object.keys(rows[0]);
      const quotedColumns = columns.map((column) => `"${column.replaceAll('"', '""')}"`).join(",");
      const insert = d1.prepare(`INSERT INTO "${table.name.replaceAll('"', '""')}" (${quotedColumns}) VALUES (${columns.map(() => "?").join(",")})`);
      for (let offset = 0; offset < rows.length; offset += 40) {
        await d1.batch(rows.slice(offset, offset + 40).map((row) => insert.bind(...columns.map((column) => row[column] as string | number | null))));
      }
    }
    copiedTables.add(table.name);
  }
  const queries: string[] = [];
  const binding = { prepare(sql: string) { queries.push(sql); return d1.prepare(sql); }, batch: (statements: Parameters<ReconcileD1["batch"]>[0]) => d1.batch(statements as Parameters<typeof d1.batch>[0]) } as unknown as ReconcileD1;
  expect(await readPersonalQuota(binding, "owner", funds, "2026-11-04")).toEqual(local);
  expect(local["016452:agency"]).toMatchObject({ ownPlanCount: 1, remaining: 90, recorded: 10, scheduled: 0,
    quotaChange: { kind: "reduced", previousLimit: 200, currentLimit: 100, previousObservedAt: "2026-11-03T01:00:00.000Z" },
    plans: [{ symbol: "016452", channel: "agency", account: "alipay", amount: 20, frequency: "daily", name: expect.any(String), nextDebitDate: "2026-11-05" }] });
  expect(queries).toHaveLength(4);
  expect(queries.every((sql) => sql.trim().startsWith("SELECT"))).toBe(true);
  expect(queries.slice(0, 3).every((sql) => sql.includes("user_id=?"))).toBe(true);
  expect(db.prepare("SELECT total_changes() AS count").get()).toEqual(changesBefore);
  } finally { await runtime.dispose(); }
}, 20_000);
