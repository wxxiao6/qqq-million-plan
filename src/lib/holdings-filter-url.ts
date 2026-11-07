import type { HoldingSortOrder } from "./holdings-dashboard";
import type { HoldingFundScope } from "./fund-category";
import type { SalesChannelFilter } from "./sales-channel-filter";

export type HoldingsFilterState = { query: string; scope: HoldingFundScope; channel: SalesChannelFilter; detail: string; sort: HoldingSortOrder; range: 30 | 90 | 180 };

/** Update portfolio filters while preserving unrelated page parameters. */
export function holdingsFilterHref(search: string, state: HoldingsFilterState) {
  const params = new URLSearchParams(search);
  if (state.query.trim()) params.set("q", state.query.trim()); else params.delete("q");
  if (state.scope !== "all") params.set("scope", state.scope); else params.delete("scope");
  if (state.channel !== "all") params.set("channel", state.channel); else params.delete("channel");
  if (state.channel !== "all" && state.detail !== "all") params.set("detail", state.detail); else params.delete("detail");
  if (state.sort !== "value") params.set("sort", state.sort); else params.delete("sort");
  if (state.range !== 90) params.set("range", String(state.range)); else params.delete("range");
  return `/holdings/manage${params.size ? `?${params.toString()}` : ""}`;
}
