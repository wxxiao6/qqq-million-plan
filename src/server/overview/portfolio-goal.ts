import { decimal } from "@/lib/decimal";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

const GOAL_KEY = "portfolio.market_value_goal";

export function parsePortfolioGoal(input: unknown) {
  const text = typeof input === "string" ? input.trim() : null;
  if (text === "") return { ok: true, value: null } as const;
  if (text == null || !/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: "请输入不超过 9 位整数、最多两位小数的目标金额。" } as const;
  }
  const value = decimal(text);
  return value.gt(0)
    ? { ok: true, value: value.toNumber() } as const
    : { ok: false, error: "目标金额须大于 0，留空可清除目标。" } as const;
}

export async function readPortfolioGoal(db: ReconcileD1, userId: string): Promise<number | null> {
  const [result] = await db.batch([db.prepare("SELECT value FROM user_settings WHERE user_id=? AND key=?").bind(userId, GOAL_KEY)]);
  const parsed = parsePortfolioGoal((result.results[0] as { value: string } | undefined)?.value ?? "");
  return parsed.ok ? parsed.value : null;
}

export async function writePortfolioGoal(db: ReconcileD1, userId: string, input: unknown) {
  const parsed = parsePortfolioGoal(input);
  if (!parsed.ok) return parsed;
  const statement = parsed.value == null
    ? db.prepare("DELETE FROM user_settings WHERE user_id=? AND key=?").bind(userId, GOAL_KEY)
    : db.prepare(`INSERT INTO user_settings(user_id,key,value) VALUES(?,?,?)
        ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value`).bind(userId, GOAL_KEY, String(parsed.value));
  await db.batch([statement]);
  return parsed;
}
