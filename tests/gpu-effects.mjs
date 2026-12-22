import assert from 'node:assert/strict';import fs from 'node:fs';import {spawn,execFileSync} from 'node:child_process';import {chromium} from 'playwright';
execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build'],{stdio:'ignore'});
console.log('Production build ready');
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5173'],{stdio:'ignore'});
let browser;try{
 for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:5173');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 browser=await chromium.launch({headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-vulkan=swiftshader','--enable-features=Vulkan']});
 const page=await browser.newPage(),remote=[];page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith('http://127.0.0.1:5173/'))remote.push(r.url());});page.on('console',m=>{console.log(m.type(),m.text());});page.on('pageerror',e=>console.log(e.message));
 await page.goto('http://127.0.0.1:5173');await page.waitForFunction(()=>!!window.bimja);
  await page.evaluate(() => window.__bimjaShowStage("document"));await page.click('#renderWorkspace');await page.waitForSelector('#renderDialog[open]');console.log('Render UI ready');
 await page.setInputFiles('[name=oidnFile]',process.env.BIMJA_OIDN_WEIGHTS||'/tmp/bimja-oidn.tza');
 let weights;for(let i=0;i<100;i++){weights=await page.evaluate(async()=> (await bimja.run('render_settings',{}, {actor:'human'})).data.profile.oidnWeights);if(weights)break;await new Promise(r=>setTimeout(r,100));}assert.match(weights,/^sha256:/);console.log('Imported',weights);
 const configured=await page.evaluate(()=>bimja.run('render_profile',{mode:'quality',denoise:'oidn',upscaler:'fsr',renderScale:0.67},{actor:'human'}));assert.ok(configured.ok);assert.match(configured.data.oidnWeights,/^sha256:/);console.log('Local weights configured');
 const result=await page.evaluate(async()=>{const r=await bimja.run('render_capabilities',{probe:true,qualify:true},{actor:'human'});return r;});
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/software-webgpu.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 assert.deepEqual(remote,[],'quality rendering must not fetch remote assets or weights');assert.ok(result.ok);assert.ok(result.data.webgpu,'software WebGPU adapter required for this test');assert.ok(result.data.qualification.checks?.every(c=>c.status==='passed'));
}finally{await browser?.close();server.kill();}
