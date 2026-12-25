import { expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { localFundDatabase } from "../funds/database";
import { readHoldingStart, writeHoldingStart } from "./holding-start";
import { saveHoldingStart } from "./holding-start-action";
const owner = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/context", () => ({ requireUser: owner }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const fixture = isolatedLedger();
const today = "2026-12-15";
function setup() {
  const sqlite = fixture.db;
  for (const id of ["a", "b"])
    sqlite
      .prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,?,'member',?)")
      .run(id, id + "@example.test", "test", today);
  return localFundDatabase(sqlite);
}

it("只取本人已确认的纳指持仓，校准余额不覆盖更早的持仓起点", async () => {
  const db = setup();
  const lot = fixture.db
    .prepare(`INSERT INTO positions(user_id,symbol,account,exposure,shares,cost,status,recorded_on,confirmed_on,execution_on,t_nav,updated_at)
    VALUES(?,?,'jd','nasdaq',?,10,?,?,?,?,?,?)`);
  lot.run("a", "007721", 1, "settled", "2016-01-01", null, null, null, today);
  lot.run("a", "016452", null, "pending", "2018-09-05", null, null, null, today);
  lot.run("a", "016452", 1, "settled", "2019-01-01", null, "2019-01-01", 10, today);
  lot.run("b", "016452", 1, "settled", "2015-01-01", null, null, null, today);
  expect((await readHoldingStart(db, "a", today)).ledger).toBeNull();
  const addBalance = fixture.db.prepare(
    "INSERT INTO holding_balance_baselines(user_id,account,symbol,as_of,shares,cost_cents,created_at,preview_token) VALUES('a','jd','016452',?,1,100,?,'token')"
  );
  addBalance.run("2025-01-01", today);
  expect((await readHoldingStart(db, "a", today)).ledger).toBe("2025-01-01");
  lot.run("a", "016452", 1, "settled", "2020-01-01", "2020-01-03", "2020-01-01", null, today);
  expect(await readHoldingStart(db, "a", today)).toEqual({ ledger: "2020-01-03", custom: null });
});

it("校正、拒绝未来日期、重置，均不改交易和他人设置", async () => {
  const db = setup();
  owner.mockRejectedValueOnce(new Error("请先登录"));
  await expect(saveHoldingStart("2018-09-05")).rejects.toThrow("请先登录");
  owner.mockResolvedValue({ id: "a" });
  expect(await saveHoldingStart("2018-09-05")).toEqual({ ok: true });
  expect((await writeHoldingStart(db, "a", "2026-12-16", today)).ok).toBe(false);
  expect((await readHoldingStart(db, "a", today)).custom).toBe("2018-09-05");
  expect((await readHoldingStart(db, "b", today)).custom).toBeNull();
  await saveHoldingStart(null);
  expect((await readHoldingStart(db, "a", today)).custom).toBeNull();
  expect(fixture.db.prepare("SELECT count(*) FROM positions WHERE user_id='a'").pluck().get()).toBe(0);
});
