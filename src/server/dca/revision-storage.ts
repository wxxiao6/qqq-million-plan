import type { TDateSource } from "@/lib/subscription-date";
import type { DcaSchedule, DcaScheduleRevision, DcaTerms } from "@/lib/dca-schedule";

export type StoredDcaSchedule = {
  amount: number;
  frequency: DcaTerms["frequency"];
  weekday: number | null;
  month_day: number | null;
  start_date: string;
  fee_kind: DcaTerms["feeKind"];
  fee_value: number | null;
  cutoff_period: string;
  note?: string | null;
  schedule_revision?: number;
  revisions_json?: string;
  closures_json?: string;
  first_t_date?: string | null;
  first_t_source?: TDateSource | null;
  first_application_on?: string | null;
  first_execution_on?: string | null;
  first_cutoff_period?: "before_15" | "after_15" | null;
};

export const LATEST_PAUSE = `q.status='paused' AND NOT EXISTS (
        SELECT 1 FROM dca_booking_quotes b WHERE b.code=q.code AND b.share_class=q.share_class
          AND b.channel_kind=q.channel_kind AND b.applies_on=q.applies_on AND b.observed_at>q.observed_at)`;

/** Per-channel suspensions and manually recorded market closures supplement the exchange calendar. */
export function closuresSql(code = "p.symbol", share = "p.share_class", channel = "p.channel_kind") {
  return `(SELECT json_group_array(day) FROM (
    SELECT substr(key,18) AS day FROM app_kv WHERE key LIKE 'us-market-closed:%'
    UNION
    SELECT q.applies_on FROM dca_booking_quotes q WHERE q.code=${code} AND q.share_class=${share}
      AND q.channel_kind=${channel} AND ${LATEST_PAUSE}
  ))`;
}

// Per-request map from the dashboard batch. A plan added between reads or
// a different exposure still falls back to the complete booking calendar.
export function planClosures(calendar?: string) {
  return calendar
    ? `COALESCE(json_extract(?, '$."' || p.symbol || ':' || p.share_class || ':' || p.channel_kind || '"'), ${closuresSql()})`
    : closuresSql();
}

export function dcaRevisionsSql(planAlias: string): string {
  return `(SELECT json_group_array(json_object(
    'effectiveOn', effective_on, 'startDate', schedule_start_on, 'amount', amount, 'frequency', frequency,
    'weekday', weekday, 'monthDay', month_day, 'feeKind', fee_kind, 'feeValue', fee_value,
    'cutoffPeriod', cutoff_period, 'note', note))
    FROM (SELECT * FROM dca_plan_revisions WHERE plan_id=${planAlias}.id ORDER BY effective_on))`;
}

export function readDcaSchedule(row: StoredDcaSchedule): DcaSchedule {
  return {
    ...(row.first_t_date && { first: {
      source: row.first_t_source ?? null,
      day: row.first_application_on ?? row.first_t_date, cutoff: row.first_cutoff_period ?? "before_15",
      executionOn: row.first_execution_on ?? row.first_t_date, tDate: row.first_t_date,
    } }),
    ...(row.closures_json && row.closures_json !== "[]" && { closedDays: JSON.parse(row.closures_json) as string[] }),
    base: {
      amount: row.amount, frequency: row.frequency, weekday: row.weekday, monthDay: row.month_day, startDate: row.start_date,
      feeKind: row.fee_kind, feeValue: row.fee_value, cutoffPeriod: row.cutoff_period as DcaTerms["cutoffPeriod"], note: row.note ?? null,
    },
    revisions: JSON.parse(row.revisions_json ?? "[]") as DcaScheduleRevision[],
  };
}
