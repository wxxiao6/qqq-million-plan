import { quotaWindow } from "@/lib/quota-trial";
import { QuotaClock, QuotaLabel } from "./quota-clock";
import { formatMoney } from "@/lib/format";
import { sumMoney } from "@/lib/decimal";
import {
  currentQuotaRows, estimatePurchasableQuota, hasQuotaConflict, sharedQuotaPools, sumVerifiedQuota, type QuotaSummaryRow,
} from "@/lib/nasdaq-quota-summary";

export function QuotaTotals({ rows, visibleCodes, today, typeLabel, filtered, usdCount, currency = "CNY", marketClosed }: {
  rows: QuotaSummaryRow[];
  visibleCodes: ReadonlySet<string>;
  today: string;
  typeLabel: string;
  filtered: boolean;
  usdCount: number;
  currency?: "CNY" | "USD";
  marketClosed?: boolean;
}) {
  if (!rows.length || !visibleCodes.size) return null;
  const date = <time dateTime={today}>{today} · 北京时间</time>;
  if (marketClosed) return <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
    <span>{typeLabel} · {currency === "USD" ? "美元" : "人民币"}场外</span>{date}
  </div>;

  const label = currency === "USD" ? "美元" : "人民币";
  const money = (n: number) => currency === "CNY" ? formatMoney(n) : formatMoney(n).replace("¥","US$");
  rows = currentQuotaRows(rows, today);
  const total = estimatePurchasableQuota(rows);
  const direct = sumVerifiedQuota(rows.filter((row) => row.directStatus !== "unavailable"), "direct");
  const agency = sumVerifiedQuota(rows.filter((row) => row.agencyStatus !== "unavailable"), "agency");
  const shared = sharedQuotaPools(rows);
  const visibleRows = rows.filter((row) => visibleCodes.has(row.code));
  const subset = filtered || visibleRows.length !== rows.length;
  const visible = subset ? estimatePurchasableQuota(visibleRows) : total;
  const directLimit = (subset ? sumVerifiedQuota(visibleRows, "direct") : direct).quotaGroups > 0;
  const agencyLimit = (subset ? sumVerifiedQuota(visibleRows, "agency") : agency).quotaGroups > 0;
  const allAmount = direct.quotaGroups || agency.quotaGroups ? money(total.total) : "—";
  const conflict = visibleRows.some(hasQuotaConflict);
  const note = !conflict && !directLimit && !agencyLimit ? "暂无可计入的限额，请查看渠道状态。" :
    subset && directLimit !== agencyLimit ? `仅计入已核实的${directLimit ? "直销" : "代销"}限额。` : null;

  return <section aria-label={label + "场外额度统计"} className="radar-totals">
    <QuotaClock day={today} initial={quotaWindow(today, false, new Date())}>
      <p className="quota-note col-span-full">公开限额 · 适用日 {today} · <QuotaLabel reference="仅供当日参考，请重新核对申购归属日">北京时间 15:00 前可试算</QuotaLabel> · 未扣个人占用</p>
    </QuotaClock>
    <dl className="quota-amounts">
      <div className="op-plastic">
        <dt>当前筛选小计</dt>
        <dd>{directLimit || agencyLimit ? money(visible.total) : "—"}</dd>
        <small>{visibleCodes.size} 只份额 · {visible.coveredShares} 只已核实限额或暂停</small>
      </div>
      <div>
        <dt>全部去重额度</dt>
        <dd>{allAmount}</dd>
        <small>{typeLabel} · {label}场外 {total.totalShares} 只</small>
      </div>
    </dl>
    <details className="radar-rules">
      <summary>去重规则与渠道小计</summary>
      <div>
        <p>{date} · {typeLabel} · 全部{label}场外</p>
        <p>直销 {direct.quotaGroups ? money(direct.total) : "—"} · 代销 {agency.quotaGroups ? money(agency.total) : "—"}</p>
        <p>渠道小计不可直接相加。{shared.size > 0 && ("共用 " + shared.size + " 组额度（" + money(sumMoney([...shared.values()])) + "），仅计一次。")}
          同一份额无法证实渠道独立时取较高值。待核实、暂停和未披露上限的规则不计入金额。待核实不代表开放或暂停申购。</p>
        {usdCount > 0 && <p>美元 {usdCount} 只另列</p>}
      </div>
    </details>
    {(conflict || note) && <p className="quota-note col-span-full">{conflict && "共用额度待核实，上限不一致的组未计入。"}{note}</p>}
  </section>;
}
