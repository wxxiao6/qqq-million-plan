import { beijingDateISOFromInstant, beijingTodayISO, isISODate } from "./format";
import { documentedQuotaPool, QUOTA_CHANNELS, type QuotaSummaryRow, type quotaRule } from "./nasdaq-quota-summary";
import type { SalesChannel } from "./nasdaq-fund-sort";
import { scheduledMarketClosure } from "./us-stock-session";

export type TrialMember = {
  code: string;
  shareClass: string;
  channel: SalesChannel;
  limit: number | null;
};

/** Build membership once from all current rows, before reducing the view. */
export function quotaScopes(rows: (QuotaSummaryRow & { shareClass: string })[]) {
  const scopes = new Map<string, TrialMember[]>();
  for (const row of rows) {
    for (const channel of QUOTA_CHANNELS) {
      if (row[`${channel}TradeStatus`] !== "limited") continue;
      const key = documentedQuotaPool(row, channel);
      if (!key) continue;
      const pool = scopes.get(key) ?? [];
      pool.push({ code: row.code, shareClass: row.shareClass, channel, limit: row[`${channel}DailyLimit`] });
      scopes.set(key, pool);
    }
  }
  return scopes;
}

export type TrialRule =
  | { kind: "reference"; limitCents: number; scope: string }
  | { kind: "unavailable"; title: string; detail: string };

function unavailable(title: string, detail: string) {
  return { kind: "unavailable" as const, title, detail };
}

// Check on the server and again when opening or resuming a long-lived tab.
// A quote for today is never carried forward to another subscription date.
export type QuotaWindow = "current" | "reference" | "expired" | "closed";

export function quotaWindow(day: string, marketClosed: boolean, now: Date): QuotaWindow {
  if (!isISODate(day) || day !== beijingTodayISO(now)) return "expired";
  if (marketClosed || scheduledMarketClosure(day)) return "closed";
  return now.getTime() >= Date.parse(day + "T15:00:00+08:00") ? "reference" : "current";
}

export function trialDayIssue(day: string, marketClosed: boolean, now: Date) {
  const period = quotaWindow(day, marketClosed, now);
  if (period === "expired") {
    return unavailable("适用日待确认", "页面日期与北京时间不符，请刷新后核对当日额度。");
  }
  if (period === "closed") {
    return unavailable("当日休市", "下一交易日的额度尚未确认，请在开放日重新核对。");
  }
  if (period === "reference") {
    return unavailable("已过当日受理时间", "北京时间 15:00 起，公开限额仅供当日参考。请核对购买平台的申购归属日和对应额度。");
  }
  return null;
}

export function trialRule(
  rule: ReturnType<typeof quotaRule>, day: string, verified: boolean, channel: SalesChannel, members: TrialMember[] = [],
): TrialRule {
  const observed = rule.observedAt && beijingDateISOFromInstant(rule.observedAt);
  if (observed && observed < day) {
    return unavailable("额度已过期", `最近核实日期为 ${observed}，不能用于 ${day} 的试算。`);
  }
  if (!rule.current) return unavailable("额度待核实", "缺少当日有效的公开规则，暂时无法判断是否超限。");
  if (rule.state === "paused") return unavailable("暂停申购", "该渠道已暂停申购，请向购买平台核对定投是否受理。");
  if (!verified) return unavailable("销售渠道待核实", "尚未核实该份额在此渠道的销售资格，不能据此判断定投额度。");
  if (rule.conflict || (rule.state === "limited" && members.some(member => member.limit !== rule.limit))) {
    return unavailable("共用额度待核实", "同一额度的公开上限不一致，请先向购买平台核实。");
  }
  if (rule.state === "open") return unavailable("上限未披露", "开放申购不代表不限额，请向购买平台核对单日上限。");
  if (rule.limit === 0) return unavailable("当日限额为零", "该渠道的公开上限为零，请核对购买平台的最新规则。");
  const limitCents = rule.limit == null ? null : parseTrialCents(String(rule.limit));
  if (rule.state !== "limited" || !limitCents) {
    return unavailable("额度待核实", "缺少可核实的单日上限，暂时无法判断是否超限。");
  }
  const label = (value: SalesChannel) => value === "agency" ? "代销" : "直销";
  const singleChannel = members.every(item => item.channel === channel);
  const scope = members.length < 2
    ? `仅按本份额${label(channel)}的公开上限试算，其他渠道或份额未确认共用。`
    : singleChannel
      ? `${label(channel)}共用额度 · ` + members.map(item => `${item.code} ${item.shareClass}`).join("、")
      : "共用额度 · " + members.map(item => `${item.code} ${item.shareClass} ${label(item.channel)}`).join("、");
  return { kind: "reference", limitCents, scope };
}

// Parse the decimal digits directly. Even the sum of two maxima fits safely in integer cents.
export function parseTrialCents(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d{1,13}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole + fraction.padEnd(2, "0"));
}

export function calculateTrial(limitCents: number, usedCents: number, proposedCents: number) {
  const total = usedCents + proposedCents;
  const over = Math.max(0, total - limitCents);
  const available = Math.max(0, limitCents - usedCents);
  return {
    total, over, remaining: Math.max(0, limitCents - total),
    adjustment: over > 0 && available > 0 ? available : null,
  };
}
