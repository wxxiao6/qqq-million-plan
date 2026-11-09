import { NextRequest, NextResponse } from "next/server";
import { loginHref } from "@/lib/auth-navigation";
import { parseRecordQuery, recordsHref } from "@/lib/record-filters";
import { getCurrentUser } from "@/server/auth/context";
import { investmentRecordsCsv } from "@/server/records/csv";
import { investmentRecordsD1, readInvestmentRecordsForExport } from "@/server/records/read";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const filters = parseRecordQuery(request.nextUrl.searchParams);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL(loginHref(recordsHref(filters)), request.nextUrl));
  const rows = await readInvestmentRecordsForExport(user.id, filters, await investmentRecordsD1());
  return new Response(investmentRecordsCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="investment-records.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
