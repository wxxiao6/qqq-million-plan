"use client";

import { useState } from "react";
import { useAmountVisibility } from "@/components/amount-visibility";
import Link from "@/components/site-navigation";
import { OverviewGainRate, OverviewMoney } from "@/components/overview/overview-values";
import { summarizeHoldingAssets } from "@/lib/holding-asset-history";
import type { HoldingReturnHistory } from "@/lib/holding-return-history";
import { sumMoney } from "@/lib/decimal";
import { formatMoney } from "@/lib/format";
import type { InvestmentOverview, PortfolioSummary } from "@/server/overview/model";
import { Icon } from "./icon";

const modes = ["市值", "本金", "收益"];
const pearls = ["value", "cost", "income"];

function AssetChart({ history }: { history: HoldingReturnHistory | null }) {
  const visible = useAmountVisibility();
  if (!visible || !history) return <small className="op-bars">{visible ? "暂无资产历史" : "金额已隐藏"}</small>;
  const { points, undatedCount } = summarizeHoldingAssets(history.series, 7, history.currentAssets);
  const peak = Math.max(0, ...points.map(p => Math.max(p.marketValue ?? 0, p.pendingCash)));
  if (!peak) return <small className="op-bars">录入有日期的持仓后可查看趋势</small>;
  return <div className="op-bars">
    <div className="op-barplot">{points.map(p => <div key={p.date} title={p.date + " · 市值 " + (p.marketValue == null ? "待估值" : formatMoney(p.marketValue)) + " · 在途 " + formatMoney(p.pendingCash)}>
      <div>{[p.marketValue, p.pendingCash].map((v, i) => <i key={i} style={{ height: (v ?? 0) / peak * 100 + "%" }} />)}</div>
      <small>{p.date.slice(5).replace("-", "/")}</small>
    </div>)}</div>
    <small><i />持仓市值<i />在途现金{undatedCount > 0 && " · 不含无日期记录"}</small>
  </div>;
}

export function AssetCard({ portfolio, history }: { portfolio: PortfolioSummary; history: HoldingReturnHistory | null }) {
  const [mode, setMode] = useState(0);
  const values = [portfolio.marketValue, portfolio.settledCount ? portfolio.cost : null, portfolio.holdingPnl];
  const label = (i: number) => "持仓" + modes[i] + (portfolio.unvaluedCount ? i === 1 ? "（全部）" : "（已估值）" : "");
  return <section className="op-card op-asset">
    <div className="op-between"><h2>我的资产</h2><Link href="/holdings" className="op-round" aria-label="查看收益与持仓"><Icon name="expand" /></Link></div>
    <div className="op-pearl" aria-hidden><div key={mode} style={{ backgroundImage: "url(/opaline/" + pearls[mode] + ".png)" }} /></div>
    <div className="op-segments" role="group" aria-label="我的资产">
      {modes.map((title, i) => <button key={i} aria-pressed={i === mode} onClick={() => setMode(i)}>{title}</button>)}
    </div>
    <div className="op-value">
      <div className="op-between"><small>{label(mode)} · 人民币</small>
        <span className="op-tag">持仓收益率 <OverviewGainRate value={portfolio.gainRate} /></span>
      </div>
      <div className="op-amount"><OverviewMoney value={values[mode]} signed={mode === 2} /></div>
    </div>
    <div className="op-under">{values.map((value, i) => i !== mode && <div key={i}>
      <small>{label(i)}</small><b><OverviewMoney value={value} signed={i === 2} /></b>
    </div>)}</div>
    {portfolio.unvaluedCount > 0 && <small className="op-scope">本金含全部持仓，市值和收益只计已估值部分，暂缺收益率。</small>}
    <AssetChart history={history} />
  </section>;
}

const palette = ["#aba2f1","#f9bc84","#f294ad","#88b9eb","#a0daca","#e7d6f5"];
export function Distribution({ holdings, plans }: InvestmentOverview["distribution"]) {
  const [dca, setDca] = useState(false);
  const visible = useAmountVisibility();
  const list = dca ? plans : holdings;
  const total = sumMoney(list.map(row => row.amount));
  const href = dca ? "/dca" : "/holdings";
  let offset = 0;
  const segments = [];
  for (const [i, row] of list.entries()) {
    const share = total ? row.amount / total * 100 : 0;
    segments.push({ ...row, color:palette[i % palette.length], share, offset });
    offset += share;
  }
  return <section id="distribution" className="op-alloc">
    <div className="op-switch">
      {[holdings, plans].map((rows,i) => <button key={i} aria-pressed={dca === !!i} onClick={() => setDca(!!i)}>
        {i ? "定投分布" : "持仓分布"}<span>{rows.length}</span></button>)}
    </div>
    <div className="op-card" data-plans={dca}>
      <div className="op-between"><small>{dca ? "执行中 · 按每次计划金额" : "按已估值持仓市值"}</small><Link href={href}>查看全部 <Icon name="chev" /></Link></div>
      {!visible || !total ? <small>{!visible ? "投资金额已隐藏" : dca ? "暂无执行中的定投计划" : "暂无可估值持仓"}</small> :
        <div className="op-ring-body"><div className="op-ring">
          <svg viewBox="0 0 172 172" aria-hidden>{segments.map((item,i) =>
            <circle key={i} r="65" cx="86" cy="86" pathLength="100" stroke={item.color} strokeWidth="27" fill="none"
              strokeDasharray={Math.max(.01,item.share-.52) + " 100"} strokeDashoffset={-item.offset} transform="rotate(-90 86 86)" />)}</svg>
          <small>{dca ? "每次合计" : "合计市值"}</small>
          <b title={formatMoney(total)}>{total >= 10000 ? "¥" + (total/10000).toFixed(2) + "万" : formatMoney(total,0)}</b>
        </div><div className="op-legend">
          {segments.map((row,i) => <Link key={i} title={row.name + " · " + row.symbol} href={href + (dca ? "?q=" : "?fund=") + row.symbol}>
            <i style={{background:row.color}} /><span>{row.name.replace(/纳斯达克100.*$/, "") || row.symbol} {row.name.match(/[A-Z](?=人民币|$)/)?.[0]}</span>
            <b>{dca ? formatMoney(row.amount) : row.share.toFixed(1) + "%"}</b>
          </Link>)}
        </div></div>}
    </div>
  </section>;
}
