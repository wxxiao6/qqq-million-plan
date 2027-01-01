import { describe, expect, it } from "vitest";
import { INVESTMENT_NAV, loginHref, resolveLoginDestination } from "./auth-navigation";

describe("login navigation", () => {
  it("includes the market alongside overview and preserves the old holdings link", () => {
    expect(INVESTMENT_NAV.map(({ href }) => href)).toEqual(["/", "/market", "/holdings", "/dca", "/quota", "/records"]);
    expect(loginHref("/market/temperature")).toBe("/login?next=%2Fmarket%2Ftemperature");
    expect(loginHref("/")).toBe("/login?next=%2F");
    for (const item of INVESTMENT_NAV) expect(resolveLoginDestination(item.href)).toEqual(item);
    expect(loginHref("/holdings/manage")).toBe("/login?next=%2Fholdings%2Fmanage");
  });

  it.each([undefined, ["/dca", "/quota"], "https://example.com", "//example.com", "/\\example.com", "/%2fexample.com", "javascript:alert(1)", "/login", "__proto__", "/dca#foo", "/dca\n?record=42"])("falls back for invalid destination %j", (next) => {
    expect(resolveLoginDestination(next).href).toBe("/");
  });

  it("keeps a valid record and known public filters through a login round trip", () => {
    const next = new URL(loginHref("/dca?record=42"), "http://localhost").searchParams.get("next");
    expect(resolveLoginDestination(next ?? undefined)).toEqual({ href: "/dca?record=42", label: "我的定投" });
    expect(resolveLoginDestination("/quota?channel=direct&usdChannel=agency&sort=tracking_asc&type=sp500&next=//evil.example").href)
      .toBe("/quota?channel=direct&usdChannel=agency&sort=tracking_asc&type=sp500");
  });

  it("keeps a direct company selection through the three protected entry points", () => {
    const account = new URLSearchParams({ account: "direct:南方基金" });
    const plan = new URLSearchParams({ planChannel: "direct", platform: "direct:南方基金" });
    for (const url of [`/holdings?${account}`, `/records?${account}`, `/dca?${plan}`]) {
      const next = new URL(loginHref(url), "http://localhost").searchParams.get("next");
      expect(resolveLoginDestination(next ?? undefined).href).toBe(url);
    }
  });

  it("preserves a stable named platform in each login round trip", () => {
    const key = "named:2fdbf36a-bc1a-42f6-8025-d9b3115ef383";
    const account = new URLSearchParams({ account: key });
    const plan = new URLSearchParams({ planChannel: "agency", platform: key });
    for (const url of [`/holdings?${account}`, `/records?${account}`, `/dca?${plan}`]) {
      const next = new URL(loginHref(url), "http://localhost").searchParams.get("next");
      expect(resolveLoginDestination(next ?? undefined).href).toBe(url);
    }
    expect(resolveLoginDestination("/records?account=named%3Ainvalid").href).toBe("/records");
  });

  it.each(["/dca?record=1&record=2", "/dca?record=0", "/dca?record=9007199254740992", "/dca?record=%2F%2Fevil.example", "/dca?next=//example.com"])("discards invalid or unknown parameters in %s", (next) => {
    expect(resolveLoginDestination(next).href).toBe("/dca");
  });
});

it("preserves a public quota search through sign-in while rejecting duplicate status values", () => {
  expect(resolveLoginDestination("/quota?type=all&q=016452&status=unknown").href).toBe("/quota?type=all&q=016452&status=unknown");
  expect(resolveLoginDestination("/quota?status=open&status=paused&q=016452").href).toBe("/quota?q=016452");
});

it("retains a single supported quota currency across login", () => {
  expect(resolveLoginDestination("/quota?currency=USD&q=000055").href).toBe("/quota?currency=USD&q=000055");
  expect(resolveLoginDestination("/quota?currency=EUR").href).toBe("/quota");
  expect(resolveLoginDestination("/quota?currency=CNY&currency=USD").href).toBe("/quota");
});
