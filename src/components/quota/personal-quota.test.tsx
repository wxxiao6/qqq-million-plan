import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PersonalQuota } from "@/lib/personal-quota";
import { PersonalQuotaEstimate } from "./personal-quota";

const value: PersonalQuota = {
  ownPlanCount: 2, shared: true, currency: "CNY", state: "ready", remaining: 0, excess: 50,
  recorded: 250, scheduled: 800, pressure: "over_limit", pausedScope: null, pauseIsShared: false,
  affectedPlanCount: 80, plannedAmount: 800, quotaChange: null,
  details: [
    { symbol: "A", name: "基金 A", account: "alipay", recorded: 150, scheduled: 400 },
    { symbol: "C", name: "基金 C", account: "jd", recorded: 100, scheduled: 400 },
  ],
  plans: [
    { id: 1, symbol: "A", name: "基金 A", channel: "agency", account: "alipay", amount: 10, frequency: "daily", weekday: null, monthDay: null, nextDebitDate: "2026-11-04" },
    { id: 2, symbol: "C", name: "基金 C", channel: "agency", account: "jd", amount: 10, frequency: "daily", weekday: null, monthDay: null, nextDebitDate: "2026-11-04" },
  ],
};

describe("额度雷达的个人额度明细", () => {
  it("说明共用池超额影响，并把不同基金计划链接回各自平台账户", () => {
    const html = renderToStaticMarkup(<PersonalQuotaEstimate value={value} />);
    expect(html).toContain("该额度池今日预计超出");
    expect(html).toContain("关联 80 条进行中计划");
    expect(html).toContain("支付宝");
    expect(html).toContain("京东");
    expect(html).toContain("/dca?symbol=A&amp;channel=agency&amp;account=alipay");
    expect(html).toContain("/dca?symbol=C&amp;channel=agency&amp;account=jd");
  });
});
