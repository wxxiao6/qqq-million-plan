import { normalizeDirectPlatformDetail, purchaseChannel, purchasePlatform, type PurchasePlatformRow } from "./purchase-platform";

export type SalesChannelFilter = "all" | "direct" | "agency";
export type SalesFilterRow = PurchasePlatformRow;
export { normalizeManager, purchaseChannel as rowSalesChannel, UNKNOWN_SALES_DETAIL } from "./purchase-platform";

export function salesDetail(row: SalesFilterRow, managers: Record<string, string>): string {
  return purchasePlatform(row, managers).detail;
}

export function filterBySalesChannel<T extends SalesFilterRow>(rows: T[], managers: Record<string, string>, channel: SalesChannelFilter, detail: string): T[] {
  const normalizedDetail = channel === "direct" && detail !== "all" ? normalizeDirectPlatformDetail(detail) : detail;
  return rows.filter((row) => channel === "all" ||
    (purchaseChannel(row) === channel && (detail === "all" || salesDetail(row, managers) === normalizedDetail)));
}

export function salesDetails(rows: SalesFilterRow[], managers: Record<string, string>, channel: SalesChannelFilter): string[] {
  if (channel === "all") return [];
  return [...new Set(rows.filter((row) => purchaseChannel(row) === channel).map((row) => salesDetail(row, managers)))].sort((a, b) => a.localeCompare(b, "zh-CN"));
}
