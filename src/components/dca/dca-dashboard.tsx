"use client";

import { sumMoney } from "@/lib/decimal";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { DcaPlanForm, DcaStatusButton, EndDcaButton } from "@/components/holdings/dca-forms";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { channelLabel, dcaAccountLabel, dcaStatusLabel } from "@/components/labels";
import { FormError } from "@/components/form-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { correctDcaExecutionAction } from "@/server/dca/actions";
import { DcaAmount } from "@/components/dca/dca-amount";
import { DcaBudget } from "@/components/dca/dca-budget";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { filterDcaBySalesChannel, plannedDcaEntries, summarizeDcaPlans } from "@/lib/dca-dashboard";
import { dcaFilterHref, type DcaFilters } from "@/lib/dca-navigation";
import { SalesChannelFilters } from "@/components/sales-channel-filter";
import { normalizeManager, UNKNOWN_SALES_DETAIL } from "@/lib/sales-channel-filter";
import { dcaChannelWarningLabel, type DcaPlanView, type DcaShareCandidate } from "@/lib/dca";
import type { DcaFeeDetail } from "@/server/dca";

type Props = {
  syncErrors: string[];
  plans: DcaPlanView[];
  candidates: DcaShareCandidate[];
  emptyUniverse: boolean;
  records: DcaFeeDetail[];
  managers: Record<string, string>;
  today: string;
  requestedRecordId?: number | null;
  budget: number | null;
  filters: DcaFilters;
};

function platformLabel(channel: "direct" | "agency", detail: string) {
  return detail === UNKNOWN_SALES_DETAIL ? channel === "direct" ? "基金公司待核实" : "购买平台待核实" :
    channel === "direct" ? detail : dcaAccountLabel(detail);
}

function ScheduleMetric({ label, value, detail, accent = false, href }: {
  label: string; value: number; detail: React.ReactNode; accent?: boolean; href?: string;
}) {
  return <div className={`rounded-2xl border border-border p-5 ${accent ? "bg-primary text-primary-foreground" : "bg-card"}`}>
    <p className="text-sm font-medium">{label}</p>
    <p className="font-display mt-2 break-all text-3xl font-semibold tracking-tight"><DcaAmount value={value} /></p>
    <div className={`mt-2 text-xs ${accent ? "opacity-85" : "text-muted-foreground"}`}>{detail}</div>
    {href ? <Link href={href} aria-label={`${label}，查看计划`} className="mt-3 inline-block text-xs underline underline-offset-4">查看计划 →</Link> : null}
  </div>;
}

export function DcaDashboard({ plans, candidates, emptyUniverse, records, managers, syncErrors, today, requestedRecordId, budget, filters }: Props) {
  const router = useRouter();
  const { status, channel, detail, scope, query } = filters;
  const href = (change: Partial<DcaFilters>) => dcaFilterHref({ ...filters, ...change });
  const update = (change: Partial<DcaFilters>) => router.push(href(change), { scroll: false });
  const { plans: accountPlans, records: accountRecords } = useMemo(
    () => filterDcaBySalesChannel(plans, records, managers, channel, detail), [plans, records, managers, channel, detail]);
  const global = useMemo(() => summarizeDcaPlans(plans, records, managers, today), [plans, records, managers, today]);
  const summary = useMemo(() => channel === "all" ? global : summarizeDcaPlans(accountPlans, accountRecords, managers, today),
    [channel, global, accountPlans, accountRecords, managers, today]);
  const counts = { all: accountPlans.length, active: summary.activeCount, paused: accountPlans.filter((plan) => plan.status === "paused").length,
    ended: accountPlans.filter((plan) => plan.status === "ended").length };
  const term = query.toLowerCase();
  const filtered = accountPlans.filter((plan) => {
    const planned = summary.perPlan.get(plan.id);
    return (status === "all" || plan.status === status) &&
      (scope === "all" || (scope === "today" ? planned?.todayPeriods : planned?.weekPeriods)) &&
      `${plan.name ?? ""} ${plan.symbol}`.toLowerCase().includes(term);
  }).sort((a, b) => (a.nextDebitDate ?? "9999").localeCompare(b.nextDebitDate ?? "9999") || a.id - b.id);
  const scopeLabel = channel === "all" ? "全部平台" : detail === "all" ? channelLabel(channel) : platformLabel(channel, detail);
  const rowRecords = (plan: DcaPlanView) => accountRecords.filter((record) => record.planId === plan.id);
  const platform = (plan: DcaPlanView) => plan.channelKind === "direct" ? normalizeManager(managers[plan.symbol] ?? "") || "基金公司待核实" :
    plan.account ? dcaAccountLabel(plan.account) : "平台待核实";

  return <div className="page-stack">
    {requestedRecordId ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      {records.some((record) => record.positionId === requestedRecordId) ? <><span className="text-muted-foreground">指定定投记录</span><RecordsDialog records={records.filter((record) => record.positionId === requestedRecordId)} plans={plans} initialOpen trigger={<Button variant="outline" size="sm">查看指定记录</Button>} /></> : <p className="text-muted-foreground">该记录已不存在或不属于当前账号，请在记账记录中查看。</p>}
    </div> : null}

    <section aria-label="定投总览" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {scopeLabel} · <time dateTime={today}>{today}</time> · {summary.planCount} 项计划 / {summary.fundCount} 只基金 / {summary.platformCount} 个平台
        </p>
        <div className="flex flex-wrap gap-2"><CalendarDialog plans={accountPlans} records={accountRecords} today={today} /><RecordsDialog records={accountRecords} plans={accountPlans} /></div>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <ScheduleMetric label="本月预计投入" value={summary.monthProjected} accent
          detail={<>已记账 <DcaAmount value={summary.monthRecorded} /> · 待记账 <DcaAmount value={summary.monthPlanned} /></>} />
        <ScheduleMetric label="今日安排" value={summary.todayPlanned} href={href({ scope: "today", status: "all", query: "" }) + "#dca-plans"}
          detail={<>{summary.todayPeriods} 期待记账 · 已记账 <DcaAmount value={summary.todayRecorded} /></>} />
        <ScheduleMetric label="未来七天安排" value={summary.weekPlanned} href={href({ scope: "week", status: "all", query: "" }) + "#dca-plans"}
          detail={`自明日起共 ${summary.weekPeriods} 期，按当前计划估算`} />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
        <span>本月已核对 <DcaAmount value={summary.monthConfirmed} /></span>
        <span>本月自动来源 <DcaAmount value={summary.monthEstimated} /></span>
        <span>本月待确认金额 <DcaAmount value={summary.monthPending} /></span>
        <p className="text-xs text-muted-foreground">系统按计划记账。金额和份额按平台实际结果核对。</p>
      </div>
    </section>

    <DcaBudget budget={budget} projected={global.monthProjected} />

    {global.platforms.length > 0 ? <section aria-label="按平台查看定投" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">购买平台</h2>
        {channel !== "all" ? <Link href={href({ channel: "all", detail: "all" })} scroll={false}
          className="text-xs text-primary underline underline-offset-4">查看全部平台</Link> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {global.platforms.map((item) => <Link key={`${item.channel}:${item.detail}`} scroll={false}
          href={href({ channel: item.channel, detail: item.detail })}
          aria-current={channel === item.channel && detail === item.detail ? "true" : undefined}
          className="rounded-xl border border-border bg-card px-4 py-3 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:border-primary">
          <p className="flex items-center justify-between gap-2 text-sm font-medium">{platformLabel(item.channel, item.detail)}
            <span className="text-xs text-muted-foreground">{item.count} 项计划</span></p>
          <p className="mt-2 text-xs text-muted-foreground">本月预计 <DcaAmount value={item.monthProjected} /> · 今日待记账 <DcaAmount value={item.todayPlanned} /></p>
        </Link>)}
      </div>
    </section> : null}

    {syncErrors.length ? <section role="alert" className="section-band text-sm text-loss"><p className="font-semibold">部分计划自动记账未完成</p><p className="mt-2 text-xs">{syncErrors.join("；")}</p></section> : null}

    <section id="dca-plans" className="section-band scroll-mt-24" aria-label="定投计划">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h2 className="text-lg font-semibold tracking-tight">我的定投计划</h2>
          <p className="mt-1 text-xs text-muted-foreground">按下次计划日排序 · 当前显示 {filtered.length} 项</p></div>
        {scope !== "all" ? <Link href={href({ scope: "all" })} scroll={false} className="text-xs text-primary underline underline-offset-4">
          {scope === "today" ? "今日待记账" : "未来七天有安排"} · 清除日期筛选</Link> : null}
      </div>
      <div className="mt-5 space-y-3 border-b border-border pb-4">
        <nav className="flex flex-wrap gap-2" aria-label="计划状态筛选">{(["all", "active", "paused", "ended"] as const).map((item) =>
          <Link key={item} href={href({ status: item })} scroll={false} aria-current={status === item ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring ${status === item ? "bg-primary font-medium text-primary-foreground" : "bg-muted/50 text-muted-foreground hover:text-foreground"}`}>
            {item === "all" ? "全部" : dcaStatusLabel(item)} <span className="ml-1 font-mono text-xs">{counts[item]}</span>
          </Link>)}</nav>
        <div className="grid gap-3 sm:grid-cols-4">
          <SalesChannelFilters rows={plans} managers={managers} channel={channel} detail={detail} onChannelChange={(value) => update({ channel: value, detail: "all" })} onDetailChange={(value) => update({ detail: value })} layout="toolbar" />
          <form className="order-5 col-span-2 flex items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("query");
            update({ query: typeof value === "string" ? value.trim().slice(0, 100) : "" });
          }}>
            <div className="min-w-0 flex-1">
              <Label htmlFor="dca-plan-query">基金名称或代码</Label>
              <Input key={query} id="dca-plan-query" name="query" defaultValue={query} maxLength={100} />
            </div>
            <Button variant="outline" type="submit">搜索</Button>
          </form>
        </div>
      </div>
      {filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-sm">
        <thead className="text-left text-xs text-muted-foreground"><tr>{["基金与购买平台", "每期投入", "本月预计", "下次安排", "执行情况", "操作"].map((title) =>
          <th key={title} scope="col" className="border-b border-border px-2 py-3 font-medium last:text-right">{title}</th>)}</tr></thead>
        <tbody>{filtered.map((plan) => <tr key={plan.id} className="border-b border-border/70 last:border-b-0">
          <td className="max-w-64 px-2 py-4"><p className="font-medium leading-relaxed">{plan.name ?? plan.symbol}</p>
            <p className="mt-1 text-xs text-muted-foreground"><span className="font-mono">{plan.symbol}</span> · {platform(plan)}</p></td>
          <td className="px-2 py-4"><DcaAmount value={plan.amount} /><p className="mt-1 text-xs text-muted-foreground">{plan.frequencyLabel}</p></td>
          <td className="px-2 py-4"><DcaAmount value={summary.perPlan.get(plan.id)?.monthProjected} /></td>
          <td className="px-2 py-4"><p className="font-mono text-xs">{plan.status === "active" ? plan.nextDebitDate ?? "—" : dcaStatusLabel(plan.status)}</p>
            {plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate <= today ? <p className="mt-1 text-xs text-loss">待自动记账</p> : null}
            {plan.status === "active" && dcaChannelWarningLabel(plan.channelWarning) ? <p className="mt-1 text-xs text-loss">{dcaChannelWarningLabel(plan.channelWarning)}</p> : null}</td>
          <td className="px-2 py-4"><ExecutionSummary plan={plan} records={rowRecords(plan)} /></td>
          <td className="max-w-60 px-2 py-4"><div className="flex flex-wrap items-center justify-end gap-1">
            <PlanDetail plan={plan} candidates={candidates} emptyUniverse={emptyUniverse} records={rowRecords(plan)} today={today} managers={managers} />
            {plan.status !== "ended" ? <><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} existingPlans={plans} triggerLabel="调整计划" />
              <DcaStatusButton id={plan.id} status={plan.status} /></> : null}
          </div></td>
        </tr>)}</tbody>
      </table></div> : <div className="py-12 text-center">
        <p className="text-sm font-medium">{plans.length ? "没有符合条件的计划" : "还没有定投计划"}</p>
        <p className="mt-2 text-xs text-muted-foreground">{plans.length ? "试试切换状态、平台或搜索关键词。" : "点击右上方新增定投，安排第一笔投入。"}</p>
      </div>}
    </section>
  </div>;
}

function ExecutionSummary({ plan, records }: { plan: DcaPlanView; records: DcaFeeDetail[] }) {
  const pending = records.filter((record) => record.status === "pending");
  const settled = records.filter((record) => record.status === "settled" && !record.autoGenerated);
  const estimated = records.filter((record) => record.status === "settled" && record.autoGenerated);
  return <div className="space-y-1 text-xs"><p className="text-muted-foreground">已核对 {settled.length} 笔 · <DcaAmount value={sumMoney(settled.map((record) => record.cashDebited))} /></p>{estimated.length ? <p className="text-muted-foreground">自动来源 {estimated.length} 笔</p> : null}{pending.length ? <RecordsDialog records={records} plans={[plan]} initialStatus="pending" trigger={<button type="button" className="text-copper underline underline-offset-4">{pending.length} 笔待确认 →</button>} /> : <p className="text-muted-foreground">暂无待确认</p>}</div>;
}


function PlanDetail({ plan, candidates, emptyUniverse, records, today, managers }: { plan: DcaPlanView; candidates: DcaShareCandidate[]; emptyUniverse: boolean; records: DcaFeeDetail[]; today: string; managers: Record<string, string> }) {
  return <Dialog><DialogTrigger asChild><Button variant="ghost" size="sm" className="text-copper">详情 →</Button></DialogTrigger>
    <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden p-0 sm:max-w-2xl"><DialogHeader className="border-b border-border px-6 py-5 text-left"><p className="text-xs font-semibold tracking-[.16em] text-copper">定投计划</p><DialogTitle className="pr-6 text-xl">{plan.name ?? plan.symbol}</DialogTitle><p className="font-mono text-xs text-muted-foreground">{plan.symbol} · {plan.shareClass} 类 · {dcaStatusLabel(plan.status)}</p></DialogHeader>
      <div className="space-y-6 overflow-y-auto px-6 py-5"><div className="grid grid-cols-2 gap-5 sm:grid-cols-4"><DetailMetric label="每期投入" value={<DcaAmount value={plan.amount} />} /><DetailMetric label="投入频率" value={plan.frequencyLabel} /><DetailMetric label="下次计划日" value={plan.status === "active" ? plan.nextDebitDate ?? "—" : "—"} /><DetailMetric label="累计记账金额" value={<DcaAmount value={records.filter((record) => record.status === "pending" || record.status === "settled").reduce((sum, record) => sum + record.cashDebited, 0)} />} /></div>
        <div className="rounded-xl bg-muted/50 px-4 py-3 text-xs leading-6 text-muted-foreground"><p>渠道 / 基金公司或平台：{channelLabel(plan.channelKind)} / {plan.channelKind === "direct" ? normalizeManager(managers[plan.symbol] ?? "") || "基金公司待核实" : plan.account ? dcaAccountLabel(plan.account) : "—"}　 ·　起始日：{plan.startDate}</p><p>手续费：{plan.feeKind === "rate" ? `${plan.feeValue}%` : plan.feeKind === "fixed" ? <>每次 <DcaAmount value={plan.feeValue} /></> : "未设置"}{plan.note ? `　 ·　备注：${plan.note}` : ""}</p>{plan.status === "active" && dcaChannelWarningLabel(plan.channelWarning) ? <p className="text-loss">{dcaChannelWarningLabel(plan.channelWarning)}</p> : null}{plan.status === "active" && plan.nextDebitDate && plan.nextDebitDate < today ? <p className="text-copper">该期自动记账尚未完成，请检查页面提示。</p> : null}</div>
        <div><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">记账记录</h3><RecordsDialog records={records} plans={[plan]} trigger={<button type="button" className="text-xs text-copper underline underline-offset-4">查看全部 {records.length} 笔 →</button>} /></div><RecordList records={records.slice(0, 5)} plans={[plan]} compact /></div>
        {plan.status !== "ended" ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4"><DcaPlanForm candidates={candidates} emptyUniverse={emptyUniverse} initial={plan} managers={managers} triggerLabel="编辑计划" /><DcaStatusButton id={plan.id} status={plan.status} /><EndDcaButton id={plan.id} /></div> : <p className="border-t border-border pt-4 text-xs text-muted-foreground">计划已结束，历史记录仍保留。</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
function DetailMetric({ label, value }: { label: string; value: React.ReactNode }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-sm font-semibold">{value}</p></div>; }

function RecordList({ records, plans, compact = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; compact?: boolean }) {
  const names = new Map(plans.map((plan) => [plan.id, plan.name ?? plan.symbol]));
  if (!records.length) return <p className="rounded-xl bg-muted/40 px-4 py-5 text-sm text-muted-foreground">暂无记账记录。计划到期后会自动生成记账记录。</p>;
  return <div className="divide-y divide-border/70">{records.map((record) => <div key={record.positionId} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium">{compact ? (record.executionOn ?? record.recordedOn ?? "日期未知") : (names.get(record.planId) ?? record.symbol)}</p><p className="mt-1 text-xs text-muted-foreground">{record.autoGenerated ? "自动估算 · " : "手动记录 · "}{compact ? "" : `${record.executionOn ?? record.recordedOn ?? "日期未知"} · ${dcaAccountLabel(record.account)} · `}申购 <DcaAmount value={record.subscriptionAmount} /> · 手续费 <DcaAmount value={record.feeAmount} /></p></div><div className="text-right"><DcaAmount value={record.cashDebited} className="text-sm" /><p className="mt-1 text-xs text-muted-foreground">{record.status === "failed" || record.status === "cancelled" ? "原申请 · " : ""}{record.status === "settled" ? record.autoGenerated ? "自动来源" : "份额已核对" : record.status === "pending" ? "待确认" : record.status === "failed" ? "申购失败" : "已撤单"}{record.tDate ? ` · T日 ${record.tDate}` : ""}</p>{record.status === "pending" || record.status === "settled" ? <div className="mt-2 flex flex-wrap justify-end gap-2"><CorrectRecord record={record} />{record.status === "pending" ? <ResolvePendingForm id={record.positionId} executionOn={record.executionOn} cutoffPeriod={record.cutoffPeriod} /> : null}</div> : null}</div></div>)}</div>;
}

function CorrectRecord({ record }: { record: DcaFeeDetail }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<"keep" | "failed" | "cancelled">("keep");
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setError(null); setOutcome("keep"); } }}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline">修正记录</Button></DialogTrigger>
    <DialogContent className="sm:max-w-md"><form className="grid gap-4" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError(null);
      const data = new FormData(event.currentTarget);
      try { const result = await correctDcaExecutionAction({ id: record.positionId, cashDebited: Number(data.get("cashDebited")), feeAmount: Number(data.get("feeAmount")), outcome });
        if (!result.ok) { setError(result.error); return; } setOpen(false); router.refresh();
      } finally { setBusy(false); }
    }}><DialogHeader className="text-left"><DialogTitle>修正记账记录</DialogTitle><p className="text-sm text-muted-foreground">按购买渠道的实际情况调整金额，或标记本次未成功。不会操作真实交易。</p></DialogHeader><FormError error={error} />
      <div className="grid grid-cols-2 gap-3"><div className="grid gap-2"><Label htmlFor={`correct-cash-${record.positionId}`}>记账金额</Label><Input id={`correct-cash-${record.positionId}`} name="cashDebited" type="number" min="0.01" step="0.01" defaultValue={record.cashDebited} required /></div><div className="grid gap-2"><Label htmlFor={`correct-fee-${record.positionId}`}>手续费</Label><Input id={`correct-fee-${record.positionId}`} name="feeAmount" type="number" min="0" step="0.01" defaultValue={record.feeAmount} required /></div></div>
      <div className="grid gap-2"><Label htmlFor={`correct-outcome-${record.positionId}`}>记录状态</Label><select id={`correct-outcome-${record.positionId}`} className="h-10 rounded-lg border border-border bg-card px-3 text-sm" value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)}><option value="keep">保留记录</option><option value="failed">申购失败</option><option value="cancelled">已撤单</option></select></div>
      <p className="text-xs text-muted-foreground">标记失败或撤单会从累计记账金额和持仓中扣除该笔记录，且不会再次自动生成。</p><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>取消</Button><Button type="submit" disabled={busy}>保存修正</Button></div>
    </form></DialogContent>
  </Dialog>;
}

type RecordStatus = "all" | "pending" | "settled" | "failed" | "cancelled";
function RecordsDialog({ records, plans, initialStatus = "all", trigger, initialOpen = false }: { records: DcaFeeDetail[]; plans: DcaPlanView[]; initialStatus?: RecordStatus; trigger?: React.ReactNode; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  const [recordStatus, setRecordStatus] = useState<RecordStatus>(initialStatus);
  const [month, setMonth] = useState("all");
  const months = [...new Set(records.map((record) => (record.executionOn ?? record.recordedOn)?.slice(0, 7)).filter((value): value is string => Boolean(value)))].sort().reverse();
  const visible = records.filter((record) => (recordStatus === "all" || record.status === recordStatus) && (month === "all" || (record.executionOn ?? record.recordedOn)?.startsWith(month)));
  return <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) { setRecordStatus(initialStatus); setMonth("all"); } }}><DialogTrigger asChild>{trigger ?? <Button variant="outline" size="sm"><ClipboardList />记账记录</Button>}</DialogTrigger><DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"><DialogHeader className="shrink-0 border-b border-border px-5 py-5 pr-12 text-left sm:px-6"><DialogTitle>{initialStatus === "pending" ? "待确认记录" : "记账记录"}</DialogTitle><DialogDescription>自动生成的记录请对照平台核对，确认份额后计入已确认持仓。</DialogDescription></DialogHeader><div className="shrink-0 space-y-3 border-b border-border px-5 py-4 sm:px-6"><div className="grid grid-cols-2 gap-3"><label className="grid gap-1.5 text-xs text-muted-foreground">记录状态<select aria-label="记录状态筛选" value={recordStatus} onChange={(event) => setRecordStatus(event.target.value as RecordStatus)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground">{([["all", "全部状态"], ["pending", "待确认"], ["settled", "已确认"], ["failed", "申购失败"], ["cancelled", "已撤单"]] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="grid gap-1.5 text-xs text-muted-foreground">申购月份<select aria-label="申购月份" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部月份</option>{months.map((value) => <option key={value} value={value}>{value}</option>)}</select></label></div><p className="text-xs text-muted-foreground">显示 {visible.length} 笔{recordStatus === "pending" || recordStatus === "settled" ? <> · 合计 <DcaAmount value={visible.reduce((sum, record) => sum + record.cashDebited, 0)} /></> : ""}</p></div><div className="min-h-0 overflow-y-auto px-5 py-2 sm:px-6">{visible.length ? <RecordList records={visible} plans={plans} /> : <p className="py-10 text-center text-sm text-muted-foreground">{recordStatus === "pending" ? "当前范围没有待确认记录。" : "没有符合条件的记录。"}</p>}</div></DialogContent></Dialog>;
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
  return <Dialog><DialogTrigger asChild><Button variant="outline" size="sm"><CalendarDays />计划日历</Button></DialogTrigger><DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-xl"><DialogHeader className="text-left"><DialogTitle>计划日历</DialogTitle><p className="text-sm text-muted-foreground">按当前计划显示后续安排，已记账期次按计划日期展示。</p></DialogHeader><div className="min-h-0 overflow-y-auto"><div className="mb-3 flex items-center justify-between"><Button variant="ghost" size="icon-sm" aria-label="上个月" onClick={() => moveMonth(-1)}><ChevronLeft /></Button><p className="font-medium">{year} 年 {monthNumber} 月</p><Button variant="ghost" size="icon-sm" aria-label="下个月" onClick={() => moveMonth(1)}><ChevronRight /></Button></div><div className="grid grid-cols-7 text-center text-xs text-muted-foreground">{["一", "二", "三", "四", "五", "六", "日"].map((day) => <span key={day} className="py-2">{day}</span>)}{Array.from({ length: offset }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: days }, (_, index) => { const date = `${month}-${String(index + 1).padStart(2, "0")}`; const plannedCount = planned.filter((entry) => entry.date === date).length; const recordedCount = monthRecords.filter((record) => (record.executionOn ?? record.recordedOn) === date).length; return <button key={date} type="button" aria-label={`${date}，${plannedCount} 项计划，${recordedCount} 笔记账记录`} aria-pressed={selected === date} onClick={() => setSelected(date)} className={`min-h-12 rounded-lg py-1 text-sm ${selected === date ? "bg-foreground text-primary-foreground" : "hover:bg-muted"}`}><span>{index + 1}</span><span className="mt-1 flex h-1.5 justify-center gap-1">{plannedCount ? <span className="size-1.5 rounded-full bg-copper" /> : null}{recordedCount ? <span className="size-1.5 rounded-full bg-gain" /> : null}</span></button>; })}</div><p className="mt-3 text-xs text-muted-foreground"><span className="mr-1 inline-block size-1.5 rounded-full bg-copper" />计划 <span className="ml-3 mr-1 inline-block size-1.5 rounded-full bg-gain" />记账记录（含失败与撤单） · 节假日以实际渠道为准</p><div className="mt-4 border-t border-border pt-4"><p className="mb-2 text-sm font-semibold">{selected ?? "选择日期查看明细"}</p>{selected ? <>{selectedPlans.length ? <p className="mb-2 text-xs text-muted-foreground">待记账计划合计 <DcaAmount value={sumMoney(selectedPlans.map((entry) => entry.amount))} /></p> : null}{selectedPlans.map(({ plan, amount }) => <div key={plan.id} className="flex justify-between gap-3 py-2 text-sm"><span>{plan.name ?? plan.symbol} <span className="text-xs text-copper">待记账计划</span></span><DcaAmount value={amount} /></div>)}{selectedRecords.map((record) => <div key={record.positionId} className="flex justify-between gap-3 py-2 text-sm"><span>{plans.find((plan) => plan.id === record.planId)?.name ?? record.symbol} <span className={`text-xs ${record.status === "failed" || record.status === "cancelled" ? "text-loss" : "text-gain"}`}>{record.status === "failed" ? "申购失败" : record.status === "cancelled" ? "已撤单" : "已记账"}</span></span><DcaAmount value={record.cashDebited} /></div>)}{!selectedPlans.length && !selectedRecords.length ? <p className="text-xs text-muted-foreground">当天没有计划或记账记录。</p> : null}</> : <p className="text-xs text-muted-foreground">选择日历中的日期，查看计划和记账记录。</p>}</div></div></DialogContent></Dialog>;
}
