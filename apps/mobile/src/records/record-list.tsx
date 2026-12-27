"use client";

import { ChevronDown } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { recordAmountLabel } from "@/lib/record-filters";
import { Qty } from "@/components/money";
import { OverviewMoney } from "@/components/overview/overview-values";
import { RecordActions, RowStatus, type Totals } from "@/components/records/records-table";
import Link from "@/components/site-navigation";
import { purchasePlatform } from "@/lib/purchase-platform";
import type { InvestmentRecord } from "@/server/records/read";

export function MobileRecordSummary({ totals }: { totals: Totals }) {
  return <section aria-label="记录汇总" className="phone-panel record-overview">
    <header><h2>已核实实扣</h2><span>共 {totals.count} 笔记录</span></header>
    <strong><OverviewMoney value={totals.verifiedDebitCents / 100} /></strong>
    <dl className="month-totals">
      <div><dt>在途金额</dt><dd><OverviewMoney value={totals.pendingCents / 100} /></dd></div>
      <div><dt>已入账金额</dt><dd><OverviewMoney value={totals.settledCents / 100} /></dd></div>
    </dl>
  </section>;
}

export function MobileRecordList({ rows }: { rows: InvestmentRecord[] }) {
  const visible = useAmountVisibility();
  if (!rows.length) return <p className="workspace-panel text-center text-sm text-muted-foreground">当前筛选范围没有记录。可以清空筛选或记录一笔实际申购。</p>;
  return <section className="phone-panel ledger-feed" aria-label="申购记录">
    {rows.map(record => {
      const platform = purchasePlatform(record, { [record.symbol]: record.manager },
        record.platformKey && record.platformName ? { [record.platformKey]: record.platformName } : {});
      const closed = record.status === "failed" || record.status === "cancelled";
      const date = record.executionOn ?? record.recordedOn ?? "待补充";
      return <details key={record.id}>
        <summary>
          <span className="min-w-0"><span className="block truncate font-medium">{record.name}</span>
            <span className="mt-1 block text-xs text-muted-foreground">执行日 {date} · {platform.label} · {record.symbol}</span>
          </span>
          <span className="text-right"><strong className="block">{closed && "原申请 "}<OverviewMoney value={record.cashDebited} /></strong>
            <RowStatus record={record} /></span><ChevronDown size={15} aria-hidden />
        </summary>
        <div className="ledger-details">
          <h3>{record.name}</h3>
          <p>{record.planId != null ? "定投申购" : "单笔申购"} · {recordAmountLabel(record)}{record.applicationOn && record.applicationOn !== date && ` · 实际申购日 ${record.applicationOn}`}{record.tDate && ` · 申购归属日 ${record.tDate}`}</p>
          <p>手续费 <OverviewMoney value={record.feeAmount} />{record.status === "settled" && record.shares != null && <> · {record.sharesEstimated ? "估算份额" : "份额"} {visible ? <Qty value={record.shares} /> : "••••"}</>}</p>
          {record.planId != null && <Link href={`/dca?record=${record.id}`} prefetch={false}>查看定投 ↗</Link>}
          <RecordActions record={record} platform={platform} visible={visible} />
        </div>
      </details>;
    })}
  </section>;
}
