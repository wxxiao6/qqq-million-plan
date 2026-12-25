import { readHoldingStart } from "@/server/overview/holding-start";
import { redirect } from "next/navigation";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaNotice } from "@/server/jobs/quota-notice";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";
import { siteHref, type Site } from "@/lib/site-path";

export async function loadOverviewPage(site: Site) {
  const owner = await getCurrentUser();
  if (!owner) redirect(siteHref(site, "/market"));
  const valuationDay = beijingTodayISO();
  const database = fundDatabase();
  const [overview, goal, history, notice, holdingStart] = await Promise.all([
    loadInvestmentOverview(valuationDay),
    database.then((db) => readPortfolioGoal(db, owner.id)),
    loadHoldingReturnHistory(owner.id, valuationDay).catch(() => null),
    database.then(db => readQuotaNotice(db, owner.id)).catch(() => null),
    database.then(db => readHoldingStart(db, owner.id, valuationDay)),
  ]);
  return { overview, goal, history, notice, holdingStart };
}
