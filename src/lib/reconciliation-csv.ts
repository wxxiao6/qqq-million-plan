import { ACCOUNT_LABELS, PLATFORM_ORDER, type AccountKey } from "@/components/labels";
import { decimal } from "@/lib/decimal";
import { isISODate } from "@/lib/format";

export const MAX_RECONCILIATION_ROWS = 250;
export const MAX_RECONCILIATION_FILES = 10;

export const RECONCILIATION_COLUMNS = {
  account: ["购买平台", "平台", "购买账户", "account"],
  symbol: ["基金代码", "代码", "symbol", "fund_code"],
  executionOn: ["申购日期", "执行日", "申购日", "execution_on"],
  cash: ["实际扣款", "扣款金额", "实际扣款金额", "cash_debited"],
  fee: ["手续费", "申购费", "fee_amount"],
  shares: ["确认份额", "成交份额", "份额", "shares"],
  tDate: ["T日", "计价T日", "t_date"],
  confirmedOn: ["确认日期", "份额确认日期", "确认日", "confirmed_on"],
  cutoff: ["受理时段", "受理时间", "cutoff_period"],
  reference: ["平台流水号", "流水号", "订单号", "transaction_id", "reference"],
} as const;
export type ReconciliationColumn = keyof typeof RECONCILIATION_COLUMNS;
export const RECONCILIATION_FIELDS = Object.keys(RECONCILIATION_COLUMNS) as ReconciliationColumn[];
export type ColumnMapping = Partial<Record<ReconciliationColumn, number>>;
export type DraftStatementRow = { file: number; line: number; columnCountMismatch?: boolean; cells: Record<ReconciliationColumn, string> };
export type StatementRow = {
  account: AccountKey;
  symbol: string;
  executionOn: string;
  cashCents: number;
  feeCents: number;
  shares: number;
  tDate: string;
  confirmedOn: string;
  cutoff: "before_15" | "after_15";
  reference: string | null;
};

export function readStatementCsv(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;

  function finishCell() {
    row.push(cell.trim());
    cell = "";
    closedQuote = false;
  }

  function finishRow() {
    finishCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
    if (rows.length > MAX_RECONCILIATION_ROWS + 1) throw new Error(`每批最多核对 ${MAX_RECONCILIATION_ROWS} 行`);
  }

  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
    } else if (char === ",") finishCell();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index++;
      finishRow();
    } else if (char === '"' && !cell.length && !closedQuote) quoted = true;
    else if (char === '"' || (closedQuote && char.trim())) throw new Error("CSV 引号位置无效");
    else cell += char;
  }
  if (quoted) throw new Error("CSV 引号未闭合");
  finishRow();
  const [headers, ...body] = rows;
  if (!headers || !body.length) throw new Error("CSV 需要包含表头和至少一条流水");
  if (headers.length > 100) throw new Error("CSV 列数过多");
  return { headers, rows: body };
}

export function suggestStatementMapping(headers: string[]): ColumnMapping {
  const key = (text: string) => text.toLowerCase().replace(/[\s_：:()（）]/g, "");
  const names = headers.map(key);
  const result: ColumnMapping = {};
  for (const field of RECONCILIATION_FIELDS) {
    const aliases = RECONCILIATION_COLUMNS[field].map(key);
    const index = names.findIndex((name) => aliases.includes(name));
    if (index >= 0) result[field] = index;
  }
  return result;
}

export function mapStatementFile(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  account: AccountKey | "",
  file: number,
): DraftStatementRow[] {
  const selected = RECONCILIATION_FIELDS.filter((field) => !(field === "account" && account) && !(field === "reference" && mapping.reference == null));
  const indexes = selected.map((field) => mapping[field]);
  if (indexes.some((index) => index == null || !Number.isInteger(index) || index < 0 || index >= headers.length)) {
    throw new Error("请给所有必填字段选择对应列");
  }
  if (new Set(indexes).size !== indexes.length) throw new Error("不同字段须对应不同的列");
  return rows.map((row, index) => ({
    file,
    line: index + 2,
    ...(row.length !== headers.length && { columnCountMismatch: true }),
    cells: Object.fromEntries(RECONCILIATION_FIELDS.map((field) => [
      field,
      field === "account" && account ? account : row[mapping[field] ?? -1] ?? "",
    ])) as DraftStatementRow["cells"],
  }));
}

function cents(input: string): number | null {
  const value = input.replace(/^[¥￥]\s*/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return null;
  const amount = decimal(value.replaceAll(",", "")).times(100);
  return amount.lte(999999999999) ? amount.toNumber() : null;
}

export function normalizeStatementRow(draft: DraftStatementRow, today: string): StatementRow | string {
  if (!draft || !draft.cells || RECONCILIATION_FIELDS.some((field) => typeof draft.cells[field] !== "string" || draft.cells[field].length > 160)) {
    return "字段不完整或超过允许长度";
  }
  if (draft.columnCountMismatch) return "列数与表头不一致";
  const cells = Object.fromEntries(RECONCILIATION_FIELDS.map((field) => [field, draft.cells[field].trim()])) as DraftStatementRow["cells"];
  const account = PLATFORM_ORDER.find((key) => key === cells.account || ACCOUNT_LABELS[key] === cells.account
    || (key === "gf_direct" && cells.account === "基金公司直销")
    || (key === "cmb" && cells.account === "招商银行"));
  if (!account) return "请选择有效的购买平台";
  if (!/^\d{6}$/.test(cells.symbol)) return "基金代码必须为六位数字";
  const [executionOn, tDate, confirmedOn] = [cells.executionOn, cells.tDate, cells.confirmedOn].map((value) => value.replaceAll("/", "-"));
  if (![executionOn, tDate, confirmedOn].every(isISODate)) return "申购日、T 日和确认日期须为有效日期";
  const cutoff = ["before_15", "15:00 前", "15:00前"].includes(cells.cutoff) ? "before_15"
    : ["after_15", "15:00 后", "15:00后"].includes(cells.cutoff) ? "after_15" : null;
  if (!cutoff) return "受理时段须为 15:00 前或后";
  if (executionOn > tDate || (cutoff === "after_15" && executionOn === tDate) || tDate > confirmedOn || confirmedOn > today) {
    return "申购日、T 日和确认日期的顺序不合法";
  }
  const cashCents = cents(cells.cash);
  const feeCents = cents(cells.fee);
  if (cashCents == null || feeCents == null || cashCents <= feeCents) return "扣款须大于手续费，金额最多保留两位小数";
  if (!/^\d+(?:\.\d{1,8})?$/.test(cells.shares) || decimal(cells.shares).lte(0)
    || decimal(cells.shares).times(100000000).gt(Number.MAX_SAFE_INTEGER)) return "确认份额须大于零并最多保留八位小数";
  if (cells.reference && !/^[\p{L}\p{N}._:/-]{1,120}$/u.test(cells.reference)) return "平台流水号包含无效字符";
  return {
    account, symbol: cells.symbol, executionOn, cashCents, feeCents, shares: Number(cells.shares),
    tDate, confirmedOn, cutoff, reference: cells.reference || null,
  };
}
