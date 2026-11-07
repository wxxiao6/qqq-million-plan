import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/quota" }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => <button>账号</button> }));
vi.mock("@/components/pwa", () => ({ InstallAppButton: () => null }));

import { AppNav } from "@/components/app-nav";

describe("AppNav", () => {
  it("shows the desktop product destinations and marks the active route", () => {
    route.pathname = "/";
    const home = renderToStaticMarkup(<AppNav user={{ email: "user@example.com" }} />);
    expect(home).toContain('href="/" aria-current="page"');
    route.pathname = "/holdings/manage";
    const html = renderToStaticMarkup(<AppNav user={{ email: "user@example.com" }} />);
    expect(html).toContain('aria-label="主导航"');
    expect(html).toContain('href="/"');
    expect(html).toContain("总览");
    expect(html).toContain("额度雷达");
    expect(html).toContain("收益与持仓");
    expect(html).toContain("我的定投");
    expect(html).toContain("投资记录");
    expect(html).toContain('href="/holdings/manage" aria-current="page"');
  });

  it("keeps existing guest login behavior while exposing the same navigation", () => {
    route.pathname = "/quota";
    const html = renderToStaticMarkup(<AppNav user={null} />);
    expect(html).toContain('href="/login?next=%2Fquota"');
    expect(html).toContain('href="/quota" aria-current="page"');
  });
  it("marks the investment record destination as active", () => {
    route.pathname = "/records";
    const html = renderToStaticMarkup(<AppNav user={{ email: "user@example.com" }} />);
    expect(html).toContain('href="/records" aria-current="page"');
  });
});
