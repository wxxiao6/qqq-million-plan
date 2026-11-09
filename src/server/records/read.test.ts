import type Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { parseRecordFilters, parseRecordQuery, recordsHref } from "@/lib/record-filters";
import { loginHref, resolveLoginDestination } from "@/lib/auth-navigation";
import { isolatedLedger } from "@/test/isolated-ledger";
import { resolvePendingSubscription } from "@/server/ledger/pending";
import { resolvePendingSubscriptionD1 } from "@/server/ledger/pending-d1";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import { investmentRecordsCsv } from "./csv";
import { readInvestmentRecords, readInvestmentRecordsForExport, RECORDS_PAGE_SIZE } from "./read";

const ledger = isolatedLedger();

function binding(db: Database.Database): ReconcileD1 {
  type Sql = { sql: string; values: (string | number | null)[] };
  return {
    prepare(sql) {
      return { bind: (...values) => ({ sql, values }) as unknown as ReturnType<ReconcileD1["prepare"]> };
    },
    async batch(statements) {
      return db.transaction(() => statements.map((item) => {
        const { sql, values } = item as unknown as Sql;
        const statement = db.prepare(sql);
        return { results: statement.reader ? statement.all(...values) : (statement.run(...values), []) };
      }))();
    },
  };
}

function addUsers() {
  ledger.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at)
    VALUES ('owner','owner','not-used','admin','2026-11-01'), ('member','member','not-used','member','2026-11-01')`);
}

function addRecord(input: {
  account?: string;
  status?: string;
  date?: string | null;
  cash?: number;
  owner?: string;
  auto?: number;
  nav?: number;
} = {}) {
  const {
    account = "alipay", status = "pending", date = "2026-11-05", cash = 500.25, owner = "owner", auto = 0, nav = null,
  } = input;
  const row = ledger.db.prepare(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,
      updated_at,cash_debited,fee_amount,execution_on,cutoff_period,order_origin,auto_generated,t_nav,user_id)
    VALUES (?,'nasdaq','016452',?,?,?,'2026-11-06','2026-11-07',?,0,?,'before_15',?,?,?,?)`)
    .run(account, status === "settled" ? 100 : null, cash, status, date == null ? null : cash, date,
      date == null ? null : "manual", auto, nav, owner);
  return Number(row.lastInsertRowid);
}

describe("investment record reads", () => {
  it("filters two platforms with one fund, preserves provenance and limits reads to the owner", async () => {
    addUsers();
    const pending = addRecord({ account: "jd" });
    const estimated = addRecord({ status: "settled", auto: 1, cash: 100, nav: 2 });
    const autoPending = addRecord({ auto: 1, cash: 20 });
    const confirmed = addRecord({ status: "settled", cash: 99.99 });
    const inferredShares = addRecord({ status: "settled", cash: 40, nav: 2 });
    const failed = addRecord({ status: "failed", cash: 1000 });
    addRecord({ status: "settled", date: null });
    addRecord({ status: "settled", owner: "member", cash: 10000 });
    addRecord({ date: "2026-10-31", cash: 1 });

    const filters = parseRecordFilters({ month: "2026-11", fund: "016452" });
    const local = await readInvestmentRecords("owner", filters);
    expect(await readInvestmentRecords("owner", filters, binding(ledger.db))).toEqual(local);
    expect(local.rows.map(({ id, state }) => [id, state])).toEqual([
      [failed, "failed"], [inferredShares, "estimated"], [confirmed, "settled"], [autoPending, "estimated"],
      [estimated, "estimated"], [pending, "pending"],
    ]);
    expect(local.totals).toEqual({ count: 6, estimatedCents: 12000, pendingCents: 50025, confirmedCents: 9999 });
    const narrowed = await readInvestmentRecords("owner", { ...filters, account: "jd", status: "pending" });
    expect(narrowed.rows.map((row) => row.id)).toEqual([pending]);
  });

  it("pages the displayed records and exports the entire same filter without borrowing other accounts", async () => {
    addUsers();
    const jd = Array.from({ length: RECORDS_PAGE_SIZE + 2 }, () => addRecord({ account: "jd" }));
    addRecord({ account: "alipay" });
    const filters = parseRecordFilters({ account: "jd", page: "2" });
    expect((await readInvestmentRecords("owner", filters)).rows.map((row) => row.id)).toEqual([jd[1], jd[0]]);
    const exported = await readInvestmentRecordsForExport("owner", filters, binding(ledger.db));
    expect(exported.map((row) => row.id)).toEqual(jd.toReversed());
    expect(investmentRecordsCsv(exported)).toContain("京东");
    expect(investmentRecordsCsv(exported)).not.toContain("支付宝");
  });

  it.each(["sqlite", "d1"] as const)("explicit confirmation replaces the estimate and updates only the selected record on %s", async (runtime) => {
    addUsers();
    const selected = addRecord({ auto: 1, cash: 100, nav: 2 });
    const neighbor = addRecord({ auto: 1, cash: 200, account: "jd" });
    const values = { id: selected, outcome: "settled" as const, shares: 45, tDate: "2026-11-05", confirmedOn: "2026-11-06" };
    const result = runtime === "d1" ? await resolvePendingSubscriptionD1(binding(ledger.db), values) : resolvePendingSubscription(values);
    expect(result).toEqual({ ok: true, id: selected });
    const rows = (await readInvestmentRecords("owner", parseRecordFilters({}))).rows;
    expect(rows.find((row) => row.id === selected)).toMatchObject({ state: "settled", automatic: 0, shares: 45 });
    expect(rows.find((row) => row.id === neighbor)).toMatchObject({ state: "estimated", automatic: 1, shares: null });
  });

  it("escapes Chinese CSV data, quotes, commas and formula-like values", async () => {
    addUsers();
    addRecord();
    const [row] = await readInvestmentRecordsForExport("owner", parseRecordFilters({}));
    const text = investmentRecordsCsv([{ ...row, name: ' =HYPERLINK("示例, 基金")\n名称' }]);
    expect(text.startsWith("\uFEFF申购日期")).toBe(true);
    expect(text).toContain(`"' =HYPERLINK(""示例, 基金"")\n名称"`);
  });

  it("keeps safe filters through sign-in and drops repeated or unknown filter values", () => {
    const filters = parseRecordQuery(new URLSearchParams("account=jd&month=2026-11&fund=纳指&status=estimated&page=2"));
    const next = new URL(loginHref(recordsHref(filters)), "http://localhost").searchParams.get("next");
    expect(resolveLoginDestination(next ?? undefined).href).toBe(recordsHref(filters));
    expect(parseRecordQuery(new URLSearchParams("account=jd&account=alipay&month=2026-13&status=javascript:alert(1)&page=0"))).toEqual(parseRecordFilters({}));
  });
});
