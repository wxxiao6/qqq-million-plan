import { ChevronDown, ArrowUpRight } from "lucide-react";
import { fundGroups, fundSortLinks, type FundListProps } from "@/components/quota/fund-table";
import { PersonalQuotaEstimate } from "@/components/quota/personal-quota";
import { FUND_THEME_LABELS } from "@/lib/fund-theme";

export function FundCards(props: FundListProps) {
  const { channel, channels, rows } = props;
  const combined = Boolean(channels && channels.length > 1);
  if (!rows.length) return <p className="py-4 text-center text-sm text-muted-foreground">
    {combined ? "当前渠道暂无匹配结果。" : channel === "agency" ? "代销暂无匹配结果，可切换到直销。" : "直销暂无匹配结果，可切换到代销。"}
  </p>;
  const sort = fundSortLinks(props);
  return <div className="fund-cards">
    {channel !== "exchange" && <div className="fund-sort">{sort.quota}{sort.tracking}</div>}
    {fundGroups(props).flatMap(group => group.rows.map(({ row, quote, personalQuotas, navDisplayDate, nav, change, changeClass, trackingError, purchaseFee }) => (
      <article key={row.code} className="fund-card">
        <h3><a href={row.detailUrl} target="_blank" rel="noreferrer" aria-label={`${row.name}，打开基金详情`}>
          {row.name}<ArrowUpRight className="ml-1 inline text-primary" size={14} aria-hidden />
        </a></h3>
        {quote && <div className="fund-quote"><span>可投额度</span>{quote}</div>}
        {personalQuotas.length ? <div className="mt-1 flex flex-wrap justify-between gap-2 text-xs text-right">
          <span>今日预计剩余</span>
          <div className="space-y-1.5">
            {personalQuotas.map(({ channel: salesChannel, value }) => <div key={salesChannel}>
              {combined && <span className="mr-1.5 text-muted-foreground">{salesChannel === "agency" ? "代销" : "直销"}</span>}
              <PersonalQuotaEstimate display="remaining" value={value} />
            </div>)}
          </div>
        </div> : null}
        <details>
          <summary>
            <span>{row.code} · {FUND_THEME_LABELS[row.theme]}{row.currency !== "CNY" && ` · ${row.currency}`}</span>
            {personalQuotas.some(({ value }) => value.ownPlanCount) ? <span className="font-medium text-primary">定投中</span> : null}
            <span className="ml-auto flex items-center text-primary">详情<ChevronDown size={15} aria-hidden /></span>
          </summary>
          <dl>
            {personalQuotas.length ? <div><dt>今日额度使用</dt><dd className="text-right space-y-2">
              {personalQuotas.map(({ channel: salesChannel, value }) => <div key={salesChannel}>
                {combined && <div className="mb-0.5 text-xs text-muted-foreground">{salesChannel === "agency" ? "代销" : "直销"}</div>}
                <PersonalQuotaEstimate display="usage" value={value} />
              </div>)}
            </dd></div> : null}
            <div><dt>日涨跌</dt><dd className={changeClass}>{change}</dd></div>
            <div><dt>基金公司</dt><dd>{group.manager ?? "待核验"}</dd></div>
            <div><dt>净值（{row.currency}）</dt><dd>{nav}</dd></div>
            <div><dt>年化跟踪误差</dt><dd>{trackingError}</dd></div>
            <div><dt>购买手续费</dt><dd>{purchaseFee}</dd></div>
            <div><dt>净值展示日</dt><dd>{navDisplayDate ? <time dateTime={navDisplayDate}>{navDisplayDate}</time> : "—"}</dd></div>
          </dl>
        </details>
      </article>
    )))}
  </div>;
}
