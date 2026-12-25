import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { QuotaDailyStatus } from "@/server/jobs/quota-status";
import { CollectionStatus } from "./collection-status";

function render(state: QuotaDailyStatus["state"], options: Partial<QuotaDailyStatus> = {}) {
  return renderToStaticMarkup(<CollectionStatus status={{ state, date: "2026-12-14", expected: 100, accepted: 0,
    receivedAt: null, marketClosed: false, overdue: false, ...options }} />);
}
it("warns about missing, failed, overdue and incomplete uploads", () => {
  for (const state of ["failed", "missing", "collected", "partial"] as const) {
    const html = render(state, { overdue: true });
    expect(html).toContain('role="alert"');
    expect(html).toContain("待核实不代表开放或暂停申购");
  }
  expect(render("partial", { accepted: 72 })).toContain("还有 28 个渠道未收到数据");
});
it("avoids false alarms before the cutoff, on closed days and after recovery", () => {
  for (const state of ["collecting", "collected", "scheduled", "uploaded"] as const) expect(render(state)).not.toContain('role="alert"');
  expect(render("missing", { marketClosed: true, overdue: true })).toContain("美股休市");
  expect(render("missing", { marketClosed: true, overdue: true })).not.toContain('role="alert"');
});

it("lets a market closure override already received quota data", () => {
  const html = render("uploaded", { marketClosed: true, accepted: 100, expected: 100, overdue: true });
  expect(html).toContain("美股休市");
  expect(html).not.toContain("今日额度已更新");
  expect(html).not.toContain('role="alert"');
});

it("does not report healthy rules solely because the upload count is complete", () => {
  const html = renderToStaticMarkup(<CollectionStatus noCurrentRules status={{ state: "uploaded", accepted: 10, expected: 10,
    receivedAt: null, marketClosed: false, overdue: true, date: "2026-12-14" }} />);
  expect(html).toContain('role="alert"');
  expect(html).toContain("暂无可核实的场外额度");
});

it("does not show exchange-only gaps in the collection warning", () => {
  const html = renderToStaticMarkup(<CollectionStatus status={{
    state: "partial", date: "2026-12-21", accepted: 149, expected: 166,
    otcAccepted: 152, otcExpected: 152, receivedAt: null, marketClosed: false, overdue: true,
  }} />);
  expect(html).toContain("今日额度已更新");
  expect(html).toContain("已接收 152/152 个场外渠道");
  expect(html).not.toContain("未收到数据");
  expect(html).not.toContain('role="alert"');
});

it("does not warn when every OTC fund has one received channel", () => {
  const html = renderToStaticMarkup(<CollectionStatus status={{
    state: "partial", date: "2026-12-21", accepted: 144, expected: 166,
    otcAccepted: 144, otcExpected: 166, otcFundExpected: 76, otcFundCovered: 76,
    receivedAt: null, marketClosed: false, overdue: true,
  }} />);
  expect(html).toContain("今日额度已更新");
  expect(html).not.toContain("未收到数据");
  expect(html).not.toContain('role="alert"');
});

it("counts only missing OTC channels in a partial warning", () => {
  const html = renderToStaticMarkup(<CollectionStatus status={{
    state: "partial", date: "2026-12-21", accepted: 149, expected: 166,
    otcAccepted: 144, otcExpected: 152, receivedAt: null, marketClosed: false, overdue: true,
  }} />);
  expect(html).toContain("还有 8 个渠道未收到数据");
  expect(html).not.toContain("还有 17 个渠道");
});

it("shows the complete refresh and verification warning in compact mode", () => {
  const html = renderToStaticMarkup(<CollectionStatus compact status={{
    state: "partial", date: "2026-12-21", accepted: 144, expected: 166,
    otcAccepted: 144, otcExpected: 166, receivedAt: null, marketClosed: false, overdue: true,
  }} />);
  expect(html).toContain("还有 22 个渠道未收到数据。待核实不代表开放或暂停申购。请稍后刷新，并在扣款前向购买平台核实额度。");
});
