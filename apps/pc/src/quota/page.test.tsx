import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { listNasdaqFunds } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { readPersonalQuota } from "@/server/funds/personal-quota";
import { loadQuotaPage } from "@/server/pages/quota";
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
vi.mock("@/server/funds/personal-quota", () => ({ readPersonalQuota: vi.fn(async () => ({})) }));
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

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

it("shows quota content without personal DCA review or exchange ETFs", async () => {
  currentUser.mockResolvedValueOnce({ id: "test-user" });
  quotaRules.mockResolvedValueOnce({
    "016452:agency": [{ kind: "daily", state: "limited", effectiveOn: "2026-11-25", limit: 50, currency: "CNY",
      sourceUrl: "https://example.test/quote", locator: null, pool: null }],
  });
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(listNasdaqFunds(fixture.db).filter(fund => fund.code === "016452"));
  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({}) }));
  expect(markup).not.toMatch(/已接收|未收到|场外渠道|采集|数据不完整/);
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
  vi.useFakeTimers().setSystemTime(new Date("2026-11-25T01:00:00Z"));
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
  vi.useFakeTimers().setSystemTime(new Date("2026-11-25T01:00:00Z"));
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
  const markup = (await Promise.all(["CNY","USD"].map(async currency => {
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(readRows());
    return renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ type: "all", currency }) }));
  }))).join("");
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
  const row = $('.radar-fund[data-code="016452"]');
  expect(row).toHaveLength(1);
  expect(row.find("[data-channel=agency] .quota-limit").text()).toBe("¥10");
  expect(row.find("[data-channel=direct] .quota-limit").text()).toBe("¥5");
  expect(row.find("button.radar-open")).toHaveLength(1);
  expect(row.text()).toContain("¥10");
  expect(row.text()).toContain("直销");
  expect(row.text()).toContain("¥5");
  expect($('nav[aria-label="人民币销售渠道"]').length).toBe(0);
});

it("访客筛选单只基金后只带入同日同币种同依据的共用渠道，不读个人额度", async () => {
  vi.mocked(readPersonalQuota).mockClear();
  const source = "https://example.test/notice";
  const base = listNasdaqFunds(fixture.db).find(fund => fund.code === "016452")!;
  const row = {
    ...base, directTradeStatus: null, agencyStatus: "verified", agencyTradeStatus: "limited",
    agencyDailyLimit: 100, agencyLimitScope: "AC", agencyQuoteSourceUrl: source, agencyScopeSourceUrl: source,
    agencyQuoteObservedAt: "2026-11-25T01:00:00Z", agencyQuoteEffectiveOn: "2026-11-25",
  } as const;
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([
    row, { ...row, code: "016453", shareClass: "C" },
    { ...row, code: "000055", currency: "USD" },
    { ...row, code: "000002", agencyQuoteObservedAt: "2026-11-24T01:00:00Z" },
    { ...row, code: "000003", agencyStatus: "unverified" },
    { ...row, code: "000004", agencyScopeSourceUrl: source + "-other" },
  ]);
  const data = await loadQuotaPage({ q: row.code });
  expect(data?.visibleCny.map(fund => fund.code)).toEqual([row.code]);
  const members = [...data!.table.scopes.values()].find(group => group.some(member => member.code === row.code));
  expect(members).toEqual([
    { code: "016452", shareClass: "A", channel: "agency", limit: 100 },
    { code: "016453", shareClass: "C", channel: "agency", limit: 100 },
  ]);
  expect(readPersonalQuota).not.toHaveBeenCalled();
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

it("retains the coverage of the filtered OTC shares independently of the receipt display", async () => {
  const rows = [
    currentFund(),
    { ...currentFund("021778"), directStatus: "unverified" as const },
    { ...currentFund("000055"), directTradeStatus: null },
    { ...currentFund("007721"), directTradeStatus: null },
  ];
  async function coverage(params: Record<string, string>) {
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(rows);
    return (await loadQuotaPage(params))?.coverage;
  }
  expect(await coverage({})).toMatchObject({ missingCny: 1, missingUsd: 1 });
  expect(await coverage({ type: "all" })).toMatchObject({ missingCny: 2, missingUsd: 1 });
  expect(await coverage({ type: "sp500" })).toMatchObject({ missingCny: 1, missingUsd: 0 });
  expect(await coverage({ q: "016452" })).toMatchObject({ missingCny: 0, missingUsd: 0 });
  expect(await coverage({ status: "open" })).toMatchObject({ missingCny: 0, missingUsd: 0 });
  expect(await coverage({ q: "999999" })).toBeNull();
});

it("counts a valid USD rule without copying it to the other sales channel", async () => {
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([currentFund("000055")]);
  const $ = load(renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ usdChannel: "agency" }) })));
  expect($(".quota-update").text()).toContain("今日额度已更新");
  expect($(".quota-update").text()).not.toMatch(/份额待核实|缺失|采集/);
  expect($("[data-channel=agency]").text()).toContain("额度待核实");
  expect($("[data-channel=agency]").text()).not.toContain("$5");
  expect($("[data-channel=direct]").text()).toContain("$5");
});

it("does not resurrect historical limits in the holiday read-only fallback", async () => {
  vi.useFakeTimers().setSystemTime(new Date("2027-01-01T02:00:00Z"));
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  vi.mocked(listNasdaqFundsForRuntime).mockRejectedValueOnce(new Error("D1_ERROR: daily row read limit"));
  const $ = load(renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({}) })));
  expect($("body").text().match(/美股休市/g)).toHaveLength(1);
  expect($("tbody td, .quota-action")).toHaveLength(0);
  expect($("tbody th").length).toBeGreaterThan(0);
});

it.each([["万家基金", ["019441", "019442"]], ["万家", ["019441", "019442"]], ["019442", ["019442"]]] as const)(
  "按实际管理人或代码查询 %s，保留两个视图的同一组结果", async (q, expected) => {
    const catalog = listNasdaqFunds(fixture.db).filter(row => ["019441", "019442"].includes(row.code));
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(catalog.map(row => ({ ...row, name: "指数样例" })));
    const page = await loadQuotaPage({ q });
    expect(page?.visibleCny.map(row => row.code).sort()).toEqual(expected);
  });
