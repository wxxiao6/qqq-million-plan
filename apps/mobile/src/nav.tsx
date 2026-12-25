"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { CalendarRange, ChartCandlestick, ChartPie, House, Radar, ReceiptText } from "lucide-react";
import { loginHref } from "@/lib/auth-navigation";
import { pagePath } from "@/lib/site-path";
import Link from "@/components/site-navigation";
import { MarketAssistant } from "@/components/market-assistant";
import { AccountMenu } from "@/components/account-menu";
import { InstallAppButton } from "@/components/pwa";
import { AmountVisibilityButton, Brand, NavigationLabel, SignInLink, SignInCurrentPage } from "@/components/nav-controls";

const destinations = [
  { href: "/", label: "首页", icon: House },
  { href: "/holdings", label: "持仓", icon: ChartPie },
  { href: "/dca", label: "定投", icon: CalendarRange },
  { href: "/quota", label: "额度", icon: Radar },
  { href: "/records", label: "记录", icon: ReceiptText },
];

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = pagePath(usePathname());
  return <header className="mobile-shell">
    <div className="mobile-toolbar">
      <Link href={user ? "/" : "/market"} className="brand" aria-label="百万纳指计划"><Brand /></Link>
      <Link href="/market" className="market-entry" aria-current={pathname.startsWith("/market") ? "page" : undefined}>
        <ChartCandlestick size={17} aria-hidden /><NavigationLabel label="行情" />
      </Link>
      <MarketAssistant inline />
      <InstallAppButton />
      {user ? <><AmountVisibilityButton /><AccountMenu email={user.email} /></> : pathname !== "/login" && (
        <Suspense fallback={<SignInLink destination={pathname} />}><SignInCurrentPage pathname={pathname} /></Suspense>
      )}
    </div>
    {pathname !== "/login" && <nav aria-label="投资导航">
      {destinations.map(({ href, label, icon: Icon }) => {
        const current = pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
        return <Link key={href} href={!user && href === "/" ? loginHref("/") : href} aria-current={current ? "page" : undefined}>
          <Icon aria-hidden size={21} strokeWidth={current ? 2.4 : 1.8} /><NavigationLabel label={label} />
        </Link>;
      })}
    </nav>}
  </header>;
}
