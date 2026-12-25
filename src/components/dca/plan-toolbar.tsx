import type { ReactNode } from "react";
import { BulkPlanDialog } from "./bulk-plan-dialog";

export function DcaPlanToolbar({ add, children }: { add: ReactNode; children?: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}<BulkPlanDialog />{add}</div>;
}
