import Link from "@/components/site-navigation";
import { planLinks } from "@/lib/plan-review";
import type { QuotaPeriod } from "@/lib/plan-quota-preview";
import { DcaAmount } from "./dca-amount";

export function PlanQuotaPreview({ periods, editing = false }: { periods: QuotaPeriod[]; editing?: boolean }) {
  if (!periods.length) return null;
  const plan = periods[0].item;
  return <section aria-label="逐期额度检查" aria-live="polite" className="space-y-2 text-xs leading-relaxed [overflow-wrap:anywhere]">
    {periods.map(({ item, rule, total, recorded, balance }, index) => {
      const sameDay = periods[index + 1]?.item.quotaDate === item.quotaDate;
      const affected = index === periods.length - 1;
      const label = editing ? "调整首个受影响期" : "暂停首个受影响期";
      const heading = index ? label : periods.length === 1 ? `下一期待执行 · ${label}` : "下一期待执行";
      return <div key={item.date} className="space-y-1 rounded-xl border border-border bg-muted/25 px-3 py-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <strong>{heading}</strong><span>本期计划 <DcaAmount value={item.amount} /></span>
        </div>
        <p className="flex flex-wrap gap-x-3"><span>执行日 <time>{item.date}</time></span>
          <span>申购归属日 T <time className="inline-block">{item.quotaDate}</time></span></p>
        {!editing && affected && <p>按原计划展示。届时若仍暂停，本站不自动记账。</p>}
        {sameDay ? <p className="text-muted-foreground">与下期共用同一 T 日额度，合并核对。</p> : <>
          <p>同日共用合计 {total == null ? "待核实" : <DcaAmount value={total} />}
            {recorded != null && recorded > 0 && <>（含已记账 <DcaAmount value={recorded} />）</>}</p>
          {!rule ? <p className="text-limit">该期适用额度待核实，无法计算差额。</p> : <>
            <p className={rule.state === "paused" || (balance != null && balance < 0) ? "font-semibold text-destructive" : "font-medium"}>
              {rule.state === "paused" ? "暂停申购，请核对平台受理情况" : rule.limit == null ? "已核实开放，上限未披露，差额待核实" :
                <>公开上限 <DcaAmount value={rule.limit} /> · {balance == null ? "占用待核实，差额未知" :
                  balance < 0 ? <>超出 <DcaAmount value={-balance} /></> :
                  balance === 0 ? "恰好达到上限，未超限" : <>未超限，差额 <DcaAmount value={balance} /></>}</>}
            </p>
            <a href={rule.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-primary underline underline-offset-2">
              {rule.kind === "announced" ? "公告生效" : "当日核验"} {rule.effectiveOn} · 查看依据 ↗
            </a>
          </>}
        </>}
      </div>;
    })}
    <p className="text-muted-foreground">按同一 T 日的待执行计划和已记账申购合计。记账不代表实扣，请到{plan.platform.label}核对定投设置和回单。</p>
    <Link className="inline-flex min-h-10 items-center text-primary underline underline-offset-2" href={planLinks(plan).records}>查看本站记录，核对平台回单 ↗</Link>
  </section>;
}
