import { cache } from "react";
import { planQuotaWarnings } from "@/lib/plan-quota-warnings";
import { requireUser } from "@/server/auth/context";
import { namedPlatformNames } from "@/lib/named-platform";
import { loadNamedPlatforms } from "@/server/platforms/read";
import { beijingTodayISO } from "@/lib/format";
import { assessQuotaImpacts, nextQuotaInstallments } from "@/lib/quota-impact";
import { listNasdaqFundsForRuntime } from "@/server/funds/catalog-runtime";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaImpactRules } from "@/server/funds/quota-impact";
import { listDcaExecutionHistory, listDcaPlans } from "@/server/dca";
import { readDcaDashboardD1, type ReadD1 } from "@/server/dca/read-d1";
import { loadFundHoldings } from "@/server/holdings/read";
import { listNasdaqHoldingManagers } from "@/server/ledger";
import { buildInvestmentOverview } from "./model";

export const loadOverviewDca = cache(async (userId: string, mode: "view" | "radar" | "historical" = "view") => {
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { board, records, managers, catalog, calendar } = await readDcaDashboardD1((getCloudflareContext().env as unknown as { DB: ReadD1 }).DB, userId, mode);
    return { plans: board.plans, records, managers, catalog, calendar };
  }
  return { calendar: undefined, catalog: undefined, plans: listDcaPlans(userId), records: listDcaExecutionHistory(userId), managers: listNasdaqHoldingManagers() };
});

/** Read the owner's dashboard inputs without running settlement or reconciliation. */
export async function loadInvestmentOverview(today = beijingTodayISO()) {
  const user = await requireUser();
  const [holdings, { plans, records, managers, catalog }, named] = await Promise.all([loadFundHoldings(user.id), loadOverviewDca(user.id), loadNamedPlatforms(user.id)]);
  const platformNames = namedPlatformNames(named);
  const installments = nextQuotaInstallments(plans, records, today, managers, platformNames);
  let quota: ReturnType<typeof assessQuotaImpacts> = { assessments: [], impacts: [] };
  let warnings: ReturnType<typeof planQuotaWarnings> = [];
  if (installments.length) {
    const [database, funds] = await Promise.all([fundDatabase(), catalog ?? listNasdaqFundsForRuntime()]);
    const rules = await readQuotaImpactRules(database, funds, today);
    quota = assessQuotaImpacts({ today, rules, installments });
    warnings = planQuotaWarnings({ today, rules, installments }, plans, records);
  }
  return { ...buildInvestmentOverview(holdings, plans, records, managers, today), warnings, quotaImpacts: quota.impacts, quotaAssessments: quota.assessments };
}
