import { classifyHoldingFund } from "@/lib/fund-category";
import { validStart } from "@/lib/holding-duration";
import type { ReconcileD1 } from "@/server/ledger/reconcile-d1";

const key = "portfolio.nasdaq_holding_start";

export async function readHoldingStart(db: ReconcileD1, userId: string, today: string) {
  // Query the ledger itself. A later balance calibration hides covered lots in the valuation view.
  const [settings, dates] = await db.batch([
    db.prepare("SELECT value FROM user_settings WHERE user_id=? AND key=?").bind(userId, key),
    db
      .prepare(
        `WITH lots AS (
      SELECT symbol,exposure,COALESCE(confirmed_on,t_date,recorded_on) AS day FROM positions
      WHERE user_id=? AND exposure IN ('nasdaq','fund') AND status='settled' AND shares>0
        AND NOT (execution_on IS NOT NULL AND t_nav IS NOT NULL)
        AND (COALESCE(auto_generated,0)=0 OR confirmed_on IS NOT NULL)
      UNION ALL SELECT symbol,'fund',as_of FROM holding_balance_baselines WHERE user_id=? AND shares>0
    ), first_lots AS (
      SELECT symbol,exposure,MIN(day) AS day FROM lots WHERE day<=? AND date(day,'+0 days')=day GROUP BY symbol,exposure
    ) SELECT l.day, f.name, f.fund_type AS fundType, COALESCE(f.is_nasdaq,l.exposure='nasdaq') AS nasdaq
    FROM first_lots l LEFT JOIN funds f ON f.code=l.symbol ORDER BY l.day`
      )
      .bind(userId, userId, today),
  ]);
  const custom = (settings.results[0] as { value?: string } | undefined)?.value;
  const rows = dates.results as { day: string; name: string | null; fundType: string | null; nasdaq: number }[];
  const ledger =
    rows.find(
      (row) =>
        validStart(row.day, today) && classifyHoldingFund(row.name ?? "", row.fundType, Boolean(row.nasdaq)) === "nasdaq"
    )?.day ?? null;
  return { ledger, custom: validStart(custom, today) ? custom : null };
}

export async function writeHoldingStart(db: ReconcileD1, userId: string, input: unknown, today: string) {
  if (input !== null && !validStart(input, today))
    return { ok: false, error: "请选择有效的起始日，最晚为北京时间今天。" } as const;
  await db.batch([
    input === null
      ? db.prepare("DELETE FROM user_settings WHERE user_id=? AND key=?").bind(userId, key)
      : db
          .prepare(
            "INSERT INTO user_settings(user_id,key,value) VALUES(?,?,?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value"
          )
          .bind(userId, key, input),
  ]);
  return { ok: true } as const;
}
