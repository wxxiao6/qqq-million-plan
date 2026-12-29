import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { QuotaDailyStatus } from "@/server/jobs/quota-status";
import { CollectionStatus } from "./collection-status";

const receipt: QuotaDailyStatus = {
  date: "2026-12-29", state: "partial", marketClosed: false, overdue: true,
  accepted: 134, expected: 166, otcAccepted: 134, otcExpected: 152,
  otcFundCovered: 70, otcFundExpected: 76, receivedAt: "2026-12-29T02:11:16Z",
};
const coverage = { scope: "纳指 100 · 场外基金", missingCny: 1, missingUsd: 4 };

function render(state: QuotaDailyStatus["state"], options: Partial<QuotaDailyStatus> = {}) {
  return renderToStaticMarkup(<CollectionStatus status={{ ...receipt, state, ...options }} coverage={coverage} />);
}

it.each([false, true])("reports only unverified shares and the receipt time (compact=%s)", (compact) => {
  const html = renderToStaticMarkup(<CollectionStatus compact={compact} status={receipt} coverage={coverage} />);
  expect(html).toContain(compact ? "is-warning" : 'role="alert"');
  expect(html).toContain("今日有 5 只基金份额待核实");
  expect(html).toContain(coverage.scope);
  expect(html).toContain("人民币 1 只、美元 4 只");
  expect(html).toContain("待核实不代表开放或暂停申购");
  expect(html).toContain("全站最近接收 2026-12-29 10:11（北京时间）");
  expect(html).not.toMatch(/渠道|直销|代销|134|152|06:00|稍后刷新/);
});

it("does not warn for a fully verified selection even when global receipts are partial", () => {
  const html = renderToStaticMarkup(<CollectionStatus status={receipt}
    coverage={{ ...coverage, missingCny: 0, missingUsd: 0 }} />);
  expect(html).toContain("今日额度已更新");
  expect(html).not.toMatch(/alert|待核实|渠道/);
  expect(renderToStaticMarkup(<CollectionStatus status={receipt} coverage={null} />)).toBe("");
});

it("does not equate full upload coverage with verified rules", () => {
  const html = render("uploaded", { accepted: 166, otcAccepted: 152, otcFundCovered: 76 });
  expect(html).toContain('role="alert"');
  expect(html).toContain("今日有 5 只基金份额待核实");
});

it("preserves collection states before and after the cutoff", () => {
  const waiting = renderToStaticMarkup(<CollectionStatus compact
    status={{ ...receipt, state: "collecting", receivedAt: null }} coverage={null} />);
  expect(waiting).toContain("今日额度采集中");
  expect(waiting).not.toContain("<details");
  for (const [state, label] of [
    ["scheduled", "今日额度待更新"], ["collecting", "今日额度采集中"], ["collected", "采集完成，等待上传"],
  ] as const) {
    const html = render(state, { overdue: false, receivedAt: null });
    expect(html).toContain(label);
    expect(html).not.toMatch(/role="alert"|待核实|最近接收|06:00/);
  }
  for (const [state, label] of [
    ["missing", "尚未收到今日额度"], ["failed", "今日额度采集失败"], ["collected", "额度已采集，尚未收到上传数据"],
  ] as const) {
    const html = render(state);
    expect(html).toContain(label);
    expect(html).toContain('role="alert"');
    expect(html).not.toMatch(/渠道|稍后刷新/);
  }
});

it("lets a market closure override receipt and verification status", () => {
  for (const state of ["missing", "partial", "uploaded"] as const) {
    const html = render(state, { marketClosed: true });
    expect(html).toContain("美股休市");
    expect(html).not.toMatch(/今日额度已更新|待核实|role="alert"/);
  }
});
