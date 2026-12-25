"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { registerNamedPlatform } from "./named";

export async function saveNamedPlatform(name: string) {
  const user = await requireUser();
  const result = await registerNamedPlatform(await fundDatabase(), user.id, name);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
