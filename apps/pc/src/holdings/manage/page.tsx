import { HoldingBalanceDialog } from "@/components/holdings/balance-dialog";
import { HoldingsDataDialog, PositionForm } from "@/components/holdings/holdings-forms";
import { HoldingsExplorer } from "@/components/holdings/holdings-explorer";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { PageHeader } from "@/components/region";
import { beijingTodayISO } from "@/lib/format";
import { loadHoldingsPage, type HoldingsParams } from "@/server/pages/holdings";

export default async function HoldingsManagePage({ searchParams }: { searchParams: Promise<HoldingsParams> }) {
  const { initialFund, initialAccount, valuationDay, positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, shareClasses, fundCategories, baselines, history } = await loadHoldingsPage("pc", searchParams);
  return <>
    <PageHeader
      title="收益与持仓"
      lead="查看各平台的持仓市值、成本和收益。"
      aside={<div className="flex flex-wrap items-center gap-2">
        <HoldingsDataDialog kind="nav" defaultSymbol={initialFund || undefined} />
        <HoldingsDataDialog kind="positions" />
        <PendingSubscriptionForm names={pendingNames} plans={plans} managers={managers} />
        <HoldingBalanceDialog key={`${initialFund}:${initialAccount}`} initialFund={initialFund} initialAccount={initialAccount} today={beijingTodayISO()} funds={pendingNames} managers={managers} baselines={baselines} />
        <PositionForm calibratedPositions={baselines} fundOptions={names} fundManagers={managers} existingPositions={positions.filter((position) => !position.balanceAsOf).map(({ id, account, platformKey, symbol, status, dcaPlanId }) => ({ id, account, platformKey, symbol, status, dcaPlanId }))} />
      </div>}
    />
    <HoldingsExplorer key={`${initialFund}:${initialAccount}`} positions={positions} history={history} today={valuationDay} names={names} managers={managers}
      initialFund={initialFund} initialAccount={initialAccount} syncErrors={syncErrors} qdiiFunds={qdiiFunds} shareClasses={shareClasses} fundCategories={fundCategories} />
  </>;
}
