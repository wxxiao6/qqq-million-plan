import { describe, expect, it } from "vitest";
import { loginHref, resolveLoginDestination } from "./auth-navigation";

describe("login navigation", () => {
  it("preserves each supported destination", () => {
    expect(resolveLoginDestination("/")).toEqual({ href: "/", label: "总览" });
    expect(resolveLoginDestination("/dca")).toEqual({ href: "/dca", label: "定投管理" });
    expect(resolveLoginDestination("/records")).toEqual({ href: "/records", label: "投资记录" });
    expect(resolveLoginDestination("/quota").href).toBe("/quota");
    expect(loginHref("/holdings/manage")).toBe("/login?next=%2Fholdings%2Fmanage");
    expect(loginHref("/records")).toBe("/login?next=%2Frecords");
  });

  it.each([undefined, ["/dca", "/quota"], "https://example.com", "//example.com", "javascript:alert(1)", "/login", "__proto__", "/dca?next=//example.com"])("falls back for invalid destination %j", (next) => {
    expect(resolveLoginDestination(next).href).toBe("/holdings/manage");
  });
});
