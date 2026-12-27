import { beijingTodayISO, shiftISO } from "@/lib/format";
import { reconcileDueDcaPlans } from "../ledger/recent-pending";

/** On local server startup catch up missed dates, then wake at Beijing midnight. */
export function startLocalDca() {
  const state = globalThis as typeof globalThis & { localDcaTimer?: ReturnType<typeof setTimeout> };
  if (state.localDcaTimer) return;
  function tick() {
    const today = beijingTodayISO();
    const midnight = Date.parse(shiftISO(today, 1) + "T00:00:00+08:00");
    state.localDcaTimer = setTimeout(tick, Math.max(0, midnight - Date.now()));
    state.localDcaTimer.unref();
    try {
      const errors = reconcileDueDcaPlans(today);
      if (errors.length) console.error("本地定投自动记账失败", errors);
    } catch (error) {
      console.error("本地定投自动记账失败", error);
    }
  }
  tick();
}
