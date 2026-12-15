"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Eye, EyeOff, LoaderCircle, LogIn, UserRound, LayoutDashboard, ChartCandlestick, ChartPie, CalendarRange, Radar, Files, PanelLeftClose, PanelLeftOpen } from "lucide-react";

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

function NavigationLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span aria-busy={pending} className="inline-flex items-center gap-1.5">
    {label}
    {pending ? <>
      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
      <span role="status" className="sr-only">正在打开{label}</span>
    </> : null}
  </span>;
}

const icons = [LayoutDashboard, ChartCandlestick, ChartPie, CalendarRange, Radar, Files];

export function AppNav({ user }: { user: { email: string } | null }) {
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  const Toggle = compact ? PanelLeftOpen : PanelLeftClose;
  return <header className="app-shell" data-compact={compact}>
    <Link href={user ? "/" : "/market"} className="brand" aria-label="百万纳指计划">
      <svg aria-hidden="true" width="37" height="37" viewBox="0 0 40 40" fill="none">
        <rect width="40" height="40" rx="12" fill="#60e4c4" />
        <path d="M10 29V13l12 14V11h8m-6 0 6 6" stroke="#102f36" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="brand-copy"><span>百万纳指计划</span><small>NASDAQ PLAN</small></span>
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
        <div className="lg:hidden"><InstallAppButton /></div>
      </div>
    </div>
  </header>;
}
