// Cross-stage render workspace. Loaded only when opened or called through a render command.
export function installRenderUI({bus,viewer,run,toast,downloadBlob,service}) {
  const dialog=document.querySelector("#renderDialog"),out=dialog.querySelector("[data-status]");
  let first=null, still=null;
  const status=message=>{out.textContent=message;};
  const invoke=async(name,args={})=>{
    const result=await run(name,args);
    if(!result.ok)throw Error(result.refusals?.[0]?.message||"Command failed");
    return result.data;
  };
  const act=(selector,fn)=>{dialog.querySelector(selector).onclick=async()=>{try{await fn();}catch(e){status(e.message);}};};
  act("[data-close]",()=>dialog.close());
  act("[data-qualify]",async()=>{status("Running disposable GPU checks; this can take several minutes…");await applyLook();const report=await invoke("render_capabilities",{probe:true,qualify:true});downloadBlob("bimja-device-check.json",new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));status("Device check: "+report.qualification?.status+". This is measured smoke-test evidence, not construction or universal hardware certification.");});
  act("[data-probe]",async()=>status(JSON.stringify(await invoke("render_capabilities",{probe:true,codecs:true}),null,2)));
  const applyLook=async()=>{
    const mode=dialog.querySelector("[name=mode]").value;
    await invoke("render_preview",{on:false});
    await invoke("render_profile",{mode,exposure:+dialog.querySelector("[name=exposure]").value,shadows:dialog.querySelector("[name=shadows]").checked,denoise:dialog.querySelector("[name=oidn]").checked?"oidn":"none",upscaler:dialog.querySelector("[name=fsr]").checked?"fsr":"none",renderScale:+dialog.querySelector("[name=renderScale]").value});
    await invoke("environment",{studio:dialog.querySelector("[name=studio]").checked});
    await service.sync();return mode;
  };
  act("[data-live]",async()=>{
    status("Starting live preview…");
    const mode=await applyLook();
    if(mode==="webgpu"||mode==="quality")await invoke("render_preview",{on:true,mode});
    const message=mode==="quality"?"Experimental path-traced preview active.":mode==="webgpu"?"Experimental WebGPU preview active.":"Live WebGL preview active.";
    status(message);dialog.close();toast(message+" Orbit the model to inspect it; reopen Live render to change settings.");
  });
  act("[data-stop-live]",async()=>{await invoke("render_preview",{on:false});status("WebGL viewer active.");});
  act("[data-look]",async()=>{
    await invoke("render_profile",{mode:dialog.querySelector("[name=mode]").value,exposure:+dialog.querySelector("[name=exposure]").value,shadows:dialog.querySelector("[name=shadows]").checked,denoise:dialog.querySelector("[name=oidn]").checked?"oidn":"none",upscaler:dialog.querySelector("[name=fsr]").checked?"fsr":"none",renderScale:+dialog.querySelector("[name=renderScale]").value});
    await invoke("environment",{studio:dialog.querySelector("[name=studio]").checked});
    await service.sync();status("Look saved in the WebGL viewer. Start live preview to view the selected GPU mode.");
  });
  act("[data-sun]",async()=>{
    await invoke("environment",{sun:{date:dialog.querySelector("[name=sunDate]").value,time:dialog.querySelector("[name=sunTime]").value}});
    await service.sync();status("Sun set from the project's geolocation and timezone.");
  });
  dialog.querySelector("[name=oidnFile]").onchange=async e=>{
    try{const file=e.target.files[0];if(!file)return;const asset=await service.importAsset(file);
      if(asset.mime!=="application/x-oidn-tza")throw Error("Select an OIDN v2 TZA weights file");
      await invoke("render_asset",asset);await invoke("render_profile",{oidnWeights:asset.hash});
      status("OIDN weights stored locally: "+asset.hash+". Select quality mode and enable OIDN to use them.");
    }catch(error){status(error.message);}finally{e.target.value="";}
  };
  dialog.querySelector("[name=asset]").onchange=async e=>{
    try{
      const file=e.target.files[0];if(!file)return;
      const asset=await service.importAsset(file);await invoke("render_asset",asset);
      dialog.querySelector("[name=texture]").value=asset.hash;
      if(asset.mime==="image/vnd.radiance"){await invoke("environment",{hdri:asset.hash,studio:false});await service.sync();}
      status("Imported locally: "+asset.hash+". Reimport this file when opening the project on another device.");
    }catch(error){status(error.message);}finally{e.target.value="";}
  };
  act("[data-material]",async()=>{
    const name=dialog.querySelector("[name=materialName]").value.trim()||"custom";
    const texture=dialog.querySelector("[name=texture]").value.trim();
    await invoke("material_library",{material:{id:name,name,color:dialog.querySelector("[name=color]").value,
      roughness:+dialog.querySelector("[name=roughness]").value,metalness:+dialog.querySelector("[name=metalness]").value,...(texture?{map:texture}:{})}});
    status("Presentation material saved; engineering material data unchanged.");
  });
  act("[data-assign]",async()=>{
    const ids=dialog.querySelector("[name=elementIds]").value.split(",").map(x=>x.trim()).filter(Boolean);
    await invoke("material_assign",{ids,material:dialog.querySelector("[name=materialName]").value||"custom",
      face:dialog.querySelector("[name=face]").value,projection:dialog.querySelector("[name=projection]").value,
      scale:[+dialog.querySelector("[name=scale]").value,+dialog.querySelector("[name=scale]").value]});
    await service.sync();status("Appearance applied to selected IDs.");
  });
  act("[data-selected]",()=>{dialog.querySelector("[name=elementIds]").value=(viewer._hl||[]).join(",");});
  const camera=()=>({position:viewer.camera.position.toArray(),target:viewer.controls.target.toArray(),fov:viewer.camera.fov,easing:"smooth"});
  act("[data-start]",()=>{first={t:0,...camera()};status("First camera keyframe captured. Close this panel, move the camera, then capture the end.");});
  act("[data-end]",async()=>{
    if(!first)throw Error("Capture the first keyframe first");
    await invoke("camera_path",{id:"tour",keyframes:[first,{t:10,...camera()}]});status("Saved tour: 10 seconds, two keyframes.");
  });
  dialog.querySelector("[name=preview]").oninput=async e=>{try{await invoke("camera_preview",{id:"tour",time:+e.target.value,collision:dialog.querySelector("[name=collision]").checked});}catch(error){status(error.message);}};
  act("[data-still]",async()=>{
    still=null;dialog.querySelector("[data-download-still]").disabled=true;dialog.querySelector("[data-still-preview]").hidden=true;
    status("Rendering preview…");await applyLook();const data=await invoke("render",{mode:dialog.querySelector("[name=mode]").value,width:+dialog.querySelector("[name=width]").value,height:+dialog.querySelector("[name=height]").value,samples:+dialog.querySelector("[name=samples]").value});
    still=data;const image=dialog.querySelector("[data-still-preview]");image.src=data;image.hidden=false;
    dialog.querySelector("[data-download-still]").disabled=false;status("Preview ready. Inspect the image below, then download this PNG.");
  });
  act("[data-download-still]",()=>{
    if(!still)throw Error("Render a preview first");
    const bytes=Uint8Array.from(atob(still.split(",")[1]),c=>c.charCodeAt(0));
    downloadBlob("bimja-render.png",new Blob([bytes],{type:"image/png"}));status("Previewed PNG downloaded.");
  });
  act("[data-frames]",async()=>{
    status("Rendering frame sequence…");
    const from=dialog.querySelector("[name=from]").value,to=dialog.querySelector("[name=to]").value;
    const args={video:dialog.querySelector("[name=video]").checked,offline:dialog.querySelector("[name=offline]").checked,frames:+dialog.querySelector("[name=frames]").value,width:+dialog.querySelector("[name=width]").value,height:+dialog.querySelector("[name=height]").value,
      samples:+dialog.querySelector("[name=samples]").value,...(bus.extra.render?.cameraPaths?.tour?{camera_path:"tour"}:{}),
      ...(from?{from,to:to||from,view:dialog.querySelector("[name=timeView]").value}:{})};
    const r=await invoke("render_4d",args);
    downloadBlob(r.file,new Blob([Uint8Array.from(atob(r.base64),c=>c.charCodeAt(0))],{type:r.mime}));
    status(r.incomplete?"Partial sequence preserved: "+r.error:args.offline?"Offline scene and manifest exported. Run scripts/render-offline.mjs locally.":"PNG sequence and manifest exported.");
  });
  act("[data-cancel]",async()=>{await invoke("render_cancel");status("Cancellation requested; completed frames will be retained.");});
  return {open(){dialog.showModal();}};
}
