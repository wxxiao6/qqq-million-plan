"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, ListPlus } from "lucide-react";
import { PurchasePlatformField } from "@/components/platforms/platform-field";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { dcaAccountLabel } from "@/components/labels";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { sumMoney } from "@/lib/decimal";
import {
  DCA_BULK_CHUNK, DCA_BULK_TEMPLATE, MAX_DCA_BULK_ROWS, MAX_DCA_BULK_TEXT,
  type DcaBulkOutcome, type DcaBulkRow,
} from "@/lib/dca-bulk";
import { notifySaved } from "@/lib/notify";
import { commitDcaBulkAction, previewDcaBulkAction } from "@/server/dca/bulk-actions";
import { DcaAmount } from "./dca-amount";

type Preview = Extract<Awaited<ReturnType<typeof previewDcaBulkAction>>, { ok: true }>;

const example = `购买平台,基金代码,每期金额,频率,周期日,起始日期,补录方式
京东,019547,100,每周,1,YYYY-MM-DD,补录已有
支付宝,019547,10,每日,,YYYY-MM-DD,从现在开始`;

export function BulkPlanDialog() {
  const router = useRouter();
  const { names: platformNames } = useNamedPlatforms();
  const upload = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [defaultAccount, setDefaultAccount] = useState("");
  const [text, setText] = useState("");
  const [filename, setFilename] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [acknowledged, setAcknowledged] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<number, DcaBulkOutcome>>({});
  const [submitted, setSubmitted] = useState(false);
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const source = { text, defaultAccount };

  const ready = preview?.rows.filter((row) => row.state === "ready") ?? [];
  const targets = ready.filter((row) => submitted ? outcomes[row.line]?.state === "failed" : selected.has(row.line));
  const backfills = targets.filter((row) => row.requiresConfirmation);
  const byPlatform = new Map<string, number>();
  for (const row of targets) byPlatform.set(row.account, (byPlatform.get(row.account) ?? 0) + 1);
  const selectedPlatforms = [...byPlatform].map(([account, count]) => `${platformNames[account] ?? dcaAccountLabel(account)} ${count} 项`).join(" · ");
  const resultRows = Object.values(outcomes);
  const created = resultRows.filter((result) => result.state === "created").length;
  const failed = resultRows.filter((result) => result.state === "failed").length;
  const skipped = resultRows.filter((result) => result.state === "skipped").length;

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_DCA_BULK_TEXT * 3) { setError("表格文件过大，请拆分为多批。"); return; }
    setBusy(true);
    try {
      const contents = await file.text();
      if (contents.length > MAX_DCA_BULK_TEXT) { setError("表格内容过长，请拆分为多批。"); return; }
      setText(contents);
      setFilename(file.name);
    } catch { setError("无法读取文件，请另存为 UTF-8 CSV 或粘贴表格。"); }
    finally { setBusy(false); if (upload.current) upload.current.value = ""; }
  }

  async function review() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await previewDcaBulkAction(source);
      if (!result.ok) { setError(result.error); return; }
      setPreview(result);
      setSelected(new Set(result.rows.filter((row) => row.state === "ready").map((row) => row.line)));
      setAcknowledged(false);
      setOutcomes({});
      setSubmitted(false);
    } catch { setError("暂时无法预览，请重试。"); }
    finally { setBusy(false); }
  }

  function toggle(line: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
    setAcknowledged(false);
  }

  async function submit() {
    if (!preview || busy || !targets.length || (backfills.length > 0 && !acknowledged)) return;
    setBusy(true);
    setError(null);
    const selectedLines = new Set(targets.map((row) => row.line));
    const batchResults: Record<number, DcaBulkOutcome> = { ...outcomes };
    if (!submitted) {
      for (const row of preview.rows) {
        if (selectedLines.has(row.line)) continue;
        batchResults[row.line] = { line: row.line, state: row.state === "invalid" ? "failed" : "skipped", reason: row.reason ?? "本次未选择" };
      }
    }
    let saved = 0;
    let offset = 0;
    try {
      for (; offset < targets.length; offset += DCA_BULK_CHUNK) {
        setProgress(`正在处理第 ${offset + 1}–${Math.min(offset + DCA_BULK_CHUNK, targets.length)} 项，共 ${targets.length} 项`);
        const chunk = targets.slice(offset, offset + DCA_BULK_CHUNK);
        const result = await commitDcaBulkAction(source, chunk.map((row) => ({
          line: row.line,
          confirmedBackfill: acknowledged && row.requiresConfirmation ? row.receipt : undefined,
        })), preview.today);
        if (!result.ok) throw new Error(result.error);
        for (const outcome of result.outcomes) {
          batchResults[outcome.line] = outcome;
          if (outcome.state === "created") saved++;
        }
        setOutcomes({ ...batchResults });
      }
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : "请求中断";
      setError(`批量提交中断。已返回的结果会保留，剩余计划可重试。`);
      for (const row of targets.slice(offset)) batchResults[row.line] = {
        line: row.line, state: "failed",
        reason: row.line >= (targets[offset + DCA_BULK_CHUNK]?.line ?? Infinity)
          ? "尚未提交" : `${message}。保存结果待核实。`,
      };
    } finally {
      setOutcomes(batchResults);
      setSubmitted(true);
      setBusy(false);
      setProgress("");
      router.refresh();
      if (saved) notifySaved(`已添加 ${saved} 项定投计划`);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
    <DialogTrigger asChild><Button type="button" variant="outline"><ListPlus aria-hidden="true" />批量添加</Button></DialogTrigger>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 pc:max-w-4xl" showCloseButton={!busy}>
      <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-12 text-left">
        <DialogTitle>{submitted ? "批量添加结果" : preview ? "核对批量定投" : "批量添加定投"}</DialogTitle>
        <DialogDescription>把京东、支付宝等平台的已有计划整理到一个账本。请以各平台的实际扣款为准。</DialogDescription>
      </DialogHeader>

      {preview ? <div aria-live="polite" className="shrink-0 border-b border-border bg-muted/30 px-6 py-3 text-sm">
        {submitted ? <>已添加 {created} 项 · 已跳过 {skipped} 项 · 未成功 {failed} 项</>
          : <>可添加 {ready.length} 项 · 跳过 {preview.rows.filter((row) => row.state === "skipped").length} 项 · 需修改 {preview.rows.filter((row) => row.state === "invalid").length} 项</>}
        <p className="mt-1 text-xs text-muted-foreground">{progress || (submitted ? "已添加和已跳过的项目不会再次提交。"
          : selectedPlatforms ? `已选择 ${selectedPlatforms}。按北京时间预览。` : "请选择这次要添加的计划。")}</p>
      </div> : null}
      <div className="min-h-0 overflow-auto px-6 py-5" aria-busy={busy}>
        {!preview ? <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <PurchasePlatformField id="bulk-dca-account" label="默认购买平台（选填）" includeDirect includeLegacyOther={false}
              emptyLabel="按表格逐项指定" value={defaultAccount} onChange={setDefaultAccount} disabled={busy} />
            <div className="flex items-center gap-2">
              <a className="px-2 text-sm text-copper underline underline-offset-4" download="定投计划模板.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${DCA_BULK_TEMPLATE}\r\n`)}`}>下载模板</a>
              <input ref={upload} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" className="hidden" aria-label="上传定投计划文件" onChange={(event) => chooseFile(event.target.files?.[0])} />
              <Button type="button" variant="outline" disabled={busy} onClick={() => upload.current?.click()}><FileUp aria-hidden="true" />选择表格文件</Button>
            </div>
          </div>
          <div className="grid gap-2"><Label htmlFor="bulk-dca-source">粘贴计划表格</Label>
            <Textarea id="bulk-dca-source" value={text} maxLength={MAX_DCA_BULK_TEXT} disabled={busy} onChange={(event) => { setText(event.target.value); setFilename(""); }} rows={7} placeholder={example} className="min-h-44 font-mono text-sm" />
          </div>
          {filename ? <p className="text-xs text-muted-foreground">已读取 {filename}，可在上方检查或修改。</p> : null}
          <div className="space-y-1 rounded-xl bg-muted/50 p-3.5 text-xs leading-relaxed text-muted-foreground">
            <p>支持 UTF-8 CSV 或直接粘贴电子表格，每批最多 {MAX_DCA_BULK_ROWS} 项。平台列可填写已保存的平台名称，留空时使用默认平台。基金代码请保留前导零。</p>
            <p>频率可填每日、每周、每两周或每月。每周与每两周的周期日填 1–5（周一为 1），每月填 1–28。</p>
            <p>日期格式为 YYYY-MM-DD。过去的起始日期请在补录方式列填写「补录已有」，预览会列出将生成的记账。</p>
            <p>首期优先填平台申购归属日，也可填北京时间的首期申请时间（YYYY-MM-DD HH:mm）。15:00 起归下一开放日。</p>
            <p>常规受理时段留空按 15:00 前处理。手续费类型可填费率或固定金额，费率列的 0.1 表示 0.1%。</p>
          </div>
        </div> : <div className="space-y-4">
          <table className="stacked-list bulk-plan-list w-full border-collapse text-left text-sm">
            <thead className="text-xs text-muted-foreground"><tr>{["表格行", "基金与平台", "每期投入", "首期 / 下次安排", "记账预览", "结果"].map((heading) => <th key={heading} scope="col" className="border-b border-border px-2 py-2 font-medium">{heading}</th>)}</tr></thead>
            <tbody>{preview.rows.map((row) => <BulkPlanRow key={row.line} row={row} outcome={outcomes[row.line]}
              checked={selected.has(row.line)} selectable={!submitted && !busy && row.state === "ready"} onToggle={() => toggle(row.line)} />)}</tbody>
          </table>
          {!submitted && backfills.length ? <label className="flex items-start gap-3 rounded-xl border border-copper/25 bg-copper/5 p-4 text-sm leading-relaxed">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--copper)]" checked={acknowledged} disabled={busy} onChange={(event) => setAcknowledged(event.target.checked)} />
            <span>我已核对所选 {backfills.length} 项计划的补录范围。截至 {preview.today} 将按计划生成 {backfills.reduce((total, row) => total + (row.receipt?.count ?? 0), 0)} 笔记账，共 <DcaAmount value={sumMoney(backfills.map((row) => row.receipt?.total ?? 0))} />。</span>
          </label> : null}
        </div>}
      </div>
      <div className="shrink-0 space-y-3 border-t border-border px-6 py-4">
        <FormError error={error} />
        <DialogFooter>
          {!preview ? <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>取消</Button>
            : <Button variant="outline" disabled={busy} onClick={() => { setPreview(null); setError(null); }}>返回编辑</Button>}
          {!preview ? <Button onClick={review} disabled={busy || !text.trim()}>{busy ? "读取中…" : "预览计划"}</Button>
            : targets.length ? <Button onClick={submit} disabled={busy || (backfills.length > 0 && !acknowledged)}>{busy ? "提交中…" : submitted ? `重试剩余 ${targets.length} 项` : `确认添加 ${targets.length} 项`}</Button> : null}
          {submitted ? <Button variant={targets.length ? "outline" : "default"} disabled={busy} onClick={() => { setOpen(false); setText(""); setFilename(""); setPreview(null); }}>完成</Button> : null}
        </DialogFooter>
      </div>
    </DialogContent>
  </Dialog>;
}

function BulkPlanRow({ row, outcome, checked, selectable, onToggle }: {
  row: DcaBulkRow; outcome?: DcaBulkOutcome; checked: boolean; selectable: boolean; onToggle: () => void;
}) {
  const status = outcome?.state ?? row.state;
  const statusLabel = { created: "已添加", skipped: "已跳过", failed: "未成功", ready: "可添加", invalid: "需修改" }[status];
  return <tr className="border-b border-border/60 align-top last:border-0">
    <td data-label="表格行" className="whitespace-nowrap px-2 py-3 font-mono text-xs">{selectable ? <input type="checkbox" aria-label={`选中第 ${row.line} 行`} checked={checked} onChange={onToggle} className="mr-2 size-3.5 accent-[var(--copper)]" /> : null}{row.line}</td>
    <td className="min-w-40 px-2 py-3"><p className="font-medium">{row.label ?? (row.symbol || "基金未填写")}</p><p className="mt-1 text-xs text-muted-foreground">{row.symbol || "—"} · {row.platformName ?? (row.account ? dcaAccountLabel(row.account) : "平台未填写")}</p></td>
    <td data-label="每期投入" className="whitespace-nowrap px-2 py-3">{row.amount == null ? "—" : <DcaAmount value={row.amount} />}{row.frequency ? <p className="mt-1 text-xs text-muted-foreground">{row.frequency}</p> : null}</td>
    <td data-label="首期 / 下次安排" className="whitespace-nowrap px-2 py-3 font-mono text-xs">{row.firstDate ?? "—"}{row.nextDate && row.nextDate !== row.firstDate ? <p className="mt-1 text-muted-foreground">{row.nextDate}</p> : null}</td>
    <td data-label="记账预览" className="whitespace-nowrap px-2 py-3 text-xs">{row.receipt ? <>{row.receipt.count} 笔 · <DcaAmount value={row.receipt.total} />{row.requiresConfirmation ? <p className="mt-1 text-muted-foreground">历史 {row.historicalCount} 笔</p> : null}</> : "—"}</td>
    <td data-label="结果" className="min-w-36 px-2 py-3 text-xs"><p className={status === "invalid" || status === "failed" ? "font-medium text-loss" : "font-medium"}>{statusLabel}</p>
      {outcome?.reason || row.reason ? <p className="mt-1 leading-relaxed text-muted-foreground">{outcome?.reason ?? row.reason}</p> : null}</td>
  </tr>;
}
