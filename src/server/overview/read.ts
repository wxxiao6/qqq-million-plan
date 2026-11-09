import { requireUser } from "@/server/auth/context";
import { beijingTodayISO } from "@/lib/format";
import { listDcaExecutionHistory, listDcaPlans } from "@/server/dca";
import { readDcaDashboardD1, type ReadD1 } from "@/server/dca/read-d1";
import { loadFundHoldings } from "@/server/holdings/read";
import { listNasdaqHoldingManagers } from "@/server/ledger";
import { buildInvestmentOverview } from "./model";

async function loadOverviewDca() {
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { board, records, managers } = await readDcaDashboardD1((getCloudflareContext().env as unknown as { DB: ReadD1 }).DB);
    return { plans: board.plans, records, managers };
  }
  return { plans: listDcaPlans(), records: listDcaExecutionHistory(), managers: listNasdaqHoldingManagers() };
}

/** Read the owner's dashboard inputs without running settlement or reconciliation. */
export async function loadInvestmentOverview(today = beijingTodayISO()) {
  const user = await requireUser();
  const [holdings, { plans, records, managers }] = await Promise.all([loadFundHoldings(user.id), loadOverviewDca()]);
  return buildInvestmentOverview(holdings, plans, records, managers, today);
}
