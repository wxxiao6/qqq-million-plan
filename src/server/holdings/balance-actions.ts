"use server";

import { revalidatePages } from "@/server/revalidate-pages";
import { requireUser } from "../auth/context";
import { fundDatabase } from "../funds/database";
import { confirmHoldingBalance, previewHoldingBalance, type HoldingBalanceInput } from "./balance";

export async function previewHoldingBalanceAction(input: HoldingBalanceInput) {
  const user = await requireUser();
  return previewHoldingBalance(await fundDatabase(), user.id, input);
}

export async function confirmHoldingBalanceAction(input: HoldingBalanceInput, token: string) {
  const user = await requireUser();
  const result = await confirmHoldingBalance(await fundDatabase(), user.id, input, token);
  if (result.ok) {
    revalidatePages("/");
    revalidatePages("/holdings");
    revalidatePages("/holdings/manage");
  }
  return result;
}
