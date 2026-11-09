"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "../auth/context";
import { fundDatabase } from "../funds/database";
import { writeDcaBudget } from "./budget";

export async function saveDcaBudget(input: unknown) {
  const owner = await requireUser();
  const result = await writeDcaBudget(await fundDatabase(), owner.id, typeof input === "string" ? input.trim() : input);
  if (result.ok) revalidatePath("/dca");
  return result;
}
