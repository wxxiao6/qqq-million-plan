"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { requireUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { writePortfolioGoal } from "./portfolio-goal";

export async function savePortfolioGoal(input: unknown) {
  const owner = await requireUser();
  const result = await writePortfolioGoal(await fundDatabase(), owner.id, input);
  if (result.ok) revalidatePages("/");
  return result;
}
