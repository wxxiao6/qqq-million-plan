import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { afterEach, expect, it, vi } from "vitest";
import type { QuotaReview } from "@/server/dca/quota-review";
import { QuotaReviewDialog } from "./quota-review-dialog";

const state = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => state.visible }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/dca/actions", () => ({ resolveQuotaReviewAction: vi.fn() }));
// Only replace the portal, so the initial contents are available to the server renderer.
vi.mock("@/components/ui/dialog", async (original) => ({
  ...await original<typeof import("@/components/ui/dialog")>(),
  DialogContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));
afterEach(() => { state.visible = true; });

function review(planId: number, overrides: Partial<QuotaReview> = {}): QuotaReview {
  return {
    planId, name: `测试基金${planId}`, symbol: `01944${planId}`, channel: "direct", date: "2026-12-14",
    planned: 100, cap: 5, outcome: "debited", cash: 5, recordId: planId, version: "v1", ...overrides,
  };
}

function render(rows: QuotaReview[]) {
  return load(renderToStaticMarkup(<QuotaReviewDialog title="限额核对" rows={rows} />));
}

it("只有历史时直接展示，按完整日期倒序合并同一天的扣款，不合并不同年份", () => {
  const $ = render([
    review(1, { date: "2025-12-14" }), review(1), review(1, { date: "2026-12-18" }), review(2),
  ]);
  expect($("time").map((_, el) => $(el).attr("datetime")).get()).toEqual(["2026-12-18", "2026-12-14", "2025-12-14"]);
  expect($("time").first().text()).toContain("周五");
  expect($("section").eq(1).find("article")).toHaveLength(2);
  expect($('[aria-label="已处理记录"]:not([hidden]) article')).toHaveLength(4);
  expect($('[role="dialog"]').text()).toContain("已处理 4 笔");
  expect($("form, details, [aria-label='核对状态']")).toHaveLength(0);
});

it("区分历史扣款选择与当前账本，未计入的金额不显示为零或当日上限", () => {
  const $ = render([
    review(1, { cash: null, recordId: null, version: null }),
    review(2, { cash: 3.25 }),
    review(3, { channel: "agency", outcome: "not_debited", cash: null, recordId: null, version: null }),
  ]);
  const items = $("article");
  expect(items.eq(0).text()).toContain("曾标记已扣款");
  expect(items.eq(0).find("dd").last().text()).toBe("未计入");
  expect(items.eq(1).find("dd").map((_, el) => $(el).text()).get()).toEqual(["¥100.00", "¥5.00", "¥3.25"]);
  expect(items.eq(2).text()).toMatch(/代销.*已标记未扣款/);
  expect(items.eq(2).find("dd").last().text()).toBe("未计入");
  expect(items.text()).not.toMatch(/¥0\.00|已冲销|已撤单/);
});

it("混合状态默认只展示待核对，未记账的输入框不会用上限填充", () => {
  const $ = render([review(1), review(2, { outcome: "pending", cash: null }), review(3, { outcome: "pending", cash: 2.4 })]);
  expect($('[aria-pressed="true"]').text()).toBe("待核对 2");
  expect($('[aria-pressed="false"]').text()).toBe("已处理 1");
  expect($('[role="region"]:not([hidden]) article')).toHaveLength(2);
  expect($('input[name="cash"]').first().attr("value")).toBe("");
  expect($('input[name="cash"]').last().attr("value")).toBe("2.4");
  expect($('form button[type="submit"]')).toHaveLength(2);
  expect($('form button[type="button"]')).toHaveLength(2);
});

it("金额隐藏时，原计划、上限、当前记账和实际扣款输入框均不暴露数值", () => {
  state.visible = false;
  const $ = render([review(1, { outcome: "pending", planned: 852.76, cap: 52.51, cash: 31.21 })]);
  expect($('[aria-label="金额已隐藏"]')).toHaveLength(3);
  expect($('[role="dialog"]').html()).not.toMatch(/852\.76|52\.51|31\.21/);
  expect($('[name="cash"]').attr("value")).toBe("");
});

it("没有记录时隐藏入口", () => {
  expect(render([])("body").text()).toBe("");
});
