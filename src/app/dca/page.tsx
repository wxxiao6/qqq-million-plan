import { DcaDashboard } from "@/components/dca/dca-dashboard";
import { redirect } from "next/navigation";
import { loginHref } from "@/lib/auth-navigation";
import { getCurrentUser } from "@/server/auth/context";
import { DcaPlanForm } from "@/components/holdings/dca-forms";
import { PageHeader } from "@/components/region";
import { todayISO } from "@/lib/format";
import { getDcaBoard, listDcaExecutionHistory } from "@/server/dca";
import { listNasdaqHoldingManagers } from "@/server/ledger";
import { readDcaDashboardD1, type ReadD1 } from "@/server/dca/read-d1";
import { readDcaMonthlyBudget } from "@/server/dca/monthly-budget";

export const dynamic = "force-dynamic";

export default async function DcaPage({ searchParams }: { searchParams: Promise<{ record?: string | string[]; symbol?: string; channel?: string; account?: string; detail?: string; status?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(loginHref("/dca"));
  const params = await searchParams;
  const { record } = params;
  const requestedRecordId = typeof record === "string" && /^\d+$/.test(record) && Number.isSafeInteger(Number(record)) && Number(record) > 0 ? Number(record) : null;
  const { symbol: requestedSymbol, channel: requestedChannel, account: requestedAccount } = params;
  const initialSymbol = requestedSymbol && /^\d{6}$/.test(requestedSymbol) ? requestedSymbol : null;
  const initialChannel = requestedChannel === "direct" || requestedChannel === "agency" ? requestedChannel : undefined;
  const initialAccount = requestedAccount === "alipay" || requestedAccount === "cmb" || requestedAccount === "jd" || requestedAccount === "other" ? requestedAccount : null;
  const initialDetail = typeof params.detail === "string" && params.detail.length <= 100 ? params.detail : null;
  const initialStatus = params.status === "paused" || params.status === "ended" ? params.status : "active";
  let data: Awaited<ReturnType<typeof readDcaDashboardD1>>;
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const db = (getCloudflareContext().env as unknown as { DB: ReadD1 }).DB;
    data = await readDcaDashboardD1(db, user.id);
  } else {
    const board = getDcaBoard(user.id);
    const planIds = new Set(board.plans.map((plan) => plan.id));
    data = { board, records: listDcaExecutionHistory(user.id).filter((record) => planIds.has(record.planId)), managers: listNasdaqHoldingManagers() };
  }
  const { board, records, managers } = data;
  const monthlyBudget = await readDcaMonthlyBudget(user.id);
  return <>
    <PageHeader title="我的定投" lead="系统按计划生成投入估算；实际扣款以购买平台流水为准，可批量核对。"
      aside={<DcaPlanForm candidates={board.candidates} emptyUniverse={board.emptyUniverse} managers={managers} existingPlans={board.plans} defaultChannelKind={initialChannel} defaultAccount={initialChannel === "agency" ? initialAccount ?? undefined : undefined} defaultSymbol={initialSymbol ?? undefined} triggerLabel="新增定投" prominent />} />
    <DcaDashboard key={`${requestedRecordId ?? "overview"}:${initialSymbol ?? "all"}:${initialChannel ?? "all"}:${initialAccount ?? "all"}:${initialDetail ?? "all"}:${initialStatus}`} requestedRecordId={requestedRecordId} initialSymbol={initialSymbol} initialChannel={initialChannel} initialAccount={initialAccount} initialDetail={initialDetail} initialStatus={initialStatus} monthlyBudget={monthlyBudget} plans={board.plans} candidates={board.candidates} emptyUniverse={board.emptyUniverse} records={records} managers={managers} syncErrors={[]} today={todayISO()} />
  </>;
}
