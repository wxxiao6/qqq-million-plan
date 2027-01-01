"use client";

import { FUND_THEME_LABELS, type FundTheme } from "@/lib/fund-theme";

export type FundTypeFilterValue = "all" | FundTheme;

export function FundTypeFilter({ selected, availableTypes }: {
  selected: FundTypeFilterValue;
  availableTypes: FundTheme[];
}) {
  return <label className="grid gap-1.5 text-xs text-muted-foreground"><span className="sr-only">基金类型</span>
    <select name="type" aria-label="筛选基金类型" defaultValue={selected}
      className="h-10 w-44 border border-input bg-card px-3 text-sm text-foreground"
      onChange={event => event.currentTarget.form?.requestSubmit()}>
      <option value="all">全部类型</option>
      {availableTypes.map(type => <option key={type} value={type}>{FUND_THEME_LABELS[type]}</option>)}
    </select>
  </label>;
}
