"use client";

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { resolveQuotaReviewAction } from '@/server/dca/actions';
import type { QuotaReview } from '@/server/dca/quota-review';
import { OverviewMoney } from '../overview/overview-values';
import { Button } from '../ui/button';

function Review({ row }: { row: QuotaReview }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState('');
  function submit(cash: number | null) {
    setError('');
    start(async () => {
      try {
        const { planId, date, recordId, version } = row;
        const result = await resolveQuotaReviewAction({ planId, date, recordId, version, cash });
        if (!result.ok) setError(result.error);
        else router.refresh();
      } catch { setError('暂时无法保存，请刷新后重试。'); }
    });
  }
  return <article className="rounded-2xl border border-copper/25 bg-card px-5 py-4">
    <h3 className="font-semibold">{row.name} · {row.channel === 'direct' ? '直销' : '代销'} · {row.outcome === 'pending' ? '待核对' : row.outcome === 'debited' ? '已核对扣款' : '已标记未扣款'}</h3>
    <p className="mt-1 text-sm">执行日 {row.date} · 申购归属日 {row.tDate ?? "待补充"} · {row.symbol} · 原计划 <OverviewMoney value={row.planned} />，申购限额 <OverviewMoney value={row.cap} />。</p>
    <p className="mt-1 text-sm text-muted-foreground">{row.cash !== null ? <>本期已记账 <OverviewMoney value={row.cash} />。</> : row.outcome === 'not_debited' ? '未扣款，不计入在途或持仓。' : '等待核对，尚未计入在途或持仓。'}</p>
    {row.outcome === 'pending' && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-copper">核对本期扣款</summary>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); submit(Number(new FormData(e.currentTarget).get('cash'))); }}>
        <label className="grid gap-1 text-sm">实际扣款（元）<input className="rounded border border-border bg-card px-2 py-1" name="cash" type="number" min="0.01" step="0.01" required defaultValue={row.cash ?? ''} /></label>
        <Button type="submit" size="sm" disabled={busy}>确认实际扣款</Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => submit(null)}>标记未扣款</Button>
      </form>{error && <p role="alert" className="mt-2 text-sm text-loss">{error}</p>}</details>}
  </article>;
}
export function QuotaReviews({ rows }: { rows: QuotaReview[] }) {
  return rows.map(row => <Review key={`${row.planId}:${row.date}:${row.outcome}:${row.version}`} row={row} />);
}
