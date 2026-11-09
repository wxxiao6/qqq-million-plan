"use client";

import { useRouter } from "next/navigation";
import { FilterSelect } from "@/components/filter-select";
import type { FundSort, SalesChannel } from "@/lib/nasdaq-fund-sort";
import { FUND_THEME_LABELS, type FundTheme } from "@/lib/fund-theme";

export type FundTypeFilterValue = "all" | FundTheme;

export function FundTypeFilter({ selected, channel, usdChannel, sort, availableTypes, status = "all", query = "" }: {
  selected: FundTypeFilterValue;
  channel: SalesChannel;
  usdChannel: SalesChannel;
  sort: FundSort;
  availableTypes: FundTheme[];
  status?: string;
  query?: string;
}) {
  const router = useRouter();

  return <FilterSelect<FundTypeFilterValue>
    label="筛选基金类型"
    value={selected}
    onValueChange={(value) => {
      const params = new URLSearchParams({
        channel, usdChannel, sort, type: value,
      });
      if (status !== "all") params.set("status", status);
      if (query) params.set("q", query);
      router.push(`/quota?${params}`, { scroll: false });
    }}
    className="w-40 max-w-full"
    triggerClassName="data-[size=default]:h-9 rounded-md px-2.5 text-sm font-medium"
    options={[{ value: "all", label: "全部类型" }, ...availableTypes.map((type) => ({ value: type, label: FUND_THEME_LABELS[type] }))]}
  />;
}
