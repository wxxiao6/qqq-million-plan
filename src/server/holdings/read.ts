import { getDb } from "../db";
import { listDcaPlans } from "../dca";
import type { ReadD1 } from "../dca/read-d1";
import { HOLDING_FUNDS_SQL, PENDING_FUNDS_SQL } from "../funds/personal";
import { listNasdaqHoldingManagers, listPositionDetails } from "../ledger";
import { assembleFundHoldings, readFundHoldingsD1, readHoldingsManagementD1 } from "./read-d1";

function readLocalFundHoldings() {
  const db = getDb();
  return assembleFundHoldings(
    listPositionDetails(),
    db.prepare(PENDING_FUNDS_SQL).all() as Parameters<typeof assembleFundHoldings>[1],
    db.prepare(HOLDING_FUNDS_SQL).all() as Parameters<typeof assembleFundHoldings>[2],
    listNasdaqHoldingManagers(),
  );
}

async function cloudDatabase() {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  return (getCloudflareContext().env as unknown as { DB: ReadD1 }).DB;
}

/** Portfolio valuations only. Authenticate the owner before calling from a route. */
export async function loadFundHoldings() {
  return process.env.CLOUDFLARE_RUNTIME === "1"
    ? readFundHoldingsD1(await cloudDatabase())
    : readLocalFundHoldings();
}

/** The holding dialogs also require the user's available plans. */
export async function loadHoldingsManagement() {
  return process.env.CLOUDFLARE_RUNTIME === "1"
    ? readHoldingsManagementD1(await cloudDatabase())
    : { ...readLocalFundHoldings(), plans: listDcaPlans() };
}
