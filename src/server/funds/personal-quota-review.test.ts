import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { summarizeDcaPlans } from "@/lib/dca-dashboard";
import { nextQuotaInstallments } from "@/lib/quota-impact";
import { readDcaDashboardD1 } from "../dca/read-d1";
import { listDcaPlans, listDcaExecutionHistory } from "../dca";
import { listQuotaReviews, resolveQuotaReview } from "../dca/quota-review";
import { readInvestmentRecords } from "../records/read";
import { parseRecordFilters } from "@/lib/record-filters";
import { readQuotaNotice } from "../jobs/quota-notice";
import { listNasdaqFunds } from "./catalog";
import { localFundDatabase } from "./database";
import { readPersonalQuota } from "./personal-quota";

const ledger = isolatedLedger();
const today = "2026-11-04";
const db = () => localFundDatabase(ledger.db);
function plan(user: string, start = today, cutoff = "before_15", account = "alipay") {
  return Number(ledger.db.prepare(`INSERT INTO dca_plans(user_id,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at,cutoff_period)
    VALUES(?,'016452','A','agency',?,100,'daily',?,'active',?,?)`).run(user, account, start, today, cutoff).lastInsertRowid);
}
function review(id: number, date = today, tDate: string | null = today, outcome = "pending") {
  ledger.db.prepare("INSERT INTO dca_quota_reviews(plan_id,execution_on,t_date,planned_amount,daily_limit,outcome) VALUES(?,?,?,100,50,?)")
    .run(id, date, tDate, outcome);
}
async function read(user = "owner") {
  const funds = listNasdaqFunds(ledger.db).filter(f => ["016452","016453"].includes(f.code)).map(f => ({
    ...f, agencyTradeStatus: "limited" as const, agencyStatus: "verified" as const, agencyDailyLimit: 50, agencyLimitScope: "A/C",
    agencyQuoteEffectiveOn: today, agencyQuoteObservedAt: today + "T01:00:00Z", agencyScopeSourceUrl: "https://example.test/pool",
    agencyQuoteSourceUrl: "https://example.test/pool" }));
  const before = ledger.db.prepare("SELECT total_changes()").get();
  const result = await readPersonalQuota(db(), user, funds, today);
  expect(await readPersonalQuota(db(), user, funds, today)).toEqual(result);
  expect(ledger.db.prepare("SELECT total_changes()").get()).toEqual(before);
  expect(result["016453:agency"]).toMatchObject({ ...result["016452:agency"], ownPlanCount: 0 });
  return result["016452:agency"];
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T14:59:00+08:00"));
  for (const user of ["owner", "other"]) ledger.db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member',?)")
    .run(user, user, "test", today);
});
afterEach(() => vi.useRealTimers());

it.each([null, 40])("无订单，核对结果 %s 后重复回单不重复记账", async cash => {
  review(plan("owner"));
  const [row] = await listQuotaReviews(db(), "owner", today);
  const input = { ...row, cash };
  expect(await resolveQuotaReview(db(), "other", input)).toMatchObject({ ok: false });
  expect(await resolveQuotaReview(db(), "owner", input)).toMatchObject({ ok: true });
  expect(await resolveQuotaReview(db(), "owner", input)).toMatchObject({ ok: false });
  expect(await read()).toMatchObject({ remaining: cash ? 10 : 50, excess: 0, recorded: cash ?? 0, scheduled: 0 });
  expect((await readInvestmentRecords("owner", parseRecordFilters({}), db())).totals)
    .toMatchObject({ count: cash ? 1 : 0, pendingCents: cash ? 4000 : 0, verifiedDebitCents: cash ? 4000 : 0 });
  expect(summarizeDcaPlans(listDcaPlans(), listDcaExecutionHistory(), {}, today))
    .toMatchObject({ todayPeriods: 0, todayRecorded: cash ?? 0 });
  expect(await readQuotaNotice(db(), "owner")).toMatchObject({ conflicts: [], gaps: [] });
});

it("待核对的计划金额单列，不当待执行、实扣或可释放额度", async () => {
  review(plan("owner"));
  expect(await read()).toMatchObject({ remaining: null, scheduled: 0, recorded: 0, pendingReview: 100, excess: 0 });
});

it("晚到上限的原笔待核对，撤单后归还额度", async () => {
  const id = plan("owner");
  ledger.db.prepare(`INSERT INTO positions(user_id,account,exposure,symbol,cost,cash_debited,status,execution_on,t_date,cutoff_period,dca_plan_id,updated_at,auto_generated)
    VALUES('owner','alipay','nasdaq','016452',100,100,'pending',?,?,'before_15',?,?,1)`).run(today,today,id,today);
  review(id);
  expect(await read()).toMatchObject({ remaining: null, scheduled: 0, pendingReview: 100 });
  const [row] = await listQuotaReviews(db(), "owner", today);
  expect(await resolveQuotaReview(db(), "owner", { ...row, cash: null })).toMatchObject({ ok: true });
  expect(await read()).toMatchObject({ remaining: 50, scheduled: 0, recorded: 0, excess: 0 });
  expect(ledger.db.prepare("SELECT status FROM positions").all()).toEqual([{ status: "cancelled" }]);
});

it("按执行期次排除，按 T 汇总。同码他人和同人其他计划互不影响", async () => {
  const prior = "2026-11-03";
  const id = plan("owner", prior, "after_15");
  review(id, prior, today, "not_debited");
  review(id, today, "2026-11-05");
  review(plan("other"));
  expect(await read()).toMatchObject({ remaining: 50, scheduled: 0, recorded: 0 });
  expect(await read("other")).toMatchObject({ remaining: null, pendingReview: 100 });
  plan("owner", today, "before_15", "jd");
  expect(await read()).toMatchObject({ remaining: 0, scheduled: 100, excess: 50 });
});

it("T 取原始核对依据，未决跨多日仍归入当日，旧记录缺 T 时按原排期推算", async () => {
  const id = plan("owner", "2026-10-30", "after_15");
  review(id, "2026-10-30", today);
  review(id, "2026-11-03", null, "not_debited");
  expect(await read()).toMatchObject({ remaining: null, pendingReview: 100, scheduled: 0 });
});

it("另一期逾期未记账时，总览和计划仍排除今天已核实未扣的期次", async () => {
  const id = plan("owner", "2026-11-03");
  review(id, today, today, "not_debited");
  const plans = listDcaPlans();
  expect(plans[0].nextDebitDate).toBe("2026-11-03");
  expect(nextQuotaInstallments(plans, [], today)[0].date).toBe("2026-11-05");
  expect(summarizeDcaPlans(plans, [], {}, today)).toMatchObject({ todayPeriods: 0, todayPlanned: 0 });
  expect(await read()).toMatchObject({ remaining: 50, scheduled: 0 });
});

it("同码不同用户的核对、原笔和计划列表分别隔离", async () => {
  const own = plan("owner");
  review(own, today, today, "not_debited");
  review(plan("other"));
  const [row] = await listQuotaReviews(db(), "other", today);
  expect(await resolveQuotaReview(db(), "other", { ...row, cash: 40 })).toMatchObject({ ok: true });
  expect(await read()).toMatchObject({ remaining: 50, recorded: 0 });
  expect(await read("other")).toMatchObject({ remaining: 10, recorded: 40 });
  expect(listDcaPlans("owner").map(p => p.id)).toEqual([own]);
  expect(listDcaExecutionHistory("owner")).toHaveLength(0);
  expect(listDcaExecutionHistory("other")).toHaveLength(1);
  const d1 = {
    prepare: (sql: string) => ledger.db.prepare(sql),
    batch: async (statements: unknown[]) => statements.map(stmt => ({ results: (stmt as { all(): unknown[] }).all() })),
  };
  for (const user of ["owner", "other"]) {
    const { board, records } = await readDcaDashboardD1(d1, user);
    expect(board.plans).toEqual(listDcaPlans(user));
    expect(records).toEqual(listDcaExecutionHistory(user));
  }
});

it("在途原笔缺 T 时沿用同计划同一期核对的 T，不因跨多日漏扣", async () => {
  const prior = "2026-10-30";
  const id = plan("owner", prior, "after_15");
  review(id, prior, today, "debited");
  review(id, "2026-11-03", today, "not_debited");
  ledger.db.prepare(`INSERT INTO positions(user_id,account,exposure,symbol,cost,cash_debited,status,execution_on,cutoff_period,dca_plan_id,updated_at)
    VALUES('owner','alipay','nasdaq','016452',40,40,'pending',?,'after_15',?,?)`).run(prior,id,today);
  expect(await read()).toMatchObject({ remaining: 10, scheduled: 0, recorded: 40, pendingReview: 0 });
});
