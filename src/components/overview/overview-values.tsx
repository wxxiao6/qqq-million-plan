"use client";

import { useAmountVisibility } from "@/components/amount-visibility";
import { Dash, Money } from "@/components/money";
import { formatPercent } from "@/lib/format";

function HiddenAmount() {
  return <span className="font-mono" aria-label="金额已隐藏">••••</span>;
}

export function OverviewMoney({ value, signed }: { value: number | null; signed?: boolean }) {
  const visible = useAmountVisibility();
  return visible ? <Money value={value} signed={signed} /> : <HiddenAmount />;
}

export function OverviewGainRate({ value }: { value: number | null }) {
  const visible = useAmountVisibility();
  if (!visible) return <HiddenAmount />;
  if (value == null) return <Dash />;
  return <span className={value > 0 ? "font-mono text-gain" : value < 0 ? "font-mono text-loss" : "font-mono"}>
    {formatPercent(value * 100, true)}
  </span>;
}
