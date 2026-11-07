import { getDb } from "@/server/db";
import { HOLDING_FUNDS_SQL, PENDING_FUNDS_SQL } from "@/server/funds/personal";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/server/auth/context";
import { PositionForm } from "@/components/holdings/holdings-forms";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { HoldingsExplorer } from "@/components/holdings/holdings-explorer";
import { PageHeader } from "@/components/region";
import { HOLDINGS_PERFORMANCE_HISTORY_SQL, listNasdaqHoldingManagers, listPositionDetails } from "@/server/ledger";
import { listDcaPlans } from "@/server/dca";
import { readHoldingsManagementD1 } from "@/server/holdings/read-d1";
import { isQdiiFund } from "@/lib/holdings-dashboard";
import { classifyHoldingFund } from "@/lib/fund-category";
import { beijingTodayISO } from "@/lib/format";

export const dynamic = "force-dynamic";

function readLocalHoldings(userId: string) {
  const positions = listPositionDetails(userId).filter((position) => (position.exposure === "nasdaq" || position.exposure === "fund"));
  const funds = getDb().prepare(HOLDING_FUNDS_SQL).all() as Array<{ code: string; name: string; manager: string | null; fundType: string | null; isNasdaq: number; syncError: string | null }>;
  const pendingFunds = getDb().prepare(PENDING_FUNDS_SQL).all() as Array<{ code: string; name: string; manager: string | null }>;
  const performanceHistory = getDb().prepare(HOLDINGS_PERFORMANCE_HISTORY_SQL).all(beijingTodayISO(), userId) as Array<{ symbol: string; asOf: string; nav: number }>;
  const names = Object.fromEntries(funds.map((fund) => [fund.code, fund.name]));
  const managers = { ...Object.fromEntries(pendingFunds.filter((fund) => fund.manager).map((fund) => [fund.code, fund.manager!])), ...Object.fromEntries(funds.filter((fund) => fund.manager).map((fund) => [fund.code, fund.manager!])), ...listNasdaqHoldingManagers() };
  const syncErrors = Object.fromEntries(funds.filter((fund) => fund.syncError).map((fund) => [fund.code, fund.syncError!]));
  const qdiiFunds = Object.fromEntries(funds.map((fund) => [fund.code, isQdiiFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))]));
  const fundCategories = Object.fromEntries(funds.map((fund) => [fund.code, classifyHoldingFund(fund.name, fund.fundType, Boolean(fund.isNasdaq))]));
  return { positions, names, managers, syncErrors, qdiiFunds, fundCategories, pendingNames: Object.fromEntries(pendingFunds.map((fund) => [fund.code, fund.name])), plans: listDcaPlans(userId), performanceHistory };
}

export default async function HoldingsManagePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/quota");
  const data = process.env.CLOUDFLARE_RUNTIME === "1"
    ? await (async () => {
      const { getCloudflareContext } = await import("@opennextjs/cloudflare");
      return readHoldingsManagementD1((getCloudflareContext().env as unknown as { DB: Parameters<typeof readHoldingsManagementD1>[0] }).DB, user.id);
    })()
    : readLocalHoldings(user.id);
  const { positions, names, managers, plans } = data;
  return <>
    <PageHeader
      title="持仓管理"
      lead="按基金查看市值与收益，展开后按销售渠道查看实际持有。"
      aside={<div className="flex gap-2"><PendingSubscriptionForm names={data.pendingNames} plans={plans} managers={managers} /><PositionForm fundOptions={names} fundManagers={managers} existingPositions={positions.map(({ id, account, symbol, status, dcaPlanId }) => ({ id, account, symbol, status, dcaPlanId }))} /></div>}
    />

    <div className="space-y-6">
      <HoldingsExplorer positions={positions} names={names} managers={managers} syncErrors={data.syncErrors} qdiiFunds={data.qdiiFunds} fundCategories={data.fundCategories} performanceHistory={data.performanceHistory} today={beijingTodayISO()} />
    </div>
  </>;
}

