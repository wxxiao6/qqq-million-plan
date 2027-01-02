import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
  db: {},
  board: { plans: [{ id: 7, status: "active", nextDebitDate: "2026-11-02", frequency: "daily", symbol: "008971", channelKind: "direct", account: "gf_direct", amount: 20 }], candidates: [], emptyUniverse: false },
  records: [{ id: 42, planId: 7, status: "pending" }],
  managers: { "008971": "大成基金" },
  fund: {
    code: "008971", shareClass: "C", venue: "otc", currency: "CNY",
    directStatus: "verified", directTradeStatus: "limited", directDailyLimit: 20,
    directQuoteObservedAt: "2026-11-03T01:00:00Z", directQuoteEffectiveOn: "2026-11-03",
    directQuoteSourceUrl: "https://example.test/synthetic-rule",
  },
}));

vi.mock("next/navigation", async original => ({
  ...await original<typeof import("next/navigation")>(), useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/dca/dca-dashboard", () => ({ DcaDashboard: vi.fn(() => null) }));
vi.mock("@/components/dca/bulk-plan-dialog", () => ({ BulkPlanDialog: vi.fn(() => null) }));
vi.mock("@/components/holdings/dca-forms", () => ({ DcaPlanForm: vi.fn(() => null) }));
vi.mock("@/components/region", () => ({ PageHeader: ({ aside }: { aside: React.ReactNode }) => aside }));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: vi.fn(async () => ({ id: "test-user" })) }));
vi.mock("@/server/dca", () => ({ getDcaBoard: vi.fn(() => data.board), listDcaExecutionHistory: vi.fn(() => data.records) }));
vi.mock("@/server/ledger", () => ({ listNasdaqHoldingManagers: vi.fn(() => data.managers) }));
vi.mock("@/server/dca/quota-review", () => ({ listQuotaReviews: vi.fn(async () => []) }));
vi.mock("@/server/funds/personal-quota", () => ({ readUpcomingQuotaOrders: vi.fn(async () => []) }));
vi.mock("@/server/funds/database", () => ({ fundDatabase: vi.fn(async () => data.db) }));
vi.mock("@/server/platforms/read", () => ({ loadNamedPlatforms: vi.fn(async () => []) }));
vi.mock("@/server/funds/quota-impact", () => ({ readQuotaImpactRules: vi.fn(async () => ({})) }));
vi.mock("@/server/funds/catalog-runtime", () => ({ listNasdaqFundsForRuntime: vi.fn(async () => [data.fund]) }));
vi.mock("@/server/dca/read-d1", () => ({ readDcaDashboardD1: vi.fn(async () => ({ ...data, records: data.records })) }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: data.db } }) }));
vi.mock("@/server/ledger/recent-pending", () => ({ reconcileDueDcaPlans: vi.fn(() => { throw new Error("Page must not book transactions"); }) }));
vi.mock("@/server/ledger/reconcile-d1", () => ({ reconcileDueDcaPlansD1: vi.fn(() => { throw new Error("Page must not book transactions"); }) }));

import DcaPage from "./page";
import { loadDcaPage } from "@/server/pages/dca";
import { DcaPlanForm } from "@/components/holdings/dca-forms";
import { readUpcomingQuotaOrders } from "@/server/funds/personal-quota";
import { fundDatabase } from "@/server/funds/database";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { DcaDashboard } from "@/components/dca/dca-dashboard";
import { getCurrentUser } from "@/server/auth/context";
import { getDcaBoard } from "@/server/dca";
import { readDcaDashboardD1 } from "@/server/dca/read-d1";
import { reconcileDueDcaPlans } from "@/server/ledger/recent-pending";
import { reconcileDueDcaPlansD1 } from "@/server/ledger/reconcile-d1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-03T04:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it.each(["0", "1"])("opening and revisiting an overdue plan reads data without auto-booking (runtime %s)", async (runtime) => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", runtime);
  for (const record of ["42", undefined]) {
    renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({ record }) }));
    expect(vi.mocked(DcaDashboard).mock.lastCall?.[0]).toMatchObject({
      requestedRecordId: record ? 42 : null,
      plans: data.board.plans, records: data.records, managers: data.managers,
    });
  }
  expect(runtime === "1" ? readDcaDashboardD1 : getDcaBoard).toHaveBeenCalledTimes(2);
  expect(runtime === "1" ? getDcaBoard : readDcaDashboardD1).not.toHaveBeenCalled();
  expect(readUpcomingQuotaOrders).toHaveBeenCalledWith(data.db, "test-user", "2026-11-03");
  expect(reconcileDueDcaPlans).not.toHaveBeenCalled();
  expect(reconcileDueDcaPlansD1).not.toHaveBeenCalled();
});

it.each(["0", "1"])("anonymous page requests redirect without reading the ledger (runtime %s)", async (runtime) => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", runtime);
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  await expect(DcaPage({ searchParams: Promise.resolve({ record: "42" }) })).rejects.toMatchObject({
    digest: expect.stringContaining("/login?next=%2Fdca%3Frecord%3D42"),
  });
  expect(getDcaBoard).not.toHaveBeenCalled();
  expect(readDcaDashboardD1).not.toHaveBeenCalled();
  expect(fundDatabase).not.toHaveBeenCalled();
  expect(readUpcomingQuotaOrders).not.toHaveBeenCalled();
});

it.each([
  ["pc", "week", "all"],
  ["pc", "today", "today"],
  ["mobile", "week", "week"],
] as const)("按站点处理日期旧链接 %s / %s，保留其余筛选", async (site, scope, expected) => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const page = await loadDcaPage(site, Promise.resolve({ scope, q: "大成", planChannel: "direct", planStatus: "active" }));
  expect(page.filters).toMatchObject({ scope: expected, query: "大成", channel: "direct", status: "active" });
});

it("preserves valid add-prefill and list filter query keys across login", async () => {
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  await expect(DcaPage({ searchParams: Promise.resolve({
    add: "1", symbol: "008971", channel: "direct", account: "gf_direct",
    planStatus: "active", planChannel: "agency", platform: "jd", scope: "today", next: "//example.test",
  }) })).rejects.toMatchObject({
    digest: expect.stringContaining(encodeURIComponent("/dca?add=1&symbol=008971&channel=direct&account=gf_direct&planStatus=active&planChannel=agency&platform=jd&scope=today")),
  });
});

it("opens only a current catalog share and channel; stale evidence leaves the form closed", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  const candidate = { symbol: "008971", shareClass: "C" as const, name: "大成", key: "008971:C", directStatus: "limited", directDailyLimit: 20, agencyStatus: null };
  const params = { add: "1", symbol: candidate.symbol, channel: "direct", account: "gf_direct" };
  for (const stale of [false, true]) {
    vi.mocked(getDcaBoard).mockReturnValueOnce({ ...data.board, candidates: [candidate] } as never);
    vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce([{ ...data.fund,
      directQuoteEffectiveOn: "2026-11-02", directQuoteObservedAt: stale ? "2026-11-02T01:00:00Z" : "2026-11-03T01:00:00Z",
    }] as never);
    const markup = renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve(params) }));
    expect(vi.mocked(DcaPlanForm).mock.lastCall?.[0].prefill).toEqual(stale ? undefined : { key: "008971:C", channel: "direct", account: "gf_direct" });
    expect(markup.includes("额度暂无法核实")).toBe(stale);
  }
});
