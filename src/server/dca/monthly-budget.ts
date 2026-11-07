import "server-only";
import { getDb } from "@/server/db";
import { parseDcaMonthlyBudget } from "@/lib/dca-budget";

const KEY = "dca_monthly_budget";
type D1Statement = { bind(...values: (string | number)[]): D1Statement; first<T>(): Promise<T | null>; run(): Promise<unknown> };
type D1Database = { prepare(sql: string): D1Statement };

async function d1(): Promise<D1Database> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: D1Database }).DB;
}

export async function readDcaMonthlyBudget(userId: string): Promise<number | null> {
  const sql = "SELECT value FROM user_settings WHERE user_id=? AND key=?";
  let value: string | null;
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const row = await (await d1()).prepare(sql).bind(userId, KEY).first<{ value: string }>();
    value = row?.value ?? null;
  } else {
    const row = getDb().prepare(sql).get(userId, KEY) as { value: string } | undefined;
    value = row?.value ?? null;
  }
  if (value == null) return null;
  const budget = parseDcaMonthlyBudget(Number(value));
  return budget;
}

export async function writeDcaMonthlyBudget(userId: string, amount: number | null): Promise<void> {
  const sql = `INSERT INTO user_settings(user_id,key,value) VALUES(?,?,?)
    ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value`;
  if (amount == null) {
    const deleteSql = "DELETE FROM user_settings WHERE user_id=? AND key=?";
    if (process.env.CLOUDFLARE_RUNTIME === "1") await (await d1()).prepare(deleteSql).bind(userId, KEY).run();
    else getDb().prepare(deleteSql).run(userId, KEY);
    return;
  }
  if (process.env.CLOUDFLARE_RUNTIME === "1") await (await d1()).prepare(sql).bind(userId, KEY, String(amount)).run();
  else getDb().prepare(sql).run(userId, KEY, String(amount));
}
