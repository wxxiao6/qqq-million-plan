"use client";

import { useNamedPlatforms } from "@/components/platforms/platform-provider";
import { salesPlatform } from "@/lib/purchase-platform";
import { FilterSelect } from "@/components/filter-select";
import { salesDetails, type SalesChannelFilter, type SalesFilterRow } from "@/lib/sales-channel-filter";

export function SalesChannelFilters({ rows, managers, channel, detail, onChannelChange, onDetailChange, layout = "default" }: {
  rows: SalesFilterRow[];
  managers: Record<string, string>;
  channel: SalesChannelFilter;
  detail: string;
  onChannelChange: (channel: SalesChannelFilter) => void;
  onDetailChange: (detail: string) => void;
  layout?: "default" | "toolbar";
}) {
  const { names: platformNames } = useNamedPlatforms();
  const options = salesDetails(rows, managers, channel);
  if (channel !== "all" && detail !== "all" && !options.includes(detail)) options.push(detail);
  const toolbar = layout === "toolbar";
  return <div className={toolbar ? "contents" : "flex w-full max-w-full flex-row-reverse flex-wrap items-center justify-start gap-2 sm:w-[27rem]"}>
    <FilterSelect<SalesChannelFilter> label="渠道" value={channel} onValueChange={onChannelChange}
      className={toolbar ? (channel === "all" ? "col-span-full lg:col-span-1" : undefined) : "flex shrink-0 items-center gap-2"} triggerClassName={toolbar ? undefined : "w-28"}
      options={[{ value: "all", label: "全部渠道" }, { value: "direct", label: "直销" }, { value: "agency", label: "代销" }]} />
    {channel !== "all" ? <FilterSelect label={channel === "direct" ? "基金公司" : "账户"} value={detail} onValueChange={onDetailChange}
      className={toolbar ? undefined : "flex max-w-full items-center gap-2"} triggerClassName={toolbar ? undefined : "w-48 max-w-full"}
      options={[{ value: "all", label: "全部" }, ...options.map((value) => ({ value, label: salesPlatform(channel, value, platformNames).label }))]} /> : null}
  </div>;
}
