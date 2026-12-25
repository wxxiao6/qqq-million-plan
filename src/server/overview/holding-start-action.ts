"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { beijingTodayISO } from "@/lib/format";
import { requireUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { writeHoldingStart } from "./holding-start";

export async function saveHoldingStart(value: string | null) {
  const owner = await requireUser();
  const result = await writeHoldingStart(await fundDatabase(), owner.id, value, beijingTodayISO());
  if (result.ok) revalidatePages("/");
  return result;
}
