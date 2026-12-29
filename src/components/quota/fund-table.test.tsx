import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useAmountVisibility } from "@/components/amount-visibility";
import { buildPersonalQuota, type QuotaPlan } from "@/lib/personal-quota";
import type { CatalogRow } from "@/server/funds/catalog";
import { CollectionStatus } from "./collection-status";
import { FundTable, type FundListProps } from "./fund-table";
import { QuotaTotals } from "./quota-totals";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: vi.fn(() => true) }));

const today = "2026-11-04";
const fund: CatalogRow = {
  code: "000001", name: "示例指数 A", manager: "示例基金", currency: "CNY", venue: "otc", theme: "nasdaq_100",
  shareClass: "A", productType: "index", marketType: "otc", minOrder: 1, observedOn: today,
  sourceUrl: "https://example.test/catalog", detailUrl: "https://example.test/fund",
  exchangeStatus: null, exchangeEvidenceUrl: null, directEvidenceUrl: null, agencySellerCount: 0, directSellerCount: 0,
  nav: null, navDate: null, dailyChangePct: null, trackingErrorPct: null, trackingTarget: null,
  fundTradeStatus: null, fundDailyLimit: null, dataUpdatedAt: null, agencyScopeSourceUrl: null,
  agencyLimitScope: null, directLimitScope: null, agencyPurchaseFeePct: null, directPurchaseFeePct: null,
  agencyQuoteUpdatedAt: null, directQuoteUpdatedAt: null,
  agencySellers: [], agencyStatus: "verified", directStatus: "verified",
  agencyTradeStatus: "limited", directTradeStatus: "limited", agencyDailyLimit: 100, directDailyLimit: 100,
  agencyQuoteSourceUrl: "https://example.test/rule", directQuoteSourceUrl: "https://example.test/rule",
  agencyQuoteObservedAt: today + "T01:00:00Z", directQuoteObservedAt: today + "T01:00:00Z",
  agencyQuoteEffectiveOn: today, directQuoteEffectiveOn: today,
};
const agency: QuotaPlan = {
  id: 1, symbol: fund.code, currency: "CNY", channel: "agency", account: "alipay", amount: 80,
  frequency: "daily", weekday: null, monthDay: null, startDate: today, importedThrough: null, cutoff: "before_15",
};
const direct: QuotaPlan = { ...agency, id: 2, channel: "direct", account: "gf_direct", amount: 30 };

function table(plans: QuotaPlan[], row = fund, options: Partial<FundListProps> = {}) {
  return <FundTable rows={[row]} channel="agency" channels={["agency", "direct"]} today={today}
    query={{ sort: "quota", type: "all", status: "all", channel: "agency", usdChannel: "agency", q: "" }}
    sourceRows={new Map()} scopes={new Map()} rules={{}} impacts={[]} assessments={[]}
    personal={buildPersonalQuota([row], plans, [], today)} {...options} />;
}

function lines(markup: React.ReactElement) {
  const $ = load(renderToStaticMarkup(markup));
  return $(".quota-fund + td + td > div > div").map((_, el) => $(el).text()).get();
}

it("keeps both channel positions even with only one estimate or one available channel", () => {
  expect(lines(table([direct, agency]))).toEqual(["代销¥20.00", "直销¥70.00"]);
  expect(lines(table([direct]))).toEqual(["代销—", "直销¥70.00"]);
  expect(lines(table([agency]))).toEqual(["代销¥20.00", "直销—"]);
  expect(lines(table([direct], { ...fund, agencyStatus: "unavailable" }))).toEqual(["代销—", "直销¥70.00"]);
  expect(lines(table([direct, agency], fund, { channels: ["direct", "agency"] }))).toEqual(["直销¥70.00", "代销¥20.00"]);
  expect(renderToStaticMarkup(table([]))).not.toContain("今日预计剩余");
});

it("distinguishes exact exhaustion from a one-cent excess and only colors the affected line", () => {
  const markup = table([{ ...agency, amount: 100.01 }, { ...direct, amount: 100 }]);
  expect(lines(markup)).toEqual(["代销已超限", "直销¥0.00"]);
  const $ = load(renderToStaticMarkup(markup));
  expect($(".text-destructive").map((_, el) => $(el).text()).get()).toEqual(["代销已超限"]);
  expect($("tbody").text()).not.toMatch(/已记录|待执行|今日计划超额/);
  expect($(".quota-fund + td .trade-state")).toHaveLength(2);
});

it("uses the balance after recorded and scheduled purchases and keeps an unplanned row aligned", () => {
  const rows = [fund, { ...fund, code: "000002" }];
  const personal = buildPersonalQuota(rows, [agency, direct], [{
    id: 3, symbol: fund.code, currency: "CNY", account: "gf_direct", planId: null,
    executionOn: today, tDate: today, cutoff: "before_15", cash: 70.01, status: "pending",
  }], today);
  expect(lines(table([], fund, { rows, personal }))).toEqual(["代销¥20.00", "直销已超限", "代销—", "直销—"]);
});

it("uses the documented shared balance on both channels and the selected currency for single-channel tables", () => {
  const shared = { ...fund, agencyLimitScope: "combined", directLimitScope: "combined" };
  expect(lines(table([agency], shared))).toEqual(["代销¥20.00", "直销¥20.00"]);
  expect(lines(table([agency, direct], shared))).toEqual(["代销已超限", "直销已超限"]);
  expect(lines(table([{ ...agency, currency: "USD" }], { ...fund, currency: "USD" }, { channels: undefined })))
    .toEqual(["US$20.00"]);
});

it("shows placeholders for paused, unverified or incalculable quotas, even when scheduled usage is high", () => {
  const row = { ...fund, agencyStatus: "unverified", directTradeStatus: "paused" } as const;
  expect(lines(table([{ ...agency, amount: 110 }, direct], row))).toEqual(["代销—", "直销—"]);
  expect(lines(table([{ ...agency, account: null }, direct]))).toEqual(["代销—", "直销¥70.00"]);
  const personal = buildPersonalQuota([fund], [agency], [], today);
  personal[fund.code + ":agency"].remaining = null;
  expect(lines(table([], fund, { personal }))).toEqual(["代销—", "直销—"]);
});

it("keeps amounts and excess private when the visibility setting is off", () => {
  vi.mocked(useAmountVisibility).mockReturnValueOnce(false).mockReturnValueOnce(false);
  expect(lines(table([agency, { ...direct, amount: 110 }]))).toEqual(["代销••••", "直销••••"]);
});

it("keeps one closure notice, the date, the currency and both channel states even if balances were available", () => {
  const totals = { rows: [fund], visibleCodes: new Set([fund.code]), channel: "agency" as const, today, merged: true };
  const markup = <>
    <CollectionStatus coverage={null} status={{ state: "uploaded", date: today, accepted: 2, expected: 2, receivedAt: null, marketClosed: true, overdue: false }} />
    <QuotaTotals {...totals} marketClosed />
    {table([agency, { ...direct, amount: 110 }], fund, { marketClosed: true })}
  </>;
  const $ = load(renderToStaticMarkup(markup));
  expect($("body").text().match(/美股休市/g)).toHaveLength(1);
  expect($("body").text()).not.toMatch(/今日全部额度休市|今日不执行定投|今日可投额度/);
  expect($("body").text()).toContain("人民币场外");
  expect($("time").text()).toContain(today + " · 北京时间");
  expect($(".trade-state[data-state=closed]")).toHaveLength(2);
  expect(lines(markup)).toEqual(["代销—", "直销—"]);
  expect(renderToStaticMarkup(<QuotaTotals {...totals} />)).toContain("今日可投额度");
  expect(renderToStaticMarkup(<QuotaTotals {...totals} rows={[{ ...fund, agencyTradeStatus: null, directTradeStatus: null }]} />))
    .toContain("暂无可核实额度");
});
