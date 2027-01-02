import { formatBeijingDateTime, formatNav, formatPercent, fundNavDisplayDate } from "@/lib/format";
import { QuotaImpactDetails, QuotaInsufficient, QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import { EvidenceDialog } from "@/components/quota/evidence-dialog";
import { QuotaTrial } from "@/components/quota/quota-trial";
import { QuotaClock, QuotaLabel } from "./quota-clock";
import { quotaWindow, trialDayIssue, trialRule, type TrialMember } from "@/lib/quota-trial";
import Link from "@/components/site-navigation";
import { defaultDcaAccount } from "@/lib/dca";
import { dcaAddHref } from "@/lib/dca-navigation";
import { FundMark } from "@/components/opaline/fund-mark";
import { Icon } from "@/components/opaline/icon";
import { groupFundsByManager, sortOtcFundGroups, sortOtcFunds, type SalesChannel } from "@/lib/nasdaq-fund-sort";
import { documentedQuotaPool, quotaEvidenceUrl, quotaRule, type QuotaState } from "@/lib/nasdaq-quota-summary";
import { quotaImpactKey, type QuotaAssessment, type QuotaImpact, type QuotaRuleIndex } from "@/lib/quota-impact";
import type { CatalogRow } from "@/server/funds/catalog";
import { FUND_THEME_LABELS as THEME } from "@/lib/fund-theme";
import { PersonalQuotaLine, PersonalQuotaUsage } from "@/components/quota/personal-quota";
import type { PersonalQuota } from "@/lib/personal-quota";
import { RadarRows } from "./radar-view";
import { CompanySummary } from "./company-summary";
import type { QuotaQuery } from "@/server/pages/quota";

type Channel = "agency" | "direct" | "exchange";
const CHANNEL_LABEL: Record<SalesChannel, string> = { agency: "代销", direct: "直销" };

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

function amount(currency: CatalogRow["currency"], status: QuotaState, limit: number | null) {
  if (status === "paused") return "暂停申购";
  if (status === "open") return "开放申购（上限未披露）";
  if (status === "limited" && limit != null) {
    return `${currency === "USD" ? "$" : "¥"}${limit.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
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
  scopes: ReadonlyMap<string, TrialMember[]>;
  personal?: Record<string, PersonalQuota>;
  rules: QuotaRuleIndex;
  impacts: QuotaImpact[];
  assessments: QuotaAssessment[];
  marketClosed?: boolean;
  signedIn?: boolean;
  changedCodes?: ReadonlySet<string>;
};

export function fundSortLinks({ query }: FundListProps) {
  const { sort } = query;
  const quotaSort = sort === "quota" || sort === "quota_asc";
  const trackingSort = sort === "tracking_asc" || sort === "tracking_desc";
  return {
    quotaSort, trackingSort,
    quota: <Link href={quotaHref(query, { sort: sort === "quota" ? "quota_asc" : "quota" })} scroll={false}
          aria-label={`公开限额，${quotaSort ? `当前${sort === "quota" ? "降序" : "升序"}，` : ""}点击按${sort === "quota" ? "升序" : "降序"}排列`}
          className={`inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${quotaSort ? "text-foreground" : ""}`}>
          公开限额 <span aria-hidden="true">{sort === "quota" ? "↓" : sort === "quota_asc" ? "↑" : "↕"}</span>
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
  const dayIssue = trialDayIssue(today, marketClosed, new Date());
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
        const rule = quotaRule(row, salesChannel, today);
        const showNoticeLimit = rule.current && rule.state === "unknown" &&
          original[`${salesChannel}Status`] === "unverified" &&
          original[`${salesChannel}QuoteSourceType`] === "announcement_pdf" &&
          original[`${salesChannel}TradeStatus`] === "limited" &&
          (original[`${salesChannel}DailyLimit`] ?? 0) > 0;
        const checkedAt = rule.observedAt ? formatBeijingDateTime(rule.observedAt) : null;
        const agencyEvidence = salesChannel === "agency"
          ? quotaEvidenceUrl(row.agencyEvidence ?? row.agencySellers.find((seller) => seller.sourceUrl)?.sourceUrl)
          : null;
        const agencySources = salesChannel === "agency"
          ? [...new Set(row.agencySellers.map((seller) => quotaEvidenceUrl(seller.sourceUrl)).filter((url): url is string => Boolean(url)))]
          : [];
        const agencySellerNames = salesChannel === "agency"
          ? row.agencySellers.slice(0, 20).map(({ name }) => ({ name }))
          : [];
        const pool = documentedQuotaPool(row, salesChannel);
        const shared = pool ? scopes.get(pool) ?? [] : [];
        const scope = rule.conflict ? "共用额度待核实" : shared.some(item => item.channel !== shared[0].channel) ? "直销与代销共用额度" :
          shared.length > 1 ? "多个基金份额共用额度" :
            salesChannel === "direct" ? "该份额 · 基金公司直销" : "该份额 · 代销规则";
        const terms = trialRule(rule, today, original[`${salesChannel}Status`] === "verified", salesChannel, shared);
        const trial = marketClosed || terms.kind === "reference" ? dayIssue ?? terms : terms;
        const personalQuota = personal[`${row.code}:${salesChannel}`];
        const future = (rules[quotaImpactKey(row.code, salesChannel)] ?? []).filter((entry) => entry.kind === "announced")
          .sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
        const isPlanForRow = (plan: QuotaAssessment["plan"]) =>
          plan.symbol === row.code && plan.channelKind === salesChannel;
        const affected = impacts.filter((impact) => impact.plans.some(isPlanForRow));
        const unknown = assessments.find(({ plan, rule: assessmentRule }) =>
          isPlanForRow(plan) && (!assessmentRule || assessmentRule.limit == null));
        const sharedLabel = shared.length > 1;
        const quote = marketClosed ? null : <>
          {rule.conflict ? <span className="trade-state" data-state="unknown">共用额度待核实</span> : showNoticeLimit ? <>
            <span>公告限额 {amount(original.currency, "limited", original[`${salesChannel}DailyLimit`])}</span>
            <span className="block text-xs text-muted-foreground">销售渠道待核实</span>
          </> : <span className="trade-state" data-state={rule.state}>{amount(row.currency, rule.state, rule.limit)}</span>}
          {sharedLabel ? <span className="block text-xs text-muted-foreground">共用额度</span> : null}
        </>;
        const historical = marketClosed && rule.source ? <a key={salesChannel} href={rule.source} target="_blank" rel="noreferrer">
          {CHANNEL_LABEL[salesChannel]} · 原始依据{checkedAt && "（" + checkedAt + " 核对）"} ↗
        </a> : null;
        const evidence = !marketClosed && <>
          {agencyEvidence ? <EvidenceDialog kind="sales" lazy={row.agencyEvidence != null} channel={CHANNEL_LABEL[salesChannel]} fundName={row.name} code={row.code} sourceUrl={agencyEvidence}
            sourceUrls={agencySources} sellerCount={row.agencySellers.length} sellers={agencySellerNames} /> : null}
          {rule.source || future.length || affected.length || unknown ? <EvidenceDialog kind="notice" channel={CHANNEL_LABEL[salesChannel]} fundName={row.name} code={row.code} sourceUrl={rule.source ?? null}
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
        </>;
        const action = !marketClosed && row.currency === "CNY" && row.venue === "otc" &&
          (rule.state === "open" || (rule.state === "limited" && (rule.limit ?? 0) > 0))
            ? <Link className="quota-action"
                href={dcaAddHref(row.code, salesChannel, defaultDcaAccount(salesChannel))}>新增定投</Link>
            : !marketClosed && row.currency === "CNY" && (rule.state === "unknown" || rule.state === "paused")
              ? <span className="text-xs text-muted-foreground">未计入</span> : null;
        return {
          channel: salesChannel, label: CHANNEL_LABEL[salesChannel], quote, trial, evidence, action, historical,
          personalQuota, purchaseFee: fee(row, salesChannel),
        };
      });
      return {
        row, channelRows, navDisplayDate,
        hasPlan: channelRows.some(({ personalQuota }) => personalQuota?.ownPlanCount),
        nav: row.nav == null ? "—" : formatNav(row.nav),
        change: percent(row.dailyChangePct),
        changeClass: row.dailyChangePct == null ? "" : row.dailyChangePct < 0 ? "text-loss" : "text-gain",
        trackingError: row.trackingErrorPct == null ? "—" : formatPercent(row.trackingErrorPct),
      };
    }),
  }));
}

export function FundTable(props: FundListProps) {
  const { rows, marketClosed: closed = false, channel, personal = {}, query } = props;
  const display = channel === "exchange" ? [] : props.channels ?? [channel];
  const showPersonal = rows.some(row => display.some(ch => personal[row.code + ":" + ch]));
  const { quota, tracking } = fundSortLinks(props);
  const groups = fundGroups(props);
  const funds = groups.flatMap(group => group.rows);
  const sorted = channel === "exchange" ? rows : sortOtcFunds(rows, channel, query.sort);
  const showNav = funds.some(fund => fund.row.nav != null || fund.navDisplayDate != null);
  const showTracking = funds.some(fund => fund.row.trackingErrorPct != null);
  const showFees = closed && funds.some(fund => fund.channelRows.some(item => item.purchaseFee !== "—"));
  return <QuotaClock day={props.today} initial={quotaWindow(props.today, closed, new Date())}>
    <div className="radar-funds" data-closed={closed}>
    <div className="radar-heading radar-grid">
      <span>基金名称 / 代码　{rows.length} 只</span>
      {showNav && <span className="nav-price">单位净值 / 日涨跌</span>}
      {showTracking && <span className="tracking-price">{tracking}</span>}
      {showFees && <span className="radar-fee">手续费</span>}
      {!closed && display.map(ch => <span key={ch} className="channel-price">
        <Link scroll={false} href={quotaHref(query, {
          ...(rows[0]?.currency === "USD" ? { usdChannel: ch } : { channel: ch }),
          sort: channel === ch && query.sort === "quota" ? "quota_asc" : "quota",
        })}>{CHANNEL_LABEL[ch]}额度 {channel !== ch || query.sort.startsWith("tracking") ? "↕" : query.sort === "quota" ? "↓" : "↑"}</Link>
        {showPersonal && <small><QuotaLabel reference="个人余量参考">今日预计剩余</QuotaLabel></small>}
      </span>)}
      <span className="radar-end">{closed ? "详情" : "操作"}</span>
    </div>
    <div className="radar-sort">{!closed && quota}{showTracking && tracking}</div>
    <RadarRows key={quotaHref(query)} flatOrder={sorted.map(row => row.code)} groups={groups.map((group, index) => ({
      codes: group.rows.map(({ row }) => row.code),
      summary: <CompanySummary manager={group.manager} index={index} rows={group.rows.map(({ row }) => row)}
        closed={closed} changedCodes={props.changedCodes}
        planned={props.signedIn ? group.rows.filter(fund => fund.hasPlan).length : null} />,
    }))} rows={new Map(funds.map(({ row, channelRows, navDisplayDate, hasPlan, nav, change, changeClass, trackingError }, index) => {
      const channels = channelRows.map(item => ({
        channel:item.channel, label:item.label, quote:item.quote, rule:item.trial,
        fee:item.purchaseFee, action:item.action, evidence:item.evidence,
        usage: item.personalQuota ? <div className="radar-personal">
          <div className="op-between"><QuotaLabel reference="个人余量参考">今日预计剩余</QuotaLabel><PersonalQuotaLine value={item.personalQuota} /></div>
          <PersonalQuotaUsage value={item.personalQuota} /></div> : null,
      }));
      const preferred = channels.find(item => item.channel === channel && item.rule.kind === "reference")
        ?? channels.find(item => item.rule.kind === "reference") ?? channels.find(item => item.channel === channel);
      const facts = <div className="radar-facts">
        <div className="op-between"><span>单位净值{navDisplayDate && " · " + navDisplayDate}</span><strong>{nav}　<span className={changeClass}>{change}</span></strong></div>
        <div className="op-between">年化跟踪误差<strong>{trackingError}</strong></div>
        {closed && channels.map(c => <div className="op-between" key={c.channel}>{c.label}购买手续费<strong>{c.fee}</strong></div>)}
        {closed && channelRows.some(c => c.historical) && <details className="radar-history">
          <summary>历史依据 · 不代表下一交易日额度</summary>
          {channelRows.map(c => c.historical)}
        </details>}
        <a href={row.detailUrl} target="_blank" rel="noreferrer">{THEME[row.theme]} · 查看基金资料 ↗</a>
      </div>;
      return [row.code, <article key={row.code} className="radar-fund" data-code={row.code}>
        <QuotaTrial code={row.code} name={row.name} currency={row.currency} day={props.today}
          closed={closed} channels={channels} facts={facts} preferred={preferred?.channel ?? channels[0]?.channel}>
          <span className="radar-grid">
            <span className="radar-name">
              <FundMark name={row.manager?.trim() || "?"} index={index} />
              <span><strong>{row.name}</strong><small>{row.code}　<span className="radar-manager">{row.manager?.trim() || "待核验"}</span>
                {row.productType === "active" && <span> 主动管理</span>}
                {hasPlan && <em>定投中</em>}</small></span>
            </span>
            {showNav && <span className="nav-price">{nav} <span className={changeClass}>{change}</span>
              {navDisplayDate && <small><span className="sr-only">净值展示日</span><time dateTime={navDisplayDate}>{navDisplayDate}</time></small>}
            </span>}
            {showTracking && <span className="tracking-price">{trackingError}</span>}
            {showFees && <span className="radar-fee">{channels.map(c => <small key={c.channel}>{c.label} {c.fee}</small>)}</span>}
            {!closed && display.map(ch => {
              const line = channelRows.find(item => item.channel === ch);
              return <span key={ch} className="channel-price" data-channel={ch}>
                <span className="radar-label">{CHANNEL_LABEL[ch]} </span>
                <span className="quota-limit">{line?.quote ?? "—"}</span>
                {showPersonal && <span className="quota-remaining"><PersonalQuotaLine label={display.length > 1 ? CHANNEL_LABEL[ch] : undefined}
                  value={line?.personalQuota} /></span>}
              </span>;
            })}
            <span className="radar-end">{!closed && <span>{channels.some(c => c.rule.kind === "reference") ? <QuotaLabel reference="详情">试算</QuotaLabel> : "详情"}</span>}<Icon name="chev" /></span>
          </span>
        </QuotaTrial>
      </article>] as const;
    }))} />
    </div>
  </QuotaClock>;
}
