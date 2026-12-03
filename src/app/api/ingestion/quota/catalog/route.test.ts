import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { GET } from "./route";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaDailyStatus } from "@/server/jobs/quota-status";

const directory = mkdtempSync(path.join(os.tmpdir(), "quota-catalog-"));
vi.stubEnv("P0_TEST_DB", path.join(directory, "test.sqlite"));
vi.stubEnv("QUOTA_SOURCE_HOSTS", "pdf.dfcfw.com,www.sse.com.cn");
afterAll(() => { vi.unstubAllEnvs(); rmSync(directory, { recursive: true, force: true }); });

const endpoint = "https://example.test/api/ingestion/quota/catalog";
type Catalog = {
  funds: Array<{ fundCode: string; theme: string; venue: string; currency: string; channels: string[] }>;
  fundCount: number;
  channelCount: number;
  allowedSourceHosts: string[];
};

it("returns Nasdaq shares by default and every audited channel for the full collection", async () => {
  const nasdaq = await (await GET(new Request(endpoint))).json() as Catalog;
  const all = await (await GET(new Request(endpoint + "?scope=all"))).json() as Catalog;
  expect(nasdaq.fundCount).toBeGreaterThan(0);
  expect(nasdaq.funds).toEqual(all.funds.filter((fund) => fund.theme.startsWith("nasdaq_")));
  expect(all.fundCount).toBeGreaterThan(nasdaq.fundCount);
  expect(all.fundCount).toBe(all.funds.length);
  expect(all.allowedSourceHosts).toEqual(["pdf.dfcfw.com", "www.sse.com.cn"]);
  expect(all.channelCount).toBe((await readQuotaDailyStatus(await fundDatabase())).expected);
  for (const fund of all.funds) {
    expect(fund.channels).toEqual(fund.venue === "exchange" ? ["exchange"] : ["direct", "agency"]);
    expect(fund.fundCode).toMatch(/^\d{6}$/);
    expect(["CNY", "USD"]).toContain(fund.currency);
  }
  expect((await GET(new Request(endpoint + "?scope=invalid"))).status).toBe(400);
});
