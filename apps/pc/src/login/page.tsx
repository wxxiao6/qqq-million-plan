import { siteHref } from "@/lib/site-path";
import Link from "@/components/site-navigation";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, CalendarDays, LockKeyhole, Radar } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { resolveLoginDestination } from "@/lib/auth-navigation";
import { getCurrentUser } from "@/server/auth/context";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const destination = resolveLoginDestination(next);
  if (await getCurrentUser()) redirect(siteHref("pc", destination.href));

  return (
    <div className="login-desk mx-auto max-w-5xl py-4">
      <Link href={destination.href.startsWith("/quota") ? destination.href : "/market"} className="inline-flex min-h-10 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"><ArrowLeft className="size-4" aria-hidden="true" />{destination.href.startsWith("/quota") ? "返回额度雷达" : "返回行情"}</Link>
      <div className="login-box mt-6 grid grid-cols-2 overflow-hidden rounded-3xl border border-border bg-card">
        <section aria-labelledby="login-intro" className="login-art p-10">
          <p className="font-mono text-[11px] tracking-[0.18em] text-copper">NASDAQ PLAN</p>
          <h2 id="login-intro" className="mt-5 text-4xl font-semibold leading-[1.4] tracking-tight">每一笔投入，<br />都能回看。</h2>
          <p className="mt-5 max-w-sm text-sm leading-7 text-muted-foreground">查看持仓收益，核对申购额度，跟踪每期定投。</p>
          <div className="mt-8 space-y-5">
            <div className="flex items-start gap-3"><span className="rounded-xl bg-secondary p-2.5"><BriefcaseBusiness className="size-4 text-copper" aria-hidden="true" /></span><div><h2 className="text-sm font-medium">持仓一目了然</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">按基金和渠道，查看持仓与收益。</p></div></div>
            <div className="flex items-start gap-3"><span className="rounded-xl bg-secondary p-2.5"><CalendarDays className="size-4 text-copper" aria-hidden="true" /></span><div><h2 className="text-sm font-medium">定投有序进行</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">管理投资计划，回看每一次执行。</p></div></div>
          </div>
          <Link href="/quota" className="mt-8 inline-flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground hover:text-foreground"><Radar className="size-4" aria-hidden="true" />查看公开申购额度<ArrowUpRight className="size-3.5" aria-hidden="true" /></Link>
        </section>
        <section aria-labelledby="login-heading" className="self-center p-10">
          <div className="mb-6 flex items-center gap-2 border-b border-border pb-5 text-xs text-muted-foreground"><LockKeyhole className="size-3.5 text-copper" aria-hidden="true" />持仓与定投需登录后使用</div>
          <LoginForm destination={destination} />
        </section>
      </div>
    </div>
  );
}
