import { getCurrentUser } from "@/server/auth/context";
import { fundDatabase } from "@/server/funds/database";
import { readQuotaNotice } from "@/server/jobs/quota-notice";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  const notice = await readQuotaNotice(await fundDatabase(), user?.id ?? null);
  return Response.json(notice, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}
