import { ChevronDown } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { sumMoney } from "@/lib/decimal";
import {
  estimatePurchasableQuota, sharedQuotaPools, sumVerifiedQuota, type QuotaSummaryRow,
} from "@/lib/nasdaq-quota-summary";
import type { SalesChannel } from "@/lib/nasdaq-fund-sort";

export function QuotaTotals({ rows, visibleCodes, channel, today, compact = false, merged = false, marketClosed = false }: {
  compact?: boolean;
  merged?: boolean;
  marketClosed?: boolean;
  rows: QuotaSummaryRow[];
  visibleCodes: ReadonlySet<string>;
  channel: SalesChannel;
  today: string;
}) {
  const total = estimatePurchasableQuota(rows);
  const direct = sumVerifiedQuota(rows.filter((row) => row.directStatus !== "unavailable"), "direct");
  const agency = sumVerifiedQuota(rows.filter((row) => row.agencyStatus !== "unavailable"), "agency");
  const visible = merged
    ? estimatePurchasableQuota(rows.filter((row) => visibleCodes.has(row.code)))
    : sumVerifiedQuota(rows, channel, visibleCodes);
  const visibleQuotaGroups = "quotaGroups" in visible ? Number(visible.quotaGroups) : 0;
  const visibleHasQuota = merged
    ? rows.some((row) => visibleCodes.has(row.code) &&
        ((row.directTradeStatus === "limited" && row.directDailyLimit != null) ||
          (row.agencyTradeStatus === "limited" && row.agencyDailyLimit != null)))
    : visibleQuotaGroups > 0;
  const shared = sharedQuotaPools(rows);
  if (!rows.length) return null;
  if (marketClosed) {
    if (compact) return <details className="quota-overview phone-panel" aria-label="人民币场外额度统计">
      <summary>
        <span>人民币场外 · 今日全部额度休市</span>
        <strong>休市</strong><ChevronDown size={16} />
      </summary>
      <p>美股休市，今日不执行定投，也不计算可投金额。</p>
    </details>;
    return <section className="space-y-3" aria-label="人民币场外额度统计">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>人民币场外 · 今日全部额度休市</span>
        <time dateTime={today}>{today} · 北京时间</time>
      </div>
      <div className="rounded-2xl border border-border bg-card px-5 py-4">
        <h3 className="text-base font-semibold">今日全部额度休市</h3>
        <p className="mt-2 text-xs text-muted-foreground">美股休市，今日不执行定投，也不计算可投金额。</p>
      </div>
    </section>;
  }
  if (!rows.some(row => row.directTradeStatus || row.agencyTradeStatus)) return <section aria-label="人民币场外额度统计" className="dark-metric rounded-2xl px-5 py-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-base font-semibold">人民币场外 · 暂无可核实额度</h3><time className="text-xs text-muted-foreground" dateTime={today}>{today} · 北京时间</time></div>
    <p className="mt-2 text-xs text-muted-foreground">当前类型共 {rows.length} 只份额，直销和代销都缺少有效规则。暂不计算可投金额，缺少数据不代表额度为零。</p>
  </section>;
  const cards = [
    { label: "今日可投额度 · 去重", value: direct.quotaGroups + agency.quotaGroups ? formatMoney(total.total) : "—",
      note: `有限额度或暂停已核验 ${total.coveredShares}/${total.totalShares} 只份额` },
    { label: "直销额度小计", value: direct.quotaGroups ? formatMoney(direct.total) : "—", note: `${direct.quotaGroups} 组有限额度` },
    { label: "代销额度小计", value: agency.quotaGroups ? formatMoney(agency.total) : "—", note: `${agency.quotaGroups} 组有限额度` },
  ];
  if (compact) return <details className="quota-overview phone-panel" aria-label="人民币场外额度统计">
    <summary>
      <span>人民币场外 · {merged ? "全部渠道" : channel === "direct" ? "直销" : "代销"}筛选小计</span>
      <strong>{visibleHasQuota ? formatMoney(visible.total) : "—"}</strong><ChevronDown size={16} />
    </summary>
    <p>当前类型 · 全部渠道 · {today} 北京时间</p>
    <dl>{cards.map(card => <div key={card.label}><dt>{card.label}</dt><dd>{card.value}</dd><dd>{card.note}</dd></div>)}</dl>
    <p>{shared.size > 0 && `共用额度 ${shared.size} 组（${formatMoney(sumMoney([...shared.values()]))}），合计仅计一次。`}无法证实渠道独立时取较高值。待核实、暂停及未披露上限的规则不计入可投金额。</p>
  </details>;
  return <section className="space-y-3" aria-label="人民币场外额度统计">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>人民币场外 · 当前基金类型的全部渠道</span>
      <time dateTime={today}>{today} · 北京时间</time>
    </div>
    <dl className="grid gap-3 pc:grid-cols-3">
      {cards.map((card, index) => <div key={card.label}
        className={`rounded-2xl border border-border px-5 py-4 ${index === 0 ? "dark-metric" : "bg-card"}`}>
        <dt className="text-sm font-medium">{card.label}</dt>
        <dd className="font-display mt-2 text-2xl font-semibold tabular-nums pc:text-3xl">{card.value}</dd>
        <p className={`mt-2 text-xs ${index === 0 ? "opacity-85" : "text-muted-foreground"}`}>{card.note}</p>
      </div>)}
    </dl>
    <div className="px-1 text-sm">
    <p><strong className="font-semibold">当前筛选 · {merged ? "全部渠道" : channel === "direct" ? "直销" : "代销"}小计</strong>
        <span className="ml-3 font-mono tabular-nums">{visibleHasQuota ? formatMoney(visible.total) : "—"}</span>
        <span className="ml-3 text-xs text-muted-foreground">{visibleCodes.size} 只人民币场外份额</span>
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
        {shared.size ? `直销和代销已核验共用 ${shared.size} 组额度（${formatMoney(sumMoney([...shared.values()]))}），合计仅计一次。` : ""}
        同一份额的渠道额度无法证实独立时取较高的一侧。待核实、暂停及未披露上限的规则不计入可投金额。
      </p>
    </div>
  </section>;
}
