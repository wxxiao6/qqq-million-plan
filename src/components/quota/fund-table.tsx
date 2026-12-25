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

type Channel = "agency" | "direct" | "exchange";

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
  query: QuotaQuery;
  today: string;
  marketClosed: boolean;
  sourceRows: ReadonlyMap<string, CatalogRow>;
  scopes: ReadonlyMap<string, { channels: Set<SalesChannel>; funds: Set<string> }>;
  personal?: Record<string, PersonalQuota>;
  rules: QuotaRuleIndex;
  impacts: QuotaImpact[];
  assessments: QuotaAssessment[];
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
export function fundGroups({ rows, channel, query: { sort }, today, marketClosed, sourceRows, scopes, personal = {}, rules, impacts, assessments }: FundListProps) {
  const companyGroups = channel === "exchange"
    ? groupFundsByManager(rows)
    : sortOtcFundGroups(rows, channel, sort);
  return companyGroups.map(group => ({
    manager: group.manager,
    rows: group.rows.map(row => {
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
      const quote = channel !== "exchange" ? <>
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
      </> : null;
      return {
        row, quote, personalQuota, navDisplayDate,
        nav: row.nav == null ? "—" : formatNav(row.nav),
        change: percent(row.dailyChangePct),
        changeClass: row.dailyChangePct == null ? "" : row.dailyChangePct < 0 ? "text-loss" : "text-gain",
        trackingError: row.trackingErrorPct == null ? "—" : formatPercent(row.trackingErrorPct),
        purchaseFee: fee(row, channel),
      };
    }),
  }));
}

export function FundTable(props: FundListProps) {
  const { rows, channel, query: { sort }, personal = {} } = props;
  if (!rows.length) {
    return <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {channel === "agency" ? "代销暂无匹配结果，可切换到直销。" : "直销暂无匹配结果，可切换到代销。"}
    </p>;
  }
  const companyGroups = fundGroups(props);
  const { quotaSort, trackingSort, quota, tracking } = fundSortLinks(props);
  const showPersonalQuota = channel !== "exchange" && rows.some((row) => personal[`${row.code}:${channel}`]);
  return <div className="table-scroll"><Table>
    <TableHeader><TableRow>
      <TableHead>基金公司</TableHead>
      <TableHead>名称（代码）</TableHead>

      {channel !== "exchange" ? <TableHead aria-sort={quotaSort ? sort === "quota" ? "descending" : "ascending" : "none"}>
        {quota}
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
      {group.rows.map(({ row, quote, personalQuota, navDisplayDate, nav, change, changeClass, trackingError, purchaseFee }, rowIndex) => {
      return <TableRow key={`${channel}-${row.code}`} className={groupIndex > 0 && rowIndex === 0 ? "border-t border-t-border" : undefined}>
        {rowIndex === 0 ? <th scope="rowgroup" rowSpan={group.rows.length}
          className="min-w-20 border-r border-border bg-muted/20 px-3 py-3 text-left align-top text-sm font-semibold whitespace-nowrap">
          {group.manager?.replace(/基金$/, "") ?? "待核验"}
        </th> : null}
        <TableCell className="quota-fund">
          <a href={row.detailUrl} target="_blank" rel="noreferrer" title={row.name} aria-label={`${row.name}，打开基金详情`}
            className="block truncate whitespace-nowrap font-medium hover:underline">{middleEllipsis(row.name)}</a>
          <span className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">{row.code} · {row.currency} · {THEME[row.theme]}{props.marketClosed ? " · 休市停投" : ""}
            {personalQuota?.ownPlanCount ? <span className="rounded border border-copper/20 bg-copper/5 px-1.5 py-0.5 font-sans text-[10px] text-copper">定投中</span> : null}
          </span>
        </TableCell>

        {quote && <TableCell>{quote}</TableCell>}
        {showPersonalQuota ? <TableCell>
          {personalQuota ? <PersonalQuotaEstimate value={personalQuota} /> : <span className="text-muted-foreground">—</span>}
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
