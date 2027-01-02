import { readHoldingStart } from "@/server/overview/holding-start";
import { readRecentInvestmentRecords } from "@/server/records/read";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaNotice } from "@/server/jobs/quota-notice";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview, loadOverviewDca } from "@/server/overview/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";


export async function loadOverviewPage() {
  const owner = await getCurrentUser();
  if (!owner) return null;
  const valuationDay = beijingTodayISO();
  const database = fundDatabase();
  const [overview, goal, history, notice, holdingStart, recent] = await Promise.all([
    loadInvestmentOverview(valuationDay),
    database.then((db) => readPortfolioGoal(db, owner.id)),
    loadHoldingReturnHistory(owner.id, valuationDay, { includeAssets: true }).catch(() => null),
    database.then(async db => readQuotaNotice(db, owner.id, new Date(), await loadOverviewDca(owner.id))).catch(() => null),
    database.then(db => readHoldingStart(db, owner.id, valuationDay)),
    database.then(db => readRecentInvestmentRecords(owner.id, db)).catch(() => null),
  ]);
  return { overview, goal, history, notice, holdingStart, recent };
}
