import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { listNasdaqFunds } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { isolatedLedger } from "@/test/isolated-ledger";
import QuotaPage from "./page";

vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: async () => null }));
vi.mock("@/server/funds/catalog-runtime", () => ({ listNasdaqFundsForRuntime: vi.fn() }));
vi.mock("@/server/funds/database", () => ({ fundDatabase: async () => ({}) }));
vi.mock("@/server/funds/quota-impact", () => ({ readQuotaImpactRules: async () => ({}) }));
vi.mock("@/server/jobs/quota-status", () => ({
  readQuotaDailyStatus: async () => ({ date: "2026-12-04", state: "partial", accepted: 1, expected: 2 }),
}));

const fixture = isolatedLedger();
it.each(["direct", "agency"] as const)("shows the current official limit while %s availability is unverified", async (channel) => {
  const fund = listNasdaqFunds(fixture.db).find(({ code }) => code === "021778")!;
  for (const [source, observedAt, expected] of [
    ["announcement_pdf", "2026-12-04T02:34:00Z", "公告限额 ¥200"],
    ["announcement_pdf", "2026-12-03T02:34:00Z", "额度待核实"],
    ["api", "2026-12-04T02:34:00Z", "额度待核实"],
  ]) {
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([{ ...fund,
      [`${channel}Status`]: "unverified", [`${channel}TradeStatus`]: "limited",
      [`${channel}DailyLimit`]: 200, [`${channel}QuoteObservedAt`]: observedAt,
      [`${channel}QuoteEffectiveOn`]: "2026-12-04", [`${channel}QuoteSourceType`]: source,
      [`${channel}QuoteSourceUrl`]: "https://www.gffunds.com.cn/notice.pdf",
    }]);
    const $ = load(renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ channel }) })));
    const text = $("tr").filter((_, el) => $(el).text().includes("021778")).first().text();
    expect(text).toContain(expected);
    expect(text.includes("销售渠道待核实")).toBe(expected.includes("200"));
    expect(text).not.toContain("新增定投");
  }
});
