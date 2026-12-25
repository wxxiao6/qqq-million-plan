"use client";

import { type ReactNode, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { resolveQuotaReviewAction } from '@/server/dca/actions';
import type { QuotaReview } from '@/server/dca/quota-review';
import { OverviewMoney } from '../overview/overview-values';
import { Button } from '../ui/button';
import { Bell } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../ui/dialog';

export function useQuotaReviewSubmission(row: QuotaReview) {
  const router = useRouter();
  const [busy,start] = useTransition();
  const [error,setError] = useState('');
  function submit(cash: number | null) {
    setError('');
    start(async () => {
      try {
        const {planId,date,recordId,version} = row;
        const result = await resolveQuotaReviewAction({planId,date,recordId,version,cash});
        if (!result.ok) setError(result.error);
        else router.refresh();
      } catch { setError('暂时无法保存，请刷新后重试。'); }
    });
  }
  return { busy, error, submit };
}

function Review({ row }: { row: QuotaReview }) {
  const { busy, error, submit } = useQuotaReviewSubmission(row);
  return <article className="rounded-2xl border border-copper/25 bg-card px-5 py-4">
    <h3 className="font-semibold">{row.name} · {row.channel==='direct'?'直销':'代销'} · {row.outcome==='pending'?'待核对':row.outcome==='debited'?'已核对扣款':'已标记未扣款'}</h3>
    <p className="mt-1 text-sm">{row.date} · {row.symbol} · 原计划 <OverviewMoney value={row.planned} />，当日上限 <OverviewMoney value={row.cap} />。</p>
    <p className="mt-1 text-sm text-muted-foreground">{row.cash!==null ? <>本期已记账 <OverviewMoney value={row.cash} />。</> : '本期未计入已投金额。'}</p>
    {row.outcome==='pending' && <details className="mt-3"><summary className="cursor-pointer text-sm font-medium text-copper">核对本期扣款</summary>
      <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={e=>{e.preventDefault(); submit(Number(new FormData(e.currentTarget).get('cash')));}}>
        <label className="grid min-w-0 gap-1 text-sm">实际扣款（元）<input className="w-full min-w-0 rounded border border-border bg-card px-2 py-1" name="cash" type="number" min="0.01" step="0.01" required defaultValue={row.cash ?? ''} /></label>
        <Button type="submit" size="sm" disabled={busy}>确认实际扣款</Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>submit(null)}>标记未扣款</Button>
      </form>{error && <p role="alert" className="mt-2 text-sm text-loss">{error}</p>}</details>}
  </article>;
}
function QuotaReviews({ rows }: { rows: QuotaReview[] }) {
  return rows.map(row=><Review key={`${row.planId}:${row.date}:${row.outcome}:${row.version}`} row={row}/>);
}

export function QuotaReviewDialog({ rows, title, children }: {
  rows: QuotaReview[]; title: string; children?: ReactNode;
}) {
  const pending = rows.filter(row => row.outcome === 'pending');
  const handled = rows.filter(row => row.outcome !== 'pending');
  return <Dialog>
    <DialogTrigger asChild>
      <Button size="sm" variant="outline">
        <Bell aria-hidden />{title}
        {pending.length > 0 ? <span className="rounded-full bg-limit-wash px-2 text-xs text-limit">待核对 {pending.length}</span>
          : handled.length > 0 ? <span className="text-xs text-muted-foreground">已处理 {handled.length}</span> : null}
      </Button>
    </DialogTrigger>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-4 p-4 sm:max-w-xl sm:p-6">
      <DialogHeader className="shrink-0 pr-6 text-left">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{pending.length ? '请按平台实际扣款核对，申购结果以平台确认为准。'
          : handled.length ? '扣款已核对，可展开查看处理记录。' : '查看申购进度与定投提醒。'}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain text-sm">
        <QuotaReviews rows={pending} />
        {children}
        {handled.length > 0 && <details className="border-t border-border pt-3">
          <summary className="cursor-pointer font-medium">已处理 · {handled.length} 笔</summary>
          <div className="mt-3 space-y-3"><QuotaReviews rows={handled} /></div>
        </details>}
      </div>
    </DialogContent>
  </Dialog>;
}
