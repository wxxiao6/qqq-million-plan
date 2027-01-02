"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { requireUser } from "@/server/auth/context";
import type { DraftStatementRow } from "@/lib/reconciliation-csv";
import { investmentRecordsD1 } from "./read";
import { applyReconciliation, previewReconciliation } from "./reconciliation";

export async function previewPlatformReconciliation(rows: DraftStatementRow[], positionId?: number) {
  const user = await requireUser();
  return previewReconciliation(user.id, rows, await investmentRecordsD1(), undefined, positionId);
}

export async function confirmPlatformReconciliation(rows: DraftStatementRow[], stamp: string, positionId?: number) {
  const user = await requireUser();
  const result = await applyReconciliation(user.id, rows, stamp, await investmentRecordsD1(), undefined, positionId);
  if (result.ok) {
    for (const path of ["/records", "/dca", "/holdings", "/holdings/manage", "/", "/quota"]) revalidatePages(path);
  }
  return result;
}
