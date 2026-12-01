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

function AmountVisibilityButton() {
  const visible = useAmountVisibility();
  const label = `${visible ? "隐藏" : "显示"}投资金额`;
  return <button type="button" title={label} aria-label={label} aria-pressed={!visible}
    className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    onClick={() => setAmountVisibility(!visible)}>
    {visible ? <Eye className="size-[18px]" aria-hidden="true" /> : <EyeOff className="size-[18px]" aria-hidden="true" />}
  </button>;
}

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();

  return (
    <header className="app-shell sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur-xl">
      <div className="mx-auto flex min-h-[5.25rem] max-w-[1360px] items-center gap-8 px-6 sm:px-9">
        <Link href="/" className="brand w-fit min-w-0 no-underline">
          <span className="brand-mark" aria-hidden="true">N<span className="brand-mark-arrow">↗</span></span>
          <span className="brand-copy"><span>百万纳指计划</span><small>让长期投入更从容</small></span>
        </Link>
        <nav aria-label="投资导航" className="flex min-w-0 flex-1 items-stretch gap-3 overflow-x-auto self-stretch md:gap-5">
          {INVESTMENT_NAV.map(({ href, label }) => {
            const current = pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
            return <Link key={href} href={!user && href === "/" ? loginHref("/") : href} aria-current={current ? "page" : undefined}
              className={cn("relative inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-1 text-sm outline-offset-[-3px] transition-colors", current ? "font-semibold text-primary after:absolute after:inset-x-1 after:bottom-0 after:h-[3px] after:rounded-full after:bg-primary" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </Link>;
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5 lg:gap-2">
          {user ? <>
            <AmountVisibilityButton />
            <AccountMenu email={user.email} />
          </> : <>
            <span className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground sm:inline-flex"><UserRound className="size-3.5" aria-hidden="true" />访客模式</span>
            {pathname === "/market" ? <SignInLink destination="/" /> : pathname !== "/login" && <Suspense fallback={<SignInLink destination={pathname} />}><SignInCurrentPage pathname={pathname} /></Suspense>}
          </>}
          <div className="lg:hidden"><InstallAppButton /></div>
        </div>
      </div>
    </header>
  );
}
