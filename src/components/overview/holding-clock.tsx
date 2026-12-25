"use client";

import { useEffect, useState } from "react";
import { CalendarDays, PencilLine } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/form-error";
import { beijingTodayISO } from "@/lib/format";
import { holdingDuration } from "@/lib/holding-duration";
import { notifySaved } from "@/lib/notify";
import { saveHoldingStart } from "@/server/overview/holding-start-action";

export function HoldingClock({ ledger, custom, today }: { ledger: string | null; custom: string | null; today: string }) {
  const [day, setDay] = useState(today);
  const start = custom ?? ledger;
  const duration = start ? holdingDuration(start, day) : null;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      clearTimeout(timer);
      const now = new Date();
      setDay(beijingTodayISO(now));
      timer = setTimeout(tick, 86400000 - ((now.getTime() + 8 * 3600000) % 86400000) + 100);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  async function save(value: string | null) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await saveHoldingStart(value);
      if (!result.ok) return setError(result.error);
      setOpen(false);
      notifySaved(value ? "纳指持有起始日已保存" : "已恢复按账本计算");
    } catch {
      setError("暂时无法保存，请稍后重试。");
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) {
          setDraft(start ?? "");
          setError(null);
        }
        setOpen(next);
      }}
    >
      <DialogTrigger className="holding-clock" aria-label="调整纳指持有起始日">
        <span className="flex items-center justify-end gap-1.5">
          <CalendarDays size={14} />
          持有纳指
          <PencilLine size={12} />
        </span>
        <strong>{duration?.text ?? "设置起始日"}</strong>
        {start && <span>自 {start} 起</span>}
      </DialogTrigger>
      <DialogContent className="pc:max-w-md" showCloseButton={!pending}>
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft);
          }}
        >
          <DialogHeader className="text-left">
            <DialogTitle>纳指持有起始日</DialogTitle>
            <DialogDescription>
              按北京时间计算从起始日至今的自然时长，包含中途空仓的时间。修改只影响此处显示。
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-muted p-4 text-sm">
            <strong>{custom ? "手动校正" : "按账本计算"}</strong>
            <p className="mt-1 text-muted-foreground">
              {ledger ? `账本最早已确认持仓为 ${ledger}` : "尚未找到有日期的已确认纳指持仓"}
              。优先用确认日，缺失时用交易日或记录日。待确认和系统估算的份额不计入。
            </p>
            {duration && (
              <p className="mt-2">
                已过 {duration.total.toLocaleString("zh-CN")} 天 · {start} 至 {day}
              </p>
            )}
          </div>
          <label className="grid gap-2 text-sm font-medium">
            起始日
            <Input
              type="date"
              required
              max={day}
              value={draft}
              disabled={pending}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <FormError error={error} />
          <DialogFooter>
            {custom && (
              <Button className="mr-auto" type="button" variant="link" disabled={pending} onClick={() => save(null)}>
                恢复账本日期
              </Button>
            )}
            <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "保存中…" : "保存日期"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
