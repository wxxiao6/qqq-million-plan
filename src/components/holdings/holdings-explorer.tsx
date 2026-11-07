"use client";

import { RefreshFundNav } from "./refresh-fund-nav";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, ChevronDown, Eye, EyeOff, RotateCcw } from "lucide-react";
import { PendingHoldingsDialog } from "./pending-holdings-dialog";
import { DeletePositionButton, PositionForm } from "@/components/holdings/holdings-forms";
import { accountLabel } from "@/components/labels";
import { HoldingsFilters } from "./holdings-filters";
import { Money, Qty } from "@/components/money";
import { filterHoldingFundScope, filterHoldingPositions, fundIncomeDate, groupHoldingChannels, groupNasdaqHoldings, holdingGainLabel, holdingReturnRate, marketValueIncludingPending, sortHoldingGroups, summarizeNasdaqHoldings, type HoldingChannelGroup, type HoldingGroup, type HoldingSortOrder } from "@/lib/holdings-dashboard";
import { HOLDING_FUND_LABELS, type HoldingFundCategory, type HoldingFundScope } from "@/lib/fund-category";
import type { PositionDetail } from "@/server/ledger";
import { filterBySalesChannel, salesDetails, type SalesChannelFilter } from "@/lib/sales-channel-filter";
import { setOverviewVisibility, useOverviewVisibility } from "@/components/holdings/overview-visibility";
import { buildHoldingsPerformance, type PerformanceNav } from "@/lib/holdings-performance";
import { formatMoney } from "@/lib/format";
import { roundMoney } from "@/lib/decimal";
import { useRouter } from "next/navigation";
import { holdingsFilterHref } from "@/lib/holdings-filter-url";

function incomeLabel(incomeDate: string | null): string {
  return incomeDate ? `${incomeDate} 收益` : "单日收益";
}

function returnRateLabel(cost: number, pnl: number | null, unvaluedCount: number): string {
  const rate = holdingReturnRate(cost, pnl, unvaluedCount);
  if (rate == null) return unvaluedCount ? "净值覆盖不完整，收益率暂不计算" : "暂无已确认成本，收益率不适用";
  return `收益率 ${new Intl.NumberFormat("zh-CN", { style: "percent", signDisplay: "always", maximumFractionDigits: 2 }).format(rate)}（收益 ÷ 已确认成本）`;
}

export function HoldingsExplorer({ positions, names, managers, qdiiFunds, fundCategories = {}, syncErrors = {}, performanceHistory = [], today,
  initialQuery = "", initialScope = "all", initialChannel = "all", initialDetail = "all", initialSort = "value", initialRange = 90,
}: { positions: PositionDetail[]; names: Record<string, string>; managers: Record<string, string>; qdiiFunds: Record<string, boolean>; fundCategories?: Record<string, HoldingFundCategory>; syncErrors?: Record<string, string>; performanceHistory?: PerformanceNav[]; today: string; initialQuery?: string; initialScope?: HoldingFundScope; initialChannel?: SalesChannelFilter; initialDetail?: string; initialSort?: HoldingSortOrder; initialRange?: 30 | 90 | 180 }) {
  const router = useRouter();
  const [scope, setScope] = useState<HoldingFundScope>(initialScope);
  const [query, setQuery] = useState(initialQuery);
  const [channel, setChannel] = useState<SalesChannelFilter>(initialChannel);
  const [detail, setDetail] = useState(initialDetail);
  const [sort, setSort] = useState<HoldingSortOrder>(initialSort);
  const [range, setRange] = useState<30 | 90 | 180>(initialRange);
  useEffect(() => {
    function restoreFromLocation() {
      const params = new URLSearchParams(window.location.search);
      const rawScope = params.get("scope");
      const nextScope = ["nasdaq", "sp500", "gold", "fund"].includes(rawScope ?? "") ? rawScope as HoldingFundScope : "all";
      const rawChannel = params.get("channel");
      const nextChannel: SalesChannelFilter = rawChannel === "direct" || rawChannel === "agency" ? rawChannel : "all";
      const options = salesDetails(positions, managers, nextChannel);
      const requestedDetail = params.get("detail") ?? "all";
      const rawSort = params.get("sort");
      const rawRange = params.get("range");
      setQuery(params.get("q")?.slice(0, 120) ?? ""); setScope(nextScope); setChannel(nextChannel);
      setDetail(requestedDetail === "all" || options.includes(requestedDetail) ? requestedDetail : "all");
      setSort(["gain", "gainRate", "value", "dayGain", "navDate"].includes(rawSort ?? "") ? rawSort as HoldingSortOrder : "value");
      setRange(rawRange === "30" || rawRange === "180" ? Number(rawRange) as 30 | 180 : 90);
    }
    window.addEventListener("popstate", restoreFromLocation);
    return () => window.removeEventListener("popstate", restoreFromLocation);
  }, [positions, managers]);
  const updateUrl = (next: Partial<{ query: string; scope: HoldingFundScope; channel: SalesChannelFilter; detail: string; sort: HoldingSortOrder; range: 30 | 90 | 180 }>, push = true) => {
    const href = holdingsFilterHref(window.location.search, { query: next.query ?? query, scope: next.scope ?? scope, channel: next.channel ?? channel,
      detail: next.detail ?? detail, sort: next.sort ?? sort, range: next.range ?? range });
    if (push) router.push(href, { scroll: false }); else window.history.replaceState(null, "", href);
  };
  const showNumbers = useOverviewVisibility();

  const groups = useMemo(() => {
    const matching = filterBySalesChannel(filterHoldingPositions(filterHoldingFundScope(positions, names, scope, fundCategories), names, query, "all"), managers, channel, detail);
    return sortHoldingGroups(groupNasdaqHoldings(matching, names, qdiiFunds, fundCategories), sort);
  }, [positions, names, managers, qdiiFunds, fundCategories, query, channel, detail, sort, scope]);

  const summary = useMemo(() => summarizeNasdaqHoldings(groups), [groups]);
  const performance = useMemo(() => buildHoldingsPerformance(groups.flatMap((group) => group.positions), performanceHistory, today), [groups, performanceHistory, today]);
  const isFiltered = channel !== "all" || query.trim().length > 0 || scope !== "all";
  const canReset = query !== "" || scope !== "all" || channel !== "all" || detail !== "all" || sort !== "value";

  function resetFilters() {
    setQuery("");
    setScope("all");
    setChannel("all");
    setDetail("all");
    setSort("value");
    setRange(90);
    updateUrl({ query: "", scope: "all", channel: "all", detail: "all", sort: "value", range: 90 });
  }

  return <>
      <section aria-label="持仓总览" className="@container/overview overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_36px_rgba(70,52,36,.055)]">
        <div className="bg-foreground px-6 py-6 text-primary-foreground @min-[40rem]/overview:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium tracking-[.16em] text-primary-foreground/60">{scope !== "all" ? `${HOLDING_FUND_LABELS[scope]} · 筛选结果` : isFiltered ? "基金持仓 · 筛选结果" : "基金持仓 · 组合总览"}</p>
            <button type="button" onClick={() => setOverviewVisibility(!showNumbers)} aria-pressed={showNumbers}
              aria-label={showNumbers ? "隐藏总览金额" : "显示总览金额"}
              className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-xs text-primary-foreground/70 outline-none transition-colors hover:bg-primary-foreground/10 hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary-foreground/70">
              {showNumbers ? <Eye className="size-4" aria-hidden="true" /> : <EyeOff className="size-4" aria-hidden="true" />}
              {showNumbers ? "隐藏金额" : "显示金额"}
            </button>
          </div>
          <div className="mt-5 grid min-w-0 gap-7 @min-[64rem]/overview:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="min-w-0">
            <p className="text-sm text-primary-foreground/70">{summary.unvaluedCount ? "已估值资产（含待确认资金）" : isFiltered ? "筛选资产合计" : "资产合计"}</p>
            <p className="font-display mt-1 flex h-[1.15em] items-center text-[clamp(2rem,6cqi,4.5rem)] font-semibold leading-none tracking-[-.045em]">
              <OverviewValue visible={showNumbers} prominent><Money value={marketValueIncludingPending(summary.marketValue, summary.pendingCash)} className="whitespace-nowrap font-display" /></OverviewValue>
            </p>
            <p className="mt-4 text-xs text-primary-foreground/60">
              {showNumbers ? <>含待确认资金 · {summary.fundCount} 只基金 · {summary.settledCount} 笔已确认
                {summary.unvaluedCount > 0 ? ` · ${summary.unvaluedCount} 笔缺少净值，未计入资产合计` : ""}</> : "金额已隐藏"}
            </p>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-6 border-t border-primary-foreground/15 pt-5 @min-[20rem]/overview:grid-cols-2 @min-[64rem]/overview:border-l @min-[64rem]/overview:border-t-0 @min-[64rem]/overview:pl-7 @min-[64rem]/overview:pt-0">
            <OverviewNumber label="持仓成本" value={<OverviewValue visible={showNumbers}><Money value={summary.cost} /></OverviewValue>} detail="仅含已确认持仓" />
            <OverviewNumber label={holdingGainLabel(summary.unvaluedCount)} detail={showNumbers ? returnRateLabel(summary.cost, summary.holdingPnl, summary.unvaluedCount) : "收益率已隐藏"} value={<OverviewValue visible={showNumbers}><Money value={summary.holdingPnl} signed className={summary.holdingPnl != null && summary.holdingPnl < 0 ? "!text-[#ffc3b8]" : "!text-[#b4e6c7]"} /></OverviewValue>} />
            <OverviewNumber label={showNumbers ? incomeLabel(summary.incomeDate) : "单日收益"}
              detail={showNumbers && summary.incomeFundCount < summary.fundCount ? `计入该日 ${summary.incomeFundCount} 只基金` : undefined}
              value={<OverviewValue visible={showNumbers}><Money value={summary.today} signed className={summary.today != null && summary.today < 0 ? "!text-[#ffc3b8]" : "!text-[#b4e6c7]"} /></OverviewValue>} />
            <PendingHoldingsDialog positions={groups.flatMap((group) => group.positions)} names={names} managers={managers} trigger={<button type="button" className="@container min-w-0 rounded-lg text-left outline-none transition-colors hover:bg-primary-foreground/10 focus-visible:ring-2 focus-visible:ring-primary-foreground/60" aria-label={showNumbers ? `查看待确认申购，${summary.pendingCount} 笔，合计 ${summary.pendingCash.toFixed(2)} 元` : "查看待确认申购明细"}>
              <span className="flex items-center gap-1 text-xs text-primary-foreground/60">待确认资金<ArrowUpRight className="size-3.5" aria-hidden="true" /></span>
              <span className="mt-1 flex h-[1.6em] items-center whitespace-nowrap text-[clamp(1rem,11cqi,1.5rem)] font-semibold leading-snug tracking-tight"><OverviewValue visible={showNumbers}><Money value={summary.pendingCash} /></OverviewValue></span>
              <span className="mt-1 block text-xs text-primary-foreground/60 underline underline-offset-4">{showNumbers ? `查看 ${summary.pendingCount} 笔待确认` : "查看待确认明细"}</span>
            </button>} />
          </div>
          </div>
        </div>
      </section>

      <PerformanceTrend performance={performance} today={today} range={range} onRangeChange={(nextRange) => { setRange(nextRange); updateUrl({ range: nextRange }); }} />


    <section aria-labelledby="holdings-list-title" className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-medium tracking-[.16em] text-copper">HOLDINGS</p>
        <h2 id="holdings-list-title" className="mt-1 text-2xl font-semibold tracking-tight">基金持仓</h2>
        <p className="mt-1 text-sm text-muted-foreground">按基金汇总，展开后按销售渠道查看实际持有。</p>
      </div>
      <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-end">
        <p aria-live="polite" aria-atomic="true" className="text-sm text-muted-foreground">显示 <span className="font-mono text-foreground">{groups.length}</span> 只基金</p>
        <button type="button" onClick={resetFilters} disabled={!canReset}
          title="清空搜索，恢复全部基金、全部渠道和金额排序"
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground">
          <RotateCcw className="size-3.5" aria-hidden="true" />恢复默认
        </button>
      </div>
    </div>

    <HoldingsFilters rows={positions} managers={managers} query={query} scope={scope} channel={channel} detail={detail} sort={sort}
      onQueryChange={(value) => { setQuery(value); updateUrl({ query: value }, false); }}
      onScopeChange={(value) => { setScope(value); updateUrl({ scope: value }); }}
      onChannelChange={(value) => { setChannel(value); setDetail("all"); updateUrl({ channel: value, detail: "all" }); }}
      onDetailChange={(value) => { setDetail(value); updateUrl({ detail: value }); }}
      onSortChange={(value) => { setSort(value); updateUrl({ sort: value }); }} />

    <div id="holdings-results">
    {groups.length > 0 ? <div className="space-y-3">
      {groups.map((group) => <HoldingCard key={group.symbol} group={group} syncError={syncErrors[group.symbol]} fundOptions={names} fundManagers={managers} />)}
    </div> : <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
      <p className="text-base font-medium">{positions.length ? "没有符合条件的持仓" : "还没有基金持仓"}</p>
      <p className="mt-1 text-sm text-muted-foreground">{positions.length ? "当前条件下没有匹配项，试试其他名称、代码或筛选条件。" : "点击页面右上角的“新增持仓”开始记录。"}</p>
      {positions.length ? <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {query ? <button type="button" onClick={() => setQuery("")} className="min-h-11 rounded-lg border border-border bg-card px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-copper">仅清空搜索</button> : null}
        <button type="button" onClick={resetFilters} className="min-h-11 rounded-lg px-4 text-sm font-medium text-copper outline-none hover:bg-copper/5 focus-visible:ring-2 focus-visible:ring-copper">恢复默认</button>
      </div> : null}
    </div>}
    </div>
  </section>
  </>;
}

function OverviewValue({ visible, prominent = false, children }: { visible: boolean; prominent?: boolean; children: React.ReactNode }) {
  return visible ? children : <span role="img" aria-label="金额已隐藏" className={`inline-block translate-y-[.15em] select-none font-mono font-medium leading-none tracking-[.12em] text-primary-foreground/85 ${prominent ? "text-[clamp(1.5rem,3.5cqi,2.5rem)]" : "text-[.85em]"}`}>
    <span aria-hidden="true">****</span>
  </span>;
}

function OverviewNumber({ label, value, detail }: { label: string; value: React.ReactNode; detail?: React.ReactNode }) {
  return <div className="@container min-w-0">
    <p className="text-xs text-primary-foreground/60">{label}</p>
    <p className="mt-1 flex h-[1.6em] items-center whitespace-nowrap text-[clamp(1rem,11cqi,1.5rem)] font-semibold leading-snug tracking-tight">{value}</p>
    {detail ? <p className="mt-1 text-xs text-primary-foreground/50">{detail}</p> : null}
  </div>;
}

function PerformanceTrend({ performance, today, range, onRangeChange }: { performance: ReturnType<typeof buildHoldingsPerformance>; today: string; range: 30 | 90 | 180; onRangeChange: (range: 30 | 90 | 180) => void }) {
  const rangeStart = new Date(`${today}T00:00:00Z`);
  rangeStart.setUTCDate(rangeStart.getUTCDate() - range + 1);
  const visible = performance.points.filter((point) => point.date >= rangeStart.toISOString().slice(0, 10));
  const complete = visible.filter((point) => point.pnl != null);
  const first = complete[0] ?? null;
  const latest = complete.at(-1) ?? null;
  const periodChange = first && latest ? roundMoney(latest.pnl! - first.pnl!) : null;
  const width = 840, height = 250, left = 48, right = 18, top = 20, bottom = 36;
  const values = complete.map((point) => point.pnl!);
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const pad = high === low ? 1 : (high - low) * 0.12;
  const min = low - pad, max = high + pad;
  const x = (index: number) => left + (visible.length <= 1 ? 0 : index / (visible.length - 1)) * (width - left - right);
  const y = (value: number) => top + (max - value) / (max - min) * (height - top - bottom);
  const segments: string[] = [];
  let segment: string[] = [];
  visible.forEach((point, index) => {
    if (point.pnl == null) {
      if (segment.length) segments.push(segment.join(" "));
      segment = [];
      return;
    }
    segment.push(`${segment.length ? "L" : "M"}${x(index).toFixed(1)},${y(point.pnl).toFixed(1)}`);
  });
  if (segment.length) segments.push(segment.join(" "));
  const mid = visible[Math.floor((visible.length - 1) / 2)];

  return <section aria-labelledby="performance-trend-title" className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_8px_28px_rgba(70,52,36,.04)]">
    <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-5 sm:px-6"><div><h2 id="performance-trend-title" className="text-lg font-semibold">持仓收益走势</h2><p className="mt-1 text-sm text-muted-foreground">扣除新增投入后的组合持有收益估算</p></div><div className="flex gap-1 rounded-xl bg-muted/60 p-1" aria-label="收益趋势日期范围">{([30, 90, 180] as const).map((days) => <button key={days} type="button" aria-pressed={range === days} onClick={() => onRangeChange(days)} className={`min-h-9 rounded-lg px-3 text-xs font-medium transition-colors ${range === days ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>近{days === 30 ? "1个月" : days === 90 ? "3个月" : "6个月"}</button>)}</div></div>
    {complete.length ? <>
      <div className="grid gap-4 px-5 pb-2 pt-5 sm:grid-cols-2 sm:px-6"><div><p className="text-xs text-muted-foreground">区间末持有收益 · {latest?.date}</p><p className="mt-1 text-2xl font-semibold"><Money value={latest?.pnl} signed /></p></div><div><p className="text-xs text-muted-foreground">区间收益变化 · {first?.date} 至 {latest?.date}</p><p className="mt-1 text-2xl font-semibold"><Money value={periodChange} signed /></p></div></div>
      {complete.length > 1 && visible.length > 1 ? <div className="px-3 pb-1 sm:px-5"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="performance-svg-title performance-svg-desc" className="h-auto w-full overflow-visible"><title id="performance-svg-title">{`近${range}日组合持有收益走势`}</title><desc id="performance-svg-desc">收益以已确认份额按当日净值估值，再扣除已确认持仓成本。缺少净值的日期断开显示。</desc><line x1={left} x2={width - right} y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity=".18" strokeDasharray="4 5"/><text x="4" y={y(max - pad * .25)} className="fill-muted-foreground" fontSize="11">{new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(max)}</text><text x="4" y={y(min + pad * .25)} className="fill-muted-foreground" fontSize="11">{new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(min)}</text>{segments.map((path, index) => <path key={index} d={path} fill="none" stroke="var(--copper)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}{visible.map((point, index) => point.pnl == null ? null : <circle key={point.date} cx={x(index)} cy={y(point.pnl)} r={index === visible.length - 1 ? 4 : 1.8} fill="var(--copper)"><title>{`${point.date} · 持有收益 ${formatMoney(point.pnl)} · ${point.valuedFundCount}/${point.activeFundCount} 只基金有净值`}</title></circle>)}<text x={left} y={height - 8} className="fill-muted-foreground" fontSize="11">{visible[0]?.date}</text>{mid ? <text x={x(Math.floor((visible.length - 1) / 2))} y={height - 8} textAnchor="middle" className="fill-muted-foreground" fontSize="11">{mid.date}</text> : null}<text x={width - right} y={height - 8} textAnchor="end" className="fill-muted-foreground" fontSize="11">{visible.at(-1)?.date}</text></svg></div> : <p className="px-5 py-6 text-sm text-muted-foreground">目前不足两个完整估值日，累积更多净值后会显示趋势。</p>}
      <div className="space-y-1 border-t border-border px-5 py-4 text-xs leading-relaxed text-muted-foreground sm:px-6"><p>计算口径：截至估值日的已确认份额 × 净值 − 当日已确认持仓成本；申购 T 日优先使用交易净值，其他日期最多沿用 10 天内最近公布净值。新增申购按 T 日纳入，期初持仓从录入日开始；待确认资金不计收益。</p><p>净值缺失或超过 10 天未更新时显示断点。{performance.latestDataDate ? `最新净值日期：${performance.latestDataDate}。` : "暂无净值历史。"}{performance.gapCount ? `当前范围有 ${performance.gapCount} 个日期因净值覆盖不足而留空。` : ""}{performance.excludedPositionCount ? `另有 ${performance.excludedPositionCount} 笔持仓缺少份额或起算日期，未纳入历史估算。` : ""}</p></div>
    </> : <div className="px-5 pb-5 pt-6 sm:px-6"><p className="text-sm font-medium">暂时无法绘制收益走势</p><p className="mt-1 text-sm text-muted-foreground">需要至少一个完整净值日，以及可确认的持仓份额和起算日期。净值更新后会自动补充趋势。</p><p className="mt-3 text-xs leading-relaxed text-muted-foreground">计算口径：截至估值日的已确认份额 × 净值 − 已确认持仓成本；申购 T 日优先使用交易净值，其他日期最多沿用 10 天内最近公布净值；期初持仓从录入日开始，待确认资金不计收益。{performance.excludedPositionCount ? `${performance.excludedPositionCount} 笔持仓缺少份额或起算日期。` : ""}</p></div>}
  </section>;
}

function HoldingCard({ group, fundOptions, fundManagers, syncError }: { group: HoldingGroup; fundOptions: Record<string, string>; fundManagers: Record<string, string>; syncError?: string }) {
  const channels = groupHoldingChannels(group.positions);
  return <details id={`holding-${group.symbol}`} className="group scroll-mt-24 overflow-hidden rounded-2xl border border-border bg-card shadow-[0_5px_18px_rgba(70,52,36,.035)] open:border-copper/40">
    <summary className="relative flex cursor-pointer list-none flex-col gap-4 px-5 py-5 marker:hidden hover:bg-muted/25 sm:px-6 lg:flex-row lg:items-center [&::-webkit-details-marker]:hidden">
      <div className="w-full min-w-0 pr-6 lg:min-w-48 lg:flex-1 lg:pr-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium text-copper">{group.symbol}</span>
          {group.category !== "nasdaq" ? <span className={`rounded border px-2 py-0.5 text-[10px] font-medium ${group.category === "gold" ? "border-amber-600/20 bg-amber-500/10 text-amber-800" : "border-transparent bg-muted text-muted-foreground"}`}>{HOLDING_FUND_LABELS[group.category]}</span> : null}
        </div>
        <h3 className="mt-1.5 line-clamp-2 text-base font-semibold leading-snug" title={group.name}>{group.name}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{group.settledCount} 笔已确认 · {group.positions.length} 笔记录{group.navAsOf ? ` · 净值 ${group.navAsOf}` : ""}{group.unvaluedCount ? ` · ${group.unvaluedCount} 笔净值同步中` : syncError ? " · 净值更新暂缓" : ""}</p>
      </div>
      <div className="grid w-full min-w-0 grid-cols-2 gap-x-5 gap-y-2 sm:gap-x-8 lg:w-[510px] lg:shrink-0 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
        <CardMetric label={group.unvaluedCount ? "已估值资产" : "资产合计"} value={<Money value={marketValueIncludingPending(group.marketValue, group.pendingCash)} />} />
        <CardMetric label={holdingGainLabel(group.unvaluedCount)} detail={returnRateLabel(group.cost, group.holdingPnl, group.unvaluedCount)} value={<Money value={group.holdingPnl} signed />} />
        <CardMetric label={incomeLabel(group.incomeDate)} value={<Money value={group.today} signed />} />
      </div>
      <ChevronDown className="absolute right-5 top-6 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 lg:static" aria-hidden="true" />
    </summary>
    <div className="@container/channels border-t border-border bg-background/45 px-5 pb-5 pt-4 sm:px-6">
      {syncError ? <p className="mb-2 text-xs text-limit">更新暂缓：保留最近已公布净值，稍后自动重试。</p> : null}
      {syncError || group.unvaluedCount > 0 ? <div className="mb-3"><RefreshFundNav code={group.symbol} /></div> : null}
      {group.unvaluedCount > 0 ? <p className="mb-3 text-xs text-limit">{group.unvaluedCount} 笔已确认持仓缺少净值，未计入上方资产合计与收益。</p> : null}
      <div className="hidden grid-cols-[20%_21%_22%_21%_16%] border-b border-border pb-2 text-xs text-muted-foreground @min-[52rem]/channels:grid" aria-hidden="true">
        <span>销售渠道</span><span>资产合计</span><span>持仓单价 / 份额</span><span>持有收益</span><span className="text-right">操作</span>
      </div>
      <div className="space-y-3 @min-[52rem]/channels:space-y-0">
        {channels.map((channel) => <ChannelSummary key={channel.account} channel={channel} group={group} fundOptions={fundOptions} fundManagers={fundManagers} />)}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">资产合计含待确认资金；持仓成本、单价和收益仅计算已确认部分。持仓单价＝持仓成本 ÷ 持有份额。</p>
    </div>
  </details>;
}

function ChannelSummary({ channel, group, fundOptions, fundManagers }: { channel: HoldingChannelGroup; group: HoldingGroup; fundOptions: Record<string, string>; fundManagers: Record<string, string> }) {
  const label = channel.account === "gf_direct" ? fundManagers[group.symbol] ?? "基金管理人" : accountLabel(channel.account);
  return <article aria-label={`${label}持仓明细`} className="min-w-0 rounded-xl border border-border bg-card p-4 @min-[52rem]/channels:grid @min-[52rem]/channels:grid-cols-[20%_21%_22%_21%_16%] @min-[52rem]/channels:rounded-none @min-[52rem]/channels:border-0 @min-[52rem]/channels:border-b @min-[52rem]/channels:bg-transparent @min-[52rem]/channels:px-0 @min-[52rem]/channels:py-4 @min-[52rem]/channels:last:border-0">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3 @min-[52rem]/channels:border-0 @min-[52rem]/channels:pr-4 @min-[52rem]/channels:pb-0">
      <div className="min-w-0 flex-1"><h4 className="text-sm font-semibold leading-snug">{label}</h4><p className="mt-1 text-xs text-muted-foreground">{channel.settledPositions.length} 笔已确认</p></div>
      <div className="text-right @min-[52rem]/channels:hidden"><p className="text-[11px] text-muted-foreground">资产合计</p><p className="mt-1 text-sm font-semibold"><Money value={marketValueIncludingPending(channel.marketValue, channel.pendingCash)} /></p></div>
    </div>
    <div className="hidden space-y-1 pr-3 text-sm @min-[52rem]/channels:block"><p className="font-semibold"><Money value={marketValueIncludingPending(channel.marketValue, channel.pendingCash)} /></p><p className="text-xs text-muted-foreground">已确认 <Money value={channel.marketValue} /></p><p className="text-xs text-muted-foreground">待确认 <Money value={channel.pendingCash} /></p></div>
    <div className="hidden space-y-1 pr-3 text-sm @min-[52rem]/channels:block"><p><Money value={channel.unitCost} fractionDigits={4} /></p><p className="text-xs text-muted-foreground"><Qty value={channel.shares} /> 份</p><p className="text-xs text-muted-foreground">成本 <Money value={channel.cost} /></p></div>
    <div className="hidden space-y-1 pr-3 text-sm @min-[52rem]/channels:block"><p><Money value={channel.holdingPnl} signed /></p><p className="text-xs text-muted-foreground">{holdingGainLabel(channel.unvaluedCount)}</p><p className="text-xs text-muted-foreground">{returnRateLabel(channel.cost, channel.holdingPnl, channel.unvaluedCount)}</p><p className="text-xs text-muted-foreground">{incomeLabel(fundIncomeDate(channel.navAsOf, group.isQdii))}</p><p><Money value={channel.today} signed className="text-xs" /></p></div>
    <div className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-4 py-4 @min-[52rem]/channels:hidden">
      <CardMetric label="持仓单价" value={<Money value={channel.unitCost} fractionDigits={4} />} />
      <CardMetric label="持有份额" value={<Qty value={channel.shares} />} />
      <CardMetric label="持仓成本" value={<Money value={channel.cost} />} />
      <CardMetric label={holdingGainLabel(channel.unvaluedCount)} detail={returnRateLabel(channel.cost, channel.holdingPnl, channel.unvaluedCount)} value={<Money value={channel.holdingPnl} signed />} />
      <CardMetric label="已确认市值" value={<Money value={channel.marketValue} />} />
      <CardMetric label={incomeLabel(fundIncomeDate(channel.navAsOf, group.isQdii))} value={<Money value={channel.today} signed />} />
    </div>
    <div className="space-y-3 @min-[52rem]/channels:min-w-0">
      {channel.pendingPositions.length ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs @min-[52rem]/channels:justify-end @min-[52rem]/channels:bg-transparent @min-[52rem]/channels:p-0"><span className="text-muted-foreground @min-[52rem]/channels:hidden">待确认资金 <Money value={channel.pendingCash} className="text-foreground" /></span><PendingHoldingsDialog positions={channel.pendingPositions} names={fundOptions} managers={fundManagers} trigger={<button type="button" className="font-medium text-copper underline underline-offset-4">查看 {channel.pendingPositions.length} 笔待确认 →</button>} /></div> : null}
      <ChannelActions channel={channel} fundOptions={fundOptions} fundManagers={fundManagers} />
    </div>
  </article>;
}

function ChannelActions({ channel, fundOptions, fundManagers }: { channel: HoldingChannelGroup; fundOptions: Record<string, string>; fundManagers: Record<string, string> }) {
  const editable = channel.settledPositions.filter((position) => position.dcaPlanId == null);
  if (!editable.length) return null;
  return <div className="flex flex-wrap justify-end gap-1">{editable.map((position) => <span key={position.id} className="inline-flex items-center gap-1"><PositionForm initial={position} fundOptions={fundOptions} fundManagers={fundManagers} /><DeletePositionButton id={position.id} isDcaExecution={false} /></span>)}</div>;
}

function CardMetric({ label, value, detail }: { label: string; value: React.ReactNode; detail?: string }) {
  return <div className="min-w-0">
    <p className="whitespace-nowrap text-[11px] text-muted-foreground">{label}</p>
    <p className="mt-1 truncate text-sm font-semibold tabular-nums sm:text-base">{value}</p>
    {detail ? <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={detail}>{detail}</p> : null}
  </div>;
}
