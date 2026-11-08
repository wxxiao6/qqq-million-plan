import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { appendDcaTransactionCsv, DCA_TRANSACTION_FIELDS, forgetDcaCsvColumnMapping, isCompleteDcaCsvColumnMapping, loadDcaCsvColumnMapping, mapDcaTransactionCsv, saveDcaCsvColumnMapping, suggestDcaCsvColumnMapping } from "./dca-csv-mapping";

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

  it("可把不同原始列顺序的多个账户文件合成一个标准预览批次", () => {
    const first = mapDcaTransactionCsv("account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\nalipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15", Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field, index) => [field, index])));
    const second = mapDcaTransactionCsv("平台,申购日期,基金代码,扣款金额,手续费,确认份额,T日,确认日期,受理时段\njd,2026-11-06,019547,300,0.6,250.25,2026-11-07,2026-11-10,after_15", { account: 0, execution_on: 1, symbol: 2, cash_debited: 3, fee_amount: 4, shares: 5, t_date: 6, confirmed_on: 7, cutoff_period: 8 });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    const batch = appendDcaTransactionCsv(first.csv, second.csv);
    expect(batch.ok).toBe(true);
    if (!batch.ok) return;
    expect(batch.rows).toBe(2);
    expect(parseCsv(batch.csv).slice(1).map((row) => row.slice(0, 3))).toEqual([["alipay", "016452", "2026-11-05"], ["jd", "019547", "2026-11-06"]]);
  });

  it("拒绝无效标准表头并限制合并批次总行数", () => {
    const row = "alipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15";
    expect(appendDcaTransactionCsv(null, `wrong,header\n${row}`)).toMatchObject({ ok: false });
    const max = `${DCA_TRANSACTION_FIELDS.join(",")}\n${Array.from({ length: 500 }, (_, index) => row.replace("016452", String(index).padStart(6, "0"))).join("\n")}`;
    expect(appendDcaTransactionCsv(max, `${DCA_TRANSACTION_FIELDS.join(",")}\n${row}`)).toMatchObject({ ok: false, error: "本次最多核对 500 行，请分成多个批次" });
  });

  it("合并时往返保留包含逗号、引号和换行的字段", () => {
    const source = 'account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\nalipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,"before, ""15""\nreview"';
    const mapped = mapDcaTransactionCsv(source, Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field, index) => [field, index])));
    expect(mapped.ok).toBe(true);
    if (!mapped.ok) return;
    const combined = appendDcaTransactionCsv(null, mapped.csv);
    expect(combined.ok).toBe(true);
    if (!combined.ok) return;
    expect(parseCsv(combined.csv)[1][8]).toBe('before, "15"\nreview');
  });

  it("允许为不含账户列的单账户文件指定购买平台账户", () => {
    const csv = "基金代码,申购日期,扣款金额,手续费,确认份额,T日,确认日期,受理时段\n016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15";
    const mapping = { symbol: 0, execution_on: 1, cash_debited: 2, fee_amount: 3, shares: 4, t_date: 5, confirmed_on: 6, cutoff_period: 7 };
    expect(isCompleteDcaCsvColumnMapping(parseCsv(csv)[0], mapping, true)).toBe(true);
    const mapped = mapDcaTransactionCsv(csv, mapping, "jd");
    expect(mapped.ok).toBe(true);
    if (mapped.ok) expect(parseCsv(mapped.csv)[1].slice(0, 3)).toEqual(["jd", "016452", "2026-11-05"]);
    expect(mapDcaTransactionCsv(csv, mapping)).toMatchObject({ ok: false, error: "请为每个必需字段选择对应列" });
  });

  it("混合账户文件继续按行保留各自购买账户", () => {
    const csv = "account,symbol,execution_on,cash_debited,fee_amount,shares,t_date,confirmed_on,cutoff_period\nalipay,016452,2026-11-05,500,1,432.15,2026-11-06,2026-11-07,before_15\njd,019547,2026-11-06,300,0.6,250.25,2026-11-07,2026-11-10,after_15";
    const mapped = mapDcaTransactionCsv(csv, Object.fromEntries(DCA_TRANSACTION_FIELDS.map((field, index) => [field, index])));
    expect(mapped.ok).toBe(true);
    if (mapped.ok) expect(parseCsv(mapped.csv).slice(1).map((row) => row[0])).toEqual(["alipay", "jd"]);
  });
});
