import { recordQueryRules } from "./record-filters";
import { isSafePlatformDetail } from "./purchase-platform";
import { FUND_THEME_LABELS } from "./fund-theme";
import { researchPaths } from "./research-paths";

type QueryValue = string | string[] | undefined;
type Filter = (value: string) => boolean;
type Destination = { label: string; filters?: Record<string, Filter> };

const oneOf = (...values: string[]): Filter => (value) => values.includes(value);
const isRecordId: Filter = (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0;

const holdingsFilters = { fund: (value: string) => /^\d{6}$/.test(value), account: (value: string) => value === "agency" || recordQueryRules.account(value) };

const DESTINATIONS: Record<string, Destination> = {
  "/": { label: "总览" },
  "/market": { label: "行情" },
  "/market/temperature": { label: "纳指温度计" },
  ...Object.fromEntries(researchPaths.map((path) => [path, { label: "纳指策略实验室" }])),
  "/holdings": { label: "收益与持仓", filters: holdingsFilters },
  "/holdings/manage": { label: "收益与持仓", filters: holdingsFilters },
  "/dca": {
    label: "我的定投",
    filters: {
      record: isRecordId,
      add: oneOf("1"),
      symbol: (value) => /^\d{6}$/.test(value),
      channel: oneOf("direct", "agency"),
      account: oneOf("gf_direct", "alipay", "cmb", "jd"),
      planStatus: oneOf("all", "active", "paused", "ended"),
      planChannel: oneOf("all", "direct", "agency"),
      platform: isSafePlatformDetail,
      q: (value) => value.length <= 100 && !/[\r\n]/.test(value),
      scope: oneOf("today", "week"),
    },
  },
  "/records": { label: "投资记录", filters: recordQueryRules },
  "/quota": {
    label: "额度雷达",
    filters: {
      channel: oneOf("direct", "agency"),
      currency: oneOf("CNY", "USD"),
      usdChannel: oneOf("direct", "agency"),
      sort: oneOf("quota", "quota_asc", "tracking_asc", "tracking_desc"),
      type: oneOf("all", ...Object.keys(FUND_THEME_LABELS)),
      q: value => value.length <= 100 && !/[\r\n]/.test(value),
      status: oneOf("all", "open", "unknown", "paused"),
    },
  },
};
// Only add entries after their destination is implemented.
export const INVESTMENT_NAV = ["/", "/market", "/holdings", "/dca", "/quota", "/records"].map((href) => ({
  href,
  label: DESTINATIONS[href].label,
}));
const DEFAULT_DESTINATION = "/";

export function resolveLoginDestination(next: QueryValue) {
  const candidate = typeof next === "string" && next.length <= 1024 && !/[#\\]/.test(next)
    ? next
    : DEFAULT_DESTINATION;
  const queryStart = candidate.indexOf("?");
  const path = queryStart === -1 ? candidate : candidate.slice(0, queryStart);
  const href = Object.hasOwn(DESTINATIONS, path) ? path : DEFAULT_DESTINATION;
  const destination = DESTINATIONS[href];
  const incoming = href === path && queryStart !== -1 ? new URLSearchParams(candidate.slice(queryStart + 1)) : null;
  const filtered = new URLSearchParams();
  for (const [key, validate] of Object.entries(destination.filters ?? {})) {
    const values = incoming?.getAll(key);
    if (values?.length === 1 && validate(values[0])) filtered.set(key, values[0]);
  }
  const query = filtered.toString();
  return { href: query ? `${href}?${query}` : href, label: destination.label };
}

export function loginHref(next: string) {
  return `/login?next=${encodeURIComponent(resolveLoginDestination(next).href)}`;
}
