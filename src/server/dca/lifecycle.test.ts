import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { beijingTodayISO } from "@/lib/format";
import { groupNasdaqHoldings, summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";
import { summarizeDcaPlans } from "@/lib/dca-dashboard";
import { previewDcaCreation } from "@/lib/dca-creation";
import { parseRecordFilters } from "@/lib/record-filters";
import { subscriptionDate } from "@/lib/subscription-date";
import type { DcaInput } from "@/lib/dca";
import { localFundDatabase } from "../funds/database";
import { runScheduledDca } from "../jobs/scheduled-dca";
import { getDynamicSummary, getExposureSummary, listPositionDetails } from "../ledger";
import { readFundHoldingsD1 } from "../holdings/read-d1";
import { importNavCsvD1 } from "../ledger/import-d1";
import { createPendingSubscription, resolvePendingSubscription } from "../ledger/pending";
import { createPendingSubscriptionD1, resolvePendingSubscriptionD1 } from "../ledger/pending-d1";
import { reconcileDueDcaPlans, saveRecentNavHistory } from "../ledger/recent-pending";
import { reconcileDueDcaPlansD1 } from "../ledger/reconcile-d1";
import { saveNavChunkD1, syncNavChunkD1, updatePortfolioSnapshotD1 } from "../market/nav-d1";
import { applyReconciliation, previewReconciliation } from "../records/reconciliation";
import { parseTiantianNav, tiantianNavSource } from "../market/tiantian";
import { readInvestmentRecords } from "../records/read";
import { correctDcaExecution, listDcaExecutionHistory, listDcaPlans, recordPlanExecution, upsertDcaPlan } from "./index";
import { createDcaPlanD1 } from "./create-d1";
import { correctDcaExecutionD1, recordPlanExecutionD1 } from "./write-d1";
import { listQuotaReviews, resolveQuotaReview } from "./quota-review";

const ledger = isolatedLedger();
const database = () => localFundDatabase(ledger.db);
const monday = "2026-12-21", tuesday = "2026-12-22";
const plan = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "alipay", amount: 100, frequency: "daily", startDate: monday };
const clock = (day: string, time = "00:00") => vi.setSystemTime(new Date(day + "T" + time + ":00+08:00"));
const rows = () => ledger.db.prepare(`SELECT id,execution_on AS day,t_date AS tDate,recorded_at AS recordedAt,nav_received_at AS received,
  status,cost,shares FROM positions ORDER BY execution_on`).all() as Array<{ id: number; day: string; tDate: string; recordedAt: string; received: string; status: string; cost: number; shares: number | null }>;
const assets = () => summarizeNasdaqHoldings(groupNasdaqHoldings(listPositionDetails("owner"), {}));
const price = (navDate: string, nav: number) => ({ code: plan.symbol, currency: "CNY", shareClass: "A", navDate, nav, sourceUrl: "test", dailyChangePct: null });
function quota(day: string, cap: number | null) {
  ledger.db.prepare(`INSERT OR REPLACE INTO quota_current(code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,updated_at)
    VALUES ('019547','A','agency',?,?,'CNY',?,?,'test','official',?)`)
    .run(cap == null ? "paused" : "limited", cap, day, day + "T00:00:00+08:00", day);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(monday, "16:00");
  ledger.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at) VALUES ('owner','test','test','admin','2026-12-01')`);
});
afterEach(() => vi.useRealTimers());

describe.each(["sqlite", "d1"])("%s 定投全流程", runtime => {
  const cloud = runtime === "d1";
  async function create(override: Partial<DcaInput> = {}) {
    const input = { ...plan, ...override };
    const result = cloud ? await createDcaPlanD1(database(), input) : upsertDcaPlan(input, { importPastPending: true });
    if (!result.ok) throw new Error(result.error);
    return result.id;
  }
  async function reconcile() {
    expect(cloud ? await reconcileDueDcaPlansD1(database()) : reconcileDueDcaPlans()).toEqual([]);
  }
  async function publish(day: string, nav: number) {
    if (cloud) await saveNavChunkD1(database(), [price(day, nav)], "test", new Date().toISOString());
    else saveRecentNavHistory(plan.symbol, [{ asOf: day, nav }]);
  }

  const delayed = { appliedAt: monday + "T15:00", cutoffPeriod: "after_15" as const, tDate: tuesday };
  const receipt = { file: 1, line: 2, cells: { account: "alipay", symbol: plan.symbol, executionOn: monday,
    tDate: tuesday, confirmedOn: "2026-12-23", cutoff: "after_15", cash: "100", fee: "0", shares: "50", reference: "A-1" } };
  const manual = (dcaPlanId: number | null, executionOn = monday, tDate = tuesday, cutoffPeriod: "before_15" | "after_15" = "after_15") => {
    const input = { symbol: plan.symbol, account: "alipay" as const, executionOn, tDate, cutoffPeriod, dcaPlanId, cashDebited: 100, feeAmount: 0 };
    return cloud ? createPendingSubscriptionD1(database(), input) : createPendingSubscription(input);
  };
  it.each([false, true])("同一笔顺延申请，先补录 %s，零点重入和补录重试均不增加本金", async first => {
    const id = await create(delayed);
    if (first) expect((await manual(id)).ok).toBe(true);
    clock(tuesday);
    await reconcile();
    await publish(tuesday, 2);
    const original = rows()[0].id;
    clock("2026-12-23");
    await manual(id);
    await manual(id);
    await publish(tuesday, 2);
    expect(rows()).toMatchObject([{ id: original, day: tuesday, tDate: tuesday, shares: 50 }]);
    expect(listDcaPlans()[0].investedTotal).toBe(100);
    expect(getExposureSummary()).toMatchObject({ verifiedDebitCash: 100 });
  });

  it("21 日 15:00 申请、22 日期次与净值，23 日回单和重试均核对原笔", async () => {
    await create(delayed);
    clock(tuesday);
    await reconcile();
    await publish(tuesday, 2);
    const [original] = rows();
    expect(listDcaExecutionHistory()).toMatchObject([{ applicationOn: monday, executionOn: tuesday, tDate: tuesday, cutoffPeriod: "after_15" }]);
    expect((await readInvestmentRecords("owner", parseRecordFilters({}), cloud ? database() : undefined)).rows)
      .toMatchObject([{ applicationOn: monday, executionOn: tuesday, tDate: tuesday, cutoffPeriod: "after_15" }]);
    clock("2026-12-23");
    const db = cloud ? database() : undefined;
    const preview = await previewReconciliation("owner", [receipt], db);
    expect(preview).toMatchObject({ counts: { matched: 1, unmatched: 0 } });
    if (!preview.ok) throw Error(preview.error);
    for (let i = 0; i < 2; i++) expect((await applyReconciliation("owner", [receipt], preview.stamp, db)).ok).toBe(true);
    expect(await previewReconciliation("owner", [receipt], db)).toMatchObject({ counts: { duplicate: 1 } });
    expect(rows()).toMatchObject([{ id: original.id, day: tuesday, tDate: tuesday, shares: 50 }]);
    expect(listDcaPlans()[0].investedTotal).toBe(100);
    expect(getExposureSummary()).toMatchObject({ verifiedDebitCash: 100 });
  });

  it.each([undefined, monday + "T16:00"])("16:00 创建当日起投，首期 %s 只顺延一次", async appliedAt => {
    await create({ appliedAt, cutoffPeriod: "after_15" });
    expect(rows()).toHaveLength(0);
    clock(tuesday);
    await reconcile();
    await publish(tuesday, 2);
    expect(rows()).toMatchObject([{ day: tuesday, tDate: tuesday, shares: 50 }]);
  });

  it("16:00 缺省首期跨过本周时，双周预览、创建和重跑保持同一相位", async () => {
    const input = { frequency: "biweekly", weekday: 1 };
    const next = "2027-01-04";
    expect(previewDcaCreation({ ...plan, ...input }, monday)).toMatchObject({ count: 0, nextDate: next });
    await create(input);
    await reconcile();
    expect(rows()).toHaveLength(0);
    expect(listDcaPlans()[0].nextDebitDate).toBe(next);
    clock(next);
    await reconcile();
    expect(rows()).toMatchObject([{ day: next, tDate: next }]);
  });

  it("21 日申请填 18 日 T，创建预览、绕过预览的计划和关联补录都拦截", async () => {
    const prior = "2026-12-18";
    const bad = { ...plan, account: "jd", appliedAt: monday + "T14:59", tDate: prior };
    expect.soft(previewDcaCreation(bad, monday).ok).toBe(false);
    expect.soft((cloud ? await createDcaPlanD1(database(), bad) : upsertDcaPlan(bad)).ok).toBe(false);
    clock(prior);
    const id = await create();
    await publish(prior, 2.5);
    clock(monday);
    expect.soft((await manual(id, monday, prior, "before_15")).ok).toBe(false);
    await reconcile();
    await publish(monday, 2);
    expect(rows()).toMatchObject([{ day: monday, tDate: monday, shares: 50 }]);
    expect(assets()).toMatchObject({ cost: 100, marketValue: 100, holdingPnl: 0 });
  });

  it("同 T 同额的两笔真实申购不合并，平台、基金和申请日相同时报冲突", async () => {
    await create(delayed);
    clock(tuesday);
    await reconcile();
    expect((await manual(null)).ok).toBe(true);
    await publish(tuesday, 2);
    clock("2026-12-23");
    expect(await previewReconciliation("owner", [receipt], cloud ? database() : undefined)).toMatchObject({ counts: { conflict: 1, matched: 0 } });
    // Standalone manual QDII remains pending until the user supplies confirmed shares.
    expect(assets()).toMatchObject({ cost: 100, pendingCash: 100, settledCount: 1 });
    expect(rows()).toHaveLength(2);
  });

  it("不同计划和同计划相邻两期，同 T 同额分别结转，回单只写指定申请日与平台", async () => {
    clock("2026-12-18");
    const id = await create();
    await create({ account: "jd" });
    clock(monday);
    expect((await manual(id)).ok).toBe(true);
    clock(tuesday);
    await reconcile();
    await publish(monday, 2);
    await publish(tuesday, 2);
    await reconcile();
    expect(rows().map(row => row.shares)).toEqual([50, 50, 50, 50]);
    expect(listDcaPlans().map(p => p.investedTotal)).toEqual([200, 200]);
    clock("2026-12-23");
    const db = cloud ? database() : undefined;
    const drafts = [{ ...receipt, cells: { ...receipt.cells, shares: "49.7" } }];
    const preview = await previewReconciliation("owner", drafts, db);
    if (!preview.ok) throw Error(preview.error);
    expect(preview.counts.matched).toBe(1);
    expect((await applyReconciliation("owner", drafts, preview.stamp, db)).ok).toBe(true);
    await publish(tuesday, 2);
    expect(ledger.db.prepare("SELECT dca_plan_id,execution_on,t_date FROM positions WHERE shares=49.7").all())
      .toEqual([{ dca_plan_id: id, execution_on: monday, t_date: tuesday }]);
    expect(rows().filter(r => r.shares === 50)).toHaveLength(3);
    expect(assets()).toMatchObject({ cost: 400, pendingCash: 0 });
  });

  it("错误日期不能绕过首期、单笔、回单、确认或底层写入，也不能改变原账", async () => {
    const prior = "2026-12-18";
    const execution = { status: "bought_after_cutoff" as const, executionDate: monday, tDate: prior };
    const bad = { ...plan, execution };
    expect(previewDcaCreation(bad, monday).ok).toBe(false);
    expect((cloud ? await createDcaPlanD1(database(), bad) : upsertDcaPlan(bad, { importPastPending: true })).ok).toBe(false);
    expect(listDcaPlans()).toHaveLength(0);
    const id = await create(delayed);
    expect((cloud ? await recordPlanExecutionD1(database(), id, execution) : recordPlanExecution(id, execution)).ok).toBe(false);
    expect((await manual(null, monday, prior)).ok).toBe(false);
    clock(tuesday);
    await reconcile();
    const original = rows();
    const input = { id: original[0].id, outcome: "settled" as const, shares: 40, tDate: prior, confirmedOn: tuesday };
    expect((cloud ? await resolvePendingSubscriptionD1(database(), input) : resolvePendingSubscription(input)).ok).toBe(false);
    const drafts = [{ ...receipt, cells: { ...receipt.cells, tDate: prior, confirmedOn: tuesday } }];
    const db = cloud ? database() : undefined;
    const preview = await previewReconciliation("owner", drafts, db);
    if (!preview.ok) throw Error(preview.error);
    expect(preview.counts.invalid).toBe(1);
    for (const stamp of [preview.stamp, "0".repeat(64)]) expect((await applyReconciliation("owner", drafts, stamp, db)).ok).toBe(false);
    expect(() => ledger.db.prepare("UPDATE positions SET t_date=? WHERE id=?").run(prior, input.id)).toThrow("T precedes application");
    expect(rows()).toEqual(original);
    expect(listDcaPlans()[0].investedTotal).toBe(100);
    await publish(prior, 2.5);
    expect(rows()[0].shares).toBeNull();
    await publish(tuesday, 2);
    expect(rows()).toMatchObject([{ id: input.id, shares: 50 }]);
  });

  it("15:15 申请有合法当日平台 T，回单和手工确认均保留原期次", async () => {
    await create({ appliedAt: monday + "T15:15", tDate: monday });
    const db = cloud ? database() : undefined;
    const drafts = [{ ...receipt, cells: { ...receipt.cells, tDate: monday, confirmedOn: monday } }];
    expect(await previewReconciliation("owner", drafts, db)).toMatchObject({ counts: { matched: 1, invalid: 0 } });
    const input = { id: rows()[0].id, outcome: "settled" as const, shares: 49.7, tDate: monday, confirmedOn: monday };
    expect((cloud ? await resolvePendingSubscriptionD1(database(), input) : resolvePendingSubscription(input)).ok).toBe(true);
    await publish(monday, 2);
    expect(rows()).toMatchObject([{ day: monday, tDate: monday, shares: 49.7 }]);
  });

  it("12/24 15:00 后无平台 T 等到 28 日，有明确平台 T 保留 25 日，休市日均不自动记账", async () => {
    const startDate = "2026-12-24", holiday = "2026-12-25", next = "2026-12-28";
    clock(startDate, "16:00");
    const input = { startDate, appliedAt: startDate + "T15:00" };
    await create(input);
    await create({ ...input, account: "jd", tDate: holiday });
    clock(holiday);
    await reconcile();
    expect(rows()).toEqual([]);
    clock(next);
    await reconcile();
    await publish(next, 2);
    await publish(holiday, 2.5);
    expect(ledger.db.prepare("SELECT account,application_on,execution_on,t_date,shares FROM positions ORDER BY account").all())
      .toEqual([{ account: "alipay", application_on: startDate, execution_on: next, t_date: next, shares: 50 },
        { account: "jd", application_on: startDate, execution_on: next, t_date: holiday, shares: 40 }]);
  });

  it("顺延首期经限额核对后继续按实际申请日匹配，错误时段和金额不盲并", async () => {
    quota(tuesday, 50);
    const id = await create(delayed);
    clock(tuesday);
    await reconcile();
    const [review] = await listQuotaReviews(database(), "owner", tuesday);
    expect(await resolveQuotaReview(database(), "owner", { ...review, cash: 90 })).toMatchObject({ ok: true });
    expect((await manual(id, monday, tuesday, "before_15")).ok).toBe(false);
    await publish(tuesday, 2);
    expect(rows()).toMatchObject([{ day: tuesday, tDate: tuesday, shares: 45 }]);
    expect(listDcaExecutionHistory()).toMatchObject([{ applicationOn: monday, cutoffPeriod: "after_15" }]);
    expect(ledger.db.prepare("SELECT t_date_source FROM positions").get()).toEqual({ t_date_source: "platform" });
    expect(listDcaPlans()[0].investedTotal).toBe(90);
  });

  it("055 仅有 T 且缺实际申购证据时，不按同额同 T 盲并或新增", async () => {
    const id = await create(delayed);
    ledger.db.prepare("UPDATE dca_plans SET first_application_on=NULL,first_execution_on=NULL,first_cutoff_period=NULL WHERE id=?").run(id);
    clock(tuesday);
    await reconcile();
    await publish(tuesday, 2);
    expect((await manual(id)).ok).toBe(false);
    expect(rows()).toMatchObject([{ day: tuesday, shares: 50 }]);
    expect(getExposureSummary()).toMatchObject({ verifiedDebitCash: 0, bookedCash: 100 });
  });

  it("当期估值不采用未来净值，包括历史缓存", async () => {
    await create({ tDate: monday });
    await publish(monday, 2);
    clock(tuesday);
    await publish("2026-12-24", 2.5);
    expect.soft(assets()).toMatchObject({ marketValue: 100, holdingPnl: 0 });
    ledger.db.exec("INSERT OR REPLACE INTO nav_snapshots(symbol,as_of,nav,source) VALUES ('019547','2026-12-24',2.5,'test')");
    expect(assets()).toMatchObject({ marketValue: 100, holdingPnl: 0 });
    const db = database();
    expect((await importNavCsvD1(db, "019547,2026-12-24,3")).ok).toBe(false);
    await updatePortfolioSnapshotD1(db, tuesday);
    expect(ledger.db.prepare("SELECT dynamic_mv FROM portfolio_snapshots WHERE as_of=?").get(tuesday)).toEqual({ dynamic_mv: 100 });
    const { positions } = await readFundHoldingsD1(db, "owner");
    expect(summarizeNasdaqHoldings(groupNasdaqHoldings(positions, {}))).toMatchObject({ marketValue: 100, holdingPnl: 0 });
  });

  it("周六历史自动在途按账本汇总，排期仍跳过休市日", async () => {
    const id = await create(delayed);
    ledger.db.prepare(`INSERT INTO positions(account,exposure,symbol,cost,cash_debited,status,execution_on,dca_plan_id,auto_generated,updated_at)
      VALUES('alipay','nasdaq','019547',100,100,'pending','2026-11-21',?,1,'2026-11-21')`).run(id);
    expect(assets().pendingCash).toBe(100);
    expect((await readInvestmentRecords("owner", parseRecordFilters({}), cloud ? database() : undefined)).totals.pendingCents).toBe(10000);
    expect(summarizeDcaPlans(listDcaPlans(), listDcaExecutionHistory(), {}, "2026-11-21")).toMatchObject({ monthRecorded: 100, monthPending: 100 });
  });

  it("14:59 申请，16:00 录入，零点重跑不变。无前序行情，周三净值到达只转原笔 50 份", async () => {
    await create({ appliedAt: "2026-12-21T14:59" });
    await reconcile();
    expect(rows()).toMatchObject([{ day: monday, tDate: monday, status: "pending", recordedAt: "2026-12-21T08:00:00.000Z", shares: null }]);
    const id = rows()[0].id;
    expect(assets()).toMatchObject({ pendingCash: 100, settledCount: 0, cost: 0, marketValue: null, holdingPnl: null });
    clock("2026-12-23", "20:00");
    await publish(monday, 2);
    await publish(monday, 2);
    expect(rows()).toMatchObject([{ id, day: monday, tDate: monday, received: "2026-12-23T12:00:00.000Z", shares: 50, cost: 100, status: "settled" }]);
    expect(assets()).toMatchObject({ pendingCash: 0, settledCount: 1, cost: 100, marketValue: 100, holdingPnl: 0 });
    expect(listDcaPlans()[0].investedTotal).toBe(100);
    for (const view of [getExposureSummary(), getDynamicSummary()]) {
      expect(view).toMatchObject({ bookedCash: 100, settledCash: 100, verifiedDebitCash: 0, pending: null, holdingPnl: 0 });
    }
    expect(summarizeDcaPlans(listDcaPlans(), listDcaExecutionHistory(), {}, monday))
      .toMatchObject({ monthRecorded: 100, monthSettled: 100, monthPending: 0, monthVerifiedDebit: 0 });
    const records = await readInvestmentRecords("owner", parseRecordFilters({}), cloud ? database() : undefined);
    expect(records.totals).toEqual({ count: 1, pendingCents: 0, settledCents: 10000, verifiedDebitCents: 0 });
  });

  it("平台归属日优先，整点及未填平台信息的晚建计划等待次日，暂停和未来计划不生成", async () => {
    await create({ tDate: monday, appliedAt: monday + "T15:00" });
    await create({ account: "jd", appliedAt: monday + "T07:00:00Z" });
    await create({ account: "cmb" });
    await create({ account: "gf_direct", channelKind: "direct", startDate: "2027-01-08" });
    expect(rows()).toMatchObject([{ day: monday, tDate: monday }]);
    ledger.db.prepare("UPDATE dca_plans SET status='paused' WHERE account='alipay'").run();
    await reconcile();
    clock(tuesday);
    await reconcile();
    await reconcile();
    expect(rows().map(r => r.day)).toEqual([monday, tuesday, tuesday]);
  });

  it("延后首期按平台日期预占一次，15:00 起的常规时段只作用于后续期次", async () => {
    await create({ tDate: tuesday, cutoffPeriod: "after_15" });
    expect(rows()).toEqual([]);
    expect(listDcaPlans()[0].nextDebitDate).toBe(tuesday);
    expect(ledger.db.prepare("SELECT imported_through FROM dca_plans").get()).toMatchObject({ imported_through: monday });
    clock("2026-12-23");
    await reconcile();
    expect(rows()).toMatchObject([{ day: tuesday, tDate: tuesday }, { day: "2026-12-23", tDate: "2026-12-24" }]);
  });

  it("周五 15:01 申请，周一该基金暂停，周二才执行，周投和月投不变成日投", async () => {
    clock("2026-12-18", "15:01");
    quota(monday, null);
    await create({ startDate: "2026-12-18", appliedAt: "2026-12-18T15:01" });
    await create({ account: "jd", startDate: "2026-12-18", frequency: "weekly", weekday: 1 });
    await create({ account: "cmb", startDate: "2026-12-18", frequency: "monthly", monthDay: 23 });
    clock(monday);
    await reconcile();
    expect(rows()).toEqual([]);
    clock("2026-12-23");
    await reconcile();
    expect(rows().map(r => [r.day, r.tDate])).toEqual([[tuesday,tuesday], ["2026-12-23","2026-12-23"], ["2026-12-23","2026-12-23"]]);
    expect(listDcaPlans().find(p => p.account === "jd")?.nextDebitDate).toBe("2026-12-28");
  });

  it("12/18 有快照，22 日先到仅转 40 份，21 日迟到转 50 份，重放本金仍为 200", async () => {
    await publish("2026-12-18", 1);
    clock(tuesday, "12:00");
    await create();
    const before = rows();
    expect(before.map(r => r.day)).toEqual([monday, tuesday]);
    clock("2026-12-23");
    await publish(tuesday, 2.5);
    expect(rows()).toMatchObject([{ id: before[0].id, tDate: monday, status: "pending", shares: null }, { id: before[1].id, tDate: tuesday, status: "settled", shares: 40 }]);
    expect(assets()).toMatchObject({ pendingCash: 100, cost: 100, marketValue: 100, holdingPnl: 0 });
    await publish(monday, 2);
    await publish(tuesday, 2.5);
    await publish(monday, 2);
    expect(rows().map(r => [r.id, r.shares])).toEqual([[before[0].id, 50], [before[1].id, 40]]);
    expect(assets()).toMatchObject({ pendingCash: 0, settledCount: 2, cost: 200, marketValue: 225, holdingPnl: 25 });
    expect(listDcaPlans()[0].investedTotal).toBe(200);
  });

  it("归属日匹配申购限额，超限不推断实扣，核对后只记 90 元和 45 份", async () => {
    quota(tuesday, 50);
    clock("2026-12-18");
    await create({ cutoffPeriod: "after_15" });
    clock(monday, "10:00");
    await reconcile();
    expect(rows()).toEqual([]);
    const [review] = await listQuotaReviews(database(), "owner", monday);
    expect(review).toMatchObject({ date: monday, tDate: tuesday, planned: 100, cap: 50, outcome: "pending", cash: null });
    clock("2026-12-23");
    await publish(tuesday, 2);
    expect(rows()).toEqual([]);
    expect(await resolveQuotaReview(database(), "owner", { ...review, cash: 90 })).toMatchObject({ ok: true });
    expect(await resolveQuotaReview(database(), "owner", { ...review, cash: 90 })).toMatchObject({ ok: false });
    expect(rows()).toMatchObject([{ status: "settled", shares: 45, cost: 90, tDate: tuesday }]);
    expect(ledger.db.prepare("SELECT t_date_source FROM positions").get()).toEqual({ t_date_source: "inferred" });
    expect(listDcaPlans()[0].investedTotal).toBe(90);
  });

  it("已按净值入账后核对实扣 90 元，在原笔改为 45 份，重复同步不还原", async () => {
    await create({ appliedAt: monday + "T14:59" });
    await publish(monday, 2);
    const [{ id }] = rows();
    const db = cloud ? database() : undefined;
    const filter = (debit: string, shares: string) =>
      readInvestmentRecords("owner", parseRecordFilters({ debit, shares, status: "settled" }), db);
    expect(await filter("unverified", "estimated")).toMatchObject({
      totals: { verifiedDebitCents: 0, settledCents: 10000 }, rows: [{ id, shares: 50, debitVerified: 0 }],
    });
    const input = { id, cashDebited: 90, feeAmount: 0, outcome: "keep" as const };
    const correct = (owner: string) => cloud ? correctDcaExecutionD1(database(), input, [], owner) : correctDcaExecution(input, owner);
    expect((await correct("other")).ok).toBe(false);
    expect((await correct("owner")).ok).toBe(true);
    await publish(monday, 2);
    expect(rows()).toMatchObject([{ id, shares: 45, cost: 90 }]);
    expect(listDcaPlans()[0].investedTotal).toBe(90);
    expect(getExposureSummary()).toMatchObject({ bookedCash: 90, settledCash: 90, verifiedDebitCash: 90 });
    expect(summarizeDcaPlans(listDcaPlans(), listDcaExecutionHistory(), {}, monday))
      .toMatchObject({ monthRecorded: 90, monthSettled: 90, monthVerifiedDebit: 90 });
    const records = await readInvestmentRecords("owner", parseRecordFilters({}), cloud ? database() : undefined);
    expect(records.totals).toEqual({ count: 1, pendingCents: 0, settledCents: 9000, verifiedDebitCents: 9000 });
    expect(await filter("verified", "estimated")).toMatchObject({ rows: [{ id, shares: 45, debitVerified: 1 }] });
    expect((await filter("verified", "confirmed")).rows).toEqual([]);
    const statement = [{ ...receipt, cells: { ...receipt.cells, cutoff: "before_15", tDate: monday, cash: "90", shares: "45" } }];
    const staged = await previewReconciliation("owner", statement, db, "2026-12-23", id);
    if (!staged.ok) throw Error(staged.error);
    expect(staged.counts.matched).toBe(1);
    expect((await filter("verified", "estimated")).rows).toHaveLength(1);
    const confirm = () => applyReconciliation("owner", statement, staged.stamp, db, "2026-12-23", id);
    const applied = await confirm();
    expect(applied).toMatchObject({ ok: true, batch: { matched: 1 } });
    expect(await confirm()).toEqual(applied);
    expect(await previewReconciliation("owner", statement, db, "2026-12-23")).toMatchObject({ counts: { duplicate: 1 } });
    expect((await correct("owner")).ok).toBe(false);
    expect((await filter("verified", "estimated")).rows).toEqual([]);
    expect(await filter("verified", "confirmed")).toMatchObject({
      rows: [{ id, shares: 45, hasReceipt: 1 }], totals: { count: 1, verifiedDebitCents: 9000, settledCents: 9000 },
    });
    expect(rows()).toMatchObject([{ id, shares: 45, cost: 90 }]);
    expect(listDcaPlans()[0].investedTotal).toBe(90);
  });

  it("实扣改 90 元得 45 份，人工 49.7 份、失败及撤单不被同步覆盖", async () => {
    clock(monday, "10:00");
    for (const account of ["alipay", "jd", "cmb", "gf_direct"]) await create({ account, channelKind: account === "gf_direct" ? "direct" : "agency" });
    const [correct, manual, failed, cancelled] = rows();
    const correction = { id: correct.id, cashDebited: 90, feeAmount: 0, outcome: "keep" as const };
    expect((cloud ? await correctDcaExecutionD1(database(), correction) : correctDcaExecution(correction)).ok).toBe(true);
    for (const input of [
      { id: manual.id, outcome: "settled" as const, tDate: monday, confirmedOn: monday, shares: 49.7 },
      { id: failed.id, outcome: "failed" as const }, { id: cancelled.id, outcome: "cancelled" as const },
    ]) expect((cloud ? await resolvePendingSubscriptionD1(database(), input) : resolvePendingSubscription(input)).ok).toBe(true);
    await publish(monday, 2);
    await reconcile();
    expect(rows()).toMatchObject([{ shares: 45 }, { shares: 49.7 }, { status: "failed", shares: null }, { status: "cancelled", shares: null }]);
    expect(assets()).toMatchObject({ pendingCash: 0, cost: 190, settledCount: 2 });
  });
});

it.each([{ currency: "USD" }, { shareClass: "C" }])("天天基金真实解析路径拒收显式冲突 %j", async conflict => {
  const db = database();
  await createDcaPlanD1(db, { ...plan, tDate: monday });
  const response = { data: [{ FCODE: plan.symbol, FSRQ: monday, DWJZ: 2, ...conflict }] };
  const result = await syncNavChunkD1(db, { codes: [plan.symbol], observedAt: new Date().toISOString() }, tiantianNavSource,
    async () => Response.json(response));
  expect.soft(result.success).toBe(0);
  expect(rows()).toMatchObject([{ shares: null, status: "pending" }]);
});

it("行情解析保留历史行的身份，最新日正常不掩盖历史行冲突", async () => {
  const db = database();
  await createDcaPlanD1(db, { ...plan, tDate: monday });
  clock(tuesday);
  const observedAt = new Date().toISOString();
  const quote = { FCODE: plan.symbol, FSRQ: monday, DWJZ: 2 };
  const sync = (data: object[]) => syncNavChunkD1(db, { codes: [plan.symbol], observedAt }, tiantianNavSource,
    async () => Response.json({ data }));
  await sync([{ ...quote, FSRQ: tuesday }, { ...quote, shareClass: "C" }, { ...quote, currency: "USD" }, { ...quote, code: "016452" }]);
  expect(rows()).toMatchObject([{ status: "pending", shares: null }]);
  await sync([{ ...quote, currency: "CNY", shareClass: "A" }]);
  expect(rows()).toMatchObject([{ shares: 50 }]);
});

it("错币种、份额、代码及日期不转。天天基金返回第 4 个净值日时也能补齐", async () => {
  const db = database();
  expect((await createDcaPlanD1(db, { ...plan, tDate: monday })).ok).toBe(true);
  clock("2026-12-28");
  const now = new Date().toISOString();
  for (const invalid of [{ currency: "USD" }, { shareClass: "C" }, { nav: 0 }, { nav: Infinity }]) {
    expect(await saveNavChunkD1(db, [{ ...price(monday, 2), ...invalid }], "test", now)).toEqual([plan.symbol]);
  }
  const mismatch = await syncNavChunkD1(db, { codes: [plan.symbol], observedAt: now },
    { name: "test", fetchNav: async () => ({ ...price(monday, 2), code: "016452" }) });
  expect(mismatch.success).toBe(0);
  await saveNavChunkD1(db, [price(tuesday, 2.5)], "test", now);
  expect(rows()[0].status).toBe("pending");
  saveRecentNavHistory(plan.symbol, [
    { asOf: monday, nav: 2, currency: "USD" }, { asOf: monday, nav: 2, shareClass: "C" },
  ]);
  await saveNavChunkD1(db, [{ ...price(tuesday, 2.5), recentHistory: [
    { ...price(monday, 2), currency: "USD" }, { ...price(monday, 2), shareClass: "C" },
  ] }], "test", now);
  expect(rows()[0].status).toBe("pending");
  expect(() => parseTiantianNav(plan.symbol, { data: [{ FCODE: "016452", FSRQ: monday, DWJZ: 2 }] }, "test")).toThrow();
  const history = parseTiantianNav(plan.symbol, { data: [24,23,22,21].map(d => ({ FSRQ: "2026-12-" + d, DWJZ: d === 21 ? 2 : 2.5 })) }, "test");
  await saveNavChunkD1(db, [history], "tiantian", now);
  expect(rows()).toMatchObject([{ tDate: monday, shares: 50 }]);
});

it("CSV 整批写入立即结转，重复导入和并发补跑不增加本金", async () => {
  clock("2026-12-18");
  const db = database();
  expect((await createDcaPlanD1(db, plan)).ok).toBe(true);
  clock(monday);
  await Promise.all([runScheduledDca(db, new Date()), runScheduledDca(db, new Date())]);
  const [first] = rows();
  expect(first).toMatchObject({ status: "pending", tDate: monday });
  for (const suffix of ["USD,A","CNY,C"]) expect((await importNavCsvD1(db, plan.symbol + "," + monday + ",2," + suffix)).ok).toBe(false);
  expect(rows()[0].status).toBe("pending");
  for (let i = 0; i < 2; i++) expect((await importNavCsvD1(db, "019547,2026-12-21,2")).ok).toBe(true);
  expect(rows()).toMatchObject([{ id: first.id, shares: 50 }]);
  expect(listDcaPlans()[0].investedTotal).toBe(100);
});

it("北京时间 15:00 整与美股休市日，保留双周相位", () => {
  expect(beijingTodayISO()).toBe(monday);
  expect(subscriptionDate("2027-01-15", "after_15")).toBe("2027-01-19");
  expect(previewDcaCreation({ ...plan, appliedAt: monday + "T15:00", frequency: "biweekly", weekday: 1 }, monday))
    .toMatchObject({ count: 0, nextDate: "2027-01-04" });
});

it("先有行情历史再补录计划，沿用原接收时间，并且不把补录时间当成申请时间", async () => {
  const db = database();
  const received = "2026-12-22T12:00:00Z";
  await saveNavChunkD1(db, [price(monday, 2)], "test", received);
  clock("2026-12-23");
  expect((await createDcaPlanD1(db, { ...plan, frequency: "weekly", weekday: 1, appliedAt: monday + "T14:59" })).ok).toBe(true);
  expect(rows()).toMatchObject([{ day: monday, tDate: monday, recordedAt: "2026-12-22T16:00:00.000Z", received, shares: 50 }]);
});

it("零点记账后申购限额晚到，等待平台结果，未扣款不再生成", async () => {
  clock(monday);
  const db = database();
  expect((await createDcaPlanD1(db, plan)).ok).toBe(true);
  quota(monday, 70);
  quota(monday, 50);
  await importNavCsvD1(db, "019547,2026-12-21,2");
  const [review] = await listQuotaReviews(db, "owner", monday);
  expect(review).toMatchObject({ outcome: "pending", cap: 50, recordId: rows()[0].id });
  expect(rows()[0].shares).toBeNull();
  expect((await resolveQuotaReview(db,"owner",{ ...review, cash: null })).ok).toBe(true);
  await reconcileDueDcaPlansD1(db);
  expect(rows()).toMatchObject([{ status: "cancelled", shares: null }]);
  expect(listDcaPlans()[0].investedTotal).toBe(0);
});

it("零点后才收到暂停申购，不用净值推断扣款成功，核实后按原笔结转", async () => {
  clock(monday);
  const db = database();
  expect((await createDcaPlanD1(db, plan)).ok).toBe(true);
  const [{ id }] = rows();
  quota(monday, null);
  await importNavCsvD1(db, "019547,2026-12-21,2");
  const [review] = await listQuotaReviews(db, "owner", monday);
  expect(review).toMatchObject({ outcome: "pending", cap: 0, recordId: id });
  expect(rows()).toMatchObject([{ id, status: "pending", shares: null }]);
  expect((await resolveQuotaReview(db, "owner", { ...review, cash: 90 })).ok).toBe(true);
  expect(rows()).toMatchObject([{ id, shares: 45, cost: 90 }]);
  expect(listDcaPlans()[0].investedTotal).toBe(90);
});
