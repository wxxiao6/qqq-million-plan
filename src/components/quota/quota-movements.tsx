import Link from "@/components/site-navigation";
import { ArrowRightLeft, ChevronDown } from 'lucide-react';
import type { readQuotaChanges } from '@/server/funds/quota-changes';
import type { QuotaRuleIndex } from '@/lib/quota-impact';
import { QuotaRuleBasis } from './quota-impact-details';

export function QuotaMovements({ changes, rules, today, names }: {
  changes: Awaited<ReturnType<typeof readQuotaChanges>> | null;
  rules: QuotaRuleIndex; today: string; names: Map<string, string>;
}) {
  const future = Object.entries(rules).flatMap(([key, rules]) => rules.filter(r => r.kind === 'announced' && r.effectiveOn > today)
    .map(rule => ({ code: key.split(':')[0], channel: key.split(':')[1], rule }))).sort((a,b) => a.rule.effectiveOn.localeCompare(b.rule.effectiveOn));
  function fund(code: string, channel: string) {
    return <Link className="font-medium hover:text-primary" href={`/quota?type=all&q=${code}&channel=${channel}&usdChannel=${channel}#quota-results`}>{names.get(code) ?? code} · {channel === 'direct' ? '直销' : '代销'} ↗</Link>;
  }
  return <details className="workspace-panel group movements">
    <summary className="flex list-none items-center gap-3 text-sm">
      <ArrowRightLeft className="size-4 text-primary" aria-hidden /><strong>额度变动</strong>
      <span className="text-muted-foreground">{changes === null ? '暂时无法对比历史额度' : changes.length ? `今日发现 ${changes.length} 个渠道变化` : '暂无可确认的变化'} · {future.length} 条待生效公告</span>
      <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden />
    </summary>
    <div className="mt-3 max-h-72 space-y-3 overflow-y-auto border-t border-border pt-3 text-sm">
      <p className="text-xs text-muted-foreground">全部场外基金 · 今日核验结果与过去 7 天最近一次同份额、同币种、同渠道的有效记录对比。缺少任一记录时不判断变化。</p>
      {changes?.map(item => <div className="flex flex-wrap justify-between gap-3" key={`${item.code}:${item.channel}`}>{fund(item.code,item.channel)}
        <span className="flex gap-3"><a className="text-muted-foreground underline" target="_blank" rel="noreferrer" href={item.source}>{item.day} {item.before}</a> → <a className="text-primary underline" target="_blank" rel="noreferrer" href={item.currentSource}>今日 {item.after}</a></span></div>)}
      {future.map(({code,channel,rule}) => <div className="flex flex-wrap justify-between gap-3" key={`${code}:${channel}:${rule.effectiveOn}`}>{fund(code,channel)}<QuotaRuleBasis rule={rule} /></div>)}
    </div>
  </details>;
}
