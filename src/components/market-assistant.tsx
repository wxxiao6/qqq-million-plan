"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/site-navigation";
import { pagePath } from "@/lib/site-path";
import { usePathname } from "next/navigation";
import { ArrowUp, ArrowUpRight, LoaderCircle, Sparkles, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { questionLimit, suggestions, type Answer } from "@/lib/assistant";

type Turn = { question: string; answer?: Answer };

export function MarketAssistant({ inline = false }: { inline?: boolean }) {
  const pathname = pagePath(usePathname());
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const pending = !!turns.length && !turns.at(-1)?.answer;
  const last = turns.at(-1)?.answer;

  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, turns]);

  async function ask(value: string) {
    const question = value.trim();
    if (!question || pending) return;
    const history = turns.slice(-9);
    setDraft("");
    setTurns([...history, { question }]);
    let answer: Answer;
    try {
      const response = await fetch("/api/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, previous: last?.query }), signal: AbortSignal.timeout(30_000),
      });
      answer = await response.json();
      if (typeof answer?.text !== "string") throw new Error("Invalid response");
    } catch {
      answer = { text: "暂时无法连接，请稍后再试。" };
    }
    setTurns([...history, { question, answer }]);
  }

  if (pathname === "/login") return null;
  const trigger = <Dialog.Trigger aria-label="打开纳指小助手" className={inline ? "assistant-inline" : "pointer-events-auto absolute flex h-12 cursor-pointer items-center gap-2 rounded-full bg-(--ink) px-3.5 text-sm font-medium text-white shadow-lg transition hover:bg-primary pc:px-5"}>
      <Sparkles size={20} className="text-[#60e4c4]" aria-hidden /><span className="hidden pc:inline">问小助手</span>
    </Dialog.Trigger>;
  return <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
    {inline && trigger}
    <div className="pointer-events-none fixed top-0 left-0 z-40 flex h-dvh w-screen items-end justify-end p-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pc:p-6">
      {!inline && trigger}
      <Dialog.Content className="pointer-events-auto relative flex h-full max-h-[35rem] w-full max-w-[25rem] flex-col overflow-hidden rounded-2xl border bg-card text-sm shadow-2xl outline-none">
        <header className="flex items-center gap-3 bg-(--ink) p-4 text-white">
          <Sparkles className="text-[#60e4c4]" size={22} aria-hidden />
          <div className="flex-1">
            <Dialog.Title className="text-base font-semibold">纳指小助手</Dialog.Title>
            <Dialog.Description className="mt-0.5 text-xs text-[#bfd0d9]">查询公开数据 · 不提供投资建议</Dialog.Description>
          </div>
          <Dialog.Close aria-label="关闭纳指小助手" className="grid size-9 cursor-pointer place-items-center rounded-full hover:bg-white/10"><X size={19} /></Dialog.Close>
        </header>
        <div ref={log} role="log" aria-label="对话记录" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-background p-4 leading-relaxed">
          {!turns.length && <div className="pt-3">
            <p className="text-lg font-semibold">想了解哪些数据？</p>
            <p className="mt-1 text-muted-foreground">可以问基金申购限额、纳指温度或收盘行情。</p>
          </div>}
          {turns.map(({ question, answer }, index) => <div key={index} className="space-y-3 wrap-anywhere">
            <p className="ml-auto w-fit max-w-[90%] rounded-xl rounded-br-sm bg-primary px-3.5 py-2.5 text-white">{question}</p>
            <div className="w-fit rounded-xl rounded-bl-sm border bg-card px-3.5 py-3">
              {answer ? <>
                {answer.fallback && <p className="mb-1 text-xs text-muted-foreground">基础查询模式</p>}
                <p className="whitespace-pre-line">{answer.text}</p>
                {answer.source && <Link href={answer.source.href} prefetch={false} onClick={() => setOpen(false)} className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline">{answer.source.label}<ArrowUpRight size={15} /></Link>}
              </> : <p className="flex items-center gap-2 text-muted-foreground"><LoaderCircle size={15} className="motion-safe:animate-spin" />正在查询页面数据…</p>}
            </div>
          </div>)}
          {(!turns.length || last?.fallback || last?.query?.kind === "unsupported") && <div className="grid gap-2">
            {suggestions.map(text => <button type="button" key={text} onClick={() => ask(text)} className="flex cursor-pointer items-center justify-between gap-1 rounded-xl border bg-card px-3 py-3 text-left hover:border-primary">
              {text}<ArrowUpRight className="shrink-0 text-primary" size={16} />
            </button>)}
          </div>}
        </div>
        <form className="border-t p-3" onSubmit={event => { event.preventDefault(); void ask(draft); }}>
          <div className="flex items-center gap-2 rounded-xl border bg-card p-1.5 pl-3 focus-within:border-primary">
            <input aria-label="输入问题" placeholder="输入问题…" autoComplete="off" maxLength={questionLimit} value={draft} onChange={e => setDraft(e.target.value)} className="min-w-0 flex-1 text-base outline-none pc:text-sm" />
            <button type="submit" aria-label="发送问题" disabled={pending || !draft.trim()} className="grid size-9 cursor-pointer place-items-center rounded-lg bg-primary text-white disabled:cursor-default disabled:opacity-40"><ArrowUp size={19} /></button>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">问题会发给 Cloudflare AI，请勿输入个人信息。</p>
        </form>
      </Dialog.Content>
    </div>
  </Dialog.Root>;
}
