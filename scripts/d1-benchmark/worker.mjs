// Isolated local entrypoint only. Never referenced by the production Worker.
import worker from '../../worker.mjs';
const metrics = [];
const RealDate = Date;
let at = RealDate.parse('2026-12-30T02:30:00Z');
globalThis.Date = class extends RealDate {
  constructor(...values) { super(...(values.length ? values : [at])); }
  static parse = RealDate.parse.bind(RealDate);
  static UTC = RealDate.UTC.bind(RealDate);
  static now(){ return at; }
};
globalThis.fetch = async () => { throw Error('external access disabled in local fixture'); };

function measured(db, path) {
  function capture(result,sql){
    const {rows_read,rows_written}=result.meta;
    const label = sql.match(/\b(?:FROM|INTO|UPDATE)\s+(\w+)/i)?.[1] ?? 'other';
    metrics.push({path,label,read:rows_read,write:rows_written});
    return result;
  }
  function wrap(statement,sql) {
    return {
      statement,sql,
      bind:(...params)=>wrap(statement.bind(...params),sql),
      all:async()=>capture(await statement.all(),sql),
      run:async()=>capture(await statement.run(),sql),
      first:async key=>{
        const row=capture(await statement.all(),sql).results[0];
        return (key==null?row:row?.[key])??null;
      },
    };
  }
  return {
    prepare:sql=>wrap(db.prepare(sql),sql),
    async batch(statements){
      const results=await db.batch(statements.map(s=>s.statement));
      return results.map((r,i)=>capture(r,statements[i].sql));
    },
  };
}

const benchmark = {
  async fetch(request,env,ctx) {
    const url=new URL(request.url);
    if (env.ISOLATED_D1!=='yes'||!['127.0.0.1','localhost'].includes(url.hostname)) return new Response(null,{status:403});
    if (url.pathname==='/__metrics') return Response.json(metrics.splice(0));
    if (url.pathname==='/__clock') {
      at=RealDate.parse(url.searchParams.get('time'));
      return new Response('ok');
    }
    return worker.fetch(request,{...env,DB:measured(env.DB,url.pathname)},ctx);
  },
};
export default benchmark;
