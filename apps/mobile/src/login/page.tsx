import { siteHref } from "@/lib/site-path";
import Link from "@/components/site-navigation";
import { redirect } from "next/navigation";
import { ArrowLeft, Radar, ChartNoAxesCombined } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { resolveLoginDestination } from "@/lib/auth-navigation";
import { getCurrentUser } from "@/server/auth/context";

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const destination = resolveLoginDestination(next);
  if (await getCurrentUser()) redirect(siteHref("mobile", destination.href));

  const fromQuota = destination.href.startsWith("/quota");
  return <div className="login-desk mx-auto max-w-md">
    <Link href={fromQuota ? destination.href : "/market"} className="inline-flex min-h-10 items-center gap-2 text-sm text-muted-foreground">
      <ArrowLeft size={16} aria-hidden />{fromQuota ? "返回额度雷达" : "返回行情"}
    </Link>
    <section aria-labelledby="login-heading" className="phone-login">
      <ChartNoAxesCombined size={32} aria-hidden />
      <LoginForm destination={destination} />
    </section>
    <Link href="/quota" className="mt-3 flex min-h-11 items-center justify-center gap-2 text-sm text-primary">
      <Radar size={16} aria-hidden />查看公开申购额度
    </Link>
  </div>;
}
