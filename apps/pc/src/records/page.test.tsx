import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { RecordFilters } from "@/lib/record-filters";
import { loadRecordsPage } from "@/server/pages/records";
import { readInvestmentRecords } from "@/server/records/read";
import RecordsPage from "./page";
import MobileRecordsPage from "@qmp/mobile/records/page";
import { SiteContext } from "@/components/site-navigation";

vi.mock("next/navigation", async original => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: async () => ({ id: "test-user" }) }));
vi.mock("@/server/platforms/read", () => ({ loadNamedPlatforms: async () => [] }));
vi.mock("@/server/records/reconciliation", () => ({ readRecentReconciliations: async () => [] }));
vi.mock("@/server/records/reconciliation-actions", () => ({}));
vi.mock("@/server/ledger/actions", () => ({}));
vi.mock("@/server/platforms/actions", () => ({}));
vi.mock("@/server/dca/actions", () => ({}));
vi.mock("@/server/records/read", () => ({
  RECORDS_PAGE_SIZE: 40, investmentRecordsD1: async () => undefined,
  readInvestmentRecords: vi.fn((_user: string, filters: RecordFilters) => {
    const rows = ["pending", "settled", "failed", "cancelled"]
      .filter(status => !filters.status || status === filters.status)
      .map((status, id) => ({
        id, status, symbol: "000001", name: "示例指数 A", account: "jd", executionOn: "2026-11-04",
        cashDebited: 20, feeAmount: 0, planId: null,
      }));
    return {
      rows, totals: { count: rows.length, settledCents: 2000, pendingCents: 2000, verifiedDebitCents: 4000 },
      names: {}, managers: {}, plans: [], directPlatforms: [],
    };
  }),
}));

beforeEach(() => vi.clearAllMocks());

const otherFilters = { account: "jd", fund: "000001", month: "2026-11", batch: "a".repeat(64) };

it.each(["failed", "cancelled", "estimated"])("clears the old desktop %s filter before querying and preserves other filters", async status => {
  const searchParams = Promise.resolve({ ...otherFilters, status, page: "3" });
  await expect(RecordsPage({ searchParams })).rejects.toMatchObject({
    digest: expect.stringContaining(`;/records?account=jd&month=2026-11&fund=000001&batch=${otherFilters.batch};`),
  });
  expect(readInvestmentRecords).not.toHaveBeenCalled();
});

it.each([["", "全部记录"], ["pending", "在途"], ["settled", "已入账"]])("keeps the active tab and export aligned for %s", async (status, label) => {
  const searchParams = Promise.resolve({ ...otherFilters, status });
  const $ = load(renderToStaticMarkup(await RecordsPage({ searchParams })));
  const tabs = $('nav[aria-label="按记录状态快速筛选"] a');
  expect(tabs.map((_, el) => $(el).text()).get()).toEqual(["全部记录", "在途", "已入账"]);
  expect(tabs.filter('[aria-current="page"]').text()).toBe(label);
  expect($('input[name="status"]').val()).toBe(status);
  expect(vi.mocked(readInvestmentRecords).mock.calls[0][1]).toMatchObject({ ...otherFilters, status });
  const href = new URL($("a[download]").attr("href")!, "https://example.test");
  expect(href.pathname).toBe("/records/export");
  expect(Object.fromEntries(href.searchParams)).toEqual({ ...otherFilters, ...(status && { status }) });
  expect($(".record-stats dt")).toHaveLength(4);
  if (!status) {
    expect($("tbody").text()).toContain("申购失败");
    expect($("tbody").text()).toContain("已撤单");
  }
});

it.each(["failed", "cancelled"])("retains the separate mobile %s filter", async status => {
  const page = await loadRecordsPage("mobile", Promise.resolve({ status }));
  expect(page.filters.status).toBe(status);
});

it.each(["", "pending", "settled", "failed", "cancelled"])("mobile renders three tabs and keeps the %s URL filter on search and export", async status => {
  const searchParams = Promise.resolve({ ...otherFilters, status });
  const page = await MobileRecordsPage({ searchParams });
  const $ = load(renderToStaticMarkup(<SiteContext value="mobile">{page}</SiteContext>));
  const tabs = $('nav[aria-label="按记录状态快速筛选"] a');
  expect(tabs.map((_, el) => $(el).text()).get()).toEqual(["全部记录", "在途", "已入账"]);
  expect(tabs.parents("details")).toHaveLength(0);
  expect(tabs.filter('[aria-current="page"]')).toHaveLength(["failed", "cancelled"].includes(status) ? 0 : 1);
  expect($('input[name="status"]').val()).toBe(status);
  expect(vi.mocked(readInvestmentRecords).mock.calls[0][1]).toMatchObject({ ...otherFilters, status });
  const href = new URL($("a[download]").attr("href")!, "https://example.test");
  expect(Object.fromEntries(href.searchParams)).toEqual({ ...otherFilters, ...(status && { status }) });
});

it.each(["pc", "mobile"] as const)("%s 的两个核验条件可与标签、月份、批次及导出组合", async site => {
  const Page = site === "pc" ? RecordsPage : MobileRecordsPage;
  const filters = { ...otherFilters, status: "settled", debit: "verified", shares: "confirmed" };
  const page = await Page({ searchParams: Promise.resolve(filters) });
  const $ = load(renderToStaticMarkup(<SiteContext value={site}>{page}</SiteContext>));
  expect($('select[name=debit]').val()).toBe("verified");
  expect($('select[name=shares]').val()).toBe("confirmed");
  expect($('nav[aria-label="按记录状态快速筛选"] a')).toHaveLength(3);
  for (const el of $('nav a, a[download]').toArray()) {
    const params = new URL($(el).attr("href")!, "https://example.test").searchParams;
    expect(Object.fromEntries(params)).toMatchObject({ debit: "verified", shares: "confirmed", batch: otherFilters.batch });
  }
});
