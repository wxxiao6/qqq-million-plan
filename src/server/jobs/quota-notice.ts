import { currentQuotaRows, documentedQuotaPool } from "@/lib/nasdaq-quota-summary";
import { QUOTE_CATALOG_SQL, type CatalogRow } from "../funds/catalog";
import { dcaInstallments } from "@/lib/dca-schedule";
import { beijingTodayISO, shiftISO } from "@/lib/format";
import { beijingClock } from "@/lib/job-schedule";
import { assessQuotaImpacts, quotaImpactKey, quotaInstallment, type QuotaInstallment, type QuotaRuleIndex } from "@/lib/quota-impact";
import { defaultQuotaScope, type ChannelKind } from "@/lib/quota-math";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import { planClosures, dcaRevisionsSql, readDcaSchedule, type StoredDcaSchedule } from "../dca/revision-storage";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

type Plan = StoredDcaSchedule & {
  id: number; importedThrough: string | null; symbol: string; name: string; channelKind: ChannelKind; account: string; platformKey: string | null;
};
type Order = {
  planId: number; date: string; status: string; cash: number; cutoff: "before_15" | "after_15"; tDate: string | null;
};
type Quote = {
  day: string; code: string; shareClass: string; channel: ChannelKind; state: "limited" | "open" | "paused";
  cap: number | null; scope: string | null; source: string; hash: string | null; effective: string;
};
type Gap = { date: string; name: string; code: string; channel: ChannelKind };
type Conflict = { date: string; funds: string[]; codes: string[]; channels: ChannelKind[]; total: number; limit: number; excess: number };
export type QuotaNotice = {
  today: string; failure: "failed" | "missing" | null; gaps: Gap[]; conflicts: Conflict[];
};

/** Recompute from receipts and the user's ledger, so retries and corrections clear the notice. */
export async function readQuotaNotice(db: ReconcileD1, userId: string | null, now = new Date(), dashboard?: { calendar?: string; catalog?: CatalogRow[] }): Promise<QuotaNotice> {
  const today = beijingTodayISO(now);
  const from = shiftISO(today, -6);
  // A single valid receipt is enough here. Check each user's individual gaps below.
  const [runs, receipts, closures] = await db.batch([
    db.prepare("SELECT collection_status AS state FROM quota_collection_runs WHERE biz_date=? ORDER BY started_at DESC LIMIT 1").bind(today),
    db.prepare(`SELECT 1 FROM quota_collection_runs c JOIN quota_ingestion_runs r ON r.collection_run_id=c.run_id
      WHERE c.biz_date=? AND r.status='accepted' AND r.accepted_count>0 AND date(r.observed_at,'+8 hours')=c.biz_date
      AND (EXISTS(SELECT 1 FROM quota_observations WHERE idempotency_key=r.idempotency_key)
        OR EXISTS(SELECT 1 FROM quota_exchange_observations WHERE idempotency_key=r.idempotency_key)) LIMIT 1`).bind(today),
    db.prepare("SELECT key FROM app_kv WHERE key BETWEEN ? AND ?").bind(`us-market-closed:${from}`, `us-market-closed:${today}`),
  ]);
  const received = receipts.results.length > 0;
  const failed = (runs.results[0] as { state: string } | undefined)?.state === "failed";
  const closed = new Set(closures.results.map(row => (row as { key: string }).key.split(":")[1]));
  const trading = (day: string) => !scheduledMarketClosure(day) && !closed.has(day);
  const overdue = beijingClock(now).hour >= 7;
  const failure = !trading(today) || received ? null : failed ? "failed" : overdue ? "missing" : null;
  const notice: QuotaNotice = { today, failure, gaps: [], conflicts: [] };
  if (!userId) return notice;

  // A reviewed non-debit has no position. Do not count it as a scheduled order again.
  const exclusions = `UNION ALL
    SELECT r.plan_id,r.execution_on,'not_debited',0,NULL,NULL FROM dca_quota_reviews r
    JOIN dca_plans p ON p.id=r.plan_id WHERE p.user_id=? AND r.execution_on BETWEEN ? AND ?
      AND r.outcome IN ('not_debited','pending')`;
  const [plans, orders, quotes] = await db.batch([
    db.prepare(`SELECT p.id,p.imported_through AS importedThrough,p.symbol,f.name,p.account,p.platform_key AS platformKey,p.channel_kind AS channelKind,
      p.start_date,p.frequency,p.weekday,p.month_day,p.amount,p.fee_kind,p.fee_value,p.cutoff_period,
      p.first_t_date,p.first_t_source,p.first_application_on,p.first_execution_on,p.first_cutoff_period, ${dcaRevisionsSql("p")} AS revisions_json, ${planClosures(dashboard?.calendar)} AS closures_json
      FROM dca_plans p JOIN nasdaq_funds f ON f.code=p.symbol AND f.share_class=p.share_class
      WHERE p.user_id=? AND p.exposure='nasdaq' AND p.status='active' AND p.ended_at IS NULL
        AND f.venue='otc' AND f.currency='CNY' AND p.start_date<=? ORDER BY p.id`).bind(...(dashboard?.calendar ? [dashboard.calendar] : []), userId, today),
    db.prepare(`SELECT dca_plan_id AS planId,execution_on AS date,status,COALESCE(cash_debited,cost+fee_amount) AS cash,
      cutoff_period AS cutoff,t_date AS tDate FROM positions WHERE user_id=? AND dca_plan_id IS NOT NULL
      AND execution_on BETWEEN ? AND ? ${exclusions}`).bind(userId, from, today, userId, from, today),
    // Read official observations, not the radar's secondary quotes. A valid paused rule is not a collection gap.
    db.prepare(`SELECT date(q.observed_at,'+8 hours') AS day,q.code,q.share_class AS shareClass,
      q.channel_kind AS channel,q.status AS state,q.daily_limit AS cap,q.quota_scope AS scope,
      q.source_url AS source,q.source_hash AS hash,q.effective_on AS effective
      FROM quota_ingestion_runs r CROSS JOIN quota_observations q ON q.idempotency_key=r.idempotency_key
      JOIN (SELECT DISTINCT symbol,share_class,channel_kind FROM dca_plans WHERE user_id=? AND status='active' AND ended_at IS NULL) p
        ON p.symbol=q.code AND p.share_class=q.share_class AND p.channel_kind=q.channel_kind
      WHERE r.status='accepted' AND date(r.observed_at,'+8 hours') BETWEEN ? AND ?
      AND q.currency='CNY' AND q.effective_on<=date(q.observed_at,'+8 hours')
      ORDER BY q.observed_at DESC,q.effective_on DESC,q.id DESC`).bind(userId, from, today),
  ]);
  const rules: QuotaRuleIndex = {};
  const seen = new Set<string>();
  for (const q of quotes.results as Quote[]) {
    const key = quotaImpactKey(q.code, q.channel);
    if (seen.has(`${q.day}:${key}`)) continue;
    seen.add(`${q.day}:${key}`);
    if (q.day !== today || q.state !== "limited" || q.cap == null) continue;
    const scope = q.scope?.trim();
    if (!scope || scope === defaultQuotaScope(q.code, q.shareClass, q.channel)) continue;
    rules[key] = [{ kind: "daily", state: q.state, limit: q.cap, effectiveOn: q.effective,
      pool: JSON.stringify(["CNY", q.hash || q.source, scope]), currency: "CNY", sourceUrl: q.source, locator: null }];
  }

  const installments: QuotaInstallment[] = [];
  for (const plan of plans.results as Plan[]) {
    const schedule = readDcaSchedule(plan);
    const recorded = (orders.results as Order[]).filter(order => order.planId === plan.id);
    for (const order of recorded) {
      if (order.status !== "pending" && order.status !== "settled") continue;
      const item = quotaInstallment({ ...plan, schedule }, { date: order.date, amount: order.cash, cutoffPeriod: order.cutoff, tDate: order.tDate ?? undefined });
      if (item.quotaDate === today) installments.push(item);
    }
    const first = plan.importedThrough && plan.importedThrough >= from ? shiftISO(plan.importedThrough, 1) : from;
    for (const due of dcaInstallments(schedule, first, today, recorded.map(order => order.date))) {
      if (!trading(due.date)) continue;
      const item = quotaInstallment({ ...plan, schedule }, due);
      if (item.quotaDate === today) installments.push(item);
      if (item.quotaDate > today || !trading(item.quotaDate)) continue;
      if (item.quotaDate === today && !overdue && !failure && !received) continue;
      if (!seen.has(`${item.quotaDate}:${quotaImpactKey(plan.symbol, plan.channelKind)}`)) {
        notice.gaps.push({ date: item.quotaDate, name: plan.name, code: plan.symbol, channel: plan.channelKind });
      }
    }
  }
  notice.gaps.sort((a, b) => b.date.localeCompare(a.date));
  if (trading(today)) {
    const { impacts } = assessQuotaImpacts({ today, rules, installments });
    const shared = impacts.filter(item => item.rule.pool && new Set(item.plans.map(m => m.id)).size > 1);
    if (!shared.length) return notice;
    // Receipts cover only the user's plans here. Before showing a numeric
    // warning, check the full public pool, including shares without a plan.
    const catalog = dashboard?.catalog ?? (await db.batch([db.prepare(QUOTE_CATALOG_SQL).bind()]))[0].results as CatalogRow[];
    const current = currentQuotaRows(catalog, today);
    const byCode = new Map(current.map(row => [row.code, row]));
    for (const { plans: members, rule, total, excess } of shared) {
      const pools = new Set(members.map(({ symbol, channelKind }) => {
        const row = byCode.get(symbol);
        if (!row || row.currency !== "CNY" || row[`${channelKind}DailyLimit`] !== rule.limit) return null;
        return documentedQuotaPool(row, channelKind);
      }));
      if (rule.limit == null || pools.has(null) || pools.size !== 1) continue;
      notice.conflicts.push({ date: today, funds: [...new Set(members.map(m => `${m.name}（${m.symbol}）`))],
        codes: [...new Set(members.map(m => m.symbol))],
        channels: [...new Set(members.map(m => m.channelKind))], total, limit: rule.limit, excess });
    }
  }
  return notice;
}
