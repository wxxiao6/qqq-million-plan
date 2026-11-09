import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "u1", email: "u@example.com" } as { id: string; email: string } | null,
  positions: [] as never[], plans: [] as never[], records: [] as never[],
  readD1: vi.fn(), getDb: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: vi.fn(async () => mocks.user) }));
vi.mock("@/server/db", () => ({ getDb: mocks.getDb }));
vi.mock("@/server/funds/personal", () => ({ HOLDING_FUNDS_SQL: "funds" }));
vi.mock("@/server/ledger", () => ({ listPositionDetails: () => mocks.positions, listNasdaqHoldingManagers: () => ({}) }));
vi.mock("@/server/dca", () => ({ getDcaBoard: () => ({ plans: mocks.plans }), listDcaExecutionHistory: () => mocks.records }));
vi.mock("@/server/holdings/read-d1", () => ({ readHoldingsManagementD1: mocks.readD1 }));
vi.mock("@/server/dca/read-d1", () => ({}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: {} } }) }));
vi.mock("@/components/overview-dashboard", () => ({ OverviewDashboard: ({ data }: { data: { planCount: number } }) => <div>总览已就绪 · {data.planCount} 项定投</div> }));

import HomePage from "./page";
import { getCurrentUser } from "@/server/auth/context";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user = { id: "u1", email: "u@example.com" };
  mocks.positions = [];
  mocks.plans = [];
  mocks.records = [];
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  mocks.getDb.mockReturnValue({ prepare: () => ({ all: () => [] }) });
});
afterEach(() => vi.unstubAllEnvs());

describe("总览页", () => {
  it("要求登录后才读取个人账本并展示总览", async () => {
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain("总览已就绪 · 0 项定投");
    expect(mocks.getDb).toHaveBeenCalledOnce();
  });

  it("访客跳转到登录页并保留总览目的地，不读取个人数据", async () => {
    mocks.user = null;
    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2F");
    expect(vi.mocked(getCurrentUser)).toHaveBeenCalledOnce();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });

  it("Cloudflare 路径通过 D1 读取同一份个人汇总数据", async () => {
    vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
    mocks.readD1.mockResolvedValue({ positions: [], names: {}, managers: {}, qdiiFunds: {}, fundCategories: {}, plans: [], records: [] });
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain("总览已就绪");
    expect(mocks.readD1).toHaveBeenCalledOnce();
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
});
