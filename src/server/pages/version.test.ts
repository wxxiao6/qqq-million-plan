import { expect, it, vi } from "vitest";
import { isolatedLedger } from "@/test/isolated-ledger";
import { localFundDatabase } from "../funds/database";
import { readVersion } from "./version";

vi.mock("../auth/context", () => ({ getCurrentUser: async () => null }));
const fixture = isolatedLedger();
const owner = { id: "owner", email: "owner@example.invalid" };
const settled = () => fixture.db.exec("UPDATE page_changes SET touched=0");
const token = (time: string, user: typeof owner | null = owner) =>
  readVersion(localFundDatabase(fixture.db), user, new Date(time + "+08:00"));

it("invalidates a stable page at receipt time, cutoff, Beijing midnight and account change", async () => {
  settled();
  const at = (time: string) => token("2026-12-30T" + time);
  const current = await at("10:30");
  expect(current).toBeTruthy();
  expect(await at("14:59")).toEqual(current);
  expect(await at("06:59")).not.toEqual(await at("07:00"));
  expect(await at("15:00")).not.toEqual(current);
  expect(await at("23:59")).not.toEqual(await token("2026-12-31T00:00"));
  expect(await token("2026-12-30T10:30", null)).not.toEqual(current);
  expect(await token("2026-12-30T10:30", { ...owner, id: "other" })).not.toEqual(current);
});

it("guest versions ignore ledger writes, but public changes invalidate both views", async () => {
  settled();
  const time = "2026-12-30T10:30";
  const guest = await token(time, null);
  const account = await token(time);
  fixture.db.prepare("INSERT INTO users(id,email,password_hash,role,created_at) VALUES(?,?,'fixture','member',?)").run(owner.id,owner.email,time);
  fixture.db.prepare("INSERT INTO user_settings(user_id,key,value) VALUES(?,'test','1')").run(owner.id);
  settled();
  expect(await token(time)).not.toEqual(account);
  expect(await token(time, null)).toEqual(guest);
  const updated = await token(time);
  fixture.db.exec("INSERT INTO app_kv(key,value) VALUES('us-market-closed:2026-12-30','1')");
  settled();
  expect(await token(time)).not.toEqual(updated);
  expect(await token(time, null)).not.toEqual(guest);
  fixture.db.exec("UPDATE page_changes SET touched=unixepoch()+1 WHERE private=0");
  expect(await token(time)).toBeNull();
  expect(await token(time, null)).toBeNull();
  fixture.db.exec("DELETE FROM page_changes");
  expect(await token(time)).toBeNull();
});
