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
  const dca = {planCount:15,activeCount:15,todayPeriods:0,todayPlanned:0,todayRecorded:680,weekPlanned:0,weekPeriods:0,monthProjected:680} as ReturnType<typeof buildInvestmentOverview>['dca'];
  const html=renderToStaticMarkup(<OverviewRhythm dca={dca}/>);
  expect(html).toContain('今日已投金额');
  expect(html).toContain('¥680.00');
  expect(html.indexOf('¥680.00')).toBeLessThan(html.indexOf('未来七天安排'));
  expect(html).not.toContain('今日待记账');
  const attention=renderToStaticMarkup(<OverviewAttention portfolio={{pendingCount:0} as ComponentProps<typeof OverviewAttention>['portfolio']} reviews={[
    {planId:11,symbol:'000834',name:'大成纳斯达克100 A',channel:'direct',date:'2026-11-30',cap:50,planned:100,outcome:'pending',cash:50,recordId:418,version:'fixture'}]}/>);
  for (const text of ['今日注意事项','待核对','¥100.00','¥50.00','实际扣款','标记未扣款']) expect(attention).toContain(text);
});
