import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";
import { researchPaths } from "./lib/research-paths";

const request = (path = "/dca", init?: ConstructorParameters<typeof NextRequest>[1]) => new NextRequest(`https://finance.example${path}`, init);

describe("site request protections", () => {
  it("allows anonymous access and prevents shared caching", async () => {
    const response = await proxy(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("www-authenticate")).toBe(false);
  });

  it("rejects cross-origin writes while allowing same-origin writes", async () => {
    expect((await proxy(request("/dca", { method: "POST", headers: { origin: "https://other.example" } }))).status).toBe(403);
    expect((await proxy(request("/dca", { method: "POST", headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect((await proxy(request("/dca", { method: "POST", headers: { origin: "https://finance.example" } }))).status).toBe(200);
  });

  it("leaves machine POST endpoints to their independent authentication", async () => {
    for (const path of ["/api/jobs/refresh", "/api/jobs/reconcile", "/api/jobs/info", "/api/ingestion/quota"]) {
      expect((await proxy(request(path, { method: "POST", headers: { origin: "https://other.example" } }))).status).toBe(200);
      expect((await proxy(request(path, { method: "PUT", headers: { origin: "https://other.example" } }))).status).toBe(403);
    }
  });
});

const phone = { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148" };

describe("same-origin device routing", () => {
  it.each(["/", "/market", "/market/temperature", ...researchPaths, "/quota", "/login", "/dca", "/records", "/holdings", "/holdings/manage", "/holdings/overview"])("redirects %s once without changing the query", async (path) => {
    const query = "?q=%E7%BA%B3%E6%8C%87&q=A&next=%2Fdca%3Fadd%3D1";
    const response = await proxy(request(path + query, { headers: phone }));
    expect(response.status).toBe(307);
    const target = `/m${path === "/" ? "" : path}${query}`;
    expect(response.headers.get("location")).toBe(`https://finance.example${target}`);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("vary")).toContain("Sec-CH-UA-Mobile");
    expect((await proxy(request(target, { headers: phone }))).headers.has("location")).toBe(false);
  });

  it.each(["/api/health", "/api/auth/login", "/records/export", "/research/ndx-highs-2026-12-18.xlsx", "/market/research/draft", "/sw.js", "/manifest.webmanifest", "/_next/static/app.js", "/favicon.ico", "/unknown", "/m/market"])("leaves %s alone", async path => {
    expect((await proxy(request(path, { headers: phone }))).headers.has("location")).toBe(false);
  });

  it.each([
    ["Mozilla/5.0 (Linux; Android 13; Pixel) Mobile Safari/537.36", 307],
    ["Mozilla/5.0 (Linux; Android 13; Tablet) Mobile Safari/537.36", 200],
    ["Mozilla/5.0 (Linux; Android 12; SM-X700) Chrome/110.0 Safari/537.36", 200],
    ["Mozilla/5.0 (iPad; CPU OS 16) Mobile/15E148 Safari/604.1", 200],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 200],
    ["Googlebot/2.1 (Android Mobile)", 200],
  ] as const)("classifies %s", async (agent, status) => {
    expect((await proxy(request("/quota", { headers: { "user-agent": agent } }))).status).toBe(status);
  });

  it("respects mobile client hints and does not redirect writes or preflight", async () => {
    expect((await proxy(request("/market", { method: "HEAD", headers: { "sec-ch-ua-mobile": "?1" } }))).status).toBe(307);
    expect((await proxy(request("/market", { headers: { ...phone, "sec-ch-ua-mobile": "?0" } }))).status).toBe(200);
    for (const method of ["POST", "PUT", "OPTIONS"]) {
      expect((await proxy(request("/dca", { method, headers: phone }))).status).toBe(200);
    }
    expect((await proxy(request("/m/dca", { method: "POST", headers: { ...phone, origin: "https://other.example" } }))).status).toBe(403);
  });
});
