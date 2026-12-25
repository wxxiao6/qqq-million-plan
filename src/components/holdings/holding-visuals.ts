import { decimal } from "@/lib/decimal";
import type { HoldingFundCategory } from "@/lib/fund-category";

// Keep category identity stable when a platform filter changes the order of the slices.
export const categoryColors: Record<HoldingFundCategory, string> = {
  nasdaq: "#007d6d", sp500: "#4570b2", gold: "#b57c1d", fund: "#8264ad",
};

export function formatWeight(share: number) {
  return share > 0 && share < 0.001 ? "<0.1%" : `${decimal(share).times(100).toFixed(1)}%`;
}
