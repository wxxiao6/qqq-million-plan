import { ACCOUNT_LABELS } from "@/components/labels";
import { effectivePlatformKey, isNamedPlatformKey, normalizeNamedPlatformName, type NamedPlatform } from "@/lib/named-platform";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

const reserved = new Set([
  ...Object.keys(ACCOUNT_LABELS), ...Object.values(ACCOUNT_LABELS),
  "其他平台", "其他账户", "其他（未归类）", "未归类", "招商银行", "京东金融", "基金公司直销", "全部平台",
].map(normalizeNamedPlatformName));

export async function listNamedPlatforms(db: ReconcileD1, userId: string): Promise<NamedPlatform[]> {
  const [rows] = await db.batch([db.prepare("SELECT key,name FROM purchase_platforms WHERE user_id=? ORDER BY name,key").bind(userId)]);
  return rows.results as NamedPlatform[];
}

export async function registerNamedPlatform(db: ReconcileD1, userId: string, rawName: string) {
  const name = typeof rawName === "string" ? rawName.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";
  const canonical = normalizeNamedPlatformName(name);
  if (!name || name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(name) || reserved.has(canonical) || /[:：]/u.test(name)) {
    return { ok: false as const, error: "请输入 1–32 字的自定义购买平台名称，平台名称需与内置选项不同。" };
  }
  const [created] = await db.batch([db.prepare(`INSERT INTO purchase_platforms(key,user_id,name,normalized_name,created_at)
    VALUES (?,?,?,?,?) ON CONFLICT(user_id,normalized_name) DO NOTHING RETURNING key,name`)
    .bind(`named:${crypto.randomUUID()}`, userId, name, canonical, new Date().toISOString())]);
  const platform = created.results[0] as NamedPlatform | undefined;
  return platform ? { ok: true as const, platform } : { ok: false as const, error: "已存在同名购买平台。" };
}

export const INVALID_PLATFORM = "请选择当前账户已保存的购买平台";

export async function resolveNamedPlatform(db: ReconcileD1, userId: string | undefined, account: string, platformKey?: string | null) {
  if (platformKey == null) return { ok: true as const, platformKey: null, effectiveKey: account };
  if (!userId || account !== "other" || !isNamedPlatformKey(platformKey)) return { ok: false as const, error: INVALID_PLATFORM };
  const [rows] = await db.batch([db.prepare("SELECT 1 FROM purchase_platforms WHERE key=? AND user_id=?").bind(platformKey, userId)]);
  return rows.results.length ? { ok: true as const, platformKey, effectiveKey: effectivePlatformKey(account, platformKey) }
    : { ok: false as const, error: INVALID_PLATFORM };
}
