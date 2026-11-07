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
  it("区分共享池暂停、单基金暂停和未知额度，不暗示外部计划已暂停", () => {
    const poolPaused = renderToStaticMarkup(<PersonalQuotaEstimate value={{ ...value, state: "paused", remaining: null, excess: 0, pressure: "paused", pausedScope: "pool", pauseIsShared: true }} />);
    expect(poolPaused).toContain("该共用额度池暂停申购");
    expect(poolPaused).toContain("涉及 80 条进行中计划");
    const memberPaused = renderToStaticMarkup(<PersonalQuotaEstimate value={{ ...value, state: "paused", remaining: null, excess: 0, pressure: "paused", pausedScope: "member", pauseIsShared: false, affectedPlanCount: 40 }} />);
    expect(memberPaused).toContain("该基金/渠道暂停申购");
    expect(memberPaused).not.toContain("该共用额度池暂停申购");
    const unknown = renderToStaticMarkup(<PersonalQuotaEstimate value={{ ...value, state: "unknown", remaining: null, excess: 0, pressure: "unknown", pausedScope: null, affectedPlanCount: 80 }} />);
    expect(unknown).toContain("额度状态或覆盖不完整，无法判断 80 条计划");
    for (const html of [poolPaused, memberPaused, unknown]) {
      expect(html).toContain("不会自动暂停外部平台扣款");
    }
  });
});
