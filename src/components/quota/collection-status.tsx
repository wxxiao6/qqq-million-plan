import { CircleCheck, Clock3, TriangleAlert } from "lucide-react";
import { formatBeijingDateTime } from "@/lib/format";
import type { QuotaDailyStatus } from "@/server/jobs/quota-status";

const labels = {
  scheduled: "今日额度待更新", collecting: "今日额度采集中", collected: "采集完成，等待上传",
  uploaded: "今日额度已更新", partial: "今日额度仅部分更新", failed: "今日额度采集失败", missing: "尚未收到今日额度",
};

export function CollectionStatus({ status, noCurrentRules = false, compact = false }: { compact?: boolean; status: QuotaDailyStatus; noCurrentRules?: boolean }) {
  const { state, accepted, expected, receivedAt, marketClosed, overdue } = status;
  const displayAccepted = status.otcAccepted ?? accepted;
  const displayExpected = status.otcExpected ?? expected;
  const otcComplete = displayExpected > 0 && displayAccepted >= displayExpected;
  const fundExpected = status.otcFundExpected ?? 0;
  const fundCovered = status.otcFundCovered ?? (otcComplete ? fundExpected : 0);
  const coverageComplete = fundExpected > 0 ? fundCovered >= fundExpected : otcComplete;
  const coverageCompleteGap = state === "partial" && coverageComplete;
  // A market closure wins over the collection state, including stale data
  // left by an earlier successful upload.
  const closed = marketClosed;
  const delayed = state === "collected" && overdue;
  const unusable = noCurrentRules && !marketClosed && accepted > 0;
  const warning = !closed && (unusable || delayed || state === "failed" || state === "missing" || (state === "partial" && !coverageComplete));
  const missingChannels = Math.max(0, displayExpected - displayAccepted);
  const warningNotice = `${state === "partial" ? `还有 ${missingChannels} 个渠道未收到数据。` : "今日额度数据不完整。"}待核实不代表开放或暂停申购。请稍后刷新，并在扣款前向购买平台核实额度。`;
  const displayState = coverageCompleteGap ? "uploaded" : state;
  const Icon = warning ? TriangleAlert : displayState === "uploaded" ? CircleCheck : Clock3;
  const title = unusable ? "已收到数据，但暂无可核实的场外额度" : closed ? "美股休市，暂无今日额度更新" : delayed ? "额度已采集，尚未收到上传数据" : labels[displayState];
  if (compact) return <details open={warning} className={`quota-update ${warning ? "is-warning" : ""}`}>
    <summary><Icon size={15} aria-hidden /><strong>{title}</strong><span>{displayAccepted}/{displayExpected} 场外渠道</span></summary>
    <p>每日 06:00 采集 · 北京时间{receivedAt ? ` · 最近接收 ${formatBeijingDateTime(receivedAt) ?? "—"}` : ""}</p>
    {warning && <p>{warningNotice}</p>}
  </details>;
  return <section role={warning ? "alert" : "status"} className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${warning ? "border-[#eac78b] bg-[#fff7e6] text-[#76450b]" : "border-border bg-card"}`}>
    <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
    <div className="flex-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><strong>{title}</strong><span className="ml-3">已接收 {displayAccepted}/{displayExpected} 个场外渠道</span></div>
        <p className="text-xs">每日 06:00 采集 · 北京时间{receivedAt ? ` · 最近接收 ${formatBeijingDateTime(receivedAt) ?? "—"}` : ""}</p>
      </div>
      {warning && <p className="mt-1.5 leading-relaxed">{warningNotice}</p>}
    </div>
  </section>;
}
