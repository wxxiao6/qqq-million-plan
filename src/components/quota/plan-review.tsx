import type { ReviewRow } from "@/lib/plan-review";

export function ReviewBadge({ row }: { row: ReviewRow }) {
  if (row.reason === "今日额度未核实") return null;
  return <span className="review-badge" data-state={row.state}>{row.reason}</span>;
}
