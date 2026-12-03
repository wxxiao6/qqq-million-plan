import { beijingTodayISO } from "@/lib/format";
import { fundDatabase } from "@/server/funds/database";
import { quotaSourceHosts } from "@/server/funds/quota-ingestion";

export const dynamic = "force-dynamic";

type Fund = {
  fundCode: string;
  name: string;
  manager: string;
  theme: string;
  shareClass: string;
  venue: "exchange" | "otc";
  currency: "CNY" | "USD";
  detailUrl: string;
};

export async function GET(request: Request) {
  const scope = new URL(request.url).searchParams.get("scope") ?? "nasdaq";
  if (scope !== "nasdaq" && scope !== "all") {
    return Response.json({ error: "invalid_scope" }, { status: 400 });
  }

  const db = await fundDatabase();
  const [catalog] = await db.batch([
    db.prepare(`SELECT code AS fundCode, name, manager, theme, share_class AS shareClass,
                       venue, currency, detail_url AS detailUrl
                FROM nasdaq_funds WHERE ? = 'all' OR theme GLOB 'nasdaq_*'
                ORDER BY code`).bind(scope),
  ]);
  const funds = (catalog.results as Fund[]).map((fund) => ({
    ...fund,
    channels: fund.venue === "exchange" ? ["exchange"] : ["direct", "agency"],
  }));

  return Response.json({
    schemaVersion: 1,
    businessDate: beijingTodayISO(),
    scope,
    fundCount: funds.length,
    channelCount: funds.reduce((count, fund) => count + fund.channels.length, 0),
    allowedSourceHosts: quotaSourceHosts(),
    funds,
  }, { headers: { "Cache-Control": "no-store" } });
}
