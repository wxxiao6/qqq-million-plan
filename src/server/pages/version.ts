import type { CompositeHistory } from "@/lib/nasdaq-composite";
import { beijingTodayISO } from "@/lib/format";
import { beijingClock } from "@/lib/job-schedule";
import { getCurrentUser } from "../auth/context";
import { hashToken } from "../auth/crypto";
import { fundDatabase } from "../funds/database";
import type { ReconcileD1 } from "../ledger/reconcile-d1";

export async function readVersion(db: ReconcileD1, user: { id: string; email: string } | null, now: Date) {
  // A bulk update can touch the same marker again within a second. Never
  // compare a version captured in that second, even if its counter is equal.
  const [result] = await db.batch([db.prepare(`SELECT revision FROM page_changes
    WHERE private<=? AND touched<unixepoch() ORDER BY private`).bind(user ? 1 : 0)]);
  if (result.results.length !== (user ? 2 : 1)) return null;
  const { hour } = beijingClock(now);
  return hashToken(JSON.stringify([user?.id, user?.email, result.results, beijingTodayISO(now), hour >= 7, hour >= 15]));
}

// Read BEFORE loading the page. A concurrent write can then only cause an
// extra refresh. Missing migration, unavailable database or clock => refresh.
export async function pageVersion() {
  if (process.env.CLOUDFLARE_RUNTIME !== "1") return null;
  try {
    return await readVersion(await fundDatabase(), await getCurrentUser(), new Date());
  } catch { return null; }
}

/** The overview has a second data source. Include exactly the visible index series. */
export async function withMarket(version: string | null, history: CompositeHistory) {
  if (!version) return null;
  return hashToken(JSON.stringify([version, history.historical, history.bars.slice(-25).map(bar => [bar.date, bar.close])]));
}
