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
    <header className="page-header flex flex-wrap items-center justify-between gap-2">
      <h1 className="font-semibold">收益与持仓</h1>
      <div className="flex items-center gap-2">
        <a className="inline-flex min-h-10 items-center text-sm text-primary" href="#holdings-list-title">看持仓</a>
        <PositionForm calibratedPositions={baselines} fundOptions={names} fundManagers={managers} existingPositions={positions.filter((position) => !position.balanceAsOf).map(({ id, account, platformKey, symbol, status, dcaPlanId }) => ({ id, account, platformKey, symbol, status, dcaPlanId }))} />
      </div>
    </header>
    <details className="mobile-disclosure mb-3">
      <summary>持仓管理 · 导入、补录、校准与净值<ChevronDown size={16} aria-hidden /></summary>
      <div className="flex flex-wrap gap-2 pb-3">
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
