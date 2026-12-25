import { afterAll, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { portfolioGoalProgress } from "@/lib/portfolio-goal";
import { parsePortfolioGoal, readPortfolioGoal, writePortfolioGoal } from "./portfolio-goal";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/server/auth/context", () => ({ requireUser: mocks.requireUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

const tmp = mkdtempSync(path.join(os.tmpdir(), "portfolio-goal-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "goal.sqlite"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

it("validates positive RMB amounts and uses an empty value to clear", () => {
  expect(parsePortfolioGoal(" 1000000.01 ")).toEqual({ ok: true, value: 1000000.01 });
  expect(parsePortfolioGoal(" ")).toEqual({ ok: true, value: null });
  for (const input of ["0", "-10", "0.001", "1e6", "Infinity", "1000000000", null, 500]) {
    expect(parsePortfolioGoal(input).ok).toBe(false);
  }
});

it("keeps an unknown valuation unavailable and reports actual progress over 100 percent", () => {
  expect(portfolioGoalProgress(null, 100)).toBeNull();
  expect(portfolioGoalProgress(0, 100)).toEqual({ reached: false, label: "0.00%", barValue: 0 });
  expect(portfolioGoalProgress(123.45, 100)).toEqual({ reached: true, label: "123.45%", barValue: 100 });
  expect(portfolioGoalProgress(99999.99, 100000)).toMatchObject({ reached: false, label: "<100%" });
});

it("writes only for the authenticated owner and leaves the budget and another owner's goal intact", async () => {
  const { getDb } = await import("../db");
  const { localFundDatabase } = await import("../funds/database");
  const { savePortfolioGoal } = await import("./portfolio-goal-action");
  const sqlite = getDb();
  const db = localFundDatabase(sqlite);
  for (const id of ["owner", "other"]) {
    sqlite.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member',?)")
      .run(id, `${id}@example.test`, "synthetic", "2026-11-09");
  }
  sqlite.prepare("INSERT INTO user_settings(user_id,key,value) VALUES('owner','dca.monthly_budget','2500')").run();
  await writePortfolioGoal(db, "other", "2000");
  expect(await readPortfolioGoal(db, "owner")).toBeNull();

  mocks.requireUser.mockRejectedValueOnce(new Error("请先登录"));
  await expect(savePortfolioGoal("900")).rejects.toThrow("请先登录");
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
  expect(await readPortfolioGoal(db, "owner")).toBeNull();

  mocks.requireUser.mockResolvedValue({ id: "owner" });
  expect(await savePortfolioGoal("1000.01")).toEqual({ ok: true, value: 1000.01 });
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  expect(await savePortfolioGoal("1000.123")).toMatchObject({ ok: false });
  expect(mocks.revalidatePath).toHaveBeenCalledTimes(2);
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/m");
  expect(await readPortfolioGoal(db, "owner")).toBe(1000.01);
  await savePortfolioGoal("");
  expect(await readPortfolioGoal(db, "owner")).toBeNull();
  expect(await readPortfolioGoal(db, "other")).toBe(2000);
  expect(sqlite.prepare("SELECT value FROM user_settings WHERE user_id='owner' AND key='dca.monthly_budget'").pluck().get()).toBe("2500");
});
