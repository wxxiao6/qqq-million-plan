import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { readFileSync, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { createDcaPlanD1 } from "@/server/dca/create-d1";
import { confirmHoldingBalance, previewHoldingBalance } from "@/server/holdings/balance";
import { registerNamedPlatform } from "@/server/platforms/named";
import { saveDcaRevision } from "@/server/dca/revisions";
import { reconcileDueDcaPlanD1, type ReconcileD1 } from "@/server/ledger/reconcile-d1";
import { applyReconciliation, previewReconciliation } from "@/server/records/reconciliation";
import { commitDcaBulk, previewDcaBulk } from "@/server/dca/bulk";
import { DCA_BULK_CHUNK } from "@/lib/dca-bulk";
import { readDcaDashboardD1 } from "@/server/dca/read-d1";
import { plannedDcaEntries } from "@/lib/dca-dashboard";

test.skipIf(!process.env.QDII_T17_FIXTURE)("local D1 upgrade, effective tracking, reconciliation replay, named balances and 80 plans", async () => {
  const fixture = realpathSync(process.env.QDII_T17_FIXTURE!);
  expect(fixture).toMatch(/^\/(private\/)?tmp\/qdii-t17\./);
  const final = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  expect(readFileSync(join(fixture, "final-sha"), "utf8").trim()).toBe(final);
  const { Miniflare, convertV4MiniflareOptions } = createRequire(resolve("node_modules/wrangler/package.json"))("miniflare");
  const worker = new Miniflare(convertV4MiniflareOptions({
    name: "qdii-isolated-preview", modules: true, script: "export default { fetch() { return new Response('isolated'); } };",
    compatibilityDate: "2026-10-29", d1Databases: { DB: "00000000-0000-0000-0000-000000000001" },
    resourcePersistencePath: join(fixture, "state", "v3"),
  }));
  try {
    const db = await worker.getD1Database("DB");
    const binding = db as ReconcileD1;
    const owner = await db.prepare("SELECT id FROM users WHERE email='t17-fixture'").first();
    expect(owner?.id).toBeTruthy();
    await db.prepare("INSERT OR IGNORE INTO nasdaq_funds(code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order) VALUES ('016452','隔离验收基金','示例基金','nasdaq_100','index','otc','CNY','https://example.invalid/fund','https://example.invalid/detail','2026-11-09','A','otc',10)").run();
    let plan = await db.prepare("SELECT id FROM dca_plans WHERE user_id=? AND account='alipay' AND symbol='016452'").bind(owner.id).first();
    if (!plan) {
      await db.prepare("INSERT INTO dca_plans(exposure,symbol,share_class,channel_kind,account,amount,frequency,start_date,next_debit_date,updated_at,user_id) VALUES ('nasdaq','016452','A','agency','alipay',100,'daily','2026-11-09','2026-11-09','2026-11-09',?)").bind(owner.id).run();
      plan = await db.prepare("SELECT id FROM dca_plans WHERE user_id=? AND account='alipay' AND symbol='016452'").bind(owner.id).first();
    }
    expect(await saveDcaRevision(binding, { id: plan.id, expectedRevision: 0, effectiveOn: "2026-11-11", symbol: "016452", shareClass: "A", channelKind: "agency", account: "alipay", startDate: "2026-11-09", amount: 10, frequency: "daily" }, "2026-11-09")).toEqual({ ok: true, id: plan.id });
    await reconcileDueDcaPlanD1(binding, plan.id, "2026-11-12");
    await reconcileDueDcaPlanD1(binding, plan.id, "2026-11-12");
    const booked = await db.prepare("SELECT cash_debited FROM positions WHERE dca_plan_id=? ORDER BY execution_on").bind(plan.id).all();
    expect(booked.results.map((row: { cash_debited: number }) => row.cash_debited)).toEqual([100, 100, 10, 10]);
    await db.prepare("INSERT INTO positions(account,exposure,symbol,cost,status,recorded_on,updated_at,cash_debited,fee_amount,execution_on,cutoff_period,order_origin,user_id) VALUES ('jd','nasdaq','016452',100,'pending','2026-11-09','2026-11-09',100,0,'2026-11-09','before_15','manual',?)").bind(owner.id).run();
    const rows = ["alipay", "jd"].map((account, index) => ({ file: index + 1, line: 2, cells: {
      account, symbol: "016452", executionOn: "2026-11-09", cash: index ? "105.26" : "95.00", fee: index ? "0.03" : "0.17",
      shares: "40.5", tDate: "2026-11-09", confirmedOn: "2026-11-11", cutoff: "before_15", reference: "20261109-01",
    } }));
    const preview = await previewReconciliation(owner.id, rows, binding, "2026-11-12");
    expect(preview).toMatchObject({ ok: true, counts: { matched: 2 } });
    if (!preview.ok) throw Error(preview.error);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM platform_reconciliation_batches").first())?.n).toBe(0);
    const applied = await applyReconciliation(owner.id, rows, preview.stamp, binding, "2026-11-12");
    expect(applied).toMatchObject({ ok: true, batch: { matched: 2 } });
    expect(await applyReconciliation(owner.id, rows, preview.stamp, binding, "2026-11-12")).toEqual(applied);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM platform_reconciliation_batches").first())?.n).toBe(1);
    expect((await db.prepare("SELECT account,cash_debited,fee_amount,auto_generated FROM positions WHERE symbol='016452' AND execution_on='2026-11-09' ORDER BY account").all()).results)
      .toEqual([{ account: "alipay", cash_debited: 95, fee_amount: 0.17, auto_generated: 0 }, { account: "jd", cash_debited: 105.26, fee_amount: 0.03, auto_generated: 0 }]);
    const codes = Array.from({ length: 40 }, (_, index) => String(990100 + index));
    await db.batch(codes.map((code) => db.prepare(`INSERT INTO nasdaq_funds
      (code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order)
      VALUES (?,?,'合成基金公司','nasdaq_100','index','otc','CNY','https://example.invalid/fund','https://example.invalid/detail','2026-11-09','A','otc',10)`)
      .bind(code, `合成场外 ${code}`)));
    const first = [
      ...codes.slice(0, 5).map((code) => `京东,${code},20,每日,2026-11-16`),
      ...codes.slice(0, 10).map((code) => `支付宝,${code},10,每日,2026-11-16`),
    ];
    const remainder = [
      ...codes.slice(5).map((code) => `京东,${code},20,每日,2026-11-16`),
      ...codes.slice(10).map((code) => `支付宝,${code},10,每日,2026-11-16`),
    ];
    for (const [phase, lines] of [first, remainder].entries()) {
      const source = { text: ["购买平台,基金代码,每期金额,频率,起始日期", ...lines].join("\n"), defaultAccount: "" };
      const { rows } = await previewDcaBulk(binding, source, "2026-11-12");
      expect(rows.every((row) => row.state === "ready")).toBe(true);
      expect(rows).toHaveLength(phase === 0 ? 15 : 65);
      for (let index = 0; index < rows.length; index += DCA_BULK_CHUNK) {
        const outcomes = await commitDcaBulk(binding, source, rows.slice(index, index + DCA_BULK_CHUNK).map(({ line }) => ({ line })), "2026-11-12", "2026-11-12");
        expect(outcomes.every(({ state }) => state === "created")).toBe(true);
      }
      const { board } = await readDcaDashboardD1(db);
      const cohort = board.plans.filter((plan) => codes.includes(plan.symbol));
      expect(cohort).toHaveLength(phase === 0 ? 15 : 80);
      expect(cohort.filter(({ account }) => account === "jd")).toHaveLength(phase === 0 ? 5 : 40);
      expect(cohort.filter(({ account }) => account === "alipay")).toHaveLength(phase === 0 ? 10 : 40);
      const installments = plannedDcaEntries(cohort, [], "2026-11").filter(({ date }) => date === "2026-11-16");
      expect(installments).toHaveLength(cohort.length);
      expect(installments.reduce((total, item) => total + item.amount, 0)).toBe(phase === 0 ? 200 : 1200);
    }
    const namedKeys: string[] = [];
    for (const name of ["合成银行甲", "合成银行乙"]) {
      const saved = await registerNamedPlatform(binding, owner.id, name);
      if (!saved.ok) throw Error(saved.error);
      namedKeys.push(saved.platform.key);
    }
    for (const platformKey of namedKeys) {
      const input = { symbol: "990001", shareClass: "A", channelKind: "agency", account: "other", platformKey,
        amount: 10, frequency: "daily", startDate: "2026-11-10" };
      const created = await createDcaPlanD1(binding, input, "2026-11-09", owner.id);
      if (!created.ok) throw Error(created.error);
      expect(await createDcaPlanD1(binding, input, "2026-11-09", owner.id)).toMatchObject({ ok: false });
      await reconcileDueDcaPlanD1(binding, created.id, "2026-11-10");
      await reconcileDueDcaPlanD1(binding, created.id, "2026-11-10");
    }
    const namedStatements = namedKeys.map((account, index) => ({
      file: index + 1, line: 2, cells: { account, symbol: "990001", executionOn: "2026-11-10", cash: "10", fee: "0", shares: "5",
        tDate: "2026-11-10", confirmedOn: "2026-11-10", cutoff: "before_15", reference: "same-named-reference" },
    }));
    const namedPreview = await previewReconciliation(owner.id, namedStatements, binding, "2026-11-10");
    if (!namedPreview.ok) throw Error(namedPreview.error);
    expect(namedPreview.counts.matched).toBe(2);
    expect(await applyReconciliation(owner.id, namedStatements, namedPreview.stamp, binding, "2026-11-10")).toMatchObject({ ok: true, batch: { matched: 2 } });
    const baselineInput = { account: "other", platformKey: namedKeys[0], symbol: "990001", asOf: "2026-11-10", shares: "9", cost: "20" };
    const now = new Date("2026-11-10T04:00:00Z");
    const baseline = await previewHoldingBalance(binding, owner.id, baselineInput, now);
    if (!baseline.ok) throw Error(baseline.error);
    expect(baseline.preview.before.shares).toBe(5);
    expect(await confirmHoldingBalance(binding, owner.id, baselineInput, baseline.preview.token, now)).toMatchObject({ ok: true });
    expect((await db.prepare("SELECT shares FROM portfolio_valuation_positions WHERE platform_key IS NOT NULL ORDER BY shares").all()).results)
      .toEqual([{ shares: 5 }, { shares: 9 }]);
    const legacyBaseline = { account: "alipay", symbol: "990001", asOf: "2026-11-09", shares: "120", cost: "120" };
    const legacyBalance = await previewHoldingBalance(binding, owner.id, legacyBaseline, now);
    if (!legacyBalance.ok) throw Error(legacyBalance.error);
    expect(legacyBalance.preview.before).toEqual({ shares: 120, cost: 120 });
    expect(legacyBalance.preview.after).toEqual({ shares: 120, cost: 120 });
    expect(await confirmHoldingBalance(binding, owner.id, legacyBaseline, legacyBalance.preview.token, now)).toMatchObject({ ok: true });
    await db.prepare(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,user_id)
      VALUES ('alipay','nasdaq','990001',10,10,'settled','2026-11-10','2026-11-10',?)`).bind(owner.id).run();
    expect((await db.prepare(`SELECT SUM(shares) AS shares FROM portfolio_valuation_positions
      WHERE symbol='990001' AND account='alipay' AND status='settled'`).first())?.shares).toBe(130);
  } finally {
    await worker.dispose();
  }
}, 90_000);
