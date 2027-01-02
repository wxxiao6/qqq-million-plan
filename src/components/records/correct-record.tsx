"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notifySaved } from "@/lib/notify";
import { correctDcaExecutionAction } from "@/server/dca/actions";

type CorrectionInput = Pick<Parameters<typeof correctDcaExecutionAction>[0], "cashDebited" | "feeAmount"> & { positionId: number };

export function CorrectRecord({ record, estimated }: { record: CorrectionInput; estimated?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<"keep" | "failed" | "cancelled">("keep");

  return <Dialog open={open} onOpenChange={(next) => {
    if (busy) return;
    setOpen(next);
    if (next) { setError(null); setOutcome("keep"); }
  }}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" className="min-h-11 pc:min-h-8">修正记录</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto pc:max-w-md">
      <form className="grid min-w-0 gap-4" aria-busy={busy} onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        const data = new FormData(event.currentTarget);
        try {
          const result = await correctDcaExecutionAction({
            id: record.positionId,
            cashDebited: Number(data.get("cashDebited")),
            feeAmount: Number(data.get("feeAmount")),
            outcome,
          });
          if (!result.ok) { setError(result.error); return; }
          setOpen(false);
          router.refresh();
          notifySaved("申购记录已更新");
        } catch {
          setError("暂时无法保存，填写的内容已保留，请重试。");
        } finally {
          setBusy(false);
        }
      }}>
        <DialogHeader className="text-left">
          <DialogTitle>修正记账记录</DialogTitle>
          <DialogDescription>{estimated ? "按实扣修正后，本站会按原净值重新估算份额。请另用「核对回单」确认平台份额。" : "按购买渠道的实际情况调整金额，或标记本次未成功。"}</DialogDescription>
        </DialogHeader>
        <FormError error={error} />
        <fieldset disabled={busy} className="grid min-w-0 gap-3 pc:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-cash`}>实际扣款金额</Label>
            <Input id={`${id}-cash`} name="cashDebited" type="number" min="0.01" step="0.01" defaultValue={record.cashDebited} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-fee`}>手续费</Label>
            <Input id={`${id}-fee`} name="feeAmount" type="number" min="0" step="0.01" defaultValue={record.feeAmount} required />
          </div>
          <div className="col-span-full grid min-w-0 gap-2">
            <Label htmlFor={`${id}-outcome`}>记录状态</Label>
            <select id={`${id}-outcome`} className="h-10 min-w-0 rounded-lg border border-border bg-card px-3 text-sm" value={outcome} onChange={(event) => setOutcome(event.target.value as typeof outcome)}>
              <option value="keep">按平台实扣修正原记录</option>
              <option value="failed">申购失败</option>
              <option value="cancelled">已撤单</option>
            </select>
          </div>
        </fieldset>
        <p className="text-xs text-muted-foreground">标记失败或撤单会从累计记账金额和持仓中扣除该笔记录。</p>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>取消</Button>
          <Button type="submit" disabled={busy}>保存修正</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
