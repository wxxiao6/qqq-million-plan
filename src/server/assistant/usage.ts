import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

export const dailyLimit = 300;

// One atomic reservation before each call, including failed calls and concurrent requests.
export async function reserveInference(db: ReconcileD1, now = new Date()) {
  const [result] = await db.batch([db.prepare(`
    INSERT INTO app_kv(key, value) VALUES (?, '1')
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1
    WHERE CAST(value AS INTEGER) < ?
    RETURNING value
  `).bind(`assistant:usage:${now.toISOString().slice(0, 10)}`, dailyLimit)]);
  return result.results.length === 1;
}
