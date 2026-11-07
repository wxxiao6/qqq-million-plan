import { describe, expect, it } from "vitest";
import { resolveDcaFormDefaults } from "./dca-form-defaults";
import type { DcaShareCandidate } from "./dca";

const candidates: DcaShareCandidate[] = [
  { symbol: "012920", shareClass: "C", name: "示例纳指C", key: "012920:C", directStatus: "open", agencyStatus: "open" },
  { symbol: "016452", shareClass: "A", name: "另一纳指A", key: "016452:A", directStatus: "unavailable", agencyStatus: "open" },
];

describe("定投表单默认上下文", () => {
  it("新建时优先使用链接中的基金、渠道和合法账户", () => {
    expect(resolveDcaFormDefaults({ candidates, defaultChannelKind: "agency", defaultAccount: "jd", defaultSymbol: "012920", draftChannelKind: "direct", draftAccount: "gf_direct" }))
      .toEqual({ channelKind: "agency", account: "jd", share: "012920:C" });
  });

  it("非法链接账户会回退到合法草稿账户，错误渠道的基金不预选", () => {
    expect(resolveDcaFormDefaults({ candidates, defaultChannelKind: "agency", defaultAccount: "gf_direct", defaultSymbol: "012920", draftAccount: "alipay" }))
      .toEqual({ channelKind: "agency", account: "alipay", share: "012920:C" });
    expect(resolveDcaFormDefaults({ candidates, defaultChannelKind: "direct", defaultAccount: "jd", defaultSymbol: "016452" }))
      .toEqual({ channelKind: "direct", account: "gf_direct", share: "" });
  });

  it("编辑时现有计划渠道、账户和基金优先于链接与草稿", () => {
    expect(resolveDcaFormDefaults({ candidates, plan: { channelKind: "agency", account: "jd", symbol: "016452", shareClass: "A" }, defaultChannelKind: "direct", defaultAccount: "cmb", defaultSymbol: "012920", draftAccount: "alipay" }))
      .toEqual({ channelKind: "agency", account: "jd", share: "016452:A" });
  });
});
