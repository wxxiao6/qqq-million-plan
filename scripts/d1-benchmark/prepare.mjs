// Local-only. Build an independent SQLite fixture, then open that database with workerd.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';

const dir = mkdtempSync('/tmp/qmp-d1.');
const id = '00000000-0000-0000-0000-000000000969';
const { Miniflare, convertV4MiniflareOptions } = createRequire(createRequire(import.meta.url).resolve('wrangler'))('miniflare');
const worker = new Miniflare(convertV4MiniflareOptions({
  name: 'qmp-d1-test', modules: true, script: 'export default {fetch(){return new Response()}}',
  compatibilityDate:'2026-10-29', d1Databases:{DB:id},resourcePersistencePath:join(dir,'state/v3'),
}));
try {
  const d1 = await worker.getD1Database('DB');
  await d1.prepare('SELECT 1').all();
} finally { await worker.dispose(); }
const folder = join(dir,'state/v3/d1/miniflare-D1DatabaseObject');
const file = readdirSync(folder).find(name=>/^[0-9a-f]+\.sqlite$/.test(name));
if (!file) throw Error('Missing local D1 database');
const db = new Database(join(folder,file));
const run = (sql,...args)=>db.prepare(sql).run(...args);
for (const f of readdirSync('db/migrations').filter(n=>n.endsWith('.sql')).sort()) {
  if (process.argv.includes('--legacy') && Number(f.slice(0,3))>58) continue;
  db.exec(readFileSync('db/migrations/'+f,'utf8'));
}
const day=i=>new Date(Date.UTC(2026,11,30-i)).toISOString().slice(0,10);
const now=day(0)+'T02:30:00Z';
const source='https://example.invalid/fixture';
const funds=JSON.parse(readFileSync('config/nasdaq-funds.json','utf8')).funds;
db.transaction(()=>{
  run("INSERT INTO users(id,email,password_hash,role,created_at) VALUES('owner','owner@example.invalid','x','admin',?),('other','other@example.invalid','x','member',?)",now,now);
  for(const name of ['owner','other']) run("INSERT INTO user_sessions VALUES(?,?,?,?)",createHash("sha256").update('fixture-'+name).digest('base64url'),name,'2030-01-01',now);
  for (const f of funds) {
    run(`INSERT INTO nasdaq_funds(code,name,manager,theme,product_type,venue,currency,source_url,detail_url,observed_on,share_class,market_type,min_order)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`, f.code,f.name,f.manager,f.theme,f.productType,f.venue,f.currency,source,source,day(130),f.shareClass,f.marketType,f.minOrder??10);
    if (f.venue!=='otc') continue;
    for(let i=0;i<77;i++) run(`INSERT OR IGNORE INTO nasdaq_fund_sales_channels(code,channel_kind,seller,verification_status,evidence_url,checked_at)
      VALUES(?,?,?,'verified',?,?)`,f.code,i?'agency':'direct','机构'+i,source,day(120));
    for(const channel of ['direct','agency']) run(`INSERT OR REPLACE INTO quota_current
      (code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,updated_at)
      VALUES(?,?,?,'limited',100,?,?,?,?,?,?)`,f.code,f.shareClass,channel,f.currency,day(0),now,source,'fixture',now);
  }
  for (let i=44;i>=0;i--) {
    const d=day(i),t=d+'T02:00:00Z';
    run(`INSERT INTO quota_collection_runs(run_id,biz_date,started_at,expected_count,collection_status,updated_at)
      VALUES(?,?,?,166,'collected',?)`,d,d,t,t);
    run(`INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at,collection_run_id)
      VALUES(?,'fixture',?,'x',152,152,'accepted',?,?)`,d,t,t,d);
    run(`INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,created_at)
      SELECT ?,code,share_class,channel_kind,CASE WHEN ? AND CAST(code AS INTEGER)%5=0 THEN 'paused' ELSE status END,
      daily_limit,currency,?,?,source_url,source_provider,? FROM quota_current`,d,i?1:0,d,t,t);
  }
  const eligible=funds.filter(f=>f.currency==='CNY' && f.marketType==='otc');
  for(let i=0;i<90;i++) {
    const symbol=funds[i].code;
    for(let j=0;j<31;j++) run("INSERT INTO nav_snapshots(symbol,as_of,nav) VALUES(?,?,1.02)",symbol,day(j));
  }
  for(let i=0;i<17;i++) {
    const f=eligible[i],owner=i===16?'other':'owner';
    run(`INSERT INTO dca_plans(id,exposure,symbol,share_class,channel_kind,account,amount,frequency,start_date,next_debit_date,status,updated_at,invested_total,user_id)
      VALUES(?,'nasdaq',?,?,'agency','alipay',?,'daily',?,?,'active',?,430,?)`,i+1,f.code,f.shareClass,i===16?7777:10,day(43),day(0),now,owner);
    for(let j=1;j<=43;j++) run(`INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,dca_plan_id,cash_debited,execution_on,cutoff_period,t_date,order_origin,user_id)
      VALUES('alipay','nasdaq',?,10,10,'settled',?,?,?,10,?,'before_15',?,'dca',?)`,f.code,day(j),now,i+1,day(j),day(j),owner);
  }
})();
db.close();
writeFileSync(join(dir,'local.json'),JSON.stringify({
  name:'qmp-d1-test',main:resolve('scripts/d1-benchmark/worker.mjs'),compatibility_date:'2026-10-29',compatibility_flags:['nodejs_compat'],
  vars:{CLOUDFLARE_RUNTIME:'1',DISABLE_JOBS:'1',ISOLATED_D1:'yes'},
  assets:{directory:resolve('.open-next/assets'),binding:'ASSETS',run_worker_first:true},
  d1_databases:[{binding:'DB',database_id:id,database_name:'fixture'}],
}));
console.log(dir);
