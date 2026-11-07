import { describe, expect, it } from "vitest";
import { holdingsFilterHref } from "./holdings-filter-url";

describe("持仓筛选链接", () => {
  it("保留搜索、基金范围、渠道账户与收益走势区间", () => {
    expect(holdingsFilterHref("?tab=portfolio", { query: "纳指", scope: "nasdaq", channel: "agency", detail: "jd", sort: "gain", range: 180 }))
      .toBe("/holdings/manage?tab=portfolio&q=%E7%BA%B3%E6%8C%87&scope=nasdaq&channel=agency&detail=jd&sort=gain&range=180");
  });

  it("恢复默认时清除筛选参数但保留其它参数", () => {
    expect(holdingsFilterHref("?tab=portfolio&q=纳指&scope=nasdaq&channel=agency&detail=jd&sort=gain&range=180", {
      query: "", scope: "all", channel: "all", detail: "all", sort: "value", range: 90,
    })).toBe("/holdings/manage?tab=portfolio");
  });

  it("直销细分和默认排序/趋势范围可以独立保留", () => {
    expect(holdingsFilterHref("", { query: "", scope: "all", channel: "direct", detail: "大成基金", sort: "value", range: 90 }))
      .toBe("/holdings/manage?channel=direct&detail=%E5%A4%A7%E6%88%90%E5%9F%BA%E9%87%91");
  });
});
