import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:5173')).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({headless:true,...(process.env.BIMJA_CHROME?{executablePath:process.env.BIMJA_CHROME}:{}),args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5173');await page.waitForFunction(()=>window.bimja);
 await page.evaluate(() => window.__bimjaShowStage("construct"));await page.locator('#logisticsWorkspace').click();const scenario=JSON.parse(fs.readFileSync('examples/capabilities/13-logistics.json','utf8')).commands[0].args.scenario;await page.locator('[data-import]').setInputFiles({name:'scenario.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(scenario))});await page.waitForFunction(()=>document.querySelector('#welcome').hidden);
 const invoke=(name,args={})=>page.evaluate(async({name,args})=>await bimja.run(name,args,{actor:'human'}),{name,args});
 const a=await invoke('logistics_preview',{time:50});assert.ok(a.ok);assert.equal(a.data.ledger.bank_m3,330);await invoke('logistics_preview',{time:100});assert.deepEqual((await invoke('logistics_preview',{time:50})).data,a.data);
 await page.locator('[data-check]').click();assert.match(await page.locator('#logisticsPanel [data-status]').textContent(),/review-required/);
 const wait=page.waitForEvent('download');await page.locator('[data-save]').click();const download=await wait;assert.equal(download.suggestedFilename(),'logistics-scenario.json');
 await page.locator('#logisticsPanel [data-close]').click();assert.equal(await page.locator('#logisticsPanel').isVisible(),false);assert.deepEqual(errors,[]);
 console.log('logistics browser: visible entry, imported scenario, seek parity, hazards, download, close passed');
}finally{await browser?.close();server.kill();}
