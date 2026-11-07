import Database from "better-sqlite3";
import { afterAll, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ db: null as unknown, cloud: null as unknown }));
vi.mock("@/server/db", () => ({ getDb: () => fixture.db }));
vi.mock("server-only", () => ({}));
vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { DB: fixture.cloud } }) }));

const db = new Database(":memory:");
db.exec("CREATE TABLE user_settings(user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(user_id,key))");
fixture.db = db;
fixture.cloud = {
  prepare(sql: string) {
    return { bind(...values: (string | number)[]) {
      return {
        async first<T>() { return (db.prepare(sql).get(...values) as T | undefined) ?? null; },
        async run() { db.prepare(sql).run(...values); },
      };
    } };
  },
};

afterAll(() => db.close());

describe.each(["0", "1"]) ("用户月预算存储 runtime=%s", (runtime) => {
  it("只读写当前用户的预算，支持覆盖与清除", async () => {
    vi.stubEnv("CLOUDFLARE_RUNTIME", runtime);
    const { readDcaMonthlyBudget, writeDcaMonthlyBudget } = await import("./monthly-budget");
    expect(await readDcaMonthlyBudget("owner")).toBeNull();
    await writeDcaMonthlyBudget("owner", 12500.5);
    expect(await readDcaMonthlyBudget("owner")).toBe(12500.5);
    expect(await readDcaMonthlyBudget("other")).toBeNull();
    await writeDcaMonthlyBudget("owner", 9000);
    expect(await readDcaMonthlyBudget("owner")).toBe(9000);
    await writeDcaMonthlyBudget("owner", null);
    expect(await readDcaMonthlyBudget("owner")).toBeNull();
    vi.unstubAllEnvs();
  });
});
