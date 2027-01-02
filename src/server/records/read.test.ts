import type Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { parseRecordFilters, parseRecordQuery, RECORD_STATES, RECORD_STATE_LABELS, recordsHref } from "@/lib/record-filters";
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
  symbol?: string;
  status?: string;
  date?: string | null;
  cash?: number;
  owner?: string;
  auto?: number;
  nav?: number;
} = {}) {
  const {
    account = "alipay", symbol = "016452", status = "pending", date = "2026-11-05", cash = 500.25, owner = "owner", auto = 0, nav = null,
  } = input;
  const row = ledger.db.prepare(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,
      updated_at,cash_debited,fee_amount,execution_on,cutoff_period,order_origin,auto_generated,t_nav,user_id)
    VALUES (?,'nasdaq',?,?,?,?,'2026-11-06','2026-11-07',?,0,?,'before_15',?,?,?,?)`)
    .run(account, symbol, status === "settled" ? 100 : null, cash, status, date == null ? null : cash, date,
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
    expect(local.rows.map(({ id, status, sharesEstimated }) => [id, status, sharesEstimated])).toEqual([
      [failed, "failed", 0], [inferredShares, "settled", 1], [confirmed, "settled", 0], [autoPending, "pending", 0],
      [estimated, "settled", 1], [pending, "pending", 0],
    ]);
    expect(local.totals).toEqual({ count: 6, settledCents: 23999, pendingCents: 52025, verifiedDebitCents: 64024 });
    const narrowed = await readInvestmentRecords("owner", { ...filters, account: "jd", status: "pending" });
    expect(narrowed.rows.map((row) => row.id)).toEqual([pending]);
  });

  it.each(["sqlite", "d1"])("includes automatic orders awaiting shares in the overview's pending list and export on %s", async (runtime) => {
    addUsers();
    const db = runtime === "d1" ? binding(ledger.db) : undefined;
    const previous = addRecord({ auto: 1, date: "2026-11-04", cash: 395 });
    const today = addRecord({ auto: 1, account: "jd", cash: 495 });
    const credited = addRecord({ auto: 1, status: "settled", date: "2026-11-04", cash: 100, nav: 1.7499 });
    addRecord({ auto: 1, owner: "member" });
    addRecord({ auto: 1, status: "failed" });
    addRecord({ auto: 1, status: "cancelled" });

    const filters = parseRecordQuery(new URLSearchParams("status=pending"));
    const { rows, totals } = await readInvestmentRecords("owner", filters, db);
    expect(rows.map(row => row.id)).toEqual([today, previous]);
    expect(rows.every(row => row.status === "pending" && row.automatic === 1 && !row.sharesEstimated)).toBe(true);
    expect(totals).toEqual({ count: 2, settledCents: 0, pendingCents: 89000, verifiedDebitCents: 0 });
    expect(await readInvestmentRecordsForExport("owner", filters, db)).toEqual(rows);
    const settled = await readInvestmentRecords("owner", { ...filters, status: "settled" }, db);
    expect(settled.rows.map(row => row.id)).toEqual([credited]);
    expect(settled.totals).toEqual({ count: 1, settledCents: 10000, pendingCents: 0, verifiedDebitCents: 0 });

    const manual = addRecord({ account: "jd", cash: 12.34 });
    const mixed = await readInvestmentRecords("owner", { ...filters, account: "jd" }, db);
    expect(mixed.rows.map(row => row.id)).toEqual([manual, today]);
    expect(mixed.totals).toMatchObject({ count: 2, pendingCents: 50734, settledCents: 0, verifiedDebitCents: 1234 });
  });

  it.each(["sqlite", "d1"])("partitions records by ledger status and keeps estimates separate in CSV on %s", async runtime => {
    addUsers();
    const db = runtime === "d1" ? binding(ledger.db) : undefined;
    addRecord({ auto: 1 });
    addRecord();
    addRecord({ status: "settled", auto: 1, nav: 2 });
    addRecord({ status: "settled", nav: 2 });
    const confirmed = addRecord({ status: "settled" });
    ledger.db.prepare("UPDATE positions SET confirmed_on='2026-11-07' WHERE id=?").run(confirmed);
    addRecord({ status: "failed", auto: 1 });
    addRecord({ status: "cancelled", auto: 1 });
    const all = await readInvestmentRecordsForExport("owner", parseRecordFilters({}), db);
    const ids: number[] = [];
    expect(RECORD_STATES.map(status => RECORD_STATE_LABELS[status])).toEqual(["在途", "已入账", "申购失败", "已撤单"]);
    for (const status of RECORD_STATES) {
      const filters = parseRecordFilters({ status });
      const { rows, totals } = await readInvestmentRecords("owner", filters, db);
      expect(rows).toEqual(all.filter(row => row.status === status));
      expect(totals.count).toBe(rows.length);
      expect(await readInvestmentRecordsForExport("owner", filters, db)).toEqual(rows);
      ids.push(...rows.map(row => row.id));
      const csv = investmentRecordsCsv(rows).trimEnd().split("\r\n").slice(1);
      expect(csv.map(line => line.split(",")[5])).toEqual(rows.map(() => RECORD_STATE_LABELS[status]));
      expect(csv.map(line => line.split(",")[13])).toEqual(rows.map(row => row.applicationOn));
      if (status === "settled") {
        expect(csv.map(line => [line.split(",")[6], line.split(",")[12]])).toEqual([
          ["实际扣款", "确认份额"], ["实际扣款", "估算份额"], ["计划记账", "估算份额"],
        ]);
      }
    }
    expect(ids.toSorted()).toEqual(all.map(row => row.id).toSorted());
  });

  it.each(["sqlite", "d1"])("combines debit evidence and shares with owner, account, month, page and export on %s", async runtime => {
    addUsers();
    const db = runtime === "d1" ? binding(ledger.db) : undefined;
    const input = { status: "settled", auto: 1, nav: 2, cash: 100 };
    const ids = Array.from({ length: RECORDS_PAGE_SIZE + 1 }, () => addRecord(input));
    addRecord({ ...input, owner: "member" });
    addRecord({ ...input, date: "2026-10-31" });
    addRecord({ ...input, account: "jd" });
    addRecord({ ...input, symbol: "019547" });
    const pending = addRecord({ auto: 1 });
    addRecord({ status: "cancelled", auto: 1 });
    addRecord({ status: "failed" });
    const corrected = addRecord({ ...input, auto: 0, cash: 90 });
    const unknown = addRecord({ status: "settled" });
    const confirmed = addRecord({ status: "settled" });
    ledger.db.prepare("UPDATE positions SET confirmed_on='2026-11-06' WHERE id IN (?,?)").run(corrected, confirmed);
    const base = { month: "2026-11", fund: "016452", account: "alipay" };
    const filters = parseRecordFilters({ ...base, status: "settled", debit: "unverified", shares: "estimated", page: "2" });
    const result = await readInvestmentRecords("owner", filters, db);
    expect(result.rows.map(row => row.id)).toEqual([ids[0]]);
    expect(result.totals).toMatchObject({ count: ids.length, verifiedDebitCents: 0, settledCents: ids.length * 10000 });
    expect((await readInvestmentRecordsForExport("owner", filters, db)).map(row => row.id)).toEqual(ids.toReversed());
    const query = (extra: Record<string, string>) => readInvestmentRecordsForExport("owner", parseRecordFilters({ ...base, ...extra }), db);
    expect(await query({ debit: "verified", shares: "estimated" })).toMatchObject([{ id: corrected }]);
    expect(await query({ shares: "confirmed" })).toMatchObject([{ id: confirmed }]);
    expect(await query({ status: "pending", shares: "estimated" })).toEqual([]);
    expect(await query({ status: "pending", debit: "unverified" })).toMatchObject([{ id: pending }]);
    const verified = await query({ debit: "verified" });
    expect(verified.map(row => row.id)).toEqual([confirmed, unknown, corrected]);
    expect(investmentRecordsCsv(verified)).toContain("记录份额");
    expect(resolveLoginDestination(recordsHref(filters)).href).toBe(recordsHref(filters));
    expect(parseRecordQuery(new URLSearchParams("debit=verified&debit=unverified&shares=toString"))).toEqual(parseRecordFilters({}));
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

  it.each(["sqlite", "d1"])("matches fund terms before totals, pagination and export on %s", async runtime => {
    addUsers();
    const db = runtime === "d1" ? binding(ledger.db) : undefined;
    ledger.db.exec(`INSERT INTO funds(code,name,manager,currency,venue,source_url,updated_at) VALUES
      ('999981','南方纳斯达克100指数（QDII）A','南方基金','CNY','otc','fixture','2026-11-01'),
      ('999982','南方纳指100指数C','南方基金','CNY','otc','fixture','2026-11-01'),
      ('999983','另一只999981','其他基金','CNY','otc','fixture','2026-11-01')`);
    const input = { account: "gf_direct", symbol: "999981", cash: 10 };
    const ids = Array.from({ length: RECORDS_PAGE_SIZE + 1 }, () => addRecord(input));
    addRecord({ ...input, owner: "member" });
    addRecord({ ...input, account: "jd" });
    addRecord({ ...input, symbol: "999982" });
    addRecord({ ...input, symbol: "999983", account: "jd" });
    const filters = parseRecordFilters({ fund: "南方　１００  a", account: "direct:南方基金", page: "2" });
    const result = await readInvestmentRecords("owner", filters, db);
    expect(result.totals).toMatchObject({ count: ids.length, pendingCents: ids.length * 1000 });
    expect(result.rows.map(row => row.id)).toEqual([ids[0]]);
    expect(result.directPlatforms.map(option => option.label)).toEqual(["南方基金"]);
    const exported = await readInvestmentRecordsForExport("owner", filters, db);
    expect(exported.map(row => row.id)).toEqual(ids.toReversed());
    const exact = await readInvestmentRecordsForExport("owner", parseRecordFilters({ fund: "９９９９８１" }), db);
    expect(exact).toHaveLength(ids.length + 1);
    expect(exact.every(row => row.symbol === "999981")).toBe(true);
    expect(await readInvestmentRecordsForExport("owner", parseRecordFilters({ fund: "南方 & 不存在" }), db)).toEqual([]);
  });

  it("uses the same direct company for totals, pagination, export, and missing manager identities", async () => {
    addUsers();
    const addFund = ledger.db.prepare("INSERT INTO funds(code,name,manager,currency,venue,source_url,updated_at) VALUES (?, ?, ?, 'CNY', 'otc', 'fixture', '2026-11-01')");
    for (const [symbol, manager] of [["999981", "南方基金管理股份有限公司"], ["999982", " 南方基金 "], ["999983", "广发基金管理有限公司"]]) {
      addFund.run(symbol, symbol, manager);
    }
    const first = addRecord({ account: "gf_direct", symbol: "999981", status: "settled", cash: 10 });
    const second = addRecord({ account: "gf_direct", symbol: "999982", status: "settled", cash: 20 });
    addRecord({ account: "gf_direct", symbol: "999983", status: "settled", cash: 40 });
    const unknown = addRecord({ account: "gf_direct", symbol: "999984", status: "settled", cash: 50 });
    addRecord({ account: "jd", symbol: "999981", status: "settled", cash: 60 });
    addRecord({ account: "gf_direct", symbol: "999981", status: "settled", cash: 70, owner: "member" });
    const filters = parseRecordFilters({ account: "direct:南方基金" });
    const local = await readInvestmentRecords("owner", filters);
    expect(await readInvestmentRecords("owner", filters, binding(ledger.db))).toEqual(local);
    expect(local.totals).toMatchObject({ count: 2, verifiedDebitCents: 3000 });
    expect(local.rows.map((row) => row.id)).toEqual([second, first]);
    expect(local.rows.map((row) => row.account)).toEqual(["gf_direct", "gf_direct"]);
    expect(local.directPlatforms).toEqual([
      { value: "direct:广发基金", label: "广发基金" },
      { value: "direct:南方基金", label: "南方基金" },
      { value: "direct:__unknown__", label: "未识别基金公司" },
    ]);
    const exported = await readInvestmentRecordsForExport("owner", filters, binding(ledger.db));
    expect(exported).toEqual(local.rows);
    expect(investmentRecordsCsv(exported).match(/南方基金/g)).toHaveLength(2);
    const unresolved = await readInvestmentRecords("owner", parseRecordFilters({ account: "direct:__unknown__" }));
    expect(unresolved.rows.map((row) => row.id)).toEqual([unknown]);
    expect((await readInvestmentRecords("owner", parseRecordFilters({ account: "gf_direct" }))).totals.count).toBe(4);
  });

  it.each(["sqlite", "d1"] as const)("explicit confirmation replaces the estimate and updates only the selected record on %s", async (runtime) => {
    addUsers();
    const selected = addRecord({ auto: 1, cash: 100, nav: 2 });
    const neighbor = addRecord({ auto: 1, cash: 200, account: "jd" });
    const values = { id: selected, outcome: "settled" as const, shares: 45, tDate: "2026-11-05", confirmedOn: "2026-11-06" };
    const result = runtime === "d1" ? await resolvePendingSubscriptionD1(binding(ledger.db), values) : resolvePendingSubscription(values);
    expect(result).toEqual({ ok: true, id: selected });
    const rows = (await readInvestmentRecords("owner", parseRecordFilters({}))).rows;
    expect(rows.find((row) => row.id === selected)).toMatchObject({ status: "settled", sharesEstimated: 0, automatic: 0, shares: 45 });
    expect(rows.find((row) => row.id === neighbor)).toMatchObject({ status: "pending", sharesEstimated: 0, automatic: 1, shares: null });
  });

  it("escapes Chinese CSV data, quotes, commas and formula-like values", async () => {
    addUsers();
    addRecord();
    const [row] = await readInvestmentRecordsForExport("owner", parseRecordFilters({}));
    const text = investmentRecordsCsv([{ ...row, name: ' =HYPERLINK("示例, 基金")\n名称' }]);
    expect(text.startsWith("\uFEFF执行日")).toBe(true);
    expect(text).toContain(`"' =HYPERLINK(""示例, 基金"")\n名称"`);
  });

  it("keeps safe filters through sign-in and drops repeated or unknown filter values", () => {
    const filters = parseRecordQuery(new URLSearchParams("account=jd&month=2026-11&fund=纳指&status=pending&page=2"));
    const next = new URL(loginHref(recordsHref(filters)), "http://localhost").searchParams.get("next");
    expect(resolveLoginDestination(next ?? undefined).href).toBe(recordsHref(filters));
    const retired = parseRecordQuery(new URLSearchParams("account=jd&status=estimated&month=2026-11"));
    expect(recordsHref(retired)).toBe("/records?account=jd&month=2026-11");
    expect(resolveLoginDestination("/records?account=jd&status=estimated").href).toBe("/records?account=jd");
    expect(parseRecordQuery(new URLSearchParams("account=jd&account=alipay&month=2026-13&status=javascript:alert(1)&page=0"))).toEqual(parseRecordFilters({}));
  });
});
