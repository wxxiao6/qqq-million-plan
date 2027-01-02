"use server";

import { resolveQuotaReview, type ReviewInput } from "./quota-review";
import { requireUser } from "@/server/auth/context";
import { revalidatePages } from "@/server/revalidate-pages";
import type { DcaExecutionInput, DcaInput } from "@/lib/dca";
import { validateDcaCreation, type DcaCreationMode } from "@/lib/dca-creation";
import { beijingTodayISO } from "@/lib/format";
import { correctDcaExecutionD1, recordPlanExecutionD1, removeDcaPlanD1, setDcaPlanStatusD1 } from "./write-d1";
import { createDcaPlanD1 } from "./create-d1";
import { readCandidatesD1 } from "./read-d1";
import { closuresSql } from "./revision-storage";
import { fundDatabase } from "../funds/database";
import { cancelDcaRevision, saveDcaRevision } from "./revisions";
import type { ReconcileD1 } from "../ledger/reconcile-d1";
import {
  getDcaBoard,
  correctDcaExecution,
  removeDcaPlan,
  recordPlanExecution,
  setDcaPlanStatus,
  upsertDcaPlan,
  type DcaWriteResult,
} from "./index";

export type ActionResult = { ok: true } | { ok: false; error: string };

function touch() {
  revalidatePages("/");
  revalidatePages("/dca");
  revalidatePages("/records");
  revalidatePages("/holdings");
  revalidatePages("/holdings/overview");
  revalidatePages("/holdings/manage");
  revalidatePages("/quota");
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

export async function loadDcaCandidates() {
  const user = await requireUser();
  return process.env.CLOUDFLARE_RUNTIME === "1"
    ? readCandidatesD1(await cloudDatabase())
    : getDcaBoard(user.id).candidates;
}

export async function saveDcaPlan(
  input: DcaInput & { id?: number; effectiveOn?: string; expectedRevision?: number; creationMode?: DcaCreationMode; confirmedBackfill?: { count: number; total: number; through: string } },
): Promise<ActionResult> {
  const user = await requireUser();
  if (input.id) return toAction(await saveDcaRevision(await fundDatabase(), {
    ...input, id: input.id, effectiveOn: input.effectiveOn ?? "", expectedRevision: input.expectedRevision ?? -1,
  }, undefined, user.id));
  let closedDays: string[] = [];
  if (input.creationMode === "history") {
    const db = await fundDatabase();
    const [calendar] = await db.batch([db.prepare(`SELECT ${closuresSql("f.code", "f.share_class", "?")} AS days
      FROM nasdaq_funds f WHERE f.code=? AND f.share_class=?`).bind(input.channelKind, input.symbol.trim(), input.shareClass)]);
    closedDays = JSON.parse((calendar.results[0] as { days: string } | undefined)?.days ?? "[]");
  }
  const error = validateDcaCreation(input, beijingTodayISO(), closedDays);
  if (error) return { ok: false, error };
  if (process.env.CLOUDFLARE_RUNTIME === "1") return toAction(await createDcaPlanD1(await cloudDatabase(), input, undefined, user.id));
  return toAction(upsertDcaPlan(input, { importPastPending: true, userId: input.platformKey ? user.id : undefined }));
}

export async function cancelDcaRevisionAction(id: number, effectiveOn: string, expectedRevision: number): Promise<ActionResult> {
  const user = await requireUser();
  return toAction(await cancelDcaRevision(await fundDatabase(), id, effectiveOn, expectedRevision, undefined, user.id));
}

export async function saveDcaExecution(planId: number, execution: DcaExecutionInput): Promise<ActionResult> {
  const user = await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await recordPlanExecutionD1(await cloudDatabase(), planId, execution, user.id) : recordPlanExecution(planId, execution, user.id));
}

async function changeRecordingStatus(id: number, status: "active" | "paused"): Promise<ActionResult> {
  const user = await requireUser();
  const db = await fundDatabase();
  const [owned] = await db.batch([db.prepare("SELECT 1 FROM dca_plans WHERE id=? AND user_id=? AND exposure='nasdaq'").bind(id, user.id)]);
  if (!owned.results.length) return { ok: false, error: "找不到该定投计划" };
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await setDcaPlanStatusD1(db, id, status) : setDcaPlanStatus(id, status));
}

export async function pauseDcaPlan(id: number): Promise<ActionResult> {
  return changeRecordingStatus(id, "paused");
}

export async function resumeDcaPlan(id: number): Promise<ActionResult> {
  return changeRecordingStatus(id, "active");
}

export async function endDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await setDcaPlanStatusD1(await cloudDatabase(), id, "ended") : setDcaPlanStatus(id, "ended"));
}

export async function deleteDcaPlan(id: number): Promise<ActionResult> {
  await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1" ? await removeDcaPlanD1(await cloudDatabase(), id) : removeDcaPlan(id));
}

export async function correctDcaExecutionAction(input: Parameters<typeof correctDcaExecution>[0]): Promise<ActionResult> {
  const user = await requireUser();
  return toAction(process.env.CLOUDFLARE_RUNTIME === "1"
    ? await correctDcaExecutionD1(await cloudDatabase(), input, [], user.id)
    : correctDcaExecution(input, user.id));
}

export async function resolveQuotaReviewAction(input: ReviewInput): Promise<ActionResult> {
  const user = await requireUser();
  const result = await resolveQuotaReview(await fundDatabase(), user.id, input);
  if (result.ok) touch();
  return result;
}
