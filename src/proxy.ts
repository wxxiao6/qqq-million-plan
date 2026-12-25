import { NextResponse, type NextRequest } from "next/server";
import { siteHref } from "@/lib/site-path";

function isPhone(headers: Headers) {
  const agent = headers.get("user-agent") ?? "";
  if (/iPad|Tablet|Kindle|Silk\/|PlayBook|bot\b|crawler|spider/i.test(agent)) return false;
  const mobile = headers.get("sec-ch-ua-mobile");
  if (mobile === "?0" || mobile === "?1") return mobile === "?1";
  return /iPhone|iPod|Windows Phone|Android.*Mobile|Opera Mini|IEMobile/i.test(agent);
}

export async function proxy(request: NextRequest) {
  // These endpoints authenticate machine requests independently.
  if (request.method === "POST" && [
    "/api/ingestion/quota",
    "/api/jobs/refresh",
    "/api/jobs/reconcile",
    "/api/jobs/info",
  ].includes(request.nextUrl.pathname)) return NextResponse.next();

  if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    const origin = request.headers.get("origin");
    if (request.headers.get("sec-fetch-site") === "cross-site" || (origin && origin !== request.nextUrl.origin)) {
      return new NextResponse("Invalid origin", { status: 403, headers: { "Cache-Control": "no-store" } });
    }
  }
  if (request.method === "GET" || request.method === "HEAD") {
    const { pathname } = request.nextUrl;
    const mobile = siteHref("mobile", pathname);
    if (mobile !== pathname && isPhone(request.headers)) {
      const url = request.nextUrl.clone();
      url.pathname = mobile;
      return NextResponse.redirect(url, {
        status: 307,
        headers: { "Cache-Control": "private, no-store", Vary: "User-Agent, Sec-CH-UA-Mobile" },
      });
    }
  }
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
