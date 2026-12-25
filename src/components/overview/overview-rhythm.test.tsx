import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { assessQuotaImpacts, quotaInstallment, type DatedQuotaRule } from "@/lib/quota-impact";
import { OverviewRhythm } from "./overview-rhythm";

const today = "2026-11-25";
const dca = { planCount: 2, activeCount: 2, todayPeriods: 2, todayPlanned: 130, todayRecorded: 0,
  todayPlatformCount: 1, weekPlanned: 0, weekPeriods: 0, monthProjected: 130, monthRecorded: 0, monthPlanned: 130 };
const daily: DatedQuotaRule = { kind: "daily", state: "limited", limit: 100, effectiveOn: today,
  sourceUrl: "https://example.test/rule", locator: null, pool: "shared", currency: "CNY" };
function plan(id: number, date = today) {
  return quotaInstallment({ id, name: `基金${id}`, symbol: String(id), channelKind: "agency", account: "jd" }, { date, amount: 65 });
}
function render(installments: ReturnType<typeof plan>[], rule = daily) {
  const rules = Object.fromEntries(installments.map(p => [`${p.symbol}:agency`, [rule]]));
  const { impacts, assessments } = assessQuotaImpacts({ today, rules, installments });
  return renderToStaticMarkup(<OverviewRhythm {...{ today, dca, impacts, assessments }} />);
}

it('distinguishes a normal installment from a future installment with no applicable evidence', () => {
  const html = render([plan(8), plan(2, '2026-11-26')]);
  expect(html).toContain('计划在限额内');
  expect(html).toContain('待执行日核验');
  expect(html).toContain('2026-11-26');
  expect(render([plan(1)], { ...daily, limit: null, state: 'open' })).toContain('开放 · 上限未披露');
  expect(render([plan(1)], { ...daily, currency: 'USD' })).toContain('额度币种待核对');
});
it('shows shared excess at group level, preserves privacy, and signals additional affected plans', () => {
  const html = render([plan(4), plan(2), plan(1), plan(3)]);
  expect(html).toContain('4 项计划共用同日额度，合计');
  expect(html).not.toContain('本期预计超限');
  expect(html).toContain('含 1 项暂停或预计超限');
  expect(html).toContain('金额已隐藏');
  expect(html).not.toMatch(/¥(?:65|160|260)\.00/);
});
it('does not describe a suspension as a zero limit or an excess', () => {
  const html = render([plan(1)], { ...daily, state: 'paused', limit: 0 });
  expect(html).toContain('暂停申购');
  expect(html).not.toMatch(/¥0\.00|预计超出|本期预计超限/);
});
