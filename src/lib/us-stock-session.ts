// Full-day NYSE closures. Early closes are trading days.
// https://www.nyse.com/markets/hours-calendars
const closures = new Set([
  '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19',
  '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',
]);
export const quotaBookingStart = '2026-11-26';
export function scheduledMarketClosure(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return day >= quotaBookingStart && (closures.has(day) || weekday === 0 || weekday === 6);
}
