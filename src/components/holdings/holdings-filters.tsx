"use client";

import { useEffect, useId, useRef } from "react";
import { Search, X } from "lucide-react";
import { FilterSelect } from "@/components/filter-select";
import { accountLabel, PLATFORM_ORDER } from "@/components/labels";
import { salesDetails, UNKNOWN_SALES_DETAIL, type SalesFilterRow } from "@/lib/sales-channel-filter";
import type { HoldingSortOrder } from "@/lib/holdings-dashboard";
import { HOLDING_FUND_SCOPES, type HoldingFundScope } from "@/lib/fund-category";

const platforms = [
  { value: "all", label: "全部平台" },
  { value: "agency", label: "全部代销" },
  ...PLATFORM_ORDER.map((value) => ({ value, label: value === "gf_direct" ? "基金公司直销" : accountLabel(value) })),
];
const sorts = [{ value: "gain", label: "持有收益排序" }, { value: "gainRate", label: "持有收益率排序" }, { value: "value", label: "持仓市值排序" }, { value: "dayGain", label: "单日收益排序" }, { value: "navDate", label: "净值日期排序" }] as const;

export function HoldingsFilters({ rows, managers, query, scope, platform, manager, sort, onQueryChange, onScopeChange, onPlatformChange, onManagerChange, onSortChange }: {
  rows: SalesFilterRow[];
  managers: Record<string, string>;
  query: string;
  scope: HoldingFundScope;
  platform: string;
  manager: string;
  sort: HoldingSortOrder;
  onQueryChange: (value: string) => void;
  onScopeChange: (value: HoldingFundScope) => void;
  onPlatformChange: (value: string) => void;
  onManagerChange: (value: string) => void;
  onSortChange: (value: HoldingSortOrder) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const showManagers = platform === "gf_direct";
  const managerOptions = salesDetails(rows, managers, "direct").map((value) => ({
    value,
    label: value === UNKNOWN_SALES_DETAIL ? "基金公司待核实" : value,
  }));

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      const target = event.target;
      // Leave editors and open dialogs in control of their own keyboard shortcuts.
      if (target instanceof HTMLElement && (target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") || document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]'))) return;
      event.preventDefault();
      search.current?.focus();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  function clearSearch() {
    onQueryChange("");
    search.current?.focus();
  }

  return <div role="search" aria-label="持仓筛选" className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-[0_4px_20px_rgba(70,52,36,.025)] sm:p-5">
    <div className="group relative flex min-w-0 items-center gap-2 rounded-xl border border-input bg-background/40 px-3 transition-[border-color,box-shadow,background-color] focus-within:border-copper focus-within:bg-card focus-within:ring-[3px] focus-within:ring-copper/10 sm:px-4">
      <Search className="size-5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-copper" aria-hidden="true" />
      <input ref={search} type="search" value={query} onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && query) { event.preventDefault(); event.stopPropagation(); clearSearch(); }
        }}
        aria-label="搜索基金名称或代码" aria-describedby={hintId} aria-controls="holdings-results" aria-keyshortcuts="Meta+k Control+k"
        autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="search"
        placeholder="搜索基金名称或代码"
        className="h-12 w-full min-w-0 border-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground/75 sm:h-13 sm:text-sm [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none" />
      {query ? <button type="button" onClick={clearSearch} aria-label="清空搜索" title="清空搜索（Esc）" className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper"><X className="size-4" aria-hidden="true" /></button>
        : <kbd title="按 Command 或 Ctrl + K 聚焦搜索" aria-hidden="true" className="hidden shrink-0 rounded-md border border-border bg-card px-2 py-1 font-sans text-[11px] text-muted-foreground sm:block">⌘ / Ctrl K</kbd>}
    </div>
    <p id={hintId} className="sr-only">输入即筛选当前持仓。按 Escape 清空搜索，保留其他筛选条件。</p>

    <div className={`mt-4 grid min-w-0 grid-cols-2 items-end gap-3 ${showManagers ? "lg:grid-cols-4" : "sm:grid-cols-3"}`}>
      <FilterSelect label="范围" ariaLabel="持仓范围" value={scope} onValueChange={onScopeChange} options={HOLDING_FUND_SCOPES} triggerClassName="data-[size=default]:h-11" />
      <FilterSelect label="购买平台" value={platform} onValueChange={onPlatformChange} options={platforms} triggerClassName="data-[size=default]:h-11" />
      {showManagers ? <FilterSelect label="基金公司" value={manager} onValueChange={onManagerChange} options={[{ value: "all", label: "全部基金公司" }, ...managerOptions]} triggerClassName="data-[size=default]:h-11" /> : null}
      <FilterSelect<HoldingSortOrder> label="排序" value={sort} onValueChange={onSortChange} options={sorts} className={showManagers ? undefined : "col-span-2 sm:col-span-1"} triggerClassName="data-[size=default]:h-11" />
    </div>
  </div>;
}
