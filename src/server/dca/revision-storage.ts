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
};

export function dcaRevisionsSql(planAlias: string): string {
  return `(SELECT json_group_array(json_object(
    'effectiveOn', effective_on, 'startDate', schedule_start_on, 'amount', amount, 'frequency', frequency,
    'weekday', weekday, 'monthDay', month_day, 'feeKind', fee_kind, 'feeValue', fee_value,
    'cutoffPeriod', cutoff_period, 'note', note))
    FROM (SELECT * FROM dca_plan_revisions WHERE plan_id=${planAlias}.id ORDER BY effective_on))`;
}

export function readDcaSchedule(row: StoredDcaSchedule): DcaSchedule {
  return {
    base: {
      amount: row.amount, frequency: row.frequency, weekday: row.weekday, monthDay: row.month_day, startDate: row.start_date,
      feeKind: row.fee_kind, feeValue: row.fee_value, cutoffPeriod: row.cutoff_period as DcaTerms["cutoffPeriod"], note: row.note ?? null,
    },
    revisions: JSON.parse(row.revisions_json ?? "[]") as DcaScheduleRevision[],
  };
}
