import { accountLabel, PLATFORM_ORDER, type AccountKey } from "@/components/labels";
import { effectivePlatformKey, isNamedPlatformKey, type NamedPlatformKey } from "./named-platform";

export type PurchaseChannel = "direct" | "agency";
export type PurchasePlatformRow = { symbol: string; account: string | null; platformKey?: string | null; channelKind?: PurchaseChannel };
export type DirectPlatformKey = `direct:${string}`;
export type PurchaseAccountFilter = AccountKey | DirectPlatformKey | NamedPlatformKey;
export const UNKNOWN_SALES_DETAIL = "__unknown__";
export const UNKNOWN_DIRECT_PLATFORM: DirectPlatformKey = "direct:__unknown__";

const PREFIX = "direct:";

// Catalog entries use both official names and abbreviated company names.
export function normalizeManager(manager: string): string {
  const name = manager.trim().replace(/基金管理(?:股份有限公司|有限责任公司|有限公司)$/, "基金");
  if (/^大成基金(?:上海|深圳)投资理财中心$/.test(name)) return "大成基金";
  return name;
}

export function isSafePlatformDetail(value: string) {
  return value.length > 0 && value.length <= 100 && !/[#\\\p{Cc}]/u.test(value);
}

export function directPlatformKey(manager: string | null | undefined): DirectPlatformKey {
  const name = normalizeManager(manager ?? "");
  const key: DirectPlatformKey = `direct:${name}`;
  return name && isSafePlatformDetail(key) ? key : UNKNOWN_DIRECT_PLATFORM;
}

export function parseDirectPlatformKey(value: string): DirectPlatformKey | null {
  if (!value.startsWith(PREFIX) || !isSafePlatformDetail(value) || !value.slice(PREFIX.length).trim()) return null;
  return directPlatformKey(value.slice(PREFIX.length));
}

export function purchaseAccountFilter(value: unknown): PurchaseAccountFilter | null {
  if (typeof value !== "string") return null;
  return PLATFORM_ORDER.find((account) => account === value) ?? (isNamedPlatformKey(value) ? value : parseDirectPlatformKey(value));
}

export function rawAccountForPlatform(value: string): AccountKey | null {
  return PLATFORM_ORDER.find((account) => account === value) ?? (isNamedPlatformKey(value) ? "other" : parseDirectPlatformKey(value) ? "gf_direct" : null);
}

export function purchaseChannel(row: PurchasePlatformRow): PurchaseChannel {
  return row.channelKind ?? (row.account === "gf_direct" ? "direct" : "agency");
}

export function normalizeDirectPlatformDetail(detail: string): DirectPlatformKey {
  return parseDirectPlatformKey(detail) ?? directPlatformKey(detail);
}

export function salesPlatform(channel: PurchaseChannel, detail: string, platformNames: Record<string, string> = {}) {
  if (channel === "direct") {
    const key = normalizeDirectPlatformDetail(detail);
    return { channel, detail: key, key, label: key === UNKNOWN_DIRECT_PLATFORM ? "未识别基金公司" : key.slice(PREFIX.length) };
  }
  if (detail === "gf_direct" || detail === UNKNOWN_SALES_DETAIL) {
    return { channel, detail, key: `agency:${detail}`, label: "平台待核实" };
  }
  const label = isNamedPlatformKey(detail) ? platformNames[detail] ?? "未识别购买平台" : detail === "other" ? "其他（未归类）" : accountLabel(detail);
  return { channel, detail, key: detail, label };
}

export function purchasePlatform(row: PurchasePlatformRow, managers: Record<string, string | null | undefined>, platformNames?: Record<string, string>) {
  const channel = purchaseChannel(row);
  const detail = channel === "direct" ? directPlatformKey(managers[row.symbol]) : effectivePlatformKey(row.account, row.platformKey) || UNKNOWN_SALES_DETAIL;
  return salesPlatform(channel, detail, platformNames);
}

export function directPlatformOptions(rows: PurchasePlatformRow[], managers: Record<string, string | null | undefined>) {
  const options = new Map<string, { value: string; label: string }>();
  for (const row of rows) {
    if (purchaseChannel(row) !== "direct") continue;
    const platform = purchasePlatform(row, managers);
    options.set(platform.key, { value: platform.key, label: platform.label });
  }
  return [...options.values()].sort((a, b) => Number(a.value === UNKNOWN_DIRECT_PLATFORM) - Number(b.value === UNKNOWN_DIRECT_PLATFORM) ||
    a.label.localeCompare(b.label, "zh-CN"));
}
