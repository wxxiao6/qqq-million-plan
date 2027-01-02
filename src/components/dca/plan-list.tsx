import { useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { FundMark } from "@/components/opaline/fund-mark";
import type { DcaPlanView } from "@/lib/dca";
import { groupFundsByManager } from "@/lib/nasdaq-fund-sort";
import "./plan-list.css";

type View = "company" | "flat";
const storageKey = "dca-plan-view";

function readView(): View {
  try { return window.localStorage.getItem(storageKey) === "flat" ? "flat" : "company"; }
  catch { return "company"; }
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export function usePlanView() {
  const saved = useSyncExternalStore(subscribe, readView, () => "company" as const);
  const [selected, setSelected] = useState<View>();
  const view = selected ?? saved;
  function choose(value: View) {
    setSelected(value);
    try { window.localStorage.setItem(storageKey, value); }
    catch { /* The switch still works with storage disabled. */ }
  }
  const switcher = <div className="op-segments" role="group" aria-label="定投计划视图">
    {(["company", "flat"] as const).map(value => <button key={value} type="button" aria-pressed={view === value}
      onClick={() => choose(value)}>
      {value === "company" ? "按基金公司" : "平铺列表"}
    </button>)}
  </div>;
  return { view, switcher };
}

type PlanListProps = {
  view: View;
  mobile: boolean;
  plans: DcaPlanView[];
  managers: Record<string, string>;
  renderPlan: (plan: DcaPlanView) => ReactNode;
};

const columns = ["基金与购买平台", "每期投入", "本月预计", "本月已记账", "已核实实扣", "下次安排", "操作"];

function ManagerGroup({ manager, plans, mobile, renderPlan }: Pick<PlanListProps, "plans" | "mobile" | "renderPlan"> & { manager: string | null }) {
  const [expanded, setExpanded] = useState(true);
  const title = manager ?? `管理人待核实 · ${plans[0].symbol}`;
  const toggle = <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
    className="dca-manager flex min-h-11 w-full items-center gap-2 rounded-[14px] px-3 py-2 text-left text-sm">
    <FundMark name={manager ?? "?"} index={title.charCodeAt(0)} />
    <span className="min-w-0 flex-1 break-all font-semibold">{title}</span>
    <span className="shrink-0 text-xs font-normal text-muted-foreground">{plans.length} 项计划</span>
    <ChevronDown size={16} aria-hidden className={expanded ? "" : "-rotate-90"} />
  </button>;
  const rows = expanded && plans.map(renderPlan);
  return mobile ? <section className="mt-3" aria-label={title}>{toggle}{rows}</section>
    : <tbody><tr><th colSpan={columns.length} scope="rowgroup" className="py-1">{toggle}</th></tr>{rows}</tbody>;
}

export function PlanList({ view, mobile, plans, managers, renderPlan }: PlanListProps) {
  // The first occurrence is the earliest date in the already filtered, sorted list.
  const rows = view === "flat" ? plans.map(renderPlan)
    : groupFundsByManager(plans.map(plan => ({ code: plan.symbol, manager: managers[plan.symbol] ?? null, plan })))
      .map(({ manager, rows }) => <ManagerGroup key={manager ?? rows[0].code} manager={manager}
        plans={rows.map(row => row.plan)} mobile={mobile} renderPlan={renderPlan} />);
  return mobile ? <div className="plan-list" data-view={view}>{rows}</div> : <div className="overflow-x-auto">
    <table data-view={view} className="stacked-list plan-list w-full pc:min-w-[760px] border-collapse text-sm">
      <thead className="text-left text-xs text-muted-foreground"><tr>{columns.map(title =>
        <th key={title} scope="col" className="border-b border-border px-2 py-3 font-medium last:text-right">{title}</th>)}</tr></thead>
      {view === "company" ? rows : <tbody>{rows}</tbody>}
    </table>
  </div>;
}
