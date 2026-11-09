import { formatMoney } from "@/lib/format";
import { sumMoney } from "@/lib/decimal";
import {
  QUOTA_CHANNELS, estimatePurchasableQuota, sharedQuotaPools, sumVerifiedQuota, type QuotaSummaryRow,
} from "@/lib/nasdaq-quota-summary";
import type { SalesChannel } from "@/lib/nasdaq-fund-sort";

export function QuotaTotals({ rows, visibleCodes, channel, today }: {
  rows: QuotaSummaryRow[];
  visibleCodes: ReadonlySet<string>;
  channel: SalesChannel;
  today: string;
}) {
  const total = estimatePurchasableQuota(rows);
  const direct = sumVerifiedQuota(rows.filter((row) => row.directStatus !== "unavailable"), "direct");
  const agency = sumVerifiedQuota(rows.filter((row) => row.agencyStatus !== "unavailable"), "agency");
  const visible = sumVerifiedQuota(rows, channel, visibleCodes);
  const shared = sharedQuotaPools(rows);
  const states = rows.flatMap((row) => QUOTA_CHANNELS.flatMap((kind) =>
    row[`${kind}Status`] === "unavailable" ? [] : [row[`${kind}TradeStatus`]]));
  const unknown = states.filter((state) => state == null).length;
  const paused = states.filter((state) => state === "paused").length;
  const open = states.filter((state) => state === "open").length;
  const cards = [
    { label: "今日可投额度 · 去重", value: direct.quotaGroups + agency.quotaGroups ? formatMoney(total.total) : "—",
      note: `有限额度或暂停已核验 ${total.coveredShares}/${total.totalShares} 只份额` },
    { label: "直销额度小计", value: direct.quotaGroups ? formatMoney(direct.total) : "—", note: `${direct.quotaGroups} 组有限额度` },
    { label: "代销额度小计", value: agency.quotaGroups ? formatMoney(agency.total) : "—", note: `${agency.quotaGroups} 组有限额度` },
    { label: "待核实规则", value: String(unknown), note: `${paused} 条暂停 · ${open} 条开放但未披露上限` },
  ];
  return <section className="space-y-3" aria-label="人民币场外额度统计">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>人民币场外 · 当前基金类型的全部渠道</span>
      <time dateTime={today}>{today} · 北京时间</time>
    </div>
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card, index) => <div key={card.label}
        className={`rounded-2xl border border-border px-5 py-4 ${index === 0 ? "bg-primary text-primary-foreground" : "bg-card"}`}>
        <dt className="text-sm font-medium">{card.label}</dt>
        <dd className="font-display mt-2 text-2xl font-semibold tabular-nums sm:text-3xl">{card.value}</dd>
        <p className={`mt-2 text-xs ${index === 0 ? "opacity-85" : "text-muted-foreground"}`}>{card.note}</p>
      </div>)}
    </dl>
    <div className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <p><strong className="font-semibold">当前筛选 · {channel === "direct" ? "直销" : "代销"}小计</strong>
        <span className="ml-3 font-mono tabular-nums">{visible.quotaGroups ? formatMoney(visible.total) : "—"}</span>
        <span className="ml-3 text-xs text-muted-foreground">{visibleCodes.size} 只人民币场外份额</span>
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
        {shared.size ? `直销和代销已核验共用 ${shared.size} 组额度（${formatMoney(sumMoney([...shared.values()]))}），合计仅计一次。` : ""}
        同一份额的渠道额度无法证实独立时取较高的一侧。待核实、暂停及未披露上限的规则不计入可投金额。
      </p>
    </div>
  </section>;
}
