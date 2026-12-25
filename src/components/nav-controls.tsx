"use client";

import { useLinkStatus } from "next/link";
import Link from "@/components/site-navigation";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, LoaderCircle, LogIn, LayoutDashboard, ChartCandlestick, ChartPie, CalendarRange, Radar, Files } from "lucide-react";
import { loginHref } from "@/lib/auth-navigation";
import { setAmountVisibility, useAmountVisibility } from "@/components/amount-visibility";

export function SignInLink({ destination }: { destination: string }) {
  return <Link href={loginHref(destination)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85">
    <LogIn className="size-3.5" aria-hidden="true" />登录
  </Link>;
}

export function SignInCurrentPage({ pathname }: { pathname: string }) {
  const query = useSearchParams().toString();
  return <SignInLink destination={query ? `${pathname}?${query}` : pathname} />;
}

export function AmountVisibilityButton() {
  const visible = useAmountVisibility();
  const label = `${visible ? "隐藏" : "显示"}投资金额`;
  return <button type="button" title={label} aria-label={label} aria-pressed={!visible}
    className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    onClick={() => setAmountVisibility(!visible)}>
    {visible ? <Eye className="size-[18px]" aria-hidden="true" /> : <EyeOff className="size-[18px]" aria-hidden="true" />}
  </button>;
}

export function NavigationLabel({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return <span aria-busy={pending} className="inline-flex items-center gap-1.5">
    {label}
    {pending ? <>
      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
      <span role="status" className="sr-only">正在打开{label}</span>
    </> : null}
  </span>;
}

export const icons = [LayoutDashboard, ChartCandlestick, ChartPie, CalendarRange, Radar, Files];

export function Brand() {
  return <>
      <svg aria-hidden="true" width="37" height="37" viewBox="0 0 40 40" fill="none">
        <rect width="40" height="40" rx="12" fill="#60e4c4" />
        <path d="M10 29V13l12 14V11h8m-6 0 6 6" stroke="#102f36" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="brand-copy"><span>百万纳指计划</span><small>NASDAQ PLAN</small></span>
  </>;
}
