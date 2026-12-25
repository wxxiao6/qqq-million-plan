"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { requireUser } from "../auth/context";
import { fundDatabase } from "../funds/database";
import { writeDcaBudget } from "./budget";

export async function saveDcaBudget(input: unknown) {
  const owner = await requireUser();
  const result = await writeDcaBudget(await fundDatabase(), owner.id, typeof input === "string" ? input.trim() : input);
  if (result.ok) revalidatePages("/dca");
  return result;
}
