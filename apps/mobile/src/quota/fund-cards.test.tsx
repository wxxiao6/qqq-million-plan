import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SiteContext } from "@/components/site-navigation";
import { currentQuotaRows } from "@/lib/nasdaq-quota-summary";
import { listNasdaqFunds, type CatalogRow } from "@/server/funds/catalog";
import { isolatedLedger } from "@/test/isolated-ledger";
import { FundTable } from "@/components/quota/fund-table";
import type { QuotaTrial } from "@/components/quota/quota-trial";
import type { ComponentProps } from "react";

// Expose the server-provided drawer slots without mounting a browser portal.
vi.mock("@/components/quota/quota-trial", () => ({
  QuotaTrial: ({ channels, children, facts, closed }: ComponentProps<typeof QuotaTrial>) => <>
    <button className="radar-open" type="button">{children}</button>
    <div className="drawer">{facts}
      {!closed && channels.map(line => <div key={line.channel} data-detail={line.channel}>
        {line.label}购买手续费 {line.fee}{line.usage}{line.evidence}{line.action}
      </div>)}
    </div>
  </>,
}));

const privacy = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => privacy.visible }));
const fixture = isolatedLedger();
const today = "2026-12-15";
function cards(overrides: Partial<CatalogRow>, marketClosed = false, combined = false) {
  const original: CatalogRow = {
    ...listNasdaqFunds(fixture.db).find(row => row.code === "016452")!,
    agencyTradeStatus: "limited", agencyStatus: "verified", agencyDailyLimit: 500,
    agencyQuoteObservedAt: `${today}T01:00:00Z`, agencyQuoteEffectiveOn: today,
    agencyQuoteSourceUrl: "https://example.test/rule", navDate: "2026-12-13", ...overrides,
  };
  return load(renderToStaticMarkup(<SiteContext value="mobile">
    <FundTable rows={currentQuotaRows([original], today)} channel="agency" today={today}
      personal={{ "016452:agency": { ownPlanCount: 1, shared: true, currency: "CNY", state: "ready", remaining: 0,
        recorded: 150, pendingReview: 0, scheduled: 400, excess: 50, details: [] } }}
      sourceRows={new Map([[original.code, original]])} scopes={new Map()} rules={{}} impacts={[]} assessments={[]}
      channels={combined ? ["agency", "direct"] : undefined} marketClosed={marketClosed}
      query={{ channel: "agency", usdChannel: "direct", status: "all", sort: "quota", type: "all", q: original.code }} />
  </SiteContext>));
}

it("keeps the quota, source, mobile actions and sort state together on a fund card", () => {
  const $ = cards({});
  expect($(".radar-fund .trade-state").text()).toBe("¥500");
  expect($('.radar-fund .radar-open').attr("type")).toBe("button");
  expect($(".radar-fund button").text()).toContain("额度依据");
  expect($(".radar-fund time").text()).toBe("2026-12-14");
  expect($('.radar-fund a[href^="/m/dca?"]').attr("href")).toContain("symbol=016452&channel=agency");
  const sort = $(".radar-sort a").first().attr("href");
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
    expect($(".radar-open").text()).toContain(expected);
    expect($('.radar-open')).toHaveLength(1);
    expect($('.radar-fund a[href^="/m/dca"]').length).toBe(0);
  }
});

it("hides prices, usage and DCA but keeps fund facts on a market holiday", () => {
  const $ = cards({}, true);
  expect($(".radar-fund .trade-state,.quota-remaining")).toHaveLength(0);
  expect($(".drawer").text()).toContain("单位净值");
  expect($('.radar-fund a[href^="/m/dca"]').length).toBe(0);
  expect($(".radar-fund").text()).not.toContain("¥500");
});

it("额度卡标红超限，使用和共用明细收起且受金额开关保护", () => {
  const $ = cards({});
  expect($(".quota-remaining .text-destructive").text()).toBe("已超限");
  expect($(".quota-remaining").text()).not.toMatch(/¥0|¥50|待执行/);
  expect($(".radar-fund .drawer").text()).toContain("今日计划超额 ¥50.00");
  expect($(".radar-fund .drawer").text()).toContain("与其他份额或渠道共用额度");
  expect($(".radar-fund .radar-open").text()).not.toContain("已记录");
  expect($(".radar-fund .drawer").text()).toContain("已记录 ¥150.00待执行 ¥400.00");
  privacy.visible = false;
  try {
    const hidden = cards({});
    expect(hidden(".radar-fund").text()).not.toMatch(/已超限|¥50\.00|¥150\.00|¥400\.00/);
    expect(hidden(".trade-state").text()).toBe("¥500");
  } finally { privacy.visible = true; }
});

it("长基金名与两个渠道共用一行，详情保留各渠道费率和定投入口", () => {
  const name = "测试纳斯达克100ETF联接(QDII-LOF)A人民币";
  const $ = cards({
    name, agencyStatus: "unverified", directStatus: "verified", directTradeStatus: "limited", directDailyLimit: 200,
    directQuoteSourceUrl: "https://example.test/direct", directQuoteObservedAt: `${today}T01:00:00Z`, directQuoteEffectiveOn: today,
  }, false, true);
  const card = $(".radar-fund");
  expect(card.find(".radar-name strong").text()).toBe(name);
  expect(card.find(".radar-open [data-channel]")).toHaveLength(2);
  expect(card.find('[data-channel="agency"] .quota-limit').text()).toContain("待核实");
  expect(card.find('[data-detail="agency"] .quota-action')).toHaveLength(0);
  expect(card.find('[data-channel="direct"] .quota-limit').text()).toBe("¥200");
  expect(card.find('[data-detail="direct"] .quota-action').attr("href")).toContain("symbol=016452&channel=direct&account=gf_direct");
  expect(card.find(".radar-name").text()).toContain("016452");
  expect(card.find(".drawer").text()).toContain("直销购买手续费");
});
