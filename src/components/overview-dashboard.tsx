"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Eye, EyeOff, Radar, TrendingUp } from "lucide-react";
import { useMemo } from "react";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/region";
import { dcaAccountLabel } from "@/components/labels";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { setOverviewVisibility, useOverviewVisibility } from "@/components/holdings/overview-visibility";
import type { ProductOverview } from "@/lib/product-overview";
import type { DcaPlanView } from "@/lib/dca";

function PrivateMoney({ value, visible, signed = false, className }: { value: number | null; visible: boolean; signed?: boolean; className?: string }) {
  if (visible || value == null || !Number.isFinite(value)) return <Money value={value} signed={signed} className={className}/>;
  return <span role="img" aria-label="金额已隐藏" className={`inline-block select-none font-mono ${className ?? ""}`}><span aria-hidden="true">••••</span></span>;
}

function PlatformOverview({ plans, managers, showNumbers }: { plans: DcaPlanView[]; managers: Record<string, string>; showNumbers: boolean }) {
  const groups = useMemo(() => {
    const map = new Map<string, { count: number; invested: number }>();
    for (const plan of plans.filter((item) => item.status === "active")) {
      const name = plan.channelKind === "direct"
        ? `${managers[plan.symbol] ?? "基金公司"}直销`
        : dcaAccountLabel(plan.account ?? "other");
      const group = map.get(name) ?? { count: 0, invested: 0 };
      group.count += 1;
      group.invested += plan.investedTotal;
      map.set(name, group);
    }
    return [...map].sort((a, b) => b[1].invested - a[1].invested);
  }, [plans, managers]);
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {groups.slice(0, 6).map(([name, value]) => <Link href="/dca" key={name} className="no-underline">
      <Card className="h-full rounded-xl px-4 py-4 transition-colors hover:border-copper/50">
        <p className="text-sm font-medium">{name}</p>
        <p className="mt-2 text-xs text-muted-foreground">{value.count} 项进行中的定投</p>
        <p className="mt-3 text-xs text-muted-foreground">累计投入 <PrivateMoney value={value.invested} visible={showNumbers}/></p>
      </Card>
    </Link>)}
    {!groups.length && <Card className="rounded-xl px-5 py-6 text-sm text-muted-foreground">还没有定投计划。<Link href="/dca" className="ml-2 text-copper">添加第一项定投 <ArrowRight className="inline size-3.5"/></Link></Card>}
  </div>;
}

export function OverviewDashboard({ data, today, plans, managers }: {
  data: ProductOverview;
  today: string;
  plans: DcaPlanView[];
  managers: Record<string, string>;
}) {
  const showNumbers = useOverviewVisibility();
  const hasLedgerData = data.planCount > 0 || data.holdings.fundCount > 0 || data.holdings.pendingCount > 0;
  const hasHoldings = data.holdings.fundCount > 0 || data.holdings.pendingCount > 0;
  const dateLabel = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long" }).format(new Date(`${today}T12:00:00+08:00`));
  return <div className="page-stack">
    <PageHeader title="每一笔投入，都在向前" lead="跨平台的纳指定投与持仓收益，在这里看见全貌。" aside={<Button variant="default" asChild><Link href="/dca"><CalendarDays/>查看我的定投</Link></Button>} />
    {!hasLedgerData ? <section aria-labelledby="overview-first-use-title" className="rounded-2xl border border-copper/25 bg-copper/5 p-5 sm:p-6">
      <div className="max-w-3xl">
        <p className="text-xs font-medium tracking-wide text-copper">开始使用</p>
        <h2 id="overview-first-use-title" className="mt-1 text-lg font-semibold">先把已有投资记到账本</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">目前还没有录入持仓或定投。这里的空值不代表支付宝、京东或其他购买平台的真实余额；录入当前持仓后即可查看收益，也可以先整理后续定投。</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild><Link href="/holdings/manage">录入当前持仓</Link></Button>
          <Button variant="outline" asChild><Link href="/dca">建立定投计划</Link></Button>
        </div>
      </div>
    </section> : null}
    <section aria-label="投资资产与收益" className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_12px_36px_rgba(70,52,36,.055)]">
      <div className="bg-foreground px-6 py-6 text-primary-foreground sm:px-8 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-xs font-medium tracking-[.12em] text-primary-foreground/60">我的投资 · {dateLabel}</p><p className="mt-3 text-sm text-primary-foreground/70">{data.holdings.unvaluedCount > 0 ? "已估值持仓市值" : "持仓市值"}</p></div>
          <button type="button" onClick={() => setOverviewVisibility(!showNumbers)} aria-pressed={showNumbers}
            aria-label={showNumbers ? "隐藏总览金额" : "显示总览金额"}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-xs text-primary-foreground/75 outline-none hover:bg-primary-foreground/10 focus-visible:ring-2 focus-visible:ring-primary-foreground/70">
            {showNumbers ? <Eye className="size-4"/> : <EyeOff className="size-4"/>}{showNumbers ? "隐藏金额" : "显示金额"}
          </button>
        </div>
        <div className="mt-2 font-display text-5xl font-semibold tracking-tight sm:text-6xl">
          {hasHoldings ? <PrivateMoney value={data.marketValue} visible={showNumbers} className="font-display text-primary-foreground"/> : <span aria-label="尚未录入持仓" className="text-4xl text-primary-foreground/75">尚未录入</span>}
        </div>
        <div className="mt-7 grid gap-5 border-t border-primary-foreground/15 pt-5 sm:grid-cols-3">
          <div><p className="text-xs text-primary-foreground/60">{data.holdings.unvaluedCount > 0 ? "已估值部分收益" : "持仓收益"}</p><p className="mt-1 text-xl font-semibold">{hasHoldings ? <PrivateMoney value={data.holdings.holdingPnl} visible={showNumbers} signed className="text-primary-foreground"/> : "—"}</p></div>
          <div><p className="text-xs text-primary-foreground/60">{data.holdings.incomeDate ? `${data.holdings.incomeDate} 收益` : "最近一日收益"}</p><p className="mt-1 text-xl font-semibold">{hasHoldings ? <PrivateMoney value={data.holdings.today} visible={showNumbers} signed className="text-primary-foreground"/> : "—"}</p></div>
          <div><p className="text-xs text-primary-foreground/60">已确认持仓成本</p><p className="mt-1 text-xl font-semibold">{hasHoldings ? <PrivateMoney value={data.holdings.cost} visible={showNumbers} className="text-primary-foreground"/> : "—"}</p></div>
        </div>
        <p className="mt-5 text-xs text-primary-foreground/60">{hasHoldings ? <>{data.holdings.fundCount} 只基金 · {data.holdings.settledCount} 笔已确认 · {data.holdings.pendingCount} 笔待确认{data.holdings.pendingCount > 0 ? <> · 待确认资金 <PrivateMoney value={data.holdings.pendingCash} visible={showNumbers} className="text-primary-foreground"/></> : null}</> : "尚未录入持仓；定投记录仍可单独查看"}
          {data.holdings.unvaluedCount > 0 ? ` · ${data.holdings.unvaluedCount} 笔缺少有效净值，未计入市值和收益` : ""}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-xs text-muted-foreground sm:px-8">
        <span>只统计已确认份额的市值与收益；待确认申购资金单独显示，不计入持仓市值。</span>
        <Link href="/holdings/manage" className="inline-flex items-center gap-1 font-medium text-copper">查看持仓详情 <ArrowUpRight className="size-3.5"/></Link>
      </div>
    </section>

    <div className="grid gap-4 md:grid-cols-3">
      <Card className="rounded-xl p-5"><div className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="size-4 text-copper"/>今日计划投入</div><p className="mt-3 text-3xl font-semibold">{hasLedgerData ? <PrivateMoney value={data.schedule.daily} visible={showNumbers}/> : "—"}</p><p className="mt-2 text-xs text-muted-foreground">已记录扣款与今日未完成安排，不代表实际成交</p></Card>
      <Card className="rounded-xl p-5"><div className="flex items-center gap-2 text-sm text-muted-foreground"><TrendingUp className="size-4 text-copper"/>本月投入安排</div><p className="mt-3 text-3xl font-semibold">{hasLedgerData ? <PrivateMoney value={data.schedule.monthly} visible={showNumbers}/> : "—"}</p><p className="mt-2 text-xs text-muted-foreground">含本月记录与剩余计划期次</p></Card>
      <Card className="rounded-xl p-5"><div className="flex items-center gap-2 text-sm text-muted-foreground"><ArrowDownRight className="size-4 text-copper"/>未来七天需准备</div><p className="mt-3 text-3xl font-semibold">{hasLedgerData ? <PrivateMoney value={data.nextSevenDays} visible={showNumbers}/> : "—"}</p><p className="mt-2 text-xs text-muted-foreground">按计划频率推算，节假日以平台执行为准</p></Card>
    </div>

    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">我的平台</h2><p className="mt-1 text-sm text-muted-foreground">一个平台账户下管理多只基金与定投。</p></div><Link href="/dca" className="inline-flex items-center gap-1 text-sm font-medium text-copper">管理定投 <ArrowRight className="size-4"/></Link></div>
      <PlatformOverview plans={plans} managers={managers} showNumbers={showNumbers}/>
    </section>

    <section className="grid gap-4 md:grid-cols-2">
      <Card className="flex items-start gap-4 rounded-xl p-5"><span className="rounded-xl bg-copper/10 p-3 text-copper"><Radar className="size-5"/></span><div className="min-w-0 flex-1"><h2 className="font-medium">额度雷达</h2><p className="mt-1 text-sm text-muted-foreground">查看直销、代销与共用额度，找到计划可能受影响的基金。</p></div><Link href="/quota" aria-label="打开额度雷达" className="mt-1 text-copper"><ArrowUpRight className="size-4"/></Link></Card>
      <Card className="flex items-start gap-4 rounded-xl p-5"><span className="rounded-xl bg-limit-wash p-3 text-limit"><CalendarDays className="size-5"/></span><div className="min-w-0 flex-1"><h2 className="font-medium">定投计划</h2><p className="mt-1 text-sm text-muted-foreground">{data.activeCount} 项进行中 · {data.fundCount} 只基金 · {data.platformCount} 个平台账户{data.flaggedCount ? ` · ${data.flaggedCount} 项渠道状态需留意` : ""}</p></div><Link href="/dca" aria-label="打开定投计划" className="mt-1 text-copper"><ArrowUpRight className="size-4"/></Link></Card>
    </section>
  </div>;
}
