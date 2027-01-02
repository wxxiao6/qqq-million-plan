import { buildQuotaRuleIndex, type QuotaObservation } from "@/lib/quota-impact";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";
import type { CatalogRow } from "./catalog";

export async function readQuotaImpactRules(db: ReconcileD1, funds: CatalogRow[], today: string) {
  const [closed, observations] = await db.batch([
    db.prepare("SELECT 1 FROM app_kv WHERE key=?").bind(`us-market-closed:${today}`),
    db.prepare(`
    SELECT code,share_class AS shareClass,channel_kind AS channel,currency,status,daily_limit AS "limit",
      quota_scope AS scope,effective_on AS effectiveOn,observed_at AS observedAt,source_url AS sourceUrl,
      source_type AS sourceType,source_published_at AS publishedAt,evidence_locator AS locator
    FROM quota_observations
    WHERE effective_on >= ? AND date(observed_at,'+8 hours') < effective_on AND date(observed_at,'+8 hours') <= ?
      AND source_type IN ('announcement_pdf','official_page')
    ORDER BY julianday(COALESCE(source_published_at,observed_at)) DESC,julianday(observed_at) DESC,id DESC
  `).bind(today, today)]);
  return buildQuotaRuleIndex(funds, observations.results as QuotaObservation[], today, closed.results.length > 0);
}
