import type { ReviewRow } from "@/lib/plan-review";

export function ReviewBadge({ row }: { row: ReviewRow }) {
  return <span className="review-badge" data-state={row.state}>{row.reason}</span>;
}
