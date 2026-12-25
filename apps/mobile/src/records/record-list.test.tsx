import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SiteContext } from "@/components/site-navigation";
import type { InvestmentRecord } from "@/server/records/read";
import { MobileRecordList, MobileRecordSummary } from "./record-list";

const privacy = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => privacy.visible }));
vi.mock("@/components/holdings/pending-forms", () => ({ ResolvePendingForm: () => <button>确认份额</button> }));
vi.mock("@/components/records/correct-record", () => ({ CorrectRecord: () => <button>核对扣款</button> }));

function render(visible: boolean) {
  privacy.visible = visible;
  const row: InvestmentRecord = {
    id: 1, symbol: "016452", account: "jd", name: "测试基金", manager: null, planId: 3, executionOn: "2026-12-14",
    recordedOn: null, cutoffPeriod: null, tDate: null, confirmedOn: null, cashDebited: 123, feeAmount: 0.15,
    status: "settled", sharesEstimated: 0, automatic: 0, shares: 45.67,
  };
  return load(renderToStaticMarkup(<SiteContext value="mobile">
    <MobileRecordSummary totals={{ count: 2, estimatedCents: 12300, pendingCents: 0, confirmedCents: 12300 }} />
    <MobileRecordList rows={[row, { ...row, id: 2, status: "pending", automatic: 1, shares: null }]} />
  </SiteContext>));
}

it("折叠记录保留确认状态，详情可核对、确认和跳回持仓", () => {
  const $ = render(true);
  expect($("summary [data-slot=badge]").map((_, el) => $(el).text()).get()).toEqual(["已确认", "待确认"]);
  expect($(".ledger-details").last().text()).toContain("计划估算");
  expect($(".ledger-details").last().text()).toContain("确认份额");
  expect($(".ledger-details").first().text()).toContain("核对扣款");
  expect($('a[href^="/m/holdings"]').attr("href")).toBe("/m/holdings?fund=016452&account=jd");
  expect($('a[href^="/m/dca"]')).toHaveLength(2);
});

it("隐藏金额包括记录汇总和折叠详情里的手续费与份额", () => {
  expect(render(false)("body").text()).not.toMatch(/¥|123\.00|0\.15|45\.67/);
});
