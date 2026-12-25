import { matchFundQuery } from "@/lib/fund-search";
import { Button } from "@/components/ui/button";
import Form from "next/form";
import { FundSearch } from "@/components/fund-search";
import { QuotaPlanReview } from "@/components/quota/plan-review";
import { reviewPlans } from "@/lib/plan-review";
import { readQuotaChanges } from "@/server/funds/quota-changes";
import { QuotaMovements } from "@/components/quota/quota-movements";
import { QuotaRefresh } from "@/components/quota/quota-refresh";
import { CollectionStatus } from "@/components/quota/collection-status";
import { PlanQuotaAlert } from "@/components/quota/plan-quota-alert";
import { planQuotaWarnings } from "@/lib/plan-quota-warnings";
import { formatBeijingDateTime, formatNav, formatPercent, fundNavDisplayDate } from "@/lib/format";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaDailyStatus } from "@/server/jobs/quota-status";
import { RefreshMarketButton } from "@/components/quota/refresh-market";
import { QuotaImpactDetails, QuotaInsufficient, QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import { EvidenceDialog } from "@/components/quota/evidence-dialog";
import { QuotaTotals } from "@/components/quota/quota-totals";
import { PublicQuotaSnapshot } from "@/components/quota/public-quota-snapshot";
import { FundTypeFilter, type FundTypeFilterValue } from "@/components/quota/fund-type-filter";
import Link from "next/link";
import { defaultDcaAccount } from "@/lib/dca";
import { dcaAddHref } from "@/lib/dca-navigation";
import { Band, PageHeader } from "@/components/region";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { groupFundsByManager, sortOtcFundGroups, type FundSort, type SalesChannel } from "@/lib/nasdaq-fund-sort";
import { currentQuotaRows, documentedQuotaPool, quotaEvidenceUrl, quotaRule } from "@/lib/nasdaq-quota-summary";
import { namedPlatformNames } from "@/lib/named-platform";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { assessQuotaImpacts, nextQuotaInstallments, quotaImpactKey, type QuotaAssessment, type QuotaImpact, type QuotaRuleIndex } from "@/lib/quota-impact";
import { readQuotaImpactRules } from "@/server/funds/quota-impact";
import { loadOverviewDca } from "@/server/overview/read";
import type { CatalogRow } from "@/server/funds/catalog";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { FUND_THEME_LABELS as THEME } from "@/lib/fund-theme";
import { getCurrentUser } from "@/server/auth/context";
import { readPersonalQuota } from "@/server/funds/personal-quota";
import { PersonalQuotaEstimate } from "@/components/quota/personal-quota";
import type { PersonalQuota } from "@/lib/personal-quota";

export const dynamic = "force-dynamic";

type Channel = "agency" | "direct" | "exchange";
type FundTheme = CatalogRow["theme"];

function middleEllipsis(name: string, maxChars = 20) {
  const characters = Array.from(name);
  if (characters.length <= maxChars) return name;
  const leading = Math.ceil((maxChars - 1) / 2);
  return `${characters.slice(0, leading).join("")}…${characters.slice(-(maxChars - 1 - leading)).join("")}`;
}

function availableTypes(rows: CatalogRow[]): FundTheme[] {
  const present = new Set(rows.map((row) => row.theme));
  return (Object.keys(THEME) as FundTheme[]).filter((type) => present.has(type));
}

type StatusFilter = "all" | "open" | "unknown" | "paused";
type QuotaQuery = { channel: SalesChannel; usdChannel: SalesChannel; sort: FundSort; type: FundTypeFilterValue; status: StatusFilter; q: string };

function quotaHref(query: QuotaQuery, change: Partial<QuotaQuery> = {}) {
  const params = new URLSearchParams({ ...query, ...change });
  if (params.get("status") === "all") params.delete("status");
  if (!params.get("q")) params.delete("q");
  return `/quota?${params}`;
}

function ChannelTabs({ label, selected, href }: { label: string; selected: SalesChannel; href: (channel: SalesChannel) => string }) {
  return <nav aria-label={label} className="choice-strip mb-4">
    {(["agency", "direct"] as const).map((channel) => (
      <Link
        key={channel}
        href={href(channel)}
        scroll={false}
        aria-current={selected === channel ? "page" : undefined}
        className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected === channel ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
      >
        {channel === "agency" ? "代销" : "直销"}
      </Link>
    ))}
  </nav>;
}

function amount(row: CatalogRow, channel: SalesChannel) {
  const status = row[`${channel}TradeStatus`];
  const limit = row[`${channel}DailyLimit`];
  if (status === "paused") return "暂停申购";
  if (status === "open") return "开放申购（上限未披露）";
  if (status === "limited" && limit != null) {
    return `${row.currency === "USD" ? "$" : "¥"}${limit.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
  }
  return "额度待核实";
}


function fee(row: CatalogRow, channel: Channel) {
  if (channel === "exchange") return "以券商为准";
  const value = channel === "direct" ? row.directPurchaseFeePct : row.agencyPurchaseFeePct;
  return value == null ? "—" : formatPercent(value);
}

function percent(value: number | null) {
  return value == null ? "—" : formatPercent(value, true);
}

function FundTable({ rows, channel, query, today, marketClosed, sourceRows, scopes, personal = {}, rules, impacts, assessments }: {
  rows: CatalogRow[];
  channel: Channel;
  query: QuotaQuery;
  today: string;
  marketClosed: boolean;
  sourceRows: ReadonlyMap<string, CatalogRow>;
  scopes: ReadonlyMap<string, { channels: Set<SalesChannel>; funds: Set<string> }>;
  personal?: Record<string, PersonalQuota>;
  rules: QuotaRuleIndex;
  impacts: QuotaImpact[];
  assessments: QuotaAssessment[];
}) {
  const { sort } = query;
  if (!rows.length) {
    return <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {channel === "agency" ? "代销暂无匹配结果，可切换到直销。" : "直销暂无匹配结果，可切换到代销。"}
    </p>;
  }
  const companyGroups = channel === "exchange"
    ? groupFundsByManager(rows)
    : sortOtcFundGroups(rows, channel, sort);
  const quotaSort = sort === "quota" || sort === "quota_asc";
  const trackingSort = sort === "tracking_asc" || sort === "tracking_desc";
  const showPersonalQuota = channel !== "exchange" && rows.some((row) => personal[`${row.code}:${channel}`]);
  return <div className="table-scroll"><Table>
    <TableHeader><TableRow>
      <TableHead>基金公司</TableHead>
      <TableHead>名称（代码）</TableHead>

      {channel !== "exchange" ? <TableHead aria-sort={quotaSort ? sort === "quota" ? "descending" : "ascending" : "none"}>
        <Link href={quotaHref(query, { sort: sort === "quota" ? "quota_asc" : "quota" })} scroll={false}
          aria-label={`可投额度，${quotaSort ? `当前${sort === "quota" ? "降序" : "升序"}，` : ""}点击按${sort === "quota" ? "升序" : "降序"}排列`}
          className={`inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${quotaSort ? "text-foreground" : ""}`}>
          可投额度 <span aria-hidden="true">{sort === "quota" ? "↓" : sort === "quota_asc" ? "↑" : "↕"}</span>
        </Link>
      </TableHead> : null}
      {showPersonalQuota ? <TableHead className="min-w-36">今日预计剩余</TableHead> : null}
      <TableHead>单位净值</TableHead>
      <TableHead>日涨跌</TableHead>
      {channel === "exchange" ? <TableHead>年化跟踪误差</TableHead> : <TableHead aria-sort={trackingSort ? sort === "tracking_asc" ? "ascending" : "descending" : "none"}>
        <Link href={quotaHref(query, { sort: sort === "tracking_asc" ? "tracking_desc" : "tracking_asc" })} scroll={false}
          aria-label={`年化跟踪误差，${trackingSort ? `当前${sort === "tracking_asc" ? "升序" : "降序"}，` : ""}点击按${sort === "tracking_asc" ? "降序" : "升序"}排列`}
          className={`inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${trackingSort ? "text-foreground" : ""}`}>
          年化跟踪误差 <span aria-hidden="true">{sort === "tracking_asc" ? "↑" : sort === "tracking_desc" ? "↓" : "↕"}</span>
        </Link>
      </TableHead>}
      <TableHead>购买手续费</TableHead>
      <TableHead>净值展示日</TableHead>
    </TableRow></TableHeader>
    {companyGroups.map((group, groupIndex) => <TableBody key={`${channel}-${group.rows[0].code}`}>
      {group.rows.map((row, rowIndex) => {
      const original = sourceRows.get(row.code) ?? row;
      const navDisplayDate = row.navDate ? fundNavDisplayDate(row.navDate) : null;
      const rule = channel === "exchange" ? null : quotaRule(original, channel, today);
      const showNoticeLimit = channel !== "exchange" && rule?.current && rule.state === "unknown" &&
        original[`${channel}Status`] === "unverified" && original[`${channel}QuoteSourceType`] === "announcement_pdf" &&
        original[`${channel}TradeStatus`] === "limited" && (original[`${channel}DailyLimit`] ?? 0) > 0;
      const checkedAt = rule?.observedAt ? formatBeijingDateTime(rule.observedAt) : null;
      const agencyEvidence = channel === "agency" ? quotaEvidenceUrl(row.agencySellers.find((seller) => seller.sourceUrl)?.sourceUrl) : null;
      const pool = channel === "exchange" ? null : documentedQuotaPool(original, channel);
      const shared = pool ? scopes.get(pool) : undefined;
      const scope = (shared?.channels.size ?? 0) > 1 ? "直销与代销共用额度" :
        (shared?.funds.size ?? 0) > 1 ? "多个基金份额共用额度" : channel === "direct" ? "该份额 · 基金公司直销" : "该份额 · 代销规则";
      const personalQuota = personal[`${row.code}:${channel}`];
      const future = channel === "exchange" ? [] : (rules[quotaImpactKey(row.code, channel)] ?? []).filter((entry) => entry.kind === "announced")
        .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
      const isPlanForRow = (plan: QuotaAssessment["plan"]) => plan.symbol === row.code && plan.channelKind === channel;
      const affected = impacts.filter((impact) => impact.plans.some(isPlanForRow));
      const unknown = assessments.find(({ plan, rule }) => isPlanForRow(plan) && (!rule || rule.limit == null));
      return <TableRow key={`${channel}-${row.code}`} className={groupIndex > 0 && rowIndex === 0 ? "border-t border-t-border" : undefined}>
        {rowIndex === 0 ? <th scope="rowgroup" rowSpan={group.rows.length}
          className="min-w-20 border-r border-border bg-muted/20 px-3 py-3 text-left align-top text-sm font-semibold whitespace-nowrap">
          {group.manager?.replace(/基金$/, "") ?? "待核验"}
        </th> : null}
        <TableCell className="quota-fund">
          <a href={row.detailUrl} target="_blank" rel="noreferrer" title={row.name} aria-label={`${row.name}，打开基金详情`}
            className="block truncate whitespace-nowrap font-medium hover:underline">{middleEllipsis(row.name)}</a>
          <span className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">{row.code} · {row.currency} · {THEME[row.theme]}{marketClosed ? " · 休市停投" : ""}
            {personalQuota?.ownPlanCount ? <span className="rounded border border-copper/20 bg-copper/5 px-1.5 py-0.5 font-sans text-[10px] text-copper">定投中</span> : null}
          </span>
        </TableCell>

        {channel !== "exchange" ? <TableCell>
          {showNoticeLimit ? <>
            <span>公告限额 {amount(original, channel)}</span>
            <span className="ml-2 text-xs text-muted-foreground">销售渠道待核实</span>
          </> : <span className="trade-state" data-state={rule?.state}>{amount(row, channel)}</span>}
          {agencyEvidence ? <EvidenceDialog kind="sales" fundName={row.name} code={row.code} sourceUrl={agencyEvidence}
            sellers={row.agencySellers} /> : null}
          {rule?.source || future.length || affected.length || unknown ? <EvidenceDialog kind="notice" fundName={row.name} code={row.code} sourceUrl={rule?.source ?? null}
            quota={rule?.source ? { effectiveOn: rule.effectiveOn, checkedAt, scope } : undefined}>
            {future.length || affected.length || unknown ? <div className="space-y-3">
              {future.length ? <section aria-label="已公告额度变化" className="space-y-1.5 rounded-lg border border-border p-3">
                <h3 className="text-sm font-medium">已公告额度变化</h3>
                {future.map((entry) => <QuotaRuleBasis key={entry.effectiveOn} rule={entry} />)}
              </section> : null}
              {affected.map((impact) => <section key={impact.key} className="rounded-lg border border-copper/25 p-3"><QuotaImpactDetails impact={impact} links /></section>)}
              {unknown ? <QuotaInsufficient assessment={unknown} /> : null}
            </div> : null}
          </EvidenceDialog> : null}
          {!marketClosed && row.currency === "CNY" && row.venue === "otc" &&
            (rule?.state === "open" || (rule?.state === "limited" && (rule.limit ?? 0) > 0))
            ? <Link className="mt-1 block w-fit rounded text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                href={dcaAddHref(row.code, channel, defaultDcaAccount(channel))}>新增定投</Link> : null}
        </TableCell> : null}
        {showPersonalQuota ? <TableCell>
          {personalQuota ? <PersonalQuotaEstimate value={personalQuota} /> : <span className="text-muted-foreground">—</span>}
        </TableCell> : null}
        <TableCell className="font-mono tabular-nums">{row.nav == null ? "—" : formatNav(row.nav)}</TableCell>
        <TableCell className={`font-mono tabular-nums ${row.dailyChangePct == null ? "" : row.dailyChangePct < 0 ? "text-loss" : "text-gain"}`}>
          {percent(row.dailyChangePct)}
        </TableCell>
        <TableCell className="font-mono tabular-nums">{row.trackingErrorPct == null ? "—" : formatPercent(row.trackingErrorPct)}</TableCell>
        <TableCell className="font-mono tabular-nums">{fee(row, channel)}</TableCell>
        <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
          {navDisplayDate ? <time dateTime={navDisplayDate}>{navDisplayDate}</time> : "—"}
        </TableCell>
      </TableRow>;
    })}</TableBody>)}
  </Table></div>;
}

export default async function QuotaPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  try {
    return await liveQuotaPage(params);
  } catch (error) {
    if (process.env.CLOUDFLARE_RUNTIME !== "1" || !(error instanceof Error) ||
        !/D1_ERROR:.*daily row read limit/i.test(error.message)) throw error;
    return <PublicQuotaSnapshot search={typeof params.q === "string" ? params.q : undefined} />;
  }
}

async function liveQuotaPage(params: Record<string, string | string[] | undefined>) {
  const database = fundDatabase();
  const [allFunds, quotaStatus, user] = await Promise.all([listNasdaqFundsForRuntime(), database.then((db) => readQuotaDailyStatus(db)), getCurrentUser()]);
  const today = quotaStatus.date;
  const typeOptions = availableTypes(allFunds);
  const defaultType: FundTypeFilterValue = typeOptions.includes("nasdaq_100") ? "nasdaq_100" : "all";
  const type = params.type === "all" ? "all" : typeOptions.find((option) => option === params.type) ?? defaultType;
  const query: QuotaQuery = {
    channel: params.channel === "direct" ? "direct" : "agency",
    usdChannel: params.usdChannel === "direct" ? "direct" : "agency",
    sort: params.sort === "quota_asc" || params.sort === "tracking_asc" || params.sort === "tracking_desc" ? params.sort : "quota",
    type,
    status: params.status === "open" || params.status === "unknown" || params.status === "paused" ? params.status : "all",
    q: typeof params.q === "string" ? params.q.trim().slice(0, 100) : "",
  };
  const db = await database;
  const [personal, rules, dca, named] = await Promise.all([
    user ? readPersonalQuota(db, user.id, allFunds, today) : {},
    readQuotaImpactRules(db, allFunds, today),
    user ? loadOverviewDca() : null,
    user ? loadNamedPlatforms(user.id) : [],
  ]);
  const installments = dca ? nextQuotaInstallments(dca.plans, dca.records, today, dca.managers, namedPlatformNames(named)) : [];
  const { impacts, assessments } = assessQuotaImpacts({ today, rules, installments });
  const funds = currentQuotaRows(allFunds, today);
  const warnings = dca ? planQuotaWarnings({ today, rules, installments }, dca.plans, dca.records) : [];
  const changes = funds.some(row => row.venue === "otc" && (row.directTradeStatus || row.agencyTradeStatus))
    ? await readQuotaChanges(db, allFunds.filter(fund => fund.venue === "otc"), today).catch(() => null) : [];
  const sourceRows = new Map(allFunds.map((fund) => [fund.code, fund]));
  const scopes = new Map<string, { channels: Set<SalesChannel>; funds: Set<string> }>();
  for (const fund of funds) {
    for (const channel of ["direct", "agency"] as const) {
      if (fund[`${channel}TradeStatus`] !== "limited") continue;
      const key = documentedQuotaPool(fund, channel);
      if (!key) continue;
      const pool = scopes.get(key) ?? { channels: new Set<SalesChannel>(), funds: new Set<string>() };
      pool.channels.add(channel);
      pool.funds.add(fund.code);
      scopes.set(key, pool);
    }
  }

  const byType = funds.filter((fund) => type === "all" || fund.theme === type);
  const cnyOtc = byType.filter((fund) => fund.venue === "otc" && fund.currency === "CNY");
  const matches = matchFundQuery(query.q);
  const matchesSearch = ({ code, name, shareClass }: CatalogRow) => matches({ symbol: code, name, shareClass });
  const visibleOn = (channel: SalesChannel) => (fund: CatalogRow) => {
    if (fund[`${channel}Status`] === "unavailable") return false;
    const status = fund[`${channel}TradeStatus`];
    const matchesStatus = query.status === "all" || (query.status === "open" ? status === "open" || status === "limited" :
      query.status === "unknown" ? status == null : status === "paused");
    return matchesStatus && matchesSearch(fund);
  };
  const visibleCny = cnyOtc.filter(visibleOn(query.channel));
  const cnyIndex = visibleCny.filter((fund) => fund.productType !== "active");
  const cnyActive = visibleCny.filter((fund) => fund.productType === "active");
  const cnyExchange = query.status === "all" ? byType.filter((fund) => fund.currency === "CNY" && fund.venue === "exchange" && matchesSearch(fund)) : [];
  const usd = byType.filter((fund) => fund.currency === "USD" && fund.venue === "otc");
  const visibleUsd = usd.filter(visibleOn(query.usdChannel));
  const count = visibleCny.length + cnyExchange.length + visibleUsd.length;
  // Keep the channel switch available when only the other channel has matches.
  const showCny = visibleCny.length > 0 || cnyOtc.some(visibleOn(query.channel === "agency" ? "direct" : "agency"));
  const showUsd = visibleUsd.length > 0 || usd.some(visibleOn(query.usdChannel === "agency" ? "direct" : "agency"));
  const otherTypes = !count && type !== "all" && query.q && funds.some(fund => {
    if (fund.theme === type) return false;
    if (fund.venue === "exchange") return query.status === "all" && fund.currency === "CNY" && matchesSearch(fund);
    return visibleOn(fund.currency === "CNY" ? query.channel : query.usdChannel)(fund);
  });
  const table = { query, today, marketClosed: quotaStatus.marketClosed, sourceRows, scopes, personal, rules, impacts, assessments };

  return <>
    <PageHeader
      title="额度雷达"
      lead="查看今日可投额度、各渠道的适用范围和核验来源。"
      aside={<RefreshMarketButton />}
    />
    {user && <QuotaRefresh />}
    <div className="page-stack quota-desk">
      <PlanQuotaAlert warnings={warnings} />
      {quotaStatus.marketClosed && <p role="status">美股全天休市，今日全部纳指定投暂停。</p>}
      <CollectionStatus status={quotaStatus} noCurrentRules={!funds.some(fund =>
        fund.venue === "otc" && (fund.agencyTradeStatus || fund.directTradeStatus))} />
      <QuotaPlanReview rows={reviewPlans(assessments, warnings)} />
      <QuotaMovements changes={changes} rules={rules} today={today} names={new Map(allFunds.map(row => [row.code, row.name]))} />
      <div id="quota-results" className="workspace-panel quota-filter scroll-mt-4">
        <Form action="/quota" scroll={false} role="search" aria-label="基金查询" key={`${type}:${query.status}`} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="channel" value={query.channel} />
          <input type="hidden" name="usdChannel" value={query.usdChannel} />
          <input type="hidden" name="sort" value={query.sort} />
          <div className="min-w-0 flex-1 max-w-[32rem]"><FundSearch name="q" query={query.q} /></div>
          <FundTypeFilter selected={type} availableTypes={typeOptions} />
          <label className="grid gap-1.5 text-xs text-muted-foreground">申购状态
            <select name="status" defaultValue={query.status} className="h-10 w-44 border border-input bg-card px-3 text-sm text-foreground">
              <option value="all">全部申购状态</option>
              <option value="open">开放申购</option>
              <option value="unknown">待核实</option>
              <option value="paused">暂停申购</option>
            </select>
          </label>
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
      {showCny && <QuotaTotals rows={cnyOtc} visibleCodes={new Set(visibleCny.map((fund) => fund.code))} channel={query.channel} today={today} />}
      {showCny ? <Band label={`人民币场外基金（${visibleCny.length}）`}>
        <ChannelTabs label="人民币销售渠道" selected={query.channel} href={(channel) => quotaHref(query, { channel })} />
        {cnyIndex.length || !cnyActive.length ? <FundTable rows={cnyIndex} channel={query.channel} {...table} /> : null}
        {cnyActive.length > 0 ? <div className="mt-5">
          <h3 className="mb-2 text-sm font-medium text-muted-foreground">主动管理基金（{cnyActive.length}）</h3>
          <FundTable rows={cnyActive} channel={query.channel} {...table} />
        </div> : null}
      </Band> : null}
      {cnyExchange.length > 0 ? <Band label={`场内 ETF（${cnyExchange.length}）`}>
        <FundTable rows={cnyExchange} channel="exchange" {...table} />
      </Band> : null}
      {showUsd ? <Band label={`美元计价 QDII 份额（${visibleUsd.length}）`}>
        <ChannelTabs label="美元销售渠道" selected={query.usdChannel} href={(usdChannel) => quotaHref(query, { usdChannel })} />
        <FundTable rows={visibleUsd} channel={query.usdChannel} {...table} />
      </Band> : null}
    </div>
  </>;
}
