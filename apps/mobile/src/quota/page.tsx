import { FundCards } from "./fund-cards";
import { FilterPanel } from "@/components/filter-panel";
import { Button } from "@/components/ui/button";
import { PageForm as Form } from "@/components/site-navigation";
import { FundSearch } from "@/components/fund-search";
import { QuotaMovements } from "@/components/quota/quota-movements";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { CollectionStatus } from "@/components/quota/collection-status";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { RefreshMarketButton } from "@/components/quota/refresh-market";
import { QuotaTotals } from "@/components/quota/quota-totals";
import { PublicQuotaSnapshot } from "@/components/quota/public-quota-snapshot";
import { FundTypeFilter } from "@/components/quota/fund-type-filter";
import Link from "@/components/site-navigation";
import { Band, PageHeader } from "@/components/region";
import { loadQuotaPage } from "@/server/pages/quota";
import { ChannelTabs, quotaHref } from "@/components/quota/fund-table";

export default async function QuotaPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const data = await loadQuotaPage(params);
  if (!data) return <PublicQuotaSnapshot search={typeof params.q === "string" ? params.q : undefined} />;
  const {
    user, warnings, quotaStatus, funds, changes, rules, today, allFunds, type, query, typeOptions,
    defaultType, count, showCny, showUsd, otherTypes, cnyOtc, visibleCny, cnyIndex, cnyActive,
    table, cnyExchange, visibleUsd,
  } = data;
  return <>
    <PageHeader
      title="额度雷达"
      aside={<RefreshMarketButton />}
    />
    {user && <QuotaRefresh />}
    <div className="page-stack quota-desk">
      <PlanQuotaAlert warnings={warnings} />
      <div id="quota-results" className="workspace-panel quota-filter scroll-mt-4">
        <Form action="/quota" scroll={false} role="search" aria-label="基金查询" key={`${type}:${query.status}`} className="mobile-filters">
          <input type="hidden" name="channel" value={query.channel} />
          <input type="hidden" name="usdChannel" value={query.usdChannel} />
          <input type="hidden" name="sort" value={query.sort} />
          <div className="min-w-0"><FundSearch name="q" query={query.q} /></div>
          <FilterPanel label="基金类型与申购状态" active={query.status !== "all" || type !== defaultType}>
            <FundTypeFilter selected={type} availableTypes={typeOptions} />
            <label className="grid gap-1.5 text-xs text-muted-foreground">申购状态
              <select name="status" defaultValue={query.status} className="h-10 w-44 border border-input bg-card px-3 text-sm text-foreground">
                <option value="all">全部申购状态</option>
                <option value="open">开放申购</option>
                <option value="unknown">待核实</option>
                <option value="paused">暂停申购</option>
              </select>
            </label>
          </FilterPanel>
          <Button type="submit" className="h-10 px-5">查询</Button>
          {(query.status !== "all" || query.q || type !== defaultType) &&
            <Link href={quotaHref(query, { type: defaultType, status: "all", q: "" })} scroll={false}
              className="inline-flex h-10 items-center text-sm text-primary hover:underline">重置筛选</Link>}
          <span role="status" className="ml-auto inline-flex h-10 items-center text-sm text-muted-foreground">共 {count} 只基金</span>
        </Form>
        {!count && <div className="mt-3 flex items-center gap-3 text-sm text-muted-foreground">
          {showCny || showUsd ? "当前渠道没有匹配结果，可切换下方销售渠道。" : "当前筛选下没有符合条件的基金。"}
          {otherTypes && <Link href={quotaHref(query, { type: "all" })} scroll={false} className="text-primary hover:underline">在全部类型中查询</Link>}
        </div>}
      </div>
      {quotaStatus.marketClosed && <p role="status">美股全天休市，今日全部纳指定投暂停。</p>}
      <CollectionStatus compact status={quotaStatus} noCurrentRules={!funds.some(fund =>
        fund.venue === "otc" && (fund.agencyTradeStatus || fund.directTradeStatus))} />
      <QuotaMovements changes={changes} rules={rules} today={today} names={new Map(allFunds.map(row => [row.code, row.name]))} />
      {showCny && <QuotaTotals compact rows={cnyOtc} visibleCodes={new Set(visibleCny.map((fund) => fund.code))} channel={query.channel} today={today} />}
      {showCny ? <Band label={`人民币场外基金（${visibleCny.length}）`}>
        <ChannelTabs label="人民币销售渠道" selected={query.channel} href={(channel) => quotaHref(query, { channel })} />
        {cnyIndex.length || !cnyActive.length ? <FundCards rows={cnyIndex} channel={query.channel} {...table} /> : null}
        {cnyActive.length > 0 ? <div className="mt-5">
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">主动管理基金（{cnyActive.length}）</h3>
          <FundCards rows={cnyActive} channel={query.channel} {...table} />
        </div> : null}
      </Band> : null}
      {cnyExchange.length > 0 ? <Band label={`场内 ETF（${cnyExchange.length}）`}>
        <FundCards rows={cnyExchange} channel="exchange" {...table} />
      </Band> : null}
      {showUsd ? <Band label={`美元计价 QDII 份额（${visibleUsd.length}）`}>
        <ChannelTabs label="美元销售渠道" selected={query.usdChannel} href={(usdChannel) => quotaHref(query, { usdChannel })} />
        <FundCards rows={visibleUsd} channel={query.usdChannel} {...table} />
      </Band> : null}
    </div>
  </>;
}
