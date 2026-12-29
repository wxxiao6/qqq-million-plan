import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { listNasdaqFunds } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { loadQuotaPage } from "@/server/pages/quota";
import MobileQuotaPage from "@qmp/mobile/quota/page";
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
  expect(load(markup)(".page-header > p").text()).toBe("查看今日可投额度和基金申购状态。");
  expect(markup).toContain("纳指 100 · 场外基金");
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
  expect(markup).not.toMatch(/已接收|个渠道/);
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

function currentFund(code = "016452") {
  const fund = listNasdaqFunds(fixture.db).find((row) => row.code === code)!;
  return {
    ...fund, directStatus: "verified", directTradeStatus: "limited", directDailyLimit: 5,
    directQuoteObservedAt: "2026-11-24T16:00:00Z", directQuoteEffectiveOn: "2026-11-20",
    directQuoteSourceUrl: "https://example.test/direct", agencyStatus: "verified", agencyTradeStatus: null,
  } as const;
}

it("counts each code, share class and currency once using today's valid rules only", async () => {
  const fund = currentFund();
  const unknown = { ...fund, directTradeStatus: null };
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([
    unknown, fund, unknown, // any valid result covers this share
    { ...unknown, shareClass: "C" }, { ...unknown, shareClass: "C" },
    { ...unknown, currency: "USD" },
    { ...fund, code: "000002", directTradeStatus: "paused", directDailyLimit: null },
    { ...fund, code: "000003", directTradeStatus: "open", directDailyLimit: null },
    { ...fund, code: "000004", directQuoteObservedAt: "2026-11-24T15:59:59Z" },
    { ...fund, code: "000005", directQuoteEffectiveOn: "2026-11-26" },
    { ...fund, code: "000006", directQuoteSourceUrl: "bad-url" },
    { ...fund, code: "000007", directStatus: "unverified" },
    { ...fund, code: "000008", directDailyLimit: -1 },
    { ...unknown, code: "000009", venue: "exchange" },
  ]);
  expect((await loadQuotaPage({}))?.coverage).toMatchObject({ missingCny: 6, missingUsd: 1 });
});

it.each([QuotaPage, MobileQuotaPage])("uses the filtered OTC shares in the rendered notice (%#)", async (Page) => {
  const rows = [
    currentFund(),
    { ...currentFund("021778"), directStatus: "unverified" as const },
    { ...currentFund("000055"), directTradeStatus: null },
    { ...currentFund("007721"), directTradeStatus: null },
  ];
  async function renderNotice(params: Record<string, string>) {
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(rows);
    const $ = load(renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })));
    return $('.quota-desk > section[role], .quota-update').first().text();
  }
  const initial = await renderNotice({});
  expect(initial).toContain("今日有 2 只基金份额待核实");
  expect(initial).toContain("人民币 1 只、美元 1 只");
  expect(await renderNotice({ type: "all" })).toContain("今日有 3 只基金份额待核实");
  expect(await renderNotice({ type: "sp500" })).toContain("人民币 1 只");
  expect(await renderNotice({ q: "016452" })).toContain("今日额度已更新");
  expect(await renderNotice({ status: "open" })).toContain("今日额度已更新");
  expect(await renderNotice({ q: "999999" })).toBe("");
});

it("counts a valid USD rule without copying it to the other sales channel", async () => {
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([currentFund("000055")]);
  const $ = load(renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ usdChannel: "agency" }) })));
  expect($(".quota-desk > section[role=status]").text()).toContain("今日额度已更新");
  expect($("tbody").text()).toContain("额度待核实");
  expect($("tbody").text()).not.toContain("$5");
});
