import { redirect } from "next/navigation";
import { purchaseAccountFilter } from "@/lib/purchase-platform";
import { loginHref } from "@/lib/auth-navigation";
import { beijingTodayISO } from "@/lib/format";
import { getCurrentUser } from "@/server/auth/context";
import { loadHoldingBalanceBaselines } from "@/server/holdings/balance";
import { loadHoldingsManagement } from "@/server/holdings/read";
import { loadHoldingReturnHistory } from "@/server/returns/read";
import { siteHref, type Site } from "@/lib/site-path";

export type HoldingsParams = { fund?: string | string[]; account?: string | string[] };

export async function loadHoldingsPage(site: Site, searchParams: Promise<HoldingsParams>) {
  const { fund, account } = await searchParams;
  const initialFund = typeof fund === "string" && /^\d{6}$/.test(fund) ? fund : "";
  const initialAccount = account === "agency" ? "agency" : purchaseAccountFilter(account) ?? "all";
  const user = await getCurrentUser();
  if (!user) {
    const query = new URLSearchParams();
    if (initialFund) query.set("fund", initialFund);
    if (initialAccount !== "all") query.set("account", initialAccount);
    redirect(siteHref(site, loginHref(query.size ? `/holdings?${query}` : "/holdings")));
  }

  const valuationDay = beijingTodayISO();
  const [{ positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, shareClasses, fundCategories }, baselines, history] = await Promise.all([
    loadHoldingsManagement(user.id),
    loadHoldingBalanceBaselines(user.id),
    loadHoldingReturnHistory(user.id, valuationDay, { includeAssets: true }),
  ]);
  return { initialFund, initialAccount, valuationDay, positions, names, managers, plans, pendingNames, syncErrors, qdiiFunds, shareClasses, fundCategories, baselines, history };
}
