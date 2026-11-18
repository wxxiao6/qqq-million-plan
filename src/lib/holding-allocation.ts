import { decimal, sumMoney } from "./decimal";
import { HOLDING_FUND_LABELS } from "./fund-category";
import type { HoldingGroup } from "./holdings-dashboard";
import { purchasePlatform } from "./purchase-platform";

export type AllocationDimension = "fund" | "platform" | "category";
export type AllocationEntry = { key: string; label: string; amount: number; share: number };

/** Use the same filtered, settled lots as the holdings list; in-flight cash is never a slice. */
export function holdingAllocation(groups: HoldingGroup[], dimension: AllocationDimension,
  managers: Record<string, string>, platformNames: Record<string, string> = {}) {
  const buckets = new Map<string, { label: string; amounts: number[] }>();
  let unvaluedCount = 0;
  let pendingCount = 0;
  const pendingAmounts: number[] = [];
  for (const group of groups) {
    for (const position of group.positions) {
      if (position.status === "pending") {
        pendingCount++;
        pendingAmounts.push(position.cashDebited);
        continue;
      }
      if (position.status !== "settled") continue;
      const amount = position.marketValue;
      if (amount == null || !Number.isFinite(amount) || amount < 0) { unvaluedCount++; continue; }
      if (amount === 0) continue;
      const { key, label } = dimension === "platform" ? purchasePlatform(position, managers, platformNames) :
        dimension === "category" ? { key: group.category, label: HOLDING_FUND_LABELS[group.category] } :
          { key: group.symbol, label: group.name };
      const bucket = buckets.get(key) ?? { label, amounts: [] };
      bucket.amounts.push(amount);
      buckets.set(key, bucket);
    }
  }
  const amounts = [...buckets].map(([key, bucket]) => ({ key, label: bucket.label, amount: sumMoney(bucket.amounts) }));
  const total = sumMoney(amounts.map(({ amount }) => amount));
  const entries: AllocationEntry[] = amounts.map((entry) => ({ ...entry, share: total > 0 ? decimal(entry.amount).div(total).toNumber() : 0 }))
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key));
  const primary = entries.length > 6 ? entries.slice(0, 5) : entries;
  const remaining = entries.length > 6 ? entries.slice(5) : [];
  const remainder = sumMoney(remaining.map(({ amount }) => amount));
  const slices: AllocationEntry[] = remaining.length ? [...primary, {
    key: "__remaining__", label: `其他 ${remaining.length} 项`, amount: remainder, share: decimal(remainder).div(total).toNumber(),
  }] : primary;
  return { entries, slices, remaining, total, unvaluedCount, pendingCount, pendingCash: sumMoney(pendingAmounts) };
}
