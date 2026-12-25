import { afterAll, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { quotaRule, currentQuotaRows, sumVerifiedQuota } from "@/lib/nasdaq-quota-summary";

const temp = mkdtempSync(path.join(os.tmpdir(), "quota-impact-"));
vi.stubEnv("P0_TEST_DB", path.join(temp, "impact.sqlite"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

it("sums an older rule verified today even when a future notice replaces the latest projection", async () => {
  const { getDb } = await import("../db");
  const { localFundDatabase } = await import("./database");
  const { ingestQuotaPayload } = await import("./quota-ingestion");
  const { listNasdaqFunds } = await import("./catalog");
  const { readQuotaImpactRules } = await import("./quota-impact");
  vi.stubEnv("QUOTA_SOURCE_HOSTS", "example.test");
  const db = getDb();
  db.prepare("DELETE FROM quota_current WHERE code='016452' AND channel_kind='agency'").run();
  const today = "2026-11-09";
  const alreadyEffective = "2026-07-09";
  const future = "2026-11-10";
  for (const [effectiveOn, hour, dailyLimit] of [[alreadyEffective, "01", 100], [future, "02", 10]] as const) {
    ingestQuotaPayload(db, { schemaVersion: 1, observedAt: `${today}T${hour}:00:00Z`, sourceProvider: "fixture",
      items: [{ fundCode: "016452", shareClass: "A", channel: "agency", status: "limited", dailyLimit,
        currency: "CNY", effectiveOn, sourceType: "announcement_pdf", sourceUrl: `https://example.test/${effectiveOn}.pdf` }] },
    `quota-impact-${hour}`);
  }
  expect(db.prepare("SELECT daily_limit FROM quota_current WHERE code='016452' AND channel_kind='agency'").pluck().get()).toBe(10);
  const funds = listNasdaqFunds(db).filter((fund) => fund.code === "016452");
  expect(quotaRule(funds[0], "agency", today)).toMatchObject({ current: true, limit: 100 });
  expect(sumVerifiedQuota(currentQuotaRows(funds, today), "agency").total).toBe(100);
  const rules = await readQuotaImpactRules(localFundDatabase(db), funds, today);
  expect(rules["016452:agency"]).toMatchObject([
    { kind: "daily", effectiveOn: today, limit: 100 },
    { kind: "announced", effectiveOn: future, limit: 10, sourceUrl: `https://example.test/${future}.pdf` },
  ]);
});
