"use client";

import { FundMark } from "@/components/opaline/fund-mark";

import Link from "@/components/site-navigation";
import { ArrowUpRight } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { ResolvePendingForm } from "@/components/holdings/pending-forms";
import { Money, Qty } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { purchasePlatform } from "@/lib/purchase-platform";
import { RECORD_STATE_LABELS, debitLabels, recordAmountLabel, shareLabels, shareStatus } from "@/lib/record-filters";
import type { InvestmentRecord, readInvestmentRecords } from "@/server/records/read";
import { ReceiptCheck } from "./receipt-check";
import { CorrectRecord } from "./correct-record";

export type Totals = Awaited<ReturnType<typeof readInvestmentRecords>>["totals"];

export function RecordsSummary({ totals }: { totals: Totals }) {
  const visible = useAmountVisibility();
  return <dl className="record-stats grid grid-cols-4 gap-4">
    <SummaryCell title="已核实实扣"><PrivateMoney visible={visible} value={totals.verifiedDebitCents / 100} /></SummaryCell>
    <SummaryCell title="在途金额"><PrivateMoney visible={visible} value={totals.pendingCents / 100} /></SummaryCell>
    <SummaryCell title="已入账金额"><PrivateMoney visible={visible} value={totals.settledCents / 100} /></SummaryCell>
    <SummaryCell title="筛选记录">{totals.count} 笔</SummaryCell>
  </dl>;
}

function SummaryCell({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card className={`gap-2 rounded-xl px-4 py-4 ${title === "已核实实扣" ? "dark-metric" : ""}`}>
    <dt className="text-xs text-muted-foreground">{title}</dt>
    <dd className="text-xl font-semibold">{children}</dd>
  </Card>;
}

function PrivateMoney({ visible, value }: { visible: boolean; value: number }) {
  return visible ? <Money value={value} /> : <span aria-label="金额已隐藏">••••</span>;
}

export function RowStatus({ record }: { record: InvestmentRecord }) {
  return <Badge variant="outline" className={record.status === "settled" ? "text-gain" : record.status === "pending" ? "text-copper" : "text-muted-foreground"}>
    {RECORD_STATE_LABELS[record.status]}
  </Badge>;
}

export function VerificationStatus({ record }: { record: InvestmentRecord }) {
  if (record.status === "failed" || record.status === "cancelled") return null;
  const shares = shareStatus(record);
  return <span className="ledger-meta mt-1 block text-xs text-muted-foreground">
    {record.debitVerified ? debitLabels.verified : debitLabels.unverified}
    {shares && <> · {shareLabels[shares]}</>}
  </span>;
}

export function RecordsTable({ rows }: { rows: InvestmentRecord[] }) {
  const visible = useAmountVisibility();
  if (!rows.length) return <p className="rounded-xl border border-border bg-card px-5 py-10 text-center text-sm text-muted-foreground">
    当前筛选范围没有记录。可以清空筛选或记录一笔实际申购。
  </p>;

  return <div className="overflow-x-auto rounded-xl border border-border bg-card">
    <table className="investment-records w-full pc:min-w-[800px] border-collapse text-left text-sm">
      <caption className="sr-only">跨平台基金申购记录</caption>
      <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
        <tr>
          <th scope="col" className="px-4 py-3 font-medium">执行日</th>
          <th scope="col" className="px-4 py-3 font-medium">基金 / 购买平台</th>
          <th scope="col" className="px-4 py-3 font-medium">记录类型</th>
          <th scope="col" className="px-4 py-3 text-right font-medium">金额 / 手续费</th>
          <th scope="col" className="px-4 py-3 text-right font-medium">份额</th>
          <th scope="col" className="px-4 py-3 font-medium">状态</th>
          <th scope="col" className="px-4 py-3 font-medium">操作</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/70">
        {rows.map((record) => {
          const platform = purchasePlatform(record, { [record.symbol]: record.manager },
            record.platformKey && record.platformName ? { [record.platformKey]: record.platformName } : {});
          return <tr key={record.id} className="align-top hover:bg-muted/25">
            <td className="whitespace-nowrap px-4 py-3">
              <p className="font-mono">{record.executionOn ?? record.recordedOn ?? "待补充"}</p>
              {record.applicationOn && record.applicationOn !== record.executionOn && <p className="mt-1 text-xs text-muted-foreground">实际申购日 {record.applicationOn}</p>}
              {record.tDate && <p className="mt-1 text-xs text-muted-foreground">申购归属日 {record.tDate}</p>}
            </td>
            <th scope="row" className="px-4 py-3 font-medium">
              <FundMark name={record.name} index={Number(record.symbol)} />{record.name}
              <span className="mt-1 block text-xs font-normal text-muted-foreground">{record.symbol} · {platform.label}</span>
            </th>
            <td className="whitespace-nowrap px-4 py-3">
              {record.planId != null ? "定投申购" : "单笔申购"}
              {record.planId != null && <Link href={`/dca?record=${record.id}`} prefetch={false}
                className="mt-1 flex w-fit items-center gap-0.5 text-xs text-copper hover:underline">
                查看定投 <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>}
            </td>
            <td className="whitespace-nowrap px-4 py-3 text-right">
              <div className="record-debit"><span>{recordAmountLabel(record)}</span> <PrivateMoney visible={visible} value={record.cashDebited} /></div>
              <p className="mt-1 text-xs text-muted-foreground">
                手续费 <PrivateMoney visible={visible} value={record.feeAmount} />
              </p>
            </td>
            <td className="whitespace-nowrap px-4 py-3 text-right">
              {record.status === "settled" && record.shares != null
                ? visible ? <Qty value={record.shares} /> : <span aria-label="份额已隐藏">••••</span>
                : "—"}
            </td>
            <td className="whitespace-nowrap px-4 py-3"><RowStatus record={record} /><VerificationStatus record={record} /></td>
            <td className="px-4 py-3">
              <RecordActions record={record} platform={platform} visible={visible} />
            </td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}

export function RecordActions({ record, platform, visible }: {
  record: InvestmentRecord; platform: ReturnType<typeof purchasePlatform>; visible: boolean;
}) {
  const closed = record.status === "failed" || record.status === "cancelled";
  const holding = new URLSearchParams({ fund: record.symbol, account: platform.key });
  return <>
    <div className="flex flex-wrap items-center gap-2">
      {record.status === "pending" && <ResolvePendingForm id={record.id} executionOn={record.applicationOn ?? record.executionOn}
        cutoffPeriod={record.cutoffPeriod}
        description={<>{record.name} · {platform.label} · <PrivateMoney visible={visible} value={record.cashDebited} /></>} />}
      {visible && record.status === "settled" && record.sharesEstimated === 1 &&
        <ReceiptCheck record={record} platform={platform.label} />}
      {visible && !closed && !record.hasReceipt && record.planId != null && <CorrectRecord estimated={!!record.sharesEstimated} record={{
        positionId: record.id, cashDebited: record.cashDebited, feeAmount: record.feeAmount,
      }} />}
      {!visible && !closed && (record.planId != null || !!record.sharesEstimated) && !record.hasReceipt &&
        <span className="text-xs text-muted-foreground">显示金额后可核对</span>}
      {record.status === "settled" && <Link href={`/holdings?${holding.toString()}`} prefetch={false}
        className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-copper hover:underline">
        查看持仓 <ArrowUpRight className="size-3" aria-hidden="true" />
      </Link>}
    </div>
    {record.confirmedOn && <p className="mt-1 text-xs text-muted-foreground">
      {record.sharesEstimated ? "估算入账" : "份额确认"} <time className="whitespace-nowrap" dateTime={record.confirmedOn}>{record.confirmedOn}</time>
    </p>}
  </>;
}
