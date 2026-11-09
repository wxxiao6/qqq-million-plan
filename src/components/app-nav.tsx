"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Eye, EyeOff, LogIn, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { INVESTMENT_NAV, loginHref } from "@/lib/auth-navigation";
import { AccountMenu } from "@/components/account-menu";
import { setAmountVisibility, useAmountVisibility } from "@/components/amount-visibility";
import { InstallAppButton } from "@/components/pwa";

function SignInLink({ destination }: { destination: string }) {
  return <Link href={loginHref(destination)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85">
    <LogIn className="size-3.5" aria-hidden="true" />登录
  </Link>;
}

function SignInCurrentPage({ pathname }: { pathname: string }) {
  const query = useSearchParams().toString();
  return <SignInLink destination={query ? `${pathname}?${query}` : pathname} />;
}

function AmountVisibilityButton({ pathname }: { pathname: string }) {
  const visible = useAmountVisibility();
  const scope = pathname === "/records" ? "投资记录" : "持仓总览";
  const label = `${visible ? "隐藏" : "显示"}${scope}金额`;
  return <button type="button" title={label} aria-label={label} aria-pressed={!visible}
    className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    onClick={() => setAmountVisibility(!visible)}>
    {visible ? <Eye className="size-[18px]" aria-hidden="true" /> : <EyeOff className="size-[18px]" aria-hidden="true" />}
  </button>;
}

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();

  return (
    <header className="app-shell sticky top-0 z-20 border-b border-border/80 bg-background/95 backdrop-blur-xl">
      <div className="mx-auto grid min-h-16 max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-5 sm:px-8 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:min-h-[4.75rem] lg:px-10">
        <Link href="/quota" className="brand w-fit min-w-0 no-underline">
          <span className="brand-mark" aria-hidden="true" />
          <span>百万纳指计划</span>
        </Link>
        <nav aria-label="投资导航" className="col-span-2 row-start-2 flex items-stretch gap-2 overflow-x-auto md:col-span-1 md:row-start-1 md:self-stretch md:gap-4">
          {INVESTMENT_NAV.map(({ href, label }) => {
            const current = pathname === href || pathname.startsWith(`${href}/`);
            return <Link key={href} href={href} aria-current={current ? "page" : undefined}
              className={cn("relative inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-2 text-sm outline-offset-[-3px] transition-colors", current ? "font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-copper" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </Link>;
          })}
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-1.5 md:col-start-3 lg:gap-2">
          {user ? <>
            <AmountVisibilityButton pathname={pathname} />
            <AccountMenu email={user.email} />
          </> : <>
            <span className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground sm:inline-flex"><UserRound className="size-3.5" aria-hidden="true" />访客模式</span>
            {pathname !== "/login" && <Suspense fallback={<SignInLink destination={pathname} />}><SignInCurrentPage pathname={pathname} /></Suspense>}
          </>}
          <div className="lg:hidden"><InstallAppButton /></div>
        </div>
      </div>
    </header>
  );
}
