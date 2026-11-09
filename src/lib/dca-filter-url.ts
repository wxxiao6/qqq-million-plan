import type { SalesChannelFilter } from "./sales-channel-filter";

export type DcaFilterState = { status: "active" | "paused" | "ended"; channel: SalesChannelFilter; detail: string; fundCode: string };

/** Update only DCA filters and preserve unrelated deep-link parameters. */
export function dcaFilterHref(search: string, state: DcaFilterState) {
  const params = new URLSearchParams(search);
  if (state.fundCode) params.set("symbol", state.fundCode); else params.delete("symbol");
  if (state.channel !== "all") params.set("channel", state.channel); else params.delete("channel");
  params.delete("account"); params.delete("detail");
  if (state.channel === "agency" && ["alipay", "cmb", "jd", "other"].includes(state.detail)) params.set("account", state.detail);
  else if (state.channel !== "all" && state.detail !== "all") params.set("detail", state.detail);
  if (state.status !== "active") params.set("status", state.status); else params.delete("status");
  return `/dca${params.size ? `?${params.toString()}` : ""}`;
}
