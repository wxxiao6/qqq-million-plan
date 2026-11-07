import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PersonalQuotaEstimate } from "./personal-quota";
import type { PersonalQuota } from "@/lib/personal-quota";

describe("额度雷达个人额度明细", () => {
  it("展示预计超额与共享额度池里的基金账户安排", () => {
    const value: PersonalQuota = {
      ownPlanCount: 2, shared: true, currency: "CNY", state: "ready", remaining: 0, excess: 30,
      recorded: 20, scheduled: 110, pressure: "over_limit", pausedScope: null, pauseIsShared: false, affectedPlanCount: 2, plannedAmount: 110, quotaChange: { kind: "reduced", previousLimit: 200, currentLimit: 100, previousStatus: "limited", currentStatus: "limited", previousObservedAt: "2026-11-03T01:00:00Z" },
      plans: [{ id: 1, symbol: "012920", name: "华夏纳指", channel: "agency", account: "jd", amount: 30, frequency: "weekly", weekday: 1, monthDay: null, nextDebitDate: "2026-11-09" }],
      details: [
        { symbol: "016452", name: "南方纳指", account: "alipay", recorded: 20, scheduled: 80 },
        { symbol: "012920", name: "华夏纳指", account: "jd", recorded: 0, scheduled: 30 },
      ],
    };
    const html = renderToStaticMarkup(<PersonalQuotaEstimate value={value} />);
    expect(html).toContain("今日预计超额");
    expect(html).toContain("该额度池今日预计超出");
    expect(html).toContain("不会自动暂停外部平台扣款");
    expect(html).toContain("查看额度池明细（2）");
    expect(html).toContain("支付宝");
    expect(html).toContain("京东");
    expect(html).toContain("/dca?symbol=012920&amp;channel=agency&amp;account=jd");
    expect(html).toContain("查看计划");
    expect(html).toContain("共用额度范围内各基金与账户");
    expect(html).toContain("本工具待执行");
    expect(html).toContain("本基金/渠道额度变化：额度收紧");
  });

  it("独占额度行不会误称共享额度", () => {
    const value: PersonalQuota = {
      ownPlanCount: 1, shared: false, currency: "CNY", state: "ready", remaining: 80, excess: 0,
      recorded: 0, scheduled: 20, pressure: "none", pausedScope: null, pauseIsShared: false, affectedPlanCount: 0, plannedAmount: 20, quotaChange: null,
      plans: [],
      details: [{ symbol: "016452", name: "南方纳指", account: "alipay", recorded: 0, scheduled: 20 }],
    };
    const html = renderToStaticMarkup(<PersonalQuotaEstimate value={value} />);
    expect(html).toContain("该基金渠道内各账户的今日金额");
    expect(html).not.toContain("共用额度范围");
  });
});
