import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const data = vi.hoisted(() => ({
  db: {},
  aside: null as unknown,
  title: null as string | null,
  lead: null as string | null,
  board: { plans: [{ id: 7, status: "active", nextDebitDate: "2026-11-02" }], candidates: [], emptyUniverse: false },
  records: [{ id: 42, planId: 7, status: "pending" }],
  managers: { "008971": "大成基金" },
}));

vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
vi.mock("@/components/dca/dca-dashboard", () => ({ DcaDashboard: vi.fn(() => null) }));
vi.mock("@/components/holdings/dca-forms", () => ({ DcaPlanForm: vi.fn(() => null) }));
vi.mock("@/components/region", () => ({ PageHeader: (props: { title: string; aside?: unknown; lead?: string }) => { data.aside = props.aside ?? null; data.title = props.title; data.lead = props.lead ?? null; return null; } }));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: vi.fn(async () => ({ id: "test-user" })) }));
vi.mock("@/server/dca", () => ({ getDcaBoard: vi.fn(() => data.board), listDcaExecutionHistory: vi.fn(() => data.records) }));
vi.mock("@/server/ledger", () => ({ listNasdaqHoldingManagers: vi.fn(() => data.managers) }));
vi.mock("@/server/dca/read-d1", () => ({ readDcaDashboardD1: vi.fn(async () => ({ ...data, records: data.records })) }));
vi.mock("@/server/dca/monthly-budget", () => ({ readDcaMonthlyBudget: vi.fn(async () => 5000) }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: data.db } }) }));
vi.mock("@/server/ledger/recent-pending", () => ({ reconcileDueDcaPlans: vi.fn(() => { throw new Error("Page must not book transactions"); }) }));
vi.mock("@/server/ledger/reconcile-d1", () => ({ reconcileDueDcaPlansD1: vi.fn(() => { throw new Error("Page must not book transactions"); }) }));

import DcaPage from "./page";
import { DcaDashboard } from "@/components/dca/dca-dashboard";
import { getCurrentUser } from "@/server/auth/context";
import { getDcaBoard } from "@/server/dca";
import { readDcaDashboardD1 } from "@/server/dca/read-d1";
import { reconcileDueDcaPlans } from "@/server/ledger/recent-pending";
import { reconcileDueDcaPlansD1 } from "@/server/ledger/reconcile-d1";

beforeEach(() => {
  vi.clearAllMocks();
  data.lead = null;
  data.title = null;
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
      plans: data.board.plans, records: data.records, managers: data.managers, syncErrors: [], monthlyBudget: 5000,
    });
  }
  expect(runtime === "1" ? readDcaDashboardD1 : getDcaBoard).toHaveBeenCalledTimes(2);
  expect(runtime === "1" ? getDcaBoard : readDcaDashboardD1).not.toHaveBeenCalled();
  expect(reconcileDueDcaPlans).not.toHaveBeenCalled();
  expect(reconcileDueDcaPlansD1).not.toHaveBeenCalled();
});

it("explains that DCA entries are estimates and actual platform flows can be reconciled in batches", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({}) }));
  expect(data.title).toBe("我的定投");
  expect(data.lead).toBe("系统按计划生成投入估算；实际扣款以购买平台流水为准，可批量核对。");
});

it("opens the requested fund and account filter from the quota radar", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({ symbol: "012920", channel: "agency", account: "other" }) }));
  expect(vi.mocked(DcaDashboard).mock.lastCall?.[0]).toMatchObject({
    initialSymbol: "012920", initialChannel: "agency", initialAccount: "other",
  });
  expect(data.aside).toMatchObject({ props: {
    defaultSymbol: "012920", defaultChannelKind: "agency", defaultAccount: "other",
  } });
});

it("restores a selected plan status from a copied URL", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({ symbol: "012920", channel: "agency", account: "jd", status: "paused" }) }));
  expect(vi.mocked(DcaDashboard).mock.lastCall?.[0]).toMatchObject({
    initialSymbol: "012920", initialChannel: "agency", initialAccount: "jd", initialStatus: "paused",
  });
});

it("restores the other-platform account filter from a copied URL", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({ channel: "agency", account: "other" }) }));
  expect(vi.mocked(DcaDashboard).mock.lastCall?.[0]).toMatchObject({
    initialChannel: "agency", initialAccount: "other",
  });
});

it("restores a direct-sale detail filter from the URL", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  renderToStaticMarkup(await DcaPage({ searchParams: Promise.resolve({ channel: "direct", detail: "大成基金" }) }));
  expect(vi.mocked(DcaDashboard).mock.lastCall?.[0]).toMatchObject({ initialChannel: "direct", initialDetail: "大成基金" });
});

it.each(["0", "1"])("anonymous page requests redirect without reading the ledger (runtime %s)", async (runtime) => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", runtime);
  vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
  await expect(DcaPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fdca");
  expect(getDcaBoard).not.toHaveBeenCalled();
  expect(readDcaDashboardD1).not.toHaveBeenCalled();
});
