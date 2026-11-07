import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OverviewDashboard } from "./overview-dashboard";
import type { ProductOverview } from "@/lib/product-overview";

const data = {
  holdings: { fundCount: 1, settledCount: 1, pendingCount: 0, cost: 100, marketValue: 160, holdingPnl: 60, today: 2, incomeDate: "2026-11-06", incomeFundCount: 1, datedIncomeFundCount: 1, pendingCash: 0, unvaluedCount: 0 },
  marketValue: 160, schedule: { daily: 20, monthly: 100, total: 80 }, nextSevenDays: 40,
  planCount: 1, activeCount: 1, fundCount: 1, platformCount: 1, flaggedCount: 0,
} as ProductOverview;

describe("总览隐私", () => {
  it("server-rendered totals stay masked until the browser preference loads", () => {
    const html = renderToStaticMarkup(<OverviewDashboard data={data} today="2026-11-06" plans={[]} managers={{}}/>);
    expect(html).toContain("金额已隐藏");
    expect(html).not.toContain("160.00");
    expect(html).not.toContain("100.00");
  });
});
