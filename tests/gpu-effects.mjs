import assert from 'node:assert/strict';import fs from 'node:fs';import {spawn} from 'node:child_process';import {chromium} from 'playwright';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173'],{stdio:'ignore'});
let browser;try{
 for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:5173');break;}catch{await new Promise(r=>setTimeout(r,100));}}
 browser=await chromium.launch({headless:true,channel:'chromium',args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage();page.on('console',m=>{if(m.type()==='error')console.log(m.text());});page.on('pageerror',e=>console.log(e.message));
 await page.goto('http://127.0.0.1:5173');await page.waitForFunction(()=>!!window.bimja);
  await page.click('#renderWorkspace');
 await page.setInputFiles('[name=oidnFile]',process.env.BIMJA_OIDN_WEIGHTS||'/tmp/bimja-oidn.tza');
 await page.waitForFunction(async()=>{const r=await bimja.run('render_settings',{}, {actor:'human'});return !!r.data?.profile.oidnWeights;});
 const configured=await page.evaluate(()=>bimja.run('render_profile',{mode:'quality',denoise:'oidn',upscaler:'fsr',renderScale:0.67},{actor:'human'}));assert.ok(configured.ok);
 const result=await page.evaluate(async()=>{const r=await bimja.run('render_capabilities',{probe:true,qualify:true},{actor:'human'});return r;});
 fs.mkdirSync('artifacts',{recursive:true});fs.writeFileSync('artifacts/software-webgpu.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 assert.ok(result.ok);assert.ok(result.data.webgpu,'software WebGPU adapter required for this test');assert.ok(result.data.qualification.checks.every(c=>c.status==='passed'));
}finally{await browser?.close();server.kill();}
