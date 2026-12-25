import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { expect, it } from "vitest";
import { loginHref, resolveLoginDestination } from "@/lib/auth-navigation";
import { pagePath, siteHref } from "@/lib/site-path";
import Link, { PageForm, SiteContext } from "./site-navigation";

it.each(["pc", "mobile"] as const)("keeps links, login and GET filters on the %s site", site => {
  const prefix = site === "mobile" ? "/m" : "";
  const href = "/dca?scope=today#dca-plans";
  const $ = load(renderToStaticMarkup(<SiteContext value={site}>
    <Link href={href}>plans</Link>
    <Link href={loginHref("/holdings?fund=016452")}>login</Link>
    <PageForm action="/records"><input name="month" /></PageForm>
  </SiteContext>));
  expect($("a").first().attr("href")).toBe(prefix + href);
  const login = new URL($("a").last().attr("href")!, "https://finance.example");
  expect(login.pathname).toBe(`${prefix}/login`);
  const target = resolveLoginDestination(login.searchParams.get("next")!);
  expect(siteHref(site, target.href)).toBe(`${prefix}/holdings?fund=016452`);
  expect($("form").attr("action")).toBe(`${prefix}/records`);
});

it("prefixes only page paths and keeps fragments and non-page URLs intact", () => {
  expect(siteHref("mobile", "/?a=1#tasks")).toBe("/m?a=1#tasks");
  expect(pagePath("/m")).toBe("/");
  expect(pagePath("/market")).toBe("/market");
  expect(pagePath("/m/market/temperature")).toBe("/market/temperature");
  for (const href of ["/m", "/m/market", "/records/export?month=2026-11", "/api/health", "#heat-method", "//other.example", "https://other.example/quota"]) {
    expect(siteHref("mobile", href)).toBe(href);
  }
});
