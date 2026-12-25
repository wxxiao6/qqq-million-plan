"use client";

import { SiteContext } from "@/components/site-navigation";
import { useContext, useMemo, type CSSProperties } from "react";
import { ArrowUp, ChartNoAxesCombined, Check, ChevronRight, Coins, Landmark, Layers3 } from "lucide-react";
import { useAmountVisibility } from "@/components/amount-visibility";
import { Money } from "@/components/money";
import { categoryColors, formatWeight } from "./holding-visuals";
import { HOLDING_FUND_LABELS, type HoldingFundScope } from "@/lib/fund-category";
import { compareHoldingCategories, type HoldingGroup } from "@/lib/holdings-dashboard";
import { GainRate } from "./gain-rate";
import styles from "./holding-categories.module.css";

const icons = { nasdaq: ChartNoAxesCombined, sp500: Landmark, gold: Coins, fund: Layers3 };

export function HoldingCategories({ groups, scope, onChange, narrowed, onReset }: {
  groups: HoldingGroup[];
  scope: HoldingFundScope;
  onChange: (scope: HoldingFundScope) => void;
  narrowed: boolean;
  onReset: () => void;
}) {
  const visible = useAmountVisibility();
  const mobile = useContext(SiteContext) === "mobile";
  const { categories, total } = useMemo(() => compareHoldingCategories(groups), [groups]);
  const noMatch = scope !== "all" && !categories.some(item => item.key === scope);
  return <section id="holding-categories" aria-labelledby="categories-heading" className={styles.panel}>
    <header className={styles.toolbar}>
      <h2 id="categories-heading" className="text-lg font-semibold tracking-tight">持仓分类</h2>
      <button type="button" className={styles.all} aria-pressed={scope === "all" && !narrowed} aria-controls="holding-analysis holdings-results" onClick={onReset}>
        全部类别
      </button>
      {narrowed && <span className="text-xs text-muted-foreground">已按搜索或平台筛选，点「全部类别」可恢复全部持仓</span>}
      <a href={mobile ? "#holding-returns" : "#holding-analysis"} onClick={() => {
        const panel = document.getElementById("holding-returns");
        if (panel instanceof HTMLDetailsElement) panel.open = true;
      }} className="ml-auto inline-flex items-center gap-1 text-sm text-primary hover:underline">
        查看收益趋势 <ArrowUp size={15} aria-hidden />
      </a>
    </header>
    {categories.length > 0 && <table className="stacked-list">
      <thead><tr>
        <th scope="col">基金类别</th><th scope="col">仓位占比</th><th scope="col">持仓市值</th>
        <th scope="col">持仓收益</th><th scope="col">收益率</th><th scope="col"><span className="sr-only">选择状态</span></th>
      </tr></thead>
      <tbody>{categories.map(({ key, label, share, summary, heldFunds }) => {
        const Icon = icons[key];
        const selected = scope === key;
        return <tr key={key} data-category={key} data-selected={selected} style={{ "--tone": categoryColors[key] } as CSSProperties}>
          <th scope="row">
            <button type="button" aria-pressed={selected} aria-controls="holding-analysis holdings-results"
              className={styles.choose} onClick={() => onChange(selected ? "all" : key)}>
              <span className={styles.icon}><Icon size={17} aria-hidden /></span>
              <span>{label}</span>
              <span className="text-xs font-normal text-muted-foreground">{heldFunds ? `${heldFunds} 只持仓` : `仅待确认 ${summary.pendingCount} 笔`}
                {heldFunds > 0 && summary.pendingCount > 0 && ` · ${summary.pendingCount} 笔待确认`}</span>
            </button>
          </th>
          {visible ? <>
            <td data-label="仓位占比">{share == null ? "—" : <span className={styles.weight}>
              <span className={styles.track} aria-hidden><span style={{width: `${share * 100}%`}} /></span>
              {formatWeight(share)}
            </span>}</td>
            <td data-label="持仓市值"><Money value={summary.marketValue} />{summary.unvaluedCount > 0 && <span className="ml-1 text-xs text-limit">{summary.marketValue == null ? "缺估值" : "部分"}</span>}</td>
            <td data-label="持仓收益"><Money value={summary.holdingPnl} signed /></td>
            <td data-label="收益率"><GainRate rate={summary.gainRate} /></td>
          </> : <td colSpan={4} className="text-center text-muted-foreground" aria-label="金额已隐藏">••••</td>}
          <td>{selected ? <Check size={17} className="text-primary" aria-hidden /> : <ChevronRight size={15} className="text-muted-foreground" aria-hidden />}</td>
        </tr>;
      })}</tbody>
    </table>}
    <footer className="text-xs text-muted-foreground">
      {categories.length === 0 ? "没有匹配的基金，请调整搜索或平台筛选。" : noMatch ?
        `当前范围没有${HOLDING_FUND_LABELS[scope]}，可选择其他类别或查看全部类别。` :
        <>{narrowed ? "按搜索和平台筛选后的已估值市值计算仓位。" : "按全部已估值市值计算仓位。"}
          {total.pendingCount > 0 && `待确认 ${total.pendingCount} 笔不计入仓位。`}
          {total.unvaluedCount > 0 && `另有 ${total.unvaluedCount} 笔缺估值，对应类别仅汇总已估值部分。`}</>}
    </footer>
  </section>;
}
