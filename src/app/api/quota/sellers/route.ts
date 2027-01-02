import { quotaEvidenceUrl } from "@/lib/nasdaq-quota-summary";
import { normalizeSellers, type CatalogRow } from "@/server/funds/catalog";
import { fundDatabase } from "@/server/funds/database";

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code");
  if (!code || !/^\d{6}$/.test(code)) return new Response(null, { status: 400 });
  const db = await fundDatabase();
  const [rows] = await db.batch([db.prepare(`SELECT seller AS name, evidence_url AS sourceUrl
    FROM nasdaq_fund_sales_channels
    WHERE code=? AND channel_kind='agency' AND verification_status='verified' ORDER BY seller`).bind(code)]);
  const sellers = normalizeSellers(rows.results as CatalogRow["agencySellers"]);
  const sources = [...new Set(sellers.map(row => quotaEvidenceUrl(row.sourceUrl)).filter(Boolean))];
  return Response.json({ count: sellers.length, sellers: sellers.slice(0, 20).map(({ name }) => ({ name })), sources },
    { headers: { "Cache-Control": "no-store" } });
}
