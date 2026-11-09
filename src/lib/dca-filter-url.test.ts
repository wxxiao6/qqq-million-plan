import { describe, expect, it } from "vitest";
import { dcaFilterHref } from "./dca-filter-url";

describe("定投筛选链接", () => {
  it("更新筛选时保留记录深链等其它参数", () => {
    expect(dcaFilterHref("?record=42&symbol=012920&channel=agency&account=alipay", {
      fundCode: "012920", channel: "agency", detail: "jd", status: "paused",
    })).toBe("/dca?record=42&symbol=012920&channel=agency&account=jd&status=paused");
  });

  it("清除基金、账户和默认状态筛选时移除对应参数", () => {
    expect(dcaFilterHref("?symbol=012920&channel=agency&account=jd&status=paused", {
      fundCode: "", channel: "all", detail: "all", status: "active",
    })).toBe("/dca");
  });

  it("保存其他平台账户筛选到 URL", () => {
    expect(dcaFilterHref("", { fundCode: "", channel: "agency", detail: "other", status: "active" }))
      .toBe("/dca?channel=agency&account=other");
  });

  it("保留直销机构和待核实细分筛选", () => {
    expect(dcaFilterHref("", { fundCode: "", channel: "direct", detail: "大成基金", status: "active" }))
      .toBe("/dca?channel=direct&detail=%E5%A4%A7%E6%88%90%E5%9F%BA%E9%87%91");
  });
});
