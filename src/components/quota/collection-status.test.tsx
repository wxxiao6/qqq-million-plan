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
  expect(render("partial", { accepted: 72 })).toContain("还有 28 个渠道");
});
it("avoids false alarms before the cutoff, on closed days and after recovery", () => {
  for (const state of ["collecting", "collected", "scheduled", "uploaded"] as const) expect(render(state)).not.toContain('role="alert"');
  expect(render("missing", { marketClosed: true, overdue: true })).toContain("美股休市");
  expect(render("missing", { marketClosed: true, overdue: true })).not.toContain('role="alert"');
});

it("does not report healthy rules solely because the upload count is complete", () => {
  const html = renderToStaticMarkup(<CollectionStatus noCurrentRules status={{ state: "uploaded", accepted: 10, expected: 10,
    receivedAt: null, marketClosed: false, overdue: true, date: "2026-12-14" }} />);
  expect(html).toContain('role="alert"');
  expect(html).toContain("暂无可核实的场外额度");
});
