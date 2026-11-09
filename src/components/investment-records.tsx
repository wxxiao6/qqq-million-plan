"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { accountLabel } from "@/components/labels";
import { Money } from "@/components/money";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { Card } from "@/components/ui/card";
import { decimal, sumMoney } from "@/lib/decimal";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { parseCsv } from "@/lib/csv";
import { appendDcaTransactionCsv, DCA_TRANSACTION_FIELDS, DCA_TRANSACTION_FIELD_LABELS, dcaCsvHeadersSignature, forgetDcaCsvColumnMapping, isCompleteDcaCsvColumnMapping, loadDcaCsvColumnMapping, mapDcaTransactionCsv, saveDcaCsvColumnMapping, suggestDcaCsvColumnMapping, type DcaCsvColumnMapping } from "@/lib/dca-csv-mapping";
import { importDcaTransactionCsv, previewDcaTransactionCsv } from "@/server/ledger/actions";
import type { DcaTransactionPreview } from "@/server/ledger/dca-transaction-import";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import type { PositionDetail } from "@/server/ledger";
import type { DcaImportBatchSummary } from "@/server/ledger/import-batches";
import { investmentRecordsCsv } from "@/lib/investment-record-export";

type StatusFilter = "all" | PositionDetail["status"];
type ImportAccount = PositionDetail["account"];
type RecordFilters = { status: StatusFilter; account: string; month: string; importBatch: string | null };
type CsvPreviewState = DcaTransactionPreview | { ok: false; error: string };
const DCA_TRANSACTION_CSV_HEADER = DCA_TRANSACTION_FIELDS.join(",");
const IMPORT_ACCOUNTS: ImportAccount[] = ["alipay", "jd", "cmb", "gf_direct", "other"];
const DEFAULT_RECORD_FILTERS: RecordFilters = { status: "all", account: "all", month: "all", importBatch: null };

export function readInvestmentRecordFilters(search: string): RecordFilters {
  const params = new URLSearchParams(search);
  const status = params.get("status");
  return {
    status: status === "pending" || status === "settled" || status === "failed" || status === "cancelled" ? status : "all",
    account: params.get("account") || "all",
    month: params.get("month") || "all",
    importBatch: params.get("batch") || null,
  };
}

export function investmentRecordFilterUrl(filters: RecordFilters, current = "") {
  const params = new URLSearchParams(current);
  for (const key of ["status", "account", "month", "batch"]) params.delete(key);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.account !== "all") params.set("account", filters.account);
  if (filters.month !== "all") params.set("month", filters.month);
  if (filters.importBatch) params.set("batch", filters.importBatch);
  const query = params.toString();
  return `/records${query ? `?${query}` : ""}`;
}

export function filterInvestmentRecords(positions: PositionDetail[], filters: RecordFilters) {
  const { status, account, month, importBatch } = filters;
  return positions.filter((row) => (status === "all" || row.status === status) && (account === "all" || row.account === account) && (month === "all" || (row.executionOn ?? row.recordedOn)?.startsWith(month)) && (importBatch == null || row.dcaImportBatchId === importBatch))
    .sort((a, b) => (b.executionOn ?? b.recordedOn ?? "").localeCompare(a.executionOn ?? a.recordedOn ?? "") || b.id - a.id);
}

function mappingStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function isPurchaseTransaction(row: PositionDetail) {
  return row.orderOrigin !== null || row.dcaPlanId !== null || row.executionOn !== null || row.tDate !== null;
}

export function summarizeInvestmentTransactions(rows: PositionDetail[]) {
  const transactions = rows.filter(isPurchaseTransaction);
  return {
    pending: sumMoney(transactions.filter((row) => row.status === "pending").map((row) => row.cashDebited)),
    confirmed: sumMoney(transactions.filter((row) => row.status === "settled").map((row) => row.cashDebited)),
  };
}

export function dcaImportCostComparison(row: DcaTransactionPreview["rows"][number]) {
  if (row.result !== "matched" || !row.input || row.oldCost == null) return null;
  const actualCost = decimal(row.input.cash).minus(row.input.fee).toNumber();
  return { plannedCost: row.oldCost, actualCost, difference: decimal(actualCost).minus(row.oldCost).toNumber() };
}

function statusLabel(status: PositionDetail["status"]) {
  return status === "settled" ? "已确认" : status === "pending" ? "待确认" : status === "failed" ? "申购失败" : "已撤单";
}

export function InvestmentRecords({ positions, names, managers = {}, importBatches = [] }: { positions: PositionDetail[]; names: Record<string, string>; managers?: Record<string, string>; importBatches?: DcaImportBatchSummary[] }) {
  const [filters, setFilters] = useState<RecordFilters>(DEFAULT_RECORD_FILTERS);
  useEffect(() => {
    const restore = () => setFilters(readInvestmentRecordFilters(window.location.search));
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function updateFilters(next: RecordFilters) {
    setFilters(next);
    window.history.pushState({}, "", investmentRecordFilterUrl(next, window.location.search));
  }
  const { status, account, month, importBatch } = filters;
  const months = useMemo(() => [...new Set(positions.map((row) => (row.executionOn ?? row.recordedOn)?.slice(0, 7)).filter((value): value is string => Boolean(value)))].sort().reverse(), [positions]);
  const accounts = useMemo(() => [...new Set(positions.map((row) => row.account))].sort(), [positions]);
  const visible = useMemo(() => filterInvestmentRecords(positions, filters), [positions, filters]);
  const { pending, confirmed } = summarizeInvestmentTransactions(visible);

  function exportVisibleRecords() {
    if (!visible.length) return;
    const csv = investmentRecordsCsv(visible, names, managers, accountLabel);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "投资记录-当前筛选.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <div className="page-stack">
    <DcaTransactionImport />
    <div className="grid gap-3 md:grid-cols-3">
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">当前范围条目</p><p className="mt-2 text-2xl font-semibold">{visible.length} <span className="text-sm font-normal text-muted-foreground">笔</span></p></Card>
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">待确认扣款</p><p className="mt-2 text-2xl font-semibold"><Money value={pending}/></p></Card>
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">已确认扣款</p><p className="mt-2 text-2xl font-semibold"><Money value={confirmed}/></p></Card>
    </div>
    {importBatches.length ? <section className="section-band" aria-label="最近导入批次"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">最近导入批次</h2><p className="mt-1 text-sm text-muted-foreground">保留核对结果摘要，不保存原始文件或文件名。</p></div>{importBatch ? <Button type="button" variant="outline" size="sm" onClick={() => updateFilters({ ...filters, importBatch: null })}>清除批次筛选</Button> : null}</div><div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">{importBatches.map((batch) => <article key={batch.id} className={`rounded-xl border p-4 ${importBatch === batch.id ? "border-copper bg-copper/5" : "border-border"}`}><div className="flex items-center justify-between gap-3"><p className="font-medium">{batch.sourceKind === "file" ? "文件导入" : "手动粘贴"}</p><time className="text-xs text-muted-foreground">{new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "medium", timeStyle: "short" }).format(new Date(batch.importedAt))}</time></div><p className="mt-2 text-sm text-muted-foreground">共 {batch.totalRows} 行 · 更新 {batch.updatedRows} · 重复 {batch.duplicateRows}</p><p className="mt-1 text-xs text-muted-foreground">待核查 {batch.conflictRows} · 未匹配 {batch.unmatchedRows} · 格式错误 {batch.errorRows}</p><Button type="button" variant="link" size="sm" className="mt-2 h-auto px-0" disabled={!batch.linkedRows} onClick={() => updateFilters({ status: "all", account: "all", month: "all", importBatch: batch.id })}>查看本批 {batch.linkedRows} 笔已更新记录</Button></article>)}</div></section> : null}
    <section className="section-band" aria-label="投资记录">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">全部投资记录</h2><p className="mt-1 text-sm text-muted-foreground">按申购日期倒序排列；待确认记录需对照购买平台核实。</p></div><div className="flex flex-wrap items-center gap-3"><Button type="button" variant="outline" size="sm" disabled={!visible.length} aria-label={`导出当前筛选的 ${visible.length} 笔投资记录 CSV`} onClick={exportVisibleRecords}>导出当前 {visible.length} 笔 CSV</Button><Link href="/holdings/manage" className="text-sm font-medium text-copper">查看持仓收益 →</Link></div></div>
      <div className="mt-5 grid grid-cols-3 gap-3 border-b border-border pb-4">
        <label className="grid gap-1.5 text-xs text-muted-foreground">记录状态<select aria-label="记录状态筛选" value={status} onChange={(event) => updateFilters({ ...filters, status: event.target.value as StatusFilter })} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground">{([["all", "全部状态"], ["pending", "待确认"], ["settled", "已确认"], ["failed", "申购失败"], ["cancelled", "已撤单"]] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="grid gap-1.5 text-xs text-muted-foreground">购买平台<select aria-label="购买平台筛选" value={account} onChange={(event) => updateFilters({ ...filters, account: event.target.value })} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部平台</option>{accounts.map((value) => <option key={value} value={value}>{accountLabel(value)}</option>)}</select></label>
        <label className="grid gap-1.5 text-xs text-muted-foreground">申购月份<select aria-label="申购月份筛选" value={month} onChange={(event) => updateFilters({ ...filters, month: event.target.value })} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部月份</option>{months.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      </div>
      <p className="py-3 text-xs text-muted-foreground">显示 {visible.length} 笔 · 待确认 <Money value={pending}/> · 已确认扣款 <Money value={confirmed}/></p>
      <div className="overflow-x-auto"><table className="w-full min-w-[1000px] border-collapse text-sm"><thead><tr className="text-left text-xs text-muted-foreground">{["申购 / 录入日期", "基金", "购买平台", "状态", "扣款 / 手续费", "确认份额 / 成本", "操作"].map((item) => <th key={item} className="border-b border-border px-3 py-3 font-medium">{item}</th>)}</tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id} className="border-b border-border/70 last:border-0">
          <td className="whitespace-nowrap px-3 py-4 font-mono text-xs">{row.executionOn ?? row.recordedOn ?? "日期待补充"}{row.tDate ? <span className="mt-1 block text-muted-foreground">T日 {row.tDate}</span> : null}</td>
          <td className="max-w-64 px-3 py-4"><p className="truncate font-medium" title={names[row.symbol] ?? row.symbol}>{names[row.symbol] ?? row.symbol}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{row.symbol} · {row.exposure === "nasdaq" ? "QDII" : row.exposure}</p></td>
          <td className="px-3 py-4">{row.account === "gf_direct" ? managers[row.symbol] ?? "基金公司直销" : accountLabel(row.account)}<p className="mt-1 text-xs text-muted-foreground">{!isPurchaseTransaction(row) ? "持仓录入" : row.dcaPlanId != null || row.orderOrigin === "dca" ? "定投申购" : "手动申购"}</p></td>
          <td className="px-3 py-4"><span className={`rounded-full px-2.5 py-1 text-xs ${isPurchaseTransaction(row) && row.status === "pending" ? "bg-limit-wash text-limit" : isPurchaseTransaction(row) && row.status === "settled" ? "bg-gain/10 text-gain" : "bg-muted text-muted-foreground"}`}>{isPurchaseTransaction(row) ? statusLabel(row.status) : "持仓快照"}</span>{row.dcaImportBatchId && row.dcaImportAt ? <p className="mt-2 text-xs text-muted-foreground" title={`批次 ${row.dcaImportBatchId}`}>{row.dcaImportSourceKind === "file" ? "文件导入" : "手动粘贴"} · {new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(new Date(row.dcaImportAt))}<br />该批次更新 {row.dcaImportUpdatedCount ?? 0} 笔 · 重复 {row.dcaImportDuplicateCount ?? 0} 笔</p> : null}</td>
          <td className="px-3 py-4">{isPurchaseTransaction(row) ? <><Money value={row.cashDebited}/><p className="mt-1 text-xs text-muted-foreground">手续费 <Money value={row.feeAmount}/></p></> : <><span className="text-xs text-muted-foreground">期初持仓成本</span><p className="mt-1"><Money value={row.cost}/></p></>}</td>
          <td className="px-3 py-4">{row.status === "settled" && row.shares != null ? <>{row.shares.toLocaleString("zh-CN", { maximumFractionDigits: 4 })} 份<p className="mt-1 text-xs text-muted-foreground">成本 <Money value={row.cost}/></p></> : <span className="text-xs text-muted-foreground">{row.status === "pending" ? "确认后计入持仓" : "—"}</span>}</td>
          <td className="px-3 py-4">{isPurchaseTransaction(row) && row.status === "pending" ? <ResolvePendingForm id={row.id} executionOn={row.executionOn} cutoffPeriod={row.cutoffPeriod} /> : row.dcaPlanId != null ? <Link href={`/dca?record=${row.id}`} className="text-copper hover:underline">查看定投记录</Link> : <span className="text-xs text-muted-foreground">—</span>}</td>
        </tr>)}</tbody></table></div>
      {!visible.length ? <p className="py-12 text-center text-sm text-muted-foreground">当前筛选范围没有投资记录。</p> : null}
    </section>
  </div>;
}

function DcaTransactionImport() {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [columnOverrides, setColumnOverrides] = useState<DcaCsvColumnMapping>({});
  const [preparedCsv, setPreparedCsv] = useState<string | null>(null);
  const [stagedCsv, setStagedCsv] = useState<string | null>(null);
  const [stagedRows, setStagedRows] = useState(0);
  const [preview, setPreview] = useState<CsvPreviewState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [sourceKind, setSourceKind] = useState<"file" | "paste">("paste");
  const [fileAccount, setFileAccount] = useState<ImportAccount | null>(null);
  const [rememberMapping, setRememberMapping] = useState(false);
  const [mappingNotice, setMappingNotice] = useState<string | null>(null);
  const headers = useMemo(() => {
    try { return parseCsv(csv)[0] ?? []; }
    catch { return []; }
  }, [csv]);
  const headerSignature = dcaCsvHeadersSignature(headers);
  const mapping = useMemo(() => ({ ...suggestDcaCsvColumnMapping(headers), ...columnOverrides }), [headers, columnOverrides]);
  function changeCsv(value: string, preserveSuccess = false) {
    let nextHeaders: string[] = [];
    try { nextHeaders = parseCsv(value)[0] ?? []; } catch { /* Invalid CSV has no reusable header map. */ }
    if (dcaCsvHeadersSignature(nextHeaders) !== headerSignature) {
      const saved = loadDcaCsvColumnMapping(nextHeaders, mappingStorage());
      setColumnOverrides(saved ?? {}); setRememberMapping(Boolean(saved)); setMappingNotice(null);
    }
    setCsv(value); setPreparedCsv(null); setPreview(null); setError(null);
    if (!preserveSuccess) setSuccess(null);
  }
  async function previewFile() {
    setBusy(true); setError(null); setSuccess(null);
    let batch = stagedCsv;
    if (csv.trim()) {
      const mapped = mapDcaTransactionCsv(csv, mapping, sourceKind === "file" ? fileAccount ?? undefined : undefined);
      if (!mapped.ok) { setError(mapped.error); setBusy(false); return; }
      const combined = appendDcaTransactionCsv(batch, mapped.csv);
      if (!combined.ok) { setError(combined.error); setBusy(false); return; }
      batch = combined.csv;
    }
    if (!batch) { setError("请先选择流水文件或粘贴流水内容。"); setBusy(false); return; }
    setPreparedCsv(batch);
    try { setPreview(await previewDcaTransactionCsv(batch)); }
    catch { setError("暂时无法预览，请稍后重试。"); }
    finally { setBusy(false); }
  }
  function stageCurrentFile() {
    const mapped = mapDcaTransactionCsv(csv, mapping, fileAccount ?? undefined);
    if (!mapped.ok) { setError(mapped.error); return; }
    const combined = appendDcaTransactionCsv(stagedCsv, mapped.csv);
    if (!combined.ok) { setError(combined.error); return; }
    setStagedCsv(combined.csv); setStagedRows(combined.rows); setPreparedCsv(null); setPreview(null); setError(null); setSuccess(null);
    changeCsv("", true);
    setSourceKind("file");
  }
  function clearStagedFiles() {
    setStagedCsv(null); setStagedRows(0); setPreparedCsv(null); setPreview(null); setError(null);
  }
  async function applyMatches() {
    if (!preview || "ok" in preview || preview.counts.matched === 0 || !preparedCsv) return;
    setBusy(true); setError(null); setSuccess(null);
    try {
      const result = await importDcaTransactionCsv(preparedCsv, sourceKind);
      if (!result.ok) { setError(result.error); return; }
      setSuccess(`已核对 ${result.updated ?? preview.counts.matched} 笔定投流水，实际扣款、手续费和确认份额已更新。`);
      clearStagedFiles(); changeCsv("", true); router.refresh();
    } catch { setError("核对未完成，请重新预览后重试。"); }
    finally { setBusy(false); }
  }
  const validPreview = preview && !("ok" in preview) ? preview : null;
  return <details className="rounded-xl border border-border bg-card p-4">
    <summary className="cursor-pointer list-none text-sm font-semibold marker:hidden">批量核对定投流水 <span className="ml-2 font-normal text-muted-foreground">从平台导出后，一次核对多笔实际申购</span></summary>
    <div className="mt-4 grid gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">可逐份加入支付宝、京东、银行等平台导出的流水，分别核对表头映射后统一预览。系统按平台账户、基金和申购日匹配待确认定投，只有唯一匹配会更新；重复行跳过，冲突和未匹配行不会改动账户记录。</p>
      <Label htmlFor="dca-transaction-csv">平台流水 CSV</Label>
      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label="选择平台流水 CSV 文件" type="file" accept=".csv,text/csv" className="max-w-md" onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          if (!file) return;
          const input = event.currentTarget;
          try { setSourceKind("file"); setFileAccount(null); changeCsv(await file.text()); input.value = ""; }
          catch { setError("无法读取该文件，请确认它是 UTF-8 编码的 CSV。"); }
        }} />
        <a className="text-sm font-medium text-copper hover:underline" href={`data:text/csv;charset=utf-8,${encodeURIComponent(`${DCA_TRANSACTION_CSV_HEADER}\n`)}`} download="定投流水核对模板.csv">下载标准模板</a>
      </div>
      {stagedRows > 0 ? <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm"><span>本次已加入 {stagedRows} 笔流水；只保存在当前页面，尚未导入。</span><Button type="button" size="sm" variant="outline" onClick={clearStagedFiles}>清空本次批次</Button></div> : null}
      <Textarea id="dca-transaction-csv" value={csv} disabled={stagedRows > 0} onChange={(event) => { setSourceKind("paste"); setFileAccount(null); changeCsv(event.target.value); }} rows={4} className="min-h-24 font-mono text-xs" placeholder={stagedRows ? "清空本次批次后可粘贴流水" : 'account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\nalipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15'} />
      {sourceKind === "file" && csv.trim() ? <label className="grid max-w-sm gap-1.5 text-xs text-muted-foreground">购买账户识别方式<select aria-label="购买账户识别方式" value={fileAccount ?? "column"} onChange={(event) => { setFileAccount(event.target.value === "column" ? null : event.target.value as ImportAccount); setPreparedCsv(null); setPreview(null); }} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="column">从本文件账户列读取</option>{IMPORT_ACCOUNTS.map((value) => <option key={value} value={value}>本文件全部属于：{accountLabel(value)}</option>)}</select><span>当一个文件只包含一个购买账户，而导出文件没有账户代码列时，可在此指定。</span></label> : null}
      {headers.length ? <fieldset className="grid gap-3 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-medium">核对字段对应列</legend>
        <p className="text-xs leading-relaxed text-muted-foreground">系统根据表头预选了可能的对应列，请逐项核对。每个字段必须对应不同列；确认后才会生成标准流水并进行匹配。</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {DCA_TRANSACTION_FIELDS.map((field) => <label key={field} className="grid gap-1.5 text-xs text-muted-foreground">
            {DCA_TRANSACTION_FIELD_LABELS[field]}
            <select aria-label={`${DCA_TRANSACTION_FIELD_LABELS[field]}对应列`} disabled={field === "account" && sourceKind === "file" && fileAccount != null} value={field === "account" && sourceKind === "file" && fileAccount != null ? "override" : mapping[field] == null ? "" : String(mapping[field])}
              onChange={(event) => {
                const nextOverrides = { ...columnOverrides, [field]: event.target.value === "" ? undefined : Number(event.target.value) };
                setColumnOverrides(nextOverrides); setPreparedCsv(null); setPreview(null);
                if (rememberMapping && !saveDcaCsvColumnMapping(headers, { ...suggestDcaCsvColumnMapping(headers), ...nextOverrides }, mappingStorage())) {
                  setRememberMapping(false); setMappingNotice("浏览器未能保存映射；本次核对仍可继续。");
                }
              }}
              className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground">
              <option value="">选择一列</option>
              {field === "account" && sourceKind === "file" && fileAccount != null ? <option value="override">由文件账户设置填写</option> : null}
              {headers.map((header, index) => <option key={index} value={index}>第 {index + 1} 列：{header || "空列名"}</option>)}
            </select>
          </label>)}
        </div>
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={rememberMapping} disabled={!isCompleteDcaCsvColumnMapping(headers, mapping)} onChange={(event) => {
            if (event.target.checked) {
              const saved = saveDcaCsvColumnMapping(headers, mapping, mappingStorage());
              setRememberMapping(saved);
              setMappingNotice(saved ? "已记住这组表头的列对应关系。" : "浏览器未能保存映射；本次核对仍可继续。");
            } else {
              forgetDcaCsvColumnMapping(headers, mappingStorage()); setRememberMapping(false); setMappingNotice("已从此浏览器移除这组表头的映射记忆。");
            }
          }} className="mt-0.5 size-4 accent-[var(--copper)]" />
          <span>记住这组表头映射 <span className="block mt-0.5">仅保存表头特征和列号，不保存流水内容；仅此浏览器可用。</span></span>
        </label>
        {mappingNotice ? <p role="status" className="text-xs text-muted-foreground">{mappingNotice}</p> : null}
      </fieldset> : null}
      <p className="text-xs text-muted-foreground">申购日、T 日、份额确认日和受理时间以平台实际记录为准。当前批次仅保存在页面内存；确认前可清空。导入只核对本系统已有的定投执行，不会创建新定投，也不会连接或修改外部平台。</p>
      {error ? <FormError error={error} /> : null}
      {success ? <p role="status" className="rounded-lg bg-gain/10 px-3 py-2 text-sm text-gain">{success}</p> : null}
      <div className="flex flex-wrap gap-2">
        {sourceKind === "file" && csv.trim() ? <Button type="button" variant="outline" size="sm" disabled={busy || !isCompleteDcaCsvColumnMapping(headers, mapping, fileAccount != null)} onClick={stageCurrentFile}>加入本次批次</Button> : null}
        <Button type="button" variant="outline" size="sm" disabled={busy || (!csv.trim() && !stagedCsv)} onClick={() => void previewFile()}>{busy ? "处理中…" : stagedRows ? `预览全部批次（${stagedRows}${csv.trim() ? " + 当前文件" : ""} 笔）` : "检查列并预览"}</Button>
        {validPreview?.counts.matched ? <Button type="button" size="sm" disabled={busy} onClick={() => void applyMatches()}>{busy ? "核对中…" : `确认核对 ${validPreview.counts.matched} 笔`}</Button> : null}
      </div>
      {preview && "ok" in preview && !preview.ok ? <p role="alert" className="text-sm text-destructive">{preview.error}</p> : null}
      {validPreview ? <section className="grid gap-2 rounded-xl border p-3 text-sm">
        <p className="font-medium">共 {validPreview.counts.total} 行：唯一匹配 {validPreview.counts.matched}，重复跳过 {validPreview.counts.duplicate}，需人工核查 {validPreview.counts.conflict}，无对应定投 {validPreview.counts.unmatched}，格式错误 {validPreview.counts.error}。</p>
        <p className="text-xs text-muted-foreground">唯一匹配行会并列显示原计划成本与实际净申购成本（扣款减手续费）；差额只用于核对，点击确认后才更新账本。</p>
        <div className="max-h-72 overflow-auto rounded-lg border"><table className="w-full min-w-[980px] text-left text-xs">
          <thead className="sticky top-0 bg-muted"><tr>{["行", "平台", "基金", "申购日", "实际扣款", "计划 / 实际成本差额", "确认份额", "核对结果"].map((item) => <th key={item} className="px-2 py-2 font-medium">{item}</th>)}</tr></thead>
          <tbody>{validPreview.rows.map((row) => { const comparison = dcaImportCostComparison(row); return <tr key={row.line} className="border-t align-top"><td className="px-2 py-2">{row.line}</td><td className="px-2 py-2">{row.input ? accountLabel(row.input.account) : "—"}</td><td className="px-2 py-2 font-mono">{row.input?.symbol ?? "—"}</td><td className="px-2 py-2 font-mono">{row.input?.executionOn ?? "—"}</td><td className="px-2 py-2">{row.input ? formatMoney(row.input.cash) : "—"}{row.input ? <p className="mt-1 text-muted-foreground">手续费 {formatMoney(row.input.fee)}</p> : null}</td><td className="px-2 py-2">{comparison ? <><p>原计划 <strong>{formatMoney(comparison.plannedCost)}</strong></p><p className="mt-1">实际净成本 {formatMoney(comparison.actualCost)}</p><p className={`mt-1 font-medium ${comparison.difference === 0 ? "text-muted-foreground" : "text-limit"}`}>差额 {formatSignedMoney(comparison.difference)}</p></> : "—"}</td><td className="px-2 py-2">{row.input?.shares.toLocaleString("zh-CN", { maximumFractionDigits: 4 }) ?? "—"}</td><td className={`px-2 py-2 ${row.result === "conflict" || row.result === "error" ? "text-destructive" : row.result === "matched" ? "text-emerald-700" : "text-muted-foreground"}`}><span className="font-medium">{row.result === "matched" ? "可核对" : row.result === "duplicate" ? "重复" : row.result === "conflict" ? "冲突" : row.result === "unmatched" ? "未匹配" : "格式错误"}</span><p className="mt-0.5">{row.message}</p></td></tr>; })}</tbody>
        </table></div>
      </section> : null}
    </div>
  </details>;
}
