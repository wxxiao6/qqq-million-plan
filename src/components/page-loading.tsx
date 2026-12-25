import { LoaderCircle } from "lucide-react";
import { PageHeader } from "@/components/region";

export function PageLoading({
  title = "正在打开页面",
  message = "正在加载页面内容…",
}: {
  title?: string;
  message?: string;
}) {
  return <section aria-busy="true" aria-label={title} className="space-y-6">
    <PageHeader title={title} />
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      {message}
    </p>
    <div aria-hidden="true" className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((item) => <div key={item} className="h-24 rounded-2xl border border-border bg-muted/50 motion-safe:animate-pulse" />)}
      </div>
      <div className="h-72 rounded-2xl border border-border bg-muted/50 motion-safe:animate-pulse" />
    </div>
  </section>;
}
