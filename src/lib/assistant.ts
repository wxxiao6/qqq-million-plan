import type { FundTheme } from "./fund-theme";

export const suggestions = ["哪些纳指基金代销日限额至少 500 元？", "纳指 100 现在多少度？", "纳斯达克综合指数收盘涨跌多少？"];
export const questionLimit = 160;

export type Query =
  | { kind: "composite" | "temperature" | "unsupported" }
  | {
    kind: "quota";
    channel: "agency" | "direct";
    status: "all" | "open" | "paused" | "unknown";
    theme: FundTheme | "all";
    currency: "CNY" | "USD" | "all";
    search: string;
    minimum: number | null;
  };

export type Answer = {
  text: string;
  source?: { href: string; label: string };
  query?: Query;
  fallback?: boolean;
};
