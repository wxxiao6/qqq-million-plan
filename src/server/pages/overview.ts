import { readHoldingStart } from "@/server/overview/holding-start";
import { investmentRecordsD1, readInvestmentRecords } from "@/server/records/read";
import { parseRecordFilters } from "@/lib/record-filters";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaNotice } from "@/server/jobs/quota-notice";
import { readPortfolioGoal } from "@/server/overview/portfolio-goal";
import { loadInvestmentOverview } from "@/server/overview/read";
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
    database.then(db => readQuotaNotice(db, owner.id)).catch(() => null),
    database.then(db => readHoldingStart(db, owner.id, valuationDay)),
    investmentRecordsD1().then(db => readInvestmentRecords(owner.id, parseRecordFilters({}), db))
      .then(data => data.rows.slice(0, 4)).catch(() => null),
  ]);
  return { overview, goal, history, notice, holdingStart, recent };
}
