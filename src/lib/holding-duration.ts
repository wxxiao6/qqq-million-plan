import { isISODate } from "./format";

export function validStart(value: unknown, today: string): value is string {
  return typeof value === "string" && isISODate(value) && value <= today;
}

/** Count completed calendar months, clamping anniversaries to the last day of short months. */
export function holdingDuration(start: string, today: string) {
  if (!validStart(start, today) || !isISODate(today)) return null;
  const [year, month, day] = start.split("-").map(Number);
  const [endYear, endMonth] = today.split("-").map(Number);
  const anniversary = (months: number) =>
    Date.UTC(year, month - 1 + months, Math.min(day, new Date(Date.UTC(year, month + months, 0)).getUTCDate()));
  let months = (endYear - year) * 12 + endMonth - month;
  const end = Date.parse(today);
  if (anniversary(months) > end) months--;
  const days = (end - anniversary(months)) / 86400000;
  const text = [
    months >= 12 && `${Math.floor(months / 12)}年`,
    months % 12 && `${months % 12}个月`,
    (days || !months) && `${days}天`,
  ]
    .filter(Boolean)
    .join(" ");
  return { text, total: (end - Date.parse(start)) / 86400000 };
}
