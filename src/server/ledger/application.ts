import { firstApplicationConflict, matchesFirstApplication, type ApplicationAttribution } from "@/lib/subscription-date";
import type { PendingInput } from "./pending";

export type ApplicationEvidence = { first: string | null; tDate: string | null; tDateSource: ApplicationAttribution["source"] };

// Read the installment even for later periods. The original first application
// separately protects its identity and old plans with complete evidence.
export const applicationEvidenceSql = `p.t_date AS tDate,p.t_date_source AS tDateSource,
  (SELECT json_object('day',d.first_application_on,'cutoff',d.first_cutoff_period,
    'executionOn',d.first_execution_on,'tDate',d.first_t_date,'source',d.first_t_source)
  FROM dca_plans d WHERE d.id=p.dca_plan_id AND d.first_execution_on=p.execution_on
    AND d.first_application_on IS NOT NULL AND d.first_cutoff_period IS NOT NULL AND d.first_t_date IS NOT NULL) AS first`;

export function confirmationError(saved: ApplicationEvidence, day: string, cutoff: ApplicationAttribution["cutoff"], tDate: string, today: string) {
  if (saved.tDateSource === "platform" && saved.tDate !== tDate)
    return `${saved.first ? "首期" : "本笔"}已明确平台申购归属日为 ${saved.tDate}，与本次填写的 ${tDate} 不一致，请逐笔核对。`;
  if (!saved.first) return null;
  const first: ApplicationAttribution = JSON.parse(saved.first);
  if (!matchesFirstApplication(first, day, cutoff, first.source === "inferred" ? null : tDate)) return firstApplicationConflict;
  return first.executionOn > today ? "尚未到计划首期执行日，请届时核对份额。" : null;
}

export const existingApplication = `SELECT id FROM positions
  WHERE dca_plan_id=? AND COALESCE(application_on,execution_on)=?`;
export const reviewOriginal = "本期已有记录，请在原笔核对实扣或确认份额";

/** A linked manual debit can verify an identical provisional entry. Never
 * infer a correction from the amount, T or plan period in isolation. */
export function verifyApplication(input: PendingInput, actual: ApplicationAttribution, id: number, now: string) {
  // A prior debit-only verification can still receive an explicit T. No
  // already confirmed shares, historical rows or other fields are replaced.
  const explicit = input.tDate ? 1 : 0;
  return {
    sql: `UPDATE positions SET auto_generated=0,updated_at=?,
        t_date_source=CASE WHEN ?=1 THEN 'platform' ELSE t_date_source END
      WHERE id=? AND dca_plan_id=? AND execution_on=? AND application_on=? AND cutoff_period=? AND t_date=?
        AND cash_debited=? AND fee_amount=? AND status IN ('pending','settled')
        AND (auto_generated=1 OR (?=1 AND t_date_source='inferred' AND (status='pending' OR t_nav IS NOT NULL)))
        AND EXISTS (SELECT 1 FROM dca_plans d WHERE d.id=positions.dca_plan_id AND d.ended_at IS NULL
          AND d.symbol=positions.symbol AND d.account=positions.account AND d.platform_key IS positions.platform_key
          AND d.user_id IS positions.user_id)
        AND (SELECT COUNT(*) FROM positions x WHERE x.dca_plan_id=positions.dca_plan_id
          AND (COALESCE(x.application_on,x.execution_on)=positions.application_on OR x.execution_on=positions.execution_on))=1
      RETURNING id`,
    values: [now, explicit, id, input.dcaPlanId!, actual.executionOn, actual.day, actual.cutoff, actual.tDate, input.cashDebited, input.feeAmount, explicit],
  };
}
