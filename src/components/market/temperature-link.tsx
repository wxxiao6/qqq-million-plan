import Link from "@/components/site-navigation";
import { Thermometer } from "lucide-react";
import { heatLabel, heatText } from "@/lib/ndx-temperature";
import { loadTemperature } from "@/server/market/temperature";

export async function TemperatureLink() {
  const data = await loadTemperature().catch(() => null);
  const heat = data?.last.heat ?? null;
  return (
    <Link
      href="/market/temperature"
      title={data ? `纳指 100 · ${data.last.date} 美东收盘` : "查看纳指温度计"}
      className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-primary hover:underline"
    >
      <Thermometer size={14} />
      纳指 100 温度 {heat == null ? "待核实" : `${heatText(heat)} · ${heatLabel(heat)}`}
      {data && (data.stale || data.failed.length > 0) && ` · ${data.last.date.slice(5)}`} ↗
    </Link>
  );
}
