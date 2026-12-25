"use client";

import { useId, useState } from "react";
import { Bell, ChevronDown, CircleCheck, CircleMinus, ClipboardCheck, History, X } from "lucide-react";
import { DcaAmount } from "@/components/dca/dca-amount";
import { useQuotaReviewSubmission } from "@/components/dca/quota-reviews";
import { channelLabel } from "@/components/labels";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAmountVisibility } from "@/components/amount-visibility";
import type { QuotaReview } from "@/server/dca/quota-review";

type Reviews = readonly QuotaReview[];

function groupByDate(rows: Reviews) {
  const days = new Map<string, QuotaReview[]>();
  for (const row of rows) {
    const group = days.get(row.date);
    if (group) group.push(row);
    else days.set(row.date, [row]);
  }
  return [...days].sort(([a], [b]) => b.localeCompare(a));
}

function ReviewDate({ date }: { date: string }) {
  const [year, month, day] = date.split("-");
  const weekday = "日一二三四五六"[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return (
    <h3 className="border-r border-border bg-muted/70 px-3 py-3 text-center">
      <time dateTime={date} className="sticky top-3 block">
        <span className="block text-[15px] font-semibold">{Number(month)}月{Number(day)}日</span>
        <span className="mt-1 block text-xs font-normal text-muted-foreground">{year} · 周{weekday}</span>
      </time>
    </h3>
  );
}

function Amounts({ row }: { row: QuotaReview }) {
  return (
    <dl className="ml-auto grid w-max max-w-full min-w-[19rem] grid-cols-[repeat(3,1fr)] gap-4 text-right text-xs text-muted-foreground">
      <div>
        <dt>原计划</dt>
        <dd className="mt-1 text-sm font-medium text-foreground"><DcaAmount value={row.planned} /></dd>
      </div>
      <div>
        <dt>当日上限</dt>
        <dd className="mt-1 text-sm font-medium text-foreground"><DcaAmount value={row.cap} /></dd>
      </div>
      <div className="border-l border-border">
        <dt>当前记账</dt>
        <dd className="mt-1 text-sm">
          {row.cash === null ? "未计入" : <DcaAmount value={row.cash} className="font-semibold text-primary" />}
        </dd>
      </div>
    </dl>
  );
}

function ReviewOutcome({ row }: { row: QuotaReview }) {
  if (row.outcome === "not_debited") {
    return <span className="inline-flex items-center gap-1"><CircleMinus aria-hidden className="size-3.5" />已标记未扣款</span>;
  }
  // The original decision survives later ledger corrections. Never infer a reversal or a zero debit.
  if (row.cash === null) {
    return <span className="inline-flex items-center gap-1"><History aria-hidden className="size-3.5" />曾标记已扣款</span>;
  }
  return <span className="inline-flex items-center gap-1 text-primary"><CircleCheck aria-hidden className="size-3.5" />已核对扣款</span>;
}

function ReviewForm({ row, id, hidden }: { row: QuotaReview; id: string; hidden: boolean }) {
  const { busy, error, submit } = useQuotaReviewSubmission(row);
  const visible = useAmountVisibility();
  return (
    <div id={id} hidden={hidden} className="mt-3 rounded-[10px] bg-muted p-3">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
        event.preventDefault();
        submit(Number(new FormData(event.currentTarget).get("cash")));
      }}>
        <label className="mr-auto flex items-center gap-2 text-sm">
          实际扣款（元）
          <Input key={String(visible)} type="number" name="cash" required min="0.01" step="0.01"
            defaultValue={visible ? row.cash ?? "" : ""} disabled={busy}
            className="h-8 w-32 rounded-[8px] bg-card text-right" />
        </label>
        <Button type="button" variant="outline" size="sm" className="rounded-[8px]" disabled={busy}
          onClick={() => submit(null)}>标记未扣款</Button>
        <Button type="submit" size="sm" className="rounded-[8px]" disabled={busy}>确认实际扣款</Button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}

function ReviewItem({ row }: { row: QuotaReview }) {
  const [editing, setEditing] = useState(false);
  const formId = useId();
  const pending = row.outcome === "pending";
  return (
    <article className="min-w-0 px-4 py-3" aria-label={`${row.date} ${row.name || row.symbol} ${channelLabel(row.channel)}`}>
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-[1_1_15rem]">
          <h4 className="text-sm leading-5 font-semibold [overflow-wrap:anywhere]">{row.name || row.symbol}</h4>
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <span>{row.symbol}</span>
            <span>{channelLabel(row.channel)}</span>
            <span aria-hidden className="h-3 w-px bg-border" />
            {pending ? (
              <button type="button" aria-expanded={editing} aria-controls={formId}
                className="inline-flex items-center gap-1 rounded font-semibold text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setEditing(!editing)}>
                {editing ? "收起核对" : "核对扣款"}
                <ChevronDown aria-hidden className={`size-3.5 ${editing ? "rotate-180" : ""}`} />
              </button>
            ) : <ReviewOutcome row={row} />}
          </div>
        </div>
        <Amounts row={row} />
      </div>
      {pending && <ReviewForm row={row} id={formId} hidden={!editing} />}
    </article>
  );
}

function ReviewDays({ rows, label, hidden }: { rows: Reviews; label: string; hidden: boolean }) {
  if (!rows.length) return null;
  return (
    <div role="region" aria-label={label} hidden={hidden} tabIndex={0}
      className="min-h-0 space-y-3 overflow-y-auto overscroll-contain bg-muted/60 px-5 py-4 outline-none [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
      {groupByDate(rows).map(([date, items]) => (
        <section key={date} className="grid grid-cols-[6.5rem_minmax(0,1fr)] overflow-clip rounded-[12px] border border-border bg-card">
          <ReviewDate date={date} />
          <div className="min-w-0 divide-y divide-border">
            {items.map((row) => <ReviewItem key={`${row.planId}:${row.date}:${row.version}`} row={row} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function ReviewPanel({ title, pending, handled }: { title: string; pending: Reviews; handled: Reviews }) {
  const [history, setHistory] = useState(false);
  const showHistory = pending.length === 0 || (handled.length > 0 && history);
  return (
    <>
      <DialogHeader className="shrink-0 gap-1.5 border-b border-border px-6 py-5 pr-16 text-left">
        <div className="flex items-center gap-3">
          <DialogTitle className="inline-flex items-center gap-2 leading-7">
            <ClipboardCheck aria-hidden className="size-5 text-primary" />{title}
          </DialogTitle>
          {pending.length > 0 && handled.length > 0 ? (
            <div role="group" aria-label="核对状态" className="choice-strip ml-auto">
              <button type="button" aria-pressed={!showHistory} onClick={() => setHistory(false)}>待核对 {pending.length}</button>
              <button type="button" aria-pressed={showHistory} onClick={() => setHistory(true)}>已处理 {handled.length}</button>
            </div>
          ) : (
            <span className={showHistory ? "rounded-md bg-secondary px-2 py-1 text-xs font-medium text-primary" : "rounded-md bg-limit-wash px-2 py-1 text-xs font-medium text-limit"}>
              {showHistory ? `已处理 ${handled.length} 笔` : `待核对 ${pending.length} 笔`}
            </span>
          )}
        </div>
        <DialogDescription className="text-[13px]">
          {showHistory ? "核对结果保留当时的选择。「未计入」表示当前账本没有对应的有效扣款记录。" : "请对照购买平台核对实际扣款，申购结果以平台确认为准。"}
        </DialogDescription>
      </DialogHeader>
      <DialogClose asChild>
        <Button variant="ghost" size="icon-sm" aria-label="关闭限额核对" className="absolute top-5 right-5 rounded-lg text-muted-foreground">
          <X aria-hidden />
        </Button>
      </DialogClose>
      <ReviewDays rows={pending} label="待核对记录" hidden={showHistory} />
      {showHistory && <ReviewDays rows={handled} label="已处理记录" hidden={false} />}
    </>
  );
}

export function QuotaReviewDialog({ rows, title }: { rows: Reviews; title: string }) {
  if (!rows.length) return null;
  const pending = rows.filter((row) => row.outcome === "pending");
  const handled = rows.filter((row) => row.outcome !== "pending");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Bell aria-hidden />{title}
          {pending.length ? <span className="rounded-full bg-limit-wash px-2 text-xs text-limit">待核对 {pending.length}</span>
            : <span className="text-xs text-muted-foreground">已处理 {handled.length}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden p-0 shadow-xl pc:max-w-[min(52rem,calc(100vw-3rem))]">
        <ReviewPanel title={title} pending={pending} handled={handled} />
      </DialogContent>
    </Dialog>
  );
}
