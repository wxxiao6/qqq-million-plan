import { PageForm as Form } from "@/components/site-navigation";
import { FundSearch } from "@/components/fund-search";
import { QuotaMovements } from "./quota-movements";
import { QuotaRefresh } from "./quota-refresh";
import { CollectionStatus } from "./collection-status";
import { RefreshMarketButton } from "./refresh-market";
import { QuotaTotals } from "./quota-totals";
import { PublicQuotaSnapshot } from "./public-quota-snapshot";
import { FundTypeFilter } from "./fund-type-filter";
import Link from "@/components/site-navigation";
import { FUND_THEME_LABELS } from "@/lib/fund-theme";
import { loadQuotaPage } from "@/server/pages/quota";
import { ChannelTabs, FundTable, quotaHref } from "./fund-table";
import { StatusPicker } from "./status-picker";
import "./radar.css";

export default async function QuotaPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const data = await loadQuotaPage(params);
  if (!data) return <PublicQuotaSnapshot search={typeof params.q === "string" ? params.q : undefined} />;
  const {
    quotaStatus, changes, rules, today, allFunds, type, typeOptions,
    defaultType, count, otherTypes, cnyOtc, visibleCny, cnyIndex, cnyActive,
    table, visibleUsd, usd, coverage,
  } = data;
  const closed = quotaStatus.marketClosed;
  const typeLabel = type === "all" ? "全部类型" : FUND_THEME_LABELS[type];
  const currency = data.query.currency ?? (!visibleCny.length && data.showUsd ? "USD" : "CNY");
  const dollars = currency === "USD";
  const query = { ...data.query, currency };
  const channel = dollars ? query.usdChannel : query.channel;
  const visible = dollars ? visibleUsd : visibleCny;
  const filtered = Boolean(query.q) || query.status !== "all";
  const visibleCoverage = coverage && visible.length ? {
    scope: coverage.scope,
    missingCny: dollars ? 0 : coverage.missingCny,
    missingUsd: dollars ? coverage.missingUsd : 0,
  } : null;
  const summary = !closed && visible.length > 0;
  const list = (rows: typeof visible) => rows.length > 0 && <FundTable {...table} query={query} rows={rows}
    channels={["agency", "direct"]} channel={channel} />;
  return <article className="radar" data-closed={!!closed}>
    <QuotaRefresh />
    <header className="op-title">
      <div><h1>额度雷达</h1><p><time dateTime={today}>{today}</time> · 北京时间 · 场外基金</p></div>
      {!closed && <RefreshMarketButton />}
    </header>
    <div className="radar-overview" data-summary={summary}>
      {summary && <QuotaTotals rows={dollars ? usd : cnyOtc} visibleCodes={new Set(visible.map(row => row.code))}
        currency={currency} today={today} filtered={filtered} typeLabel={typeLabel} usdCount={dollars ? 0 : visibleUsd.length} />}
      <div className="radar-notes" id="movements">
        <QuotaMovements changes={closed ? [] : changes} rules={rules} today={today} names={new Map(allFunds.map(row => [row.code,row.name]))} />
        <CollectionStatus status={quotaStatus} coverage={visibleCoverage} compact={!closed} />
      </div>
    </div>
    <section id="quota-results" className="radar-results">
      <Form action="/quota" scroll={false} role="search" aria-label="基金查询"
        key={type + query.status + currency} className="radar-filter">
        <input type="hidden" name="channel" value={query.channel} />
        <input type="hidden" name="usdChannel" value={query.usdChannel} />
        <input type="hidden" name="sort" value={query.sort} />
        <input type="hidden" name="currency" value={currency} />
        <FundSearch name="q" query={query.q} />
        <nav className="op-segments" aria-label="计价币种">
          {(["CNY", "USD"] as const).map(value => <Link key={value} scroll={false} href={quotaHref(query,{ currency:value })}
            aria-current={value === currency ? "page" : undefined}>{value === "CNY" ? "人民币" : "美元"}</Link>)}
        </nav>
        {!closed && <StatusPicker status={query.status} />}
        <FundTypeFilter selected={type} availableTypes={typeOptions} />
        <button className="op-pill op-dark" type="submit">查询</button>
      </Form>
      <div className="radar-info">
        <span className={visible.length && !filtered ? "sr-only" : undefined} role="status">共 {visible.length} 只基金</span>
        {dollars && <ChannelTabs label="美元销售渠道" selected={query.usdChannel} href={usdChannel => quotaHref(query,{ usdChannel })} />}
        {(filtered || type !== defaultType || query.sort !== "quota") &&
          <Link scroll={false} href="/quota">重置筛选</Link>}
        {!visible.length && count > 0 && <Link scroll={false} href={quotaHref(query, {currency: dollars ? "CNY" : "USD"})}>
          查看{dollars ? "人民币" : "美元"}结果（{count}）
        </Link>}
      </div>
      {!visible.length && <div className="py-8 text-center text-muted-foreground">
        当前筛选下没有符合条件的基金。
        {otherTypes && <Link href={quotaHref(query, { type: "all" })} scroll={false} className="text-primary">在全部类型中查询</Link>}
      </div>}
      {dollars ? list(visibleUsd) : <>
        {list(cnyIndex)}
        {cnyActive.length > 0 && <><h3 className="my-3 font-semibold">主动管理基金（{cnyActive.length}）</h3>{list(cnyActive)}</>}
      </>}
    </section>
  </article>;
}
