import { purchasePlatform } from "@/lib/purchase-platform";
import { RECORD_STATE_LABELS } from "@/lib/record-filters";
import type { InvestmentRecord } from "./read";

const HEADERS = ["申购日期", "基金代码", "基金名称", "购买平台", "记录类型", "状态", "金额口径", "扣款金额", "手续费", "份额", "T 日", "确认或估算入账日期", "份额口径"];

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
    const closed = row.status === "failed" || row.status === "cancelled";
    return [
      row.executionOn ?? row.recordedOn,
      row.symbol,
      row.name,
      purchasePlatform(row, { [row.symbol]: row.manager },
        row.platformKey && row.platformName ? { [row.platformKey]: row.platformName } : {}).label,
      row.planId != null ? "定投申购" : "单笔申购",
      RECORD_STATE_LABELS[row.status],
      closed ? "原申请" : row.automatic ? "计划估算" : "实际扣款",
      row.cashDebited,
      row.feeAmount,
      row.status === "settled" ? row.shares : null,
      row.tDate,
      row.confirmedOn,
      row.status === "settled" && row.shares != null ? (row.sharesEstimated ? "估算份额" : "确认份额") : null,
    ];
  });
  return "\uFEFF" + [HEADERS, ...records].map((record) => record.map(cell).join(",")).join("\r\n") + "\r\n";
}
