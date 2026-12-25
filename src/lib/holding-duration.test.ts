import { it, expect } from "vitest";
import { holdingDuration, validStart } from "./holding-duration";

it("按北京时间自然日计算完整年月，不把起始日多算成一天", () => {
  expect(holdingDuration("2018-09-05", "2026-10-20")?.text).toBe("8年 1个月 15天");
  expect(holdingDuration("2018-09-05", "2026-12-15")?.text).toBe("8年 3个月 10天");
  expect(holdingDuration("2026-12-15", "2026-12-15")).toEqual({ text: "0天", total: 0 });
  expect(holdingDuration("2026-01-31", "2026-02-28")).toEqual({ text: "1个月", total: 28 });
  expect(holdingDuration("2024-02-29", "2025-03-01")).toEqual({ text: "1年 1天", total: 366 });
});

it("拒绝未来日期和无效日期", () => {
  for (const value of ["2026-12-16", "2026-02-29", "", 0, undefined]) expect(validStart(value, "2026-12-15")).toBe(false);
});
