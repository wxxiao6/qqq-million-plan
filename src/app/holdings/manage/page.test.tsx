import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as { id: string; email: string } | null, title: null as string | null }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: vi.fn(async () => state.user) }));
vi.mock("@/server/db", () => ({ getDb: vi.fn(() => { throw new Error("访客不能读取个人数据库"); }) }));
vi.mock("@/components/holdings/holdings-forms", () => ({ PositionForm: () => null }));
vi.mock("@/components/holdings/pending-forms", () => ({ PendingSubscriptionForm: () => null }));
vi.mock("@/components/holdings/holdings-explorer", () => ({ HoldingsExplorer: () => null }));
vi.mock("@/components/region", () => ({ PageHeader: (props: { title: string }) => { state.title = props.title; return null; } }));
vi.mock("@/server/holdings/read-d1", () => ({ readHoldingsManagementD1: vi.fn(async () => ({
  positions: [], names: {}, managers: {}, syncErrors: {}, qdiiFunds: {}, fundCategories: {}, pendingNames: {}, plans: [], performanceHistory: [],
})) }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: {} } }) }));

import HoldingsManagePage from "./page";
import { getDb } from "@/server/db";

afterEach(() => { state.user = null; state.title = null; vi.unstubAllEnvs(); vi.clearAllMocks(); vi.resetModules(); });

it("访客跳转登录并保留持仓页面目标，且不读取个人数据库", async () => {
  await expect(HoldingsManagePage({ searchParams: Promise.resolve({}) }))
    .rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fholdings%2Fmanage");
  expect(vi.mocked(getDb)).not.toHaveBeenCalled();
});

it("uses the investor-facing returns and holdings title after login", async () => {
  state.user = { id: "test-user", email: "user@example.com" };
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  renderToStaticMarkup(await HoldingsManagePage({ searchParams: Promise.resolve({}) }));
  expect(state.title).toBe("收益与持仓");
});
