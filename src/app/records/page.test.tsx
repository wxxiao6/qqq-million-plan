import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: { id: "owner", email: "owner@example.com" } as { id: string; email: string } | null, positions: [] as unknown[], readD1: vi.fn(), getDb: vi.fn(), importBatchesD1: vi.fn(async () => []) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); } }));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: vi.fn(async () => state.user) }));
vi.mock("@/server/db", () => ({ getDb: state.getDb }));
vi.mock("@/server/funds/personal", () => ({ HOLDING_FUNDS_SQL: "funds" }));
vi.mock("@/server/ledger", () => ({ listPositionDetails: () => state.positions, listNasdaqHoldingManagers: () => ({}) }));
vi.mock("@/server/holdings/read-d1", () => ({ readHoldingsManagementD1: state.readD1 }));
vi.mock("@/server/ledger/import-batches", () => ({ listDcaImportBatches: () => [], listDcaImportBatchesD1: state.importBatchesD1 }));
vi.mock("@/components/investment-records", () => ({ InvestmentRecords: ({ positions }: { positions: unknown[] }) => <div>读取到 {positions.length} 条记录</div> }));
vi.mock("@/components/region", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: { prepare: () => ({ bind: () => ({}) }), batch: async () => [{ results: [] }] } } }) }));

import RecordsPage from "./page";
import { getCurrentUser } from "@/server/auth/context";

beforeEach(() => {
  vi.clearAllMocks();
  state.user = { id: "owner", email: "owner@example.com" };
  state.positions = [{ id: 1 }];
  vi.stubEnv("CLOUDFLARE_RUNTIME", "0");
  state.getDb.mockReturnValue({ prepare: (sql: string) => ({ all: () => sql === "funds" ? [{ code: "016452", name: "南方纳指" }] : [] }) });
});
afterEach(() => vi.unstubAllEnvs());

describe("投资记录路由", () => {
  it("登录用户读取账本并展示记录入口", async () => {
    expect(renderToStaticMarkup(await RecordsPage())).toContain("投资记录");
    expect(state.getDb).toHaveBeenCalledOnce();
  });
  it("访客跳转登录并保留投资记录目的地，不读取个人账本", async () => {
    state.user = null;
    await expect(RecordsPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Frecords");
    expect(vi.mocked(getCurrentUser)).toHaveBeenCalledOnce();
    expect(state.getDb).not.toHaveBeenCalled();
  });
  it("Cloudflare 路径通过 D1 读持仓与交易记录", async () => {
    vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
    state.readD1.mockResolvedValue({ positions: [{ id: 2 }], names: {}, pendingNames: {}, managers: {} });
    expect(renderToStaticMarkup(await RecordsPage())).toContain("读取到 1 条记录");
    expect(state.readD1).toHaveBeenCalledOnce();
    expect(state.readD1).toHaveBeenCalledWith(expect.any(Object), "owner", false);
    expect(state.importBatchesD1).toHaveBeenCalledOnce();
    expect(state.getDb).not.toHaveBeenCalled();
  });
});
