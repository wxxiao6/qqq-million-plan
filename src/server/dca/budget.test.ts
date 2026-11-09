import { afterAll, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseDcaBudget, readDcaBudget, writeDcaBudget } from "./budget";

it("accepts precise positive yuan values and an empty value to clear", () => {
  expect(parseDcaBudget("0.01")).toEqual({ ok: true, value: 0.01 });
  expect(parseDcaBudget("")).toEqual({ ok: true, value: null });
  for (const input of ["0", "-1", "1.123", "1e3", "Infinity", "1000000000", null, 4000]) expect(parseDcaBudget(input).ok).toBe(false);
});

const tmp = mkdtempSync(path.join(os.tmpdir(), "dca-budget-"));
vi.stubEnv("P0_TEST_DB", path.join(tmp, "budget.sqlite"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

it("inserts, updates and clears only this owner's monthly budget in the shared D1/SQLite query path", async () => {
  const { getDb } = await import("../db");
  const { localFundDatabase } = await import("../funds/database");
  const sqlite = getDb();
  const adapter = localFundDatabase(sqlite);
  for (const id of ["owner", "other"]) sqlite.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member',?)")
    .run(id, `${id}@example.test`, "synthetic", "2026-11-09");
  expect(await readDcaBudget(adapter, "owner")).toBeNull();
  expect(await writeDcaBudget(adapter, "owner", "980.19")).toMatchObject({ ok: true, value: 980.19 });
  await writeDcaBudget(adapter, "other", "1.23");
  await writeDcaBudget(adapter, "owner", "1000");
  expect(await readDcaBudget(adapter, "owner")).toBe(1000);
  expect(await writeDcaBudget(adapter, "owner", "2.333")).toMatchObject({ ok: false });
  expect(await readDcaBudget(adapter, "owner")).toBe(1000);
  await writeDcaBudget(adapter, "owner", "");
  expect(await readDcaBudget(adapter, "owner")).toBeNull();
  expect(await readDcaBudget(adapter, "other")).toBe(1.23);
});
