import type Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { mapStatementFile, readStatementCsv, suggestStatementMapping, type DraftStatementRow } from "@/lib/reconciliation-csv";
import { parseRecordFilters } from "@/lib/record-filters";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import { applyReconciliation, previewReconciliation, readRecentReconciliations } from "./reconciliation";
import { readInvestmentRecordsForExport } from "./read";

const ledger = isolatedLedger();
const today = "2026-11-09";

function binding(db: Database.Database, beforeWrite?: () => void): ReconcileD1 {
  type Sql = { sql: string; values: (string | number | null)[] };
  return {
    prepare(sql) {
      return { bind: (...values) => ({ sql, values }) as unknown as ReturnType<ReconcileD1["prepare"]> };
    },
    async batch(statements) {
      const commands = statements as unknown as Sql[];
      if (commands.some(({ sql }) => sql.includes("__platform_reconciliation_guard__"))) beforeWrite?.();
      return db.transaction(() => commands.map(({ sql, values }) => {
        const statement = db.prepare(sql);
        return { results: statement.reader ? statement.all(...values) : (statement.run(...values), []) };
      }))();
    },
  };
}

function users() {
  ledger.db.exec(`INSERT INTO users(id,email,password_hash,role,created_at)
    VALUES ('owner','owner','not-used','admin','2026-11-01'), ('member','member','not-used','member','2026-11-01')`);
}

function plan(account: string) {
  const result = ledger.db.prepare(`INSERT INTO dca_plans(exposure,symbol,share_class,channel_kind,account,amount,frequency,
    start_date,updated_at,invested_total,user_id) VALUES ('nasdaq','016452','A','agency',?,100,'daily',
    '2026-11-01','2026-11-04',100,'owner')`).run(account);
  return Number(result.lastInsertRowid);
}

function addRecord(account: string, options: { plan?: number; date?: string; settled?: boolean; owner?: string } = {}) {
  const { date = "2026-11-04", plan: planId = null, settled = false, owner = "owner" } = options;
  const result = ledger.db.prepare(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,
    dca_plan_id,cash_debited,fee_amount,execution_on,cutoff_period,order_origin,auto_generated,t_nav,user_id)
    VALUES (?,'nasdaq','016452',?,100,?,?,'2026-11-04',?,100,0,?,'before_15',?,1,?,?)`)
    .run(account, settled ? 50 : null, settled ? "settled" : "pending", date, planId, date, planId ? "dca" : "manual", settled ? 2 : null, owner);
  return Number(result.lastInsertRowid);
}

function draft(account: string, overrides: Partial<DraftStatementRow["cells"]> = {}, file = 1, line = 2): DraftStatementRow {
  return { file, line, cells: {
    account, symbol: "016452", executionOn: "2026-11-04", cash: "123.45", fee: "0.12", shares: "61.665",
    tDate: "2026-11-04", confirmedOn: "2026-11-06", cutoff: "before_15", reference: "", ...overrides,
  } };
}

async function preview(rows: DraftStatementRow[], d1?: ReconcileD1) {
  const result = await previewReconciliation("owner", rows, d1, today);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe.each(["sqlite", "d1"] as const)("atomic statement reconciliation on %s", (runtime) => {
  it("binds a single receipt to the original estimate and rejects wrong owners, ambiguous orders and stale previews", async () => {
    users();
    const original = addRecord("jd", { settled: true });
    const other = addRecord("alipay", { settled: true });
    const foreign = addRecord("jd", { settled: true, owner: "member" });
    const db = runtime === "d1" ? binding(ledger.db) : undefined;
    const row = draft("jd", { reference: "single" });
    const check = (id: number) => previewReconciliation("owner", [row], db, today, id);
    for (const id of [other, foreign, 0]) expect(await check(id)).toMatchObject({ ok: false });
    expect(await previewReconciliation("owner", [row, row], db, today, original)).toMatchObject({ ok: false });
    const staged = await check(original);
    if (!staged.ok) throw Error(staged.error);
    expect(staged.counts.matched).toBe(1);
    const apply = (id: number) => applyReconciliation("owner", [row], staged.stamp, db, today, id);
    for (const id of [other, foreign]) expect(await apply(id)).toMatchObject({ ok: false });
    expect(await applyReconciliation("member", [row], staged.stamp, db, today, foreign)).toMatchObject({ ok: false });
    addRecord("jd", { settled: true });
    expect(await check(original)).toMatchObject({ counts: { conflict: 1, matched: 0 } });
    expect(await apply(original)).toMatchObject({ ok: false });
    expect(ledger.db.prepare("SELECT COUNT(*) AS n FROM positions WHERE cost=100 AND shares=50").get()).toEqual({ n: 4 });
    expect(await readRecentReconciliations("owner", db)).toEqual([]);
  });

  it("reconciles two platforms, skips other rows, records batch evidence and replays without duplication", async () => {
    users();
    const jdPlan = plan("jd");
    const alipayPlan = plan("alipay");
    const jd = addRecord("jd", { plan: jdPlan });
    const alipay = addRecord("alipay", { plan: alipayPlan, settled: true });
    const conflicting = addRecord("alipay", { date: "2026-11-05" });
    addRecord("alipay", { date: "2026-11-05" });
    const outsider = addRecord("jd", { date: "2026-11-05", owner: "member" });
    const d1 = runtime === "d1" ? binding(ledger.db) : undefined;
    const rows = [
      draft("jd", { reference: "000012" }),
      draft("alipay", { reference: "000012", cash: "80.07", fee: "0.03" }, 2),
      draft("jd", { reference: "000012" }, 1, 3),
      draft("alipay", { executionOn: "2026-11-05", tDate: "2026-11-05" }, 2, 3),
      draft("jd", { executionOn: "2026-11-05", tDate: "2026-11-05" }, 1, 4),
      draft("jd", { fee: "0.001" }, 1, 5),
    ];

    const staged = await preview(rows, d1);
    expect(staged.counts).toEqual({ total: 6, matched: 2, duplicate: 1, conflict: 1, unmatched: 1, invalid: 1 });
    expect(await readRecentReconciliations("owner", d1)).toEqual([]);
    expect(ledger.db.prepare("SELECT status FROM positions WHERE id=?").get(jd)).toEqual({ status: "pending" });

    const applied = await applyReconciliation("owner", rows, staged.stamp, d1, today);
    expect(applied).toMatchObject({ ok: true, batch: { id: staged.stamp, matched: 2 } });
    expect(ledger.db.prepare("SELECT status,shares,cost,cash_debited,fee_amount,t_nav,auto_generated FROM positions WHERE id=?").get(jd))
      .toEqual({ status: "settled", shares: 61.665, cost: 123.33, cash_debited: 123.45, fee_amount: 0.12, t_nav: null, auto_generated: 0 });
    expect(ledger.db.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(jdPlan)).toEqual({ invested_total: 123.33 });
    expect(ledger.db.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(alipayPlan)).toEqual({ invested_total: 80.04 });
    expect(ledger.db.prepare("SELECT status FROM positions WHERE id IN (?,?) ORDER BY id").all(conflicting, outsider))
      .toEqual([{ status: "pending" }, { status: "pending" }]);
    expect((await readInvestmentRecordsForExport("owner", { ...parseRecordFilters({}), batch: staged.stamp }, d1)).map((row) => row.id))
      .toEqual([alipay, jd]);
    expect(await readRecentReconciliations("member", d1)).toEqual([]);
    expect(await applyReconciliation("owner", rows, staged.stamp, d1, today)).toEqual(applied);
    expect(await readRecentReconciliations("owner", d1)).toHaveLength(1);
    expect((await preview(rows, d1)).counts).toMatchObject({ matched: 0, duplicate: 3 });
    expect((await preview([draft("jd", { reference: "000012", cash: "123.44" })], d1)).counts.conflict).toBe(1);
  });
});

describe("guarded matches", () => {
  it("marks both differing rows as conflicts rather than keeping the first match", async () => {
    users();
    addRecord("jd");
    const staged = await preview([draft("jd", { cash: "123" }), draft("jd", { cash: "124" }, 1, 3)]);
    expect(staged.counts).toMatchObject({ matched: 0, conflict: 2 });
    expect(await applyReconciliation("owner", [draft("jd")], staged.stamp, undefined, today)).toMatchObject({ ok: false });
  });

  it("rejects a preview when the selected record changes and leaves the rest untouched", async () => {
    users();
    const jd = addRecord("jd");
    const alipay = addRecord("alipay");
    const rows = [draft("jd"), draft("alipay", {}, 2)];
    const staged = await preview(rows);
    ledger.db.prepare("UPDATE positions SET cash_debited=105 WHERE id=?").run(jd);
    expect(await applyReconciliation("owner", rows, staged.stamp, undefined, today)).toMatchObject({ ok: false, error: expect.stringContaining("重新预览") });
    expect(ledger.db.prepare("SELECT status FROM positions WHERE id=?").get(alipay)).toEqual({ status: "pending" });
    expect(await readRecentReconciliations("owner")).toHaveLength(0);
  });

  it("rolls back D1 writes when another matching row arrives between verification and the batch", async () => {
    users();
    const first = addRecord("jd");
    const rows = [draft("jd")];
    const d1 = binding(ledger.db, () => { addRecord("jd"); });
    const staged = await preview(rows, d1);
    expect(await applyReconciliation("owner", rows, staged.stamp, d1, today)).toMatchObject({ ok: false });
    expect(ledger.db.prepare("SELECT status FROM positions WHERE id=?").get(first)).toEqual({ status: "pending" });
    expect(await readRecentReconciliations("owner", d1)).toHaveLength(0);
  });

  it.each(["sqlite", "d1"] as const)("rolls back ledger and audit together when a later write fails on %s", async (runtime) => {
    users();
    const jd = addRecord("jd");
    const alipay = addRecord("alipay");
    const d1 = runtime === "d1" ? binding(ledger.db) : undefined;
    const rows = [draft("jd"), draft("alipay", {}, 2)];
    const staged = await preview(rows, d1);
    ledger.db.exec(`CREATE TRIGGER reject_statement_update BEFORE UPDATE ON positions WHEN OLD.id=${alipay}
      BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END`);
    expect(await applyReconciliation("owner", rows, staged.stamp, d1, today)).toMatchObject({ ok: false });
    expect(ledger.db.prepare("SELECT status FROM positions WHERE id IN (?,?) ORDER BY id").all(jd, alipay))
      .toEqual([{ status: "pending" }, { status: "pending" }]);
    expect(await readRecentReconciliations("owner", d1)).toEqual([]);
    expect(ledger.db.prepare("SELECT COUNT(*) AS count FROM platform_reconciliation_rows").get()).toEqual({ count: 0 });
  });

  it("returns the same saved receipt for simultaneous confirmations", async () => {
    users();
    addRecord("jd");
    const rows = [draft("jd", { reference: "race" })];
    const d1 = binding(ledger.db);
    const staged = await preview(rows, d1);
    const results = await Promise.all([
      applyReconciliation("owner", rows, staged.stamp, d1, today),
      applyReconciliation("owner", rows, staged.stamp, d1, today),
    ]);
    expect(results[0]).toMatchObject({ ok: true, batch: { matched: 1 } });
    expect(results[1]).toEqual(results[0]);
    expect(await readRecentReconciliations("owner", d1)).toHaveLength(1);
  });

  it("maps distinct file column orders with explicit platform and preserves a quoted currency value", async () => {
    users();
    addRecord("jd");
    const csv = readStatementCsv('确认份额,基金代码,实际扣款,手续费,申购日,T日,确认日,受理时段,流水号\r\n61.665,016452,"1,234.56",0.02,2026-11-04,2026-11-04,2026-11-06,15:00 前,00001');
    const rows = mapStatementFile(csv.headers, csv.rows, suggestStatementMapping(csv.headers), "jd", 1);
    const staged = await preview(rows);
    expect(staged.rows[0].input).toMatchObject({ symbol: "016452", cashCents: 123456, feeCents: 2, reference: "00001" });
    const malformed = mapStatementFile(csv.headers, [[...csv.rows[0], "多余列"]], suggestStatementMapping(csv.headers), "jd", 1);
    expect((await preview(malformed)).rows[0]).toMatchObject({ outcome: "invalid", message: "列数与表头不一致" });
  });
});
