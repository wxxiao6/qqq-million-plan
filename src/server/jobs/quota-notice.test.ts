import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { localFundDatabase } from "../funds/database";
import { ingestQuotaPayload } from "../funds/quota-ingestion";
import { readQuotaNotice } from "./quota-notice";
import { recordQuotaCollection } from "./quota-status";

vi.stubEnv("P0_TEST_DB", ":memory:");
vi.stubEnv("QUOTA_SOURCE_HOSTS", "pdf.dfcfw.com");
const sqlite = getDb();
const db = localFundDatabase(sqlite);
const today = "2026-12-14";
const now = new Date("2026-12-14T02:00:00Z");
const runId = crypto.randomUUID();
const notice = () => readQuotaNotice(db, "owner", now);
beforeEach(async () => {
  sqlite.exec("SAVEPOINT fixture");
  sqlite.exec(`INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('owner','owner','test','member','2026-12-01')`);
  await recordQuotaCollection(db, { action: "start", runId }, now);
});
afterEach(() => { sqlite.exec("ROLLBACK TO fixture; RELEASE fixture"); });

function plan(code: string, direct: boolean, amount: number, start = today) {
  return sqlite.prepare(`INSERT INTO dca_plans(user_id,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at)
    VALUES ('owner',?,?,?,?,?,'daily',?,'active','2026-12-14')`)
    .run(code, code === "019441" ? "A" : "C", direct ? "direct" : "agency", direct ? "gf_direct" : "jd", amount, start).lastInsertRowid;
}
function upload(code: string, channel: string, scope = code) {
  ingestQuotaPayload(sqlite, { schemaVersion: 1, sourceProvider: "test", observedAt: now.toISOString(), collectionRunId: runId,
    items: [{ fundCode: code, channel, shareClass: code === "019441" ? "A" : "C", currency: "CNY", status: "limited",
      dailyLimit: 5, effectiveOn: "2026-12-11", quotaScope: scope, sourceUrl: "https://pdf.dfcfw.com/notice.pdf" }] },
  crypto.randomUUID(), now);
}

it("distinguishes a failed run, an overdue upload and a closed market from normal collection", async () => {
  const early = new Date("2026-12-13T22:35:00Z");
  expect((await readQuotaNotice(db, null, early)).failure).toBeNull();
  await recordQuotaCollection(db, { action: "finish", runId, status: "failed", collectedCount: 0 }, now);
  expect((await readQuotaNotice(db, null, early)).failure).toBe("failed");
  await recordQuotaCollection(db, { action: "finish", runId, status: "collected", collectedCount: 3 }, now);
  expect((await notice()).failure).toBe("missing");
  expect((await readQuotaNotice(db, null, new Date("2026-12-13T02:00:00Z"))).failure).toBeNull();
  sqlite.prepare("INSERT INTO app_kv(key,value) VALUES('us-market-closed:2026-12-14','test')").run();
  expect((await notice()).failure).toBeNull();
});

it("keeps a Friday gap after Monday's retry, clears it on backfill and never exposes it to guests", async () => {
  const id = plan("019441", false, 5, "2026-12-11");
  upload("019441", "direct");
  expect((await notice()).gaps.map(g => g.date)).toEqual([today, "2026-12-11"]);
  upload("019441", "agency");
  expect(await notice()).toMatchObject({ failure: null, gaps: [{ date: "2026-12-11", channel: "agency" }] });
  expect((await readQuotaNotice(db, null, now)).gaps).toEqual([]);
  sqlite.prepare(`INSERT INTO positions(user_id,dca_plan_id,symbol,account,exposure,cost,status,execution_on,updated_at)
    VALUES('owner',?,'019441','jd','nasdaq',5,'pending','2026-12-11','2026-12-14')`).run(id);
  expect((await notice()).gaps).toEqual([]);
});

it("combines A across channels once, keeps C separate and uses cash instead of counting the plan twice", async () => {
  const id = plan("019441", true, 100);
  plan("019441", false, 5);
  plan("019442", true, 5);
  upload("019441", "direct");
  upload("019441", "agency");
  upload("019442", "direct");
  sqlite.prepare(`INSERT INTO positions(user_id,dca_plan_id,symbol,account,exposure,cost,status,execution_on,updated_at)
    VALUES('owner',?,'019441','gf_direct','nasdaq',5,'pending','2026-12-14','2026-12-14')`).run(id);
  expect((await notice()).conflicts).toMatchObject([{ codes: ["019441"], total: 10, limit: 5, excess: 5, channels: ["direct", "agency"] }]);
  expect((await readQuotaNotice(db, "other", now)).conflicts).toEqual([]);
  sqlite.prepare("UPDATE positions SET status='failed' WHERE dca_plan_id=?").run(id);
  expect((await notice()).conflicts).toEqual([]);
});

it("does not warn at the exact cap or for unrelated scopes, and respects non-debit decisions", async () => {
  const id = plan("019441", true, 2);
  plan("019441", false, 3);
  upload("019441", "direct");
  upload("019441", "agency");
  expect((await notice()).conflicts).toEqual([]);
  sqlite.prepare("UPDATE dca_plans SET amount=3 WHERE id=?").run(id);
  expect((await notice()).conflicts).toMatchObject([{ total: 6, excess: 1 }]);
  upload("019441", "agency", "agency-only");
  expect((await notice()).conflicts).toEqual([]);
  upload("019441", "agency");
  sqlite.prepare(`INSERT INTO dca_quota_reviews(plan_id,execution_on,outcome,planned_amount,daily_limit) VALUES(?,?,'not_debited',100,5)`).run(id,today);
  expect((await notice()).conflicts).toEqual([]);
});

it("总览不得从有冲突的共用上限推断超额，即使另一份额没有计划", async () => {
  plan("019441", true, 3);
  plan("019441", false, 3);
  upload("019441", "direct", "shared");
  upload("019441", "agency", "shared");
  expect((await notice()).conflicts).toMatchObject([{ total: 6, excess: 1 }]);
  ingestQuotaPayload(sqlite, { schemaVersion: 1, sourceProvider: "test", observedAt: now.toISOString(), collectionRunId: runId,
    items: [{ fundCode: "019442", channel: "agency", shareClass: "C", currency: "CNY", status: "limited",
      dailyLimit: 10, effectiveOn: "2026-12-11", quotaScope: "shared", sourceUrl: "https://pdf.dfcfw.com/notice.pdf" }] },
  crypto.randomUUID(), now);
  expect((await notice()).conflicts).toEqual([]);
});
