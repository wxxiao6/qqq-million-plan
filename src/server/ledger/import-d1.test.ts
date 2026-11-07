import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterAll, expect, it, vi } from "vitest";
import type { ReconcileD1 } from "./reconcile-d1";

const tmp = mkdtempSync(path.join(os.tmpdir(), "import-d1-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "ledger.sqlite"));
vi.mock("@/server/auth/context", () => ({ requireUser: async () => ({ id: "test-owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
let cloudBinding: ReconcileD1;
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: cloudBinding } }) }));
function binding(db: Database.Database): ReconcileD1 {
  return { prepare(sql) { return { bind(...values) { return { sql, values } as unknown as ReturnType<ReconcileD1["prepare"]>; } }; },
    async batch(statements) { return db.transaction(() => statements.map((item) => {
      const { sql, values } = item as unknown as { sql: string; values: (string | number | null)[] };
      const stmt = db.prepare(sql);
      return { results: stmt.reader ? stmt.all(...values) : (stmt.run(...values), []) };
    }))(); } };
}
function ensureOwners(db: Database.Database) {
  db.prepare("INSERT OR IGNORE INTO users(id,email,password_hash,role,created_at) VALUES('test-owner','test-owner@example.com','test','admin','2026-11-07'),('someone-else','someone-else@example.com','test','member','2026-11-07')").run();
}
it("matches SQLite for manual updates and atomic CSV imports", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const { getDb } = await import("../db");
  const actions = await import("./actions");
  const local = getDb(); ensureOwners(local); local.pragma("journal_mode = DELETE");
  const cloud = new Database(local.serialize()); cloudBinding = binding(cloud);
  const both = async (action: () => Promise<unknown>) => {
    vi.stubEnv("CLOUDFLARE_RUNTIME", "0"); const expected = await action();
    vi.stubEnv("CLOUDFLARE_RUNTIME", "1"); expect(await action()).toEqual(expected);
  };
  await both(() => actions.importPositionsCsv("account,symbol,shares,cost,status\nalipay,AAA,3,12,settled\ncmb,BBB,2,4,pending"));
  await both(() => actions.importPositionsCsv("jd,CCC,1,2,settled\nalipay,AAA,1,2,settled"));
  await both(() => actions.importPositionsCsv("jd,DDD,1,2,settled\njd,DDD,1,2,pending"));
  await both(() => actions.importPositionsCsv("jd,EEE,1,2,settled\ncmb,FFF,0,2,settled"));
  await both(() => actions.importNavCsv("symbol,date,nav\nAAA,2026-01-01,2\nBBB,2026-01-01,3"));
  await both(() => actions.importNavCsv("AAA,2026-01-02,2\nBBB,bad,3"));
  await both(() => actions.saveNav({ symbol: "AAA", asOf: "2026-01-01", nav: 2.5 }));
  await both(() => actions.savePortfolioSnapshot({ asOf: "2025-01-01", dynamicMv: 42 }));
  for (const table of ["positions", "nav_snapshots", "portfolio_snapshots"]) {
    const normalize = (db: Database.Database) => db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all().map((row) => {
      const copy = { ...(row as Record<string, unknown>) }; delete copy.updated_at; return copy;
    });
    expect(normalize(cloud)).toEqual(normalize(local));
  }
  expect((cloud.prepare("SELECT count(*) n FROM positions").get() as { n: number }).n).toBe(2);
  cloud.close(); vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
});
it("imports an independent holding beside DCA while still rejecting duplicate CSV entries", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const { getDb } = await import("../db");
  const { upsertDcaPlan, recordPlanExecution } = await import("../dca");
  const { importPositionsCsv } = await import("./actions");
  const { importPositionsCsvD1 } = await import("./import-d1");
  const local = getDb(); ensureOwners(local);
  const plan = upsertDcaPlan({ symbol: "008971", shareClass: "C", channelKind: "direct", amount: 100, frequency: "weekly", weekday: 3, startDate: "2026-10-01" });
  if (!plan.ok) throw new Error(plan.error);
  expect(recordPlanExecution(plan.id, { status: "bought_before_cutoff", executionDate: "2026-10-07" }).ok).toBe(true);
  local.pragma("journal_mode = DELETE");
  const cloud = new Database(local.serialize());
  try {
    const csv = "gf_direct,008971,10,50,settled";
    expect(await importPositionsCsv(csv)).toEqual({ ok: true });
    expect(await importPositionsCsvD1(binding(cloud), csv, "test-owner")).toEqual({ ok: true });
    expect(await importPositionsCsvD1(binding(cloud), csv, "test-owner")).toEqual(await importPositionsCsv(csv));
    expect(cloud.prepare("SELECT count(*) AS n FROM positions WHERE dca_plan_id=?").get(plan.id)).toEqual({ n: 1 });
    expect(cloud.prepare("SELECT shares,cost FROM positions WHERE symbol='008971' AND dca_plan_id IS NULL").get()).toEqual({ shares: 10, cost: 50 });
  } finally { cloud.close(); }
});
it("previews position CSV with quoted fields, existing duplicates, and invalid rows before import", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const { getDb } = await import("../db");
  const { importPositionsCsv, previewPositionsCsv } = await import("./actions");
  const { importPositionsCsvD1 } = await import("./import-d1");
  expect(await importPositionsCsv("alipay,PRE,10,20,settled")).toEqual({ ok: true });
  const localDb = getDb(); ensureOwners(localDb); localDb.pragma("journal_mode = DELETE");
  const cloud = new Database(localDb.serialize()); cloudBinding = binding(cloud);
  const csv = 'account,symbol,shares,cost,status\n"jd","NEW,1",2,3,settled\nalipay,PRE,1,1,settled\nunknown,BAD,1,1,settled\ncmb,GOOD,1,0,';
  const local = await previewPositionsCsv(csv);
  expect("ok" in local).toBe(false);
  if ("ok" in local) return;
  expect(local.counts).toEqual({ total: 4, new: 2, duplicate: 1, error: 1 });
  expect(local.rows.map((row) => row.result)).toEqual(["new", "duplicate", "error", "new"]);
  expect(local.rows[0].symbol).toBe("NEW,1");
  expect(local.rows[3].status).toBe("settled");
  expect(local.importCsv).toContain('"NEW,1"');
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  expect(await previewPositionsCsv(csv)).toEqual(local);
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  expect(await importPositionsCsv(local.importCsv)).toEqual({ ok: true });
  expect(await importPositionsCsvD1(binding(cloud), local.importCsv, "test-owner")).toEqual({ ok: true });
  cloud.close();
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
});
it("isolates CSV duplicate detection and inserted holdings by owner", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const { getDb } = await import("../db");
  const { importPositionsCsv, previewPositionsCsv } = await import("./actions");
  const { importPositionsCsvD1 } = await import("./import-d1");
  const db = getDb(); ensureOwners(db);
  db.prepare("INSERT INTO positions (user_id,account,exposure,symbol,shares,cost,status,recorded_on,updated_at) VALUES ('someone-else','alipay','nasdaq','OWNER-SCOPE',1,1,'settled','2026-11-07','2026-11-07')").run();
  db.pragma("journal_mode = DELETE");
  const cloud = new Database(db.serialize()); cloudBinding = binding(cloud);
  const preview = await previewPositionsCsv("alipay,OWNER-SCOPE,2,3,settled");
  expect("ok" in preview).toBe(false);
  if ("ok" in preview) return;
  expect(preview.counts).toEqual({ total: 1, new: 1, duplicate: 0, error: 0 });
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  expect(await previewPositionsCsv("alipay,OWNER-SCOPE,2,3,settled")).toEqual(preview);
  expect(await importPositionsCsvD1(binding(cloud), preview.importCsv, "test-owner")).toEqual({ ok: true });
  expect(cloud.prepare("SELECT count(*) AS n FROM positions WHERE user_id='test-owner' AND symbol='OWNER-SCOPE'").get()).toEqual({ n: 1 });
  cloud.close();
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  expect(await importPositionsCsv(preview.importCsv)).toEqual({ ok: true });
  expect(db.prepare("SELECT count(*) AS n FROM positions WHERE user_id='test-owner' AND symbol='OWNER-SCOPE'").get()).toEqual({ n: 1 });
  expect(db.prepare("SELECT count(*) AS n FROM positions WHERE user_id='someone-else' AND symbol='OWNER-SCOPE'").get()).toEqual({ n: 1 });
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
