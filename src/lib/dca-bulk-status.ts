import type { DcaPlanView } from "./dca";

export async function runDcaStatusBatch<T extends { ok: boolean }>(
  plans: DcaPlanView[],
  update: (id: number) => Promise<T>,
) {
  const succeeded: number[] = [];
  const failed: number[] = [];
  for (const plan of plans) {
    try {
      const result = await update(plan.id);
      (result.ok ? succeeded : failed).push(plan.id);
    } catch {
      failed.push(plan.id);
    }
  }
  return { succeeded, failed };
}
