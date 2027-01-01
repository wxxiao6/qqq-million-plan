import { ChevronDown } from "lucide-react";
import type { HoldingGroup, summarizeNasdaqHoldings } from "@/lib/holdings-dashboard";

export function HoldingDateNotes({ groups, summary }: {
  groups: HoldingGroup[];
  summary: ReturnType<typeof summarizeNasdaqHoldings>;
}) {
  return <details className="asset-notes group border-0 text-xs leading-relaxed text-muted-foreground">
    <summary className="flex cursor-pointer list-none items-center gap-1 text-primary pc:justify-end">
      估值与收益日期 <ChevronDown size={14} aria-hidden className="pc:group-open:rotate-180" />
    </summary>
    <div className="pc:mt-2 pc:space-y-1 pc:rounded-xl pc:border pc:bg-card pc:px-4 pc:py-3">
      {groups.some(group => group.isQdii) && <p>本页 QDII 基金的单日收益展示日为净值日的下一个工作日（仅跳过周六、周日）。</p>}
      {groups.some(group => !group.isQdii) && <p>非 QDII 基金的单日收益按净值日显示。</p>}
      <p>收益趋势按实际净值日展示。</p>
      {summary.navDates.map(([day, count]) => <p key={day}>净值日 {day} · {count} 只基金</p>)}
      <p>单日收益展示日 {summary.incomeDate ?? "—"} · 已计入 {summary.incomeFundCount} 只基金。</p>
    </div>
  </details>;
}
