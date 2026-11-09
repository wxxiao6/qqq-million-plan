import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/quota" }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname, useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("radix-ui", () => {
  const pass = ({ children }: { children: ReactNode }) => <>{children}</>;
  return { DropdownMenu: { Root: pass, Trigger: pass, Portal: pass, Content: pass, Label: pass, Separator: () => null, Item: pass } };
});

import { AccountMenu } from "@/components/account-menu";

describe("AccountMenu", () => {
  it("exposes all product destinations and marks the current page", () => {
    route.pathname = "/records";
    const html = renderToStaticMarkup(<AccountMenu email="user@example.com" />);

    expect(html).toContain('href="/quota"');
    expect(html).toContain('href="/holdings/manage"');
    expect(html).toContain('href="/dca"');
    expect(html).toContain('href="/records" aria-current="page"');
    expect(html).toContain("投资记录");
  });
});
