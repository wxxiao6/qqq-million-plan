import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { groupNasdaqHoldings } from "@/lib/holdings-dashboard";
import type { PositionDetail } from "@/server/ledger";
import { HoldingCategories } from "./holding-categories";

const state = vi.hoisted(() => ({ visible: true }));
vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => state.visible }));

it("选中类别后保留组合占比和其他类别，隐藏时移除数字和仓位条", () => {
  const lot = { id: 1, symbol: "016452", account: "jd", exposure: "nasdaq", status: "settled", cost: 100,
    marketValue: 150, shares: 10, today: null, nav: 15, navAsOf: "2026-12-11" } as PositionDetail;
  const groups = groupNasdaqHoldings([lot, { ...lot, id: 2, symbol: "008986", marketValue: 50 }], { "008986": "广发上海金" });
  const render = () => renderToStaticMarkup(<HoldingCategories groups={groups} scope="gold" narrowed={false}
    onChange={() => {}} onReset={() => {}} />);
  const html = render();
  expect(html).toContain('data-category="gold" data-selected="true"');
  expect(html).toContain("75.0%");
  expect(html).toContain("25.0%");
  expect(html).toContain("-¥50.00");
  state.visible = false;
  const hidden = render();
  expect(hidden).toContain("黄金基金");
  expect(hidden).not.toMatch(/¥|%|width:|50\.00/);
});

it("搜索或平台仍在筛选时不把全部类别标为已选", () => {
  const render = (narrowed: boolean) => renderToStaticMarkup(<HoldingCategories groups={[]} scope="all" narrowed={narrowed}
    onChange={() => {}} onReset={() => {}} />);
  expect(render(true)).toContain('aria-pressed="false"');
  expect(render(true)).toContain("恢复全部持仓");
  expect(render(false)).toContain('aria-pressed="true"');
});
