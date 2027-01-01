import { HoldingBalanceDialog } from "@/components/holdings/balance-dialog";
import { HoldingsDataDialog, PositionForm } from "@/components/holdings/holdings-forms";
import { HoldingsExplorer } from "@/components/holdings/holdings-explorer";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { ChevronDown } from "lucide-react";
import { beijingTodayISO } from "@/lib/format";
import { loadHoldingsPage, type HoldingsParams } from "@/server/pages/holdings";

export default async function HoldingsManagePage({ searchParams }: { searchParams: Promise<HoldingsParams> }) {
  const { initialFund, initialAccount, valuationDay, positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, shareClasses, fundCategories, baselines, history } = await loadHoldingsPage("mobile", searchParams);
  return <>
    <details className="mobile-disclosure mb-3">
      <summary>持仓管理 · 新增、导入、申购与校准<ChevronDown size={16} aria-hidden /></summary>
      <div className="flex flex-wrap gap-2 pb-3">
        <PositionForm calibratedPositions={baselines} fundOptions={names} fundManagers={managers} existingPositions={positions.filter((position) => !position.balanceAsOf).map(({ id, account, platformKey, symbol, status, dcaPlanId }) => ({ id, account, platformKey, symbol, status, dcaPlanId }))} />
        <HoldingsDataDialog kind="nav" defaultSymbol={initialFund || undefined} />
        <HoldingsDataDialog kind="positions" />
        <PendingSubscriptionForm names={pendingNames} plans={plans} managers={managers} />
        <HoldingBalanceDialog key={`${initialFund}:${initialAccount}`} initialFund={initialFund} initialAccount={initialAccount} today={beijingTodayISO()} funds={pendingNames} managers={managers} baselines={baselines} />
      </div>
    </details>
    <HoldingsExplorer key={`${initialFund}:${initialAccount}`} positions={positions} history={history} today={valuationDay} names={names} managers={managers}
      initialFund={initialFund} initialAccount={initialAccount} syncErrors={syncErrors} qdiiFunds={qdiiFunds} shareClasses={shareClasses} fundCategories={fundCategories} />
  </>;
}
