// Compare identical writes on two new local D1 databases. No production config.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const { Miniflare, convertV4MiniflareOptions } = createRequire(createRequire(import.meta.url).resolve('wrangler'))('miniflare');
const measure = (schema, operation, results) => console.log(JSON.stringify({
  schema, operation, queries: results.length,
  read: results.reduce((n,r) => n + r.meta.rows_read, 0),
  write: results.reduce((n,r) => n + r.meta.rows_written, 0),
}));
for (const upgrade of [false,true]) {
  const schema = upgrade ? 60 : 58;
  const dir = execFileSync(process.execPath,['scripts/d1-benchmark/prepare.mjs','--legacy'],{encoding:'utf8'}).trim();
  const config = JSON.parse(readFileSync(join(dir,'local.json'),'utf8'));
  const worker = new Miniflare(convertV4MiniflareOptions({
    name: 'qmp-d1-test', modules:true, script:'export default {fetch(){return new Response()}}',
    compatibilityDate:config.compatibility_date, d1Databases:{DB:config.d1_databases[0].database_id},
    resourcePersistencePath:join(dir,'state/v3'),
  }));
  try {
    const db = await worker.getD1Database('DB');
    const snapshot = async () => (await db.batch(['positions','dca_plans','quota_observations','nasdaq_fund_sales_channels']
      .map(table=>db.prepare('SELECT COUNT(*) AS n FROM '+table)))).map(r=>r.results[0].n);
    const before = await snapshot();
    if (upgrade) {
      for (const name of ['059_page_reads','060_page_changes']) {
        const statements = readFileSync('db/migrations/'+name+'.sql','utf8').replace(/^--.*$/gm,'')
          .split(/;\s*(?=CREATE |INSERT INTO page_changes|$)/).filter(s=>s.trim());
        measure(schema, name, await db.batch(statements.map(s=>db.prepare(s+';'))));
      }
      assert.deepEqual(await snapshot(),before);
    }
    const run = async (name,sql)=>measure(schema, name,[await db.prepare(sql).run()]);
    await run('receipt', `INSERT INTO quota_ingestion_runs(idempotency_key,source_provider,observed_at,payload_hash,item_count,accepted_count,status,created_at)
      VALUES('new-run','fixture','2026-12-31T01:00:00Z','x',152,152,'accepted','2026-12-31T01:00:00Z')`);
    await run('observations', `INSERT INTO quota_observations(idempotency_key,code,share_class,channel_kind,status,daily_limit,currency,effective_on,observed_at,source_url,source_provider,created_at)
      SELECT 'new-run',code,share_class,channel_kind,status,daily_limit,currency,'2026-12-31','2026-12-31T01:00:00Z',source_url,source_provider,'2026-12-31T01:00:00Z'
      FROM quota_observations WHERE idempotency_key='2026-12-29'`);
    await run('sellerUpdate', "UPDATE nasdaq_fund_sales_channels SET checked_at='2026-12-31' WHERE code='021778'");
    await run('position', `INSERT INTO positions(account,exposure,symbol,shares,cost,status,recorded_on,updated_at,dca_plan_id,cash_debited,execution_on,cutoff_period,t_date,order_origin,user_id)
      SELECT account,exposure,symbol,shares,cost,status,'2026-12-30',updated_at,dca_plan_id,cash_debited,'2026-12-30',cutoff_period,'2026-12-30',order_origin,user_id
      FROM positions WHERE id=1`);
    const after=await snapshot();
    assert.equal(after[0]-before[0],1);
    assert.equal(after[2]-before[2],152);
  } finally {await worker.dispose()}
}
