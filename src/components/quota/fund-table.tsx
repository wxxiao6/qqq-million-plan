import { formatBeijingDateTime, formatNav, formatPercent, fundNavDisplayDate } from "@/lib/format";
import { QuotaImpactDetails, QuotaInsufficient, QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import { EvidenceDialog } from "@/components/quota/evidence-dialog";
import Link from "@/components/site-navigation";
import { defaultDcaAccount } from "@/lib/dca";
import { dcaAddHref } from "@/lib/dca-navigation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { groupFundsByManager, sortOtcFundGroups, type SalesChannel } from "@/lib/nasdaq-fund-sort";
import { documentedQuotaPool, quotaEvidenceUrl, quotaRule } from "@/lib/nasdaq-quota-summary";
import { quotaImpactKey, type QuotaAssessment, type QuotaImpact, type QuotaRuleIndex } from "@/lib/quota-impact";
import type { CatalogRow } from "@/server/funds/catalog";
import { FUND_THEME_LABELS as THEME } from "@/lib/fund-theme";
import { PersonalQuotaEstimate } from "@/components/quota/personal-quota";
import type { PersonalQuota } from "@/lib/personal-quota";
import type { QuotaQuery } from "@/server/pages/quota";
import { Fragment, type ReactNode } from "react";

type Channel = "agency" | "direct" | "exchange";
const CHANNEL_LABEL: Record<SalesChannel, string> = { agency: "代销", direct: "直销" };

function middleEllipsis(name: string, maxChars = 20) {
  const characters = Array.from(name);
  if (characters.length <= maxChars) return name;
  const leading = Math.ceil((maxChars - 1) / 2);
  return `${characters.slice(0, leading).join("")}…${characters.slice(-(maxChars - 1 - leading)).join("")}`;
}

export function quotaHref(query: QuotaQuery, change: Partial<QuotaQuery> = {}) {
  const params = new URLSearchParams({ ...query, ...change });
  if (params.get("status") === "all") params.delete("status");
  if (!params.get("q")) params.delete("q");
  return `/quota?${params}`;
}

export function ChannelTabs({ label, selected, href }: { label: string; selected: SalesChannel; href: (channel: SalesChannel) => string }) {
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

export type FundListProps = {
  rows: CatalogRow[];
  channel: Channel;
  /** Render several OTC sales channels in one fund row. */
  channels?: SalesChannel[];
  query: QuotaQuery;
  today: string;
  sourceRows: ReadonlyMap<string, CatalogRow>;
  scopes: ReadonlyMap<string, { channels: Set<SalesChannel>; funds: Set<string> }>;
  personal?: Record<string, PersonalQuota>;
  rules: QuotaRuleIndex;
  impacts: QuotaImpact[];
  assessments: QuotaAssessment[];
  marketClosed?: boolean;
};

export function fundSortLinks({ query }: FundListProps) {
  const { sort } = query;
  const quotaSort = sort === "quota" || sort === "quota_asc";
  const trackingSort = sort === "tracking_asc" || sort === "tracking_desc";
  return {
    quotaSort, trackingSort,
    quota: <Link href={quotaHref(query, { sort: sort === "quota" ? "quota_asc" : "quota" })} scroll={false}
          aria-label={`可投额度，${quotaSort ? `当前${sort === "quota" ? "降序" : "升序"}，` : ""}点击按${sort === "quota" ? "升序" : "降序"}排列`}
          className={`inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${quotaSort ? "text-foreground" : ""}`}>
          可投额度 <span aria-hidden="true">{sort === "quota" ? "↓" : sort === "quota_asc" ? "↑" : "↕"}</span>
        </Link>,
    tracking: <Link href={quotaHref(query, { sort: sort === "tracking_asc" ? "tracking_desc" : "tracking_asc" })} scroll={false}
          aria-label={`年化跟踪误差，${trackingSort ? `当前${sort === "tracking_asc" ? "升序" : "降序"}，` : ""}点击按${sort === "tracking_asc" ? "降序" : "升序"}排列`}
          className={`inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${trackingSort ? "text-foreground" : ""}`}>
          年化跟踪误差 <span aria-hidden="true">{sort === "tracking_asc" ? "↑" : sort === "tracking_desc" ? "↓" : "↕"}</span>
        </Link>,
  };
}

// Both views use the same grouping, quote rules, evidence and eligible actions.
export function fundGroups({ rows, channel, channels, query: { sort }, today, sourceRows, scopes, personal = {}, rules, impacts, assessments, marketClosed = false }: FundListProps) {
  const displayChannels = channel === "exchange" ? [] : channels ?? [channel];
  const combined = displayChannels.length > 1;
  const companyGroups = channel === "exchange"
    ? groupFundsByManager(rows)
    : sortOtcFundGroups(rows, channel, sort);
  return companyGroups.map(group => ({
    manager: group.manager,
    rows: group.rows.map(row => {
      const original = sourceRows.get(row.code) ?? row;
      const navDisplayDate = row.navDate ? fundNavDisplayDate(row.navDate) : null;
      const channelRows = displayChannels.flatMap((salesChannel) => {
        if (row[`${salesChannel}Status`] === "unavailable") return [];
        const rule = quotaRule(original, salesChannel, today);
        const showNoticeLimit = rule.current && rule.state === "unknown" &&
          original[`${salesChannel}Status`] === "unverified" &&
          original[`${salesChannel}QuoteSourceType`] === "announcement_pdf" &&
          original[`${salesChannel}TradeStatus`] === "limited" &&
          (original[`${salesChannel}DailyLimit`] ?? 0) > 0;
        const checkedAt = rule.observedAt ? formatBeijingDateTime(rule.observedAt) : null;
        const agencyEvidence = salesChannel === "agency"
          ? quotaEvidenceUrl(row.agencySellers.find((seller) => seller.sourceUrl)?.sourceUrl)
          : null;
        const agencySources = salesChannel === "agency"
          ? [...new Set(row.agencySellers.map((seller) => quotaEvidenceUrl(seller.sourceUrl)).filter((url): url is string => Boolean(url)))]
          : [];
        const agencySellerNames = salesChannel === "agency"
          ? row.agencySellers.slice(0, 20).map(({ name }) => ({ name }))
          : [];
        const pool = documentedQuotaPool(original, salesChannel);
        const shared = pool ? scopes.get(pool) : undefined;
        const scope = (shared?.channels.size ?? 0) > 1 ? "直销与代销共用额度" :
          (shared?.funds.size ?? 0) > 1 ? "多个基金份额共用额度" :
            salesChannel === "direct" ? "该份额 · 基金公司直销" : "该份额 · 代销规则";
        const personalQuota = personal[`${row.code}:${salesChannel}`];
        const future = (rules[quotaImpactKey(row.code, salesChannel)] ?? []).filter((entry) => entry.kind === "announced")
          .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
        const isPlanForRow = (plan: QuotaAssessment["plan"]) =>
          plan.symbol === row.code && plan.channelKind === salesChannel;
        const affected = impacts.filter((impact) => impact.plans.some(isPlanForRow));
        const unknown = assessments.find(({ plan, rule: assessmentRule }) =>
          isPlanForRow(plan) && (!assessmentRule || assessmentRule.limit == null));
        const sharedLabel = (shared?.channels.size ?? 0) > 1 || (shared?.funds.size ?? 0) > 1;
        const quote: ReactNode = marketClosed ? <span className="trade-state" data-state="closed">休市</span> : <>
          {showNoticeLimit ? <>
            <span>公告限额 {amount(original, salesChannel)}</span>
            <span className="ml-2 text-xs text-muted-foreground">销售渠道待核实</span>
          </> : <span className="trade-state" data-state={rule.state}>{amount(row, salesChannel)}</span>}
          {sharedLabel ? <span className="ml-2 text-xs text-muted-foreground">共用额度</span> : null}
          {agencyEvidence ? <EvidenceDialog kind="sales" fundName={row.name} code={row.code} sourceUrl={agencyEvidence}
            sourceUrls={agencySources} sellerCount={row.agencySellers.length} sellers={agencySellerNames} /> : null}
          {rule.source || future.length || affected.length || unknown ? <EvidenceDialog kind="notice" fundName={row.name} code={row.code} sourceUrl={rule.source ?? null}
            quota={rule.source ? { effectiveOn: rule.effectiveOn, checkedAt, scope } : undefined}>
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
            (rule.state === "open" || (rule.state === "limited" && (rule.limit ?? 0) > 0))
            ? <Link className="mt-1 block w-fit rounded text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                href={dcaAddHref(row.code, salesChannel, defaultDcaAccount(salesChannel))}>新增定投</Link> : null}
        </>;
        return { channel: salesChannel, quote, personalQuota, purchaseFee: fee(row, salesChannel) };
      });
      const wrapChannelValue = (salesChannel: SalesChannel, value: ReactNode) => combined
        ? <div key={salesChannel} className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{CHANNEL_LABEL[salesChannel]}</span>{value}
          </div>
        : <Fragment key={salesChannel}>{value}</Fragment>;
      const quote = channelRows.length
        ? <div className={combined ? "space-y-1.5" : undefined}>
            {channelRows.map(({ channel: salesChannel, quote: channelQuote }) => wrapChannelValue(salesChannel, channelQuote))}
          </div>
        : null;
      const personalQuotas = channelRows.flatMap(({ channel: salesChannel, personalQuota }) =>
        personalQuota ? [{ channel: salesChannel, value: personalQuota }] : []);
      const personalQuota = personalQuotas[0]?.value;
      const purchaseFee = combined
        ? <div className="space-y-1">{channelRows.map(({ channel: salesChannel, purchaseFee: value }) =>
            <div key={salesChannel}><span className="mr-1.5 text-xs text-muted-foreground">{CHANNEL_LABEL[salesChannel]}</span>{value}</div>)}</div>
        : channelRows[0]?.purchaseFee ?? fee(row, channel);
      return {
        row, quote, personalQuota, personalQuotas, navDisplayDate,
        nav: row.nav == null ? "—" : formatNav(row.nav),
        change: percent(row.dailyChangePct),
        changeClass: row.dailyChangePct == null ? "" : row.dailyChangePct < 0 ? "text-loss" : "text-gain",
        trackingError: row.trackingErrorPct == null ? "—" : formatPercent(row.trackingErrorPct),
        purchaseFee,
      };
    }),
  }));
}

export function FundTable(props: FundListProps) {
  const { rows, channel, channels, query: { sort }, personal = {} } = props;
  const displayChannels = channel === "exchange" ? [] : channels ?? [channel];
  const combined = displayChannels.length > 1;
  if (!rows.length) {
    return <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {combined ? "当前渠道暂无匹配结果。" : channel === "agency" ? "代销暂无匹配结果，可切换到直销。" : "直销暂无匹配结果，可切换到代销。"}
    </p>;
  }
  const companyGroups = fundGroups(props);
  const { quotaSort, trackingSort, quota, tracking } = fundSortLinks(props);
  const showPersonalQuota = channel !== "exchange" &&
    rows.some((row) => displayChannels.some((salesChannel) => personal[`${row.code}:${salesChannel}`]));
  return <div className="table-scroll"><Table>
    <TableHeader><TableRow>
      <TableHead>基金公司</TableHead>
      <TableHead>名称（代码）</TableHead>

      {channel !== "exchange" ? <TableHead aria-sort={quotaSort ? sort === "quota" ? "descending" : "ascending" : "none"}>
        {combined ? "可投额度（渠道）" : quota}
      </TableHead> : null}
      {showPersonalQuota ? <TableHead className="min-w-36">今日预计剩余</TableHead> : null}
      <TableHead>单位净值</TableHead>
      <TableHead>日涨跌</TableHead>
      {channel === "exchange" ? <TableHead>年化跟踪误差</TableHead> : <TableHead aria-sort={trackingSort ? sort === "tracking_asc" ? "ascending" : "descending" : "none"}>
        {tracking}
      </TableHead>}
      <TableHead>购买手续费</TableHead>
      <TableHead>净值展示日</TableHead>
    </TableRow></TableHeader>
    {companyGroups.map((group, groupIndex) => <TableBody key={`${channel}-${group.rows[0].row.code}`}>
      {group.rows.map(({ row, quote, personalQuotas, navDisplayDate, nav, change, changeClass, trackingError, purchaseFee }, rowIndex) => {
      return <TableRow key={`${channel}-${row.code}`} className={groupIndex > 0 && rowIndex === 0 ? "border-t border-t-border" : undefined}>
        {rowIndex === 0 ? <th scope="rowgroup" rowSpan={group.rows.length}
          className="min-w-20 border-r border-border bg-muted/20 px-3 py-3 text-left align-top text-sm font-semibold whitespace-nowrap">
          {group.manager?.replace(/基金$/, "") ?? "待核验"}
        </th> : null}
        <TableCell className="quota-fund">
          <a href={row.detailUrl} target="_blank" rel="noreferrer" title={row.name} aria-label={`${row.name}，打开基金详情`}
            className="block truncate whitespace-nowrap font-medium hover:underline">{middleEllipsis(row.name)}</a>
          <span className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">{row.code} · {row.currency} · {THEME[row.theme]}
            {personalQuotas.some(({ value }) => value.ownPlanCount) ? <span className="rounded border border-copper/20 bg-copper/5 px-1.5 py-0.5 font-sans text-[10px] text-copper">定投中</span> : null}
          </span>
        </TableCell>

        {quote && <TableCell>{quote}</TableCell>}
        {showPersonalQuota ? <TableCell>
          {personalQuotas.length ? <div className="space-y-2">
            {personalQuotas.map(({ channel: salesChannel, value }) => <div key={salesChannel}>
              {combined ? <div className="mb-0.5 text-xs text-muted-foreground">{CHANNEL_LABEL[salesChannel]}</div> : null}
              <PersonalQuotaEstimate value={value} />
            </div>)}
          </div> : <span className="text-muted-foreground">—</span>}
        </TableCell> : null}
        <TableCell className="font-mono tabular-nums">{nav}</TableCell>
        <TableCell className={`font-mono tabular-nums ${changeClass}`}>
          {change}
        </TableCell>
        <TableCell className="font-mono tabular-nums">{trackingError}</TableCell>
        <TableCell className="font-mono tabular-nums">{purchaseFee}</TableCell>
        <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
          {navDisplayDate ? <time dateTime={navDisplayDate}>{navDisplayDate}</time> : "—"}
        </TableCell>
      </TableRow>;
    })}</TableBody>)}
  </Table></div>;
}
