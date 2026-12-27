import { expect, it, vi } from "vitest";
import { reconcileDueDcaPlans } from "../ledger/recent-pending";
import { startLocalDca } from "./local-dca";

vi.mock("../ledger/recent-pending", () => ({ reconcileDueDcaPlans: vi.fn(() => []) }));

it("本地只注册一次，启动补跑后在北京时间零点按日触发", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-20T15:59:59.000Z"));
    startLocalDca();
    startLocalDca();
    vi.advanceTimersByTime(999);
    expect(reconcileDueDcaPlans).toHaveBeenCalledExactlyOnceWith("2026-12-20");
    vi.advanceTimersByTime(1);
    expect(reconcileDueDcaPlans).toHaveBeenLastCalledWith("2026-12-21");
    vi.advanceTimersByTime(86400000);
    expect(reconcileDueDcaPlans).toHaveBeenCalledTimes(3);
    expect(reconcileDueDcaPlans).toHaveBeenLastCalledWith("2026-12-22");
  } finally {
    delete (globalThis as typeof globalThis & { localDcaTimer?: unknown }).localDcaTimer;
    vi.useRealTimers();
  }
});
