"use client";

import { useContext, useMemo, useState, type ReactNode } from "react";
import Link, { SiteContext } from "@/components/site-navigation";
import { FilterPanel } from "@/components/filter-panel";
import { dcaFilterHref } from "@/lib/dca-navigation";
import { ChevronDown, RotateCcw } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { purchasePlatform, type PurchasePlatformRow } from "@/lib/purchase-platform";
import { Money, Qty } from "@/components/money";
import { GainRate } from "./gain-rate";
import { shiftISO } from "@/lib/format";
import { HOLDING_FUND_LABELS, type HoldingFundCategory, type HoldingFundScope } from "@/lib/fund-category";
import type { AllocationDimension } from "@/lib/holding-allocation";
import {
  filterHoldingFundScope, filterHoldingPositions, filterHoldingPurchaseScope, groupHoldingChannels, groupNasdaqHoldings,
  sortHoldingGroups, summarizeNasdaqHoldings, type HoldingChannelGroup, type HoldingGroup, type HoldingSortOrder,
} from "@/lib/holdings-dashboard";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import type { PositionDetail } from "@/server/ledger";
import { holdingPlatformLabel, HoldingsFilters } from "./holdings-filters";
import { DeletePositionButton, PositionForm } from "./holdings-forms";
import { PendingHoldingsDialog } from "./pending-holdings-dialog";
import { RefreshFundNav } from "./refresh-fund-nav";
import { MobileHoldingAnalysis, MobileCategories } from "@qmp/mobile/holdings/analysis";
import { HoldingAnalysis } from "./holding-analysis";
import { HoldingCategories } from "./holding-categories";

function incomeLabel(incomeDate: string | null): string {
  return incomeDate ? `${incomeDate} 收益` : "单日收益";
}

function calendarDateLabel(date: string, today: string): string {
  const [year, month, day] = date.split("-");
  const prefix = year === today.slice(0, 4) ? "" : `${year}年`;
  return `${prefix}${Number(month)}月${Number(day)}日`;
}

function summaryIncomeLabel(date: string | null, today: string): string {
  if (!date) return "单日收益";
  const label = calendarDateLabel(date, today);
  if (date === today) return `今日收益（${label}）`;
  if (date === shiftISO(today, -1)) return `昨日收益（${label}）`;
  return `${label}收益`;
}

function sourceDescription({ confirmedCount, recordedCount, estimatedCount, baselineCount }: Pick<HoldingGroup, "confirmedCount" | "recordedCount" | "estimatedCount" | "baselineCount">) {
  return [
    baselineCount > 0 ? `${baselineCount} 个校准基准` : null,
    confirmedCount > 0 ? `${confirmedCount} 笔平台确认` : null,
    recordedCount > 0 ? `${recordedCount} 笔录入或历史持仓` : null,
    estimatedCount > 0 ? `${estimatedCount} 笔净值估算` : null,
  ].filter(Boolean).join(" · ");
}

function PrivateValue({ visible, children }: { visible: boolean; children: ReactNode }) {
  return visible ? children : <span className="font-mono" aria-label="金额已隐藏">••••</span>;
}

function SummaryMetric({ label, children, detail, prominent }: { label: string; children: ReactNode; detail: ReactNode; prominent?: boolean }) {
  return <>
    <span className="block text-xs font-medium text-muted-foreground">{label}</span>
    <span className={`mt-1.5 block break-words text-xl font-semibold tracking-tight ${prominent ? "pc:text-3xl" : "pc:text-2xl"}`}>{children}</span>
    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{detail}</span>
  </>;
}

export function HoldingsExplorer({ positions, history, today, names, managers, qdiiFunds, shareClasses, fundCategories = {}, syncErrors = {}, initialFund = "", initialAccount = "all" }: {
  positions: PositionDetail[];
  history: HoldingReturnHistory;
  today: string;
  names: Record<string, string>;
  managers: Record<string, string>;
  qdiiFunds: Record<string, boolean>;
  shareClasses?: Record<string, string>;
  fundCategories?: Record<string, HoldingFundCategory>;
  syncErrors?: Record<string, string>;
  initialFund?: string;
  initialAccount?: string;
}) {
  const [scope, setScope] = useState<HoldingFundScope>("all");
  const [query, setQuery] = useState(initialFund);
  const [platform, setPlatform] = useState(initialAccount);
  const [sort, setSort] = useState<HoldingSortOrder>("value");
  const showNumbers = useAmountVisibility();

  const { comparisonGroups, matchedSeries } = useMemo(() => {
    function match<T extends PurchasePlatformRow & { account: string }>(rows: T[]) {
      const matched = filterHoldingPositions(rows, names, query, "all", shareClasses);
      return filterHoldingPurchaseScope(matched, managers, platform);
    }
    return {
      comparisonGroups: groupNasdaqHoldings(match(positions), names, qdiiFunds, fundCategories),
      matchedSeries: match(history.series),
    };
  }, [positions, history.series, names, managers, qdiiFunds, fundCategories, query, platform, shareClasses]);

  const groups = useMemo(() => scope === "all" ? comparisonGroups : comparisonGroups.filter(group => group.category === scope),
    [comparisonGroups, scope]);
  const summary = useMemo(() => summarizeNasdaqHoldings(groups), [groups]);
  const filteredHistory = useMemo(() => ({
    dates: history.dates,
    series: filterHoldingFundScope(matchedSeries, names, scope, fundCategories),
    currentAssets: summary.fundCount ? {
      date: today,
      marketValue: summary.unvaluedCount ? null : summary.marketValue ?? 0,
      pendingCash: summary.pendingCash,
    } : undefined,
  }), [history.dates, matchedSeries, names, scope, fundCategories, summary, today]);

  const settledFundCount = groups.filter((group) => group.settledCount > 0).length;
  const sortedGroups = useMemo(() => sortHoldingGroups(groups, sort), [groups, sort]);
  const hasSearchOrPlatform = platform !== "all" || query.trim() !== "";
  const isFiltered = hasSearchOrPlatform || scope !== "all";
  const canReset = query !== "" || scope !== "all" || platform !== "all" || sort !== "value";
  const hasActivePositions = positions.some((position) => position.status === "settled" || position.status === "pending");

  function clearFilters() {
    setQuery("");
    setScope("all");
    setPlatform("all");
  }

  function resetFilters() {
    clearFilters();
    setSort("value");
  }

  function chooseAllocation(dimension: AllocationDimension, key: string) {
    if (dimension === "fund") {
      setQuery(key);
      if (mobile) requestAnimationFrame(() => document.getElementById("holdings-list-title")?.scrollIntoView({ block: "start" }));
    }
    else if (dimension === "platform") setPlatform(key);
    else setScope(key as HoldingFundScope);
  }

  const mobile = useContext(SiteContext) === "mobile";
  const { names: platformNames } = useNamedPlatforms();
  const range = scope === "all" ? (hasSearchOrPlatform ? "当前筛选" : "全部基金") : HOLDING_FUND_LABELS[scope] + (hasSearchOrPlatform ? " · 已筛选" : "");
  const analysisProps = { range, filtered: isFiltered, groups, comparisonGroups, managers, history: filteredHistory, narrowed: hasSearchOrPlatform, onChoose: chooseAllocation };
  const categories = hasActivePositions && <HoldingCategories groups={comparisonGroups} scope={scope} onChange={setScope}
    narrowed={hasSearchOrPlatform} onReset={clearFilters} />;

  return <div className={mobile ? "holdings-desk phone-stack" : "holdings-desk space-y-4"}>
    {!mobile &&
    <section aria-label="持仓总览" className="space-y-3">
      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-border bg-card pc:grid-cols-4">
        <div className="min-w-0 dark-metric border-r border-b border-border p-4 pc:border-b-0 pc:px-5">
          <SummaryMetric label={summary.unvaluedCount ? "持仓市值 · 已估值部分" : "持仓市值"} prominent
            detail={summary.navDates.length ? summary.navDates.map(([date, count]) => (
              <span key={date} className="block">{count} 只按 <time dateTime={date}>{calendarDateLabel(date, today)}</time>净值</span>
            )) : "暂无可估值的基金"}>
            <PrivateValue visible={showNumbers}><Money value={summary.marketValue} /></PrivateValue>
          </SummaryMetric>
        </div>
        <div className="min-w-0 border-b border-border p-4 pc:border-r pc:border-b-0 pc:px-5">
          <SummaryMetric label={summary.unvaluedCount ? "持仓收益 · 已估值部分" : "持仓收益"} detail={<>
            收益率 <PrivateValue visible={showNumbers}><GainRate rate={summary.gainRate} /></PrivateValue>
          </>}>
            <PrivateValue visible={showNumbers}><Money value={summary.holdingPnl} signed /></PrivateValue>
          </SummaryMetric>
        </div>
        <div className="min-w-0 border-r border-border p-4 pc:px-5">
          <SummaryMetric label={summaryIncomeLabel(summary.incomeDate, today)} detail={summary.incomeDate ? <>
            已计入 {summary.incomeFundCount}/{settledFundCount} 只基金
            {summary.incomeFundCount < settledFundCount ? "（部分）" : ""}
          </> : "暂无可计算的单日收益"}>
            <PrivateValue visible={showNumbers}><Money value={summary.today} signed /></PrivateValue>
          </SummaryMetric>
        </div>
        <div className="min-w-0 p-4 pc:px-5">
          <SummaryMetric label="持仓总成本" detail="按账本中的持仓成本汇总">
            <PrivateValue visible={showNumbers}><Money value={summary.settledCount ? summary.cost : null} /></PrivateValue>
          </SummaryMetric>
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-1 text-xs leading-relaxed text-muted-foreground">
        <div className="flex items-center gap-3">
          <p role="status">{isFiltered ? "当前筛选" : "组合总览"} · {summary.fundCount} 只基金{sourceDescription(summary) ? ` · ${sourceDescription(summary)}` : ""}</p>
          {isFiltered && <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={resetFilters}>
            <RotateCcw size={13} aria-hidden />恢复全部持仓
          </button>}
        </div>
        <p>{summary.unvaluedCount ? `${summary.unvaluedCount} 笔缺少可用净值或份额，未计入市值与收益。` :
          summary.estimatedCount ? "市值与收益含系统按净值估算的份额。" : null}</p>
      </div>
    </section>}

    <FilterPanel label="搜索、筛选与排序" active={canReset}>
      <HoldingsFilters rows={positions} managers={managers} query={query} scope={scope} platform={platform} sort={sort}
        onQueryChange={setQuery} onScopeChange={setScope} onPlatformChange={setPlatform} onSortChange={setSort} />
    </FilterPanel>

    {mobile ? <>
      {isFiltered && <div className="active-holdings"><span role="status">{[query, scope !== "all" && HOLDING_FUND_LABELS[scope], platform !== "all" && holdingPlatformLabel(platform, platformNames)].filter(Boolean).join(" · ")} · {groups.length} 只</span>
        <button type="button" onClick={clearFilters}>清除筛选</button></div>}
      <MobileHoldingAnalysis {...analysisProps} summary={summary} />
    </> : <><HoldingAnalysis {...analysisProps} />{categories}</>}

    <section aria-labelledby="holdings-list-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="holdings-list-title" className="text-xl font-semibold tracking-tight">基金持仓{scope !== "all" && ` · ${HOLDING_FUND_LABELS[scope]}`}</h2>
          {!mobile && <p className="mt-1 text-sm text-muted-foreground">按基金汇总，可展开查看各购买平台。</p>}
        </div>
        <div className="flex items-center gap-3">
          <p aria-live="polite" aria-atomic="true" className="text-sm text-muted-foreground">{scope !== "all" && <span className="sr-only">{HOLDING_FUND_LABELS[scope]}，</span>}显示 {groups.length} 只基金{groups.length > settledFundCount && `，其中 ${groups.length - settledFundCount} 只仅待确认`}</p>
          <button type="button" onClick={resetFilters} disabled={!canReset}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper disabled:opacity-40">
            <RotateCcw className="size-3.5" aria-hidden="true" />恢复默认
          </button>
        </div>
      </div>

      {mobile && categories && <MobileCategories>{categories}</MobileCategories>}
      {mobile && sortedGroups.length > 0 && <div className="flex justify-between px-2 text-xs text-muted-foreground"><span>基金 / 代码</span><span>持仓市值 / 持仓收益</span></div>}
      <div id="holdings-results" className="space-y-3">
        {sortedGroups.length ? sortedGroups.map((group) => <HoldingCard key={group.symbol} group={group} showNumbers={showNumbers}
          syncError={syncErrors[group.symbol]} fundOptions={names} fundManagers={managers} />) : (
          <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
            <p className="font-medium">{hasActivePositions ? "没有符合条件的持仓" : "还没有基金持仓"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{hasActivePositions
              ? "试试其他基金名称、代码或购买平台。"
              : "可以录入已有持仓，或导入购买平台的持仓 CSV。"}</p>
            {hasActivePositions && canReset ? <button type="button" onClick={resetFilters} className="mt-3 rounded-lg px-4 py-2 text-sm text-copper hover:bg-copper/5 focus-visible:ring-2 focus-visible:ring-copper">恢复默认</button> : null}
          </div>
        )}
      </div>
    </section>
  </div>;
}

function HoldingCard({ group, showNumbers, fundOptions, fundManagers, syncError }: {
  group: HoldingGroup;
  showNumbers: boolean;
  fundOptions: Record<string, string>;
  fundManagers: Record<string, string>;
  syncError?: string;
}) {
  const channels = groupHoldingChannels(group.positions);
  const mobile = useContext(SiteContext) === "mobile";
  return <details id={`holding-${group.symbol}`} className="group scroll-mt-24 overflow-hidden rounded-2xl border border-border bg-card open:border-copper/40">
    {mobile ? <summary className="phone-holding-row">
      <span className="font-medium leading-snug wrap-anywhere">{group.name}</span>
      <strong><PrivateValue visible={showNumbers}><Money value={group.marketValue} /></PrivateValue></strong>
      <span className="text-xs text-muted-foreground">{group.symbol}{group.pendingCount > 0 && ` · ${group.pendingCount} 笔待确认`}{group.unvaluedCount > 0 && " · 缺估值"}</span>
      <span className="text-xs"><PrivateValue visible={showNumbers}><Money value={group.holdingPnl} signed /></PrivateValue></span>
      <ChevronDown size={15} aria-hidden />
    </summary> : <summary className="grid cursor-pointer list-none items-center gap-x-4 gap-y-3 px-5 py-4 hover:bg-muted/25 pc:grid-cols-[minmax(0,1fr)_minmax(0,32rem)_auto] [&::-webkit-details-marker]:hidden">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold leading-snug">{group.name}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          <span className="font-mono text-copper">{group.symbol}</span>
          {` · ${HOLDING_FUND_LABELS[group.category]}`}
          {group.navAsOf ? ` · 净值日 ${group.navAsOf}` : ""}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {[sourceDescription(group), group.pendingCount > 0 && `${group.pendingCount} 笔待确认申购`].filter(Boolean).join(" · ")}
          {group.unvaluedCount ? ` · ${group.unvaluedCount} 笔估值缺口` : ""}
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-2 pc:grid-cols-4">
        <CardMetric label={group.unvaluedCount ? "已估值市值" : "持仓市值"}><PrivateValue visible={showNumbers}><Money value={group.marketValue} /></PrivateValue></CardMetric>
        <CardMetric label="持仓收益"><PrivateValue visible={showNumbers}><Money value={group.holdingPnl} signed /></PrivateValue></CardMetric>
        <CardMetric label="收益率"><PrivateValue visible={showNumbers}><GainRate rate={group.gainRate} /></PrivateValue></CardMetric>
        <CardMetric label={incomeLabel(group.incomeDate)}><PrivateValue visible={showNumbers}><Money value={group.today} signed /></PrivateValue></CardMetric>
      </div>
      <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
    </summary>}
    <div className="space-y-3 border-t border-border bg-background/45 px-5 py-4">
      {mobile && <>
        <h3 className="text-sm font-semibold">{group.name}</h3>
        <p className="text-xs text-muted-foreground">{[HOLDING_FUND_LABELS[group.category], sourceDescription(group), group.navAsOf && `净值日 ${group.navAsOf}`].filter(Boolean).join(" · ")}</p>
        <div className="grid grid-cols-2 gap-2">
          <CardMetric label="收益率"><PrivateValue visible={showNumbers}><GainRate rate={group.gainRate} /></PrivateValue></CardMetric>
          <CardMetric label={incomeLabel(group.incomeDate)}><PrivateValue visible={showNumbers}><Money value={group.today} signed /></PrivateValue></CardMetric>
        </div>
      </>}
      {syncError ? <p className="text-xs text-limit">净值更新暂缓，估值沿用账本中最近可用的净值。</p> : null}
      {group.unvaluedCount > 0 ? <p className="text-xs text-limit">{group.unvaluedCount} 笔持仓缺少可用净值或份额，未计入市值与收益。</p> : null}
      {syncError || group.unvaluedCount > 0 ? <RefreshFundNav code={group.symbol} /> : null}
      {channels.map((channel) => <ChannelSummary key={channel.key} channel={channel} group={group} showNumbers={showNumbers}
        fundOptions={fundOptions} fundManagers={fundManagers} />)}
    </div>
  </details>;
}

function ChannelSummary({ channel, group, showNumbers, fundOptions, fundManagers }: {
  channel: HoldingChannelGroup;
  group: HoldingGroup;
  showNumbers: boolean;
  fundOptions: Record<string, string>;
  fundManagers: Record<string, string>;
}) {
  const { names: platformNames } = useNamedPlatforms();
  const platform = purchasePlatform({ account: channel.account, platformKey: channel.platformKey, symbol: group.symbol }, fundManagers, platformNames);
  const label = platform.label;
  const settled = channel.settledPositions.length > 0;
  const balanceAsOf = channel.settledPositions.find((position) => position.balanceAsOf)?.balanceAsOf;
  return <article aria-label={`${label}持仓明细`} className="space-y-3 rounded-xl border border-border bg-card px-4 py-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-primary">
          <h4 className="text-sm font-semibold text-foreground">{label}</h4>
          <Link href={`/records?${new URLSearchParams({ fund: group.symbol, account: platform.key })}`}>申购记录 ↗</Link>
          {group.positions.some(position => position.exposure === "nasdaq") && <>
            <Link href={`${dcaFilterHref({ channel: platform.channel, detail: platform.detail, query: group.symbol })}#dca-plans`}>关联定投 ↗</Link>
            <Link href={`/quota?type=all&q=${group.symbol}&channel=${platform.channel}#quota-results`}>渠道额度 ↗</Link>
          </>}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{sourceDescription(channel) || "尚无已入账份额"}{balanceAsOf ? ` · 覆盖至 ${balanceAsOf}` : ""}</p>
      </div>
      <ChannelActions channel={channel} fundOptions={fundOptions} fundManagers={fundManagers} />
    </div>
    <div className="grid grid-cols-2 gap-x-4 gap-y-3 pc:grid-cols-6">
      <CardMetric label={channel.unvaluedCount ? "已估值市值" : "持仓市值"}><PrivateValue visible={showNumbers}><Money value={channel.marketValue} /></PrivateValue></CardMetric>
      <CardMetric label="持仓成本"><PrivateValue visible={showNumbers}><Money value={settled ? channel.cost : null} /></PrivateValue></CardMetric>
      <CardMetric label="持有份额"><PrivateValue visible={showNumbers}><Qty value={channel.shares} /></PrivateValue></CardMetric>
      <CardMetric label="每份成本"><PrivateValue visible={showNumbers}><Money value={channel.unitCost} fractionDigits={4} /></PrivateValue></CardMetric>
      <CardMetric label="单位净值"><Money value={channel.nav} fractionDigits={4} /></CardMetric>
      <CardMetric label="持仓收益"><PrivateValue visible={showNumbers}><Money value={channel.holdingPnl} signed /></PrivateValue></CardMetric>
    </div>
    {channel.pendingPositions.length ? <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs">
      <span className="text-muted-foreground">待确认资金 <PrivateValue visible={showNumbers}><Money value={channel.pendingCash} /></PrivateValue></span>
      <PendingHoldingsDialog positions={channel.pendingPositions} names={fundOptions} managers={fundManagers}
        trigger={<button type="button" className="font-medium text-copper underline underline-offset-4">查看 {channel.pendingPositions.length} 笔待确认 →</button>} />
    </div> : null}
  </article>;
}

function ChannelActions({ channel, fundOptions, fundManagers }: { channel: HoldingChannelGroup; fundOptions: Record<string, string>; fundManagers: Record<string, string> }) {
  const editable = channel.settledPositions.filter((position) => position.dcaPlanId == null && !position.balanceAsOf);
  if (!editable.length) return null;
  return <div className="flex flex-wrap gap-1">{editable.map((position) => <span key={position.id} className="inline-flex items-center gap-1">
    <PositionForm initial={position} fundOptions={fundOptions} fundManagers={fundManagers} />
    <DeletePositionButton id={position.id} isDcaExecution={false} />
  </span>)}</div>;
}

function CardMetric({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0">
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="mt-1 break-words text-sm font-semibold tabular-nums">{children}</p>
  </div>;
}
