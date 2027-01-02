import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { getDcaBoard } from "./index";
import { readCandidatesD1, readDcaDashboardD1 } from "./read-d1";
import { listNasdaqFunds, HISTORY_CATALOG_SQL, QUOTE_CATALOG_SQL, RADAR_CATALOG_SQL, type CatalogRow } from "../funds/catalog";
import { localFundDatabase } from "../funds/database";
import { readPersonalQuota } from "../funds/personal-quota";
import { readQuotaNotice } from "../jobs/quota-notice";
import { readHoldingsManagementD1 } from "../holdings/read-d1";
import { GET } from "@/app/api/quota/sellers/route";

const ledger = isolatedLedger();
const day = "2026-12-30";
const now = new Date(day + "T06:00:00Z");
const d1 = {
  prepare: (sql: string) => ledger.db.prepare(sql),
  batch: async (statements: unknown[]) => statements.map(stmt => ({ results: (stmt as { all(): unknown[] }).all() })),
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  for (const [id, amount] of [["owner", 10], ["other", 20]] as const) {
    ledger.db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member',?)").run(id,id,"fixture",day);
    ledger.db.prepare(`INSERT INTO dca_plans(user_id,symbol,share_class,channel_kind,account,amount,frequency,start_date,status,updated_at,cutoff_period)
      VALUES(?,'016452','A','agency','alipay',?,'daily',?,'active',?,'before_15')`).run(id,amount,day,day);
  }
});
afterEach(() => vi.useRealTimers());

it("limits view candidates, preserves holiday and same-day resumption semantics and isolates the holding picker", async () => {
  ledger.db.exec("INSERT INTO app_kv(key,value) VALUES('us-market-closed:2027-01-04','1')");
  const insert = (hour: number, status: string, date: string) => {
    const at = day + "T0" + hour + ":00:00Z";
    ledger.db.prepare(`INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at)
      VALUES(?,'fixture',?,'test',1,1,'accepted',?)`).run(at,at,at);
    ledger.db.prepare(`INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,currency,effective_on,observed_at,source_url,source_provider,created_at)
      VALUES(?,'016452','A','agency',?,'CNY',?,?,'https://example.test/source','fixture',?)`).run(at,status,date,at,at);
  };
  insert(1, "paused", day);
  insert(2, "open", day);
  insert(3, "paused", "2026-12-31");
  const full = getDcaBoard("owner");
  const view = await readDcaDashboardD1(d1, "owner", "view");
  expect(view.board.plans).toEqual(full.plans);
  expect(view.board.plans[0].schedule?.closedDays).toEqual(["2026-12-31", "2027-01-04"]);
  expect(view.board.candidates).toHaveLength(1);
  expect(view.board.candidates[0].closedDays?.agency).toEqual(full.plans[0].schedule?.closedDays);
  expect(await readCandidatesD1(d1)).toEqual(full.candidates);
  expect((await readDcaDashboardD1(d1, "owner", "add")).board).toEqual(full);
  for (const [id,amount] of [["owner",10],["other",20]] as const) {
    const picker = await readHoldingsManagementD1(d1,id);
    expect(picker.plans).toMatchObject([{ amount }]);
  }
  const db = localFundDatabase(ledger.db);
  expect(await readPersonalQuota(db,"owner",view.catalog,day,view.calendar)).toEqual(await readPersonalQuota(db,"owner",view.catalog,day));
  expect(await readQuotaNotice(db,"owner",now,view)).toEqual(await readQuotaNotice(db,"owner",now));
});

it("retains the full catalog's eligibility, prices, history dates and seller evidence in the reduced projections", async () => {
  const full = listNasdaqFunds(ledger.db);
  for (const sql of [QUOTE_CATALOG_SQL, RADAR_CATALOG_SQL, HISTORY_CATALOG_SQL]) {
    const rows = ledger.db.prepare(sql).all() as CatalogRow[];
    expect(rows).toHaveLength(full.length);
    rows.forEach(({ agencyEvidence, ...row }, i) => {
      expect(full[i]).toMatchObject(row);
      if (sql !== QUOTE_CATALOG_SQL) expect(agencyEvidence).toEqual(full[i].agencySellers.find(s => s.sourceUrl)?.sourceUrl ?? null);
    });
  }
  const sample = full.find(f => f.agencySellers.length)!;
  const url = "http://localhost/api/quota/sellers?code=";
  expect((await GET(new Request(url + "invalid"))).status).toBe(400);
  const result = await GET(new Request(url + sample.code));
  expect(await result.json()).toMatchObject({ count: sample.agencySellers.length, sellers: sample.agencySellers.slice(0,20).map(({ name }) => ({ name })) });
});

it("uses the partial notice index and the owned pause lookup on an upgraded ledger", async () => {
  const { readQuotaImpactRules } = await import("../funds/quota-impact");
  const db = localFundDatabase(ledger.db);
  const statements: string[] = [];
  const prepare = db.prepare.bind(db);
  db.prepare = sql => { statements.push(sql); return prepare(sql); };
  await readQuotaImpactRules(db, [], day);
  await readDcaDashboardD1({ ...d1, prepare(sql) { statements.push(sql); return d1.prepare(sql); } }, "owner", "radar");
  const plans = statements.map(sql => {
    const bindings = Array.from(sql.matchAll(/\?/g), () => day);
    return ledger.db.prepare("EXPLAIN QUERY PLAN " + sql).all(...bindings) as { detail: string }[];
  });
  const description = plans.flat().map(step => step.detail).join("\n");
  for (const index of ["quota_announced", "quota_paused", "quota_same_day", "seller_verification", "seller_evidence"]) {
    expect(description).toContain(index);
  }
});
