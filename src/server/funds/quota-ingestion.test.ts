import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const tmp = mkdtempSync(path.join(os.tmpdir(), "quota-ingestion-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "ledger.sqlite"));
vi.stubEnv("QUOTA_INGEST_TOKEN", "test-token");

afterEach(() => { vi.resetModules(); });

describe("额度上报", () => {
  it("校验后写入历史和当前值，并支持幂等重放", async () => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    const payload = {
      schemaVersion: 1 as const,
      observedAt: "2026-10-28T02:00:00.000Z",
      sourceProvider: "test-bot",
      items: [{ fundCode: "016452", shareClass: "A", channel: "direct" as const, status: "limited" as const, dailyLimit: 1_000_000, currency: "CNY" as const, effectiveOn: "2026-10-28", sourceUrl: "https://fund.eastmoney.com/016452.html", sourceType: "official_page" as const }],
    };
    const first = ingestQuotaPayload(getDb(), payload, "run-1");
    const second = ingestQuotaPayload(getDb(), payload, "run-1");
    expect(first).toMatchObject({ reused: false, accepted: 1 });
    expect(second).toMatchObject({ reused: true, accepted: 1 });
    expect(getDb().prepare("SELECT status,daily_limit,source_type FROM quota_current WHERE code='016452' AND channel_kind='direct'").get()).toEqual({ status: "limited", daily_limit: 1_000_000, source_type: "official_page" });
    expect(getDb().prepare("SELECT COUNT(*) AS count FROM quota_observations WHERE code='016452'").get()).toEqual({ count: 1 });
  });

  it("继续拒绝目录外基金和暂停状态的非空额度", async () => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload, QuotaIngestionError } = await import("./quota-ingestion");
    expect(() => ingestQuotaPayload(getDb(), { schemaVersion: 1, observedAt: "2026-10-28T02:00:00Z", sourceProvider: "test", items: [{ fundCode: "999999", shareClass: "A", channel: "agency", status: "paused", dailyLimit: 10, currency: "CNY", effectiveOn: "2026-10-28", sourceUrl: "https://evil.example/item" }] }, "run-bad")).toThrowError(QuotaIngestionError);
    expect(getDb().prepare("SELECT status FROM quota_ingestion_runs WHERE idempotency_key='run-bad'").get()).toEqual({ status: "rejected" });
  });

  it("将场内额度写入独立快照，不混入场外额度 projection", async () => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    const result = ingestQuotaPayload(getDb(), {
      schemaVersion: 1,
      observedAt: "2026-10-29T14:30:00Z",
      sourceProvider: "ai-quota-agent",
      items: [{ fundCode: "159941", shareClass: "A", channel: "exchange", status: "open", dailyLimit: null, currency: "CNY", effectiveOn: "2026-10-29", sourceUrl: "https://fund.eastmoney.com/159941.html", sourceType: "official_page" }],
    }, "exchange-run-1");
    expect(result).toMatchObject({ reused: false, accepted: 1 });
    expect(getDb().prepare("SELECT status,daily_limit,source_type FROM quota_exchange_current WHERE code='159941' AND share_class='A'").get()).toEqual({ status: "open", daily_limit: null, source_type: "official_page" });
    expect(getDb().prepare("SELECT COUNT(*) AS count FROM quota_current WHERE code='159941'").get()).toEqual({ count: 0 });
  });

  it("保存公告 PDF 证据及定位信息", async () => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    ingestQuotaPayload(getDb(), {
      schemaVersion: 1,
      observedAt: "2026-10-29T05:00:00Z",
      sourceProvider: "ai-quota-agent",
      items: [{
        fundCode: "016452", shareClass: "A", channel: "direct", status: "limited", dailyLimit: 10, currency: "CNY", effectiveOn: "2026-10-29",
        sourceUrl: "https://fund.eastmoney.com/evidence/016452.pdf",
        sourceType: "announcement_pdf", sourcePublishedAt: "2026-10-28T08:00:00Z", evidenceLocator: "第2页：申购限额", sourceHash: "a".repeat(64),
      }],
    }, "pdf-evidence-run");
    expect(getDb().prepare("SELECT source_url,source_type,source_published_at,evidence_locator,source_hash FROM quota_current WHERE code='016452' AND channel_kind='direct'").get()).toEqual({
      source_url: "https://fund.eastmoney.com/evidence/016452.pdf",
      source_type: "announcement_pdf",
      source_published_at: "2026-10-28T08:00:00Z",
      evidence_locator: "第2页：申购限额",
      source_hash: "a".repeat(64),
    });
  });

  it.each([
    "https://www.wjasset.com/upload/pdf/notice.pdf",
    "https://st.gtfund.com/report/2026/12/notice.pdf",
    "http://other.example/notice.pdf",
    "公告归档：第2页",
  ])("不再根据域名、协议或网址格式限制公告来源：%s", async (sourceUrl) => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    const key = `source-unrestricted:${sourceUrl}`;
    expect(ingestQuotaPayload(getDb(), {
      schemaVersion: 1, observedAt: "2026-12-14T02:00:00Z", sourceProvider: "test",
      items: [{
        fundCode: "016452", shareClass: "A", channel: "direct", status: "limited", dailyLimit: 10,
        currency: "CNY", effectiveOn: "2026-12-14", sourceUrl, sourceType: "announcement_pdf",
        evidenceLocator: "第2页：申购限额", sourceHash: "a".repeat(64),
      }],
    }, key)).toMatchObject({ accepted: 1, rejected: 0 });
    expect(getDb().prepare("SELECT source_url,source_hash FROM quota_observations WHERE idempotency_key=?").get(key))
      .toEqual({ source_url: sourceUrl, source_hash: "a".repeat(64) });
  });

  it.each([undefined, null, "", " ", 42])("继续拒绝缺失或无效的来源文本：%s", async (sourceUrl) => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    expect(() => ingestQuotaPayload(getDb(), {
      schemaVersion: 1, observedAt: "2026-12-14T02:00:00Z", sourceProvider: "test",
      items: [{
        fundCode: "016452", shareClass: "A", channel: "direct", status: "limited", dailyLimit: 10,
        currency: "CNY", effectiveOn: "2026-12-14", sourceUrl,
      }],
    }, `source-missing:${sourceUrl}`)).toThrow("额度数据校验失败");
  });

  it("继续将深交所暂停申购证据写入独立的场内快照", async () => {
    const { getDb } = await import("@/server/db");
    const { ingestQuotaPayload } = await import("./quota-ingestion");
    const sourceUrl = "https://reportdocs.static.szse.cn/files/text/ETFDown/pcf_159509_20261209.xml";
    expect(ingestQuotaPayload(getDb(), {
      schemaVersion: 1, observedAt: "2026-12-09T02:10:00.000Z", sourceProvider: "test-szse",
      items: [{
        fundCode: "159509", shareClass: "A", channel: "exchange", status: "paused", dailyLimit: null,
        currency: "CNY", effectiveOn: "2026-12-09", sourceType: "official_page", sourceUrl,
        evidenceLocator: "TradingDay=20261209; Creation=N", sourceHash: "a".repeat(64),
      }],
    }, "szse-pcf")).toMatchObject({ accepted: 1, rejected: 0 });
    expect(getDb().prepare("SELECT status,daily_limit,source_url FROM quota_exchange_current WHERE code='159509'").get())
      .toEqual({ status: "paused", daily_limit: null, source_url: sourceUrl });
    expect(getDb().prepare("SELECT COUNT(*) AS count FROM quota_current WHERE code='159509'").get()).toEqual({ count: 0 });
  });
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));
