"use server";

import { requireUser } from "@/server/auth/context";
import { revalidatePath } from "next/cache";
import type { DcaExecutionInput, DcaInput } from "@/lib/dca";
import { validateDcaCreation, type DcaCreationMode } from "@/lib/dca-creation";
import { beijingTodayISO } from "@/lib/format";
import { correctDcaExecutionD1, recordPlanExecutionD1, removeDcaPlanD1, setDcaPlanStatusD1 } from "./write-d1";
import { createDcaPlanD1 } from "./create-d1";
import { editDcaPlanD1 } from "./edit-d1";
import { writeDcaMonthlyBudget } from "./monthly-budget";
import { parseDcaMonthlyBudget } from "@/lib/dca-budget";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import {
  correctDcaExecution,
  removeDcaPlan,
  recordPlanExecution,
  setDcaPlanStatus,
  upsertDcaPlan,
  type DcaWriteResult,
} from "./index";

export type ActionResult = { ok: true } | { ok: false; error: string };

function touch() {
  revalidatePath("/dca");
  revalidatePath("/holdings");
  revalidatePath("/holdings/overview");
  revalidatePath("/holdings/manage");
  revalidatePath("/quota");
  revalidatePath("/records");
}

function toAction(result: DcaWriteResult): ActionResult {
  if (!result.ok) return result;
  touch();
  return { ok: true };
}

async function cloudDatabase(): Promise<ReconcileD1> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: ReconcileD1 }).DB;
}

export async function saveDcaPlan(
  input: DcaInput & { id?: number; creationMode?: DcaCreationMode; confirmedBackfill?: { count: number; total: number; through: string } },
): Promise<ActionResult> {
  const user = await requireUser();
  if (!input.id) {
    const error = validateDcaCreation(input, beijingTodayISO());
    if (error) return { ok: false, error };
  }
  if (process.env.CLOUDFLARE_RUNTIME === "1") return toAction(input.id
    ? await editDcaPlanD1(await cloudDatabase(), { ...input, id: input.id }, undefined, user.id)
    : await createDcaPlanD1(await cloudDatabase(), input, undefined, user.id));
  return toAction(upsertDcaPlan(input, { importPastPending: !input.id }, user.id));
}

export async function saveDcaExecution(planId: number, execution: DcaExecutionInput): Promise<ActionResult> {
  const user = await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await recordPlanExecutionD1(await cloudDatabase(), planId, execution, user.id) : recordPlanExecution(planId, execution, user.id));
}

export async function pauseDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await setDcaPlanStatusD1(await cloudDatabase(), id, "paused") : setDcaPlanStatus(id, "paused"));
}

export async function resumeDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await setDcaPlanStatusD1(await cloudDatabase(), id, "active") : setDcaPlanStatus(id, "active"));
}

export async function endDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await setDcaPlanStatusD1(await cloudDatabase(), id, "ended") : setDcaPlanStatus(id, "ended"));
}

export async function deleteDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await removeDcaPlanD1(await cloudDatabase(), id) : removeDcaPlan(id));
}

export async function saveDcaMonthlyBudget(rawAmount: number | null): Promise<ActionResult> {
  const user = await requireUser();
  if (rawAmount !== null && parseDcaMonthlyBudget(rawAmount) === null) {
    return { ok: false, error: "月预算需为 1 至 1,000,000,000 元之间的金额" };
  }
  const amount = rawAmount === null ? null : parseDcaMonthlyBudget(rawAmount);
  await writeDcaMonthlyBudget(user.id, amount);
  revalidatePath("/dca");
  revalidatePath("/");
  return { ok: true };
}

export async function correctDcaExecutionAction(input: Parameters<typeof correctDcaExecution>[0]): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await correctDcaExecutionD1(await cloudDatabase(), input) : correctDcaExecution(input));
}
