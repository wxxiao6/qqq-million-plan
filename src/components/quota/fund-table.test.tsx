import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAmountVisibility } from "@/components/amount-visibility";
import { buildPersonalQuota, type QuotaPlan } from "@/lib/personal-quota";
import type { CatalogRow } from "@/server/funds/catalog";
import { CollectionStatus } from "./collection-status";
import { fundGroups, FundTable, type FundListProps } from "./fund-table";
import { QuotaTotals } from "./quota-totals";
import { PublicQuotaSnapshot } from "./public-quota-snapshot";
import { currentQuotaRows } from "@/lib/nasdaq-quota-summary";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: vi.fn(() => true) }));

const today = "2026-11-04";
beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(today + "T14:59:00+08:00") }));
afterEach(() => vi.useRealTimers());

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
  return $(".quota-remaining .personal-quota-line").map((_, el) => $(el).text()).get();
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
  expect($(".radar-fund").text()).not.toMatch(/已记录|待执行|今日计划超额/);
  expect($(".quota-limit .trade-state")).toHaveLength(2);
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

it("keeps one closure notice, the date, the currency and hides channel states even if balances were available", () => {
  const totals = { rows: [fund], visibleCodes: new Set([fund.code]), today, typeLabel: "示例", filtered: false, usdCount: 0 };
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
  expect($(".trade-state,.quota-remaining,.quota-action,[data-channel]")).toHaveLength(0);
  expect($(".radar-open")).toHaveLength(1);
  expect($(".radar-open").text()).not.toMatch(/¥|超限|休市|试算/);
  expect(renderToStaticMarkup(<QuotaTotals {...totals} />)).toContain("全部去重额度");
  expect(renderToStaticMarkup(<QuotaTotals {...totals} rows={[{ ...fund, agencyTradeStatus: null, directTradeStatus: null }]} />))
    .toContain("暂无可计入的限额");
});

it.each(["CNY", "USD"] as const)("keeps the selected %s subtotal ahead of the deduplicated full scope", (currency) => {
  const symbol = currency === "CNY" ? "¥" : "US$";
  const rows = [
    { ...fund, agencyTradeStatus: null, directDailyLimit: 200 },
    { ...fund, code: "000002", agencyTradeStatus: "paused" as const, directTradeStatus: "paused" as const },
    { ...fund, code: "000003" },
  ];
  function summary(filtered: boolean, codes: string[]) {
    return load(renderToStaticMarkup(<QuotaTotals rows={rows.map(row => ({ ...row, currency }))} visibleCodes={new Set(codes)}
      today={today} typeLabel="纳指 100" usdCount={2} filtered={filtered} currency={currency} />));
  }
  const all = summary(false, rows.map(row => row.code));
  expect(all(".quota-amounts dt").text()).toBe("当前筛选小计全部去重额度");
  expect(all(".quota-amounts dd").text()).toBe(symbol + "300.00" + symbol + "300.00");
  expect(all(".radar-rules").text()).toContain("美元 2 只另列");
  const subset = summary(true, ["000001", "000002"]);
  expect(subset(".quota-amounts dd").text()).toBe(symbol + "200.00" + symbol + "300.00");
  expect(subset(".quota-amounts small").first().text()).toContain("2 只份额");
  expect(subset(".quota-note").text()).toContain("仅计入已核实的直销限额");
  expect(summary(true, ["000002"])(".quota-amounts dd").first().text()).toBe("—");
  expect(summary(true, [])(".radar-totals")).toHaveLength(0);
});

it("keeps the fee and evidence on the same channel as an unknown limit without offering a plan", () => {
  const view = table([], { ...fund, agencyTradeStatus: null, agencyDailyLimit: null, agencyPurchaseFeePct: 0 });
  const $ = load(renderToStaticMarkup(view));
  const agency = $("[data-channel=agency]");
  expect(agency.find(".quota-limit").text()).toBe("额度待核实");
  const [a,d] = fundGroups(view.props)[0].rows[0].channelRows;
  expect(a.purchaseFee).toBe("0.00%");
  expect(renderToStaticMarkup(a.evidence)).toContain("额度依据");
  expect(renderToStaticMarkup(a.action)).not.toContain("新增定投");
  expect(renderToStaticMarkup(d.action)).toContain("channel=direct");
});

it("keeps a stale limited quote on an unverified channel out of both the subtotal and its source label", () => {
  const rows = [{ ...fund, directStatus: "unverified" as const, agencyTradeStatus: "paused" as const }];
  const $ = load(renderToStaticMarkup(<QuotaTotals rows={rows} visibleCodes={new Set([fund.code])}
    today={today} typeLabel="纳指 100" usdCount={0} filtered />));
  expect($(".quota-amounts dd").map((_, el) => $(el).text()).get()).toEqual(["—", "—"]);
  expect($(".quota-note").text()).toContain("暂无可计入的限额");
  const list = load(renderToStaticMarkup(table([], rows[0])));
  expect(list('[data-channel="direct"] .quota-limit').text()).toBe("额度待核实");
});

it("groups visible shares once across channels and counts only shares with their own running plans", () => {
  const shared = { ...fund, agencyLimitScope: "shared", directLimitScope: "shared" };
  const rows = [shared, { ...shared, code: "000002", shareClass: "C" as const, manager: "示例基金管理有限公司" },
    { ...fund, code: "000003", shareClass: "I" as const, agencyTradeStatus: "paused" as const, directTradeStatus: "paused" as const }];
  const personal = buildPersonalQuota(rows, [agency, direct], [], today);
  const $ = load(renderToStaticMarkup(table([], shared, {
    rows, personal, signedIn: true, changedCodes: new Set(["000002"]),
  })));
  expect($(".radar-company[open]")).toHaveLength(1);
  expect($(".company-title").text()).toBe("示例基金额度变动");
  expect($(".company-count").text()).toContain("可申购 2 只");
  expect($(".company-count").text()).toContain("已定投 1 只");
  expect($(".company-limit strong").text()).toBe("¥100.00");
  expect($(".radar-fund").map((_, row) => $(row).attr("data-code")).get()).toEqual(["000001", "000002", "000003"]);
  expect($(".radar-fund [data-channel]")).toHaveLength(6);
  const guest = load(renderToStaticMarkup(table([], shared, { changedCodes: new Set(["000002"]) })));
  expect(guest("summary").text()).not.toMatch(/已定投|额度变动/);
  expect(guest(".company-count").text()).toBe("可申购 1 只");
});

it("uses the same filtered, deduplicated currency subtotal and excludes off-screen shares", () => {
  const rows = [fund, { ...fund, code: "000002", directDailyLimit: 200, agencyDailyLimit: 50 },
    { ...fund, code: "000003", directDailyLimit: 300 }].map(row => ({ ...row, currency: "USD" as const }));
  const subset = rows.slice(0, 2);
  const $ = load(renderToStaticMarkup(<>
    <QuotaTotals rows={rows} visibleCodes={new Set(subset.map(row => row.code))} today={today}
      typeLabel="示例" usdCount={0} filtered currency="USD" />
    {table([], subset[0], { rows: subset, signedIn: true })}
  </>));
  expect($(".company-limit strong").text()).toBe("US$300.00");
  expect($(".company-limit strong").text()).toBe($(".quota-amounts dd").first().text());
  expect($(".quota-amounts dd").last().text()).toBe("US$600.00");
  expect($(".company-count").text()).toContain("已定投 0 只");
});

it("keeps unknown, paused, open without a limit, verified zero and market closure distinct", () => {
  function summary(row: CatalogRow, marketClosed = false) {
    const $ = load(renderToStaticMarkup(table([], row, { marketClosed, changedCodes: new Set([row.code]) })));
    return $(".radar-company > summary").text();
  }
  const missing = { ...fund, directTradeStatus: null, agencyTradeStatus: null, directDailyLimit: null, agencyDailyLimit: null };
  expect(summary(missing)).toContain("申购待核实去重可投 —");
  expect(summary({ ...missing, agencyTradeStatus: "open" })).toContain("可申购 1 只去重可投 —");
  expect(summary({ ...missing, agencyTradeStatus: "paused", directTradeStatus: "paused" })).toContain("可申购 0 只去重可投 —");
  expect(summary({ ...fund, directDailyLimit: 0, agencyDailyLimit: 0 })).toContain("可申购 0 只去重可投 ¥0.00");
  expect(summary(fund, true)).not.toMatch(/可申购|去重可投|额度变动|¥/);
  expect(summary(fund, true)).toContain("1 只份额");
});

it("keeps expired source amounts out of the group even if they still exist on the raw record", () => {
  const original = { ...fund, agencyQuoteObservedAt: "2026-11-03T01:00:00Z", directQuoteObservedAt: null };
  const [current] = currentQuotaRows([original], today);
  const $ = load(renderToStaticMarkup(table([], current, { sourceRows: new Map([[original.code, original]]) })));
  expect($(".company-count").text()).toBe("申购待核实");
  expect($(".company-limit strong").text()).toBe("—");
  expect($(".trade-state").text()).toBe("额度待核实额度待核实");
});

it("keeps the fallback snapshot read-only without a live group, personal count or trial", () => {
  for (const day of ["2027-01-04", "2027-01-02"]) {
    vi.setSystemTime(new Date(day + "T01:00:00Z"));
    const $ = load(renderToStaticMarkup(<PublicQuotaSnapshot search="016452" />));
    expect($("[role=alert]").text()).toContain("只读模式");
    expect($(".snapshot-list tbody tr")).toHaveLength(1);
    expect($(".radar-company,.radar-view,.radar-open,.quota-amounts")).toHaveLength(0);
    expect($("body").text()).not.toMatch(/已定投|去重可投|试算/);
    if (day === "2027-01-04") expect($("[role=alert]").text()).toContain("金额仅代表快照当天");
    else expect($(".snapshot-list td")).toHaveLength(0);
  }
});

it("搜索后列表、公司、试算和小计一起排除冲突组，不影响其余组", () => {
  vi.setSystemTime(new Date(today + "T14:59:00+08:00"));
  const a = { ...fund, agencyLimitScope: "shared", directStatus: "unavailable" as const };
  const original = [a, { ...a, code: "000002", shareClass: "C" as const, agencyDailyLimit: 50 },
    { ...a, code: "000003", agencyLimitScope: "independent", agencyDailyLimit: 30 }];
  const rows = currentQuotaRows(original, today);
  const personal = buildPersonalQuota(original, [agency], [], today);
  const item = table([], rows[0], { personal, sourceRows: new Map(original.map(r => [r.code, r])) });
  const $ = load(renderToStaticMarkup(<>
    <QuotaTotals rows={original} visibleCodes={new Set([a.code])} today={today} typeLabel="示例" filtered usdCount={0} />
    {item}
  </>));
  expect($(".quota-amounts dd").map((_, el) => $(el).text()).get()).toEqual(["—", "¥30.00"]);
  expect($(".company-limit strong").text()).toBe("—");
  expect($(".radar-fund").text()).toContain("共用额度待核实");
  expect(personal["000001:agency"].remaining).toBeNull();
  const [line] = fundGroups(item.props)[0].rows[0].channelRows;
  expect(line.trial).toMatchObject({ kind: "unavailable", title: "共用额度待核实" });
  expect(renderToStaticMarkup(line.action)).not.toContain("新增定投");
});

it("适用日 14:59 可试算，15:00 仅保留公开上限参考", () => {
  for (const time of ["14:59", "15:00"]) {
    vi.setSystemTime(new Date(today + "T" + time + ":00+08:00"));
    const $ = load(renderToStaticMarkup(<>
      <QuotaTotals rows={[fund]} visibleCodes={new Set([fund.code])} today={today} typeLabel="示例" filtered usdCount={0} />
      {table([])}
    </>));
    expect($(".radar-totals").text()).toContain("公开限额");
    expect($(".radar-totals").text()).toContain(today);
    if (time === "14:59") expect($(".radar-open").text()).toContain("试算");
    else {
      expect($(".radar-totals").text()).toContain("仅供当日参考");
      expect($(".radar-company").text()).not.toMatch(/可申购|去重可投|试算/);
    }
  }
});
