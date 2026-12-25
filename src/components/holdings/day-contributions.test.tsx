import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { HoldingGroup } from '@/lib/holdings-dashboard';
import { DayContributions } from './day-contributions';

const state = vi.hoisted(() => ({ visible: true }));
vi.mock('@/components/amount-visibility', () => ({ useAmountVisibility: () => state.visible }));
const group = (name: string, today: number | null, incomeDate: string) => ({ name, symbol: name, today, incomeDate, settledCount: 1,
  marketValue: 2000, cost: 2000, pendingCash: 0, pendingCount: 0, unvaluedCount: 0 } as HoldingGroup);

it('ranks only comparable funds, shows the same total as the portfolio and hides all values in private mode', () => {
  const groups = [group('A类', 15, '2026-12-15'), group('B类', -80, '2026-12-15'), group('旧净值', 900, '2026-12-13')];
  const render = () => renderToStaticMarkup(<DayContributions groups={groups} onChoose={() => {}} />);
  const html = render();
  expect(html).toContain('-¥65.00');
  expect(html.indexOf('B类')).toBeLessThan(html.indexOf('A类'));
  expect(html).not.toContain('旧净值');
  expect(html).toContain('另有 1 只基金');
  state.visible = false;
  expect(render()).not.toMatch(/¥|A类|B类/);
});
