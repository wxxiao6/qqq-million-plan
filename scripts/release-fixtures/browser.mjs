import { writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const output = process.argv[2];
if (!output || !basename(output).startsWith("qdii-t17.")) throw new Error("Use a generated local fixture directory");
const now = new Date();
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", dateStyle: "short" }).format(now);
const timestamp = now.toISOString();
function shift(day, offset) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
const tomorrow = shift(today, 1);
const yesterday = shift(today, -1);
const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
const source = "https://example.invalid/synthetic-release";
const owner = "t17-fixture-owner";
const bulkCodes = Array.from({ length: 40 }, (_, index) => String(990100 + index));
const radar = "990200";
const scheduled = "990201";
const sql = [];

for (const [code, name] of [...bulkCodes.map((code) => [code, `验收批量 ${code}`]), [radar, "验收雷达预填"], [scheduled, "验收自动记账"]]) {
  sql.push(`INSERT INTO nasdaq_funds
    (code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order)
    VALUES ('${code}','${name}','合成基金公司','nasdaq_100','index','otc','CNY','${source}','${source}','${today}','A','otc',10);`);
}

sql.push(`INSERT INTO nasdaq_fund_sales_channels(code,channel_kind,seller,verification_status,evidence_url,checked_at)
  VALUES ('${radar}','agency','支付宝','verified','${source}','${timestamp}');
INSERT INTO quota_current(code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,updated_at)
  VALUES ('${radar}','A','agency','limited',100,'CNY','${today}','${timestamp}','${source}','synthetic_release','${timestamp}');
INSERT INTO dca_plans(exposure,symbol,share_class,channel_kind,account,amount,frequency,weekday,start_date,next_debit_date,imported_through,updated_at,user_id)
  VALUES ('nasdaq','${scheduled}','A','agency','alipay',100,'weekly',${weekday},'${today}','${today}','${yesterday}','${timestamp}','${owner}'),
         ('nasdaq','${scheduled}','A','agency','jd',50,'weekly',${weekday},'${today}','${today}','${yesterday}','${timestamp}','${owner}');`);

for (const code of ["990001", radar, scheduled]) {
  for (let offset = -13; offset <= 0; offset++) {
    const date = shift(today, offset);
    const nav = (2 + (offset + 13) * 0.01).toFixed(2);
    sql.push(`INSERT OR IGNORE INTO fund_nav_history (code,nav_date,nav,source,source_url,fetched_at)
      VALUES ('${code}','${date}',${nav},'release_fixture','${source}','${timestamp}');`);
    if (offset < 0) sql.push(`INSERT OR IGNORE INTO nav_snapshots (symbol,as_of,nav,source)
      VALUES ('${code}','${date}',${nav},'real');`);
  }
}

writeFileSync(join(output, "browser-seed.sql"), sql.join("\n"));
const planHeader = "购买平台,基金代码,每期金额,频率,起始日期";
const createPlans = (jd, alipay) => [planHeader,
  ...jd.map((code) => `京东,${code},20,每日,${tomorrow}`),
  ...alipay.map((code) => `支付宝,${code},10,每日,${tomorrow}`),
].join("\n");
writeFileSync(join(output, "bulk-15.csv"), createPlans(bulkCodes.slice(0, 5), bulkCodes.slice(0, 10)));
writeFileSync(join(output, "bulk-65.csv"), createPlans(bulkCodes.slice(5), bulkCodes.slice(10)));
const receiptHeader = "购买平台,基金代码,申购日期,实际扣款,手续费,确认份额,T日,确认日期,受理时段,平台流水号";
for (const [account, label, amount, shares] of [["alipay", "支付宝", 100, 48], ["jd", "京东", 50, 24]]) {
  writeFileSync(join(output, `receipt-${account}.csv`), [
    receiptHeader, `${label},${scheduled},${today},${amount},0,${shares},${today},${today},15:00前,t17-release-same-number`,
  ].join("\n"));
}
writeFileSync(join(output, "browser-inputs.json"), JSON.stringify({ today, tomorrow, radar, scheduled }, null, 2));
