import { beforeEach, describe, expect, it } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { localFundDatabase } from "../funds/database";
import { createDcaPlanD1 } from "../dca/create-d1";
import { listDcaPlans, upsertDcaPlan } from "../dca";
import { reconcileDueDcaPlan } from "../ledger/recent-pending";
import { reconcileDueDcaPlanD1 } from "../ledger/reconcile-d1";
import { createPendingSubscription } from "../ledger/pending";
import { createPendingSubscriptionD1 } from "../ledger/pending-d1";
import { savePositionD1 } from "../ledger/positions-d1";
import { confirmHoldingBalance, previewHoldingBalance } from "../holdings/balance";
import { applyReconciliation, previewReconciliation } from "../records/reconciliation";
import { commitDcaBulk, previewDcaBulk } from "../dca/bulk";
import { readInvestmentRecords, readInvestmentRecordsForExport } from "../records/read";
import { investmentRecordsCsv } from "../records/csv";
import { importPositionsCsvD1 } from "../ledger/import-d1";
import { listPositionDetails } from "../ledger";
import { filterHoldingPurchaseScope, groupHoldingChannels } from "@/lib/holdings-dashboard";
import { parseRecordFilters } from "@/lib/record-filters";
import { listNamedPlatforms, registerNamedPlatform, resolveNamedPlatform } from "./named";

const ledger = isolatedLedger();
const owner = "fixture-platform-owner";
const otherUser = "fixture-platform-other";
const today = "2026-11-09";
const later = "2026-11-10";
const basePlan = { symbol: "019547", shareClass: "A", channelKind: "agency", account: "other", amount: 100, frequency: "daily", startDate: later };

beforeEach(() => {
  const user = ledger.db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES (?,?,?,?,'2026-11-01')");
  user.run(owner, "owner@example.test", "fixture", "admin");
  user.run(otherUser, "other@example.test", "fixture", "member");
});

async function banks() {
  const db = localFundDatabase(ledger.db);
  const bankA = await registerNamedPlatform(db, owner, "示例银行 A");
  const bankB = await registerNamedPlatform(db, owner, "示例银行 B");
  if (!bankA.ok || !bankB.ok) throw new Error("bank fixture unavailable");
  return { db, a: bankA.platform.key, b: bankB.platform.key };
}

describe("具名购买平台存储", () => {
  it("以规范化名称去重并验证拥有者，旧「其他」保持空键", async () => {
    const { db, a } = await banks();
    for (const name of ["", " 京　东 ", "支付宝", "其他平台", "招商银行", "named:test", "示例银行　Ａ"]) {
      expect((await registerNamedPlatform(db, owner, name)).ok).toBe(false);
    }
    expect(await listNamedPlatforms(db, otherUser)).toEqual([]);
    expect(await resolveNamedPlatform(db, otherUser, "other", a)).toMatchObject({ ok: false });
    expect(await resolveNamedPlatform(db, owner, "alipay", a)).toMatchObject({ ok: false });
    expect(await resolveNamedPlatform(db, owner, "other")).toEqual({ ok: true, platformKey: null, effectiveKey: "other" });
    expect(() => ledger.db.prepare(`INSERT INTO holding_balance_baselines
      (user_id,account,symbol,as_of,shares,cost_cents,created_at,preview_token,platform_key)
      VALUES (?,'other','019547',?,1,100,?,'fixture',?)`).run(otherUser, today, today, a)).toThrow("owner mismatch");
  });

  it("两家银行可设同一基金，SQLite 和 D1 自动生成独立流水，同参考号核对并安全重放", async () => {
    const { db, a, b } = await banks();
    expect(await createDcaPlanD1(db, { ...basePlan, platformKey: a }, today, otherUser)).toMatchObject({ ok: false });
    const planA = upsertDcaPlan({ ...basePlan, platformKey: a }, { importPastPending: false, userId: owner });
    const planB = await createDcaPlanD1(db, { ...basePlan, amount: 20, platformKey: b }, today, owner);
    if (!planA.ok || !planB.ok) throw new Error("named plans not saved");
    expect(await createDcaPlanD1(db, { ...basePlan, platformKey: a }, today, owner)).toMatchObject({ ok: false });
    expect(listDcaPlans().map(({ account, platformKey }) => [account, platformKey])).toEqual([["other", a], ["other", b]]);
    for (let attempt = 0; attempt < 2; attempt++) {
      reconcileDueDcaPlan(planA.id, later);
      await reconcileDueDcaPlanD1(db, planB.id, later);
    }
    expect(ledger.db.prepare("SELECT account,platform_key,user_id,cash_debited FROM positions ORDER BY id").all()).toEqual([
      { account: "other", platform_key: a, user_id: owner, cash_debited: 100 },
      { account: "other", platform_key: b, user_id: owner, cash_debited: 20 },
    ]);
    const drafts = [a, "示例银行　Ｂ"].map((account, index) => ({
      file: index + 1, line: 2, cells: { account, symbol: basePlan.symbol, executionOn: later,
        cash: index ? "20.00" : "98.00", fee: "0", shares: index ? "2" : "10", tDate: later,
        confirmedOn: later, cutoff: "before_15", reference: "bank-reference-01" },
    }));
    const preview = await previewReconciliation(owner, drafts, db, later);
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.counts).toMatchObject({ matched: 2, conflict: 0 });
    expect(await previewReconciliation(otherUser, drafts, db, later)).toMatchObject({ ok: true, counts: { invalid: 2 } });
    const result = await applyReconciliation(owner, drafts, preview.stamp, db, later);
    expect(result).toMatchObject({ ok: true, batch: { matched: 2 } });
    expect(await applyReconciliation(owner, drafts, preview.stamp, db, later)).toEqual(result);
    expect(await previewReconciliation(owner, drafts, db, later)).toMatchObject({ counts: { duplicate: 2 } });
    expect(ledger.db.prepare("SELECT account,platform_key,platform_reference FROM platform_reconciliation_rows ORDER BY position_id").all()).toEqual([
      { account: "other", platform_key: a, platform_reference: "bank-reference-01" },
      { account: "other", platform_key: b, platform_reference: "bank-reference-01" },
    ]);
  });

  it("持仓、待确认与基准按有效平台键隔离，旧其他可继续写入", async () => {
    const { db, a, b } = await banks();
    const now = new Date("2026-11-09T04:00:00Z");
    const holding = { account: "other" as const, symbol: "019547", shares: 10, cost: 50, status: "settled" as const };
    for (const platformKey of [a, b, null]) expect(await savePositionD1(db, { ...holding, platformKey }, owner)).toEqual({ ok: true });
    expect(await savePositionD1(db, { ...holding, platformKey: a }, owner)).toMatchObject({ ok: false });
    expect(await savePositionD1(db, { ...holding, platformKey: a }, otherUser)).toMatchObject({ ok: false });
    const pending = { symbol: holding.symbol, account: holding.account, executionOn: today, cutoffPeriod: "before_15" as const, cashDebited: 10, feeAmount: 0 };
    expect(createPendingSubscription({ ...pending, platformKey: a }, owner)).toMatchObject({ ok: true });
    expect(await createPendingSubscriptionD1(db, { ...pending, platformKey: b }, owner)).toMatchObject({ ok: true });
    const input = { account: holding.account, platformKey: a, symbol: holding.symbol, asOf: "2090-01-01", shares: "30", cost: "150" };
    const preview = await previewHoldingBalance(db, owner, input, new Date("2090-01-01T04:00:00Z"));
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.preview).toMatchObject({ before: { shares: 10, cost: 50 }, pending: { count: 1, cash: 10 } });
    expect(await previewHoldingBalance(db, otherUser, { ...input, asOf: today }, now)).toMatchObject({ ok: false });
    expect(await confirmHoldingBalance(db, owner, input, preview.preview.token, new Date("2090-01-01T04:00:00Z"))).toMatchObject({ ok: true, baseline: { platformKey: a } });
    expect(ledger.db.prepare("SELECT COALESCE(platform_key,account) AS key,shares FROM portfolio_valuation_positions WHERE status='settled' ORDER BY shares DESC,id").all()).toEqual([
      { key: a, shares: 30 }, { key: b, shares: 10 }, { key: "other", shares: 10 },
    ]);
  });

  it("命名平台 CSV 与历史其他账户独立导入、筛选和导出", async () => {
    const { db, a, b } = await banks();
    const source = [
      "购买平台,symbol,shares,cost,status",
      '"示例银行　Ａ",019547,10,50,settled',
      ",019547,20,80,settled",
      "other,019547,30,110,settled",
    ].join("\n");
    expect(await importPositionsCsvD1(db, source, owner, b)).toEqual({ ok: true });
    expect(await importPositionsCsvD1(db, "示例银行 A,019547,1,1,settled", owner)).toMatchObject({ ok: false });
    expect(await importPositionsCsvD1(db, `jd,016452,1,1,settled\n${a},016452,1,1,settled`, otherUser)).toMatchObject({ ok: false });
    expect(ledger.db.prepare("SELECT COUNT(*) FROM positions WHERE symbol='016452'").pluck().get()).toBe(0);
    const positions = listPositionDetails(owner);
    expect(groupHoldingChannels(positions).map(({ key, cost }) => [key, cost])).toEqual([[a, 50], [b, 80], ["other", 110]]);
    expect(filterHoldingPurchaseScope(positions, {}, "other").map((row) => row.cost)).toEqual([110]);
    expect(filterHoldingPurchaseScope(positions, {}, a).map((row) => row.cost)).toEqual([50]);

    const pending = { account: "other" as const, symbol: "019547", executionOn: today, cutoffPeriod: "before_15" as const, cashDebited: 15, feeAmount: 0 };
    for (const platformKey of [a, b, null]) {
      expect(await createPendingSubscriptionD1(db, { ...pending, platformKey }, owner)).toMatchObject({ ok: true });
    }
    for (const [key, name] of [[a, "示例银行 A"], [b, "示例银行 B"], ["other", "其他（未归类）"]]) {
      const filters = parseRecordFilters({ account: key });
      const rows = await readInvestmentRecordsForExport(owner, filters, db);
      expect((await readInvestmentRecords(owner, filters, db)).totals).toMatchObject({ count: 1, pendingCents: 1500 });
      expect(rows).toHaveLength(1);
      expect(investmentRecordsCsv(rows)).toContain(name);
    }
  });

  it("批量模板识别同一所有者的平台名称及稳定键", async () => {
    const { db, a, b } = await banks();
    const source = { defaultAccount: b, text: [
      "购买平台,基金代码,每期金额,频率,起始日期",
      "示例银行　Ａ,019547,30,每日,2026-11-10",
      ",019547,40,每日,2026-11-10",
    ].join("\n") };
    const preview = await previewDcaBulk(db, source, today, owner);
    expect(preview.rows).toMatchObject([{ account: a, state: "ready" }, { account: b, state: "ready" }]);
    expect(await previewDcaBulk(db, source, today, otherUser)).toMatchObject({ rows: [{ state: "invalid" }, { state: "invalid" }] });
    expect(await commitDcaBulk(db, source, preview.rows.map(({ line }) => ({ line })), today, today, owner))
      .toMatchObject([{ state: "created" }, { state: "created" }]);
  });
});
