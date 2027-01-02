import Database from "better-sqlite3";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoricalQuota } from "@/components/quota/quota-history";
import { matchFundQuery } from "@/lib/fund-search";
import { estimatePurchasableQuota } from "@/lib/nasdaq-quota-summary";
import { localFundDatabase } from "./database";
import type { CatalogRow } from "./catalog";
import { HISTORY_SQL, readQuotaHistory, type QuotaHistory } from "./quota-history";

const day = "2026-12-31";
const holiday = "2027-01-03";
const catalog = ["019441", "019442", "000055", "999999"].map((code, index) => ({
  code, name: "样例指数", manager: index < 2 ? "万家基金管理有限公司" : "另一家基金",
  observedOn: index === 3 ? "2027-01-02" : "2026-09-24", shareClass: index === 1 ? "C" : "A",
  venue: "otc", currency: index === 2 ? "USD" : "CNY", agencyVerifiedOn: day, directVerifiedOn: day,
  agencyTradeStatus: "limited", agencyDailyLimit: 999,
})) as CatalogRow[];

function setup() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE app_kv(key TEXT PRIMARY KEY);
    CREATE TABLE quota_collection_runs (run_id TEXT PRIMARY KEY,biz_date TEXT,expected_count INTEGER);
    CREATE INDEX idx_quota_collection_day ON quota_collection_runs(biz_date);
    CREATE TABLE quota_ingestion_runs (idempotency_key TEXT UNIQUE,collection_run_id TEXT,status TEXT,observed_at TEXT,accepted_count INTEGER);
    CREATE INDEX idx_quota_ingestion_collection ON quota_ingestion_runs(collection_run_id,status);
    CREATE TABLE quota_observations (id INTEGER PRIMARY KEY,idempotency_key TEXT,code TEXT,share_class TEXT,currency TEXT,
      channel_kind TEXT,status TEXT,daily_limit REAL,quota_scope TEXT,source_url TEXT,observed_at TEXT,effective_on TEXT,
      UNIQUE(idempotency_key,code,share_class,channel_kind));
    INSERT INTO quota_collection_runs VALUES ('batch','2026-12-31',6);
    INSERT INTO quota_ingestion_runs VALUES ('ok','batch','accepted','2026-12-30T22:00:00Z',6),
      ('retry','batch','accepted','2026-12-31T04:00:00Z',1),
      ('late','batch','accepted','2027-01-01T01:00:00Z',1),
      ('rejected','batch','rejected','2026-12-31T04:00:00Z',1);
  `);
  function add(index: number, channel = "agency", limit: number | null = 100, key = "ok", effectiveOn = day,
    source = "https://example.test/quota", observedAt = "2026-12-30T22:00:00Z") {
    const row = catalog[index];
    db.prepare(`INSERT INTO quota_observations VALUES (NULL,?,?,?,?,?,?,?,?,?,?,?)`).run(
      key, row.code, row.shareClass, row.currency, channel, limit === null ? "paused" : "limited", limit, "A+C", source, observedAt, effectiveOn);
  }
  const read = () => readQuotaHistory(localFundDatabase(db), catalog, holiday);
  return { db, add, read };
}

const html = (history: QuotaHistory, currency: "CNY" | "USD" = "CNY") =>
  renderToStaticMarkup(<HistoricalQuota history={history} scope="指定范围" currency={currency} />);

describe("closed-day reference", () => {
  it("uses receipt-indexed reads only and preserves the previous expected day even if it has no receipt", async () => {
    const { db, add, read } = setup();
    const details = db.prepare("EXPLAIN QUERY PLAN " + HISTORY_SQL).all(day,day,day) as { detail: string }[];
    expect(details.map(row => row.detail).join("\n")).toMatch(/SEARCH o USING INDEX .*idempotency_key/);
    add(0);
    db.exec("INSERT INTO app_kv VALUES ('us-market-closed:2026-12-31')");
    const history = await read();
    expect(history).toMatchObject({ day: "2026-12-30", receipt: false });
    expect(html(history)).toContain("未找到该日有效回执");
    expect(html(history)).not.toMatch(/¥|999/);
    db.close();
  });

  it("counts shares and deduplicates pools, keeping both sales totals and currencies separate", async () => {
    const { db, add, read } = setup();
    for (const i of [0,1,2]) { add(i); add(i, "direct"); }
    add(1, "agency", 100, "retry");
    const history = await read();
    expect(history).toMatchObject({ day, receipt: true, catalogMatches: true });
    expect(history.rows).toHaveLength(3);
    expect(html(history)).toContain("2/2 只份额");
    expect(html(history).match(/¥100.00/g)).toHaveLength(3);
    expect(html(history, "USD")).toContain("US$100.00");
    expect(html(history)).not.toMatch(/部分核实|999|渠道数|US\$|<input/);
    expect(html(history, "USD")).not.toMatch(/¥|<input/);
    expect(catalog[0].agencyDailyLimit).toBe(999);
    db.close();
  });

  it("keeps pauses, partial coverage, post-dated eligibility and future or invalid receipts distinct", async () => {
    const { db, add, read } = setup();
    add(0); add(1,"agency",null); add(0,"direct",150,"ok","2027-01-05");
    add(0,"direct",300,"late"); add(0,"direct",400,"rejected");
    add(1,"direct",500,"ok",day,"javascript:void(0)");
    add(2,"agency",600,"ok",day,undefined,"2026-12-31T16:02:00Z");
    const history = await read();
    expect(history.rows[1].agencyTradeStatus).toBe("paused");
    expect(html(history)).toContain("部分核实");
    expect(html(history)).toContain("2/2 只份额");
    expect(html(history)).toContain("¥100.00");
    expect(html(history, "USD")).toContain("历史额度未知");
    const changed = await readQuotaHistory(localFundDatabase(db), catalog.map(row => ({ ...row, agencyVerifiedOn: holiday })), holiday);
    expect(html(changed)).not.toContain("¥");
    db.close();
  });

  it("resolves conflicts before search and accepts only a real manager, normalized company or exact code", async () => {
    const { db, add, read } = setup();
    add(0); add(1, "agency", 50);
    const history = await read();
    const find = (q: string) => history.rows.filter(row => matchFundQuery(q)({ ...row, symbol: row.code }));
    for (const q of ["万家基金管理有限公司", "万家基金", "万家"]) {
      expect(find(q).map(row => row.code)).toEqual(["019441","019442"]);
    }
    expect(find("万家基金 c").map(row => row.code)).toEqual(["019442"]);
    expect(find("019441").map(row => row.code)).toEqual(["019441"]);
    expect(find("支付宝")).toHaveLength(0);
    expect(estimatePurchasableQuota(find("019441")).total).toBe(0);
    db.close();
  });
});
