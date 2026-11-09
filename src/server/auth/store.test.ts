import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "./crypto";
import { findSessionUser, verifyUserPassword, type AuthDatabase } from "./store";

vi.mock("server-only", () => ({}));

const now = "2026-11-09T00:00:00.000Z";
let db: Database.Database;
let ownerHash: string;

beforeEach(async () => {
  db = new Database(":memory:");
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, password_hash TEXT, role TEXT, disabled_at TEXT);
    CREATE TABLE user_sessions (token_hash TEXT, user_id TEXT, expires_at TEXT);
    INSERT INTO user_sessions VALUES ('owner-token','owner','2026-12-01'), ('member-token','member','2026-12-01');
  `);
  ownerHash = await hashPassword("synthetic-owner-password");
  const addUser = db.prepare("INSERT INTO users VALUES (?, ?, ?, ?, NULL)");
  addUser.run("owner", "owner", ownerHash, "admin");
  addUser.run("member", "member", ownerHash, "member");
});

afterEach(() => db.close());

function authDatabase(runtime: "sqlite" | "d1"): AuthDatabase {
  if (runtime === "sqlite") return { kind: "sqlite", db };
  return {
    kind: "d1",
    db: {
      prepare(sql) {
        let values: unknown[] = [];
        return {
          bind(...bound) { values = bound; return this; },
          async first<T>() { return (db.prepare(sql).get(...values) as T | undefined) ?? null; },
          async run() { throw new Error("Unexpected write"); },
        };
      },
    },
  };
}

describe.each(["sqlite", "d1"] as const)("single owner authentication (%s)", (runtime) => {
  it("accepts the owner, but rejects a valid member password and existing member session", async () => {
    const database = authDatabase(runtime);
    const owner = { id: "owner", email: "owner", role: "admin" };
    await expect(verifyUserPassword(database, "owner", "synthetic-owner-password")).resolves.toEqual(owner);
    await expect(verifyUserPassword(database, "member", "synthetic-owner-password")).resolves.toBeNull();
    await expect(findSessionUser(database, "owner-token", now)).resolves.toEqual(owner);
    await expect(findSessionUser(database, "member-token", now)).resolves.toBeNull();
  });

  it("denies access if more than one administrator could share the ledger", async () => {
    const database = authDatabase(runtime);
    db.prepare("INSERT INTO users VALUES (?, ?, ?, ?, NULL)").run("second", "second", ownerHash, "admin");
    await expect(findSessionUser(database, "owner-token", now)).resolves.toBeNull();
    await expect(verifyUserPassword(database, "second", "synthetic-owner-password")).resolves.toBeNull();
  });
});
