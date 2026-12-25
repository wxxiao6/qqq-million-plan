import { researchPaths } from "./research-paths";

export type Site = "pc" | "mobile";

// Only page URLs have a mobile counterpart. Keep API, downloads and external URLs intact.
const pages = new Set([
  "/", "/login", "/market", "/market/temperature", ...researchPaths, "/holdings", "/holdings/manage",
  "/holdings/overview", "/dca", "/quota", "/records",
]);

export function siteHref(site: Site, href: string) {
  if (site === "pc") return href;
  const [path] = href.split(/[?#]/, 1);
  if (!pages.has(path)) return href;
  return path === "/" ? `/m${href.slice(1)}` : `/m${href}`;
}

export function pagePath(pathname: string) {
  if (pathname === "/m") return "/";
  return pathname.startsWith("/m/") ? pathname.slice(2) : pathname;
}
