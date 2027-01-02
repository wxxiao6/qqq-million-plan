import { sumMoney } from "./decimal";
import { beijingDateISOFromInstant, isISODate } from "./format";
import { defaultQuotaScope, type ChannelKind } from "./quota-math";

export type QuotaSummaryRow = {
  code: string;
  shareClass?: string;
  currency?: string;
  directQuotaConflict?: boolean;
  agencyQuotaConflict?: boolean;
  directStatus: "verified" | "unverified" | "unavailable" | null;
  agencyStatus: "verified" | "unverified" | "unavailable" | null;
  directTradeStatus: "open" | "limited" | "paused" | null;
  agencyTradeStatus: "open" | "limited" | "paused" | null;
  directDailyLimit: number | null;
  agencyDailyLimit: number | null;
  directLimitScope: string | null;
  agencyLimitScope: string | null;
  agencyScopeSourceUrl?: string | null;
  directQuoteSourceUrl: string | null;
  agencyQuoteSourceUrl: string | null;
  directQuoteObservedAt?: string | null;
  agencyQuoteObservedAt?: string | null;
  directQuoteEffectiveOn?: string | null;
  agencyQuoteEffectiveOn?: string | null;
};

export const QUOTA_CHANNELS = ["direct", "agency"] as const;
export type QuotaState = "limited" | "open" | "paused" | "unknown";

export function quotaEvidenceUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function quotaRule(row: QuotaSummaryRow, channel: ChannelKind, today: string) {
  const availability = row[`${channel}Status`];
  const status = row[`${channel}TradeStatus`];
  const amount = row[`${channel}DailyLimit`];
  const observedAt = row[`${channel}QuoteObservedAt`];
  const effectiveOn = row[`${channel}QuoteEffectiveOn`];
  const source = quotaEvidenceUrl(row[`${channel}QuoteSourceUrl`]);
  // effectiveOn is the rule's start date; observedAt confirms it still applies today.
  const current = Boolean(source && observedAt && effectiveOn && isISODate(effectiveOn) &&
    effectiveOn <= today && beijingDateISOFromInstant(observedAt) === today);
  let state: QuotaState = "unknown";
  let limit: number | null = null;
  const conflict = Boolean(row[`${channel}QuotaConflict`]);
  if (availability !== "unavailable" && current && !conflict) {
    if (status === "paused") state = "paused";
    else if (availability === "verified" && (status === "open" || status === "limited")) {
      if (amount != null && Number.isFinite(amount) && amount >= 0) {
        state = "limited";
        limit = amount;
      } else if (status === "open" && amount == null) {
        state = "open";
      }
    }
  }
  return { state, limit, current, conflict, observedAt, effectiveOn, source };
}

/** Clear stale limits before sorting or subtracting today's personal use. */
export function currentQuotaRows<T extends QuotaSummaryRow>(rows: T[], today: string): T[] {
  return resolveQuotaPools(rows.map((row) => {
    const direct = quotaRule(row, "direct", today);
    const agency = quotaRule(row, "agency", today);
    return {
      ...row,
      directTradeStatus: direct.state === "unknown" ? null : direct.state,
      agencyTradeStatus: agency.state === "unknown" ? null : agency.state,
      directDailyLimit: direct.limit,
      agencyDailyLimit: agency.limit,
      directLimitScope: direct.current ? row.directLimitScope : null,
      agencyLimitScope: agency.current ? row.agencyLimitScope : null,
    };
  }));
}

/** A matching scope is shared only when the evidence and currency also match. */
export function documentedQuotaPool(row: QuotaSummaryRow, channel: ChannelKind) {
  if (row[`${channel}Status`] === "unavailable") return null;
  const scope = row[`${channel}LimitScope`]?.trim();
  const source = channel === "direct" ? row.directQuoteSourceUrl : row.agencyScopeSourceUrl ?? row.agencyQuoteSourceUrl;
  if (!scope || !source || scope === defaultQuotaScope(row.code, row.shareClass ?? "", channel)) return null;
  return JSON.stringify([row.currency ?? "CNY", source, scope]);
}

function finiteLimit(row: QuotaSummaryRow, channel: ChannelKind) {
  const limit = row[`${channel}DailyLimit`];
  return row[`${channel}Status`] === "verified" && row[`${channel}TradeStatus`] === "limited" &&
    limit != null && Number.isFinite(limit) && limit >= 0 ? limit : null;
}

/** Resolve the full catalog before any type, manager, search or status filter.
 * Preserve evidence and the conflicting channel, never an arbitrary minimum. */
function resolveQuotaPools<T extends QuotaSummaryRow>(rows: T[], channels: readonly ChannelKind[] = QUOTA_CHANNELS): T[] {
  const caps = new Map<string, number>();
  const conflicts = new Set<string>();
  for (const row of rows) {
    for (const channel of channels) {
      const limit = finiteLimit(row, channel);
      if (limit == null) continue;
      const pool = documentedQuotaPool(row, channel);
      if (!pool) continue;
      if (caps.has(pool) && caps.get(pool) !== limit) conflicts.add(pool);
      caps.set(pool, limit);
    }
  }
  if (!conflicts.size) return rows;
  return rows.map(row => {
    const result = { ...row };
    for (const channel of channels) {
      if (finiteLimit(row, channel) == null || !conflicts.has(documentedQuotaPool(row, channel) ?? "")) continue;
      result[`${channel}QuotaConflict`] = true;
      result[`${channel}TradeStatus`] = null;
      result[`${channel}DailyLimit`] = null;
    }
    return result;
  });
}

export function hasQuotaConflict(row: QuotaSummaryRow) {
  return row.agencyQuotaConflict || row.directQuotaConflict;
}

function finitePools(rows: QuotaSummaryRow[], channel: ChannelKind) {
  const pools = new Map<string, { limit: number; codes: Set<string> }>();
  for (const row of rows) {
    const limit = finiteLimit(row, channel);
    if (limit == null) continue;
    const key = documentedQuotaPool(row, channel) ?? JSON.stringify([row.currency ?? "CNY", channel, row.code]);
    const existing = pools.get(key);
    if (existing) {
      existing.codes.add(row.code);
    } else {
      pools.set(key, { limit, codes: new Set([row.code]) });
    }
  }
  return pools;
}

export function sumVerifiedQuota(rows: QuotaSummaryRow[], channel: ChannelKind, includedCodes?: ReadonlySet<string>) {
  rows = resolveQuotaPools(rows, [channel]);
  const included = includedCodes ? rows.filter((row) => includedCodes.has(row.code)) : rows;
  const pools = [...finitePools(rows, channel).values()].filter(({ codes }) =>
    !includedCodes || [...codes].some((code) => includedCodes.has(code)));
  const coveredShares = included.filter((row) => row[`${channel}Status`] !== "unavailable" &&
    (row[`${channel}TradeStatus`] === "paused" || finiteLimit(row, channel) != null)).length;
  return {
    total: sumMoney(pools.map((pool) => pool.limit)),
    quotaGroups: pools.length,
    coveredShares,
    totalShares: included.length,
  };
}

export function sharedQuotaPools(rows: QuotaSummaryRow[]) {
  rows = resolveQuotaPools(rows);
  const direct = finitePools(rows, "direct");
  const agency = finitePools(rows, "agency");
  const shared = new Map<string, number>();
  for (const [key, pool] of direct) {
    if (agency.has(key)) shared.set(key, pool.limit);
  }
  return shared;
}

/** Keep the conservative channel maximum when independence is unproven. */
export function estimatePurchasableQuota(rows: QuotaSummaryRow[]) {
  rows = resolveQuotaPools(rows);
  const parent = rows.map((_, index) => index);
  const root = (index: number): number => {
    while (parent[index] !== index) index = parent[index];
    return index;
  };
  const scopedGroups = new Map<string, number>();
  rows.forEach((row, index) => {
    for (const channel of QUOTA_CHANNELS) {
      const key = finiteLimit(row, channel) == null ? null : documentedQuotaPool(row, channel);
      if (!key) continue;
      const first = scopedGroups.get(key);
      if (first == null) scopedGroups.set(key, index);
      else parent[root(index)] = root(first);
    }
  });

  const groups = new Map<number, QuotaSummaryRow[]>();
  rows.forEach((row, index) => {
    const key = root(index);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  });
  const totals: number[] = [];
  for (const group of groups.values()) {
    const channels = QUOTA_CHANNELS.map((channel) =>
      sumMoney([...finitePools(group, channel)].map(([, pool]) => pool.limit)));
    totals.push(Math.max(...channels));
  }
  const coveredShares = rows.filter((row) => QUOTA_CHANNELS.some((channel) =>
    row[`${channel}Status`] !== "unavailable" && (row[`${channel}TradeStatus`] === "paused" || finiteLimit(row, channel) != null))).length;
  return { total: sumMoney(totals), coveredShares, totalShares: rows.length };
}
