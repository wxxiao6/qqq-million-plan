"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BriefcaseBusiness, CalendarDays, ClipboardList, House, LogIn, Radar, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { loginHref } from "@/lib/auth-navigation";
import { AccountMenu } from "@/components/account-menu";
import { InstallAppButton } from "@/components/pwa";

const MAIN_NAV = [
  { href: "/", label: "总览", icon: House },
  { href: "/quota", label: "额度雷达", icon: Radar },
  { href: "/holdings/manage", label: "收益与持仓", icon: BriefcaseBusiness },
  { href: "/dca", label: "我的定投", icon: CalendarDays },
  { href: "/records", label: "投资记录", icon: ClipboardList },
] as const;

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();

  return (
    <header className="app-shell sticky top-0 z-20 border-b border-border/80 bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-5 py-3.5 sm:gap-5 sm:px-8 lg:px-10">
        <Link href="/" className="brand shrink-0 no-underline">
          <span className="brand-mark" aria-hidden="true" />
          <span>百万纳指计划</span>
        </Link>
        <nav aria-label="主导航" className="hidden min-w-0 flex-1 items-center justify-center gap-2 lg:flex">
          {MAIN_NAV.map(({ href, label, icon: Icon }) => {
            const current = pathname === href || pathname.startsWith(`${href}/`);
            return <Link
              key={href}
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                current ? "bg-secondary text-foreground font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </Link>;
          })}
        </nav>
        <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-3">
          <InstallAppButton />
          {user ? <AccountMenu email={user.email} /> : <>
            <span className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground", pathname !== "/login" && "max-[500px]:hidden")}><UserRound className="size-3.5" aria-hidden="true" />访客模式</span>
            {pathname !== "/login" && <Link href={loginHref(pathname)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85"><LogIn className="size-3.5" aria-hidden="true" />登录</Link>}
          </>}
        </div>
      </div>
    </header>
  );
}
