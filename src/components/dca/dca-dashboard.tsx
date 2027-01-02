"use client";

import { FundMark } from "@/components/opaline/fund-mark";

import { MobilePlanCard } from "@qmp/mobile/dca/plan-card";
import { MobileDcaSummary } from "@qmp/mobile/dca/summary";
import { planLinks, type ReviewRow } from "@/lib/plan-review";
import { QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import { ReviewBadge } from "@/components/quota/plan-review";
import { RECORD_STATES, RECORD_STATE_LABELS } from "@/lib/record-filters";
import { sumMoney } from "@/lib/decimal";

import { useContext, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FilterPanel } from "@/components/filter-panel";
import Link, { SiteContext, useSiteHref } from "@/components/site-navigation";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, RotateCcw } from "lucide-react";
import { DcaPlanForm, DcaStatusButton, EndDcaButton } from "@/components/holdings/dca-forms";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { channelLabel, dcaStatusLabel } from "@/components/labels";
import { CorrectRecord } from "@/components/records/correct-record";
import { FundSearch } from "@/components/fund-search";
import { PlanList, usePlanView } from "./plan-list";
import { PlanQuota, planChannelNote } from "./plan-quota";
import { DcaAmount } from "@/components/dca/dca-amount";
import { QuotaReviews } from "@/components/dca/quota-reviews";
import type { QuotaReview } from "@/server/dca/quota-review";
import { DcaPlatformDistribution } from "@/components/dca/dca-platform-distribution";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { filterDcaBySalesChannel, matchDcaFundQuery, plannedDcaEntries, summarizeDcaPlans } from "@/lib/dca-dashboard";
import { dcaFilterHref, type DcaFilters } from "@/lib/dca-navigation";
import { SalesChannelFilters } from "@/components/sales-channel-filter";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { purchasePlatform, salesPlatform } from "@/lib/purchase-platform";
import { nextDcaInstallment, pendingDcaRevision } from "@/lib/dca-schedule";
import { dcaFrequencyLabel, type DcaPlanView, type DcaShareCandidate } from "@/lib/dca";
import { scheduledMarketClosure } from "@/lib/us-stock-session";
import type { DcaFeeDetail } from "@/server/dca";

type Props = {
  reviews?: ReviewRow[];
  quotaReviews?: QuotaReview[];
  plans: DcaPlanView[];
  candidates: DcaShareCandidate[];
  emptyUniverse: boolean;
  records: DcaFeeDetail[];
  managers: Record<string, string>;
  today: string;
  requestedRecordId?: number | null;
  filters: DcaFilters;
};

function ScheduleMetric({ label, value, detail }: {
  label: string; value: number; detail: React.ReactNode;
}) {
  return <div className="rounded-2xl bg-card p-5">
    <p className="text-sm font-medium">{label}</p>
    <p className="font-display mt-2 break-all text-3xl font-semibold tracking-tight"><DcaAmount value={value} /></p>
    <div className="mt-2 text-xs text-muted-foreground">{detail}</div>
  </div>;
}

function searchPlans(value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set("q", value);
  else url.searchParams.delete("q");
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export function DcaDashboard({ reviews = [], quotaReviews = [], plans, candidates, emptyUniverse, records, managers, today, requestedRecordId, filters: initialFilters }: Props) {
  const router = useRouter();
  const resolveHref = useSiteHref();
  const searchParams = useSearchParams();
  const query = (searchParams.get("q") ?? "").slice(0, 100);
  const filters = { ...initialFilters, query };
  const { names: platformNames } = useNamedPlatforms();
  const { status, channel, detail, scope } = initialFilters;
  const href = (change: Partial<DcaFilters>) => dcaFilterHref({ ...filters, ...change });
  const update = (change: Partial<DcaFilters>) => router.push(resolveHref(href(change)), { scroll: false });
  const { plans: accountPlans, records: accountRecords } = useMemo(
    () => filterDcaBySalesChannel(plans, records, managers, channel, detail), [plans, records, managers, channel, detail]);
  const allPlatforms = useMemo(() => summarizeDcaPlans(plans, records, managers, today), [plans, records, managers, today]);
  const summary = useMemo(() => channel === "all" ? allPlatforms : summarizeDcaPlans(accountPlans, accountRecords, managers, today),
    [channel, allPlatforms, accountPlans, accountRecords, managers, today]);
  const reviewById = new Map(reviews.map(row => [row.plan.id, row]));
  // These are past installments, independent of next-payment warnings and list filters.
  const pending = quotaReviews.filter(row => row.outcome === "pending");
  const pendingByPlan = new Map<number, QuotaReview[]>();
  for (const row of pending) {
    const group = pendingByPlan.get(row.planId) ?? [];
    group.push(row);
    pendingByPlan.set(row.planId, group);
  }
  const [showPending, setShowPending] = useState(false);
  const pendingView = showPending && pending.length > 0;
  const matchesFund = matchDcaFundQuery(query);
  const matches = accountPlans.filter((plan) => {
    const planned = summary.perPlan.get(plan.id);
    return (scope === "all" || (scope === "today" ? planned?.todayPeriods : planned?.weekPeriods)) && matchesFund(plan);
  });
  const byStatus = matches.filter(plan => status === "all" || plan.status === status);
  const hasHiddenPending = byStatus.filter(plan => pendingByPlan.has(plan.id)).length < pendingByPlan.size;
  const nextDate = (plan: DcaPlanView) => reviewById.get(plan.id)?.plan.date ?? plan.nextDebitDate ?? "9999";
  const filtered = (pendingView ? plans.filter(plan => pendingByPlan.has(plan.id)) : byStatus)
    .sort((a, b) => nextDate(a).localeCompare(nextDate(b)) || a.id - b.id);
  const scopeLabel = channel === "all" ? "全部平台" : detail === "all" ? channelLabel(channel) : salesPlatform(channel, detail, platformNames).label;
  const rowRecords = (plan: DcaPlanView) => (pendingView ? records : accountRecords).filter((record) => record.planId === plan.id);

  const mobile = useContext(SiteContext) === "mobile";
  const todayView = !mobile && scope === "today";
  const hasFilters = !!query || channel !== "all" || scope !== "all" || status !== "active";
  const resetFilters = hasFilters && (
    <button type="button" className={`inline-flex items-center gap-1.5 text-primary hover:underline ${mobile ? "ml-auto h-10 px-2 text-sm" : "text-xs"}`}
      onClick={() => router.push(resolveHref("/dca"), { scroll: false })}>
      <RotateCcw size={14} aria-hidden />重置筛选
    </button>
  );
  const distribution = <DcaPlatformDistribution platforms={allPlatforms.platforms} monthProjected={allPlatforms.monthProjected}
    filters={filters} platformNames={platformNames} />;

  const planTools = <><CalendarDialog plans={accountPlans} records={accountRecords} today={today} /><RecordsDialog managers={managers} records={accountRecords} plans={accountPlans} /></>;

  const { view, switcher } = usePlanView();
  const renderPlan = (plan: DcaPlanView) => {
    const review = reviewById.get(plan.id);
    const { next, amount, frequency } = displayedInstallment(plan, review?.plan.date);
    const adjustment = pendingDcaRevision(plan.schedule, next?.date ?? today);
    const totals = (pendingView ? allPlatforms : summary).perPlan.get(plan.id);
    const platform = purchasePlatform(plan, managers, platformNames).label;
    const installments = pendingByPlan.get(plan.id) ?? [];
    // The DCA universe is CNY OTC only. Do not use a quote for another share class.
    const eligible = plan.status === "active" && candidates.some(c => c.symbol === plan.symbol && c.shareClass === plan.shareClass);
    const quota = eligible && review && <PlanQuota review={review} today={today} />;
    const warning = review?.warning;
    const later = warning && warning.quotaDate > review.plan.quotaDate;
    const shared = warning && warning.plans.length > 1 && warning.rule.state !== "paused";
    const extraBadge = review && eligible && (later || shared || (review.state === "unknown" && review.reason !== "今日额度未核实")) &&
      <Link href={planLinks(review.plan).quota} title="查看渠道额度">
        {later && <time dateTime={warning.quotaDate}>{warning.quotaDate} </time>}<ReviewBadge row={review} />
      </Link>;
    const channelNote = planChannelNote(plan, review);
    const detail = <PlanDetail review={review} pending={installments} plan={plan} candidates={candidates}
      emptyUniverse={emptyUniverse} records={rowRecords(plan)} today={today} managers={managers} />;
    const actions = <>
      {(!mobile || !installments.length) && detail}
      {plan.status !== "ended" ? <><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} existingPlans={plans} triggerLabel="调整计划" />
        <DcaStatusButton id={plan.id} status={plan.status} symbol={plan.symbol} platform={platform} /></> : null}
    </>;
    if (mobile) return <MobilePlanCard key={plan.id} plan={plan} platform={platform} today={today} nextDate={next?.date} pendingDetail={installments.length ? detail : null}
      quota={quota} extraBadge={extraBadge} channelNote={channelNote} amount={amount} frequency={frequency} adjustment={adjustment} review={review} totals={totals} actions={actions} />;

    const links = review && planLinks(review.plan);
    const related = links && review && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-primary">
        {extraBadge}
        <Link href={links.holdings} className="hover:underline">持仓收益 ↗</Link>
        <Link href={links.records} className="hover:underline">申购记录 ↗</Link>
      </div>;
    const quotaState = review?.state;
    return <tr key={plan.id} data-quota-state={quotaState} className="border-b border-border/70 last:border-b-0">
      <td className="max-w-64 px-2 py-4"><FundMark name={plan.name ?? plan.symbol} index={Number(plan.symbol)} /><p className="font-medium leading-relaxed">{plan.name ?? plan.symbol}</p>
        <p className="mt-1 text-xs text-muted-foreground"><span className="font-mono">{plan.symbol}</span> · {platform}</p>
        {related}</td>
      <td data-label="每期投入" className="px-2 py-4"><DcaAmount value={amount} />{quota}
        <p className="mt-1 text-xs text-muted-foreground">{frequency}</p>
        {adjustment ? <p className="mt-1 text-xs text-copper">{adjustment.effectiveOn} 起 <DcaAmount value={adjustment.amount} /></p> : null}</td>
      <td data-label="本月预计" className="px-2 py-4"><DcaAmount value={totals?.monthProjected} />
        <p className="mt-1 text-xs text-muted-foreground">待记账 <DcaAmount value={totals?.monthPlanned} /></p>
      </td>
      <td data-label="本月已记账" className="px-2 py-4"><DcaAmount value={totals?.monthRecorded} />
        <p className="mt-1 text-xs text-muted-foreground">含在途 <DcaAmount value={totals?.monthPending} /></p>
        <p className="mt-1 text-xs text-muted-foreground">已入账 <DcaAmount value={totals?.monthSettled} /></p>
      </td>
      <td data-label="已核实实扣" className="px-2 py-4">
        <DcaAmount value={totals?.monthVerifiedDebit} />
      </td>
      <td data-label="下次安排" className="px-2 py-4"><p className="font-mono text-xs">{plan.status === "active" ? next?.date ?? "—" : dcaStatusLabel(plan.status)}</p>
        {plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate <= today ? <p className="mt-1 text-xs text-limit">{plan.nextDebitDate < today ? `${plan.nextDebitDate.slice(5)} 起有待记账期次` : "待自动记账"}</p> : null}
        {channelNote && <p className="mt-1 text-xs text-limit">{channelNote}</p>}</td>
      <td className="max-w-60 px-2 py-4"><div className="flex flex-wrap items-center justify-end gap-1">{actions}</div></td>
    </tr>;
  };

  return <div className="page-stack dca-desk">
    {requestedRecordId ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      {records.some((record) => record.positionId === requestedRecordId) ? <><span className="text-muted-foreground">指定定投记录</span><RecordsDialog managers={managers} records={records.filter((record) => record.positionId === requestedRecordId)} plans={plans} initialOpen trigger={<Button variant="outline" size="sm">查看指定记录</Button>} /></> : <p className="text-muted-foreground">该记录已不存在或不属于当前账号，请在记账记录中查看。</p>}
    </div> : null}

    {mobile ? <MobileDcaSummary summary={summary} scope={scopeLabel} today={today}
      todayHref={href({ scope: "today", status: "all", query: "" }) + "#dca-plans"} tools={planTools} /> : (
    <section aria-label="定投总览" className="space-y-3">
      <div className="op-plan-stats">
        <div className="dark-metric">
          <h3>当日定投金额 <strong><DcaAmount value={sumMoney([summary.todayRecorded, summary.todayPlanned])} /></strong></h3>
          <p>已记账 <DcaAmount value={summary.todayRecorded} /> · {scheduledMarketClosure(today)
            ? "美股休市，今日不执行定投"
            : <>待记账 <DcaAmount value={summary.todayPlanned} />（{summary.todayPeriods} 期）</>}</p>
          {summary.todayPeriods > 0 && <Link href={href({ scope: "today", status: "all", query: "" }) + "#dca-plans"}>查看计划 →</Link>}
        </div>
        <div>执行中<strong>{summary.activeCount} 项</strong>
          <p>{scopeLabel} · {summary.planCount} 项计划 / {summary.fundCount} 只基金 / {summary.platformCount} 个平台</p>
        </div>
        <div>本月预计投入<strong><DcaAmount value={summary.monthProjected} /></strong>
          <p>已记账 <DcaAmount value={summary.monthRecorded} /> · 待记账 <DcaAmount value={summary.monthPlanned} /></p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <details className="op-tools op-month">
          <summary><time dateTime={today}>{today}</time> · 实扣、在途与入账明细<ChevronDown size={14} /></summary>
          <div className="dca-month grid grid-cols-3 gap-3">
            <ScheduleMetric label="本月已核实实扣" value={summary.monthVerifiedDebit} detail="以回单或手动实扣记录为准" />
            <ScheduleMetric label="本月在途金额" value={summary.monthPending} detail="已记账，等待入账" />
            <ScheduleMetric label="本月已入账" value={summary.monthSettled} detail="含按归属日净值自动入账的记录" />
          </div>
        </details>
        <div className="flex flex-wrap gap-2">{planTools}</div>
      </div>
      <p className="text-xs text-muted-foreground">系统记账不代表平台实扣。实扣与在途、已入账可能重叠，请勿相加。</p>
    </section> )}

    <section id="dca-plans" className="section-band scroll-mt-24" aria-label="定投计划">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="text-lg font-semibold tracking-tight">我的定投计划</h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <p aria-live="polite" className="text-muted-foreground">
              {pendingView ? "全部平台待核对" : todayView ? "今日待记账" : view === "company" ? "按组内最早计划日排序" : "按下次计划日排序"} · 当前显示 {filtered.length} 项
            </p>
            {(hasHiddenPending || pendingView) && <button type="button" className="min-h-10 font-medium text-primary hover:underline pc:min-h-6"
              onClick={() => setShowPending(!pendingView)}>{pendingView ? "返回原列表" : `查看全部待核对（${pending.length} 期）→`}</button>}
            {!pendingView && (todayView ? <Link href="/dca#dca-plans" scroll={false} className="font-medium text-primary hover:underline">查看全部计划</Link> : !mobile && resetFilters)}
          </div>
        </div>
        {switcher}
      </div>
      {!pendingView && <FilterPanel foldDesktop label="搜索、日期与渠道" active={!!query || scope !== "all" || channel !== "all"}>
        <div className="mt-4 space-y-3 border-b border-border pb-4">
          {mobile && <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="choice-strip" role="group" aria-label="按计划日期筛选">
              {(["all", "today", "week"] as const).map(key => <Link key={key} href={href({ scope: key })} scroll={false} aria-current={scope === key ? "page" : undefined}>
                {{ all: "全部日期", today: "今日待记账", week: "未来七天" }[key]}</Link>)}
            </div>
          </div>}
          <div role="search" aria-label="定投计划搜索" className={`flex flex-wrap items-end gap-3 ${mobile ? "border-t border-border pt-3" : ""}`}>
            <div className={mobile ? "min-w-0 flex-1 max-w-[32rem]" : "min-w-[17rem] flex-1"}><FundSearch query={query} onQueryChange={searchPlans} /></div>
            <div className={mobile ? "contents" : "flex max-w-[30%] items-end gap-3"}>
              <SalesChannelFilters rows={plans} managers={managers} channel={channel} detail={detail}
                onChannelChange={(value) => update({ channel: value, detail: "all" })}
                onDetailChange={(value) => update({ detail: value })} layout="toolbar" />
            </div>
            {mobile ? resetFilters : <div className="grid gap-1.5">
              {resetFilters}
            </div>}
          </div>
        </div>
      </FilterPanel>}
      {filtered.length ? <PlanList key={pendingView ? "pending" : dcaFilterHref(filters)} view={view} mobile={mobile}
        plans={filtered} managers={managers} renderPlan={renderPlan} /> : <div className="py-12 text-center">
        {todayView && !allPlatforms.todayPeriods ? <p className="text-sm font-medium">今天没有待记账的计划</p> : <>
          <p className="text-sm font-medium">{plans.length ? "没有符合条件的计划" : "还没有定投计划"}</p>
          <p className="mt-2 text-xs text-muted-foreground">{plans.length ? "试试调整平台或搜索关键词。" : "点击右上方新增定投，安排第一笔投入。"}</p>
        </>}
      </div>}
    </section>
    {!mobile && distribution}
    {mobile && <details className="mobile-disclosure"><summary>平台分布 <ChevronDown size={16} /></summary>{distribution}</details>}
  </div>;
}

function displayedInstallment(plan: DcaPlanView, from?: string) {
  const next = nextDcaInstallment(plan, from);
  return {
    next,
    amount: next?.amount ?? plan.amount,
    frequency: next ? dcaFrequencyLabel(next.frequency, next.weekday, next.monthDay) : plan.frequencyLabel,
  };
}

function PlanDetail({ plan, candidates, emptyUniverse, records, today, managers, review, pending }: { pending: QuotaReview[]; review?: ReviewRow; plan: DcaPlanView; candidates: DcaShareCandidate[]; emptyUniverse: boolean; records: DcaFeeDetail[]; today: string; managers: Record<string, string> }) {
  const { names: platformNames } = useNamedPlatforms();
  const { next, amount, frequency } = displayedInstallment(plan, review?.plan.date);
  const adjustment = pendingDcaRevision(plan.schedule, today);
  const platform = purchasePlatform(plan, managers, platformNames).label;
  const channelNote = planChannelNote(plan, review);
  const historicalAdjustments = plan.schedule?.revisions.filter((revision) => revision.effectiveOn <= today) ?? [];
  const reviewIds = new Set(pending.map(row => row.recordId));
  const preview = records.filter(record => !reviewIds.has(record.positionId)).slice(0, 5);
  return <Dialog><DialogTrigger asChild>
    {pending.length ? <Button variant="ghost" size="sm" className="min-h-10 bg-[#fff0de] px-3 text-xs text-[#914509] hover:bg-[#ffe6c9] pc:min-h-8"
      aria-label={`${plan.symbol} 计划详情，待核对 ${pending.length} 期`}>
      待核对 {pending.length} 期 <ChevronRight aria-hidden />
    </Button> : <Button variant="ghost" size="sm" className="text-copper">详情 →</Button>}
  </DialogTrigger>
    <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden p-0 pc:max-w-2xl"><DialogHeader className="border-b border-border px-6 py-5 text-left"><p className="text-xs font-semibold tracking-[.16em] text-copper">定投计划</p><DialogTitle className="pr-6 text-xl">{plan.name ?? plan.symbol}</DialogTitle><p className="font-mono text-xs text-muted-foreground">{plan.symbol} · {plan.shareClass} 类 · {dcaStatusLabel(plan.status)}</p></DialogHeader>
      <div className="space-y-6 overflow-y-auto px-6 py-5"><div className="grid grid-cols-2 gap-5 pc:grid-cols-4"><DetailMetric label="每期投入" value={<DcaAmount value={amount} />} /><DetailMetric label="投入频率" value={frequency} /><DetailMetric label="下次计划日" value={next?.date ?? "—"} /><DetailMetric label="累计记账金额" value={<DcaAmount value={records.filter((record) => record.status === "pending" || record.status === "settled").reduce((sum, record) => sum + record.cashDebited, 0)} />} /></div>
        <div className="rounded-xl bg-muted/50 px-4 py-3 text-xs leading-6 text-muted-foreground"><p>渠道 / 基金公司或平台：{channelLabel(plan.channelKind)} / {platform}　 ·　起始日：{plan.startDate}</p><p>手续费：{plan.feeKind === "rate" ? `${plan.feeValue}%` : plan.feeKind === "fixed" ? <>每次 <DcaAmount value={plan.feeValue} /></> : "未设置"}{plan.note ? `　 ·　备注：${plan.note}` : ""}</p>{channelNote && <p className="text-loss">{channelNote}</p>}{plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate < today ? <p className="text-limit">{plan.nextDebitDate} 起有待记账期次，请核对平台记录。</p> : null}</div>
        {pending.length > 0 && <QuotaReviews rows={pending} records={records} />}
        {review && <div className="space-y-2 rounded-xl border border-border p-4 text-sm">
          <div className="flex items-center gap-3"><strong>{pending.length ? "计划额度参考" : "申购限额"}</strong><ReviewBadge row={review} /></div>
          <p className="text-xs text-muted-foreground">
            {review.referenceOnly ? review.plan.date === review.plan.quotaDate
              ? <>今日规则仅供参考，请在下次执行日 {review.plan.date} 再核验。</>
              : <>下次执行日 {review.plan.date}，请在额度适用日 {review.plan.quotaDate} 再核验。今日规则仅供参考。</>
              : review.basis ? <>额度适用日 {review.warning?.quotaDate ?? review.plan.quotaDate}</>
              : <>暂时无法核实该渠道的额度，请在扣款前查看额度雷达或核对平台公告。</>}
          </p>
          {review.warning && review.warning.rule.state !== "paused" && <p>{review.warning.plans.length > 1 ? "同日共用额度合计" : "计划"}{review.referenceOnly ? "预计超出" : "超出"} <DcaAmount value={review.warning.excess} /></p>}
          {review.basis && <QuotaRuleBasis rule={review.basis} />}
          <Link href={planLinks(review.plan).quota} className="text-xs text-primary">查看渠道额度 ↗</Link>
        </div>}
        {adjustment ? <div className="rounded-xl border border-copper/25 bg-copper/5 px-4 py-3 text-sm"><p className="font-medium">待生效调整</p><p className="mt-1 text-xs text-muted-foreground">{adjustment.effectiveOn} 起 · <DcaAmount value={adjustment.amount} /> / 期 · {dcaFrequencyLabel(adjustment.frequency, adjustment.weekday, adjustment.monthDay)}</p></div> : null}
        {historicalAdjustments.length ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">已生效的调整（{historicalAdjustments.length}）</summary><ul className="mt-2 space-y-1">{[...historicalAdjustments].reverse().map((revision) => <li key={revision.effectiveOn}>{revision.effectiveOn} 起 · <DcaAmount value={revision.amount} /> / 期 · {dcaFrequencyLabel(revision.frequency, revision.weekday, revision.monthDay)}</li>)}</ul></details> : null}
        {(!pending.length || records.length > 0) && <div>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">记账记录</h3>
            <RecordsDialog managers={managers} records={records} plans={[plan]} trigger={
              <button type="button" className="text-xs text-copper underline underline-offset-4">查看全部 {records.length} 笔 →</button>
            } />
          </div>
          {(!pending.length || preview.length > 0) && <RecordList managers={managers} records={preview} plans={[plan]} compact />}
        </div>}
        {plan.status !== "ended" ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4"><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} triggerLabel="调整计划" /><DcaStatusButton id={plan.id} status={plan.status} symbol={plan.symbol} platform={platform} /><EndDcaButton id={plan.id} /></div> : <p className="border-t border-border pt-4 text-xs text-muted-foreground">计划已结束，历史记录仍保留。</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
function DetailMetric({ label, value }: { label: string; value: React.ReactNode }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-sm font-semibold">{value}</p></div>; }

function RecordList({ records, plans, managers, compact = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; managers: Record<string, string>; compact?: boolean }) {
  const { names: platformNames } = useNamedPlatforms();
  const names = new Map(plans.map((plan) => [plan.id, plan.name ?? plan.symbol]));
  if (!records.length) return <p className="rounded-xl bg-muted/40 px-4 py-5 text-sm text-muted-foreground">暂无记账记录。计划到期后会自动生成记账记录。</p>;
  return <div className="divide-y divide-border/70">{records.map((record) => {
    const closed = record.status === "failed" || record.status === "cancelled";
    const date = record.executionOn ?? record.recordedOn ?? "日期未知";
    const source = record.autoGenerated ? "计划记账" : record.debitVerified === false ? "未核实金额" : "已核实实扣";
    return <div key={record.positionId} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div>
        <p className="text-sm font-medium">{compact ? date : (names.get(record.planId) ?? record.symbol)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {closed ? "原申请" : source} · {!compact && <>执行日 {date} · {purchasePlatform(record, managers, platformNames).label} · </>}
          申购净额 <DcaAmount value={record.subscriptionAmount} /> · 手续费 <DcaAmount value={record.feeAmount} />
        </p>
      </div>
      <div className="text-right">
        <DcaAmount value={record.cashDebited} className="text-sm" />
        <p className="mt-1 text-xs text-muted-foreground">
          {RECORD_STATE_LABELS[record.status]}{record.applicationOn && record.applicationOn !== date && ` · 实际申购日 ${record.applicationOn}`}{record.tDate && ` · 申购归属日 ${record.tDate}`}
        </p>
        {!closed && <div className="mt-2 flex flex-wrap justify-end gap-2">
          <CorrectRecord record={record} />
          {record.status === "pending" && <ResolvePendingForm id={record.positionId}
            executionOn={record.applicationOn ?? record.executionOn} cutoffPeriod={record.cutoffPeriod} />}
        </div>}
      </div>
    </div>;
  })}</div>;
}

type RecordStatus = "all" | "pending" | "settled" | "failed" | "cancelled";
function RecordsDialog({ records, plans, managers, initialStatus = "all", trigger, initialOpen = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; managers: Record<string, string>; initialStatus?: RecordStatus; trigger?: React.ReactNode; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const [recordStatus, setRecordStatus] = useState<RecordStatus>(initialStatus);
  const [month, setMonth] = useState("all");
  const months = [...new Set(records.map((record) => (record.executionOn ?? record.recordedOn)?.slice(0, 7)).filter((value): value is string => Boolean(value)))].sort().reverse();
  const visible = records.filter((record) => (recordStatus === "all" || record.status === recordStatus) && (month === "all" || (record.executionOn ?? record.recordedOn)?.startsWith(month)));
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setRecordStatus(initialStatus); setMonth("all"); } }}><DialogTrigger asChild>{trigger ?? <Button variant="outline" size="sm"><ClipboardList />记账记录</Button>}</DialogTrigger><DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 pc:max-w-2xl"><DialogHeader className="shrink-0 border-b border-border px-5 py-5 pr-12 text-left pc:px-6"><DialogTitle>{initialStatus === "pending" ? "在途记录" : "记账记录"}</DialogTitle><DialogDescription>在途期次等待对应净值，自动入账后计入持仓。实际扣款和份额以平台回单为准。</DialogDescription></DialogHeader><div className="shrink-0 space-y-3 border-b border-border px-5 py-4 pc:px-6"><div className="grid grid-cols-2 gap-3"><label className="grid gap-1.5 text-xs text-muted-foreground">记录状态<select aria-label="记录状态筛选" value={recordStatus} onChange={(event) => setRecordStatus(event.target.value as RecordStatus)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground">{([["all", "全部状态"], ...RECORD_STATES.map(status => [status, RECORD_STATE_LABELS[status]])]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="grid gap-1.5 text-xs text-muted-foreground">申购月份<select aria-label="申购月份" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部月份</option>{months.map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div><p className="text-xs text-muted-foreground">显示 {visible.length} 笔{recordStatus === "pending" || recordStatus === "settled" ? <> · 合计 <DcaAmount value={sumMoney(visible.map(record => record.cashDebited))} /></> : ""}</p></div><div className="min-h-0 overflow-y-auto px-5 py-2 pc:px-6">{visible.length ? <RecordList managers={managers} records={visible} plans={plans} /> : <p className="py-10 text-center text-sm text-muted-foreground">{recordStatus === "pending" ? "当前范围没有在途记录。" : "没有符合条件的记录。"}</p>}</div></DialogContent></Dialog>;
}

function CalendarDialog({ plans, records, today }: { plans: DcaPlanView[]; records: DcaFeeDetail[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(null);
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  const offset = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const planned = useMemo(() => plannedDcaEntries(plans, records, month), [plans, records, month]);
  const monthRecords = records.filter((record) => (record.executionOn ?? record.recordedOn)?.startsWith(month));
  const selectedPlans = planned.filter((entry) => entry.date === selected);
  const selectedRecords = monthRecords.filter((record) => (record.executionOn ?? record.recordedOn) === selected);
  function moveMonth(delta: number) { const date = new Date(year, monthNumber - 1 + delta, 1); setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`); setSelected(null); }
  return <Dialog><DialogTrigger asChild><Button variant="outline" size="sm"><CalendarDays />计划日历</Button></DialogTrigger><DialogContent className="flex max-h-[90vh] flex-col overflow-hidden pc:max-w-xl"><DialogHeader className="text-left"><DialogTitle>计划日历</DialogTitle><p className="text-sm text-muted-foreground">按当前计划显示后续安排，已记账期次按计划日期展示。</p></DialogHeader><div className="min-h-0 overflow-y-auto"><div className="mb-3 flex items-center justify-between"><Button variant="ghost" size="icon-sm" aria-label="上个月" onClick={() => moveMonth(-1)}><ChevronLeft /></Button><p className="font-medium">{year} 年 {monthNumber} 月</p><Button variant="ghost" size="icon-sm" aria-label="下个月" onClick={() => moveMonth(1)}><ChevronRight /></Button></div><div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day} className="py-2">{day}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: days }, (_, index) => { const date = `${month}-${String(index + 1).padStart(2, "0")}`; const plannedCount = planned.filter((entry) => entry.date === date).length; const recordedCount = monthRecords.filter((record) => (record.executionOn ?? record.recordedOn) === date).length; return <button key={date} type="button" aria-label={`${date}，${plannedCount} 项计划，${recordedCount} 笔记账记录`} aria-pressed={selected === date} onClick={() => setSelected(date)} className={`min-h-12 rounded-lg py-1 text-sm ${selected === date ? "bg-foreground text-primary-foreground" : "hover:bg-muted"}`}><span>{index + 1}</span><span className="mt-1 flex h-1.5 justify-center gap-1">{plannedCount ? <span className="size-1.5 rounded-full bg-copper" /> : null}{recordedCount ? <span className="size-1.5 rounded-full bg-gain" /> : null}</span></button>; })}</div><p className="mt-3 text-xs text-muted-foreground"><span className="mr-1 inline-block size-1.5 rounded-full bg-copper" />计划 <span className="ml-3 mr-1 inline-block size-1.5 rounded-full bg-gain" />记账记录（含失败与撤单） · 节假日以实际渠道为准</p><div className="mt-4 border-t border-border pt-4"><p className="mb-2 text-sm font-semibold">{selected ?? "选择日期查看明细"}</p>{selected ? <>{selectedPlans.length ? <p className="mb-2 text-xs text-muted-foreground">待记账计划合计 <DcaAmount value={sumMoney(selectedPlans.map((entry) => entry.amount))} /></p> : null}{selectedPlans.map(({ plan, amount }) => <div key={plan.id} className="flex justify-between gap-3 py-2 text-sm"><span>{plan.name ?? plan.symbol} <span className="text-xs text-copper">待记账计划</span></span><DcaAmount value={amount} /></div>)}{selectedRecords.map((record) => <div key={record.positionId} className="flex justify-between gap-3 py-2 text-sm"><span>{plans.find((plan) => plan.id === record.planId)?.name ?? record.symbol} <span className={`text-xs ${record.status === "failed" || record.status === "cancelled" ? "text-loss" : "text-gain"}`}>{record.status === "failed" ? "申购失败" : record.status === "cancelled" ? "已撤单" : record.status === "pending" ? "在途" : "已入账"}</span></span><DcaAmount value={record.cashDebited} /></div>)}{!selectedPlans.length && !selectedRecords.length ? <p className="text-xs text-muted-foreground">当天没有计划或记账记录。</p> : null}</> : <p className="text-xs text-muted-foreground">选择日历中的日期，查看计划和记账记录。</p>}</div></div></DialogContent></Dialog>;
}
