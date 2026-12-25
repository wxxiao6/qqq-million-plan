import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OverviewAttention } from './overview-attention';
import { OverviewRhythm } from './overview-rhythm';
import { buildInvestmentOverview } from '@/server/overview/model';
import type { ComponentProps } from 'react';
vi.mock('@/components/amount-visibility',()=>({useAmountVisibility:()=>true}));
vi.mock('next/navigation',()=>({useRouter:()=>({refresh(){}})}));
vi.mock('@/server/dca/actions',()=>({resolveQuotaReviewAction:vi.fn()}));

it('shows the recorded 680 with no remaining plan dates and an actionable same-day exception without a next-period warning',()=>{
  const dca = {planCount:15,activeCount:15,todayPeriods:0,todayPlanned:0,todayRecorded:680,weekPlanned:0,weekPeriods:0,monthProjected:680,monthRecorded:680,monthPlanned:0,todayPlatformCount:0} as ReturnType<typeof buildInvestmentOverview>['dca'];
  const html=renderToStaticMarkup(<OverviewRhythm dca={dca} today="2026-11-30" assessments={[]} impacts={[]}/>);
  expect(html).toContain('今日已投金额');
  expect(html).toContain('¥680.00');
  expect(html.indexOf('¥680.00')).toBeLessThan(html.indexOf('近期定投'));
  expect(html).not.toContain('今日待记账');
  const attention=renderToStaticMarkup(<OverviewAttention portfolio={{pendingCount:0} as ComponentProps<typeof OverviewAttention>['portfolio']} reviews={[
    {planId:11,symbol:'000834',name:'大成纳斯达克100 A',channel:'direct',date:'2026-11-30',cap:50,planned:100,outcome:'pending',cash:50,recordId:418,version:'fixture'}]}/>);
  for (const text of ['今日注意事项','待核对 1','aria-haspopup="dialog"']) expect(attention).toContain(text);
  for (const text of ['¥100.00','¥50.00','实际扣款','标记未扣款']) expect(attention).not.toContain(text);
});

it('keeps a compact history trigger after the last review is resolved',()=>{
  const portfolio={pendingCount:0} as ComponentProps<typeof OverviewAttention>['portfolio'];
  const html=renderToStaticMarkup(<OverviewAttention portfolio={portfolio} reviews={[
    {planId:14,symbol:'019441',name:'万家 A',channel:'direct',date:'2026-12-11',cap:5,planned:100,outcome:'debited',cash:5,recordId:1,version:'fixture'}]}/>);
  expect(html).toContain('已处理 1');
  expect(html).not.toMatch(/待核对|原计划|万家 A/);
  expect(renderToStaticMarkup(<OverviewAttention portfolio={portfolio} />)).toBe('');
});
