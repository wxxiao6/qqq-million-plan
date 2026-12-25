import { redirect } from "next/navigation";
import { HoldingBalanceDialog } from "@/components/holdings/balance-dialog";
import { HoldingsDataDialog, PositionForm } from "@/components/holdings/holdings-forms";
import { HoldingsExplorer } from "@/components/holdings/holdings-explorer";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { purchaseAccountFilter } from "@/lib/purchase-platform";
import { PageHeader } from "@/components/region";
import { loginHref } from "@/lib/auth-navigation";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { loadHoldingBalanceBaselines } from "@/server/holdings/balance";
import { loadHoldingsManagement } from "@/server/holdings/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";

export const dynamic = "force-dynamic";

type HoldingsParams = { fund?: string | string[]; account?: string | string[] };

export default async function HoldingsManagePage({ searchParams }: { searchParams: Promise<HoldingsParams> }) {
  const { fund, account } = await searchParams;
  const initialFund = typeof fund === "string" && /^\d{6}$/.test(fund) ? fund : "";
  const initialAccount = account === "agency" ? "agency" : purchaseAccountFilter(account) ?? "all";
  const user = await getCurrentUser();
  if (!user) {
    const query = new URLSearchParams();
    if (initialFund) query.set("fund", initialFund);
    if (initialAccount !== "all") query.set("account", initialAccount);
    redirect(loginHref(query.size ? `/holdings?${query}` : "/holdings"));
  }

  const valuationDay = beijingTodayISO();
  const [{ positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, shareClasses, fundCategories }, baselines, history] = await Promise.all([
    loadHoldingsManagement(user.id),
    loadHoldingBalanceBaselines(user.id),
    loadHoldingReturnHistory(user.id, valuationDay),
  ]);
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
