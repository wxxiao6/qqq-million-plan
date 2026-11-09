import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dcaImportCostComparison, filterInvestmentRecords, InvestmentRecords, investmentRecordFilterUrl, isPurchaseTransaction, readInvestmentRecordFilters, summarizeInvestmentTransactions } from "./investment-records";
import { investmentRecordsCsv } from "@/lib/investment-record-export";
import type { PositionDetail } from "@/server/ledger";

vi.mock("next/link", () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/ledger/actions", () => ({ importDcaTransactionCsv: vi.fn(), previewDcaTransactionCsv: vi.fn() }));
vi.mock("@/components/holdings/pending-forms", () => ({ ResolvePendingForm: () => <button>核对份额</button> }));

const row = (override: Partial<PositionDetail> = {}) => ({
  id: 1, account: "alipay", exposure: "nasdaq", symbol: "016452", shares: 10, cost: 100,
  status: "settled", note: null, recordedOn: "2026-11-05", expectedConfirmOn: null, dcaPlanId: null,
  cashDebited: 101, feeAmount: 1, tNav: 10, confirmedOn: "2026-11-06", executionOn: "2026-11-05",
  cutoffPeriod: "before_15", tDate: "2026-11-05", orderOrigin: "manual", closedOn: null,
  nav: 11, navAsOf: "2026-11-06", marketValue: 110, holdingPnl: 10, today: 1,
  ...override,
}) as PositionDetail;

describe("投资记录页", () => {
  it("把记录筛选编码进可分享链接，并保留其他查询参数", () => {
    const filters = readInvestmentRecordFilters("?status=pending&account=jd&month=2026-11&batch=batch-7&tab=keep");
    expect(filters).toEqual({ status: "pending", account: "jd", month: "2026-11", importBatch: "batch-7" });
    expect(investmentRecordFilterUrl(filters, "?tab=keep&range=180")).toBe("/records?tab=keep&range=180&status=pending&account=jd&month=2026-11&batch=batch-7");
  });

  it("忽略未知状态并移除全部默认筛选", () => {
    expect(readInvestmentRecordFilters("?status=unknown&account=&month=all")).toEqual({ status: "all", account: "all", month: "all", importBatch: null });
    expect(investmentRecordFilterUrl({ status: "all", account: "all", month: "all", importBatch: null }, "?status=pending")).toBe("/records");
  });

  it("按净申购成本计算预览差额，不把手续费误算成投资成本", () => {
    const matched = { result: "matched", oldCost: 10, input: { cash: 12, fee: 1 } } as Parameters<typeof dcaImportCostComparison>[0];
    expect(dcaImportCostComparison(matched)).toEqual({ plannedCost: 10, actualCost: 11, difference: 1 });
    expect(dcaImportCostComparison({ ...matched, oldCost: 12 })).toEqual({ plannedCost: 12, actualCost: 11, difference: -1 });
    expect(dcaImportCostComparison({ ...matched, input: { ...matched.input!, cash: 11, fee: 1 } })).toEqual({ plannedCost: 10, actualCost: 10, difference: 0 });
    expect(dcaImportCostComparison({ ...matched, result: "conflict" })).toBeNull();
    expect(dcaImportCostComparison({ ...matched, input: null })).toBeNull();
    expect(dcaImportCostComparison({ ...matched, oldCost: undefined })).toBeNull();
  });

  it("按平台、月份和状态提供可理解的账本字段", () => {
    const html = renderToStaticMarkup(<InvestmentRecords positions={[row()]} names={{ "016452": "南方纳指"}}/>);
    expect(html).toContain("全部投资记录");
    expect(html).toContain("批量核对定投流水");
    expect(html).toContain("下载标准模板");
    expect(html).toContain("购买平台筛选");
    expect(html).toContain("申购月份筛选");
    expect(html).toContain("南方纳指");
    expect(html).toContain("T日 2026-11-05");
    expect(html).toContain("确认份额 / 成本");
    expect(html).toContain("导出当前 1 笔 CSV");
  });

  it("空账本显示空状态", () => {
    const html = renderToStaticMarkup(<InvestmentRecords positions={[]} names={{}}/>);
    expect(html).toContain("当前筛选范围没有投资记录");
    expect(html).toContain('disabled=""');
  });

  it("导出与账户、月份、状态和批次筛选后的页面行一致", () => {
    const matching = row({ id: 4, account: "jd", executionOn: "2026-11-04", status: "settled", dcaImportBatchId: "batch-a" });
    const otherAccount = row({ id: 5, account: "alipay", executionOn: "2026-11-04", status: "settled", dcaImportBatchId: "batch-a" });
    const otherBatch = row({ id: 6, account: "jd", executionOn: "2026-11-04", status: "settled", dcaImportBatchId: "batch-b" });
    const visible = filterInvestmentRecords([matching, otherAccount, otherBatch], { status: "settled", account: "jd", month: "2026-11", importBatch: "batch-a" });
    const csv = investmentRecordsCsv(visible, { "016452": "南方纳指" }, {}, (account) => account);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(2);
    expect(csv).toContain("南方纳指");
    expect(csv).not.toContain("batch-b");
    expect(csv).not.toContain("alipay");
  });

  it("导出 CSV 带 UTF-8 BOM，并正确转义特殊文本且防止公式注入", () => {
    const csv = investmentRecordsCsv([row({ note: null })], { "016452": '南方, "纳指"\n第二行' }, {}, (account) => account);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"南方, ""纳指""\n第二行"');
    const injected = investmentRecordsCsv([row()], { "016452": "=IMPORTXML(\"https://example.invalid\")" }, {}, (account) => account);
    expect(injected).toContain("'=IMPORTXML(\"\"https://example.invalid\"\")");
  });

  it("显示可回看的导入批次摘要且不依赖文件名", () => {
    const batch = { id: "batch-1", sourceKind: "file" as const, importedAt: "2026-11-07T04:00:00.000Z", totalRows: 3, updatedRows: 1, duplicateRows: 1, conflictRows: 1, unmatchedRows: 0, errorRows: 0, linkedRows: 1 };
    const html = renderToStaticMarkup(<InvestmentRecords positions={[row({ dcaImportBatchId: "batch-1" })]} names={{}} importBatches={[batch]}/>);
    expect(html).toContain("最近导入批次");
    expect(html).toContain("文件导入");
    expect(html).toContain("待核查 1");
    expect(html).toContain("查看本批 1 笔已更新记录");
    expect(html).not.toContain("filename");
  });

  it("期初持仓快照不会被统计为申购扣款", () => {
    const snapshot = row({ id: 2, orderOrigin: null, dcaPlanId: null, executionOn: null, tDate: null, status: "settled", cost: 9999, cashDebited: 9999 });
    const transaction = row({ id: 3, orderOrigin: "manual", cashDebited: 101 });
    expect(isPurchaseTransaction(snapshot)).toBe(false);
    expect(summarizeInvestmentTransactions([snapshot, transaction])).toEqual({ pending: 0, confirmed: 101 });
  });
});
