"use client";

import { ArrowUpRight, EyeOff } from 'lucide-react';
import { useAmountVisibility } from '@/components/amount-visibility';
import { Money } from '@/components/money';
import { summarizeNasdaqHoldings, type HoldingGroup } from '@/lib/holdings-dashboard';

export function DayContributions({ groups, onChoose }: { groups: HoldingGroup[]; onChoose: (symbol: string) => void }) {
  const visible = useAmountVisibility();
  const { incomeDate, today } = summarizeNasdaqHoldings(groups);
  const rows = groups.filter(group => group.incomeDate === incomeDate && group.today != null && group.settledCount > 0)
    .sort((a, b) => Math.abs(b.today!) - Math.abs(a.today!));
  const max = Math.max(0.01, ...rows.map(row => Math.abs(row.today!)));
  const missing = groups.filter(item => item.settledCount > 0).length - rows.length;
  if (!visible) return <p className="flex min-h-52 items-center justify-center gap-2 text-sm text-muted-foreground"><EyeOff size={16} aria-hidden />投资金额已隐藏</p>;
  if (!rows.length) return <p className="p-6 text-sm text-muted-foreground">当前持仓没有可比较的单日收益。</p>;
  return <section className="p-5" aria-label="基金单日收益贡献">
    <header className="flex items-center justify-between gap-2"><h3 className="font-semibold">{incomeDate} 收益</h3><strong className="text-lg"><Money value={today} signed /></strong></header>
    <p className="mt-1 text-xs text-muted-foreground">按影响金额排序 · 选择基金可联动右侧走势</p>
    <ul className="mt-3 max-h-72 divide-y divide-border overflow-y-auto">{rows.map(row => <li key={row.symbol}>
      <button type="button" onClick={() => onChoose(row.symbol)} className="w-full rounded-md px-1 py-3 text-left text-sm hover:bg-muted">
        <span className="flex items-center justify-between gap-3"><span className="truncate" title={row.name}>{row.name} <ArrowUpRight size={13} className="inline text-primary" aria-hidden /></span><strong className="shrink-0"><Money value={row.today} signed /></strong></span>
        <span aria-hidden className="mt-2 block h-1.5 rounded-full bg-muted"><span className={`block h-full rounded-full ${row.today! < 0 ? 'bg-loss' : 'bg-gain'}`} style={{ width: `${Math.abs(row.today!)/max*100}%` }} /></span>
      </button>
    </li>)}</ul>
    {missing > 0 && <p className="mt-2 text-xs text-limit">另有 {missing} 只基金收益日不同或缺少可比净值，未计入。</p>}
  </section>;
}
