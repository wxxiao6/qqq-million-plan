import { isolatedLedger } from "@/test/isolated-ledger";
import Database from "better-sqlite3";
import { describe, expect, it, vi } from "vitest";
import { importDcaTransactions, previewDcaTransactions, importDcaTransactionsD1, previewDcaTransactionsD1 } from "./dca-transaction-import";
import { listDcaImportBatches, listDcaImportBatchesD1 } from "./import-batches";
import type { ReconcileD1 } from "./reconcile-d1";

const isolated = isolatedLedger();
function binding(db: Database.Database): ReconcileD1 {
  return { prepare(sql) { return { bind(...values) { return { sql, values } as unknown as ReturnType<ReconcileD1["prepare"]>; } }; },
    async batch(statements) { return db.transaction(() => statements.map((item) => { const { sql, values } = item as unknown as { sql: string; values: (string | number | null)[] }; const statement = db.prepare(sql); return { results: statement.reader ? statement.all(...values) : (statement.run(...values), []) }; }))(); } };
}

describe("定投流水批量核对", () => {
  it("预览唯一匹配、确认实际金额、按用户归属写入并可重复导入", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-07T04:00:00Z"));
      const db = isolated.db;
      db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES('owner','owner@example.com','test','admin','2026-11-01'),('other','other@example.com','test','member','2026-11-01')").run();
      const { upsertDcaPlan } = await import("../dca");
      const { createPendingSubscription, resolvePendingSubscription } = await import("./pending");
      const { resolvePendingSubscriptionD1 } = await import("./pending-d1");
      const plan = upsertDcaPlan({ symbol: "016452", shareClass: "A", channelKind: "agency", account: "alipay", amount: 10, frequency: "daily", startDate: "2026-11-07" }, { importPastPending: false }, "owner");
      if (!plan.ok) throw new Error(plan.error);
      const pending = createPendingSubscription({ userId: "owner", symbol: "016452", account: "alipay", dcaPlanId: plan.id, executionOn: "2026-11-07", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 });
      if (!pending.ok) throw new Error(pending.error);
      db.pragma("journal_mode = DELETE");
      const cloud = new Database(db.serialize());
      try {
        expect(resolvePendingSubscription({ id: pending.id, outcome: "failed" }, "other")).toMatchObject({ ok: false });
        expect(await resolvePendingSubscriptionD1(binding(cloud), { id: pending.id, outcome: "failed" }, "other")).toMatchObject({ ok: false });
        const csv = "account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\nalipay,016452,2026-11-07,12,1,5,2026-11-09,2026-11-10,before_15";
        const localPreview = previewDcaTransactions(csv, "owner");
        expect("ok" in localPreview).toBe(false);
        if ("ok" in localPreview) return;
        expect(localPreview.counts).toMatchObject({ matched: 1, duplicate: 0, conflict: 0, unmatched: 0, error: 0 });
        expect(localPreview.rows[0]).toMatchObject({ result: "matched", oldCost: 10, input: { cash: 12, fee: 1 } });
        expect(await previewDcaTransactionsD1(binding(cloud), csv, "owner")).toEqual(localPreview);
        const localImport = importDcaTransactions(csv, "owner", "file");
        const d1Import = await importDcaTransactionsD1(binding(cloud), csv, "owner", "file");
        expect(localImport).toMatchObject({ ok: true, updated: 1 });
        expect(d1Import).toMatchObject({ ok: true, updated: 1 });
        if (!localImport.ok || !d1Import.ok) throw new Error("import failed");
        const batchSql = "SELECT source_kind,total_rows,updated_rows,duplicate_rows,conflict_rows,unmatched_rows,error_rows FROM dca_transaction_import_batches WHERE id=?";
        expect(db.prepare(batchSql).get(localImport.batchId)).toEqual({ source_kind: "file", total_rows: 1, updated_rows: 1, duplicate_rows: 0, conflict_rows: 0, unmatched_rows: 0, error_rows: 0 });
        expect(cloud.prepare(batchSql).get(d1Import.batchId)).toEqual(db.prepare(batchSql).get(localImport.batchId));
        expect(db.prepare("SELECT dca_import_batch_id FROM positions WHERE id=?").get(pending.id)).toEqual({ dca_import_batch_id: localImport.batchId });
        expect(cloud.prepare("SELECT dca_import_batch_id FROM positions WHERE id=?").get(pending.id)).toEqual({ dca_import_batch_id: d1Import.batchId });
        expect(listDcaImportBatches("owner")).toMatchObject([{ id: localImport.batchId, sourceKind: "file", totalRows: 1, updatedRows: 1, duplicateRows: 0, linkedRows: 1 }]);
        expect(await listDcaImportBatchesD1(binding(cloud), "owner")).toMatchObject([{ id: d1Import.batchId, sourceKind: "file", totalRows: 1, updatedRows: 1, duplicateRows: 0, linkedRows: 1 }]);
        expect(listDcaImportBatches("other")).toEqual([]);
        const resultSql = "SELECT user_id,status,shares,cash_debited,fee_amount,cost,t_date,confirmed_on FROM positions WHERE id=?";
        expect(db.prepare(resultSql).get(pending.id)).toEqual(cloud.prepare(resultSql).get(pending.id));
        expect(db.prepare(resultSql).get(pending.id)).toEqual({ user_id: "owner", status: "settled", shares: 5, cash_debited: 12, fee_amount: 1, cost: 11, t_date: "2026-11-09", confirmed_on: "2026-11-10" });
        expect(db.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(plan.id)).toEqual(cloud.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(plan.id));
        const duplicate = previewDcaTransactions(csv, "owner");
        expect("ok" in duplicate ? duplicate : duplicate.counts).toMatchObject({ duplicate: 1, matched: 0 });
        expect(importDcaTransactions(csv, "owner")).toMatchObject({ ok: false });
        expect(await importDcaTransactionsD1(binding(cloud), csv, "owner")).toMatchObject({ ok: false });
        const altered = csv.replace(",12,1,5,", ",13,1,5,");
        const conflict = previewDcaTransactions(altered, "owner");
        expect("ok" in conflict ? conflict : conflict.counts).toMatchObject({ conflict: 1 });
        if (!("ok" in conflict)) expect(conflict.rows[0].message).toContain("扣款金额");
        const confirmationDateMismatch = csv.replace("2026-11-10,before_15", "2026-11-12,before_15");
        const dateConflict = previewDcaTransactions(confirmationDateMismatch, "owner");
        expect("ok" in dateConflict ? dateConflict : dateConflict.counts).toMatchObject({ conflict: 1 });
        if (!("ok" in dateConflict)) expect(dateConflict.rows[0].message).toContain("确认日期");
        expect(await previewDcaTransactionsD1(binding(cloud), confirmationDateMismatch, "owner")).toEqual(dateConflict);
        expect(importDcaTransactions(confirmationDateMismatch, "owner")).toMatchObject({ ok: false });
        expect(db.prepare("SELECT status,shares,confirmed_on FROM positions WHERE id=?").get(pending.id)).toEqual({ status: "settled", shares: 5, confirmed_on: "2026-11-10" });
        const otherUser = previewDcaTransactions(csv, "other");
        expect("ok" in otherUser ? otherUser : otherUser.counts).toMatchObject({ unmatched: 1, matched: 0 });

      const second = createPendingSubscription({ userId: "owner", symbol: "016452", account: "alipay", dcaPlanId: plan.id, executionOn: "2026-11-08", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 });
      if (!second.ok) throw new Error(second.error);
      const secondCopy = cloud.prepare(`INSERT INTO positions(user_id,account,exposure,symbol,shares,cost,status,note,recorded_on,execution_on,updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,order_origin)
        SELECT user_id,account,exposure,symbol,NULL,cost,'pending',note,'2026-11-08','2026-11-08',updated_at,dca_plan_id,cash_debited,fee_amount,cutoff_period,order_origin FROM positions WHERE id=?`).run(pending.id);
      const secondCloudId = Number(secondCopy.lastInsertRowid);
      const concurrentCsv = csv.replaceAll("2026-11-07", "2026-11-08");
      const d1 = binding(cloud);
      const originalUpdatedAt = cloud.prepare("SELECT updated_at FROM positions WHERE id=?").get(secondCloudId) as { updated_at: string };
      const totalBeforeRace = cloud.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(plan.id);
      let raced = false;
      const racingD1: ReconcileD1 = {
        prepare(sql) { return d1.prepare(sql); },
        async batch(statements) {
          if (raced) return d1.batch(statements);
          raced = true;
          const [read, ...writes] = statements;
          const result = await d1.batch([read]);
          cloud.prepare("UPDATE positions SET cost=9,updated_at=? WHERE id=?").run(originalUpdatedAt.updated_at, secondCloudId);
          return writes.length ? d1.batch(writes) : result;
        },
      };
      expect(await importDcaTransactionsD1(racingD1, concurrentCsv, "owner")).toMatchObject({ ok: false });
      expect(cloud.prepare("SELECT status,cost FROM positions WHERE id=?").get(secondCloudId)).toEqual({ status: "pending", cost: 9 });
      expect(cloud.prepare("SELECT invested_total FROM dca_plans WHERE id=?").get(plan.id)).toEqual(totalBeforeRace);
      } finally { cloud.close(); }
    } finally { vi.useRealTimers(); }
  });

  it("忽略所有者与计划所属用户不一致的待确认记录", async () => {
    const db = isolated.db;
    db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES('owner','owner@example.com','test','admin','2026-11-01'),('other','other@example.com','test','member','2026-11-01')").run();
    const { upsertDcaPlan } = await import("../dca");
    const { createPendingSubscription } = await import("./pending");
    const plan = upsertDcaPlan({ symbol: "016452", shareClass: "A", channelKind: "agency", account: "jd", amount: 10, frequency: "daily", startDate: "2026-11-07" }, { importPastPending: false }, "owner");
    if (!plan.ok) throw new Error(plan.error);
    const pending = createPendingSubscription({ userId: "owner", symbol: "016452", account: "jd", dcaPlanId: plan.id, executionOn: "2026-11-07", cutoffPeriod: "before_15", cashDebited: 10, feeAmount: 0 });
    if (!pending.ok) throw new Error(pending.error);
    db.prepare("UPDATE positions SET user_id='other' WHERE id=?").run(pending.id);
    const csv = "account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\njd,016452,2026-11-07,10,0,9,2026-11-09,2026-11-10,before_15";
    const local = previewDcaTransactions(csv, "owner");
    const cloud = binding(db);
    expect("ok" in local ? local : local.counts).toMatchObject({ matched: 0, unmatched: 1 });
    expect(await previewDcaTransactionsD1(cloud, csv, "owner")).toEqual(local);
    expect(importDcaTransactions(csv, "owner")).toMatchObject({ ok: false });
    expect(await importDcaTransactionsD1(cloud, csv, "owner")).toMatchObject({ ok: false });
    expect(db.prepare("SELECT user_id,status,shares FROM positions WHERE id=?").get(pending.id)).toEqual({ user_id: "other", status: "pending", shares: null });
  });

  it("一次核对多个平台账户的唯一匹配流水，并保持 SQLite 与 D1 写入一致", async () => {
    const db = isolated.db;
    db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES('owner','owner@example.com','test','admin','2026-11-01')").run();
    const { upsertDcaPlan } = await import("../dca");
    const { createPendingSubscription } = await import("./pending");
    const executions = [
      { account: "alipay" as const, day: "2026-11-07", amount: 10 },
      { account: "jd" as const, day: "2026-11-08", amount: 20 },
    ];
    const ids: number[] = [];
    for (const item of executions) {
      const plan = upsertDcaPlan({ symbol: "016452", shareClass: "A", channelKind: "agency", account: item.account, amount: item.amount, frequency: "daily", startDate: item.day }, { importPastPending: false }, "owner");
      if (!plan.ok) throw new Error(plan.error);
      const pending = createPendingSubscription({ userId: "owner", symbol: "016452", account: item.account, dcaPlanId: plan.id, executionOn: item.day, cutoffPeriod: "before_15", cashDebited: item.amount, feeAmount: 0 });
      if (!pending.ok) throw new Error(pending.error);
      ids.push(pending.id);
    }
    db.pragma("journal_mode = DELETE");
    const cloud = new Database(db.serialize());
    try {
      const csv = [
        "account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period",
        "alipay,016452,2026-11-07,13,1,9,2026-11-09,2026-11-10,before_15",
        "jd,016452,2026-11-08,22,4,18,2026-11-10,2026-11-11,before_15",
      ].join("\n");
      const preview = previewDcaTransactions(csv, "owner");
      expect("ok" in preview ? preview : preview.counts).toMatchObject({ total: 2, matched: 2, conflict: 0 });
      expect(await previewDcaTransactionsD1(binding(cloud), csv, "owner")).toEqual(preview);
      expect(importDcaTransactions(csv, "owner")).toMatchObject({ ok: true, updated: 2 });
      expect(await importDcaTransactionsD1(binding(cloud), csv, "owner")).toMatchObject({ ok: true, updated: 2 });
      const resultSql = "SELECT user_id,account,status,shares,cash_debited,fee_amount,cost,t_date,confirmed_on FROM positions WHERE id=?";
      for (const id of ids) expect(db.prepare(resultSql).get(id)).toEqual(cloud.prepare(resultSql).get(id));
      expect(db.prepare("SELECT account,status,shares,cash_debited,fee_amount,cost FROM positions ORDER BY id").all()).toEqual([
        { account: "alipay", status: "settled", shares: 9, cash_debited: 13, fee_amount: 1, cost: 12 },
        { account: "jd", status: "settled", shares: 18, cash_debited: 22, fee_amount: 4, cost: 18 },
      ]);
      const plansSql = "SELECT symbol,account,invested_total FROM dca_plans ORDER BY id";
      expect(db.prepare(plansSql).all()).toEqual(cloud.prepare(plansSql).all());
      expect(db.prepare(plansSql).all()).toEqual([
        { symbol: "016452", account: "alipay", invested_total: 12 },
        { symbol: "016452", account: "jd", invested_total: 18 },
      ]);
    } finally { cloud.close(); }
  });
});
