import { pageVersion, withMarket } from "@/server/pages/version";
import { loadCompositeHistory } from "@/server/market/nasdaq-composite";

export async function GET(request: Request) {
  const version = await pageVersion();
  const overview = new URL(request.url).searchParams.get("market") === "1";
  const result = version && overview ? await withMarket(version, await loadCompositeHistory()) : version;
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
