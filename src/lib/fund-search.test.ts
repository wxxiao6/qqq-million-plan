import { describe, expect, it } from "vitest";
import { matchFundQuery } from "./fund-search";
import { filterHoldingPositions } from "./holdings-dashboard";

const fund = { symbol: "016452", name: "南方纳斯达克100指数发起(QDII)A" };

describe("四个主列表共用的基金搜索", () => {
  it.each(["", "  ", "南方　 １００ ａ", "0164 南方", "纳指100 qdii", "Ａ ０１６４５２", "（ＱＤＩＩ）"])("匹配 %s", query => {
    expect(matchFundQuery(query)(fund)).toBe(true);
  });
  it("六位代码只匹配代码，多个关键词不能跨基金命中", () => {
    expect(matchFundQuery("016452")({ symbol: "100001", name: "南方016452" })).toBe(false);
    expect(matchFundQuery("南方 100 C")(fund)).toBe(false);
    expect(matchFundQuery("016452 广发")(fund)).toBe(false);
    expect(matchFundQuery("0164")({ symbol: fund.symbol })).toBe(true);
  });
  it("优先使用登记份额，识别带币种的名称，排除 QDII 和 ETF 误匹配", () => {
    expect(matchFundQuery("i")({ ...fund, name: "纳指QDII" })).toBe(false);
    expect(matchFundQuery("F")({ ...fund, name: "纳指ETF" })).toBe(false);
    expect(matchFundQuery("c")({ ...fund, name: "纳指C（美元现汇）" })).toBe(true);
    expect(matchFundQuery("E")({ ...fund, name: "纳指E人民币" })).toBe(true);
    expect(matchFundQuery("A")({ ...fund, shareClass: "D" })).toBe(false);
    expect(filterHoldingPositions([{ symbol: fund.symbol, account: "jd" }], { [fund.symbol]: "南方纳指" }, "南方 D", "jd", { [fund.symbol]: "D" })).toHaveLength(1);
  });
});
