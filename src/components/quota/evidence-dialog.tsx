"use client";

import { useRef, useState, type ReactNode } from "react";
import { noticePreviewUrl } from "@/lib/fund-notice-source";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

type EvidenceDialogProps = {
  kind: "sales" | "notice";
  channel?: string;
  fundName: string;
  code: string;
  sourceUrl: string | null;
  children?: ReactNode;
  sellers?: Array<{ name: string }>;
  lazy?: boolean;
  sellerCount?: number;
  sourceUrls?: string[];
  quota?: { effectiveOn?: string | null; checkedAt?: string | null; scope: string };
};

function NoticePages({ url }: { url: string }) {
  return <iframe title="基金公告 PDF 预览" src={url}
    className="min-h-0 w-full flex-1 rounded-md border border-border bg-white" />;
}

export function EvidenceDialog({ kind, channel, fundName, code, sourceUrl, sourceUrls: salesSourceUrls, lazy, sellers: initial = [], sellerCount, quota, children }: EvidenceDialogProps) {
  const request = useRef<AbortController | null>(null);
  const [detail, setDetail] = useState<{ count: number; sellers: { name: string }[]; sources: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  function changeOpen(next: boolean) {
    setOpen(next);
    setCopied(false);
    if (!lazy) return;
    request.current?.abort();
    setFailed(false);
    setDetail(null);
    if (!next) return;
    const controller = new AbortController();
    request.current = controller;
    void fetch("/api/quota/sellers?code=" + encodeURIComponent(code), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json() as typeof detail;
        if (!controller.signal.aborted) setDetail(data);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
  }
  const sellers = detail?.sellers ?? initial;
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const previewUrl = kind === "notice" && sourceUrl ? noticePreviewUrl(sourceUrl) : null;
  const label = kind === "sales" ? "销售机构依据" : previewUrl ? "公告依据" : "额度依据";
  const sourceUrls = kind === "sales"
    ? detail?.sources ?? salesSourceUrls ?? (sourceUrl ? [sourceUrl] : [])
    : [];
  const totalSellers = detail?.count ?? sellerCount ?? sellers.length;

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <button type="button" className="quota-evidence block cursor-pointer text-xs text-muted-foreground underline hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
      </button>
    </DialogTrigger>
    <DialogContent className={`flex max-h-[90dvh] flex-col overflow-y-auto ${previewUrl ? "h-[85vh] pc:max-w-[min(96vw,1000px)]" : "pc:max-w-[min(96vw,760px)]"}`}>
      <DialogHeader>
        <DialogTitle>{channel && `${channel} · `}{label}</DialogTitle>
        <DialogDescription>{fundName}（{code}）</DialogDescription>
      </DialogHeader>
      {quota ? <dl className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm">
        <div><dt className="inline text-muted-foreground">适用范围 </dt><dd className="inline">{quota.scope}</dd></div>
        <div><dt className="inline text-muted-foreground">生效日 </dt><dd className="inline">{quota.effectiveOn ?? "待核实"}</dd></div>
        <div><dt className="inline text-muted-foreground">采集时间 </dt><dd className="inline">{quota.checkedAt ? `${quota.checkedAt}（北京时间）` : "待核实"}</dd></div>
      </dl> : null}
      {children ? <div className="max-h-[30vh] overflow-y-auto">{children}</div> : null}
      {lazy && !detail ? <p role="status">{failed ? "暂时无法读取名单，请关闭后重试。" : "正在读取名单…"}</p>
        : kind === "sales" ? <div className="min-h-0 flex-1 space-y-3 overflow-y-auto text-sm">
        <p>已核验代销机构：{totalSellers} 家</p>
        {sellers.length ? <>
          {sellers.length < totalSellers ? <p className="text-xs text-muted-foreground">名单较多，仅展示前 {sellers.length} 家；完整名单请打开核验来源。</p> : null}
          <ul className="grid gap-2 pc:grid-cols-2">
            {sellers.map((seller) => <li key={seller.name} className="rounded-md border border-border px-3 py-2">
              {seller.name.includes("蚂蚁") ? `蚂蚁财富 · ${seller.name}` : seller.name}
            </li>)}
          </ul>
        </> : <p className="text-xs text-muted-foreground">完整名单请打开核验来源。</p>}
      </div> : previewUrl && open ? <NoticePages url={previewUrl} /> : null}
      {lazy && !detail ? null : kind === "sales" ? <div className="flex items-start gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
        <div className="min-w-0 flex-1 break-all">核验来源：
          {sourceUrls.map((url) => <p key={url}>{url}</p>)}
        </div>
        <Button type="button" variant="outline" size="xs" onClick={async () => {
          try {
            await navigator.clipboard.writeText(sourceUrls.join("\n"));
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}>{copied ? "已复制" : "复制地址"}</Button>
      </div> : sourceUrl ? <div className="flex flex-wrap justify-end gap-4 border-t border-border pt-3 text-xs">
        <a href={sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-foreground">打开原始来源</a>
        {previewUrl ? <a href={previewUrl} download={`notice-${code}.pdf`}
          className="underline hover:text-foreground">下载 PDF 原文</a> : null}
      </div> : null}
    </DialogContent>
  </Dialog>;
}
