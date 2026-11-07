import { describe, expect, it } from "vitest";
import { isDcaShareSelectable } from "@/lib/dca";
import type { CatalogRow } from "./catalog";
import { effectiveQuotaCells } from "./effective-quotes";
import { buildDcaCandidates } from "../dca";

describe("定投页面有效额度", () => {
  it("当前额度保留，旧日期、缺少证据日期的额度显示为过期且不可投", () => {
    const today = "2026-11-08";
    const catalog = [{
      code: "A", shareClass: "A", directStatus: "verified", agencyStatus: "verified",
      directTradeStatus: "limited", agencyTradeStatus: "paused", directDailyLimit: 100, agencyDailyLimit: null,
      directQuoteObservedAt: "2026-11-08T01:00:00.000Z", directQuoteEffectiveOn: today,
      agencyQuoteObservedAt: "2026-11-08T01:00:00.000Z", agencyQuoteEffectiveOn: "2026-11-07",
      directQuoteUpdatedAt: "2026-11-08T01:00:00.000Z", agencyQuoteUpdatedAt: "2026-11-08T01:00:00.000Z",
      directQuoteSourceUrl: "https://example.test/a", agencyQuoteSourceUrl: "https://example.test/a",
      directLimitScope: null, agencyLimitScope: null, agencyScopeSourceUrl: null,
    }] as unknown as CatalogRow[];
    expect(effectiveQuotaCells(catalog, today)).toMatchObject([
      { channel_kind: "direct", status: "limited", daily_limit: 100, stale: false },
      { channel_kind: "agency", status: "paused", daily_limit: null, stale: true },
    ]);
    catalog[0].directQuoteObservedAt = null;
    const cells = effectiveQuotaCells(catalog, today);
    expect(cells[0]).toMatchObject({ status: "limited", daily_limit: null, stale: true });
    const candidates = buildDcaCandidates([{ symbol: "A", share_class: "A", name: "基金 A", currency: "CNY", market_type: "otc" }], cells);
    expect(candidates[0].directStatus).toBe("stale");
    expect(isDcaShareSelectable(candidates[0], "direct")).toBe(false);
    expect(candidates[0].agencyStatus).toBe("stale");
    expect(isDcaShareSelectable(candidates[0], "agency")).toBe(false);
  });
});
