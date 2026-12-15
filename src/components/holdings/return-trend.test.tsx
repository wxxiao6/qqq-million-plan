import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { buildHoldingReturnHistory } from "@/lib/holding-return-history";
import { HoldingReturnTrend } from "./return-trend";

vi.mock("@/components/amount-visibility", () => ({ useAmountVisibility: () => true }));

it("plots the Nov 23 recovery under the Nov 24 income date while cumulative returns remain negative", () => {
  const symbol = "016452";
  const history = buildHoldingReturnHistory([{
    account: "jd", symbol, exposure: "nasdaq", status: "settled", shares: 100, cost: 1000,
    cashDebited: 1000, tDate: "2026-11-19", coveredOn: "2026-11-19", estimated: 0,
  }], [], [
    { symbol, date: "2026-11-19", nav: 10 },
    { symbol, date: "2026-11-20", nav: 9 },
    { symbol, date: "2026-11-23", nav: 9.4 },
  ], "2026-11-24");
  const markup = renderToStaticMarkup(<HoldingReturnTrend history={history} />);
  const pointHeights = [...markup.matchAll(/<circle[^>]* cy="([^"]+)"/g)].map(([, y]) => Number(y));

  expect(markup).toContain('dateTime="2026-11-24"');
  expect(markup).toContain("截至 2026-11-24");
  expect(markup).toContain(">2026-11-21</text>");
  expect(markup).toContain("-¥60.00");
  expect(pointHeights).toHaveLength(3);
  expect(pointHeights[2]).toBeLessThan(pointHeights[1]);
});
