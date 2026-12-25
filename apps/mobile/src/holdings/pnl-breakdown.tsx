import { ChevronDown } from "lucide-react";
import { Money } from "@/components/money";
import { formatWeight } from "@/components/holdings/holding-visuals";
import type { AllocationEntry } from "@/lib/holding-allocation";

export function MobilePnlBreakdown({ label, entries, total, onChoose }: {
  label: "盈利" | "亏损"; entries: AllocationEntry[]; total: number; onChoose: (symbol: string) => void;
}) {
  function fund(entry: AllocationEntry) {
    return <li key={entry.key}>
      <button type="button" className="pnl-fund" onClick={() => onChoose(entry.key)} aria-label={`筛选${entry.label} ${entry.key}，占总${label} ${formatWeight(entry.share)}`}>
        <span className="font-medium leading-snug text-balance">{entry.label}</span><Money value={entry.amount} signed />
        <span className="flex items-center gap-2 text-xs text-muted-foreground">{entry.key}
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden><span className={`block h-full rounded-full ${label === "盈利" ? "bg-gain" : "bg-loss"}`} style={{ width: `${entry.share * 100}%` }} /></span>
        </span><span className="text-xs font-medium">{formatWeight(entry.share)}</span>
      </button>
    </li>;
  }
  return <section className="pnl-section" aria-label={`${label}占比`}>
    <header><h3>总{label} <span>{entries.length} 只</span></h3><Money value={total} signed /></header>
    <ul aria-label={`${label}明细`}>{entries.slice(0, 2).map(fund)}</ul>
    {entries.length > 2 && <details><summary>其余 {entries.length - 2} 只{label}基金 <ChevronDown size={14} aria-hidden /></summary>
      <ul>{entries.slice(2).map(fund)}</ul></details>}
  </section>;
}
