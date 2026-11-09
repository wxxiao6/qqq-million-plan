import { redirect } from "next/navigation";
import { loginHref } from "@/lib/auth-navigation";
import { InvestmentRecords } from "@/components/investment-records";
import { PageHeader } from "@/components/region";
import { getCurrentUser } from "@/server/auth/context";
import { getDb } from "@/server/db";
import { HOLDING_FUNDS_SQL } from "@/server/funds/personal";
import { listPositionDetails, listNasdaqHoldingManagers } from "@/server/ledger";
import { readHoldingsManagementD1 } from "@/server/holdings/read-d1";
import { listDcaImportBatches, listDcaImportBatchesD1 } from "@/server/ledger/import-batches";
import type { ReadD1 } from "@/server/dca/read-d1";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

export const dynamic = "force-dynamic";

export default async function RecordsPage() {
  const user = await getCurrentUser();
  if (!user) redirect(loginHref("/records"));
  let data: Pick<Awaited<ReturnType<typeof readHoldingsManagementD1>>, "positions" | "names" | "managers" | "pendingNames">;
  let importBatches;
  if (process.env.CLOUDFLARE_RUNTIME === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const db = (getCloudflareContext().env as unknown as { DB: ReconcileD1 & ReadD1 }).DB;
    data = await readHoldingsManagementD1(db, user.id, false);
    importBatches = await listDcaImportBatchesD1(db, user.id);
  } else {
    const positions = listPositionDetails(user.id).filter((position) => position.exposure === "nasdaq" || position.exposure === "fund");
    const funds = getDb().prepare(HOLDING_FUNDS_SQL).all() as Array<{ code: string; name: string }>;
    data = { positions, names: Object.fromEntries(funds.map((fund) => [fund.code, fund.name])), managers: listNasdaqHoldingManagers(), pendingNames: {} };
    importBatches = listDcaImportBatches(user.id);
  }
  return <div className="page-stack"><PageHeader title="投资记录" lead="跨平台查看每一笔申购、扣款与份额确认，待确认记录可在这里核对。" />
    <InvestmentRecords positions={data.positions} names={{ ...data.pendingNames, ...data.names }} managers={data.managers} importBatches={importBatches} />
  </div>;
}
