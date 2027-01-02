import { QuotaLabel } from "./quota-clock";
import { FundMark } from "@/components/opaline/fund-mark";
import { formatMoney } from "@/lib/format";
import { estimatePurchasableQuota, hasQuotaConflict, QUOTA_CHANNELS, sumVerifiedQuota } from "@/lib/nasdaq-quota-summary";
import type { CatalogRow } from "@/server/funds/catalog";

// Rows are the same currentQuotaRows subset used by the radar subtotal.
// Count a share once across channels, even when its limit is shared.
function availability(row: CatalogRow) {
  const channels = QUOTA_CHANNELS.filter(channel => row[`${channel}Status`] !== "unavailable");
  let unknown = false;
  for (const channel of channels) {
    const state = row[`${channel}TradeStatus`];
    const limit = row[`${channel}DailyLimit`];
    if (state === "paused") continue;
    if (row[`${channel}Status`] === "verified") {
      if (state === "open" || (state === "limited" && limit != null && limit > 0)) return "open";
      if (state === "limited" && limit === 0) continue;
    }
    unknown = true;
  }
  return unknown ? "unknown" : "closed";
}

export function CompanySummary({ manager, index, rows, closed, planned, changedCodes }: {
  manager: string | null; index: number; rows: CatalogRow[]; closed: boolean;
  planned: number | null; changedCodes?: ReadonlySet<string>;
}) {
  const name = manager ?? `管理人待核实 · ${rows[0].code}`;
  const states = closed ? [] : rows.map(availability);
  const open = states.filter(state => state === "open").length;
  const count = rows.some(hasQuotaConflict) ? "共用额度待核实" : !open && states.includes("unknown") ? "申购待核实" : `可申购 ${open} 只`;
  const changed = !closed && rows.some(row => changedCodes?.has(row.code));
  const hasLimit = !closed && QUOTA_CHANNELS.some(channel => sumVerifiedQuota(rows, channel).quotaGroups > 0);
  const amount = hasLimit ? formatMoney(estimatePurchasableQuota(rows).total) : "—";
  return <>
    <FundMark name={manager ?? "?"} index={index} />
    <span className="company-title"><strong>{name}</strong>{changed && <span>额度变动</span>}</span>
    <span className="company-count">
      {closed ? `${rows.length} 只份额` : <QuotaLabel reference={rows.some(hasQuotaConflict) ? count : `${rows.length} 只份额`}>{count}</QuotaLabel>}
      {planned !== null && <span>已定投 {planned} 只</span>}
    </span>
    {!closed && <span className="company-limit"><QuotaLabel reference="当日参考">去重可投</QuotaLabel> <strong>{rows[0].currency === "USD" ? amount.replace("¥", "US$") : amount}</strong></span>}
  </>;
}
