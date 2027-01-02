import { CircleCheck, Clock3, TriangleAlert } from "lucide-react";
import { formatBeijingDateTime } from "@/lib/format";
import type { QuotaDailyStatus } from "@/server/jobs/quota-status";
import type { QuotaCoverage } from "@/server/pages/quota";

const labels = {
  scheduled: "今日额度待更新", collecting: "今日额度采集中", collected: "采集完成，等待上传",
  failed: "今日额度采集失败", missing: "尚未收到今日额度",
};

function collectionNotice(status: QuotaDailyStatus, coverage: QuotaCoverage | null) {
  const { state, marketClosed, overdue } = status;
  if (marketClosed) return { title: "美股休市，暂无今日额度更新", icon: Clock3 };
  if (state !== "partial" && state !== "uploaded") {
    const delayed = state === "collected" && overdue;
    const warning = delayed || state === "failed" || state === "missing";
    return {
      title: delayed ? "额度已采集，尚未收到上传数据" : labels[state],
      icon: warning ? TriangleAlert : Clock3,
      warning,
    };
  }

  // The receipt covers the entire catalog. Only warn about the filtered shares.
  if (!coverage) return null;
  const { scope, missingCny, missingUsd } = coverage;
  const missing = missingCny + missingUsd;
  if (!missing) return { title: "今日额度已更新", icon: CircleCheck, scope };
  const breakdown = [
    missingCny && `人民币 ${missingCny} 只`,
    missingUsd && `美元 ${missingUsd} 只`,
  ].filter(Boolean).join("、");
  return {
    title: `今日有 ${missing} 只基金份额待核实`, icon: TriangleAlert, scope, warning: true,
    detail: `${breakdown}。待核实不代表开放或暂停申购。`,
  };
}

export function CollectionStatus({ status, coverage, compact = false }: {
  status: QuotaDailyStatus; coverage: QuotaCoverage | null; compact?: boolean;
}) {
  const notice = collectionNotice(status, coverage);
  if (!notice) return null;
  const { title, icon: Icon, warning, scope, detail } = notice;
  const receivedAt = status.receivedAt && formatBeijingDateTime(status.receivedAt);
  const timestamp = receivedAt ? <p className="text-xs">全站最近接收 {receivedAt}（北京时间）</p>
    : status.marketClosed ? <p className="text-xs">全站最近接收时间未知</p> : null;
  if (compact) {
    const className = `quota-update ${warning ? "is-warning" : ""}`;
    const summary = <><Icon size={15} aria-hidden /><strong>{title}</strong>{scope && <span>{scope}</span>}</>;
    if (!detail && !timestamp) return (
      <div role={warning ? "alert" : "status"} className={`${className} flex items-center gap-2 py-3`}>{summary}</div>
    );
    return <details open={warning} className={className}>
      <summary>{summary}</summary>
      {detail && <p>{detail}</p>}
      {timestamp}
    </details>;
  }
  return <section role={warning ? "alert" : "status"} className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${warning ? "border-[#eac78b] bg-[#fff7e6] text-[#76450b]" : "border-border bg-card"}`}>
    <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
    <div className="flex-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><strong>{title}</strong>{scope && <span className="ml-3">{scope}</span>}</div>
        {timestamp}
      </div>
      {detail && <p className="mt-1.5 leading-relaxed">{detail}</p>}
    </div>
  </section>;
}
