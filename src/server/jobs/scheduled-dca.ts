import { beijingTodayISO } from "../../lib/format";
import { reconcileDueDcaPlansD1, type ReconcileD1 } from "../ledger/reconcile-d1";
import { scheduledMarketClosure } from "../../lib/us-stock-session";

/** Cloudflare Cron runs at 00:05 UTC, or 08:05 in Beijing after D1 daily usage resets. */
export async function runScheduledDca(db: ReconcileD1, scheduledTime: Date) {
  const bizDate = beijingTodayISO(scheduledTime);
  if (scheduledMarketClosure(bizDate)) {
    console.log(JSON.stringify({ job: "dca_reconcile", bizDate, marketClosed: true, ok: true }));
    return;
  }
  const errors = await reconcileDueDcaPlansD1(db, bizDate);
  if (errors.length) throw new Error(`定投自动记账失败（${bizDate}）：${errors.join("；")}`);
  console.log(JSON.stringify({ job: "dca_reconcile", bizDate, ok: true }));
}
