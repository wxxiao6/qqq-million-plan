import { isLegalDcaAccount, resolveDcaDestination, type DcaPlanView } from "./dca";
import { nextDcaInstallment, type DcaInstallment } from "./dca-schedule";
import { decimal, roundMoney, sumMoney } from "./decimal";
import { beijingDateISOFromInstant, isISODate } from "./format";
import { currentQuotaRows, documentedQuotaPool, QUOTA_CHANNELS, quotaEvidenceUrl, quotaRule, type QuotaSummaryRow } from "./nasdaq-quota-summary";
import { purchasePlatform } from "./purchase-platform";
import { scheduledMarketClosure } from "./us-stock-session";
import { subscriptionDate } from "./subscription-date";
import { defaultQuotaScope, type ChannelKind } from "./quota-math";

export type QuotaObservation = {
  code: string; shareClass: string; channel: ChannelKind; currency: string; status: "open" | "limited" | "paused";
  limit: number | null; scope: string | null; effectiveOn: string; observedAt: string; sourceUrl: string;
  sourceType: string; publishedAt: string | null; locator: string | null;
};

type QuotaImpactFund = QuotaSummaryRow & { name: string; venue: string; shareClass: string; currency: string };
export type DatedQuotaRule = {
  kind: "daily" | "announced"; state: "limited" | "open" | "paused"; limit: number | null;
  effectiveOn: string; sourceUrl: string; locator: string | null; pool: string | null; currency: string;
};
export type QuotaRuleIndex = Record<string, DatedQuotaRule[]>;

export function quotaImpactKey(code: string, channel: ChannelKind) {
  return `${code}:${channel}`;
}

function observedRule(observation: QuotaObservation, today: string): DatedQuotaRule | null {
  const { code, shareClass, channel, currency, status, effectiveOn, observedAt, publishedAt, sourceType, locator } = observation;
  const sourceUrl = quotaEvidenceUrl(observation.sourceUrl);
  const observedDay = beijingDateISOFromInstant(observedAt);
  const publishedDay = publishedAt ? beijingDateISOFromInstant(publishedAt) : null;
  if (!sourceUrl || !observedDay || observedDay > today || observedDay >= effectiveOn || !isISODate(effectiveOn) ||
    (publishedAt && (!publishedDay || publishedDay > today || publishedDay >= effectiveOn)) ||
    (sourceType !== "announcement_pdf" && sourceType !== "official_page")) return null;
  const limit = status === "paused" ? 0 : observation.limit;
  if (limit == null ? status !== "open" : !Number.isFinite(limit) || limit < 0) return null;
  const scope = observation.scope?.trim();
  const pool = scope && scope !== defaultQuotaScope(code, shareClass, channel) ?
    JSON.stringify([currency, observation.sourceUrl, scope]) : null;
  return { kind: "announced", state: status === "paused" ? "paused" : limit == null ? "open" : "limited",
    limit, effectiveOn, sourceUrl, locator, pool, currency };
}

/** Today's collection is date-specific. Only independently dated notices extend into future days. */
export function buildQuotaRuleIndex(funds: QuotaImpactFund[], observations: QuotaObservation[], today: string, marketClosed = false): QuotaRuleIndex {
  const index: QuotaRuleIndex = {};
  const fundByCode = new Map(currentQuotaRows(funds.filter((fund) => fund.venue === "otc"), today).map((fund) => [fund.code, fund]));
  const closed = marketClosed || scheduledMarketClosure(today);
  for (const fund of closed ? [] : fundByCode.values()) {
    for (const channel of QUOTA_CHANNELS) {
      const daily = quotaRule(fund, channel, today);
      if (daily.state === "unknown" || !daily.source) continue;
      index[quotaImpactKey(fund.code, channel)] = [{
        kind: "daily", state: daily.state, limit: daily.state === "paused" ? 0 : daily.limit, effectiveOn: today,
        sourceUrl: daily.source, locator: null, pool: documentedQuotaPool(fund, channel), currency: fund.currency,
      }];
    }
  }
  for (const observation of observations) {
    const { code, channel, shareClass, currency, effectiveOn } = observation;
    const fund = fundByCode.get(code);
    if (!fund || fund.shareClass !== shareClass || fund.currency !== currency || effectiveOn < today) continue;
    if (effectiveOn === today && (closed || fund[`${channel}QuotaConflict`])) continue;
    const availability = fund[`${channel}Status`];
    if (availability === "unavailable" || (observation.status !== "paused" && availability !== "verified")) continue;
    const dated = observedRule(observation, today);
    if (!dated) continue;
    const key = quotaImpactKey(code, channel);
    const rules = index[key] ??= [];
    if (!rules.some((rule) => rule.kind === "announced" && rule.effectiveOn === dated.effectiveOn)) rules.push(dated);
  }
  return index;
}

type PlanIdentity = Pick<DcaPlanView, "id" | "symbol" | "name" | "channelKind" | "account" | "platformKey" | "schedule">;
export type QuotaInstallment = PlanIdentity & { date: string; quotaDate: string; amount: number; platform: ReturnType<typeof purchasePlatform> };
export type QuotaImpactContext = { today: string; rules: QuotaRuleIndex; installments: QuotaInstallment[] };

export function quotaInstallment(
  plan: PlanIdentity,
  installment: Pick<DcaInstallment, "date" | "amount" | "cutoffPeriod" | "tDate">,
  platform = purchasePlatform(plan, {}),
): QuotaInstallment {
  const { id, symbol, name, channelKind, account, platformKey } = plan;
  return { id, symbol, name, channelKind, account, ...(platformKey && { platformKey }), platform, date: installment.date, amount: installment.amount,
    quotaDate: installment.tDate ?? subscriptionDate(installment.date, installment.cutoffPeriod ?? "before_15", plan.schedule?.closedDays) };
}

export function nextQuotaInstallments(
  plans: DcaPlanView[],
  records: { planId: number; status: string; executionOn: string | null; recordedOn: string | null }[],
  today: string,
  managers: Record<string, string> = {},
  platformNames: Record<string, string> = {},
) {
  const booked = new Map<number, string[]>();
  for (const record of records) {
    const date = record.executionOn ?? record.recordedOn;
    if (!date || (record.status !== "pending" && record.status !== "settled")) continue;
    const dates = booked.get(record.planId) ?? [];
    dates.push(date);
    booked.set(record.planId, dates);
  }
  return plans.flatMap((plan) => {
    const next = nextDcaInstallment(plan, today, booked.get(plan.id));
    return next ? [quotaInstallment(plan, next, purchasePlatform(plan, managers, platformNames))] : [];
  });
}

function ruleOn(rules: DatedQuotaRule[], date: string, today: string) {
  if (date === today) {
    const daily = rules.find((rule) => rule.kind === "daily");
    if (daily) return daily;
  }
  return rules.reduce<DatedQuotaRule | null>((selected, rule) =>
    rule.kind === "announced" && rule.effectiveOn <= date && (!selected || rule.effectiveOn > selected.effectiveOn) ? rule : selected, null);
}

export type QuotaImpact = {
  key: string; rule: DatedQuotaRule; quotaDate: string; plans: QuotaInstallment[]; total: number; excess: number;
};
export type QuotaAssessment = { plan: QuotaInstallment; rule: DatedQuotaRule | null };

export function hasValidQuotaPlatform(plan: QuotaInstallment) {
  return plan.platformKey ? resolveDcaDestination(plan.channelKind, plan.account, plan.platformKey).ok
    : isLegalDcaAccount(plan.channelKind, plan.account);
}

export function assessQuotaImpacts({ today, rules, installments }: QuotaImpactContext) {
  const assessments: QuotaAssessment[] = [];
  const pools = new Map<string, { rule: DatedQuotaRule; quotaDate: string; plans: QuotaInstallment[] }>();
  for (const plan of installments) {
    const cell = quotaImpactKey(plan.symbol, plan.channelKind);
    const rule = hasValidQuotaPlatform(plan) ? ruleOn(rules[cell] ?? [], plan.quotaDate, today) : null;
    assessments.push({ plan, rule });
    if (!rule || rule.limit == null || rule.currency !== "CNY") continue;
    const key = JSON.stringify([plan.quotaDate, rule.state, rule.pool ?? cell]);
    const pool = pools.get(key) ?? { rule, quotaDate: plan.quotaDate, plans: [] };
    if (rule.limit < (pool.rule.limit ?? Infinity)) pool.rule = rule;
    pool.plans.push(plan);
    pools.set(key, pool);
  }
  const impacts = [...pools].flatMap(([key, pool]): QuotaImpact[] => {
    const total = sumMoney(pool.plans.map((plan) => plan.amount));
    const excess = roundMoney(decimal(total).minus(pool.rule.limit ?? 0));
    return excess > 0 ? [{ key, ...pool, total, excess }] : [];
  }).sort((a, b) => a.quotaDate.localeCompare(b.quotaDate) || b.excess - a.excess);
  return { assessments, impacts };
}

export function quotaEditAssessment(context: QuotaImpactContext, plan: DcaPlanView, adjusted: DcaInstallment | null, effectiveOn: string) {
  const existing = context.installments.find((item) => item.id === plan.id);
  if (!existing) return null;
  const projected = adjusted && existing.date >= effectiveOn ? quotaInstallment(plan, adjusted, existing.platform) : existing;
  const installments = context.installments.map((item) => item.id === plan.id ? projected : item);
  const { assessments, impacts } = assessQuotaImpacts({ ...context, installments });
  const assessment = assessments.find((item) => item.plan.id === plan.id);
  return assessment ? { ...assessment, impact: impacts.find((item) => item.plans.some((member) => member.id === plan.id)) } : null;
}
