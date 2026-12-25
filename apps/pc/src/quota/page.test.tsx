import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { listNasdaqFunds } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { isolatedLedger } from "@/test/isolated-ledger";
import QuotaPage from "./page";

const { currentUser, quotaRules } = vi.hoisted(() => ({
  currentUser: vi.fn<() => Promise<{ id: string } | null>>().mockResolvedValue(null),
  quotaRules: vi.fn().mockResolvedValue({}),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: currentUser }));
vi.mock("@/server/funds/personal-quota", () => ({ readPersonalQuota: async () => ({}) }));
vi.mock("@/server/platforms/read", () => ({ loadNamedPlatforms: async () => [] }));
vi.mock("@/server/overview/read", () => ({
  loadOverviewDca: async () => ({
    plans: [{ id: 1, symbol: "016452", name: "测试基金", account: "jd", channelKind: "agency", status: "active",
      frequency: "daily", startDate: "2026-11-25", nextDebitDate: "2026-11-25", amount: 80 }],
    records: [], managers: {},
  }),
}));
vi.mock("@/server/funds/catalog-runtime", () => ({ listNasdaqFundsForRuntime: vi.fn() }));
vi.mock("@/server/funds/database", () => ({ fundDatabase: async () => ({}) }));
vi.mock("@/server/funds/quota-impact", () => ({ readQuotaImpactRules: quotaRules }));
vi.mock("@/server/jobs/quota-status", () => ({
  readQuotaDailyStatus: async () => ({ date: "2026-11-25", state: "uploaded", accepted: 3, expected: 3 }),
}));

const fixture = isolatedLedger();

afterEach(() => vi.unstubAllEnvs());

it("shows quota content without personal DCA review or exchange ETFs", async () => {
  currentUser.mockResolvedValueOnce({ id: "test-user" });
  quotaRules.mockResolvedValueOnce({
    "016452:agency": [{ kind: "daily", state: "limited", effectiveOn: "2026-11-25", limit: 50, currency: "CNY",
      sourceUrl: "https://example.test/quote", locator: null, pool: null }],
  });
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(listNasdaqFunds(fixture.db).filter(fund => fund.code === "016452"));
  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({}) }));
  expect(markup).toContain("已接收");
  expect(markup).toContain("额度变动");
  expect(markup).toContain("基金查询");
  expect(markup).not.toContain("我的定投核对");
  expect(markup).not.toContain("定投额度提醒");
  expect(markup).not.toContain("场内 ETF");
  expect(markup).not.toContain("按额度核对结果筛选");
});

it("excludes exchange funds from the radar result count and markup", async () => {
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(
    listNasdaqFunds(fixture.db).filter(fund => ["016452", "513100"].includes(fund.code)),
  );
  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ type: "all" }) }));
  expect(markup).toContain("共 1 只基金");
  expect(markup).not.toContain("513100");
  expect(markup).not.toContain("场内 ETF");
});

it("shows the timestamped public snapshot when production D1 has exhausted its daily reads", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  vi.mocked(listNasdaqFundsForRuntime).mockRejectedValueOnce(new Error(
    "D1_ERROR: Your account has exceeded D1's free tier daily row read limit.",
  ));
  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ q: "019524" }) }));
  expect(markup).toContain("当前为只读模式");
  expect(markup).toContain("快照日期");
  expect(markup).toContain("5 CNY/日");
  expect(markup).not.toContain("019525");
  expect(markup).not.toContain("新增定投");
});

it("does not hide unrelated database errors behind the snapshot", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  vi.mocked(listNasdaqFundsForRuntime).mockRejectedValueOnce(new Error("D1_ERROR: no such table"));
  await expect(QuotaPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("no such table");
});

it("displays the next calendar day for each quota table without shifting the stored NAV date", async () => {
  const codes = ["016452", "000055"];
  const insertNav = fixture.db.prepare(`INSERT INTO fund_nav_history(code,nav_date,nav,source,source_url,fetched_at)
    VALUES (?,'2026-11-23',2.15,'test','https://example.test/nav','2026-11-24T01:00:00Z')`);
  for (const code of codes) insertNav.run(code);
  const readRows = () => listNasdaqFunds(fixture.db).filter(({ code }) => codes.includes(code));
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(readRows());

  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ type: "all" }) }));
  expect(markup).toContain("净值展示日");
  expect(markup.match(/<time dateTime="2026-11-24">2026-11-24<\/time>/g)).toHaveLength(codes.length);
  expect(markup).not.toContain("2026-11-23");
  expect(readRows().map(({ navDate }) => navDate)).toEqual(codes.map(() => "2026-11-23"));
});

it("merges direct and agency OTC quotes into one fund row", async () => {
  const fund = listNasdaqFunds(fixture.db).find(({ code }) => code === "016452")!;
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([{
    ...fund,
    agencyStatus: "verified",
    agencyTradeStatus: "limited",
    agencyDailyLimit: 10,
    agencyQuoteObservedAt: "2026-11-25T01:00:00Z",
    agencyQuoteEffectiveOn: "2026-11-25",
    agencyQuoteSourceUrl: "https://example.test/agency-rule",
    directStatus: "verified",
    directTradeStatus: "limited",
    directDailyLimit: 5,
    directQuoteObservedAt: "2026-11-25T01:00:00Z",
    directQuoteEffectiveOn: "2026-11-25",
    directQuoteSourceUrl: "https://example.test/direct-rule",
  }]);

  const $ = load(renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({}) })));
  const row = $("tbody tr").filter((_, element) => $(element).text().includes("016452")).first();
  expect(row.text()).toContain("代销");
  expect(row.text()).toContain("¥10");
  expect(row.text()).toContain("直销");
  expect(row.text()).toContain("¥5");
  expect($('nav[aria-label="人民币销售渠道"]').length).toBe(0);
});
