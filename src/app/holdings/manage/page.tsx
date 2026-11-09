import { redirect } from "next/navigation";
import { HoldingsDataDialog, PositionForm } from "@/components/holdings/holdings-forms";
import { HoldingsExplorer } from "@/components/holdings/holdings-explorer";
import { PendingSubscriptionForm } from "@/components/holdings/pending-forms";
import { PLATFORM_ORDER } from "@/components/labels";
import { PageHeader } from "@/components/region";
import { loginHref } from "@/lib/auth-navigation";
import { getCurrentUser } from "@/server/auth/context";
import { loadHoldingsManagement } from "@/server/holdings/read";

export const dynamic = "force-dynamic";

type HoldingsParams = { fund?: string | string[]; account?: string | string[] };

export default async function HoldingsManagePage({ searchParams }: { searchParams: Promise<HoldingsParams> }) {
  const { fund, account } = await searchParams;
  const initialFund = typeof fund === "string" && /^\d{6}$/.test(fund) ? fund : "";
  const initialAccount = PLATFORM_ORDER.find((platform) => platform === account) ?? "all";
  if (!await getCurrentUser()) {
    const query = new URLSearchParams();
    if (initialFund) query.set("fund", initialFund);
    if (initialAccount !== "all") query.set("account", initialAccount);
    redirect(loginHref(query.size ? `/holdings?${query}` : "/holdings"));
  }

  const { positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, fundCategories } = await loadHoldingsManagement();
  return <>
    <PageHeader
      title="收益与持仓"
      lead="看清各平台的持仓市值、成本和收益，待确认申购单独列示。"
      aside={<div className="flex flex-wrap items-center gap-2">
        <HoldingsDataDialog kind="nav" defaultSymbol={initialFund || undefined} />
        <HoldingsDataDialog kind="positions" />
        <PendingSubscriptionForm names={pendingNames} plans={plans} managers={managers} />
        <PositionForm fundOptions={names} fundManagers={managers} existingPositions={positions.map(({ id, account, symbol, status, dcaPlanId }) => ({ id, account, symbol, status, dcaPlanId }))} />
      </div>}
    />
    <HoldingsExplorer key={`${initialFund}:${initialAccount}`} positions={positions} names={names} managers={managers}
      initialFund={initialFund} initialAccount={initialAccount} syncErrors={syncErrors} qdiiFunds={qdiiFunds} fundCategories={fundCategories} />
  </>;
}
