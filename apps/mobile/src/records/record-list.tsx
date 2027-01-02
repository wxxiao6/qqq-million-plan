"use client";

import { FundMark } from "@/components/opaline/fund-mark";

import { useAmountVisibility } from "@/components/amount-visibility";
import { VerificationNote } from "@/components/records/verification-filters";
import { recordAmountLabel } from "@/lib/record-filters";
import { Qty } from "@/components/money";
import { OverviewMoney } from "@/components/overview/overview-values";
import { RecordActions, RowStatus, VerificationStatus, type Totals } from "@/components/records/records-table";
import Link from "@/components/site-navigation";
import { purchasePlatform } from "@/lib/purchase-platform";
import type { InvestmentRecord } from "@/server/records/read";

export function MobileRecordSummary({ totals }: { totals: Totals }) {
  return <section aria-label="记录汇总" className="phone-panel record-overview">
    <div className="dark-metric">
      <header><h2>已核实实扣</h2><span>共 {totals.count} 笔记录</span></header>
      <strong><OverviewMoney value={totals.verifiedDebitCents / 100} /></strong>
    </div>
    <dl className="month-totals">
      <div><dt>在途金额</dt><dd><OverviewMoney value={totals.pendingCents / 100} /></dd></div>
      <div><dt>已入账金额</dt><dd><OverviewMoney value={totals.settledCents / 100} /></dd></div>
    </dl>
    <VerificationNote />
  </section>;
}

export function MobileRecordList({ rows }: { rows: InvestmentRecord[] }) {
  const visible = useAmountVisibility();
  if (!rows.length) return <p className="workspace-panel text-center text-sm text-muted-foreground">当前筛选范围没有记录。可以清空筛选或记录一笔实际申购。</p>;
  return <section className="phone-panel ledger-feed" aria-label="申购记录">
    {rows.map(record => {
      const platform = purchasePlatform(record, { [record.symbol]: record.manager },
        record.platformKey && record.platformName ? { [record.platformKey]: record.platformName } : {});
      const date = record.executionOn ?? record.recordedOn ?? "待补充";
      return <details key={record.id}>
        <summary>
          <FundMark name={record.name} index={Number(record.symbol)} />
          <span className="ledger-fund">{record.name}
            <span className="ledger-meta">{record.symbol} · {platform.label}</span>
            <VerificationStatus record={record} />
          </span>
          <span className="ledger-amount">
            <strong><OverviewMoney value={record.cashDebited} /></strong>
            <span className="ledger-meta">{date.slice(-5)} · <RowStatus record={record} /></span>
          </span>
        </summary>
        <div className="ledger-details">
          <p>执行日 {date}</p>
          <p>{record.planId != null ? "定投申购" : "单笔申购"} · {recordAmountLabel(record)}{record.applicationOn && record.applicationOn !== date && ` · 实际申购日 ${record.applicationOn}`}{record.tDate && ` · 申购归属日 ${record.tDate}`}</p>
          <p>手续费 <OverviewMoney value={record.feeAmount} />{record.status === "settled" && record.shares != null && <> · {record.sharesEstimated ? "估算份额" : "份额"} {visible ? <Qty value={record.shares} /> : "••••"}</>}</p>
          {record.planId != null && <Link href={`/dca?record=${record.id}`} prefetch={false}>查看定投 ↗</Link>}
          <RecordActions record={record} platform={platform} visible={visible} />
        </div>
      </details>;
    })}
  </section>;
}
