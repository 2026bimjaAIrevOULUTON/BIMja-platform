import { withCredit } from "../app/credit.js";
import * as THREE from "three";
import { renderState, number, cameraAt, fail, canonical } from "./state.js";
import { makeManifest, timelineState } from "./manifest.js";
import { faceOf, projectUV } from "./uv.js";
import { getAsset, putAsset, sha256 } from "./assets.js";
import { snapshotViewer, resourceLedger, hasSiteLines } from "./snapshot.js";
import { zip } from "../coord/zip.js";
import { Scenery, patternTexture } from "./scenery.js";
import { toBase64 } from "../cost/xlsx.js";

export function installRenderBrowser({bus,viewer,resolveElement,downloadBlob,toast}) {
  let preview=null;
  let busy=false,sequence=0,abort=null,environmentTexture=null,pmremTarget=null;
  const originals=new WeakMap(),applied=new WeakMap(),textures=new Map(),ownedMeshes=new Set();
  const initial={tone:viewer.renderer.toneMapping,exposure:viewer.renderer.toneMappingExposure,background:viewer.scene.background.clone()};
  const sun=viewer.scene.children.find(x=>x.isDirectionalLight),sunPosition=sun.position.clone(),sunIntensity=sun.intensity,sunColor=sun.color.clone();
  const hemi=viewer.scene.children.find(x=>x.isHemisphereLight),hemiIntensity=hemi?.intensity??1;
  const scenery=new Scenery(viewer);viewer.scenery=scenery;
  const read={kind:"view"},killed=()=>new URLSearchParams(location.search).get("quality")==="off";
  const check=()=>{if(busy)throw Error("A render job is already running");};
  const texture=async(hash,maxSize)=>{
    const key=hash+"/"+maxSize;if(textures.has(key))return textures.get(key);
    const asset=await getAsset(hash);let t;
    if(asset.mime==="image/vnd.radiance"){
      const {RGBELoader}=await import("three/examples/jsm/loaders/RGBELoader.js");
      const p=new RGBELoader().parse(asset.bytes);
      const ratio=Math.min(1,maxSize/Math.max(p.width,p.height)),w=Math.max(1,Math.round(p.width*ratio)),h=Math.max(1,Math.round(p.height*ratio));
      const pixels=new p.data.constructor(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const from=(Math.floor(y/ratio)*p.width+Math.floor(x/ratio))*4;pixels.set(p.data.subarray(from,from+4),(y*w+x)*4);}
      t=new THREE.DataTexture(pixels,w,h,THREE.RGBAFormat,p.type);t.colorSpace=THREE.LinearSRGBColorSpace;
      t.mapping=THREE.EquirectangularReflectionMapping;t.needsUpdate=true;
    }else{
      const bitmap=await createImageBitmap(new Blob([asset.bytes],{type:asset.mime}));
      const ratio=Math.min(1,maxSize/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;
    }
    textures.set(key,t);return t;
  };
  async function sync(){
    const token=++sequence,r=renderState(bus.extra),p=r.profile;
    viewer.renderer.toneMapping=p.mode==="coordination"?initial.tone:THREE.ACESFilmicToneMapping;
    viewer.renderer.toneMappingExposure=p.exposure;
    viewer.renderer.shadowMap.enabled=p.mode!=="coordination"&&p.shadows;
    viewer.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    viewer.scene.background=new THREE.Color(r.environment.background);
    sun.castShadow=p.shadows;sun.shadow.mapSize.set(4096,4096);sun.shadow.bias=-0.0004;sun.shadow.normalBias=0.02;
    const box=viewer.box(),size=box.isEmpty()?50:Math.max(10,box.getSize(new THREE.Vector3()).length());
    const centre=box.isEmpty()?new THREE.Vector3():box.getCenter(new THREE.Vector3());
    Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:0.1,far:size*5});sun.shadow.camera.updateProjectionMatrix();
    if(r.environment.sun){
      const d=r.environment.sun.direction;
      sun.position.copy(centre).add(new THREE.Vector3(d[0],d[2],-d[1]).multiplyScalar(size*2));
      sun.intensity=r.environment.sun.above_horizon?sunIntensity*(p.mode==="coordination"?1:2.2):0;
      // Low sun is warmer: blend from white to amber below about 20 degrees elevation.
      const elev=Math.asin(Math.max(-1,Math.min(1,d[2]))),warm=Math.max(0,Math.min(1,1-elev/0.35));
      sun.color.copy(sunColor).lerp(new THREE.Color("#ffb070"),p.mode==="coordination"?0:warm*0.85);
      sun.target.position.copy(centre);if(!sun.target.parent)viewer.scene.add(sun.target);
    }else{sun.position.copy(sunPosition);sun.intensity=sunIntensity;sun.color.copy(sunColor);}
    let environment=null;
    const built=await scenery.apply(p.mode==="coordination"?{}:r.environment,p,box,r.environment.sun?.direction||null);
    if(built.stale)return; // a newer sync superseded this one while the sky loaded; it applies the current settings
    if(hemi)hemi.intensity=built.environment&&p.mode!=="coordination"?hemiIntensity*0.35:hemiIntensity;
    onGround();
    if(built.background){viewer.scene.background=built.background;viewer.scene.backgroundBlurriness=0;}
    // The physical sky is in absolute units: scale its light and its look by sun height so noon is not washed out.
    {const d=r.environment.sun?.direction,el=d?Math.asin(Math.max(-1,Math.min(1,d[2]))):0.6,k=built.environment&&!r.environment.hdri?Math.max(0.18,Math.min(1,0.25/Math.max(0.05,Math.sin(Math.max(el,0.02)))*0.9)):1;
      viewer.scene.environmentIntensity=k;viewer.scene.backgroundIntensity=built.background?k:1;}
    if(viewer._shadowState!==viewer.renderer.shadowMap.enabled){viewer._shadowState=viewer.renderer.shadowMap.enabled;viewer.scene.traverse(o=>{for(const m of [].concat(o.material||[]))m.needsUpdate=true;});}
    if(built.background){const far=Math.max(viewer.camera.far,4000);viewer.camera.far=far;viewer.camera.updateProjectionMatrix();}
    if(r.environment.hdri)environment=await texture(r.environment.hdri,p.maxTextureSize);
    else if(built.environment)environment=built.environment;
    else if(r.environment.studio&&p.mode!=="coordination"){
      if(!pmremTarget){const {RoomEnvironment}=await import("three/examples/jsm/environments/RoomEnvironment.js");
        const room=new RoomEnvironment(),generator=new THREE.PMREMGenerator(viewer.renderer);
        try{pmremTarget=generator.fromScene(room);}finally{room.dispose();generator.dispose();}}
      environment=pmremTarget.texture;
    }
    if(token!==sequence)return;
    environmentTexture=environment;viewer.scene.environment=environment;
    viewer.scene.environmentRotation.y=r.environment.rotation*Math.PI/180;
    const materialCache=new Map();
    const makeMaterial=async(key)=>{
      if(materialCache.has(key))return materialCache.get(key);
      const m=r.materials[key];if(!m)throw Error("Unknown material "+key);
      const mt=new THREE.MeshPhysicalMaterial({color:m.color,roughness:m.roughness,metalness:m.metalness,opacity:m.opacity,transparent:m.opacity<1,
        transmission:m.transmission,ior:m.ior,side:THREE.DoubleSide,clippingPlanes:[viewer.section]});
      if(m.pattern){const t=patternTexture(m.pattern).clone();t.needsUpdate=true;mt.map=t;mt.bumpMap=t;mt.bumpScale=0.6;}
      if(m.emissive){mt.emissive=new THREE.Color(m.emissive);mt.emissiveIntensity=1.5;}
      for(const channel of ["map","normalMap"])if(m[channel]){
        mt[channel]=(await texture(m[channel],p.maxTextureSize)).clone();
        mt[channel].colorSpace=channel==="map"?THREE.SRGBColorSpace:THREE.NoColorSpace;mt[channel].needsUpdate=true;
      }
      materialCache.set(key,mt);return mt;
    };
    const live=new Set(viewer.meshes());
    for(const old of ownedMeshes)if(!live.has(old)){const data=applied.get(old);data?.geometry?.dispose();for(const m of data?.materials||[]){m.map?.dispose();m.normalMap?.dispose();m.dispose();}ownedMeshes.delete(old);}
    for(const mesh of live){
      mesh.castShadow=mesh.receiveShadow=p.shadows;
      if(!originals.has(mesh))originals.set(mesh,{material:mesh.userData.baseMat,geometry:mesh.geometry});
      const original=originals.get(mesh);
      const assignments=r.assignments.filter(x=>resolveElement(x.elementId)===(mesh.userData.authoredId??mesh.userData.expressID))
        .sort((a,b)=>(a.face==="all"?0:1)-(b.face==="all"?0:1));
      const signature=JSON.stringify([assignments,r.materials,p.maxTextureSize]);
      if(applied.get(mesh)?.signature===signature)continue;
      const previous=applied.get(mesh);
      if(previous){previous.geometry?.dispose();for(const m of previous.materials||[]){m.map?.dispose();m.normalMap?.dispose();m.dispose();}}
      mesh.geometry=original.geometry;mesh.userData.baseMat=original.material;mesh.material=original.material;
      if(!assignments.length){applied.delete(mesh);continue;}
      const geometry=original.geometry.index?original.geometry.toNonIndexed():original.geometry.clone();
      if(!geometry.attributes.normal)geometry.computeVertexNormals();
      const pos=geometry.attributes.position,norm=geometry.attributes.normal,oldUV=geometry.attributes.uv,uv=new Float32Array(pos.count*2);
      const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld),worldNormal=new THREE.Vector3();
      // A mesh may already carry several materials (e.g. walls with openings): keep them, so faces without an assignment keep theirs.
      const baseMats=[].concat(original.material),mats=[...baseMats],owned=[],indices=new Map();
      const groups=geometry.groups.length?geometry.groups.slice():[{start:0,count:pos.count,materialIndex:0}];
      const baseIndex=(i)=>{const g=groups.find(g=>i>=g.start&&i<g.start+g.count);return Math.min(g?.materialIndex??0,baseMats.length-1);};
      for(const a of assignments){if(!indices.has(a.material)){
        // Each mesh owns clones, so subsequent updates cannot dispose another mesh's material.
        const mt=(await makeMaterial(a.material)).clone();for(const k of ["map","normalMap"])if(mt[k])mt[k]=mt[k].clone();owned.push(mt);indices.set(a.material,mats.length);mats.push(mt);
      }}
      if(token!==sequence){geometry.dispose();owned.forEach(m=>m.dispose());return;}
      geometry.clearGroups();
      for(let i=0;i<pos.count;i+=3){
        worldNormal.fromBufferAttribute(norm,i).applyMatrix3(normalMatrix).normalize();
        const face=faceOf(worldNormal.toArray()),assignment=assignments.filter(a=>a.face==="all"||a.face===face).at(-1);
        geometry.addGroup(i,3,assignment?indices.get(assignment.material):baseIndex(i));
        for(let j=i;j<i+3;j++){
          const old=oldUV?[oldUV.getX(j),oldUV.getY(j)]:null;
          const result=assignment?projectUV([pos.getX(j),pos.getY(j),pos.getZ(j)],[norm.getX(j),norm.getY(j),norm.getZ(j)],assignment.uv,old):old||[0,0];
          uv.set(result,j*2);
        }
      }
      geometry.setAttribute("uv",new THREE.BufferAttribute(uv,2));
      geometry.userData.uvSource=oldUV?"source-or-explicit-override":"generated-box";
      mesh.geometry=geometry;mesh.userData.baseMat=mats;mesh.material=mats;
      applied.set(mesh,{signature,geometry,materials:owned});ownedMeshes.add(mesh);
    }
    // Cached templates are no longer used after per-mesh clones have been made.
    for(const m of materialCache.values()){m.map?.dispose();m.normalMap?.dispose();m.dispose();}
    const used=new Set([r.environment.hdri,...Object.values(r.materials).flatMap(m=>[m.map,m.normalMap])].filter(Boolean).map(hash=>hash+"/"+p.maxTextureSize));
    for(const [key,t]of textures)if(!used.has(key)){t.dispose();textures.delete(key);}
    viewer.highlight(viewer._hl||[],viewer._ghost);
  }
  /** A site with a map picture under it needs neither the grid nor the drawn lawn, which would lie on top of it. */
  function onGround(){
    const r=renderState(bus.extra);let map=false;viewer.scene.getObjectByName("map-context")?.traverse(o=>{map||=!!o.material?.map;});
    for(const m of scenery.group.children)if(m.name==="ground")m.visible=!map;
    viewer.grid.visible=!map&&!(r.profile.mode!=="coordination"&&r.environment.ground);
  }
  addEventListener("bimja:map",onGround);
  const safeSync=()=>sync().catch(e=>toast("Render settings: "+e.message));
  bus.onSettled(()=>{if(!busy)setTimeout(safeSync,0);});
  addEventListener("bimja:loaded",safeSync);
  function setCamera(c){
    if(!c)return;
    viewer.camera.position.fromArray(c.position);viewer.controls.target.fromArray(c.target);
    viewer.camera.fov=c.fov;viewer.camera.lookAt(viewer.controls.target);viewer.camera.updateProjectionMatrix();viewer.camera.updateMatrixWorld();
  }
  async function capabilities(a={}){
    const out={headless:false,webgl:true,realtime:true,manifest:true,webgpu:false,pathtracer:false,qualityDisabled:killed(),codecs:[],offline:"external-local-adapter"};
    if(a.probe&&!killed()){
      let q;
      try{const {createQuality}=await import("./backends/quality.js");q=await createQuality({width:16,height:16,mode:"webgpu"});out.webgpu=true;out.pathtracer="experimental";out.limits={maxTextureDimension2D:q.device.limits.maxTextureDimension2D,maxBufferSize:q.device.limits.maxBufferSize};}
      catch(e){out.reason=e.message;}finally{q?.dispose();}
    }else out.reason="WebGPU requires an explicit probe; WebGL remains active";
    if(a.codecs){
      const {videoRuntimeReason}=await import("./video.js"),reason=videoRuntimeReason();
      if(reason)out.videoReason=reason;
      else try{if((await VideoEncoder.isConfigSupported({codec:"vp09.00.10.08",width:1280,height:720,bitrate:4000000,framerate:25})).supported)out.codecs.push("vp09.00.10.08");}catch(e){out.videoReason=e.message;}
    }
    if(a.qualify){
      if(!out.webgpu)out.qualification={status:"blocked",reason:out.reason||"Run the GPU probe first",hardwareAttested:false};
      else{let effects;try{effects=await qualityEffects(renderState(bus.extra).profile,"quality");const {qualifyGPU}=await import("./backends/qualify.js");out.qualification=await qualifyGPU(effects);}catch(e){out.qualification={status:"failed",reason:e.message,hardwareAttested:false};}finally{if(effects?.weightsUrl)URL.revokeObjectURL(effects.weightsUrl);}}
    }
    return out;
  }
  async function qualityEffects(profile,mode){
    const effects={denoise:profile.denoise||"none",upscaler:profile.upscaler||"none",renderScale:profile.renderScale??0.67};
    if((effects.denoise!=="none"||effects.upscaler!=="none")&&mode!=="quality")throw Error("Select Live path tracing to use OIDN or FSR, or disable them for realtime rendering");
    if(effects.denoise==="oidn"){
      const asset=await getAsset(profile.oidnWeights||"");if(asset.mime!=="application/x-oidn-tza")throw Error("OIDN requires imported auxiliary TZA weights");
      if(await sha256(asset.bytes)!==profile.oidnWeights)throw Error("OIDN weight hash mismatch");
      effects.weightsUrl=URL.createObjectURL(new Blob([asset.bytes]));
    }
    return effects;
  }
  async function renderFrame(a={},source=viewer){
    const r=renderState(bus.extra),width=Math.round(number(a.width??1280,64,7680,"width")),height=Math.round(number(a.height??720,64,4320,"height"));
    const mode=a.mode||r.profile.mode;
    if(!["coordination","realtime","webgpu","quality"].includes(mode))fail("unknown renderer mode");
    if(mode!=="quality"&&(r.profile.denoise==="oidn"||r.profile.upscaler==="fsr"))throw Error("OIDN/FSR require quality mode; disable them for realtime export");
    const samples=Math.round(number(a.samples??r.profile.samples,1,4096,"samples"));
    const ledger=resourceLedger(source.scene,width,height);
    if(ledger.estimatedBytes>512*1024*1024)throw Error("Render resource estimate exceeds 512 MiB; reduce textures or dimensions");
    const frozen=snapshotViewer(source,{lines:mode!=="quality"});
    const note=mode==="quality"&&hasSiteLines(source.scene)?"Site plan lines are not path traced: use mode realtime for a picture with them":undefined;if(note)toast(note);
    frozen.camera.aspect=width/height;frozen.camera.updateProjectionMatrix();
    let q,effects;
    try{
      if(ledger.estimatedBytes>512*1024*1024)throw Error("Render resource estimate exceeds 512 MiB; reduce textures or frame dimensions");
      if(["quality","webgpu"].includes(mode)){
        if(killed())throw Error("Quality renderer disabled by ?quality=off");
        if(viewer.section.constant<1e6)throw Error("Quality export with active section is not supported; use realtime");
        // PMREM CubeUV is a WebGL-specific resource. A local equirectangular HDRI is portable.
        if(frozen.scene.environment?.mapping===THREE.CubeUVReflectionMapping)frozen.scene.environment=null;
        const {createQuality}=await import("./backends/quality.js");
        effects=await qualityEffects(r.profile,mode);
        q=await createQuality({width,height,mode,effects,exposure:r.profile.exposure,onLoss:reason=>toast("WebGL retained: "+reason)});
        if(a.transparent)frozen.scene.background=null;
        const dataURL=await q.render(frozen.scene,frozen.camera,{samples,signal:abort?.signal});
        return {dataURL,renderer:mode,ledger,...(note?{note}:{})};
      }
      const renderer=viewer.renderer,oldSize=renderer.getSize(new THREE.Vector2()),pixelRatio=renderer.getPixelRatio(),alpha=renderer.getClearAlpha();
      const oldBackground=frozen.scene.background;
      try{renderer.setPixelRatio(1);renderer.setSize(width,height,false);if(a.transparent){frozen.scene.background=null;renderer.setClearAlpha(0);}
        renderer.render(frozen.scene,frozen.camera);return {dataURL:withCredit(renderer.domElement).toDataURL("image/png"),renderer:"webgl",ledger};
      }finally{frozen.scene.background=oldBackground;renderer.setClearAlpha(alpha);renderer.setPixelRatio(pixelRatio);renderer.setSize(oldSize.x,oldSize.y,false);}
    }finally{q?.dispose();if(effects?.weightsUrl)URL.revokeObjectURL(effects.weightsUrl);frozen.dispose();}
  }
  function stopPreview(){if(!preview)return;const p=preview;preview=null;p.stopped=true;if(!p.running){p.engine?.renderer.domElement.remove();p.engine?.dispose();p.frozen?.dispose();if(p.stopped&&p.effects?.weightsUrl){URL.revokeObjectURL(p.effects.weightsUrl);p.effects.weightsUrl=null;}} }
  bus.register("render_preview",async a=>{
    if(a.on===false){stopPreview();return {active:false};}
    check();stopPreview();
    if(killed())throw Error("Quality renderer disabled by ?quality=off");
    if(viewer.section.constant<1e6)throw Error("Use WebGL for section views");
    const mode=a.mode||"webgpu";if(!["webgpu","quality"].includes(mode))fail("preview mode must be webgpu or quality");
    await sync();
    const width=Math.min(1280,viewer.el.clientWidth),height=Math.max(64,Math.round(width*viewer.el.clientHeight/viewer.el.clientWidth));
    const p={stopped:false,running:false,engine:null,frozen:null,effects:null,rev:-1,pose:"",profile:JSON.stringify(renderState(bus.extra).profile)};preview=p;
    try{
      const {createQuality}=await import("./backends/quality.js");
      p.effects=await qualityEffects(renderState(bus.extra).profile,mode);
      p.engine=await createQuality({width,height,mode,effects:p.effects,exposure:renderState(bus.extra).profile.exposure,onLoss:reason=>{toast("WebGL retained: "+reason);stopPreview();}});
      if(p.stopped){p.engine.dispose();if(p.effects?.weightsUrl)URL.revokeObjectURL(p.effects.weightsUrl);return {active:false};}
      const canvas=p.engine.renderer.domElement;Object.assign(canvas.style,{position:"absolute",inset:"0",width:"100%",height:"100%",pointerEvents:"none",zIndex:"1"});viewer.el.appendChild(canvas);
      const tick=async()=>{
        if(p.stopped)return;p.running=true;
        try{
          if(busy||document.hidden)return;
          if(viewer.section.constant<1e6)throw Error("Section view switched back to WebGL");
          if(p.profile!==JSON.stringify(renderState(bus.extra).profile))throw Error("Render settings changed; restart the preview to apply them");
          const visibility=viewer.meshes().map(m=>[m.visible,[].concat(m.material).map(x=>x.uuid)]).flat().join("|");
          if(p.rev!==bus.rev||p.visibility!==visibility){
            p.frozen?.dispose();p.frozen=snapshotViewer(viewer,{lines:mode==="webgpu"});
            if(resourceLedger(p.frozen.scene,width,height).estimatedBytes>512*1024*1024)throw Error("Preview exceeds memory budget");
            if(p.frozen.scene.environment?.mapping===THREE.CubeUVReflectionMapping)p.frozen.scene.environment=null;
            await p.engine.setLive(p.frozen.scene,p.frozen.camera,renderState(bus.extra).profile.samples);
            p.rev=bus.rev;p.visibility=visibility;
          }
          const pose=JSON.stringify([viewer.camera.position.toArray(),viewer.camera.quaternion.toArray(),viewer.camera.fov]);
          p.frozen.camera.copy(viewer.camera);p.frozen.camera.aspect=width/height;p.frozen.camera.updateProjectionMatrix();
          await p.engine.tick(pose!==p.pose);p.pose=pose;
        }catch(e){toast("WebGL retained: "+e.message);p.stopped=true;if(preview===p)preview=null;}
        finally{p.running=false;if(p.stopped){p.engine.renderer.domElement.remove();p.engine.dispose();p.frozen?.dispose();if(p.stopped&&p.effects?.weightsUrl){URL.revokeObjectURL(p.effects.weightsUrl);p.effects.weightsUrl=null;}}else requestAnimationFrame(tick);}
      };
      requestAnimationFrame(tick);return {active:true,mode,experimental:true};
    }catch(e){stopPreview();throw e;}
  },read);
  bus.register("render_capabilities",capabilities,read);
  bus.register("render_diagnostics",()=>resourceLedger(viewer.scene),read);
  bus.register("render_cancel",()=>{stopPreview();abort?.abort();return {cancelled:!!abort};},read);
  bus.register("camera_preview",async a=>{
    check();const path=renderState(bus.extra).cameraPaths[a.id];if(!path)fail("unknown camera path");
    const time=number(a.time??0,0,path.keyframes.at(-1).t,"time"),c=cameraAt(path,time);
    if(a.collision){
      const delta=new THREE.Vector3(...c.position).sub(viewer.camera.position),length=delta.length();
      if(length>0){const ray=new THREE.Raycaster(viewer.camera.position,delta.normalize(),0,length+0.3);
        if(ray.intersectObjects(viewer.meshes().filter(m=>m.visible),false).length)throw Error("Camera path obstructed");}
    }
    setCamera(c);return c;
  },read);
  bus.register("render",async a=>{
    check();stopPreview();busy=true;abort=new AbortController();viewer.renderLocked=true;
    try{await sync();const result=await renderFrame(a);return a.details?result:result.dataURL;}
    finally{busy=false;abort=null;viewer.renderLocked=false;safeSync();}
  },read);
  async function evidence(manifest){
    viewer.scene.updateMatrixWorld(true);
    const objects=[];
    for(const mesh of viewer.meshes()){
      const geometry={};for(const [key,attr]of Object.entries(mesh.geometry.attributes))
        geometry[key]=await sha256(new Uint8Array(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength));
      if(mesh.geometry.index){const a=mesh.geometry.index.array;geometry.index=await sha256(new Uint8Array(a.buffer,a.byteOffset,a.byteLength));}
      objects.push({id:String(mesh.userData.authoredId??mesh.userData.expressID),matrix:mesh.matrixWorld.toArray(),geometry});
    }
    manifest.geometry=objects;
    manifest.sourceSHA256=await sha256(new TextEncoder().encode(canonical({project:bus.saveProject(),objects})));
    manifest.rendererVersion=THREE.REVISION;
    for(const frame of manifest.frames)if(!frame.camera)frame.camera={position:viewer.camera.position.toArray(),target:viewer.controls.target.toArray(),fov:viewer.camera.fov};
  }
  async function offlinePackage(a,manifest){
    if(viewer.section.constant<1e6)throw Error("Offline exchange with an active section is unsupported; disable section or export WebGL PNGs");
    await sync();await evidence(manifest);
    const frozen=snapshotViewer(viewer,{includeHidden:true}),files=[];
    try{
      const {GLTFExporter}=await import("three/examples/jsm/exporters/GLTFExporter.js");
      const glb=await new GLTFExporter().parseAsync(frozen.scene,{binary:true,onlyVisible:false});
      files.push({name:"scene.glb",data:new Uint8Array(glb)});
      manifest.sceneSHA256=await sha256(glb);
      manifest.elementMap=Object.fromEntries(manifest.geometry.map(o=>[o.id,o.id]));
      for(const frame of manifest.frames)if(frame.timeline)for(const key of Object.keys(frame.timeline.elements))manifest.elementMap[key]=String(resolveElement(key));
      if(manifest.environment.hdri){
        const asset=await getAsset(manifest.environment.hdri);files.push({name:"environment.hdr",data:new Uint8Array(asset.bytes)});manifest.environment.file="environment.hdr";
      }
      files.push({name:"render-manifest.json",data:JSON.stringify(manifest,null,2)});
      return {mime:"application/zip",file:"bimja-offline-render.zip",base64:toBase64(zip(files)),manifest,pixels:false};
    }finally{frozen.dispose();}
  }
  bus.register("render_4d",async a=>{
    if(a.manifest_only)return {manifest:makeManifest(bus,a),pixels:false};
    check();stopPreview();const manifest=makeManifest(bus,a);
    if(a.offline){busy=true;viewer.renderLocked=true;try{return await offlinePackage(a,manifest);}finally{busy=false;viewer.renderLocked=false;safeSync();}}
    if(manifest.frames.length*manifest.width*manifest.height*4>512*1024*1024)throw Error("Frame sequence exceeds 512 MiB working budget; export shorter batches");
    busy=true;abort=new AbortController();viewer.renderLocked=true;
    const oldCamera={position:viewer.camera.position.toArray(),target:viewer.controls.target.toArray(),fov:viewer.camera.fov};
    const oldMeshes=viewer.meshes().map(m=>({m,visible:m.visible,material:m.material}));
    const files=[];const rev=bus.rev;let video=null,jobScene=null;
    if(a.video)try{const {createVideo}=await import("./video.js");video=await createVideo(manifest);}catch(e){manifest.videoError=e.message;}
    const active=new THREE.MeshStandardMaterial({color:0xff9900,wireframe:false,clippingPlanes:[viewer.section]});
    const delayed=new THREE.MeshStandardMaterial({color:0x8844ff,wireframe:true,clippingPlanes:[viewer.section]});
    try{
      await sync();await evidence(manifest);jobScene=snapshotViewer(viewer,{includeHidden:true,lines:true});
      const jobMeshes=jobScene.scene.children.filter(m=>m.isMesh).map(m=>({m,visible:m.visible,material:m.material}));
      for(const frame of manifest.frames){
        if(abort.signal.aborted)throw Error("Render cancelled");
        if(bus.rev!==rev)throw Error("Project changed during export; restart from the new revision");
        if(frame.camera){jobScene.camera.position.fromArray(frame.camera.position);jobScene.camera.lookAt(new THREE.Vector3(...frame.camera.target));jobScene.camera.fov=frame.camera.fov;jobScene.camera.updateProjectionMatrix();jobScene.camera.updateMatrixWorld();}
        for(const {m,visible,material} of jobMeshes){m.visible=visible;m.material=material;}
        if(frame.timeline)for(const [key,status] of Object.entries(frame.timeline.elements)){
          for(const {m,material} of jobMeshes.filter(x=>x.m.userData.bimjaId===String(resolveElement(key)))){
            m.visible=!["hidden","removed"].includes(status)&&!m.userData.isSpace;
            m.material=frame.timeline.variance?.[key]?.different?delayed:status==="active"?active:material;
          }
        }
        const result=await renderFrame({...a,width:manifest.width,height:manifest.height},jobScene);
        const bytes=Uint8Array.from(atob(result.dataURL.split(",")[1]),c=>c.charCodeAt(0));
        frame.sha256=await sha256(bytes);frame.renderer=result.renderer;files.push({name:frame.image,data:bytes});
        if(video)try{await video.add(bytes,frame.index);}catch(e){manifest.videoError=e.message;video.dispose();video=null;}
        toast("Rendered frame "+(frame.index+1)+"/"+manifest.frames.length);
      }
      if(video)try{const data=await video.finish();files.push({name:"render.webm",data});manifest.video={file:"render.webm",codec:"VP9",sha256:await sha256(data)};}catch(e){manifest.videoError=e.message;}
      files.push({name:"render-manifest.json",data:JSON.stringify(manifest,null,2)});
      return {mime:"application/zip",file:"bimja-render-frames.zip",base64:toBase64(zip(files)),manifest};
    }catch(e){
      // Return completed frames explicitly; a codec/device/cancel failure must not discard them.
      manifest.incomplete=true;manifest.error=e.message;manifest.completedFrames=files.length;
      files.push({name:"render-manifest.json",data:JSON.stringify(manifest,null,2)});
      return {mime:"application/zip",file:"bimja-render-partial.zip",base64:toBase64(zip(files)),manifest,incomplete:true,error:e.message};
    }finally{
      setCamera(oldCamera);for(const x of oldMeshes){x.m.visible=x.visible;x.m.material=x.material;}
      jobScene?.dispose();video?.dispose();active.dispose();delayed.dispose();busy=false;abort=null;viewer.renderLocked=false;safeSync();
    }
  },read);
  return {sync:safeSync,importAsset:putAsset,capabilities};
}
