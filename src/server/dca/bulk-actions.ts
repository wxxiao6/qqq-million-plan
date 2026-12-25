"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { beijingTodayISO } from "@/lib/format";
import type { DcaBulkSelection, DcaBulkSource } from "@/lib/dca-bulk";
import { requireUser } from "../auth/context";
import { fundDatabase } from "../funds/database";
import { commitDcaBulk, previewDcaBulk } from "./bulk";

export async function previewDcaBulkAction(source: DcaBulkSource) {
  const user = await requireUser();
  try { return { ok: true as const, ...await previewDcaBulk(await fundDatabase(), source, beijingTodayISO(), user.id) }; }
  catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "暂时无法预览定投计划" }; }
}

export async function commitDcaBulkAction(source: DcaBulkSource, selections: DcaBulkSelection[], previewedOn: string) {
  const user = await requireUser();
  try {
    const outcomes = await commitDcaBulk(await fundDatabase(), source, selections, previewedOn, beijingTodayISO(), user.id);
    if (outcomes.some((outcome) => outcome.state === "created")) {
      for (const path of ["/", "/dca", "/records", "/holdings", "/holdings/overview", "/holdings/manage", "/quota"]) revalidatePages(path);
    }
    return { ok: true as const, outcomes };
  } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "暂时无法批量保存" }; }
}
