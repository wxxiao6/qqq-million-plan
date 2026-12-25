import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { listNasdaqFunds } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { isolatedLedger } from "@/test/isolated-ledger";
import QuotaPage from "./page";

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/server/auth/context", () => ({ getCurrentUser: async () => null }));
vi.mock("@/server/funds/catalog-runtime", () => ({ listNasdaqFundsForRuntime: vi.fn() }));
vi.mock("@/server/funds/database", () => ({ fundDatabase: async () => ({}) }));
vi.mock("@/server/funds/quota-impact", () => ({ readQuotaImpactRules: async () => ({}) }));
vi.mock("@/server/jobs/quota-status", () => ({
  readQuotaDailyStatus: async () => ({ date: "2026-11-25", state: "uploaded", accepted: 3, expected: 3 }),
}));

const fixture = isolatedLedger();

afterEach(() => vi.unstubAllEnvs());

it("shows the timestamped public snapshot when production D1 has exhausted its daily reads", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  vi.mocked(listNasdaqFundsForRuntime).mockRejectedValueOnce(new Error(
    "D1_ERROR: Your account has exceeded D1's free tier daily row read limit.",
  ));
  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ q: "019524" }) }));
  expect(markup).toContain("当前为只读模式");
  expect(markup).toContain("快照日期");
  expect(markup).toContain("5 CNY/日");
  expect(markup).not.toContain("019525");
  expect(markup).not.toContain("新增定投");
});

it("does not hide unrelated database errors behind the snapshot", async () => {
  vi.stubEnv("CLOUDFLARE_RUNTIME", "1");
  vi.mocked(listNasdaqFundsForRuntime).mockRejectedValueOnce(new Error("D1_ERROR: no such table"));
  await expect(QuotaPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("no such table");
});

it("displays the next calendar day for each quota table without shifting the stored NAV date", async () => {
  const codes = ["016452", "000055", "513100"];
  const insertNav = fixture.db.prepare(`INSERT INTO fund_nav_history(code,nav_date,nav,source,source_url,fetched_at)
    VALUES (?,'2026-11-23',2.15,'test','https://example.test/nav','2026-11-24T01:00:00Z')`);
  for (const code of codes) insertNav.run(code);
  const readRows = () => listNasdaqFunds(fixture.db).filter(({ code }) => codes.includes(code));
  vi.mocked(listNasdaqFundsForRuntime).mockResolvedValueOnce(readRows());

  const markup = renderToStaticMarkup(await QuotaPage({ searchParams: Promise.resolve({ type: "all" }) }));
  expect(markup).toContain("净值展示日");
  expect(markup.match(/<time dateTime="2026-11-24">2026-11-24<\/time>/g)).toHaveLength(3);
  expect(markup).not.toContain("2026-11-23");
  expect(readRows().map(({ navDate }) => navDate)).toEqual(codes.map(() => "2026-11-23"));
});
