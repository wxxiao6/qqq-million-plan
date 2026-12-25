"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { OverviewMoney } from "@/components/overview/overview-values";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dcaFilterHref } from "@/lib/dca-navigation";
import type { QuotaNotice } from "@/server/jobs/quota-notice";

const channels = { direct: "直销", agency: "代销" };
const plansHref = (query: string) => `${dcaFilterHref({ status: "active", query })}#dca-plans`;

export function QuotaNoticeDialog() {
  const [notice, setNotice] = useState<QuotaNotice | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/quota/notice", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const next: QuotaNotice = await response.json();
        if (!controller.signal.aborted && (next.failure || next.gaps.length || next.conflicts.length)) setNotice(next);
      } catch { /* A network error is not evidence of a failed quota collection. */ }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (!notice) return null;
  const { today, failure, gaps, conflicts } = notice;
  const codes = [...new Set([...conflicts.flatMap(item => item.codes), ...gaps.map(gap => gap.code)])];
  return <Dialog open onOpenChange={open => { if (!open) setNotice(null); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-5 p-5 sm:p-6">
      <DialogHeader className="shrink-0 text-left">
        <DialogTitle className="flex items-center gap-2 pr-6">
          <TriangleAlert className="size-5 text-limit" aria-hidden />额度提醒
        </DialogTitle>
        <DialogDescription>{today} · {conflicts.length ? "请先核对各平台的申购结果，再决定是否调整定投。" : "额度数据不完整，自动记账可能延迟。"}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto text-sm leading-6">
        {conflicts.map((item, i) => <section key={i}>
          <h3 className="font-semibold">可能超出共享额度</h3>
          <p className="mt-1 break-words">{item.funds.join("、")}</p>
          <dl className="mt-3 space-y-2 rounded-xl bg-muted/50 px-4 py-3">
            <div className="flex flex-wrap justify-between gap-x-3"><dt>{item.channels.map(c => channels[c]).join("和")}合计</dt><dd><OverviewMoney value={item.total} /></dd></div>
            <div className="flex flex-wrap justify-between gap-x-3"><dt>同一基金账户日限额</dt><dd><OverviewMoney value={item.limit} /></dd></div>
            <div className="flex flex-wrap justify-between gap-x-3 border-t border-border pt-2 font-semibold text-limit"><dt>预计超出</dt><dd><OverviewMoney value={item.excess} /></dd></div>
          </dl>
        </section>)}
        {failure && <section>
          <h3 className="font-semibold">{failure === "failed" ? "额度采集失败" : "额度更新延迟"}</h3>
          <p>尚未收到今天的额度数据，请稍后再查看。</p>
        </section>}
        {gaps.length > 0 && <section>
          <h3 className="font-semibold">{gaps.length} 期定投缺少当日额度，尚未记账</h3>
          <p className="text-muted-foreground">请核对平台扣款记录，避免重复申购。</p>
          <ul className="mt-2 divide-y divide-border">{gaps.map((gap, i) => <li key={i} className="py-2">
            {gap.date} · {channels[gap.channel]} · {gap.name}（{gap.code}）
          </li>)}</ul>
        </section>}
        {codes.length > 1 && <div className="flex flex-wrap gap-2">
          {codes.map(code => <Button key={code} asChild variant="outline" size="sm"><Link href={plansHref(code)}>处理 {code}</Link></Button>)}
        </div>}
      </div>
      <DialogFooter className="shrink-0 flex-row justify-end">
        <DialogClose asChild><Button variant={codes.length ? "outline" : "default"}>{codes.length ? "稍后处理" : "知道了"}</Button></DialogClose>
        {codes.length > 0 && <Button asChild><Link href={plansHref(codes.length === 1 ? codes[0] : "")}>{codes.length === 1 ? "去处理" : "查看全部定投"}</Link></Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
