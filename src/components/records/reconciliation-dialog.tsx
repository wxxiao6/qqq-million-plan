"use client";

import Link from "@/components/site-navigation";
import { useAmountVisibility } from "@/components/amount-visibility";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileUp, Trash2 } from "lucide-react";
import { PurchasePlatformField } from "@/components/platforms/platform-field";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { ACCOUNT_LABELS } from "@/components/labels";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/format";
import {
  mapStatementFile, readStatementCsv, suggestStatementMapping,
  MAX_RECONCILIATION_FILES, MAX_RECONCILIATION_ROWS, RECONCILIATION_COLUMNS, RECONCILIATION_FIELDS,
  type ColumnMapping, type DraftStatementRow, type ReconciliationColumn,
} from "@/lib/reconciliation-csv";
import { confirmPlatformReconciliation, previewPlatformReconciliation } from "@/server/records/reconciliation-actions";
import type { ReconciliationBatch, ReconciliationLine } from "@/server/records/reconciliation";

type FileDraft = {
  id: number;
  name: string;
  headers: string[];
  rows: string[][];
  account: string;
  mapping: ColumnMapping;
};
type Preview = Extract<Awaited<ReturnType<typeof previewPlatformReconciliation>>, { ok: true }>;

const OUTCOME_LABELS: Record<ReconciliationLine["outcome"], string> = {
  matched: "唯一匹配",
  duplicate: "重复",
  conflict: "冲突",
  unmatched: "未匹配",
  invalid: "无效",
};
const selectClass = "h-9 min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground";

export function ReconciliationDialog() {
  const router = useRouter();
  const visible = useAmountVisibility();
  const id = useRef(0);
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<FileDraft[]>([]);
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [batch, setBatch] = useState<ReconciliationBatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function clearPreview() { setPreview(null); setError(null); }

  function updateFile(fileId: number, changes: Partial<Pick<FileDraft, "account" | "mapping">>) {
    clearPreview();
    setFiles((current) => current.map((file) => file.id === fileId ? { ...file, ...changes } : file));
  }

  function draftRows(): DraftStatementRow[] {
    return files.flatMap((file, index) => {
      try { return mapStatementFile(file.headers, file.rows, file.mapping, file.account, index + 1); }
      catch (issue) {
        throw new Error(`第 ${index + 1} 份文件：${issue instanceof Error ? issue.message : "列映射无效"}`);
      }
    });
  }

  function parseDraft(name: string, text: string): FileDraft {
    try {
      const parsed = readStatementCsv(text);
      return { ...parsed, id: id.current++, name, account: "", mapping: suggestStatementMapping(parsed.headers) };
    } catch (issue) {
      throw new Error(`${name}：${issue instanceof Error ? issue.message : "无法读取 CSV"}`);
    }
  }

  function addDrafts(next: FileDraft[]) {
    const combined = [...files, ...next];
    if (combined.length > MAX_RECONCILIATION_FILES || combined.reduce((sum, file) => sum + file.rows.length, 0) > MAX_RECONCILIATION_ROWS) {
      throw new Error(`每批最多选择 ${MAX_RECONCILIATION_FILES} 份文件，共 ${MAX_RECONCILIATION_ROWS} 行`);
    }
    setFiles(combined);
  }

  async function addFiles(incoming: File[]) {
    clearPreview();
    if (incoming.length + files.length > MAX_RECONCILIATION_FILES) {
      setError(`每批最多选择 ${MAX_RECONCILIATION_FILES} 份文件`);
      return;
    }
    setBusy(true);
    try {
      addDrafts(await Promise.all(incoming.map(async (file) => {
        if (file.size > 500_000) throw new Error(`${file.name} 超过 500 KB`);
        return parseDraft(file.name, await file.text());
      })));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "文件读取失败");
    } finally {
      setBusy(false);
    }
  }

  function addPaste() {
    clearPreview();
    try {
      addDrafts([parseDraft("粘贴 CSV", paste)]);
      setPaste("");
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "无法读取 CSV");
    }
  }

  async function showPreview() {
    setBusy(true);
    clearPreview();
    try {
      const result = await previewPlatformReconciliation(draftRows());
      if (!result.ok) { setError(result.error); return; }
      setPreview(result);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "暂时无法预览，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!preview?.counts.matched || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await confirmPlatformReconciliation(draftRows(), preview.stamp);
      if (!result.ok) { setError(result.error); setPreview(null); return; }
      setBatch(result.batch);
      router.refresh();
    } catch {
      // Retain the same preview stamp so a retry returns the already-committed batch.
      setError("暂时未收到核对结果，请使用同一批次重试。");
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return <span className="text-xs text-muted-foreground">显示金额后可批量核对</span>;
  return <Dialog open={open} onOpenChange={(next) => {
    if (busy) return;
    setOpen(next);
    if (!next) { setFiles([]); setPaste(""); setBatch(null); clearPreview(); }
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm"><FileUp aria-hidden="true" />批量核对</Button></DialogTrigger>
    <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 pc:max-w-5xl">
      <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-12 text-left">
        <DialogTitle>跨平台流水核对</DialogTitle>
        <DialogDescription>选择 CSV 并核对列映射。预览会列出匹配与差异，确认后才更新唯一匹配的申购。</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5" aria-busy={busy}>
        {batch ? <section className="rounded-xl border border-border bg-card p-4" role="status">
          <h3 className="font-medium">本批核对已保存</h3>
          <p className="mt-2 text-sm text-muted-foreground">已更新 {batch.matched} 笔，重复 {batch.duplicate} 行，冲突 {batch.conflict} 行，未匹配 {batch.unmatched} 行，无效 {batch.invalid} 行。</p>
          <Button className="mt-3" asChild><Link href={`/records?batch=${batch.id}`} onClick={() => {
            setOpen(false); setFiles([]); setPaste(""); setBatch(null); clearPreview();
          }}>查看本批记录</Link></Button>
        </section> : <>
          <label className="grid gap-2 text-sm font-medium">添加流水 CSV
            <input type="file" accept=".csv,text/csv" multiple disabled={busy} className="block w-full rounded-lg border border-input px-3 py-2 text-sm"
              onChange={(event) => {
                const selected = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                if (selected.length) void addFiles(selected);
              }} />
          </label>
          <p className="text-xs text-muted-foreground">支持 UTF-8 编码。每批最多 {MAX_RECONCILIATION_FILES} 份、{MAX_RECONCILIATION_ROWS} 行。单平台文件可以直接选择购买平台。含多平台的文件可映射已保存的平台名称列。</p>
          <details className="space-y-2 rounded-lg border border-border px-3 py-2">
            <summary className="cursor-pointer text-sm">粘贴 CSV</summary>
            <Textarea aria-label="CSV 内容" rows={3} maxLength={500000} value={paste} disabled={busy}
              placeholder="粘贴表头和流水行" onChange={(event) => setPaste(event.target.value)} />
            <Button type="button" size="sm" variant="outline" onClick={addPaste} disabled={busy || !paste.trim()}>加入本批</Button>
          </details>
          {files.map((file, index) => <fieldset key={file.id} disabled={busy} className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 break-all text-sm font-medium">{index + 1}. {file.name} <span className="text-xs text-muted-foreground">· {file.rows.length} 行</span></p>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`移除文件 ${file.name}`} onClick={() => {
                clearPreview();
                setFiles((current) => current.filter((item) => item.id !== file.id));
              }}><Trash2 aria-hidden="true" /></Button>
            </div>
            <div className="grid gap-3 pc:grid-cols-4">
              <div className="pc:col-span-2">
                <PurchasePlatformField label="文件购买平台" includeDirect emptyLabel="使用文件中的平台列"
                  value={file.account} onChange={(account) => updateFile(file.id, { account })} disabled={busy} />
              </div>
              {RECONCILIATION_FIELDS.filter((field) => field !== "account" || !file.account).map((field: ReconciliationColumn) =>
                <label key={field} className="grid min-w-0 gap-1 text-xs text-muted-foreground">
                  {RECONCILIATION_COLUMNS[field][0]}{field === "reference" ? "（可选）" : ""}
                  <select className={selectClass} value={file.mapping[field] ?? ""}
                    onChange={(event) => updateFile(file.id, {
                      mapping: { ...file.mapping, [field]: event.target.value === "" ? undefined : Number(event.target.value) },
                    })}>
                    <option value="">选择列</option>
                    {file.headers.map((header, column) => <option key={column} value={column}>{column + 1}. {header || "无标题"}</option>)}
                  </select>
                </label>,
              )}
            </div>
          </fieldset>)}
          {preview && <ReconciliationPreview preview={preview} />}
        </>}
        <FormError error={error} />
      </div>
      <DialogFooter className="shrink-0 border-t border-border bg-card px-6 py-4">
        <Button type="button" variant="outline" disabled={busy} onClick={() => {
          setOpen(false); setFiles([]); setPaste(""); setBatch(null); clearPreview();
        }}>关闭</Button>
        {!batch && <>
          <Button type="button" variant={preview ? "outline" : "default"} disabled={busy || !files.length} onClick={() => void showPreview()}>
            {preview ? "重新预览" : "预览流水"}
          </Button>
          {preview && <Button type="button" disabled={busy || !preview.counts.matched} onClick={() => void confirm()}>
            确认更新 {preview.counts.matched} 笔
          </Button>}
        </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ReconciliationPreview({ preview }: { preview: Preview }) {
  const { counts } = preview;
  const { names: platformNames } = useNamedPlatforms();
  return <section className="space-y-3" aria-label="本批核对预览">
    <h3 className="font-medium">核对预览 · {counts.total} 行</h3>
    <p className="text-sm text-muted-foreground" role="status">
      唯一匹配 {counts.matched} · 重复 {counts.duplicate} · 冲突 {counts.conflict} · 未匹配 {counts.unmatched} · 无效 {counts.invalid}
    </p>
    <div className="max-h-80 overflow-auto rounded-lg border border-border">
      <table className="stacked-list reconciliation-list w-full pc:min-w-[760px] text-left text-xs">
        <thead className="sticky top-0 bg-muted">
          <tr>{["文件 / 行", "购买平台与基金", "实际申购日 / 申购归属日", "实际扣款 / 费用 / 份额", "结果"].map((label) =>
            <th scope="col" key={label} className="px-3 py-2">{label}</th>,
          )}</tr>
        </thead>
        <tbody className="divide-y divide-border">
          {preview.rows.map((row, index) => <tr key={index} className="align-top">
            <td data-label="文件 / 行" className="px-3 py-2">第 {row.file} 份 / {row.line}</td>
            <td data-label="购买平台与基金" className="px-3 py-2">{row.input ? `${row.input.platformKey ? platformNames[row.input.platformKey] ?? "未识别购买平台" : ACCOUNT_LABELS[row.input.account]} · ${row.input.symbol}` : "—"}</td>
            <td data-label="实际申购日 / 申购归属日" className="px-3 py-2">{row.input ? <>{row.input.executionOn}<br />申购归属日 {row.input.tDate}</> : "—"}</td>
            <td data-label="实际扣款 / 费用 / 份额" className="px-3 py-2">{row.input ? <>
              {formatMoney(row.input.cashCents / 100)} / {formatMoney(row.input.feeCents / 100)} / {row.input.shares} 份
              {row.priorCashCents != null && <p className="mt-1 text-muted-foreground">本地原记录 {formatMoney(row.priorCashCents / 100)}</p>}
            </> : "—"}</td>
            <td data-label="结果" className="px-3 py-2"><p className="font-medium">{OUTCOME_LABELS[row.outcome]}</p><p className="mt-1 text-muted-foreground">{row.message}</p></td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}
