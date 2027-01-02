import { debitLabels, shareLabels, type RecordFilters } from "@/lib/record-filters";

export function VerificationFilters({ filters }: { filters: RecordFilters }) {
  return <div className="col-span-full grid min-w-0 grid-cols-2 gap-2">
    {(["debit", "shares"] as const).map(key => <label key={key} className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">
      {key === "debit" ? "实扣核验" : "份额状态"}
      <select name={key} defaultValue={filters[key]} className="h-11 min-w-0 rounded-lg border border-input bg-card px-2 text-sm text-foreground pc:h-10">
        <option value="">全部</option>
        {Object.entries(key === "debit" ? debitLabels : shareLabels).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}
      </select>
    </label>)}
  </div>;
}

export function VerificationNote() {
  return <p className="ledger-note text-xs leading-relaxed text-muted-foreground">
    已入账含估算份额。实扣按回单或手动记录核实，可能与在途、已入账重叠，请勿相加。核实实扣后，估算份额仍须按平台回单确认。
  </p>;
}
