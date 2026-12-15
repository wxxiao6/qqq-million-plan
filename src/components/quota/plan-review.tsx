"use client";

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, ClipboardCheck } from 'lucide-react';
import { planLinks, reviewLabels, type ReviewRow, type ReviewState } from '@/lib/plan-review';
import { OverviewMoney } from '@/components/overview/overview-values';
import { QuotaRuleBasis } from './quota-impact-details';

export function ReviewBadge({ row }: { row: ReviewRow }) {
  return <span className="review-badge" data-state={row.state}>{row.reason}</span>;
}

export function QuotaPlanReview({ rows }: { rows: ReviewRow[] }) {
  const [filter, setFilter] = useState<ReviewState | 'all'>('all');
  if (!rows.length) return null;
  const categories = ['attention', 'unknown', 'within'] as const;
  const ordered = categories.flatMap(key => rows.filter(row => row.state === key));
  const visible = filter === 'all' ? ordered : ordered.filter(row => row.state === filter);
  return <section aria-label="我的定投核对" className="workspace-panel plan-review">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-semibold"><ClipboardCheck className="size-[18px] text-primary" aria-hidden />我的定投核对</h2>
      <div role="group" aria-label="按额度核对结果筛选" className="choice-strip">
        {(['all', ...categories] as const).map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
          {key === 'all' ? '全部计划' : reviewLabels[key]} {key === 'all' ? rows.length : rows.filter(row => row.state === key).length}
        </button>)}
      </div>
      <Link href="/dca#dca-plans" className="text-xs font-medium text-primary">管理定投 ↗</Link>
    </header>
    <div className="review-lines">
      {visible.map(row => {
        const { plan, warning, rule } = row;
        const links = planLinks(plan);
        const check = warning?.plans.find(item => item.id === plan.id) ?? plan;
        return <div key={plan.id} className="review-line">
          <details className="group min-w-0 border-0">
            <summary className="grid list-none grid-cols-[minmax(10rem,1fr)_7rem_7rem_8rem_1rem] items-center gap-3 text-sm">
              <span className="truncate font-medium" title={plan.name || plan.symbol}>{plan.name || plan.symbol}</span>
              <span className="truncate text-xs text-muted-foreground">{plan.platform.label} · {plan.channelKind === 'direct' ? '直销' : '代销'}</span>
              <strong><OverviewMoney value={check.amount} /></strong><ReviewBadge row={row} />
              <ChevronDown className="size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
            </summary>
            <div className="mt-3 space-y-2 rounded-lg bg-muted p-3 text-xs">
              <p>基金 {plan.symbol} · 计划日期 {check.date} · 额度适用日 {check.quotaDate}{warning?.referenceOnly && ' · 仅按今日额度对照，执行日需再核实'}</p>
              {warning && warning.rule.state !== 'paused' && <p>{warning.plans.length > 1 ? `${warning.plans.length} 项共用额度，合计` : '本期'}超出 <OverviewMoney value={warning.excess} /></p>}
              {warning || rule ? <QuotaRuleBasis rule={warning?.rule ?? rule!} /> : <p>暂时无法核实本期额度，请在购买平台确认。</p>}
              <div className="flex gap-4 text-primary"><Link href={links.quota}>查基金额度</Link><Link href={links.records}>查申购记录</Link></div>
            </div>
          </details>
          <Link href={links.dca}>核对计划<ArrowUpRight size={13} aria-hidden /></Link><Link href={links.holdings}>看持仓</Link>
        </div>;
      })}
      {!visible.length && <p role="status" className="pt-3 text-sm text-muted-foreground">当前没有符合此条件的计划。</p>}
    </div>
  </section>;
}
