"use client";

import { FundSearch } from "@/components/fund-search";
import { FilterSelect } from "@/components/filter-select";
import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { isNamedPlatformKey } from "@/lib/named-platform";
import { accountLabel, PLATFORM_ORDER } from "@/components/labels";
import { directPlatformOptions, parseDirectPlatformKey, salesPlatform, type PurchasePlatformRow } from "@/lib/purchase-platform";
import type { HoldingSortOrder } from "@/lib/holdings-dashboard";
import { HOLDING_FUND_SCOPES, type HoldingFundScope } from "@/lib/fund-category";

const platforms = [
  { value: "all", label: "全部平台" },
  { value: "agency", label: "全部代销" },
  ...PLATFORM_ORDER.map((value) => ({ value, label: value === "gf_direct" ? "全部基金公司直销" : value === "other" ? "其他（未归类）" : accountLabel(value) })),
];
export function holdingPlatformLabel(key: string, names: Record<string, string>) {
  return platforms.find(option => option.value === key)?.label ?? salesPlatform(parseDirectPlatformKey(key) ? "direct" : "agency", key, names).label;
}

const sorts = [{ value: "gain", label: "持有收益排序" }, { value: "gainRate", label: "持有收益率排序" }, { value: "value", label: "持仓市值排序" }, { value: "dayGain", label: "单日收益排序" }, { value: "navDate", label: "净值展示日排序" }] as const;

export function HoldingsFilters({ rows, managers, query, scope, platform, sort, onQueryChange, onScopeChange, onPlatformChange, onSortChange }: {
  rows: PurchasePlatformRow[];
  managers: Record<string, string>;
  query: string;
  scope: HoldingFundScope;
  platform: string;
  sort: HoldingSortOrder;
  onQueryChange: (value: string) => void;
  onScopeChange: (value: HoldingFundScope) => void;
  onPlatformChange: (value: string) => void;
  onSortChange: (value: HoldingSortOrder) => void;
}) {
  const { platforms: named } = useNamedPlatforms();
  const destinations = named.map(({ key, name }) => ({ value: key, label: name }));
  if (isNamedPlatformKey(platform) && !destinations.some(({ value }) => value === platform)) {
    destinations.push({ value: platform, label: "未识别购买平台" });
  }
  const companies = directPlatformOptions(rows, managers);
  if (parseDirectPlatformKey(platform) && !companies.some(({ value }) => value === platform)) {
    companies.push({ value: platform, label: salesPlatform("direct", platform).label });
  }

  return <div role="search" aria-label="持仓筛选" className="workspace-panel grid min-w-0 items-end gap-3 pc:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <FundSearch query={query} onQueryChange={onQueryChange} controls="holdings-results" />
    <div className="grid min-w-0 grid-cols-3 items-end gap-2">
      <FilterSelect label="持仓范围" ariaLabel="持仓范围" value={scope} onValueChange={onScopeChange} options={HOLDING_FUND_SCOPES} />
      <FilterSelect label="购买平台" value={platform} onValueChange={onPlatformChange} options={[...platforms, ...destinations, ...companies]} />
      <FilterSelect<HoldingSortOrder> label="排序" value={sort} onValueChange={onSortChange} options={sorts} />
    </div>
  </div>;
}
