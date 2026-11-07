import { describe, expect, it, vi } from "vitest";
import type { DcaPlanView } from "./dca";
import { runDcaStatusBatch } from "./dca-bulk-status";

const makePlan = (id: number) => ({ id }) as DcaPlanView;

describe("批量定投状态更新", () => {
  it("单项返回失败或抛错时仍继续，并分别返回成功与失败计划", async () => {
    const update = vi.fn(async (id: number) => {
      if (id === 2) return { ok: false };
      if (id === 3) throw new Error("network");
      return { ok: true };
    });
    const result = await runDcaStatusBatch([1, 2, 3, 4].map(makePlan), update);
    expect(result).toEqual({ succeeded: [1, 4], failed: [2, 3] });
    expect(update).toHaveBeenCalledTimes(4);
  });
});
