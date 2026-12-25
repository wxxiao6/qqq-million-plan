import { ChevronDown } from "lucide-react";
import { Money } from "@/components/money";
import { formatWeight } from "@/components/holdings/holding-visuals";
import type { AllocationEntry } from "@/lib/holding-allocation";

const hues = {
  盈利: ["var(--gain)", "#e67762", "#f4ae84", "#f9d6c4"],
  亏损: ["var(--loss)", "#39ab94", "#88cfb9", "#c5e8de"],
};

export function PnlBreakdown({ label, entries, total, onChoose }: {
  label: keyof typeof hues; entries: AllocationEntry[]; total: number; onChoose: (symbol: string) => void;
}) {
  const colors = hues[label];
  const leading = entries.slice(0, 3);
  const rest = entries.slice(3);
  const otherShare = rest.reduce((sum, item) => sum + item.share, 0);
  const slices = rest.length ? [...leading, { key: "other", label: `其他 ${rest.length} 只`, share: otherShare }] : leading;

  function fund(entry: AllocationEntry, i: number) {
    return <li key={entry.key}>
      <button type="button" onClick={() => onChoose(entry.key)} title={entry.label}
        aria-label={`筛选${entry.label} ${entry.key}，占总${label} ${formatWeight(entry.share)}`}
        className="grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 rounded-lg px-1.5 py-1.5 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
        <span className="size-2 rounded-full" style={{ backgroundColor: colors[i] }} />
        <span className="text-[13px] leading-snug font-medium text-balance wrap-anywhere">{entry.label}</span>
        <strong className="text-right text-[13px] font-semibold tabular-nums">{formatWeight(entry.share)}</strong>
        <span className="col-start-2 flex flex-wrap justify-between gap-x-2 text-muted-foreground col-span-2">
          <span>{entry.key}</span><Money value={entry.amount} signed />
        </span>
      </button>
    </li>;
  }

  return <section aria-label={`${label}占比`} className="grid min-w-0 grid-cols-[34%_minmax(0,1fr)] items-center gap-x-3 py-3">
    <div className="relative mx-auto w-full max-w-40">
      <svg viewBox="0 0 120 120" role="img" aria-label={`${label}占比，按基金分组`} className="block w-full">
        {slices.map((slice, index) => {
          const start = slices.slice(0, index).reduce((sum, entry) => sum + entry.share, 0);
          return <circle key={slice.key} cx="60" cy="60" r="51" fill="none" stroke={colors[index]} strokeWidth="12" pathLength="100"
            strokeDasharray={`${slice.share * 100} ${Math.max(0, 100 - slice.share * 100)}`} strokeDashoffset={-start * 100} transform="rotate(-90 60 60)">
            <title>{`${slice.label} · ${formatWeight(slice.share)}`}</title>
          </circle>;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-[14%] text-center">
        <span className="text-xs text-muted-foreground">总{label}</span>
        <Money className="max-w-full break-all text-sm font-semibold tracking-tight" value={total} signed />
        <span className="text-[11px] text-muted-foreground">{entries.length} 只基金</span>
      </div>
    </div>
    <div className="min-w-0">
      <ul aria-label={`${label}明细`} className="divide-y divide-border/70">{leading.map(fund)}</ul>
      {rest.length > 0 && <details className="group mt-1 border-0">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg bg-muted/70 px-1.5 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span className="size-2 rounded-full" style={{ backgroundColor: colors[3] }} />其他 {rest.length} 只
          <ChevronDown className="size-3.5 group-open:rotate-180" aria-hidden />
          <span className="ml-auto font-medium tabular-nums">{formatWeight(otherShare)}</span>
        </summary>
        <ul className="max-h-60 divide-y divide-border/70 overflow-y-auto">{rest.map(entry => fund(entry, 3))}</ul>
      </details>}
    </div>
  </section>;
}
