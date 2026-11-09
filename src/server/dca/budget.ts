import { decimal } from "@/lib/decimal";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

const BUDGET_KEY = "dca.monthly_budget";

export function parseDcaBudget(input: unknown) {
  if (input === "") return { ok: true, value: null } as const;
  if (typeof input !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(input.trim())) {
    return { ok: false, error: "请输入不超过 9 位整数、最多两位小数的预算。" } as const;
  }
  const value = decimal(input.trim());
  return value.gt(0)
    ? { ok: true, value: value.toNumber() } as const
    : { ok: false, error: "月度预算须大于 0，清空可取消预算。" } as const;
}

export async function readDcaBudget(db: ReconcileD1, userId: string): Promise<number | null> {
  const [result] = await db.batch([db.prepare("SELECT value FROM user_settings WHERE user_id=? AND key=?").bind(userId, BUDGET_KEY)]);
  const parsed = parseDcaBudget((result.results[0] as { value: string } | undefined)?.value ?? "");
  return parsed.ok ? parsed.value : null;
}

export async function writeDcaBudget(db: ReconcileD1, userId: string, input: unknown) {
  const parsed = parseDcaBudget(input);
  if (!parsed.ok) return parsed;
  const statement = parsed.value == null
    ? db.prepare("DELETE FROM user_settings WHERE user_id=? AND key=?").bind(userId, BUDGET_KEY)
    : db.prepare(`INSERT INTO user_settings(user_id,key,value) VALUES(?,?,?)
        ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value`).bind(userId, BUDGET_KEY, String(parsed.value));
  await db.batch([statement]);
  return parsed;
}
