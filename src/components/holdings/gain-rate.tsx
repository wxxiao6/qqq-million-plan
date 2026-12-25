import { decimal } from "@/lib/decimal";

export function GainRate({ rate }: { rate: number | null }) {
  if (rate == null) return <span aria-label="收益率不可用">—</span>;
  return <span className={rate > 0 ? "text-gain" : rate < 0 ? "text-loss" : undefined}>
    {rate > 0 ? "+" : ""}{decimal(rate).times(100).toFixed(2)}%
  </span>;
}
