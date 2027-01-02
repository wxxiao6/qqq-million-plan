import { purchaseAccountFilter, type PurchaseAccountFilter } from "./purchase-platform";

export const RECORD_STATES = ["pending", "settled", "failed", "cancelled"] as const;
export type RecordState = typeof RECORD_STATES[number];
export const RECORD_STATE_LABELS: Record<RecordState, string> = {
  pending: "在途",
  settled: "已入账",
  failed: "申购失败",
  cancelled: "已撤单",
};

export function recordAmountLabel(row: { status: RecordState; automatic: number; debitVerified?: number }) {
  if (row.status === "failed" || row.status === "cancelled") return "原申请";
  if (row.automatic) return "计划记账";
  return row.debitVerified === 0 ? "未核实金额" : "实际扣款";
}

export const debitLabels = { unverified: "实扣未核实", verified: "实扣已核实" };
export const shareLabels = { estimated: "估算份额", confirmed: "平台确认份额" };

export function shareStatus(row: { status: RecordState; shares: number | null; sharesEstimated: number; executionOn: string | null; confirmedOn: string | null }) {
  if (row.status !== "settled") return "";
  if (row.sharesEstimated) return "estimated";
  return row.shares != null && row.executionOn && row.confirmedOn ? "confirmed" : "";
}

export type RecordFilters = {
  debit: keyof typeof debitLabels | "";
  shares: keyof typeof shareLabels | "";
  account: PurchaseAccountFilter | "";
  month: string;
  fund: string;
  status: RecordState | "";
  page: number;
  batch?: string;
};

export type RecordSearch = Record<string, string | string[] | undefined>;

export const recordQueryRules = {
  account: (value: string) => purchaseAccountFilter(value) != null,
  month: (value: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value),
  fund: (value: string) => value.length <= 100 && !/[\r\n]/.test(value) && value.trim().length > 0,
  status: (value: string) => RECORD_STATES.includes(value as RecordState),
  debit: (value: string) => Object.hasOwn(debitLabels, value),
  shares: (value: string) => Object.hasOwn(shareLabels, value),
  batch: (value: string) => /^[0-9a-f]{64}$/.test(value),
  page: (value: string) => /^[1-9]\d{0,4}$/.test(value),
};

export function parseRecordFilters(search: RecordSearch): RecordFilters {
  function valueFor(key: keyof typeof recordQueryRules) {
    const value = search[key];
    return typeof value === "string" && recordQueryRules[key](value) ? value.trim() : "";
  }
  return {
    account: purchaseAccountFilter(valueFor("account")) ?? "",
    month: valueFor("month"),
    fund: valueFor("fund"),
    status: valueFor("status") as RecordFilters["status"],
    debit: valueFor("debit") as RecordFilters["debit"],
    shares: valueFor("shares") as RecordFilters["shares"],
    page: Number(valueFor("page")) || 1,
    ...(valueFor("batch") && { batch: valueFor("batch") }),
  };
}

export function parseRecordQuery(query: URLSearchParams): RecordFilters {
  return parseRecordFilters(Object.fromEntries(Object.keys(recordQueryRules).map((key) => {
    const values = query.getAll(key);
    return [key, values.length === 1 ? values[0] : undefined];
  })));
}

export function recordsHref(filters: RecordFilters, path = "/records") {
  const params = new URLSearchParams();
  for (const key of ["account", "month", "fund", "status", "debit", "shares", "batch"] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (path === "/records" && filters.page > 1) params.set("page", String(filters.page));
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
