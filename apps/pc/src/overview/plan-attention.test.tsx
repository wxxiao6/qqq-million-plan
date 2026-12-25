import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { DcaPlanView } from "@/lib/dca";
import { planQuotaWarnings } from "@/lib/plan-quota-warnings";
import { nextQuotaInstallments, type DatedQuotaRule } from "@/lib/quota-impact";
import { PlanAttention } from "./plan-attention";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => true }));

const today = "2026-12-16";
const plan: DcaPlanView = {
  id: 1, symbol: "021000", name: "测试指数 I", shareClass: "I", channelKind: "direct", account: "gf_direct",
  exposure: "nasdaq", status: "active", amount: 200, startDate: today, nextDebitDate: today, dueToday: true,
  frequency: "daily", frequencyLabel: "每日", weekday: null, monthDay: null, feeKind: null, feeValue: null,
  investedTotal: 0, fundInvestedTotal: 0, note: null, channelWarning: null,
};
const rule: DatedQuotaRule = {
  kind: "daily", state: "limited", currency: "CNY", effectiveOn: today, limit: 100,
  pool: null, sourceUrl: "https://example.test/rule", locator: null,
};
const handled = Array.from({ length: 6 }, (_, i) => ({ outcome: i % 2 ? "debited" as const : "not_debited" as const }));

function render(plans: DcaPlanView[], rules: DatedQuotaRule[], pending = false) {
  const installments = nextQuotaInstallments(plans, [], today);
  const warnings = planQuotaWarnings({ today, installments, rules: { "021000:direct": rules } }, plans, []);
  const reviews = pending ? [...handled, { outcome: "pending" as const }] : handled;
  return load(renderToStaticMarkup(<PlanAttention overview={{ warnings, reviews }} />));
}

it("六笔扣款均已处理，额度缺失、刚好等于限额或恢复时不显示注意事项", () => {
  for (const rules of [[], [{ ...rule, limit: 200 }], [{ ...rule, limit: 300 }]]) {
    expect(render([plan], rules)("body").text()).toBe("");
  }
});

it("历史扣款已核对仍需提醒当前超限，调低金额或暂停后清除提醒", () => {
  const $ = render([plan], [rule]);
  expect($("button").text()).toContain("今日注意事项");
  expect($("button").text()).toContain("1 项定投需核对");
  expect($("button").text()).toContain("超出限额 ¥100.00");
  expect($("body").text()).not.toContain("已处理");
  expect(render([{ ...plan, amount: 100 }], [rule])("button")).toHaveLength(0);
  expect(render([{ ...plan, status: "paused" }], [rule])("button")).toHaveLength(0);
});

it("单笔扣款核对与计划超限分开，未处理扣款保留独立入口", () => {
  const $ = render([plan], [], true);
  expect($("button")).toHaveLength(0);
  expect($('a[href="/dca"]').text()).toContain("扣款待核对 · 1 笔");
  expect(render([plan], [rule], true)("button")).toHaveLength(1);
});

it("共用额度按计划去重，多条规则不重复计数，未来定投注明今日规则仅供参考", () => {
  const rules = [{ ...rule, pool: "shared", limit: 300 }, { ...rule, kind: "announced" as const, effectiveOn: "2026-12-17" }];
  const $ = render([plan, { ...plan, id: 2 }], rules);
  expect($("button").text()).toContain("2 项定投需核对");
  expect($("button").text()).toContain("共用额度");
  expect(render([{ ...plan, nextDebitDate: "2026-12-18" }], [rule])("button").text()).toContain("按今日规则");
  expect(render([plan], [{ ...rule, state: "paused", limit: 0 }])("button").text()).toContain("暂停申购");
});
