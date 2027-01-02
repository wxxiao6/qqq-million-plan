import { readdirSync, readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readStatementCsv, suggestStatementMapping, mapStatementFile } from "@/lib/reconciliation-csv";
import { previewDcaCreation } from "@/lib/dca-creation";
import { localFundDatabase } from "../funds/database";
import { createPendingSubscription, resolvePendingSubscription } from "../ledger/pending";
import { reconcileDueDcaPlans, saveRecentNavHistory } from "../ledger/recent-pending";
import { correctDcaExecution, recordPlanExecution, upsertDcaPlan } from "./index";
import { correctDcaExecutionD1, recordPlanExecutionD1 } from "./write-d1";
import { isolatedLedger } from "@/test/isolated-ledger";
import { createDcaPlanD1 } from "./create-d1";
import { reconcileDueDcaPlansD1, settlementCommand, type ReconcileD1 } from "../ledger/reconcile-d1";
import { createPendingSubscriptionD1, resolvePendingSubscriptionD1 } from "../ledger/pending-d1";
import { applyReconciliation, previewReconciliation } from "../records/reconciliation";
import { tiantianNavSource } from "../market/tiantian";
import { saveNavChunkD1, syncNavChunkD1 } from "../market/nav-d1";

const ledger = isolatedLedger();

async function isolatedD1(assertions: (db: ReconcileD1) => Promise<void>, source = ledger.db) {
  const { Miniflare, convertV4MiniflareOptions } = createRequire(resolve("node_modules/wrangler/package.json"))("miniflare");
  const worker = new Miniflare(convertV4MiniflareOptions({
    name: "isolated-dca", modules: true, script: "export default { fetch() { return new Response(); } }",
    compatibilityDate: "2026-10-29", d1Databases: { DB: "00000000-0000-0000-0000-000000000001" },
  }));
  try {
    const db: ReconcileD1 = await worker.getD1Database("DB");
    // Only DDL from the migrated, empty test database. No user data or cloud bindings.
    const schema = source.prepare(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
      ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'view' THEN 3 ELSE 4 END,rowid`).all() as { sql: string }[];
    await db.batch(schema.map(({ sql }) => db.prepare(sql).bind()));
    await db.batch([
      db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('owner','test','test','admin','2026-12-01')").bind(),
      db.prepare(`INSERT INTO nasdaq_funds(code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order)
        VALUES ('019547','隔离基金','测试','nasdaq_100','index','otc','CNY','test','test','2026-12-18','A','otc',10)`).bind(),
    ]);
    await assertions(db);
  } finally { await worker.dispose(); }
}

it("本地 workerd D1 使用迁移后的表、视图和触发器，异步净值逐期结转", () =>
  isolatedD1(async db => {
    const publish = (navDate: string, nav: number) => saveNavChunkD1(db, [{
      code: "019547", currency: "CNY", shareClass: "A", navDate, nav, dailyChangePct: null, sourceUrl: "test",
    }], "test", "2026-12-23T00:00:00Z", true);
    const read = async () => (await db.batch([db.prepare("SELECT execution_on,shares,status FROM positions ORDER BY execution_on").bind()]))[0].results;
    await publish("2026-12-18", 1.5);
    const created = await createDcaPlanD1(db, { symbol: "019547", shareClass: "A", channelKind: "agency",
      account: "alipay", amount: 100, frequency: "daily", startDate: "2026-12-21" }, "2026-12-22");
    expect(created).toMatchObject({ ok: true });
    expect(await reconcileDueDcaPlansD1(db, "2026-12-22")).toEqual([]);
    await publish("2026-12-22", 2.5);
    expect(await read()).toEqual([{ execution_on: "2026-12-21", shares: null, status: "pending" },
      { execution_on: "2026-12-22", shares: 40, status: "settled" }]);
    await publish("2026-12-21", 2);
    await publish("2026-12-21", 2);
    expect(await read()).toEqual([{ execution_on: "2026-12-21", shares: 50, status: "settled" },
      { execution_on: "2026-12-22", shares: 40, status: "settled" }]);
    expect((await db.batch([db.prepare("SELECT invested_total FROM dca_plans").bind()]))[0].results).toEqual([{ invested_total: 200 }]);
  }), 20000);

it.each([true, false])("本地 workerd D1 顺延首期，先补录 %s，拦截倒序、行情冲突和重复回单", first =>
  isolatedD1(async db => {
    const day = "2026-12-21", tDate = "2026-12-22", confirmedOn = "2026-12-23";
    const observedAt = confirmedOn + "T00:00:00Z";
    const plan = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay" as const, amount: 100,
      frequency: "daily", startDate: day, appliedAt: day + "T15:00", cutoffPeriod: "after_15" as const, tDate };
    expect(await createDcaPlanD1(db, { ...plan, tDate: "2026-12-18" }, day)).toMatchObject({ ok: false });
    const created = await createDcaPlanD1(db, plan, day);
    if (!created.ok) throw Error(created.error);
    const order = { symbol: plan.symbol, account: plan.account, executionOn: day, cutoffPeriod: plan.cutoffPeriod,
      tDate, dcaPlanId: created.id, cashDebited: 100, feeAmount: 0 };
    expect((await createPendingSubscriptionD1(db, { ...order, tDate: "2026-12-18" })).ok).toBe(false);
    if (first) expect((await createPendingSubscriptionD1(db, order)).ok).toBe(true);
    expect(await reconcileDueDcaPlansD1(db, tDate)).toEqual([]);
    expect(await reconcileDueDcaPlansD1(db, tDate)).toEqual([]);
    const read = async () => (await db.batch([db.prepare(`SELECT p.id,application_on,execution_on,t_date,p.cutoff_period,shares,invested_total
      FROM positions p JOIN dca_plans d ON p.dca_plan_id=d.id`).bind()]))[0].results;
    const original = { id: 1, application_on: day, execution_on: tDate, t_date: tDate, cutoff_period: "after_15", shares: null, invested_total: 100 };
    const quote = { FCODE: plan.symbol, FSRQ: tDate, DWJZ: 4, currency: "USD", shareClass: "C" };
    expect((await syncNavChunkD1(db, { codes: [plan.symbol], observedAt }, tiantianNavSource,
      async () => Response.json({ data: [quote] }))).success).toBe(0);
    expect(await read()).toEqual([original]);
    const nav = { code: plan.symbol, navDate: tDate, nav: 2, sourceUrl: "test", dailyChangePct: null };
    await saveNavChunkD1(db, [nav], "test", observedAt);
    if (!first) expect((await createPendingSubscriptionD1(db, order)).ok).toBe(true);
    expect((await createPendingSubscriptionD1(db, order)).ok).toBe(false);
    const drafts = [{ file: 1, line: 2, cells: { account: plan.account, symbol: plan.symbol, executionOn: day,
      cutoff: plan.cutoffPeriod, tDate, confirmedOn, cash: "100", fee: "0", shares: "50", reference: "ABC" } }];
    const preview = await previewReconciliation("owner", drafts, db, confirmedOn);
    if (!preview.ok) throw Error(preview.error);
    expect(preview.counts.matched).toBe(1);
    for (let i = 0; i < 2; i++) expect((await applyReconciliation("owner", drafts, preview.stamp, db, confirmedOn)).ok).toBe(true);
    expect(await previewReconciliation("owner", drafts, db, confirmedOn)).toMatchObject({ counts: { duplicate: 1 } });
    await saveNavChunkD1(db, [nav], "test", observedAt);
    expect(await read()).toEqual([{ ...original, shares: 50 }]);
  }), 20000);

it("workerd D1 057 升至 058 保留旧账与未知来源，明确证据不能改日或降级", async () => {
  const source = new Database(":memory:");
  const dir = resolve("db/migrations");
  try {
    for (const file of readdirSync(dir).filter(name => name.endsWith(".sql") && name < "058_").sort())
      source.exec(readFileSync(resolve(dir, file), "utf8"));
    await isolatedD1(async db => {
      const query = async (sql: string) => (await db.batch([db.prepare(sql).bind()]))[0].results;
      await query(`INSERT INTO dca_plans(symbol,share_class,channel_kind,account,amount,invested_total,frequency,start_date,status,updated_at)
        VALUES ('019547','A','agency','jd',100,100,'daily','2026-12-21','active','2026-12-21')`);
      await query(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,dca_plan_id,execution_on,application_on,t_date,t_nav,auto_generated,updated_at)
        VALUES ('jd','nasdaq','019547',40,100,'settled',1,'2026-12-22','2026-12-21','2026-12-22',2.5,1,'2026-12-23')`);
      const [original] = await query("SELECT * FROM positions");
      const migration = readFileSync(resolve(dir, "058_dca_position_t_source.sql"), "utf8").replace(/^--.*$/gm, "");
      const trigger = migration.indexOf("CREATE TRIGGER");
      await db.batch([migration.slice(0, trigger), migration.slice(trigger)].map(sql => db.prepare(sql.trim()).bind()));
      expect(await query("SELECT * FROM positions")).toEqual([{ ...(original as object), t_date_source: null }]);
      expect(await query("PRAGMA foreign_key_check")).toEqual([]);
      await query("INSERT INTO positions(account,exposure,symbol,cost,status,dca_plan_id,execution_on,application_on,t_date,t_date_source,updated_at) VALUES ('jd','nasdaq','019547',100,'pending',1,'2026-12-23','2026-12-23','2026-12-24','platform','2026-12-23')");
      for (const change of ["t_date='2026-12-23'", "t_date_source='inferred'", "t_date_source=NULL"])
        await expect(query(`UPDATE positions SET ${change} WHERE id=2`)).rejects.toThrow("conflicting platform subscription date");
      expect(await query("SELECT t_date,t_date_source FROM positions WHERE id=2")).toEqual([{ t_date: "2026-12-24", t_date_source: "platform" }]);
    }, source);
  } finally { source.close(); }
}, 20000);

it.each([false, true])("055 至 058 只迁移结构，旧估算原值和历史核对结果不变（已有核对表 %s）", hasReviews => {
  const db = new Database(":memory:");
  const dir = resolve("db/migrations");
  try {
    for (const file of readdirSync(dir).filter(name => name.endsWith(".sql") && name < "055_").sort())
      db.exec(readFileSync(resolve(dir, file), "utf8"));
    db.exec(`INSERT INTO dca_plans(symbol,share_class,channel_kind,account,amount,invested_total,frequency,start_date,status,updated_at)
      VALUES ('019547','A','agency','jd',100,100,'daily','2026-12-21','active','2026-12-21');
      INSERT INTO positions(account,exposure,symbol,shares,cost,status,dca_plan_id,execution_on,t_date,t_nav,auto_generated,updated_at)
      VALUES ('jd','nasdaq','019547',40,100,'settled',1,'2026-12-21','2026-12-22',2.5,1,'2026-12-23');`);
    if (hasReviews) db.exec(`CREATE TABLE dca_quota_reviews(plan_id INTEGER, execution_on TEXT, planned_amount REAL,
      daily_limit REAL, outcome TEXT DEFAULT 'pending', PRIMARY KEY(plan_id,execution_on));
      INSERT INTO dca_quota_reviews VALUES(1,'2026-12-23',100,50,'not_debited');`);
    const before = db.prepare("SELECT * FROM positions WHERE id=1").get() as object;
    db.exec(`INSERT INTO positions(account,exposure,symbol,cost,status,dca_plan_id,execution_on,t_date,auto_generated,updated_at)
      VALUES ('jd','nasdaq','019547',100,'pending',1,'2026-12-23','2026-12-18',1,'2026-12-23');`);
    db.transaction(() => db.exec(readFileSync(resolve(dir, "055_dca_lifecycle.sql"), "utf8")))();
    expect(db.prepare("SELECT * FROM positions WHERE id=1").get()).toEqual({ ...before, recorded_at: null, nav_received_at: null });
    db.exec(readFileSync(resolve(dir, "056_dca_application.sql"), "utf8"));
    db.exec(readFileSync(resolve(dir, "057_dca_first_t_source.sql"), "utf8"));
    db.exec(readFileSync(resolve(dir, "058_dca_position_t_source.sql"), "utf8"));
    expect(db.prepare("SELECT first_t_source FROM dca_plans").get()).toEqual({ first_t_source: null });
    expect(db.prepare("SELECT * FROM positions WHERE id=1").get()).toEqual({ ...before, recorded_at: null, nav_received_at: null, application_on: null, t_date_source: null });
    expect(db.prepare("SELECT invested_total FROM dca_plans").get()).toEqual({ invested_total: 100 });
    expect(db.prepare("SELECT outcome,t_date FROM dca_quota_reviews").all()).toEqual(hasReviews ? [{ outcome: "not_debited", t_date: null }] : []);
    db.exec("INSERT INTO nav_snapshots(symbol,as_of,nav,source) VALUES('019547','2026-12-18',2.5,'test')");
    const settlement = settlementCommand("019547", "2026-12-23", "2026-12-23T08:00:00Z");
    db.prepare(settlement.sql).run(...settlement.values);
    expect(db.prepare("SELECT status,shares FROM positions WHERE id=2").get()).toEqual({ status: "pending", shares: null });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  } finally { db.close(); }
});

describe.each(["SQLite", "workerd D1"])("%s 首期归属", runtime => {
  const monday = "2026-12-21", tuesday = "2026-12-22", wednesday = "2026-12-23";
  const plan = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay" as const,
    amount: 100, frequency: "daily", startDate: monday, cutoffPeriod: "after_15" as const };
  const cloud = runtime === "workerd D1";
  const clock = (day: string, time = "09:00") => vi.setSystemTime(new Date(day + "T" + time + ":00+08:00"));
  async function withLedger(test: (db: ReconcileD1) => Promise<void>) {
    async function run(db: ReconcileD1) {
      vi.useFakeTimers({ toFake: ["Date"] });
      try { await test(db); } finally { vi.useRealTimers(); }
    }
    if (cloud) return isolatedD1(run);
    ledger.db.exec("INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('owner','test','test','admin','2026-12-01')");
    return run(localFundDatabase(ledger.db));
  }
  async function create(db: ReconcileD1, extra: { appliedAt?: string; tDate?: string; account?: string; startDate?: string }) {
    const input = { ...plan, ...extra };
    const result = cloud ? await createDcaPlanD1(db, input) : upsertDcaPlan(input, { importPastPending: true });
    if (!result.ok) throw Error(result.error);
    return result.id;
  }
  async function publish(db: ReconcileD1, navDate: string, nav: number) {
    if (!cloud) return saveRecentNavHistory(plan.symbol, [{ asOf: navDate, nav }]);
    await saveNavChunkD1(db, [{ code: plan.symbol, navDate, nav, sourceUrl: "test", dailyChangePct: null }], "test", new Date().toISOString(), true);
  }
  const reconcile = (db: ReconcileD1) => cloud ? reconcileDueDcaPlansD1(db) : reconcileDueDcaPlans();
  async function rows(db: ReconcileD1) {
    return (await db.batch([db.prepare(`SELECT p.id,p.account,p.application_on,p.cutoff_period,p.execution_on,p.t_date,
      p.auto_generated,p.shares,d.invested_total FROM positions p JOIN dca_plans d ON d.id=p.dca_plan_id ORDER BY p.id`).bind()]))[0].results;
  }
  async function evidence(db: ReconcileD1) {
    return (await db.batch([db.prepare(`SELECT p.id,p.t_date,p.t_date_source,p.auto_generated,p.cash_debited,p.shares,
      p.updated_at,d.first_t_source FROM positions p JOIN dca_plans d ON d.id=p.dca_plan_id ORDER BY p.id`).bind()]))[0].results;
  }
  const csv = readStatementCsv(`account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period,reference
alipay,019547,2026-12-21,100,0,25,2026-12-21,2026-12-23,after_15,synthetic-2`);
  const wrongReceipt = mapStatementFile(csv.headers, csv.rows, suggestStatementMapping(csv.headers), "", 1);
  const submitDebit = (db: ReconcileD1, id: number, tDate?: string, executionOn = monday, cashDebited = 100) => {
    const input = { symbol: plan.symbol, account: plan.account, executionOn, cutoffPeriod: "after_15" as const,
      tDate, dcaPlanId: id, cashDebited, feeAmount: 0 };
    return cloud ? createPendingSubscriptionD1(db, input) : createPendingSubscription(input);
  };
  const confirmShares = (db: ReconcileD1, id: number, tDate: string, shares: number) => {
    const input = { id, outcome: "settled" as const, tDate, confirmedOn: wednesday, shares };
    return cloud ? resolvePendingSubscriptionD1(db, input) : resolvePendingSubscription(input);
  };

  for (const order of ["补录在先", "调度在先", "已入账"]) {
    it.each(["补录明填", "始终省略", "建计划明填"])("逐期证据 " + order + " %s，原始 CSV 和人工确认遵守同一来源", source => withLedger(async db => {
      clock(monday, "16:00");
      const id = await create(db, { appliedAt: monday + "T15:00", tDate: source === "建计划明填" ? tuesday : undefined });
      clock(tuesday);
      await publish(db, monday, 4);
      if (order !== "补录在先") await reconcile(db);
      if (order === "已入账") await publish(db, tuesday, 2);
      const date = source === "补录明填" ? tuesday : undefined;
      expect(await submitDebit(db, id, date)).toMatchObject({ ok: true, id: 1 });
      await reconcile(db);
      expect(await rows(db)).toMatchObject([{ id: 1, t_date: tuesday, auto_generated: 0, shares: order === "已入账" ? 50 : null }]);
      clock(wednesday);
      const locked = source !== "始终省略";
      const connection = cloud ? db : undefined;
      expect(await evidence(db)).toMatchObject([{ t_date_source: locked ? "platform" : "inferred",
        first_t_source: source === "建计划明填" ? "platform" : "inferred" }]);
      const preview = await previewReconciliation("owner", wrongReceipt, connection);
      if (!preview.ok) throw Error(preview.error);
      expect.soft(preview.counts).toMatchObject({ matched: locked ? 0 : 1, conflict: locked ? 1 : 0 });
      if (order !== "已入账" && locked) expect.soft((await confirmShares(db, 1, monday, 25)).ok).toBe(false);
      expect.soft((await applyReconciliation("owner", wrongReceipt, preview.stamp, connection)).ok).toBe(!locked);
      await publish(db, tuesday, 2);
      expect(await rows(db)).toMatchObject([{ id: 1, t_date: locked ? tuesday : monday, auto_generated: 0,
        shares: locked ? 50 : 25, invested_total: 100 }]);
      expect(await evidence(db)).toMatchObject([{ t_date_source: "platform" }]);
    }), 20000);
  }

  it("逐期证据 非首期明填与相邻推算期独立保护", () => withLedger(async db => {
    clock(monday, "14:59");
    const id = await create(db, { appliedAt: monday + "T14:59" });
    clock(tuesday);
    await reconcile(db);
    expect((await submitDebit(db, id, wednesday, tuesday)).ok).toBe(true);
    clock(wednesday);
    const drafts = [{ ...wrongReceipt[0], cells: { ...wrongReceipt[0].cells, executionOn: tuesday, tDate: tuesday } }];
    const connection = cloud ? db : undefined;
    const preview = await previewReconciliation("owner", drafts, connection);
    if (!preview.ok) throw Error(preview.error);
    expect.soft(preview.counts).toMatchObject({ matched: 0, conflict: 1 });
    expect.soft((await confirmShares(db, 2, tuesday, 25)).ok).toBe(false);
    await publish(db, wednesday, 2);
    expect(await rows(db)).toMatchObject([{ t_date: monday, shares: null }, { t_date: wednesday, shares: 50 }]);
  }), 20000);

  it("逐期证据 省略后同值明填使旧预览过期，重试及金额更正不降级", () => withLedger(async db => {
    clock(monday, "16:00");
    const id = await create(db, { appliedAt: monday + "T15:00" });
    clock(tuesday);
    await reconcile(db);
    await publish(db, tuesday, 2);
    const connection = cloud ? db : undefined;
    expect((await submitDebit(db, id)).ok).toBe(true);
    const prior = await evidence(db);
    expect(prior).toMatchObject([{ t_date_source: "inferred", auto_generated: 0, shares: 50 }]);
    const old = await previewReconciliation("owner", wrongReceipt, connection, wednesday);
    if (!old.ok) throw Error(old.error);
    expect(old.counts.matched).toBe(1);
    expect(await submitDebit(db, id, tuesday)).toMatchObject({ ok: true, id: 1 });
    // The fake clock is unchanged. Only provenance, not the value or updated_at, differs.
    expect(await evidence(db)).toEqual([{ ...(prior[0] as object), t_date_source: "platform" }]);
    expect((await applyReconciliation("owner", wrongReceipt, old.stamp, connection, wednesday)).ok).toBe(false);
    await submitDebit(db, id, tuesday);
    await submitDebit(db, id);
    const change = { id: 1, cashDebited: 90, feeAmount: 0, outcome: "keep" as const };
    expect((cloud ? await correctDcaExecutionD1(db, change) : correctDcaExecution(change)).ok).toBe(true);
    await reconcile(db);
    await publish(db, monday, 4);
    await publish(db, tuesday, 2);
    expect(await evidence(db)).toMatchObject([{ id: 1, t_date: tuesday, t_date_source: "platform", cash_debited: 90, shares: 45 }]);
    const draft = { ...wrongReceipt[0], cells: { ...wrongReceipt[0].cells, cash: "90", shares: "22.5" } };
    clock(wednesday);
    expect(await previewReconciliation("owner", [draft], connection)).toMatchObject({ counts: { conflict: 1, matched: 0 } });
    const correct = [{ ...draft, cells: { ...draft.cells, tDate: tuesday, shares: "44.7" } }];
    const valid = await previewReconciliation("owner", correct, connection);
    if (!valid.ok) throw Error(valid.error);
    expect(valid.counts.matched).toBe(1);
    expect((await applyReconciliation("owner", correct, valid.stamp, connection)).ok).toBe(true);
    await publish(db, tuesday, 2);
    expect(await rows(db)).toMatchObject([{ id: 1, t_date: tuesday, shares: 44.7, invested_total: 90 }]);
  }), 20000);

  it("逐期证据 关联读到空期后调度抢先建行，复核原笔而不丢明填 T", () => withLedger(async db => {
    clock(monday, "16:00");
    const id = await create(db, { appliedAt: monday + "T15:00" });
    clock(tuesday);
    let scheduled = false;
    const interleaved: ReconcileD1 = {
      prepare: sql => db.prepare(sql),
      async batch(statements) {
        const result = await db.batch(statements);
        if (!scheduled) {
          scheduled = true;
          expect(await reconcile(db)).toEqual([]);
        }
        return result;
      },
    };
    const saved = await createPendingSubscriptionD1(interleaved, { symbol: plan.symbol, account: plan.account, executionOn: monday,
      cutoffPeriod: "after_15", tDate: tuesday, dcaPlanId: id, cashDebited: 100, feeAmount: 0 });
    expect(saved).toMatchObject({ ok: true, id: 1 });
    await publish(db, tuesday, 2);
    expect(await evidence(db)).toMatchObject([{ id: 1, auto_generated: 0, t_date_source: "platform", shares: 50 }]);
    expect(await rows(db)).toMatchObject([{ id: 1, invested_total: 100 }]);
  }), 20000);

  it.each(["回单", "在途"])("逐期证据 %s读后写前同值升级，过期批次原子拒绝", mode => withLedger(async db => {
    clock(monday, "16:00");
    const id = await create(db, { appliedAt: monday + "T15:00" });
    clock(tuesday);
    await reconcile(db);
    if (mode === "回单") await publish(db, tuesday, 2);
    expect((await submitDebit(db, id)).ok).toBe(true);
    const preview = await previewReconciliation("owner", wrongReceipt, db, wednesday);
    if (!preview.ok) throw Error(preview.error);
    expect(preview.counts.matched).toBe(1);
    let changes = 0;
    // Force a real second write after the service reads the candidate and
    // before it submits its guarded batch. Both clients see the same clock.
    const interleaved: ReconcileD1 = {
      prepare: sql => db.prepare(sql),
      async batch(statements) {
        const result = await db.batch(statements);
        if (!changes && result.some(({ results }) => results.some(row => (row as { fingerprint?: string }).fingerprint))) {
          changes++;
          expect((await submitDebit(db, id, tuesday)).ok).toBe(true);
        }
        return result;
      },
    };
    const result = mode === "回单" ? await applyReconciliation("owner", wrongReceipt, preview.stamp, interleaved, wednesday)
      : await resolvePendingSubscriptionD1(interleaved, { id: 1, outcome: "settled", tDate: monday, shares: 25, confirmedOn: tuesday });
    expect(changes).toBe(1);
    expect(result.ok).toBe(false);
    expect((await db.batch([db.prepare("SELECT COUNT(*) AS n FROM platform_reconciliation_rows").bind()]))[0].results).toEqual([{ n: 0 }]);
    await publish(db, tuesday, 2);
    expect(await evidence(db)).toMatchObject([{ t_date_source: "platform", t_date: tuesday, shares: 50 }]);
  }), 20000);

  it("逐期证据 补记执行、内嵌扣款及后续正常期次分别保留来源", () => withLedger(async db => {
    clock(monday, "16:00");
    const id = await create(db, { appliedAt: monday + "T15:00" });
    const order = { status: "bought_after_cutoff" as const, executionDate: monday, tDate: tuesday };
    expect((cloud ? await recordPlanExecutionD1(db, id, order) : recordPlanExecution(id, order)).ok).toBe(true);
    const nested = { ...plan, account: "jd" as const, execution: order };
    expect((cloud ? await createDcaPlanD1(db, nested) : upsertDcaPlan(nested, { importPastPending: true })).ok).toBe(true);
    expect(await evidence(db)).toMatchObject([{ t_date_source: "platform", first_t_source: "inferred" },
      { t_date_source: "platform", first_t_source: "platform" }]);
    clock(wednesday);
    await reconcile(db);
    expect(await evidence(db)).toMatchObject([{ t_date_source: "platform" }, { t_date_source: "platform" },
      { t_date_source: "inferred" }, { t_date_source: "inferred" }]);
    expect((await confirmShares(db, 1, tuesday, 49.7)).ok).toBe(true);
    expect((await confirmShares(db, 3, wednesday, 49.6)).ok).toBe(true);
    await publish(db, tuesday, 2);
    expect(await evidence(db)).toMatchObject([{ t_date_source: "platform", shares: 49.7 }, { shares: 50 },
      { t_date_source: "platform", shares: 49.6 }, { t_date_source: "inferred", shares: null }]);
  }), 20000);

  const conflicts = [
    { name: "另一笔同额同 T", executionOn: tuesday, cutoffPeriod: "before_15", tDate: tuesday },
    { name: "同申请日异 T", executionOn: monday, cutoffPeriod: "after_15", tDate: monday },
    { name: "同申请日异时段", executionOn: monday, cutoffPeriod: "before_15", tDate: tuesday },
  ] as const;
  for (const conflict of conflicts) {
    it.each(["先补录", "先自动", "并发"])("拒绝" + conflict.name + "（%s），重试不抢占首期", order => withLedger(async db => {
      clock(monday, "16:00");
      const id = await create(db, { appliedAt: monday + "T15:00", tDate: tuesday });
      expect((await db.batch([db.prepare(`SELECT first_application_on,first_cutoff_period,first_execution_on,first_t_date,invested_total
        FROM dca_plans WHERE id=?`).bind(id)]))[0].results).toEqual([{ first_application_on: monday,
        first_cutoff_period: "after_15", first_execution_on: tuesday, first_t_date: tuesday, invested_total: 0 }]);
      clock(tuesday);
      await publish(db, monday, 4);
      expect(await rows(db)).toEqual([]);
      const submit = async () => {
        const input = { ...conflict, symbol: plan.symbol, account: plan.account, dcaPlanId: id, cashDebited: 100, feeAmount: 0 };
        return cloud ? createPendingSubscriptionD1(db, input) : createPendingSubscription(input);
      };
      if (order === "先自动") expect(await reconcile(db)).toEqual([]);
      const [attempt, errors] = order === "并发" ? await Promise.all([submit(), reconcile(db)]) : [await submit(), []];
      expect.soft(attempt).toMatchObject({ ok: false, error: expect.stringContaining("首期") });
      expect.soft(errors).toEqual([]);
      if (order === "先补录") expect.soft(await rows(db)).toEqual([]);
      expect(await reconcile(db)).toEqual([]);
      expect.soft((await submit()).ok).toBe(false);
      await publish(db, tuesday, 2);
      expect(await reconcile(db)).toEqual([]);
      const expected = [{ id: 1, account: plan.account, application_on: monday, cutoff_period: "after_15", execution_on: tuesday,
        t_date: tuesday, auto_generated: 1, shares: 50, invested_total: 100 }];
      expect.soft(await rows(db)).toEqual(expected);
      clock(wednesday);
      const drafts = [{ file: 1, line: 2, cells: { account: plan.account, symbol: plan.symbol, executionOn: monday,
        cutoff: "after_15", tDate: tuesday, confirmedOn: wednesday, cash: "100", fee: "0", shares: "50", reference: "first-order" } }];
      const connection = cloud ? db : undefined;
      const preview = await previewReconciliation("owner", drafts, connection);
      if (!preview.ok) throw Error(preview.error);
      expect(preview.counts).toMatchObject({ matched: 1, unmatched: 0 });
      for (let i = 0; i < 2; i++) expect((await applyReconciliation("owner", drafts, preview.stamp, connection)).ok).toBe(true);
      expect(await rows(db)).toEqual([{ ...expected[0], auto_generated: 0 }]);
    }), 20000);
  }

  it("另一申购可独立保留，确认与回单均不可用冲突证据改写首期", () => withLedger(async db => {
    clock(monday, "16:00");
    await create(db, { appliedAt: monday + "T15:00", tDate: tuesday });
    clock(tuesday);
    const extra = { symbol: plan.symbol, account: plan.account, executionOn: tuesday, cutoffPeriod: "before_15" as const,
      tDate: tuesday, cashDebited: 100, feeAmount: 0 };
    expect((cloud ? await createPendingSubscriptionD1(db, extra) : createPendingSubscription(extra)).ok).toBe(true);
    await reconcile(db);
    const confirmation = { id: 2, outcome: "settled" as const, tDate: monday, confirmedOn: tuesday, shares: 25 };
    expect.soft(cloud ? await resolvePendingSubscriptionD1(db, confirmation) : resolvePendingSubscription(confirmation))
      .toMatchObject({ ok: false, error: expect.stringContaining("首期") });
    await publish(db, tuesday, 2);
    clock(wednesday);
    const connection = cloud ? db : undefined;
    const cells = { account: plan.account, symbol: plan.symbol, executionOn: monday, cutoff: "after_15", tDate: tuesday,
      confirmedOn: wednesday, cash: "100", fee: "0", shares: "49.7", reference: "verified" };
    const drafts = [{ file: 1, line: 2, cells }];
    const original = await previewReconciliation("owner", drafts, connection);
    if (!original.ok) throw Error(original.error);
    for (const invalid of [{ tDate: monday, shares: "25" }, { cutoff: "before_15" }]) {
      const wrong = [{ ...drafts[0], cells: { ...cells, ...invalid } }];
      const preview = await previewReconciliation("owner", wrong, connection);
      if (!preview.ok) throw Error(preview.error);
      expect.soft(preview.counts).toMatchObject({ conflict: 1, matched: 0 });
      for (const stamp of [original.stamp, preview.stamp])
        expect.soft((await applyReconciliation("owner", wrong, stamp, connection)).ok).toBe(false);
    }
    expect(await rows(db)).toMatchObject([{ id: 2, t_date: tuesday, shares: 50, invested_total: 100 }]);
    expect(original.counts).toMatchObject({ matched: 1 });
    expect((await applyReconciliation("owner", drafts, original.stamp, connection)).ok).toBe(true);
    await publish(db, tuesday, 2);
    expect((await db.batch([db.prepare("SELECT id,application_on,shares,dca_plan_id FROM positions ORDER BY id").bind()]))[0].results)
      .toEqual([{ id: 1, application_on: tuesday, shares: null, dca_plan_id: null },
        { id: 2, application_on: monday, shares: 49.7, dca_plan_id: 1 }]);
  }), 20000);

  it("首期只有推算 T 时，完整平台回单仍可在原笔更正，不覆盖明确平台 T", () => withLedger(async db => {
    clock(monday, "16:00");
    await create(db, { appliedAt: monday + "T15:15" });
    await create(db, { account: "jd", appliedAt: monday + "T15:15", tDate: tuesday });
    clock(tuesday);
    await reconcile(db);
    await publish(db, tuesday, 2);
    expect(await rows(db)).toMatchObject([{ shares: 50 }, { shares: 50 }]);
    clock(wednesday);
    const drafts = ["alipay", "jd"].map((account, index) => ({ file: 1, line: index + 2, cells: {
      account, symbol: plan.symbol, executionOn: monday, cutoff: "after_15", tDate: monday,
      confirmedOn: wednesday, cash: "100", fee: "0", shares: "49.7", reference: account + "-order" } }));
    const connection = cloud ? db : undefined;
    const preview = await previewReconciliation("owner", drafts, connection);
    if (!preview.ok) throw Error(preview.error);
    expect(preview.counts).toMatchObject({ matched: 1, conflict: 1 });
    expect((await applyReconciliation("owner", drafts, preview.stamp, connection)).ok).toBe(true);
    await reconcile(db);
    await publish(db, tuesday, 2);
    expect((await rows(db)).slice(0, 2)).toMatchObject([
      { id: 1, execution_on: tuesday, t_date: monday, shares: 49.7, auto_generated: 0 },
      { id: 2, execution_on: tuesday, t_date: tuesday, shares: 50, auto_generated: 1 },
    ]);
  }), 20000);

  it("创建时的内嵌扣款不能借执行日冒充首期，预览和直接保存均拒绝", () => withLedger(async db => {
    clock(tuesday);
    const input = { ...plan, appliedAt: monday + "T15:00", tDate: tuesday,
      execution: { status: "bought_before_cutoff" as const, executionDate: tuesday, tDate: tuesday } };
    const conflict = { ok: false, error: expect.stringContaining("首期") };
    expect(previewDcaCreation(input, tuesday)).toMatchObject(conflict);
    expect(cloud ? await createDcaPlanD1(db, input) : upsertDcaPlan(input, { importPastPending: true })).toMatchObject(conflict);
    expect((await db.batch([db.prepare("SELECT id FROM dca_plans").bind()]))[0].results).toEqual([]);
    expect(await rows(db)).toEqual([]);
  }), 20000);

  it("真实实扣可以先记录，首期执行前不能经净值、回单或确认提前转持仓", () => withLedger(async db => {
    const startDate = "2026-12-24", holiday = "2026-12-25", due = "2026-12-28";
    clock(startDate, "16:00");
    const id = await create(db, { startDate, appliedAt: startDate + "T15:00", tDate: holiday });
    const input = { symbol: plan.symbol, account: plan.account, dcaPlanId: id, executionOn: startDate, cutoffPeriod: "after_15" as const,
      cashDebited: 100, feeAmount: 0 };
    expect((cloud ? await createPendingSubscriptionD1(db, input) : createPendingSubscription(input)).ok).toBe(true);
    clock(holiday);
    await publish(db, holiday, 2.5);
    await reconcile(db);
    expect(await rows(db)).toMatchObject([{ execution_on: due, t_date: holiday, shares: null }]);
    const drafts = [{ file: 1, line: 2, cells: { account: plan.account, symbol: plan.symbol, executionOn: startDate,
      cutoff: "after_15", tDate: holiday, confirmedOn: holiday, cash: "100", fee: "0", shares: "40", reference: "holiday" } }];
    expect.soft(await previewReconciliation("owner", drafts, cloud ? db : undefined)).toMatchObject({ counts: { matched: 0, conflict: 1 } });
    const confirm = { id: 1, outcome: "settled" as const, tDate: holiday, confirmedOn: holiday, shares: 40 };
    expect.soft(cloud ? await resolvePendingSubscriptionD1(db, confirm) : resolvePendingSubscription(confirm))
      .toMatchObject({ ok: false, error: expect.stringContaining("执行日") });
    clock(due);
    expect(await reconcile(db)).toEqual([]);
    expect(await rows(db)).toMatchObject([{ id: 1, execution_on: due, t_date: holiday, shares: 40, invested_total: 100 }]);
  }), 20000);

  it("14:59 当日起投留空与明确时刻相同，后续使用常规 15:00 起，未来计划不提前", () => withLedger(async db => {
    clock(monday, "14:59");
    await create(db, {});
    await create(db, { account: "jd", appliedAt: monday + "T14:59" });
    await create(db, { account: "cmb", startDate: wednesday });
    await publish(db, monday, 2);
    expect.soft(await rows(db)).toMatchObject(["alipay", "jd"].map(account => ({
      account, application_on: monday, execution_on: monday, t_date: monday, cutoff_period: "before_15", shares: 50,
    })));
    clock(tuesday);
    await reconcile(db);
    await publish(db, tuesday, 2.5);
    expect(await rows(db)).toMatchObject([{ shares: 50 }, { shares: 50 },
      ...["alipay", "jd"].map(account => ({ account, execution_on: tuesday, t_date: wednesday, cutoff_period: "after_15", shares: null }))]);
  }), 20000);
});

it("workerd D1 在原笔核对实扣及份额，重复回单只计一次", () =>
  isolatedD1(async db => {
    const day = "2026-12-21", confirmed = "2026-12-23";
    const { readInvestmentRecords } = await import("../records/read");
    const { parseRecordFilters } = await import("@/lib/record-filters");
    const records = (debit: string, shares: string) =>
      readInvestmentRecords("owner", parseRecordFilters({ debit, shares, status: "settled" }), db);
    const plan = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay", amount: 100, frequency: "daily", startDate: day };
    expect(await createDcaPlanD1(db, plan, day)).toMatchObject({ ok: true });
    await reconcileDueDcaPlansD1(db, day);
    await saveNavChunkD1(db, [{ code: plan.symbol, navDate: day, nav: 2, dailyChangePct: null, sourceUrl: "test" }], "test", confirmed + "T00:00:00Z");
    const original = await records("unverified", "estimated");
    expect(original).toMatchObject({ rows: [{ shares: 50 }], totals: { verifiedDebitCents: 0 } });
    const id = original.rows[0].id;
    const edit = { id, outcome: "keep" as const, cashDebited: 90, feeAmount: 0 };
    expect(await correctDcaExecutionD1(db, edit, [], "other")).toMatchObject({ ok: false });
    expect(await correctDcaExecutionD1(db, edit, [], "owner")).toMatchObject({ ok: true });
    expect((await records("verified", "estimated")).rows).toMatchObject([{ id, shares: 45 }]);
    const drafts = [{ file: 1, line: 2, cells: { account: plan.account, symbol: plan.symbol, executionOn: day,
      cutoff: "before_15", tDate: day, confirmedOn: confirmed, cash: "90", fee: "0", shares: "45", reference: "DEMO" } }];
    const preview = await previewReconciliation("owner", drafts, db, confirmed, id);
    if (!preview.ok) throw Error(preview.error);
    const apply = () => applyReconciliation("owner", drafts, preview.stamp, db, confirmed, id);
    const saved = await apply();
    expect(saved).toMatchObject({ ok: true, batch: { matched: 1 } });
    expect(await apply()).toEqual(saved);
    expect(await records("verified", "confirmed")).toMatchObject({ rows: [{ id, shares: 45 }], totals: { count: 1, verifiedDebitCents: 9000 } });
    expect((await db.batch([db.prepare("SELECT invested_total FROM dca_plans").bind()]))[0].results).toEqual([{ invested_total: 90 }]);
  }), 20000);
