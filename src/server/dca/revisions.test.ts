import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { plannedDcaEntries, summarizeDcaPlans } from "@/lib/dca-dashboard";
import { nextDcaInstallment } from "@/lib/dca-schedule";
import { localFundDatabase } from "../funds/database";
import { reconcileDueDcaPlanD1, prepareDcaReconciliationD1 } from "../ledger/reconcile-d1";
import { reconcileDueDcaPlan } from "../ledger/recent-pending";
import { correctDcaExecution, listDcaPlans, setDcaPlanStatus, upsertDcaPlan } from "./index";
import { cancelDcaRevision, saveDcaRevision } from "./revisions";
import { correctDcaExecutionD1 } from "./write-d1";

const ledger = isolatedLedger();
const input = {
  symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay",
  startDate: "2026-11-09", amount: 100, frequency: "daily",
  feeKind: "fixed", feeValue: 1, cutoffPeriod: "before_15" as const,
};
function seed() {
  const result = upsertDcaPlan(input);
  if (!result.ok) throw new Error(result.error);
  return result.id;
}
function bookingRows(db: Database.Database) {
  return db.prepare("SELECT id,execution_on,cash_debited,fee_amount,cutoff_period,auto_generated FROM positions ORDER BY execution_on").all();
}

describe("定投调整按期次的北京日期生效", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-09T04:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("调整和撤销只接受当前账号的计划", async () => {
    const id = seed();
    const db = localFundDatabase(ledger.db);
    const edit = { ...input, id, expectedRevision: 0, amount: 60, effectiveOn: "2026-11-11" };
    expect(await saveDcaRevision(db, edit, undefined, "other")).toMatchObject({ ok: false });
    expect(await cancelDcaRevision(db, id, edit.effectiveOn, 0, undefined, "other")).toMatchObject({ ok: false });
    expect(ledger.db.prepare("SELECT COUNT(*) AS n FROM dca_plan_revisions").get()).toEqual({ n: 0 });
  });

  it("日历、预算和延迟补记使用同一版本，历史流水可独立修正", async () => {
    const id = seed();
    const db = ledger.db;
    reconcileDueDcaPlan(id, "2026-11-09");
    const original = bookingRows(db);
    const cloud = new Database(db.serialize());
    try {
      const edit = { ...input, id, effectiveOn: "2026-11-11", expectedRevision: 0, amount: 10, feeValue: 0.2, cutoffPeriod: "after_15" as const };
      for (const database of [db, cloud]) {
        const binding = localFundDatabase(database);
        expect(await saveDcaRevision(binding, edit)).toEqual({ ok: true, id });
        expect(await saveDcaRevision(binding, edit)).toEqual({ ok: true, id });
        expect(database.prepare("SELECT amount,fee_value,schedule_revision FROM dca_plans WHERE id=?").get(id)).toEqual({ amount: 100, fee_value: 1, schedule_revision: 1 });
        expect(bookingRows(database)).toEqual(original);
      }
      const [plan] = listDcaPlans();
      expect(plan.amount).toBe(100);
      expect(nextDcaInstallment(plan, "2026-11-11")).toMatchObject({ date: "2026-11-11", amount: 10, cutoffPeriod: "after_15" });
      expect(plannedDcaEntries([plan], [], "2026-11").slice(0, 3).map(({ date, amount }) => [date, amount])).toEqual([
        ["2026-11-10", 100], ["2026-11-11", 10], ["2026-11-12", 10],
      ]);
      expect(summarizeDcaPlans([plan], [], {}, "2026-11-10").perPlan.get(id)).toMatchObject({ todayPlanned: 100, monthPlanned: 230 });

      vi.setSystemTime(new Date("2026-11-12T04:00:00Z"));
      for (let attempt = 0; attempt < 2; attempt++) {
        reconcileDueDcaPlan(id, "2026-11-12");
        await reconcileDueDcaPlanD1(localFundDatabase(cloud), id, "2026-11-12");
      }
      expect(bookingRows(cloud)).toEqual(bookingRows(db));
      expect(bookingRows(db)).toMatchObject([
        { execution_on: "2026-11-09", cash_debited: 100, fee_amount: 1 },
        { execution_on: "2026-11-10", cash_debited: 100, fee_amount: 1, cutoff_period: "before_15" },
        { execution_on: "2026-11-11", cash_debited: 10, fee_amount: 0.2, cutoff_period: "after_15" },
        { execution_on: "2026-11-12", cash_debited: 10, fee_amount: 0.2, cutoff_period: "after_15" },
      ]);
      expect(listDcaPlans()[0]).toMatchObject({ amount: 10, nextDebitDate: "2026-11-13" });
      const row = bookingRows(db)[0] as { id: number };
      const correction = { id: row.id, cashDebited: 97, feeAmount: 0.8, outcome: "keep" as const };
      expect(correctDcaExecution(correction).ok).toBe(true);
      expect((await correctDcaExecutionD1(localFundDatabase(cloud), correction)).ok).toBe(true);
      expect(bookingRows(cloud)).toEqual(bookingRows(db));
      expect(bookingRows(db)).toMatchObject([{ cash_debited: 97 }, { cash_debited: 100 }, { cash_debited: 10 }, { cash_debited: 10 }]);
      expect(listDcaPlans()[0]).toMatchObject({ amount: 10, schedule: { base: { amount: 100 }, revisions: [{ amount: 10 }] } });
    } finally {
      cloud.close();
    }
  });

  it("只替换待生效调整，拒绝旧表单和已生效撤销，并防止旧记账批次写入", async () => {
    const id = seed();
    const db = localFundDatabase(ledger.db);
    const draft = { ...input, id, effectiveOn: "2026-11-11", expectedRevision: 0, amount: 10 };
    const staleScheduler = await prepareDcaReconciliationD1(db, id, "2026-11-09");
    expect(await saveDcaRevision(db, draft)).toEqual({ ok: true, id });
    await expect(db.batch(staleScheduler!.statements)).rejects.toThrow();
    expect(bookingRows(ledger.db)).toEqual([]);
    expect(await saveDcaRevision(db, { ...draft, amount: 30 })).toMatchObject({ ok: false });
    expect(await saveDcaRevision(db, { ...draft, amount: 20, effectiveOn: "2026-11-10", expectedRevision: 1 })).toEqual({ ok: true, id });
    expect(await cancelDcaRevision(db, id, "2026-11-11", 1)).toMatchObject({ ok: false });
    expect(await cancelDcaRevision(db, id, "2026-11-10", 2, "2026-11-10")).toMatchObject({ ok: false });
    expect(await saveDcaRevision(db, { ...draft, expectedRevision: 2 }, "2026-11-10")).toEqual({ ok: true, id });
    expect(await cancelDcaRevision(db, id, "2026-11-11", 3, "2026-11-10")).toEqual({ ok: true, id });
    expect(await cancelDcaRevision(db, id, "2026-11-11", 3, "2026-11-10")).toEqual({ ok: true, id });
    expect(ledger.db.prepare("SELECT effective_on,amount FROM dca_plan_revisions WHERE plan_id=?").all(id))
      .toEqual([{ effective_on: "2026-11-10", amount: 20 }]);
  });

  it("暂停保留调整，恢复按当天版本跳过暂停期次，结束只撤销未来版本", async () => {
    const id = seed();
    const db = ledger.db;
    const cloud = new Database(db.serialize());
    try {
      const cloudBinding = localFundDatabase(cloud);
      const draft = { ...input, id, effectiveOn: "2026-11-11", expectedRevision: 0, amount: 10 };
      for (const database of [db, cloud]) expect(await saveDcaRevision(localFundDatabase(database), draft)).toEqual({ ok: true, id });
      expect(setDcaPlanStatus(id, "paused")).toEqual({ ok: true, id });
      await reconcileDueDcaPlanD1(cloudBinding, id, "2026-11-09", "paused");
      vi.setSystemTime(new Date("2026-11-12T04:00:00Z"));
      expect(nextDcaInstallment(listDcaPlans()[0])).toBeNull();
      expect(setDcaPlanStatus(id, "active")).toEqual({ ok: true, id });
      await reconcileDueDcaPlanD1(cloudBinding, id, "2026-11-12", "active");
      for (const database of [db, cloud]) expect(await saveDcaRevision(localFundDatabase(database), { ...draft, effectiveOn: "2026-11-16", expectedRevision: 1 })).toEqual({ ok: true, id });
      expect(setDcaPlanStatus(id, "ended")).toEqual({ ok: true, id });
      await reconcileDueDcaPlanD1(cloudBinding, id, "2026-11-12", "ended");
      expect(bookingRows(cloud)).toEqual(bookingRows(db));
      expect(bookingRows(db)).toMatchObject([{ execution_on: "2026-11-09", cash_debited: 100 }, { execution_on: "2026-11-12", cash_debited: 10 }]);
      for (const database of [db, cloud]) expect(database.prepare("SELECT effective_on FROM dca_plan_revisions").all()).toEqual([{ effective_on: "2026-11-11" }]);
    } finally {
      cloud.close();
    }
  });

  it("仅调整金额时保留隔周相位，改变频率时从生效日寻找首个新期次", async () => {
    const seedPlan = upsertDcaPlan({ ...input, frequency: "biweekly", weekday: 1 });
    if (!seedPlan.ok) throw new Error(seedPlan.error);
    const db = localFundDatabase(ledger.db);
    const draft = { ...input, id: seedPlan.id, frequency: "biweekly", weekday: 1, effectiveOn: "2026-11-16", expectedRevision: 0, amount: 10 };
    expect(await saveDcaRevision(db, draft)).toEqual({ ok: true, id: seedPlan.id });
    expect(nextDcaInstallment(listDcaPlans()[0], "2026-11-16")).toMatchObject({ date: "2026-11-23", amount: 10 });
    expect(await saveDcaRevision(db, { ...draft, expectedRevision: 1, frequency: "weekly", weekday: 3 })).toEqual({ ok: true, id: seedPlan.id });
    expect(nextDcaInstallment(listDcaPlans()[0], "2026-11-16")).toMatchObject({ date: "2026-11-18", amount: 10 });
  });
});

it("原渠道省略时沿用，变更平台、基金或份额以及调整时夹带实扣均拒绝", async () => {
  const db = localFundDatabase(ledger.db);
  const id = seed();
  const edit = { ...input, id, effectiveOn: "2026-11-10", expectedRevision: 0, amount: 80 };
  for (const override of [{ account: "jd" }, { symbol: "016452" }, { shareClass: "C" }, { channelKind: "direct", account: "gf_direct" },
    { execution: { status: "bought_before_cutoff" as const, executionDate: "2026-11-09" } }]) {
    expect(await saveDcaRevision(db, { ...edit, ...override }, "2026-11-09")).toMatchObject({ ok: false });
  }
  expect(await saveDcaRevision(db, { ...edit, account: undefined }, "2026-11-09")).toMatchObject({ ok: true });
  expect(bookingRows(ledger.db)).toHaveLength(0);
});
