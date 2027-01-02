import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { candidatesForChannel, isDcaShareSelectable } from "@/lib/dca";
import { currentQuotaRows, estimatePurchasableQuota, sumVerifiedQuota } from "@/lib/nasdaq-quota-summary";
import { buildQuotaRuleIndex } from "@/lib/quota-impact";
import { getDcaBoard, listDcaShareCandidates } from "../dca";
import { readDcaDashboardD1 } from "../dca/read-d1";
import { listNasdaqFunds } from "./catalog";

const ledger = isolatedLedger();
const today = "2026-11-04";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T14:59:00+08:00"));
  ledger.db.exec("DELETE FROM quota_current");
});
afterEach(() => vi.useRealTimers());

function quote(code: string, limit: number | null, state = "limited", day = today, channel = "agency") {
  ledger.db.prepare(`INSERT OR REPLACE INTO quota_current
    (code,share_class,channel_kind,status,daily_limit,currency,quota_scope,effective_on,observed_at,source_url,source_provider,updated_at)
    SELECT code,share_class,?,?,?,currency,'A/C:' || ?,?,?, 'https://example.test/evidence','test',?
    FROM nasdaq_funds WHERE code=?`).run(channel, state, limit, channel, day, day + "T03:00:00Z", today, code);
  ledger.db.prepare("UPDATE nasdaq_fund_sales_channels SET verification_status='verified' WHERE code=? AND channel_kind=?")
    .run(code, channel);
}
const candidate = () => listDcaShareCandidates().find(item => item.symbol === "016452")!;

it.each(["limited", "paused"])("昨日 %s 即便今日入库也不能当作当日规则", status => {
  quote("016452", status === "paused" ? null : 100, status, "2026-11-03");
  expect(candidate()).toMatchObject({ agencyDailyLimit: null, agencyStatus: null });
});

it("渠道资格、真实币种、休市及上限未披露在两个读库入口一致", async () => {
  quote("016452", 100);
  ledger.db.exec("UPDATE nasdaq_fund_sales_channels SET verification_status='unverified' WHERE code='016452' AND channel_kind='agency'");
  expect(isDcaShareSelectable(candidate(), "agency")).toBe(false);
  quote("016452", 100);
  ledger.db.exec("UPDATE quota_current SET currency='USD' WHERE code='016452'");
  expect(isDcaShareSelectable(candidate(), "agency")).toBe(false);
  quote("016452", null, "open");
  expect(candidate()).toMatchObject({ agencyDailyLimit: null, agencyStatus: "open" });
  expect(isDcaShareSelectable(candidate(), "agency")).toBe(true);
  ledger.db.prepare("INSERT INTO app_kv(key,value) VALUES(?, '1')").run("us-market-closed:" + today);
  expect(candidatesForChannel(listDcaShareCandidates(), "agency")).toHaveLength(0);
  const d1 = { prepare: (sql: string) => sql, batch: async (sql: unknown[]) => sql.map(s => ({ results: ledger.db.prepare(String(s)).all() })) };
  expect((await readDcaDashboardD1(d1)).board).toEqual(getDcaBoard());
});

it("完整范围内的 100/50 不因只显示 A 而复活，独立直销及其他组继续计入", () => {
  quote("016452", 100);
  quote("016453", 100);
  quote("016452", 20, "limited", today, "direct");
  const rows = () => currentQuotaRows(listNasdaqFunds(ledger.db), today);
  expect(estimatePurchasableQuota(rows()).total).toBe(100);
  quote("016453", 50);
  const funds = rows();
  const selected = funds.filter(f => f.code === "016452");
  expect(sumVerifiedQuota(funds, "agency", new Set(["016452"]))).toMatchObject({ total: 0, quotaGroups: 0 });
  expect(estimatePurchasableQuota(funds).total).toBe(20);
  expect(estimatePurchasableQuota(selected).total).toBe(20);
  expect(isDcaShareSelectable(candidate(), "agency")).toBe(false);
  expect(isDcaShareSelectable(candidate(), "direct")).toBe(true);
  expect(buildQuotaRuleIndex(listNasdaqFunds(ledger.db), [], today)["016452:agency"]).toBeUndefined();
});

it("临时休市不展示当日限额预警，历史补录仍有原渠道", async () => {
  const { readQuotaImpactRules } = await import("./quota-impact");
  const { localFundDatabase } = await import("./database");
  quote("016452", 100);
  ledger.db.prepare("INSERT INTO app_kv(key,value) VALUES(?, '1')").run("us-market-closed:" + today);
  expect(candidatesForChannel(listDcaShareCandidates(), "agency", "history").some(f => f.symbol === "016452")).toBe(true);
  const rules = await readQuotaImpactRules(localFundDatabase(ledger.db), listNasdaqFunds(ledger.db), today);
  expect(rules["016452:agency"]).toBeUndefined();
});

it("共用上限冲突时不能回退到更早发布的当日公告", () => {
  quote("016452", 100);
  quote("016453", 50);
  const rules = buildQuotaRuleIndex(listNasdaqFunds(ledger.db), [{
    code: "016452", channel: "agency", shareClass: "A", currency: "CNY", effectiveOn: today, status: "limited",
    limit: 100, scope: "A/C:agency", observedAt: "2026-11-03T01:00:00Z", sourceUrl: "https://example.test/evidence",
    sourceType: "announcement_pdf", publishedAt: null, locator: null,
  }], today);
  expect(rules["016452:agency"]).toBeUndefined();
});
