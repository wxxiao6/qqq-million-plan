import { decimal } from "./decimal";

/** The caller supplies the same priced holdings value shown in the overview. */
export function portfolioGoalProgress(marketValue: number | null, goal: number) {
  if (marketValue == null || !Number.isFinite(marketValue)) return null;
  const percent = decimal(marketValue).times(100).div(goal);
  const reached = percent.gte(100);
  const rounded = percent.toDecimalPlaces(2);
  return {
    reached,
    label: !reached && rounded.gte(100) ? "<100%" : `${rounded.toFixed(2)}%`,
    barValue: Math.max(0, Math.min(100, percent.toNumber())),
  };
}
