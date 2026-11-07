import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HoldingsExplorer } from "./holdings-explorer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/holdings/holdings-forms", () => ({ DeletePositionButton: () => null, PositionForm: () => null }));
vi.mock("./pending-holdings-dialog", () => ({ PendingHoldingsDialog: () => null }));
vi.mock("./refresh-fund-nav", () => ({ RefreshFundNav: () => null }));

describe("持仓总览隐私", () => {
  it("金额隐藏时不显示收益率", () => {
    const html = renderToStaticMarkup(<HoldingsExplorer positions={[]} names={{}} managers={{}} qdiiFunds={{}} today="2026-11-08" />);
    expect(html).toContain("收益率已隐藏");
    expect(html).not.toContain("收益率 +");
  });
});
