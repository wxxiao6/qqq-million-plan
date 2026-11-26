"use client";

import { ArrowUpRight } from "lucide-react";
import { Money } from "@/components/money";
import type { AllocationEntry } from "@/lib/holding-allocation";

const colors = ["var(--copper)", "var(--dynamic-bar)", "var(--cash-bar)", "var(--loss)", "var(--muted-foreground)", "var(--border)"];
const percentage = (share: number) => share > 0 && share < 0.001 ? "<0.1%" : `${(share * 100).toFixed(1)}%`;

export function HoldingAllocationChart({ slices, remaining, total, totalLabel, label, chartLabel, signed, onChoose }: {
  slices: AllocationEntry[]; remaining: AllocationEntry[]; total: number; totalLabel: string;
  label: string; chartLabel: string; signed?: boolean; onChoose: (key: string) => void;
}) {
  return <div className="grid min-w-0 grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)] items-center gap-3">
    <div className="relative mx-auto w-full max-w-48">
      <svg viewBox="0 0 200 200" className="block w-full" role="img" aria-label={chartLabel}>
        {slices.map((slice, index) => {
          const start = slices.slice(0, index).reduce((sum, entry) => sum + entry.share * 100, 0);
          return <circle key={slice.key} cx="100" cy="100" r="78" fill="none" stroke={colors[index]} strokeWidth="23" pathLength="100"
            strokeDasharray={`${slice.share * 100} ${100 - slice.share * 100}`} strokeDashoffset={-start} transform="rotate(-90 100 100)">
            <title>{slice.label}：{percentage(slice.share)}</title>
          </circle>;
        })}
      </svg>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">
        <span className="text-xs text-muted-foreground">{totalLabel}</span>
        <span className="mt-1 max-w-full break-all text-sm font-semibold"><Money value={total} signed={signed} /></span>
      </div>
      <p className="sr-only">{totalLabel} <Money value={total} signed={signed} /></p>
    </div>
    <ul aria-label={label} className="max-h-60 min-w-0 space-y-1 overflow-y-auto overscroll-contain">
      {slices.map((entry, index) => <li key={entry.key}>
        {entry.key === "__remaining__" ? <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper [&::-webkit-details-marker]:hidden">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} />
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{entry.label} · 展开</span>
            <span className="text-xs font-semibold tabular-nums">{percentage(entry.share)}</span>
          </summary>
          <ul className="ml-4 border-l border-border pl-1">
            {remaining.map((small) => <li key={small.key}><button type="button" onClick={() => onChoose(small.key)} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper">
              <span className="min-w-0 flex-1"><span className="block truncate" title={small.label}>{small.label}</span><Money value={small.amount} signed={signed} /></span>
              <span className="tabular-nums">{percentage(small.share)}</span>
            </button></li>)}
          </ul>
        </details> : <button type="button" onClick={() => onChoose(entry.key)} aria-label={`筛选${entry.label}，占比${percentage(entry.share)}`}
          className="group flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-copper">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colors[index] }} />
          <span className="min-w-0 flex-1"><span className="block truncate text-xs" title={entry.label}>{entry.label}</span><span className="mt-0.5 block text-[11px] text-muted-foreground"><Money value={entry.amount} signed={signed} /></span></span>
          <span className="text-xs font-semibold tabular-nums">{percentage(entry.share)}</span><ArrowUpRight className="size-3 shrink-0 text-muted-foreground" aria-hidden />
        </button>}
      </li>)}
    </ul>
  </div>;
}
