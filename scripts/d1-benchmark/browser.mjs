import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const port=process.env.BENCH_PORT??'19699';
assert(/^\d{4,5}$/.test(port));
const root='http://localhost:'+port;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
const clock=async time=>{ await fetch(root+'/__clock?time='+time); };
const drain=()=>fetch(root+'/__metrics').then(r=>r.json());
try {
  for(const mobile of [false,true]){
    const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},hasTouch:mobile,serviceWorkers:'block',timezoneId:'Asia/Shanghai'});
    await ctx.route('**/*',route=>new URL(route.request().url()).origin===root?route.continue():route.abort());
    const page=await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.url().startsWith(root)&&r.status()>=500)errors.push(r.status())});
    const start='2026-12-30T02:30:00Z';
    const base=mobile?'/m':'';
    await clock(start);
    await page.clock.setFixedTime(new Date(start));
    await page.addInitScript(()=>{
      const old=window.setInterval, clear=window.clearInterval;
      const callbacks=new Map();
      window.setInterval=(fn,ms,...args)=>{
        const id=old(fn,ms,...args);
        if(ms===300000) callbacks.set(id,fn);
        return id;
      };
      window.clearInterval=id=>{callbacks.delete(id);clear(id)};
      window.fireRefresh=()=>{ if(!callbacks.size)throw Error('no timer'); for (const cb of callbacks.values())cb(); };
    });
    const login=async name=>ctx.addCookies([{name:'qmp_session',value:'fixture-'+name,url:root}]);
    const measure=async (scene,fn)=>{
      const opened=await fn();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);
      const data=await drain();
      assert.deepEqual(errors,[]);
      const text=typeof opened === "string"?opened:await page.locator('body').innerText();
      assert(!/7777|7,777|Application error|Internal Server Error/.test(text));
      console.log(JSON.stringify({mobile,scene,read:data.reduce((s,i)=>s+i.read,0),write:data.reduce((s,i)=>s+i.write,0),queries:data.length,
        digest:createHash('sha256').update(text).digest('hex').slice(0,16),data}));
    };
    const go=(name,path)=>measure(name,async()=>{
      const response=await page.goto(root+base+path);
      assert.equal(response.status(),200);
      assert(!page.url().includes('/login'));
    });
    await drain();
    await go('guest','/quota');
    await measure('search',async()=>{
      const field=page.locator('input[name=q]').first();
      if(!await field.isVisible()) await field.evaluate(el=>el.closest('details').open=true);
      await field.fill('广发'); await field.press('Enter');
      await page.waitForURL(/q=/);
    });
    const evidence=page.getByRole('button',{name:'销售机构依据'}).first();
    await measure('evidence',async()=>{
      await page.getByRole("button",{name:/021778/}).first().click();
      await evidence.click();
      await page.getByText(/已核验代销机构/).waitFor();
      const opened=await page.getByRole('dialog').last().innerText();
      await page.keyboard.press('Escape');
      return opened;
    });
    await login('other');
    await go('invalidSession','/quota');
    await login('owner');
    await go('quota','/quota');
    await go('overview',mobile?'':'/');
    await go('holdings','/holdings');
    await go('plans','/dca');
    await measure('timer',async()=>{
      await page.clock.setFixedTime(new Date('2026-12-30T02:35:00Z'));
      await page.evaluate(()=>window.fireRefresh());
    });
    await measure('focus',async()=>{
      await page.clock.setFixedTime(new Date('2026-12-30T02:37:00Z'));
      await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));});
    });
    await measure('new',async()=>{
      await page.getByRole('button',{name:'新增定投',exact:true}).first().click();
      await page.getByRole('dialog').getByText('补录已有定投').click();
      const opened=await page.getByRole('dialog').last().innerText();
      await page.keyboard.press('Escape');
      return opened;
    });
    await go('deepLink','/dca?add=1');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    await measure('editAndSave',async()=>{
      const trigger=page.getByRole('button',{name:'调整计划',exact:true}).first();
      await trigger.click();
      const dialog=page.getByRole('dialog');
      const show=dialog.getByText('显示金额及手续费');
      if(await show.isVisible()) await show.click();
      await dialog.locator('input[name=amount]').fill(mobile?'12':'11');
      await dialog.getByRole('button',{name:/保存调整|替换待生效调整/}).click();
      await dialog.waitFor({state:'hidden'});
    });
    await clock('2027-01-01T02:30:00Z');
    await page.clock.setFixedTime(new Date('2027-01-01T02:30:00Z'));
    await go('closed','/quota');
    if (process.argv.includes('--extended')) {
      const refreshAt=async (scene,time)=>measure(scene,async()=>{
        await clock(time);
        await page.clock.setFixedTime(new Date(time));
        await page.evaluate(()=>window.fireRefresh());
        await page.waitForTimeout(800);
      });
      await refreshAt('idleRadar','2027-01-01T02:35:00Z');
      await refreshAt('cutoff','2027-01-01T07:00:00Z');
      await refreshAt('midnight','2027-01-01T16:00:00Z');
      await refreshAt('receiptTime','2027-01-01T23:00:00Z');
      await measure('manualReload',async()=>{await page.reload();});
      await go('overviewRoute',mobile?'':'/');
      await refreshAt('idleOverview','2027-01-01T23:05:00Z');
      await measure('routeToRadar',async()=>{
        await page.locator('a[href="'+base+'/quota"]:visible').first().click();
        await page.waitForURL(root+base+'/quota');
      });
      await ctx.clearCookies();
      await refreshAt('sessionChange','2027-01-01T23:10:00Z');
    }
    await ctx.close();
  }
} finally {await browser.close()}
