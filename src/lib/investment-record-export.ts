import type { PositionDetail } from "@/server/ledger";

const HEADERS = ["申购/录入日期", "基金", "基金代码", "类型", "购买平台", "状态", "扣款金额", "手续费", "确认份额", "成本", "T日", "确认日期"];

function csvCell(value: string | number | null | undefined) {
  if (value == null) return "";
  let text = String(value);
  // Prevent spreadsheet applications from interpreting untrusted labels as formulas.
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
  if (text.includes(",") || text.includes('"') || text.includes("\n") || text.includes("\r")) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function isPurchase(row: PositionDetail) {
  return row.orderOrigin !== null || row.dcaPlanId !== null || row.executionOn !== null || row.tDate !== null;
}

function statusLabel(row: PositionDetail) {
  if (!isPurchase(row)) return "持仓快照";
  return row.status === "settled" ? "已确认" : row.status === "pending" ? "待确认" : row.status === "failed" ? "申购失败" : "已撤单";
}

export function investmentRecordsCsv(
  rows: PositionDetail[],
  names: Record<string, string>,
  managers: Record<string, string>,
  accountName: (account: PositionDetail["account"]) => string,
) {
  const records = rows.map((row) => {
    const purchase = isPurchase(row);
    return [
      row.executionOn ?? row.recordedOn,
      names[row.symbol] ?? row.symbol,
      row.symbol,
      !purchase ? "持仓录入" : row.dcaPlanId != null || row.orderOrigin === "dca" ? "定投申购" : "手动申购",
      row.account === "gf_direct" ? managers[row.symbol] ?? "基金公司直销" : accountName(row.account),
      statusLabel(row),
      purchase ? row.cashDebited : null,
      purchase ? row.feeAmount : null,
      row.status === "settled" ? row.shares : null,
      row.cost,
      row.tDate,
      row.confirmedOn,
    ];
  });
  return `\uFEFF${[HEADERS, ...records].map((record) => record.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
