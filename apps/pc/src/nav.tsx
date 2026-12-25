"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { UserRound, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { INVESTMENT_NAV, loginHref } from "@/lib/auth-navigation";
import { AccountMenu } from "@/components/account-menu";
import { AmountVisibilityButton, Brand, icons, NavigationLabel, SignInLink, SignInCurrentPage } from "@/components/nav-controls";

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const Toggle = compact ? PanelLeftOpen : PanelLeftClose;
  return <header className="app-shell" data-compact={compact}>
    <Link href={user ? "/" : "/market"} className="brand" aria-label="百万纳指计划">
      <Brand />
    </Link>
    <nav aria-label="投资导航" id="investment-nav">
      {INVESTMENT_NAV.map(({ href, label }, index) => {
        const current = pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
        const Icon = icons[index];
        return <Link key={href} href={!user && href === "/" ? loginHref("/") : href} title={label} aria-label={label}
          aria-current={current ? "page" : undefined}>
          <Icon aria-hidden="true" size={19} strokeWidth={1.8} /><NavigationLabel label={label} />
        </Link>;
      })}
    </nav>
    <div className="rail-tools">
      <button type="button" className="rail-toggle" onClick={() => setCompact(!compact)} aria-controls="investment-nav"
        aria-expanded={!compact} title={compact ? "展开导航" : "收起导航"} aria-label={compact ? "展开导航" : "收起导航"}>
        <Toggle aria-hidden size={18} /><span>收起导航</span>
      </button>
      <div className="rail-account">
        {user ? <><AccountMenu email={user.email} /><AmountVisibilityButton /></> : <>
          <span className="guest-label"><UserRound className="size-4" aria-hidden />访客模式</span>
          {pathname === "/market" ? <SignInLink destination="/" /> : pathname !== "/login" && <Suspense fallback={<SignInLink destination={pathname} />}><SignInCurrentPage pathname={pathname} /></Suspense>}
        </>}
      </div>
    </div>
  </header>;
}
