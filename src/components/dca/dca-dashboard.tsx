"use client";

import { MobilePlanCard } from "@qmp/mobile/dca/plan-card";
import { MobileDcaSummary } from "@qmp/mobile/dca/summary";
import { planLinks, reviewLabels, type ReviewState, type ReviewRow } from "@/lib/plan-review";
import { QuotaRuleBasis } from "@/components/quota/quota-impact-details";
import { ReviewBadge } from "@/components/quota/plan-review";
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
import { DcaBudget } from "@/components/dca/dca-budget";
import { FundSearch } from "@/components/fund-search";
import { DcaAmount } from "@/components/dca/dca-amount";
import { DcaPlatformDistribution } from "@/components/dca/dca-platform-distribution";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { filterDcaBySalesChannel, matchDcaFundQuery, plannedDcaEntries, summarizeDcaPlans } from "@/lib/dca-dashboard";
import { dcaFilterHref, type DcaFilters } from "@/lib/dca-navigation";
import { SalesChannelFilters } from "@/components/sales-channel-filter";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { purchasePlatform, salesPlatform } from "@/lib/purchase-platform";
import { nextDcaInstallment, pendingDcaRevision } from "@/lib/dca-schedule";
import { dcaChannelWarningLabel, dcaFrequencyLabel, type DcaPlanView, type DcaShareCandidate } from "@/lib/dca";
import type { DcaFeeDetail } from "@/server/dca";

type Props = {
  reviews?: ReviewRow[];
  syncErrors: string[];
  plans: DcaPlanView[];
  candidates: DcaShareCandidate[];
  emptyUniverse: boolean;
  records: DcaFeeDetail[];
  managers: Record<string, string>;
  today: string;
  marketClosed?: boolean;
  budget: number | null;
  requestedRecordId?: number | null;
  filters: DcaFilters;
};

function ScheduleMetric({ label, value, detail, accent = false, href }: {
  label: string; value: number; detail: React.ReactNode; accent?: boolean; href?: string;
}) {
  return <div className={`rounded-2xl border border-border p-5 ${accent ? "dark-metric" : "bg-card"}`}>
    <p className="text-sm font-medium">{label}</p>
    <p className="font-display mt-2 break-all text-3xl font-semibold tracking-tight"><DcaAmount value={value} /></p>
    <div className={`mt-2 text-xs ${accent ? "opacity-85" : "text-muted-foreground"}`}>{detail}</div>
    {href ? <Link href={href} aria-label={`${label}，查看计划`} className="mt-3 inline-block text-xs underline underline-offset-4">查看计划 →</Link> : null}
  </div>;
}

function searchPlans(value: string) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set("q", value);
  else url.searchParams.delete("q");
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export function DcaDashboard({ reviews = [], marketClosed, budget, plans, candidates, emptyUniverse, records, managers, syncErrors, today, requestedRecordId, filters: initialFilters }: Props) {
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
  const closedDay = marketClosed ? today : undefined;
  const allPlatforms = useMemo(() => summarizeDcaPlans(plans, records, managers, today, closedDay), [plans, records, managers, today, closedDay]);
  const summary = useMemo(() => channel === "all" ? allPlatforms : summarizeDcaPlans(accountPlans, accountRecords, managers, today, closedDay),
    [channel, allPlatforms, accountPlans, accountRecords, managers, today, closedDay]);
  const [reviewFilter, setReviewFilter] = useState<ReviewState | "all">("all");
  const reviewById = new Map(reviews.map(row => [row.plan.id, row]));
  const matchesFund = matchDcaFundQuery(query);
  const matches = accountPlans.filter((plan) => {
    const planned = summary.perPlan.get(plan.id);
    return (scope === "all" || (scope === "today" ? planned?.todayPeriods : planned?.weekPeriods)) && matchesFund(plan);
  });
  const counts = { all: matches.length, active: 0, paused: 0, ended: 0 };
  for (const plan of matches) counts[plan.status]++;
  const byStatus = matches.filter(plan => status === "all" || plan.status === status);
  const nextDate = (plan: DcaPlanView) => reviewById.get(plan.id)?.plan.date ?? plan.nextDebitDate ?? "9999";
  const filtered = byStatus.filter(plan => reviewFilter === "all" || reviewById.get(plan.id)?.state === reviewFilter)
    .sort((a, b) => nextDate(a).localeCompare(nextDate(b)) || a.id - b.id);
  const scopeLabel = channel === "all" ? "全部平台" : detail === "all" ? channelLabel(channel) : salesPlatform(channel, detail, platformNames).label;
  const rowRecords = (plan: DcaPlanView) => accountRecords.filter((record) => record.planId === plan.id);

  const mobile = useContext(SiteContext) === "mobile";
  const distribution = <DcaPlatformDistribution platforms={allPlatforms.platforms} monthProjected={allPlatforms.monthProjected}
    filters={filters} platformNames={platformNames} />;

  const planTools = <><CalendarDialog closedDay={closedDay} plans={accountPlans} records={accountRecords} today={today} /><RecordsDialog managers={managers} records={accountRecords} plans={accountPlans} /></>;

  const planRows = filtered.map((plan) => {
    const review = reviewById.get(plan.id);
    const { next, amount, frequency } = displayedInstallment(plan, review?.plan.date);
    const adjustment = pendingDcaRevision(plan.schedule, next?.date ?? today);
    const totals = summary.perPlan.get(plan.id);
    const platform = purchasePlatform(plan, managers, platformNames).label;
    const actions = <>
      <PlanDetail review={review} plan={plan} candidates={candidates} emptyUniverse={emptyUniverse} records={rowRecords(plan)} today={today} managers={managers} />
      {plan.status !== "ended" ? <><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} existingPlans={plans} triggerLabel="调整计划" />
        <DcaStatusButton id={plan.id} status={plan.status} /></> : null}
    </>;
    if (mobile) return <MobilePlanCard marketClosed={marketClosed} key={plan.id} plan={plan} platform={platform} today={today} nextDate={next?.date}
      amount={amount} frequency={frequency} adjustment={adjustment} review={review} totals={totals} actions={actions} />;

    const links = review && planLinks(review.plan);
    const related = links && review && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-primary">
        <Link href={links.quota} title="查看渠道额度"><ReviewBadge row={review} /></Link>
        <Link href={links.holdings} className="hover:underline">持仓收益 ↗</Link>
        <Link href={links.records} className="hover:underline">申购记录 ↗</Link>
      </div>;
    return <tr key={plan.id} className="border-b border-border/70 last:border-b-0">
      <td className="max-w-64 px-2 py-4"><p className="font-medium leading-relaxed">{plan.name ?? plan.symbol}</p>
        <p className="mt-1 text-xs text-muted-foreground"><span className="font-mono">{plan.symbol}</span> · {platform}</p>
        {related}</td>
      <td data-label="每期投入" className="px-2 py-4"><DcaAmount value={amount} />
        <p className="mt-1 text-xs text-muted-foreground">{frequency}</p>
        {adjustment ? <p className="mt-1 text-xs text-copper">{adjustment.effectiveOn} 起 <DcaAmount value={adjustment.amount} /></p> : null}</td>
      <td data-label="本月预计" className="px-2 py-4"><DcaAmount value={totals?.monthProjected} /></td>
      <td data-label="本月已投入" className="px-2 py-4"><DcaAmount value={totals?.monthRecorded} />
        {totals && totals.monthPending > 0 ? <p className="mt-1 text-xs text-muted-foreground">含待确认 <DcaAmount value={totals.monthPending} /></p> : null}
      </td>
      <td data-label="下次安排" className="px-2 py-4"><p className="font-mono text-xs">{plan.status === "active" ? next?.date ?? "—" : dcaStatusLabel(plan.status)}</p>
        {!marketClosed && plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate <= today ? <p className="mt-1 text-xs text-limit">{plan.nextDebitDate < today ? `${plan.nextDebitDate.slice(5)} 起有待记账期次` : "待自动记账"}</p> : null}
        {plan.status === "active" && dcaChannelWarningLabel(plan.channelWarning) ? <p className="mt-1 text-xs text-limit">{dcaChannelWarningLabel(plan.channelWarning)}</p> : null}</td>
      <td className="max-w-60 px-2 py-4"><div className="flex flex-wrap items-center justify-end gap-1">{actions}</div></td>
    </tr>;
  });

  return <div className="page-stack dca-desk">
    {requestedRecordId ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      {records.some((record) => record.positionId === requestedRecordId) ? <><span className="text-muted-foreground">指定定投记录</span><RecordsDialog managers={managers} records={records.filter((record) => record.positionId === requestedRecordId)} plans={plans} initialOpen trigger={<Button variant="outline" size="sm">查看指定记录</Button>} /></> : <p className="text-muted-foreground">该记录已不存在或不属于当前账号，请在记账记录中查看。</p>}
    </div> : null}

    {mobile ? <MobileDcaSummary summary={summary} scope={scopeLabel} today={today}
      todayHref={href({ scope: "today", status: "all", query: "" }) + "#dca-plans"} tools={planTools} /> : (
    <section aria-label="定投总览" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {scopeLabel} · <time dateTime={today}>{today}</time> · {summary.planCount} 项计划 / {summary.fundCount} 只基金 / {summary.platformCount} 个平台
        </p>
        <div className="flex flex-wrap gap-2">{planTools}</div>
      </div>
      <div className="grid gap-3 pc:grid-cols-3">
        <ScheduleMetric label="本月预计投入" value={summary.monthProjected} accent
          detail={<>已记账 <DcaAmount value={summary.monthRecorded} /> · 待记账 <DcaAmount value={summary.monthPlanned} /></>} />
        <ScheduleMetric label="当日定投金额" value={sumMoney([summary.todayRecorded, summary.todayPlanned])}
          href={summary.todayPeriods ? href({ scope: "today", status: "all", query: "" }) + "#dca-plans" : undefined}
          detail={<>当日待记账 <DcaAmount value={summary.todayPlanned} />（{summary.todayPeriods} 期） · 已记账 <DcaAmount value={summary.todayRecorded} /></>} />
        <ScheduleMetric label="本月实际定投金额" value={sumMoney([summary.monthConfirmed, summary.monthEstimated])}
          detail="按本月已确认金额统计，包含自动确认" />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <span>本月待确认金额 <DcaAmount value={summary.monthPending} /></span>
        <p className="text-xs text-muted-foreground">转为已确认后计入本月实际定投金额。</p>
      </div>
    </section> )}

    {syncErrors.length ? <section role="alert" className="section-band text-sm text-loss"><p className="font-semibold">部分计划自动记账未完成</p><p className="mt-2 text-xs">{syncErrors.join("；")}</p></section> : null}

    <DcaBudget budget={budget} projected={allPlatforms.monthProjected} />
    {!mobile && distribution}

    <section id="dca-plans" className="section-band scroll-mt-24" aria-label="定投计划">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="text-lg font-semibold tracking-tight">我的定投计划</h2>
          <p aria-live="polite" className="mt-1 text-xs text-muted-foreground">按下次计划日排序 · 当前显示 {filtered.length} 项</p></div>
        <nav className="flex flex-wrap gap-2" aria-label="计划状态筛选">{(["all", "active", "paused", "ended"] as const).map((item) =>
          <Link key={item} href={href({ status: item })} scroll={false} aria-current={status === item ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring ${status === item ? "bg-primary font-medium text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:text-foreground"}`}>
            {item === "all" ? "全部" : dcaStatusLabel(item)} <span className="ml-1 font-mono text-xs">{counts[item]}</span>
          </Link>)}</nav>
      </div>
      <FilterPanel label="搜索、日期、额度与渠道" active={!!query || scope !== "all" || channel !== "all" || reviewFilter !== "all"}>
        <div className="mt-4 space-y-3 border-b border-border pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="choice-strip" role="group" aria-label="按计划日期筛选">
              {(["all", "today", "week"] as const).map(key => <Link key={key} href={href({ scope: key })} scroll={false} aria-current={scope === key ? "page" : undefined}>
                {{ all: "全部日期", today: "今日待记账", week: "未来七天" }[key]}</Link>)}
            </div>
            <div className="choice-strip" role="group" aria-label="按计划额度筛选">
              {(["all", "attention", "unknown", "within"] as const).map(key => <button type="button" key={key} aria-pressed={reviewFilter === key} onClick={() => setReviewFilter(key)}>
                {key === "all" ? "全部额度" : `${reviewLabels[key]} ${byStatus.filter(plan => reviewById.get(plan.id)?.state === key).length}`}</button>)}
            </div>
          </div>
          <div role="search" aria-label="定投计划搜索" className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
            <div className="min-w-0 flex-1 max-w-[32rem]"><FundSearch query={query} onQueryChange={searchPlans} /></div>
            <SalesChannelFilters rows={plans} managers={managers} channel={channel} detail={detail} onChannelChange={(value) => update({ channel: value, detail: "all" })} onDetailChange={(value) => update({ detail: value })} layout="toolbar" />
            {(query || channel !== "all" || status !== "all" || scope !== "all" || reviewFilter !== "all") &&
              <button type="button" className="ml-auto inline-flex h-10 items-center gap-1.5 px-2 text-sm text-primary hover:underline"
                onClick={() => { setReviewFilter("all"); router.push(resolveHref("/dca"), { scroll: false }); }}>
                <RotateCcw size={14} aria-hidden />重置筛选
              </button>}
          </div>
        </div>
      </FilterPanel>
      {filtered.length ? mobile ? <div className="plan-list">{planRows}</div> : <div className="overflow-x-auto"><table className="stacked-list plan-list w-full pc:min-w-[760px] border-collapse text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr>{["基金与购买平台", "每期投入", "本月预计", "本月已投入", "下次安排", "操作"].map((title) =>
          <th key={title} scope="col" className="border-b border-border px-2 py-3 font-medium last:text-right">{title}</th>)}</tr></thead>
        <tbody>{planRows}</tbody>
      </table></div> : <div className="py-12 text-center">
        <p className="text-sm font-medium">{plans.length ? "没有符合条件的计划" : "还没有定投计划"}</p>
        <p className="mt-2 text-xs text-muted-foreground">{plans.length ? "试试切换状态、平台或搜索关键词。" : "点击右上方新增定投，安排第一笔投入。"}</p>
      </div>}
    </section>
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

function PlanDetail({ plan, candidates, emptyUniverse, records, today, managers, review }: { review?: ReviewRow; plan: DcaPlanView; candidates: DcaShareCandidate[]; emptyUniverse: boolean; records: DcaFeeDetail[]; today: string; managers: Record<string, string> }) {
  const { names: platformNames } = useNamedPlatforms();
  const { next, amount, frequency } = displayedInstallment(plan, review?.plan.date);
  const adjustment = pendingDcaRevision(plan.schedule, today);
  const historicalAdjustments = plan.schedule?.revisions.filter((revision) => revision.effectiveOn <= today) ?? [];
  return <Dialog><DialogTrigger asChild><Button variant="ghost" size="sm" className="text-copper">详情 →</Button></DialogTrigger>
    <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden p-0 pc:max-w-2xl"><DialogHeader className="border-b border-border px-6 py-5 text-left"><p className="text-xs font-semibold tracking-[.16em] text-copper">定投计划</p><DialogTitle className="pr-6 text-xl">{plan.name ?? plan.symbol}</DialogTitle><p className="font-mono text-xs text-muted-foreground">{plan.symbol} · {plan.shareClass} 类 · {dcaStatusLabel(plan.status)}</p></DialogHeader>
      <div className="space-y-6 overflow-y-auto px-6 py-5"><div className="grid grid-cols-2 gap-5 pc:grid-cols-4"><DetailMetric label="每期投入" value={<DcaAmount value={amount} />} /><DetailMetric label="投入频率" value={frequency} /><DetailMetric label="下次计划日" value={next?.date ?? "—"} /><DetailMetric label="累计记账金额" value={<DcaAmount value={records.filter((record) => record.status === "pending" || record.status === "settled").reduce((sum, record) => sum + record.cashDebited, 0)} />} /></div>
        <div className="rounded-xl bg-muted/50 px-4 py-3 text-xs leading-6 text-muted-foreground"><p>渠道 / 基金公司或平台：{channelLabel(plan.channelKind)} / {purchasePlatform(plan, managers, platformNames).label}　 ·　起始日：{plan.startDate}</p><p>手续费：{plan.feeKind === "rate" ? `${plan.feeValue}%` : plan.feeKind === "fixed" ? <>每次 <DcaAmount value={plan.feeValue} /></> : "未设置"}{plan.note ? `　 ·　备注：${plan.note}` : ""}</p>{plan.status === "active" && dcaChannelWarningLabel(plan.channelWarning) ? <p className="text-loss">{dcaChannelWarningLabel(plan.channelWarning)}</p> : null}{plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate < today ? <p className="text-limit">{plan.nextDebitDate} 起有待记账期次，请核对平台记录。</p> : null}</div>
        {review && <div className="space-y-2 rounded-xl border border-border p-4 text-sm">
          <div className="flex items-center gap-3"><strong>定投额度</strong><ReviewBadge row={review} /></div>
          <p className="text-xs text-muted-foreground">
            {review.referenceOnly ? review.plan.date === review.plan.quotaDate
              ? <>今日规则仅供参考，请在下次扣款日 {review.plan.date} 再核验。</>
              : <>下次扣款日 {review.plan.date}，请在额度适用日 {review.plan.quotaDate} 再核验。今日规则仅供参考。</>
              : review.basis ? <>额度适用日 {review.warning?.quotaDate ?? review.plan.quotaDate}</>
              : <>暂时无法核实该渠道的额度，请在扣款前查看额度雷达或核对平台公告。</>}
          </p>
          {review.warning && review.warning.rule.state !== "paused" && <p>{review.warning.plans.length > 1 ? "同日共用额度合计" : "计划"}{review.referenceOnly ? "预计超出" : "超出"} <DcaAmount value={review.warning.excess} /></p>}
          {review.basis && <QuotaRuleBasis rule={review.basis} />}
          <Link href={planLinks(review.plan).quota} className="text-xs text-primary">查看渠道额度 ↗</Link>
        </div>}
        {adjustment ? <div className="rounded-xl border border-copper/25 bg-copper/5 px-4 py-3 text-sm"><p className="font-medium">待生效调整</p><p className="mt-1 text-xs text-muted-foreground">{adjustment.effectiveOn} 起 · <DcaAmount value={adjustment.amount} /> / 期 · {dcaFrequencyLabel(adjustment.frequency, adjustment.weekday, adjustment.monthDay)}</p></div> : null}
        {historicalAdjustments.length ? <details className="text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">已生效的调整（{historicalAdjustments.length}）</summary><ul className="mt-2 space-y-1">{[...historicalAdjustments].reverse().map((revision) => <li key={revision.effectiveOn}>{revision.effectiveOn} 起 · <DcaAmount value={revision.amount} /> / 期 · {dcaFrequencyLabel(revision.frequency, revision.weekday, revision.monthDay)}</li>)}</ul></details> : null}
        <div><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">记账记录</h3><RecordsDialog managers={managers} records={records} plans={[plan]} trigger={<button type="button" className="text-xs text-copper underline underline-offset-4">查看全部 {records.length} 笔 →</button>} /></div><RecordList managers={managers} records={records.slice(0, 5)} plans={[plan]} compact /></div>
        {plan.status !== "ended" ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4"><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} triggerLabel="调整计划" /><DcaStatusButton id={plan.id} status={plan.status} /><EndDcaButton id={plan.id} /></div> : <p className="border-t border-border pt-4 text-xs text-muted-foreground">计划已结束，历史记录仍保留。</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
function DetailMetric({ label, value }: { label: string; value: React.ReactNode }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-sm font-semibold">{value}</p></div>; }

function RecordList({ records, plans, managers, compact = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; managers: Record<string, string>; compact?: boolean }) {
  const { names: platformNames } = useNamedPlatforms();
  const names = new Map(plans.map((plan) => [plan.id, plan.name ?? plan.symbol]));
  if (!records.length) return <p className="rounded-xl bg-muted/40 px-4 py-5 text-sm text-muted-foreground">暂无记账记录。计划到期后会自动生成记账记录。</p>;
  return <div className="divide-y divide-border/70">{records.map((record) => <div key={record.positionId} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{compact ? (record.executionOn ?? record.recordedOn ?? "日期未知") : (names.get(record.planId) ?? record.symbol)}</p><p className="mt-1 text-xs text-muted-foreground">{record.autoGenerated ? "自动估算 · " : "手动记录 · "}{compact ? "" : `${record.executionOn ?? record.recordedOn ?? "日期未知"} · ${purchasePlatform(record, managers, platformNames).label} · `}申购 <DcaAmount value={record.subscriptionAmount} /> · 手续费 <DcaAmount value={record.feeAmount} /></p></div><div className="text-right"><DcaAmount value={record.cashDebited} className="text-sm" /><p className="mt-1 text-xs text-muted-foreground">{record.status === "failed" || record.status === "cancelled" ? "原申请 · " : ""}{record.status === "settled" ? record.autoGenerated ? "自动来源" : "份额已核对" : record.status === "pending" ? "待确认" : record.status === "failed" ? "申购失败" : "已撤单"}{record.tDate ? ` · T日 ${record.tDate}` : ""}</p>{record.status === "pending" || record.status === "settled" ? <div className="mt-2 flex flex-wrap justify-end gap-2"><CorrectRecord record={record} />{record.status === "pending" ? <ResolvePendingForm id={record.positionId} executionOn={record.executionOn} cutoffPeriod={record.cutoffPeriod} /> : null}</div> : null}</div></div>)}</div>;
}

type RecordStatus = "all" | "pending" | "settled" | "failed" | "cancelled";
function RecordsDialog({ records, plans, managers, initialStatus = "all", trigger, initialOpen = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; managers: Record<string, string>; initialStatus?: RecordStatus; trigger?: React.ReactNode; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const [recordStatus, setRecordStatus] = useState<RecordStatus>(initialStatus);
  const [month, setMonth] = useState("all");
  const months = [...new Set(records.map((record) => (record.executionOn ?? record.recordedOn)?.slice(0, 7)).filter((value): value is string => Boolean(value)))].sort().reverse();
  const visible = records.filter((record) => (recordStatus === "all" || record.status === recordStatus) && (month === "all" || (record.executionOn ?? record.recordedOn)?.startsWith(month)));
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setRecordStatus(initialStatus); setMonth("all"); } }}><DialogTrigger asChild>{trigger ?? <Button variant="outline" size="sm"><ClipboardList />记账记录</Button>}</DialogTrigger><DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 pc:max-w-2xl"><DialogHeader className="shrink-0 border-b border-border px-5 py-5 pr-12 text-left pc:px-6"><DialogTitle>{initialStatus === "pending" ? "待确认记录" : "记账记录"}</DialogTitle><DialogDescription>自动生成的记录请对照平台核对，确认份额后计入已确认持仓。</DialogDescription></DialogHeader><div className="shrink-0 space-y-3 border-b border-border px-5 py-4 pc:px-6"><div className="grid grid-cols-2 gap-3"><label className="grid gap-1.5 text-xs text-muted-foreground">记录状态<select aria-label="记录状态筛选" value={recordStatus} onChange={(event) => setRecordStatus(event.target.value as RecordStatus)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground">{([["all", "全部状态"], ["pending", "待确认"], ["settled", "已确认"], ["failed", "申购失败"], ["cancelled", "已撤单"]] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="grid gap-1.5 text-xs text-muted-foreground">申购月份<select aria-label="申购月份" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部月份</option>{months.map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div><p className="text-xs text-muted-foreground">显示 {visible.length} 笔{recordStatus === "pending" || recordStatus === "settled" ? <> · 合计 <DcaAmount value={visible.reduce((sum, record) => sum + record.cashDebited, 0)} /></> : ""}</p></div><div className="min-h-0 overflow-y-auto px-5 py-2 pc:px-6">{visible.length ? <RecordList managers={managers} records={visible} plans={plans} /> : <p className="py-10 text-center text-sm text-muted-foreground">{recordStatus === "pending" ? "当前范围没有待确认记录。" : "没有符合条件的记录。"}</p>}</div></DialogContent></Dialog>;
}

function CalendarDialog({ plans, records, today, closedDay }: { closedDay?: string; plans: DcaPlanView[]; records: DcaFeeDetail[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(null);
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  const offset = (new Date(year, monthNumber - 1, 1).getDay() + 6) % 7;
  const planned = useMemo(() => plannedDcaEntries(plans, records, month, closedDay), [plans, records, month, closedDay]);
  const monthRecords = records.filter((record) => (record.executionOn ?? record.recordedOn)?.startsWith(month));
  const selectedPlans = planned.filter((entry) => entry.date === selected);
  const selectedRecords = monthRecords.filter((record) => (record.executionOn ?? record.recordedOn) === selected);
  function moveMonth(delta: number) { const date = new Date(year, monthNumber - 1 + delta, 1); setMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`); setSelected(null); }
  return <Dialog><DialogTrigger asChild><Button variant="outline" size="sm"><CalendarDays />计划日历</Button></DialogTrigger><DialogContent className="flex max-h-[90vh] flex-col overflow-hidden pc:max-w-xl"><DialogHeader className="text-left"><DialogTitle>计划日历</DialogTitle><p className="text-sm text-muted-foreground">按当前计划显示后续安排，已记账期次按计划日期展示。</p></DialogHeader><div className="min-h-0 overflow-y-auto"><div className="mb-3 flex items-center justify-between"><Button variant="ghost" size="icon-sm" aria-label="上个月" onClick={() => moveMonth(-1)}><ChevronLeft /></Button><p className="font-medium">{year} 年 {monthNumber} 月</p><Button variant="ghost" size="icon-sm" aria-label="下个月" onClick={() => moveMonth(1)}><ChevronRight /></Button></div><div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day} className="py-2">{day}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: days }, (_, index) => { const date = `${month}-${String(index + 1).padStart(2, "0")}`; const plannedCount = planned.filter((entry) => entry.date === date).length; const recordedCount = monthRecords.filter((record) => (record.executionOn ?? record.recordedOn) === date).length; return <button key={date} type="button" aria-label={`${date}，${plannedCount} 项计划，${recordedCount} 笔记账记录`} aria-pressed={selected === date} onClick={() => setSelected(date)} className={`min-h-12 rounded-lg py-1 text-sm ${selected === date ? "bg-foreground text-primary-foreground" : "hover:bg-muted"}`}><span>{index + 1}</span><span className="mt-1 flex h-1.5 justify-center gap-1">{plannedCount ? <span className="size-1.5 rounded-full bg-copper" /> : null}{recordedCount ? <span className="size-1.5 rounded-full bg-gain" /> : null}</span></button>; })}</div><p className="mt-3 text-xs text-muted-foreground"><span className="mr-1 inline-block size-1.5 rounded-full bg-copper" />计划 <span className="ml-3 mr-1 inline-block size-1.5 rounded-full bg-gain" />记账记录（含失败与撤单） · 节假日以实际渠道为准</p><div className="mt-4 border-t border-border pt-4"><p className="mb-2 text-sm font-semibold">{selected ?? "选择日期查看明细"}</p>{selected ? <>{selectedPlans.length ? <p className="mb-2 text-xs text-muted-foreground">待记账计划合计 <DcaAmount value={sumMoney(selectedPlans.map((entry) => entry.amount))} /></p> : null}{selectedPlans.map(({ plan, amount }) => <div key={plan.id} className="flex justify-between gap-3 py-2 text-sm"><span>{plan.name ?? plan.symbol} <span className="text-xs text-copper">待记账计划</span></span><DcaAmount value={amount} /></div>)}{selectedRecords.map((record) => <div key={record.positionId} className="flex justify-between gap-3 py-2 text-sm"><span>{plans.find((plan) => plan.id === record.planId)?.name ?? record.symbol} <span className={`text-xs ${record.status === "failed" || record.status === "cancelled" ? "text-loss" : "text-gain"}`}>{record.status === "failed" ? "申购失败" : record.status === "cancelled" ? "已撤单" : "已记账"}</span></span><DcaAmount value={record.cashDebited} /></div>)}{!selectedPlans.length && !selectedRecords.length ? <p className="text-xs text-muted-foreground">当天没有计划或记账记录。</p> : null}</> : <p className="text-xs text-muted-foreground">选择日历中的日期，查看计划和记账记录。</p>}</div></div></DialogContent></Dialog>;
}
