import { redirect } from "next/navigation";
import { loginHref } from "@/lib/auth-navigation";
import { getCurrentUser } from "@/server/auth/context";
import { OverviewDashboard } from "@/components/overview-dashboard";
import { getDb } from "@/server/db";
import { HOLDING_FUNDS_SQL } from "@/server/funds/personal";
import { listNasdaqHoldingManagers, listPositionDetails } from "@/server/ledger";
import { getDcaBoard, listDcaExecutionHistory } from "@/server/dca";
import { readHoldingsManagementD1 } from "@/server/holdings/read-d1";
import { isQdiiFund } from "@/lib/holdings-dashboard";
import { classifyHoldingFund } from "@/lib/fund-category";
import { beijingTodayISO } from "@/lib/format";
import { buildProductOverview } from "@/lib/product-overview";
import type { ReadD1 } from "@/server/dca/read-d1";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();
  if (!user) redirect(loginHref("/"));
  const today = beijingTodayISO();
  let data: Awaited<ReturnType<typeof readHoldingsManagementD1>>;
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const db = (getCloudflareContext().env as unknown as { DB: ReconcileD1 & ReadD1 }).DB;
    data = await readHoldingsManagementD1(db, user.id, false);
  } else {
    const positions = listPositionDetails(user.id).filter((position) => position.exposure === "nasdaq" || position.exposure === "fund");
    const funds = getDb().prepare(HOLDING_FUNDS_SQL).all() as Array<{ code: string; name: string; manager: string | null; fundType: string | null; isNasdaq: number }>;
    const names = Object.fromEntries(funds.map((fund) => [fund.code, fund.name]));
    const plans = getDcaBoard(user.id).plans;
    const planIds = new Set(plans.map((plan) => plan.id));
    const managers = { ...Object.fromEntries(funds.filter((fund) => fund.manager).map((fund) => [fund.code, fund.manager!])), ...listNasdaqHoldingManagers() };
    const dcaFundManagers = Object.fromEntries(plans.filter((plan) => managers[plan.symbol]).map((plan) => [plan.symbol, managers[plan.symbol]]));
    data = {
      positions, names, managers: dcaFundManagers, syncErrors: {}, pendingNames: {}, plans,
      records: listDcaExecutionHistory(user.id).filter((record) => planIds.has(record.planId)),
      performanceHistory: [],
      qdiiFunds: Object.fromEntries(funds.map((fund) => [fund.code, isQdiiFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))])),
      fundCategories: Object.fromEntries(funds.map((fund) => [fund.code, classifyHoldingFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))])),
    };
  }
  const overview = buildProductOverview({ ...data, today });
  return <OverviewDashboard data={overview} today={today} plans={data.plans} managers={data.managers}/>;
}
