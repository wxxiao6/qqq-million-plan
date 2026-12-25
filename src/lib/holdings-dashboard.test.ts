import { describe, expect, it } from "vitest";
import type { PositionDetail } from "@/server/ledger";
import { compareHoldingCategories, filterHoldingPositions, filterHoldingPurchaseScope, fundIncomeDate, groupHoldingChannels, groupNasdaqHoldings, isQdiiFund, sortHoldingGroups, summarizeNasdaqHoldings } from "./holdings-dashboard";

function row(input: Partial<PositionDetail> & Pick<PositionDetail, "id" | "symbol" | "status">): PositionDetail {
  return {
    account: "alipay", exposure: "nasdaq", shares: 10, cost: 100, note: null,
    recordedOn: null, expectedConfirmOn: null, dcaPlanId: null, cashDebited: 100,
    feeAmount: 0, tNav: null, confirmedOn: null, executionOn: null, nav: 12,
    cutoffPeriod: null, tDate: null, orderOrigin: null, closedOn: null,
    navAsOf: "2026-10-08", marketValue: 120, holdingPnl: 20, today: 2,
    ...input,
  };
}

describe("持仓管理汇总", () => {
  it("持仓平台范围合并同一管理人的份额并保留未识别分组", () => {
    const rows = [
      row({ id: 1, symbol: "016452", status: "settled", account: "gf_direct" }),
      row({ id: 2, symbol: "016453", status: "pending", account: "gf_direct" }),
      row({ id: 3, symbol: "016452", status: "settled", account: "jd" }),
      row({ id: 4, symbol: "999991", status: "settled", account: "gf_direct" }),
    ];
    const managers = { "016452": "南方基金管理股份有限公司", "016453": "南方基金" };
    const scoped = (account: string) => filterHoldingPurchaseScope(rows, managers, account).map(({ id }) => id);
    expect(scoped("direct:南方基金")).toEqual([1, 2]);
    expect(scoped("direct:__unknown__")).toEqual([4]);
    expect(scoped("gf_direct")).toEqual([1, 2, 4]);
    expect(scoped("agency")).toEqual([3]);
  });

  it("组合单日收益按展示日期归集，不混加不同日期的收益", () => {
    const groups = groupNasdaqHoldings([
      row({ id: 1, symbol: "021778", status: "settled", navAsOf: "2026-10-08", today: 242.18 }),
      row({ id: 2, symbol: "016452", status: "settled", navAsOf: "2026-10-09", today: 10 }),
    ], {});
    expect(summarizeNasdaqHoldings(groups)).toMatchObject({ incomeDate: "2026-10-12", today: 10, incomeFundCount: 1, datedIncomeFundCount: 2 });
    expect(summarizeNasdaqHoldings([])).toMatchObject({ incomeDate: null, today: null });
  });

  it("008986 的收益日期与当日净值一致，QDII 仍顺延到下一个工作日", () => {
    const groups = groupNasdaqHoldings([
      row({ id: 1, symbol: "008986", exposure: "fund", status: "settled", navAsOf: "2026-11-02", today: -333.18 }),
      row({ id: 2, symbol: "016452", status: "settled", navAsOf: "2026-10-30", today: -901.90 }),
    ], { "008986": "广发上海金ETF联接A", "016452": "南方纳斯达克100指数发起(QDII)A" }, { "008986": false, "016452": true });
    expect(groups[0]).toMatchObject({ isQdii: false, navAsOf: "2026-11-02", incomeDate: "2026-11-02", today: -333.18, marketValue: 120 });
    expect(groups[1]).toMatchObject({ isQdii: true, navAsOf: "2026-10-30", incomeDate: "2026-11-02", today: -901.90 });
    expect(summarizeNasdaqHoldings(groups)).toMatchObject({ incomeDate: "2026-11-02", incomeFundCount: 2 });
    expect(summarizeNasdaqHoldings(groups).today).toBeCloseTo(-1235.08);
  });

  it("相同净值日期的 QDII 与非 QDII 收益不归到同一个展示日", () => {
    const groups = groupNasdaqHoldings([
      row({ id: 1, symbol: "008986", exposure: "fund", status: "settled", navAsOf: "2026-11-02", today: -333.18 }),
      row({ id: 2, symbol: "016452", status: "settled", navAsOf: "2026-11-02", today: 10 }),
    ], {}, { "008986": false, "016452": true });
    expect(summarizeNasdaqHoldings(groups)).toMatchObject({ incomeDate: "2026-11-03", today: 10, incomeFundCount: 1, datedIncomeFundCount: 2 });
    expect(summarizeNasdaqHoldings(groups.slice(0, 1))).toMatchObject({ incomeDate: "2026-11-02", today: -333.18, incomeFundCount: 1 });
  });

  it("QDII 根据基金类型、名称与已知纳指目录识别，不把其他基金一律视作非 QDII", () => {
    expect(isQdiiFund("广发上海金ETF联接A", "指数型-其他", false)).toBe(false);
    expect(isQdiiFund("南方中证500ETF联接(LOF)A", "指数型-股票", false)).toBe(false);
    expect(isQdiiFund("全球股票指数", "QDII-股票", false)).toBe(true);
    expect(isQdiiFund("海外指数(QDII)A", null, false)).toBe(true);
    expect(isQdiiFund("国泰纳斯达克100指数", "index", true)).toBe(true);
    expect(fundIncomeDate(null, true)).toBeNull();
    expect(fundIncomeDate(null, false)).toBeNull();
    expect(fundIncomeDate("2026-10-30", false)).toBe("2026-10-30");
    expect(fundIncomeDate("2026-10-30", true)).toBe("2026-11-02");
    const [otherQdii] = groupNasdaqHoldings([
      row({ id: 1, symbol: "999993", exposure: "fund", status: "settled", navAsOf: "2026-10-30" }),
    ], { "999993": "全球股票指数" }, { "999993": true });
    expect(otherQdii.incomeDate).toBe("2026-11-02");
  });
  it("按基金合并账户，区分已确认市值和在途资金", () => {
    const groups = groupNasdaqHoldings([
      row({ id: 1, symbol: "016452", status: "settled" }),
      row({ id: 2, symbol: "016452", status: "pending", marketValue: null, holdingPnl: null, today: null, cashDebited: 50 }),
      row({ id: 3, symbol: "019441", status: "settled", nav: null, navAsOf: null, marketValue: null, holdingPnl: null, today: null }),
      row({ id: 4, symbol: "GOLD", status: "settled", exposure: "gold" }),
    ], { "016452": "南方纳指" });
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ name: "南方纳指", settledCount: 1, pendingCount: 1, marketValue: 120, pendingCash: 50 });
    expect(summarizeNasdaqHoldings(groups)).toMatchObject({ cost: 200, marketValue: 120, holdingPnl: 20, pendingCash: 50, unvaluedCount: 1 });
  });

  it("展开基金按销售渠道汇总实际持有，在途记录留在对应渠道", () => {
    const channels = groupHoldingChannels([
      row({ id: 1, symbol: "016452", account: "alipay", status: "settled", shares: 10, cost: 100, marketValue: 120, holdingPnl: 20, today: 2 }),
      row({ id: 2, symbol: "016452", account: "alipay", status: "settled", shares: 5, cost: 50, marketValue: 60, holdingPnl: 10, today: 1 }),
      row({ id: 3, symbol: "016452", account: "jd", status: "pending", shares: null, cost: 40, cashDebited: 40, marketValue: null, holdingPnl: null, today: null }),
    ]);
    expect(channels).toHaveLength(2);
    expect(channels[0]).toMatchObject({ account: "alipay", settledPositions: expect.anything(), shares: 15, cost: 150, marketValue: 180, holdingPnl: 30, pendingCash: 0 });
    expect(channels[1]).toMatchObject({ account: "jd", settledPositions: [], pendingPositions: expect.anything(), shares: null, cost: 0, pendingCash: 40 });
  });

  it("持仓单价按已确认成本与总份额加权，待确认和失败记录不参与", () => {
    const [channel] = groupHoldingChannels([
      row({ id: 1, symbol: "016452", status: "settled", cost: 100, shares: 10 }),
      row({ id: 2, symbol: "016452", status: "settled", cost: 100, shares: 5 }),
      row({ id: 3, symbol: "016452", status: "pending", cost: 400, shares: null, cashDebited: 410, marketValue: null }),
      row({ id: 4, symbol: "016452", status: "failed", cost: 900, shares: 900, cashDebited: 900 }),
    ]);
    expect(channel).toMatchObject({ cost: 200, shares: 15, pendingCash: 410 });
    expect(channel.unitCost).toBeCloseTo(200 / 15);
  });

  it("未确认、缺份额或零份额时不显示误导性的持仓单价", () => {
    for (const position of [
      row({ id: 1, symbol: "016452", status: "pending", shares: null }),
      row({ id: 2, symbol: "016452", status: "settled", shares: null }),
      row({ id: 3, symbol: "016452", status: "settled", shares: 0 }),
    ]) expect(groupHoldingChannels([position])[0].unitCost).toBeNull();
  });

  it("只有待确认资金时不将其计入持仓市值或收益", () => {
    const rows = [
      row({ id: 1, symbol: "016452", status: "pending", shares: null, cashDebited: 40, marketValue: null, holdingPnl: null, today: null }),
    ];
    expect(groupHoldingChannels(rows)[0]).toMatchObject({ cost: 0, unitCost: null, shares: null, marketValue: null, holdingPnl: null, today: null, pendingCash: 40 });
    expect(summarizeNasdaqHoldings(groupNasdaqHoldings(rows, {}))).toMatchObject({
      marketValue: null, holdingPnl: null, gainRate: null, pendingCount: 1, pendingCash: 40,
    });
  });

  it("区分按净值估算、平台确认和录入持仓，估值不全时不计算收益率", () => {
    const rows = [
      row({ id: 1, symbol: "016452", status: "settled", autoGenerated: true, executionOn: "2026-10-06", confirmedOn: "2026-10-08", tNav: 10 }),
      row({ id: 2, symbol: "016452", status: "settled", autoGenerated: true, executionOn: "2026-10-06", confirmedOn: "2026-10-08" }),
      row({ id: 3, symbol: "016452", status: "settled" }),
      row({ id: 4, symbol: "008986", exposure: "fund", status: "settled", orderOrigin: "manual", executionOn: "2026-10-06", confirmedOn: "2026-10-08", tNav: 10 }),
      row({ id: 5, symbol: "016452", status: "settled", nav: null, navAsOf: null, marketValue: null, holdingPnl: null, today: null }),
      row({ id: 6, symbol: "019547", status: "failed", cashDebited: 200 }),
    ];
    const summary = (matching: PositionDetail[]) => summarizeNasdaqHoldings(groupNasdaqHoldings(matching, {}));
    expect(summary(rows)).toMatchObject({
      fundCount: 2, marketValue: 480, holdingPnl: 80, cost: 500, gainRate: null, navAsOf: "2026-10-08",
      estimatedCount: 2, confirmedCount: 1, recordedCount: 2, pendingCash: 0, unvaluedCount: 1,
    });
    expect(summary(rows.slice(0, 4)).gainRate).toBe(0.2);
  });
});


describe("持仓筛选与总览", () => {
  const positions = [
    row({ id: 1, symbol: "016452", account: "alipay", status: "settled", cost: 100, marketValue: 120, holdingPnl: 20, today: 2 }),
    row({ id: 2, symbol: "016452", account: "jd", status: "settled", cost: 200, marketValue: 230, holdingPnl: 30, today: 3 }),
    row({ id: 3, symbol: "016452", account: "jd", status: "pending", shares: null, cost: 40, cashDebited: 40, marketValue: null, holdingPnl: null, today: null }),
    row({ id: 4, symbol: "021778", account: "jd", status: "settled", cost: 300, marketValue: 340, holdingPnl: 40, today: 4 }),
  ];
  const names = { "016452": "南方纳指", "021778": "广发纳指" };
  it("按账户筛选后汇总仅包含该账户的持仓和在途资金", () => {
    const filtered = filterHoldingPositions(positions, names, "", "jd");
    const summary = summarizeNasdaqHoldings(groupNasdaqHoldings(filtered, names));
    expect(summary).toMatchObject({ fundCount: 2, settledCount: 2, cost: 500, marketValue: 570, holdingPnl: 70, today: 7, pendingCash: 40, pendingCount: 1 });
  });
  it("基金名称或代码与账户共同筛选，空结果不会保留旧的汇总", () => {
    const byName = filterHoldingPositions(positions, names, " 南方 ", "jd");
    expect(summarizeNasdaqHoldings(groupNasdaqHoldings(byName, names))).toMatchObject({ fundCount: 1, cost: 200, marketValue: 230, pendingCash: 40 });
    expect(filterHoldingPositions(positions, names, "016452", "jd")).toEqual(byName);
    const empty = summarizeNasdaqHoldings(groupNasdaqHoldings(filterHoldingPositions(positions, names, "不存在", "jd"), names));
    expect(empty).toMatchObject({ fundCount: 0, settledCount: 0, cost: 0, marketValue: null, holdingPnl: null, pendingCash: 0 });
    expect(filterHoldingPositions(positions, { ...names, "021778": "另一个基金 016452" }, "016452", "jd")).toEqual(byName);
  });
});

describe("持仓排序", () => {
  const groups = groupNasdaqHoldings([
    row({ id: 1, symbol: "001", status: "settled", cost: 1000, marketValue: 1100, holdingPnl: 100, today: -10, navAsOf: "2026-10-30" }),
    row({ id: 2, symbol: "002", status: "settled", cost: 100, marketValue: 130, holdingPnl: 30, today: 5, navAsOf: "2026-11-02" }),
    row({ id: 3, symbol: "002", status: "pending", shares: null, marketValue: null, holdingPnl: null, today: null, cashDebited: 2000 }),
    row({ id: 4, symbol: "003", status: "settled", cost: 100, marketValue: 80, holdingPnl: -20, today: -2, navAsOf: "2026-10-29" }),
    row({ id: 5, symbol: "004", status: "settled", nav: null, navAsOf: null, marketValue: null, holdingPnl: null, today: null }),
  ], {});

  it("持有收益与收益率分别排序，收益率不受待确认资金影响", () => {
    expect(sortHoldingGroups(groups, "gain").map((group) => group.symbol)).toEqual(["001", "002", "003", "004"]);
    expect(sortHoldingGroups(groups, "gainRate").map((group) => group.symbol)).toEqual(["002", "001", "003", "004"]);
  });

  it("市值排序不含待确认资金，单日收益与净值日期独立排序", () => {
    expect(sortHoldingGroups(groups, "value").map((group) => group.symbol)).toEqual(["001", "002", "003", "004"]);
    expect(sortHoldingGroups(groups, "dayGain").map((group) => group.symbol)).toEqual(["002", "003", "001", "004"]);
    expect(sortHoldingGroups(groups, "navDate").map((group) => group.symbol)).toEqual(["002", "001", "003", "004"]);
    expect(groups.map((group) => group.symbol)).toEqual(["001", "002", "003", "004"]);
  });

  it("成本为零或估值不完整时不计算收益率，相同值按代码稳定排序", () => {
    const incomplete = groupNasdaqHoldings([
      row({ id: 1, symbol: "003", status: "settled", cost: 0, holdingPnl: 100 }),
      row({ id: 2, symbol: "002", status: "settled", cost: 100, holdingPnl: 10 }),
      row({ id: 3, symbol: "002", status: "settled", cost: 100, marketValue: null, holdingPnl: null, today: null, navAsOf: null }),
      row({ id: 4, symbol: "001", status: "settled", cost: 100, holdingPnl: -10 }),
    ], {});
    expect(sortHoldingGroups(incomplete, "gainRate").map((group) => group.symbol)).toEqual(["001", "002", "003"]);
    expect(sortHoldingGroups(incomplete, "dayGain").map((group) => group.symbol)).toEqual(["001", "002", "003"]);
  });
});

describe("持仓分类对比", () => {
  const names = { "016452": "南方纳斯达克100", "008986": "广发上海金", "007721": "天弘标普500" };
  it("同一基金跨平台去重，仓位与收益按金额合并，待确认只列笔数", () => {
    const rows = [
      row({ id: 1, symbol: "016452", status: "settled", marketValue: 180 }),
      row({ id: 2, symbol: "016452", status: "settled", account: "jd", marketValue: 120, cost: 150 }),
      row({ id: 3, symbol: "008986", status: "settled", marketValue: 100, cost: 125 }),
      row({ id: 4, symbol: "007721", status: "pending", marketValue: 2000 }),
      row({ id: 5, symbol: "016452", status: "pending", cashDebited: 1000 }),
      row({ id: 6, symbol: "900000", status: "failed" }),
    ];
    const { categories, total } = compareHoldingCategories(groupNasdaqHoldings(rows, names));
    expect(total).toMatchObject({ marketValue: 400, holdingPnl: 25, pendingCount: 2 });
    expect(categories).toMatchObject([
      { key: "nasdaq", heldFunds: 1, share: 0.75, summary: { holdingPnl: 50, gainRate: 0.2, pendingCount: 1 } },
      { key: "sp500", heldFunds: 0, share: null, summary: { marketValue: null, holdingPnl: null, gainRate: null } },
      { key: "gold", heldFunds: 1, share: 0.25, summary: { holdingPnl: -25, gainRate: -0.2 } },
    ]);
    const jd = filterHoldingPurchaseScope(rows, {}, "jd");
    expect(compareHoldingCategories(groupNasdaqHoldings(jd, names)).categories).toMatchObject([
      { key: "nasdaq", share: 1, summary: { marketValue: 120, holdingPnl: -30 } },
    ]);
  });

  it("部分缺估值时仅合计已估值损益，不生成该类收益率，也不遗漏其他类别", () => {
    const groups = groupNasdaqHoldings([
      row({ id: 1, symbol: "016452", status: "settled" }),
      row({ id: 2, symbol: "016452", status: "settled", marketValue: null }),
      row({ id: 3, symbol: "888888", exposure: "fund", status: "settled", marketValue: null }),
      row({ id: 4, symbol: "008986", status: "settled", marketValue: 0 }),
    ], names);
    expect(compareHoldingCategories(groups).categories).toMatchObject([
      { key: "nasdaq", share: 1, summary: { marketValue: 120, holdingPnl: 20, unvaluedCount: 1, gainRate: null } },
      { key: "gold", share: 0, summary: { marketValue: 0, holdingPnl: -100, gainRate: -1 } },
      { key: "fund", share: null, summary: { marketValue: null, unvaluedCount: 1, gainRate: null } },
    ]);
  });

  it("空组合或市值合计为零时不显示虚假的仓位", () => {
    expect(compareHoldingCategories([]).categories).toEqual([]);
    const groups = groupNasdaqHoldings([row({ id: 1, symbol: "008986", status: "settled", marketValue: 0 })], names);
    expect(compareHoldingCategories(groups).categories[0].share).toBeNull();
  });
});
