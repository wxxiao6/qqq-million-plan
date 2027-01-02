import { purchasePlatform } from "@/lib/purchase-platform";
import { RECORD_STATE_LABELS, recordAmountLabel, shareStatus } from "@/lib/record-filters";
import type { InvestmentRecord } from "./read";

const HEADERS = ["执行日", "基金代码", "基金名称", "购买平台", "记录类型", "状态", "金额口径", "记账金额", "手续费", "份额", "申购归属日", "入账或确认日期", "份额口径", "实际申购日"];

function cell(value: string | number | null) {
  if (value == null) return "";
  let text = String(value);
  if (typeof value === "string" && (/^[\t\r\n]/.test(text) || /^[=+@－＋＝＠-]/u.test(text.trimStart()))) {
    text = "'" + text;
  }
  return /[,"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function investmentRecordsCsv(rows: InvestmentRecord[]) {
  const records = rows.map((row) => {
    return [
      row.executionOn ?? row.recordedOn,
      row.symbol,
      row.name,
      purchasePlatform(row, { [row.symbol]: row.manager },
        row.platformKey && row.platformName ? { [row.platformKey]: row.platformName } : {}).label,
      row.planId != null ? "定投申购" : "单笔申购",
      RECORD_STATE_LABELS[row.status],
      recordAmountLabel(row),
      row.cashDebited,
      row.feeAmount,
      row.status === "settled" ? row.shares : null,
      row.tDate,
      row.confirmedOn,
      row.status === "settled" && row.shares != null ? (row.sharesEstimated ? "估算份额" : shareStatus(row) === "confirmed" ? "确认份额" : "记录份额") : null,
      row.applicationOn ?? row.executionOn,
    ];
  });
  return "\uFEFF" + [HEADERS, ...records].map((record) => record.map(cell).join(",")).join("\r\n") + "\r\n";
}
