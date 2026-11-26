import { beijingTodayISO } from '@/lib/format';
import { fundDatabase } from '@/server/funds/database';
import { reconcileDueDcaPlansD1 } from '@/server/ledger/reconcile-d1';
import { NextResponse } from "next/server";
import { getDb } from "@/server/db";
import { authorizeQuotaToken, ingestQuotaPayload, QuotaIngestionError } from "@/server/funds/quota-ingestion";
import { ingestQuotaPayloadD1, type QuotaD1 } from "@/server/funds/quota-ingestion-d1";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!authorizeQuotaToken(request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? request.headers.get("X-Quota-Ingest-Token"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const key = request.headers.get("Idempotency-Key");
  if (!key) return NextResponse.json({ error: "missing_idempotency_key" }, { status: 400 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  try {
    const result = process.env.CLOUDFLARE_RUNTIME === "1"
      ? await (async () => {
        const { getCloudflareContext } = await import("@opennextjs/cloudflare");
        const { env } = getCloudflareContext();
        return ingestQuotaPayloadD1((env as unknown as { DB: QuotaD1 }).DB, body, key);
      })()
      : ingestQuotaPayload(getDb(), body, key);
    const today = beijingTodayISO();
    if (result.accepted && !result.rejected && beijingTodayISO(new Date((body as {observedAt: string}).observedAt)) === today) {
      const errors = await reconcileDueDcaPlansD1(await fundDatabase(), today, true);
      if (errors.length) return NextResponse.json({ok: false, ...result, error: 'dca_booking_failed', errors}, {status: 503});
    }
    return NextResponse.json({ ok: true, ...result }, { status: result.reused ? 200 : 201 });
  } catch (error) {
    if (error instanceof QuotaIngestionError) return NextResponse.json({ error: error.code, message: error.message, details: error.details }, { status: error.code === "idempotency_conflict" ? 409 : 422 });
    return NextResponse.json({ error: "ingestion_failed" }, { status: 500 });
  }
}
