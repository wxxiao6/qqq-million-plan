import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { DCA_TRANSACTION_FIELDS, forgetDcaCsvColumnMapping, loadDcaCsvColumnMapping, mapDcaTransactionCsv, saveDcaCsvColumnMapping, suggestDcaCsvColumnMapping } from "./dca-csv-mapping";

describe("定投流水 CSV 列映射", () => {
  it("识别常见中文表头并保留 BOM 文件的首列", () => {
    const headers = ["购买账户代码", "基金代码", "申购日期", "实际扣款金额", "手续费", "确认份额", "计价T日", "份额确认日期", "受理时段"];
    const csv = `\uFEFF${headers.join(",")}\nalipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15`;
    expect(suggestDcaCsvColumnMapping(parseCsv(csv)[0])).toEqual(Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field, index) => [field, index])));
  });

  it("按用户映射重排字段并正确转义带逗号的值", () => {
    const csv = '平台,份额确认日期,基金代码,申购日期,手续费,计价T日,实际扣款金额,确认份额,受理时段\nalipay,2026-11-07,"016,452",2026-11-05,1,2026-11-06,500,432.15,before_15';
    const mapping = { account: 0, symbol: 2, execution_on: 3, cash_debited: 6, fee_amount: 4, shares: 7, t_date: 5, confirmed_on: 1, cutoff_period: 8 };
    const result = mapDcaTransactionCsv(csv, mapping);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(parseCsv(result.csv)[1]).toEqual(["alipay", "016,452", "2026-11-05", "500", "1", "432.15", "2026-11-06", "2026-11-07", "before_15"]);
  });

  it("拒绝缺少字段、重复使用列或没有数据行的映射", () => {
    expect(mapDcaTransactionCsv("account,symbol\nalipay,016452", {})).toMatchObject({ ok: false });
    expect(mapDcaTransactionCsv("account,symbol\nalipay,016452", Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field) => [field, 0])) as Record<(typeof DCA_TRANSACTION_FIELDS)[number], number>)).toMatchObject({ ok: false, error: "每个必需字段须对应不同的 CSV 列" });
    expect(mapDcaTransactionCsv("account,symbol", {})).toMatchObject({ ok: false, error: "CSV 需要包含表头和至少一条流水" });
  });

  it("仅按匹配表头记住列号，不保存流水内容，并可移除映射", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
    const headers = ["购买平台", "申购日期", "基金代码", "实际扣款金额", "手续费", "确认份额", "计价 T 日", "确认日期", "受理时段"];
    const mapping = { account: 0, execution_on: 1, symbol: 2, cash_debited: 3, fee_amount: 4, shares: 5, t_date: 6, confirmed_on: 7, cutoff_period: 8 };
    expect(saveDcaCsvColumnMapping(headers, mapping, storage)).toBe(true);
    expect(loadDcaCsvColumnMapping(["购买平台", "申购日期", "基金代码", "实际扣款金额", "手续费", "确认份额", "计价T日", "确认日期", "受理时段"], storage)).toEqual(mapping);
    expect(loadDcaCsvColumnMapping([...headers].reverse(), storage)).toBeNull();
    expect([...data.values()].join(" ")).not.toContain("alipay");
    forgetDcaCsvColumnMapping(headers, storage);
    expect(loadDcaCsvColumnMapping(headers, storage)).toBeNull();
  });

  it("不保存不完整或重复列映射", () => {
    const storage = { getItem: () => null, setItem: () => undefined };
    const headers = DCA_TRANSACTION_FIELDS.map((field) => field);
    expect(saveDcaCsvColumnMapping(headers, {}, storage)).toBe(false);
    expect(saveDcaCsvColumnMapping(headers, Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field) => [field, 0])), storage)).toBe(false);
  });
});
