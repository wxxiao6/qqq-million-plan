import { isolatedLedger } from "@/test/isolated-ledger";
import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

isolatedLedger();

function binding(db: Database.Database, beforeWrite?: () => void): ReconcileD1 {
  let calls = 0;
  return {
    prepare(sql) { return { bind(...values) { return { sql, values } as unknown as ReturnType<ReconcileD1["prepare"]>; } }; },
    async batch(statements) { if (++calls === 3) beforeWrite?.(); return db.transaction(() => statements.map((item) => {
      const { sql, values } = item as unknown as { sql: string; values: (string | number | null)[] };
      const stmt = db.prepare(sql);
      return { results: stmt.reader ? stmt.all(...values) : (stmt.run(...values), []) };
    }))(); },
  };
}

describe("D1 plan editing", () => {
  it("rejects moving an existing plan before reconciliation and preserves history on a valid edit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-14T04:00:00Z"));
      const { getDb } = await import("../db");
      const { upsertDcaPlan } = await import("./index");
      const { createPendingSubscription, resolvePendingSubscription } = await import("../ledger/pending");
      const { editDcaPlanD1 } = await import("./edit-d1");
      const db = getDb();
      const input = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay", amount: 10, frequency: "daily", startDate: "2026-10-12" };
      const plan = upsertDcaPlan(input); if (!plan.ok) throw new Error(plan.error);
      const record = createPendingSubscription({ symbol: input.symbol, account: "alipay", dcaPlanId: plan.id, executionOn: "2026-10-12", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 });
      if (!record.ok) throw new Error(record.error);
      expect(resolvePendingSubscription({ id: record.id, outcome: "settled", shares: 5, tDate: "2026-10-12", confirmedOn: "2026-10-13" }).ok).toBe(true);
      const pending = createPendingSubscription({ symbol: input.symbol, account: "alipay", dcaPlanId: plan.id, executionOn: "2026-10-13", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 });
      if (!pending.ok) throw new Error(pending.error);
      // Simulate a historical row whose original platform differs from the current plan.
      db.prepare("UPDATE positions SET account='cmb' WHERE id=?").run(pending.id);

      const cloud = new Database(db.serialize());
      try {
        const planSql = "SELECT * FROM dca_plans WHERE id=?";
        const positionSql = "SELECT * FROM positions ORDER BY id";
        const beforePlan = db.prepare(planSql).get(plan.id);
        const beforeHistory = db.prepare(positionSql).all();
        expect(beforeHistory).toHaveLength(2);
        const edit = { ...input, id: plan.id, amount: 20 };
        const attemptedMove = { ...edit, account: "jd" };
        const d1 = binding(cloud);
        const batches = vi.spyOn(d1, "batch");
        const localMove = upsertDcaPlan(attemptedMove, { importPastPending: false });
        expect(localMove).toMatchObject({ ok: false, error: expect.stringContaining("不可更改") });
        expect(await editDcaPlanD1(d1, attemptedMove, "2026-10-14")).toEqual(localMove);
        expect(batches).toHaveBeenCalledTimes(1);
        for (const database of [db, cloud]) {
          expect(database.prepare(planSql).get(plan.id)).toEqual(beforePlan);
          expect(database.prepare(positionSql).all()).toEqual(beforeHistory);
        }

        expect(await editDcaPlanD1(binding(cloud), edit, "2026-10-14")).toEqual({ ok: true, id: plan.id });
        expect(upsertDcaPlan(edit, { importPastPending: false })).toEqual({ ok: true, id: plan.id });
        expect(cloud.prepare(planSql).get(plan.id)).toEqual(db.prepare(planSql).get(plan.id));
        expect(cloud.prepare(positionSql).all()).toEqual(db.prepare(positionSql).all());
        for (const database of [db, cloud]) {
          expect(database.prepare(planSql).get(plan.id)).toMatchObject({ amount: 20, account: "alipay" });
          const history = database.prepare(positionSql).all();
          expect(history.slice(0, 2)).toEqual(beforeHistory);
          expect(history.slice(2)).toMatchObject([{ execution_on: "2026-10-14", cash_debited: 10, account: "alipay" }]);
        }
      } finally {
        cloud.close();
      }
    } finally { vi.useRealTimers(); }
  });

  it("rejects changes to each identity field even before the first record", async () => {
    const { getDb } = await import("../db");
    const { upsertDcaPlan } = await import("./index");
    const { editDcaPlanD1 } = await import("./edit-d1");
    const db = getDb();
    const input = { symbol: "016452", shareClass: "A", channelKind: "agency", account: "alipay", amount: 10, frequency: "daily", startDate: "2026-10-12" };
    const plan = upsertDcaPlan(input); if (!plan.ok) throw new Error(plan.error);
    const cloud = new Database(db.serialize());
    try {
      const planSql = "SELECT * FROM dca_plans WHERE id=?";
      const beforePlan = db.prepare(planSql).get(plan.id);
      for (const change of [
        { symbol: "019547" },
        { shareClass: "F" },
        { channelKind: "direct", account: "gf_direct" },
        { account: "jd" },
        { account: "gf_direct" },
      ]) {
        const edit = { ...input, id: plan.id, ...change };
        const local = upsertDcaPlan(edit, { importPastPending: false });
        expect(local).toMatchObject({ ok: false });
        expect(await editDcaPlanD1(binding(cloud), edit, "2026-10-14")).toEqual(local);
        for (const database of [db, cloud]) {
          expect(database.prepare("SELECT count(*) AS n FROM positions WHERE dca_plan_id=?").get(plan.id)).toEqual({ n: 0 });
          expect(database.prepare(planSql).get(plan.id)).toEqual(beforePlan);
        }
      }
    } finally {
      cloud.close();
    }
  });

  it("uses a known stored account for an omitted edit account and rejects ambiguous stored accounts", async () => {
    const { getDb } = await import("../db");
    const { upsertDcaPlan } = await import("./index");
    const { editDcaPlanD1 } = await import("./edit-d1");
    const db = getDb();
    const input = { symbol: "016452", shareClass: "A", channelKind: "agency", amount: 10, frequency: "daily", startDate: "2099-01-01" };
    const plan = upsertDcaPlan({ ...input, account: "jd" }); if (!plan.ok) throw new Error(plan.error);
    const cloud = new Database(db.serialize());
    try {
      const edit = { ...input, id: plan.id, amount: 20 };
      const planSql = "SELECT account,amount FROM dca_plans WHERE id=?";
      expect(upsertDcaPlan(edit)).toEqual({ ok: true, id: plan.id });
      expect(await editDcaPlanD1(binding(cloud), edit, "2026-10-14")).toEqual({ ok: true, id: plan.id });
      for (const database of [db, cloud]) {
        expect(database.prepare(planSql).get(plan.id)).toEqual({ account: "jd", amount: 20 });
      }
      for (const account of [null, "gf_direct"]) {
        for (const database of [db, cloud]) {
          database.prepare("UPDATE dca_plans SET account=? WHERE id=?").run(account, plan.id);
        }
        const legacyEdit = { ...edit, amount: 30 };
        const local = upsertDcaPlan(legacyEdit, { importPastPending: false });
        expect(local).toMatchObject({ ok: false, error: expect.stringContaining("无法确定原购买平台") });
        expect(await editDcaPlanD1(binding(cloud), legacyEdit, "2026-10-14")).toEqual(local);
        for (const database of [db, cloud]) {
          expect(database.prepare(planSql).get(plan.id)).toEqual({ account, amount: 20 });
        }
      }
    } finally {
      cloud.close();
    }
  });

  it("rejects an edit when the plan changes concurrently", async () => {
    const { getDb } = await import("../db");
    const { upsertDcaPlan } = await import("./index");
    const { editDcaPlanD1 } = await import("./edit-d1");
    const db = getDb();
    const input = { symbol: "021778", shareClass: "F", channelKind: "direct", account: "gf_direct", amount: 10, frequency: "daily", startDate: "2099-01-01" };
    const plan = upsertDcaPlan(input); if (!plan.ok) throw new Error(plan.error);
    const cloud = new Database(db.serialize());
    const d1 = binding(cloud, () => cloud.prepare("UPDATE dca_plans SET amount=30 WHERE id=?").run(plan.id));
    expect(await editDcaPlanD1(d1, { ...input, id: plan.id, amount: 20 }, "2026-10-14")).toMatchObject({ ok: false });
    expect(cloud.prepare("SELECT amount FROM dca_plans WHERE id=?").get(plan.id)).toEqual({ amount: 30 });
    cloud.close();
  });

  it("includes a manual execution in the edit transaction", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-14T04:00:00Z"));
      const { getDb } = await import("../db");
      const { upsertDcaPlan } = await import("./index");
      const { editDcaPlanD1 } = await import("./edit-d1");
      const db = getDb();
      const input = { symbol: "016452", shareClass: "A", channelKind: "agency", account: "jd", amount: 10, frequency: "daily", startDate: "2099-01-01" };
      const plan = upsertDcaPlan(input); if (!plan.ok) throw new Error(plan.error);
      const cloud = new Database(db.serialize());
      const edit = { ...input, id: plan.id, execution: { status: "bought_before_cutoff" as const, executionDate: "2026-10-14", actualCashDebited: 15, actualFeeAmount: 1 } };
      expect(await editDcaPlanD1(binding(cloud), edit, "2026-10-14")).toEqual(upsertDcaPlan(edit, { importPastPending: false }));
      const sql = "SELECT account,cost,cash_debited,fee_amount,status,execution_on,cutoff_period,note FROM positions WHERE dca_plan_id=?";
      expect(cloud.prepare(sql).all(plan.id)).toEqual(db.prepare(sql).all(plan.id));
      expect(cloud.prepare("SELECT invested_total,next_debit_date FROM dca_plans WHERE id=?").get(plan.id)).toEqual(db.prepare("SELECT invested_total,next_debit_date FROM dca_plans WHERE id=?").get(plan.id));
      cloud.close();
    } finally { vi.useRealTimers(); }
  });
});
