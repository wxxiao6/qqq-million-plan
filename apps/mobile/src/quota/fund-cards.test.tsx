import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SiteContext } from "@/components/site-navigation";
import { currentQuotaRows } from "@/lib/nasdaq-quota-summary";
import { listNasdaqFunds, type CatalogRow } from "@/server/funds/catalog";
import { isolatedLedger } from "@/test/isolated-ledger";
import { FundCards } from "./fund-cards";

const privacy = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => privacy.visible }));
const fixture = isolatedLedger();
const today = "2026-12-15";
function cards(overrides: Partial<CatalogRow>, marketClosed = false) {
  const original: CatalogRow = {
    ...listNasdaqFunds(fixture.db).find(row => row.code === "016452")!,
    agencyTradeStatus: "limited", agencyStatus: "verified", agencyDailyLimit: 500,
    agencyQuoteObservedAt: `${today}T01:00:00Z`, agencyQuoteEffectiveOn: today,
    agencyQuoteSourceUrl: "https://example.test/rule", navDate: "2026-12-13", ...overrides,
  };
  return load(renderToStaticMarkup(<SiteContext value="mobile">
    <FundCards rows={currentQuotaRows([original], today)} channel="agency" today={today}
      personal={{ "016452:agency": { ownPlanCount: 1, shared: true, currency: "CNY", state: "ready", remaining: 0,
        recorded: 150, scheduled: 400, excess: 50, details: [] } }}
      sourceRows={new Map([[original.code, original]])} scopes={new Map()} rules={{}} impacts={[]} assessments={[]}
      marketClosed={marketClosed}
      query={{ channel: "agency", usdChannel: "direct", status: "all", sort: "quota", type: "all", q: original.code }} />
  </SiteContext>));
}

it("keeps the quota, source, mobile actions and sort state together on a fund card", () => {
  const $ = cards({});
  expect($(".fund-card .trade-state").text()).toBe("¥500");
  expect($(".fund-card button").text()).toContain("额度依据");
  expect($(".fund-card details time").text()).toBe("2026-12-14");
  expect($('.fund-card a[href^="/m/dca?"]').attr("href")).toContain("symbol=016452&channel=agency");
  const sort = $(".fund-sort a").first().attr("href");
  expect(sort).toMatch(/^\/m\/quota\?/);
  expect(sort).toContain("sort=quota_asc");
  expect(sort).toContain("q=016452");
});

it("does not offer a plan when the quota is stale, paused or unverified", () => {
  for (const [overrides, expected] of [
    [{ agencyQuoteObservedAt: "2026-12-14T01:00:00Z" }, "额度待核实"],
    [{ agencyTradeStatus: "paused" }, "暂停申购"],
    [{ agencyStatus: "unverified", agencyQuoteSourceType: "announcement_pdf" }, "销售渠道待核实"],
  ] as const) {
    const $ = cards(overrides);
    expect($(".fund-quote").text()).toContain(expected);
    expect($('.fund-card a[href^="/m/dca"]').length).toBe(0);
  }
});

it("shows every current quota as closed and hides DCA on a market holiday", () => {
  const $ = cards({}, true);
  expect($(".fund-card .trade-state").text()).toBe("休市");
  expect($('.fund-card a[href^="/m/dca"]').length).toBe(0);
  expect($(".fund-card").text()).not.toContain("¥500");
});

it("额度卡常显共用或超额提醒，使用明细收起且受金额开关保护", () => {
  const $ = cards({});
  expect($(".fund-card > div").text()).toContain("今日计划超额 ¥50.00");
  expect($(".fund-card > div").text()).toContain("与其他份额或渠道共用额度");
  expect($(".fund-card > div").text()).not.toContain("已记录");
  expect($(".fund-card details").text()).toContain("已记录 ¥150.00待执行 ¥400.00");
  privacy.visible = false;
  try {
    const hidden = cards({});
    expect(hidden(".fund-card").text()).not.toMatch(/¥50\.00|¥150\.00|¥400\.00/);
    expect(hidden(".trade-state").text()).toBe("¥500");
  } finally { privacy.visible = true; }
});
