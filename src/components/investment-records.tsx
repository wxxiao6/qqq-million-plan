"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { accountLabel } from "@/components/labels";
import { Money } from "@/components/money";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { Card } from "@/components/ui/card";
import { sumMoney } from "@/lib/decimal";
import type { PositionDetail } from "@/server/ledger";

type StatusFilter = "all" | PositionDetail["status"];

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

function statusLabel(status: PositionDetail["status"]) {
  return status === "settled" ? "已确认" : status === "pending" ? "待确认" : status === "failed" ? "申购失败" : "已撤单";
}

export function InvestmentRecords({ positions, names, managers = {} }: { positions: PositionDetail[]; names: Record<string, string>; managers?: Record<string, string> }) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [account, setAccount] = useState("all");
  const [month, setMonth] = useState("all");
  const months = useMemo(() => [...new Set(positions.map((row) => (row.executionOn ?? row.recordedOn)?.slice(0, 7)).filter((value): value is string => Boolean(value)))].sort().reverse(), [positions]);
  const accounts = useMemo(() => [...new Set(positions.map((row) => row.account))].sort(), [positions]);
  const visible = useMemo(() => positions.filter((row) => (status === "all" || row.status === status) && (account === "all" || row.account === account) && (month === "all" || (row.executionOn ?? row.recordedOn)?.startsWith(month)))
    .sort((a, b) => (b.executionOn ?? b.recordedOn ?? "").localeCompare(a.executionOn ?? a.recordedOn ?? "") || b.id - a.id), [positions, status, account, month]);
  const { pending, confirmed } = summarizeInvestmentTransactions(visible);

  return <div className="page-stack">
    <div className="grid gap-3 md:grid-cols-3">
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">当前范围条目</p><p className="mt-2 text-2xl font-semibold">{visible.length} <span className="text-sm font-normal text-muted-foreground">笔</span></p></Card>
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">待确认扣款</p><p className="mt-2 text-2xl font-semibold"><Money value={pending}/></p></Card>
      <Card className="rounded-xl p-5"><p className="text-sm text-muted-foreground">已确认扣款</p><p className="mt-2 text-2xl font-semibold"><Money value={confirmed}/></p></Card>
    </div>
    <section className="section-band" aria-label="投资记录">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">全部投资记录</h2><p className="mt-1 text-sm text-muted-foreground">按申购日期倒序排列；待确认记录需对照购买平台核实。</p></div><Link href="/holdings/manage" className="text-sm font-medium text-copper">查看持仓收益 →</Link></div>
      <div className="mt-5 grid grid-cols-3 gap-3 border-b border-border pb-4">
        <label className="grid gap-1.5 text-xs text-muted-foreground">记录状态<select aria-label="记录状态筛选" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground">{([["all", "全部状态"], ["pending", "待确认"], ["settled", "已确认"], ["failed", "申购失败"], ["cancelled", "已撤单"]] as const).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="grid gap-1.5 text-xs text-muted-foreground">购买平台<select aria-label="购买平台筛选" value={account} onChange={(event) => setAccount(event.target.value)} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部平台</option>{accounts.map((value) => <option key={value} value={value}>{accountLabel(value)}</option>)}</select></label>
        <label className="grid gap-1.5 text-xs text-muted-foreground">申购月份<select aria-label="申购月份筛选" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground"><option value="all">全部月份</option>{months.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      </div>
      <p className="py-3 text-xs text-muted-foreground">显示 {visible.length} 笔 · 待确认 <Money value={pending}/> · 已确认扣款 <Money value={confirmed}/></p>
      <div className="overflow-x-auto"><table className="w-full min-w-[1000px] border-collapse text-sm"><thead><tr className="text-left text-xs text-muted-foreground">{["申购 / 录入日期", "基金", "购买平台", "状态", "扣款 / 手续费", "确认份额 / 成本", "操作"].map((item) => <th key={item} className="border-b border-border px-3 py-3 font-medium">{item}</th>)}</tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id} className="border-b border-border/70 last:border-0">
          <td className="whitespace-nowrap px-3 py-4 font-mono text-xs">{row.executionOn ?? row.recordedOn ?? "日期待补充"}{row.tDate ? <span className="mt-1 block text-muted-foreground">T日 {row.tDate}</span> : null}</td>
          <td className="max-w-64 px-3 py-4"><p className="truncate font-medium" title={names[row.symbol] ?? row.symbol}>{names[row.symbol] ?? row.symbol}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{row.symbol} · {row.exposure === "nasdaq" ? "QDII" : row.exposure}</p></td>
          <td className="px-3 py-4">{row.account === "gf_direct" ? managers[row.symbol] ?? "基金公司直销" : accountLabel(row.account)}<p className="mt-1 text-xs text-muted-foreground">{!isPurchaseTransaction(row) ? "持仓录入" : row.dcaPlanId != null || row.orderOrigin === "dca" ? "定投申购" : "手动申购"}</p></td>
          <td className="px-3 py-4"><span className={`rounded-full px-2.5 py-1 text-xs ${isPurchaseTransaction(row) && row.status === "pending" ? "bg-limit-wash text-limit" : isPurchaseTransaction(row) && row.status === "settled" ? "bg-gain/10 text-gain" : "bg-muted text-muted-foreground"}`}>{isPurchaseTransaction(row) ? statusLabel(row.status) : "持仓快照"}</span></td>
          <td className="px-3 py-4">{isPurchaseTransaction(row) ? <><Money value={row.cashDebited}/><p className="mt-1 text-xs text-muted-foreground">手续费 <Money value={row.feeAmount}/></p></> : <><span className="text-xs text-muted-foreground">期初持仓成本</span><p className="mt-1"><Money value={row.cost}/></p></>}</td>
          <td className="px-3 py-4">{row.status === "settled" && row.shares != null ? <>{row.shares.toLocaleString("zh-CN", { maximumFractionDigits: 4 })} 份<p className="mt-1 text-xs text-muted-foreground">成本 <Money value={row.cost}/></p></> : <span className="text-xs text-muted-foreground">{row.status === "pending" ? "确认后计入持仓" : "—"}</span>}</td>
          <td className="px-3 py-4">{isPurchaseTransaction(row) && row.status === "pending" ? <ResolvePendingForm id={row.id} executionOn={row.executionOn} cutoffPeriod={row.cutoffPeriod} /> : row.dcaPlanId != null ? <Link href={`/dca?record=${row.id}`} className="text-copper hover:underline">查看定投记录</Link> : <span className="text-xs text-muted-foreground">—</span>}</td>
        </tr>)}</tbody></table></div>
      {!visible.length ? <p className="py-12 text-center text-sm text-muted-foreground">当前筛选范围没有投资记录。</p> : null}
    </section>
  </div>;
}
