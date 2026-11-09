import { isLegalDcaAccount, type DcaAccount, type DcaChannelKind, type DcaShareCandidate } from "./dca";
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
  return {
    status: params.planStatus === "active" || params.planStatus === "paused" || params.planStatus === "ended" ? params.planStatus : "all",
    channel: params.planChannel === "direct" || params.planChannel === "agency" ? params.planChannel : "all",
    detail: typeof params.platform === "string" && params.platform.length <= 100 && !/[\r\n]/.test(params.platform) ? params.platform : "all",
    query: typeof params.q === "string" ? params.q.trim().slice(0, 100) : "",
    scope: params.scope === "today" || params.scope === "week" ? params.scope : "all",
  };
}

export function dcaFilterHref(filters: Partial<DcaFilters> = {}) {
  const query = new URLSearchParams();
  if (filters.status && filters.status !== "all") query.set("planStatus", filters.status);
  if (filters.channel && filters.channel !== "all") {
    query.set("planChannel", filters.channel);
    if (filters.detail && filters.detail !== "all") query.set("platform", filters.detail);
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
