import { isLegalDcaAccount, type DcaAccount, type DcaChannelKind, type DcaShareCandidate } from "./dca";
import { isSafePlatformDetail, normalizeDirectPlatformDetail } from "./purchase-platform";
import type { SalesChannelFilter } from "./sales-channel-filter";

type Query = Record<string, string | string[] | undefined>;
export type DcaFilters = {
  status: "all" | "active" | "paused" | "ended";
  channel: SalesChannelFilter;
  detail: string;
  query: string;
  scope: "all" | "today" | "week";
};

export function readDcaFilters(params: Query): DcaFilters {
  const channel = params.planChannel === "direct" || params.planChannel === "agency" ? params.planChannel : "all";
  const detail = typeof params.platform === "string" && isSafePlatformDetail(params.platform) ? params.platform : "all";
  return {
    // The plan page opens on plans that can still run. Paused and ended plans
    // remain in the data model and history views, but are not the default list.
    status: params.planStatus === "paused" || params.planStatus === "ended" ? params.planStatus : "active",
    channel,
    detail: channel === "direct" && detail !== "all" ? normalizeDirectPlatformDetail(detail) : detail,
    query: typeof params.q === "string" ? params.q.trim().slice(0, 100) : "",
    scope: params.scope === "today" || params.scope === "week" ? params.scope : "all",
  };
}

export function dcaFilterHref(filters: Partial<DcaFilters> = {}) {
  const query = new URLSearchParams();
  if (filters.status && filters.status !== "all") query.set("planStatus", filters.status);
  if (filters.channel && filters.channel !== "all") {
    query.set("planChannel", filters.channel);
    if (filters.detail && filters.detail !== "all") query.set("platform", filters.channel === "direct" ? normalizeDirectPlatformDetail(filters.detail) : filters.detail);
  }
  if (filters.query) query.set("q", filters.query);
  if (filters.scope && filters.scope !== "all") query.set("scope", filters.scope);
  const value = query.toString();
  return value ? `/dca?${value}` : "/dca";
}

export type DcaAddPrefill = { key: string; channel: DcaChannelKind; account: DcaAccount };

export function dcaAddHref(symbol: string, channel: DcaChannelKind, account: DcaAccount) {
  return `/dca?${new URLSearchParams({ add: "1", symbol, channel, account })}`;
}

export function resolveDcaAddPrefill(params: Query, candidates: DcaShareCandidate[], isAvailable: (candidate: DcaShareCandidate, channel: DcaChannelKind) => boolean): DcaAddPrefill | null {
  if (params.add !== "1" || typeof params.symbol !== "string" || !/^\d{6}$/.test(params.symbol)) return null;
  const { channel, account } = params;
  if ((channel !== "direct" && channel !== "agency") || typeof account !== "string" || !isLegalDcaAccount(channel, account)) return null;
  const candidate = candidates.find((item) => item.symbol === params.symbol);
  return candidate && isAvailable(candidate, channel) ? { key: candidate.key, channel, account: account as DcaAccount } : null;
}
