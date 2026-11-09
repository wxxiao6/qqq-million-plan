import type { ReactNode } from "react";

export function DcaPlanToolbar({ add, children }: { add: ReactNode; children?: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}{add}</div>;
}
