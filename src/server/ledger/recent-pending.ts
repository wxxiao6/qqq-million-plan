import { calculateDcaFee } from "@/lib/dca";
import { bookingCommands, existingPlan } from "./booking-quota";
import { matchesNavIdentity, type NavIdentity } from "../market/source";
import { settlementCommand } from "./reconcile-d1";
import { beijingTodayISO, isISODate, shiftISO } from '@/lib/format';
import { getDb } from '../db';
import type { Account } from './index';
import { dcaInstallments } from '@/lib/dca-schedule';
import { closuresSql, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from '../dca/revision-storage';

type Nav = NavIdentity & { asOf: string; nav: number };

export function saveRecentNavHistory(symbol: string, history: Nav[], now = new Date(), source = "real") {
  const db = getDb();
  const identity = db.prepare(`SELECT f.currency,n.share_class AS shareClass FROM funds f
    LEFT JOIN nasdaq_funds n ON f.code=n.code WHERE f.code=?`).get(symbol) as { currency: string; shareClass: string | null } | undefined;
  const today = beijingTodayISO(now);
  const rows = [...new Map(history.filter((row) => matchesNavIdentity(row, symbol, identity) && isISODate(row.asOf) && row.asOf <= today && Number.isFinite(row.nav) && row.nav > 0)
    .map((row) => [row.asOf, row])).values()].sort((a, b) => b.asOf.localeCompare(a.asOf));
  if (!rows.length) return;
  const write = db.prepare(`INSERT INTO nav_snapshots (symbol, as_of, nav, source, received_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(symbol, as_of) DO UPDATE SET nav=excluded.nav, source=excluded.source, received_at=excluded.received_at
    WHERE nav_snapshots.source != 'manual'`);
  db.transaction(() => {
    for (const row of rows) write.run(symbol, row.asOf, row.nav, source, now.toISOString());
    updateAutoPendingEstimates(symbol, today);
  })();
}

export function updateAutoPendingEstimates(symbol: string, today = beijingTodayISO()) {
  const { sql, values } = settlementCommand(symbol, today, new Date().toISOString());
  getDb().prepare(sql).run(...values);
}

/** 按计划将已到期的期次自动记入账本；不向购买渠道发起交易。 */
export function reconcileDueDcaPlan(planId: number, today = beijingTodayISO()): void {
  const db = getDb();
  db.transaction(() => {
    const plan = db.prepare(`SELECT p.*, ${dcaRevisionsSql('p')} AS revisions_json, ${closuresSql()} AS closures_json
      FROM dca_plans p WHERE id=? AND exposure='nasdaq'`).get(planId) as (StoredDcaSchedule & {
        symbol: string; account: Account | null;
        imported_through: string | null; status: string; ended_at: string | null;
      }) | undefined;
    if (!plan || plan.status !== 'active' || plan.ended_at) return;
    if (!plan.account) throw new Error(`${plan.symbol} 定投计划缺少购买账户`);
    const schedule = readDcaSchedule(plan);
    const now = new Date();
    const from = plan.imported_through ? shiftISO(plan.imported_through, 1) : plan.start_date;
    const installments = dcaInstallments(schedule, from);
    let next = installments.next().value;
    const due = [];
    while (next && next.date <= today) {
      const fee = calculateDcaFee(next.amount, next.feeKind, next.feeValue);
      if (due.length >= 1000) throw new Error("待补记期数过多，请分批处理");
      if (next.amount <= fee || !Number.isFinite(fee)) throw new Error("定投计划数据不合法");
      due.push({ ...next, fee, cutoffPeriod: next.cutoffPeriod ?? "before_15" as const });
      next = installments.next().value;
    }
    const commands = bookingCommands(existingPlan(planId), due, now.toISOString(), schedule.closedDays);
    for (const { sql, values } of commands) db.prepare(sql).run(...values);
    db.prepare('UPDATE dca_plans SET imported_through=?, next_debit_date=? WHERE id=?')
      .run(plan.imported_through && plan.imported_through > today ? plan.imported_through : today, next?.date ?? null, planId);
    updateAutoPendingEstimates(plan.symbol, today);
  }).immediate();
}

export function reconcileDueDcaPlans(today = beijingTodayISO()): string[] {
  const rows = getDb().prepare("SELECT id, symbol FROM dca_plans WHERE exposure='nasdaq' AND status='active' AND ended_at IS NULL").all() as { id: number; symbol: string }[];
  const errors: string[] = [];
  for (const row of rows) {
    try { reconcileDueDcaPlan(row.id, today); }
    catch (error) { errors.push(`${row.symbol}：${error instanceof Error ? error.message : '自动记账失败'}`); }
  }
  return errors;
}
