import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn,spawnSync } from "node:child_process";
import { unzip } from "../src/coord/zip.js";
import { chromium,firefox,webkit } from "playwright";
fs.mkdirSync("artifacts",{recursive:true});
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","5173"],{stdio:"ignore"});
const results=[];
try{
  let ready=false;for(let i=0;i<100;i++){try{if((await fetch("http://127.0.0.1:5173")).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}
  assert.ok(ready,"vite did not start");
  for(const [name,engine]of Object.entries({chromium,firefox,webkit}).filter(([name])=>!process.env.BIMJA_BROWSERS||process.env.BIMJA_BROWSERS.split(",").includes(name))){
    console.log("Testing browser:",name);
    const browser=await engine.launch({headless:process.platform==="darwin",...(name==="firefox"?{firefoxUserPrefs:{"webgl.force-enabled":true,"gfx.webrender.all":true}}:{}),...(name==="chromium"?{args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]}:{})});
    try{
      const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[],remote=[];
      page.on("pageerror",e=>{errors.push(e.message);console.error(name,"pageerror",e.message);});
      page.on("console",m=>{if(m.type()==="error"||m.text().startsWith("RENDER STEP"))console.log(name,"console",m.text());});
      page.on("request",r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith("http://127.0.0.1:5173/"))remote.push(r.url());});
      await page.goto("http://127.0.0.1:5173/?quality=off");
      await page.waitForFunction(()=>!!window.bimja,{timeout:30000});
      const result=await page.evaluate(async()=>{
        const run=async(name,args={})=>{console.log("RENDER STEP",name);const r=await bimja.run(name,args,{actor:"human"});if(!r.ok)throw Error(JSON.stringify(r));return r.data;};
        const el=await run("mass",{outline:[[0,0],[2000,0],[2000,2000],[0,2000]],height:2000,name:"Render test"});
        await run("camera",{});
        const caps=await run("render_capabilities");
        await run("render_profile",{mode:"realtime",exposure:1,shadows:true});
        await run("environment",{studio:true});
        await run("material_library",{material:{id:"red",color:"#cc3300",roughness:0.5}});
        await run("material_assign",{ids:[el.id],material:"red"});
        const png=await run("render",{width:320,height:240,details:true});
        const image=await createImageBitmap(await (await fetch(png.dataURL)).blob()),canvas=document.createElement("canvas");canvas.width=320;canvas.height=240;
        const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);image.close();const pixels=ctx.getImageData(0,0,320,240).data,colors=new Set();
        for(let i=0;i<pixels.length;i+=16)colors.add(pixels[i]+","+pixels[i+1]+","+pixels[i+2]);if(colors.size<8)throw Error("Render is blank or lacks scene detail");
        const denied=await bimja.run("render",{width:64,height:64,mode:"quality"},{actor:"human"});
        await run("camera_path",{id:"test",keyframes:[{t:0,position:[4,3,4],target:[1,1,-1]},{t:1,position:[5,3,4],target:[1,1,-1]}]});
        const frames=await run("render_4d",{video:true,frames:2,width:64,height:64,camera_path:"test"});
        const previewDenied=await bimja.run("render_preview",{on:true,mode:"webgpu"},{actor:"human"});if(previewDenied.ok)throw Error("GPU preview bypassed kill switch");
        const offline=await run("render_4d",{offline:true,frames:2,width:64,height:64,camera_path:"test"});
        history.replaceState(null,"","/");
        const gpu=await run("render_capabilities",{probe:true});gpu.verified=[];
        if(gpu.webgpu)for(const mode of ["webgpu","quality"]){const output=await run("render",{mode,width:64,height:64,samples:1});if(!output.startsWith("data:image/png;base64,"))throw Error("Invalid "+mode+" output");gpu.verified.push(mode);}
        const overlayWall = await run("wall", {start:[0,0],end:[3000,0],height:3000});
        await run("sheets_auto");
        const sheets = await run("sheet_locate", {element:overlayWall.id});
        if (!sheets.sheets.length) throw Error("Wall missing from sheets");
        const overlay = await run("sheet_overlay", {sheet:sheets.sheets[0].sheet});
        if (!(overlay.segments > 0)) throw Error("Sheet overlay is empty");
        await run("sheet_overlay", {off:true});
        return {overlaySegments:overlay.segments,gpu,offline:offline.base64,video:frames.manifest.video||null,videoError:frames.manifest.videoError||null,sequence:frames.base64,caps,pngHeader:png.dataURL.slice(0,22),denied:denied.ok,frames:frames.manifest.frames.length,incomplete:frames.incomplete||false};
      });
      assert.equal(result.caps.qualityDisabled,true);assert.equal(result.pngHeader,"data:image/png;base64,");
      assert.equal(result.denied,false);assert.equal(result.frames,2);assert.equal(result.incomplete,false);
      assert.deepEqual(remote,[],"implicit network assets");assert.deepEqual(errors,[]);
      await page.evaluate(() => window.__bimjaShowStage("document")); await page.click("#renderWorkspace");
      await page.selectOption('#renderDialog [name=mode]',"realtime");
      await page.click('#renderDialog [data-live]');
      await page.waitForFunction(()=>!document.querySelector("#renderDialog").open);
      await page.evaluate(() => window.__bimjaShowStage("document")); await page.click("#renderWorkspace");
      assert.equal(await page.locator('[data-download-still]').isDisabled(),true);
      await page.fill('#renderDialog [name=width]',"320");await page.fill('#renderDialog [name=height]',"240");
      let downloads=0;page.on("download",()=>downloads++);
      await page.click('#renderDialog [data-still]');
      await page.waitForFunction(()=>{const img=document.querySelector("[data-still-preview]");return !img.hidden&&img.complete&&img.naturalWidth===320;});
      assert.equal(downloads,0,"preview must not trigger a download");
      assert.equal(await page.locator('[data-download-still]').isDisabled(),false);
      const downloaded=page.waitForEvent("download");await page.click('[data-download-still]');
      assert.equal((await downloaded).suggestedFilename(),"bimja-render.png");
      await page.screenshot({path:"artifacts/render-"+name+".png"});
      assert.deepEqual(errors,[]);
      if(name==="chromium"){
        fs.mkdirSync("artifacts/offline",{recursive:true});
        for(const [file,data]of await unzip(Buffer.from(result.offline,"base64")))fs.writeFileSync("artifacts/offline/"+file,data);
        const manifest=JSON.parse(fs.readFileSync("artifacts/offline/render-manifest.json","utf8"));manifest.profile.samples=1;
        fs.writeFileSync("artifacts/offline/render-manifest.json",JSON.stringify(manifest));
        for(const [file,data]of await unzip(Buffer.from(result.sequence,"base64")))if(file.endsWith(".webm"))fs.writeFileSync("artifacts/"+file,data);
        if(result.video){const probe=spawnSync("ffprobe",["-v","error","-show_entries","stream=codec_name,width,height","-of","json","artifacts/render.webm"],{encoding:"utf8"});assert.equal(probe.status,0,probe.stderr);assert.equal(JSON.parse(probe.stdout).streams[0].codec_name,"vp9");}
      }
      delete result.offline;delete result.sequence;results.push({browser:name,passed:true,result});console.log(name,JSON.stringify(result));
    }finally{await browser.close();}
  }
}finally{server.kill();fs.writeFileSync("artifacts/browser-results.json",JSON.stringify(results,null,2));}
