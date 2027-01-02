"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FormError } from "@/components/form-error";
import { Money, Qty } from "@/components/money";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { notifySaved } from "@/lib/notify";
import type { DraftStatementRow } from "@/lib/reconciliation-csv";
import type { InvestmentRecord } from "@/server/records/read";
import { confirmPlatformReconciliation, previewPlatformReconciliation } from "@/server/records/reconciliation-actions";

type Props = { record: InvestmentRecord; platform: string };

export function ReceiptCheck(props: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
    <DialogTrigger asChild><Button size="sm" className="min-h-11 pc:min-h-8">核对回单</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto p-4 pc:max-w-lg pc:p-6" showCloseButton={!busy}>
      <ReceiptForm {...props} busy={busy} setBusy={setBusy} close={() => setOpen(false)} />
    </DialogContent>
  </Dialog>;
}

function ReceiptForm({ record, platform, busy, setBusy, close }: Props & {
  busy: boolean; setBusy: (value: boolean) => void; close: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ row: DraftStatementRow; stamp: string } | null>(null);
  const executionOn = record.applicationOn ?? record.executionOn ?? "";
  const cells = preview?.row.cells;
  const errorPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorPanel.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!preview) {
        const data = new FormData(event.currentTarget);
        const field = (name: string) => String(data.get(name) ?? "");
        const row = { file: 1, line: 2, cells: {
          account: record.platformKey ?? record.account, symbol: record.symbol, executionOn,
          cutoff: field("cutoff"), tDate: field("tDate"), confirmedOn: field("confirmedOn"),
          cash: field("cash"), fee: field("fee"), shares: field("shares"), reference: field("reference"),
        } };
        const result = await previewPlatformReconciliation([row], record.id);
        if (!result.ok) return setError(result.error);
        if (!result.counts.matched) return setError(result.counts.unmatched
          ? "未找到对应原笔，请刷新并检查平台和申购日。" : result.rows[0].message);
        setPreview({ row, stamp: result.stamp });
        return;
      }
      const result = await confirmPlatformReconciliation([preview.row], preview.stamp, record.id);
      if (!result.ok) { setPreview(null); return setError(result.error); }
      close();
      router.refresh();
      notifySaved("原笔实扣与平台份额已确认");
    } catch {
      setError(preview ? "尚未收到结果，请用同一回单重试。" : "暂时无法预览，请重试。");
    } finally { setBusy(false); }
  }

  return <form className="grid min-w-0 gap-4 wrap-anywhere" onSubmit={submit} aria-busy={busy}>
    <DialogHeader className="text-left">
      <DialogTitle>核对平台回单</DialogTitle>
      <DialogDescription>{record.name} · {record.symbol} · {platform}<br />
        {record.executionOn !== executionOn && <>执行日 {record.executionOn} · </>}实际申购日 {executionOn}</DialogDescription>
    </DialogHeader>
    <div className="rounded-xl bg-muted p-3 text-sm">
      原笔{record.debitVerified ? "实扣" : "记账"} <Money value={record.cashDebited} /> · 估算 <Qty value={record.shares} /> 份
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">按平台回单填写。确认后会核实实扣并替换原笔估算份额，只更新本站记录。</p>
    </div>
    <fieldset disabled={busy || !!preview} className={preview ? "hidden" : "grid min-w-0 gap-3 text-sm pc:grid-cols-2 [&_input]:min-h-11"}>
      <label className="grid min-w-0 gap-1">实际扣款（元）<Input name="cash" inputMode="decimal" required defaultValue={record.debitVerified ? record.cashDebited : ""} /></label>
      <label className="grid min-w-0 gap-1">手续费（元）<Input name="fee" inputMode="decimal" required defaultValue={record.feeAmount} /></label>
      <label className="grid min-w-0 gap-1">平台确认份额<Input name="shares" inputMode="decimal" required /></label>
      <label className="grid min-w-0 gap-1">份额确认日期<Input name="confirmedOn" type="date" required /></label>
      <label className="grid min-w-0 gap-1">申购归属日（T 日）<Input name="tDate" type="date" required defaultValue={record.tDate ?? ""} /></label>
      <label className="grid min-w-0 gap-1">受理时段
        <select name="cutoff" required defaultValue={record.cutoffPeriod ?? ""} className="min-h-11 rounded-lg border border-input bg-card px-2">
          <option value="">请选择</option><option value="before_15">15:00 前</option><option value="after_15">15:00 起</option>
        </select>
      </label>
      <label className="grid min-w-0 gap-1 pc:col-span-2">平台流水号（选填）<Input name="reference" maxLength={120} /></label>
    </fieldset>
    {cells && <div role="status" className="space-y-1 text-sm">
      <p className="font-semibold">唯一匹配原笔 · 实扣 {cells.cash} 元，手续费 {cells.fee} 元，确认 {cells.shares} 份</p>
      <p>受理时段 {cells.cutoff === "before_15" ? "15:00 前" : "15:00 起"} · T 日 {cells.tDate}</p>
      <p>份额确认日期 {cells.confirmedOn}</p>
      {cells.reference && <p>平台流水号 {cells.reference}</p>}
    </div>}
    {error && <div ref={errorPanel} className="scroll-my-4"><FormError error={error} /></div>}
    <DialogFooter className="[&_button]:min-h-11">
      <Button type="button" variant="outline" disabled={busy} onClick={close}>取消</Button>
      {preview && <Button type="button" variant="outline" disabled={busy} onClick={() => { setPreview(null); setError(null); }}>返回修改</Button>}
      <Button type="submit" disabled={busy}>{preview ? "确认更新原笔" : "预览回单"}</Button>
    </DialogFooter>
  </form>;
}
