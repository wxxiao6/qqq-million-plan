"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CorrectRecord } from "@/components/records/correct-record";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { notifySaved } from "@/lib/notify";
import type { DcaFeeDetail } from "@/server/dca";
import { resolveQuotaReviewAction } from "@/server/dca/actions";
import type { QuotaReview } from "@/server/dca/quota-review";
import { DcaAmount } from "./dca-amount";

// A limit can arrive before booking. In that case there is no position to correct.
function ReviewAction({ row }: { row: QuotaReview }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function submit(cash: number | null) {
    if (busy) return;
    setError("");
    start(async () => {
      try {
        const { planId, date, recordId, version } = row;
        const result = await resolveQuotaReviewAction({ planId, date, recordId, version, cash });
        if (!result.ok) return setError(result.error);
        setOpen(false);
        router.refresh();
        notifySaved(cash === null ? "已标记未扣款" : "已确认实际扣款");
      } catch { setError("暂时无法保存，请刷新后重试。"); }
    });
  }
  const hasRecord = row.recordId !== null;
  const label = hasRecord ? "标记未扣款" : "核对本期扣款";
  return <Dialog open={open} onOpenChange={next => { if (!busy) { setOpen(next); setError(""); } }}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm">{label}</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto pc:max-w-md">
      <DialogHeader>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>{row.symbol} · 执行日 {row.date}。{hasRecord
          ? "请确认平台本期没有扣款。标记后将从累计记账和持仓中移除本笔金额，后续计划不变。"
          : "请以平台回单为准。没有扣款时直接选择「标记未扣款」。"}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4" onSubmit={event => {
        event.preventDefault();
        submit(hasRecord ? null : Number(new FormData(event.currentTarget).get("cash")));
      }}>
        {!hasRecord && <label className="grid gap-2 text-sm">实际扣款（元）
          <Input name="cash" type="number" inputMode="decimal" min="0.01" step="0.01" required disabled={busy} />
        </label>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          {hasRecord ? <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
            : <Button type="button" variant="outline" disabled={busy} onClick={() => submit(null)}>标记未扣款</Button>}
          <Button type="submit" disabled={busy}>{hasRecord ? "确认未扣款" : "确认实际扣款"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function QuotaReviews({ rows, records }: { rows: QuotaReview[]; records: DcaFeeDetail[] }) {
  const byId = new Map(records.map(record => [record.positionId, record]));
  return <section aria-label="扣款待核对">
    <h3 className="text-sm font-semibold">扣款待核对 · {rows.length} 期</h3>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">实扣以平台回单为准。{rows.some(row => row.recordId !== null) && "金额有误请先修正记录，再确认份额。"}</p>
    <ul className="divide-y divide-border">
      {rows.map(row => {
        const record = row.recordId === null ? undefined : byId.get(row.recordId);
        if (row.recordId !== null && (!record || record.planId !== row.planId || record.executionOn !== row.date ||
            record.status === "failed" || record.status === "cancelled")) {
          return <li key={row.date} className="py-3 text-sm">执行日 {row.date} · 记录已变化，请刷新后核对。</li>;
        }
        return <li key={`${row.date}:${row.recordId}:${row.version}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="grid gap-1 text-xs leading-5 text-muted-foreground">
            <p className="text-sm font-medium text-foreground">执行日 {row.date} · {record
              ? <>{record.status === "pending" ? "在途" : "已入账"} <DcaAmount value={record.cashDebited} /></>
              : "尚未记账"}</p>
            <p>原计划 <DcaAmount value={row.planned} /> · 当期限额 <DcaAmount value={row.cap} /></p>
            <p>申购归属日 {row.tDate ?? "待补充"}{record && <> · 手续费 <DcaAmount value={record.feeAmount} /></>}</p>
          </div>
          <div className="flex flex-wrap gap-2 [&>button]:min-h-10 pc:[&>button]:min-h-8">
            {record && <CorrectRecord record={record} />}
            <ReviewAction row={row} />
            {record?.status === "pending" && <ResolvePendingForm id={record.positionId}
              executionOn={record.applicationOn ?? record.executionOn} cutoffPeriod={record.cutoffPeriod} />}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
