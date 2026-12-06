import { clone, fail, id, number, vec, defaults, renderState, profile, material, cameraPath } from "./state.js";
import { makeManifest } from "./manifest.js";

export function installRender(bus) {
  const read={kind:"read"};
  const get=()=>renderState(bus.extra);
  const edit=(fn)=>{const r=get();const out=fn(r);bus.extra.render=r;return out;};
  bus.register("render_capabilities",()=>({headless:true,manifest:true,camera_paths:true,material_proposals:true,
    webgl:false,webgpu:false,pathtracer:false,offline:"probe using node scripts/render-offline.mjs --probe",reason:"pixel rendering requires an attached browser"}),read);
  bus.register("render_settings",()=>get(),read);
  bus.register("render_profile",a=>edit(r=>(r.profile=profile(a,r.profile))));
  bus.register("environment",a=>edit(r=>{
    const out={...r.environment};
    for(const k of Object.keys(a)) if(!["background","studio","sun","hdri","rotation"].includes(k)) fail("unknown environment field: "+k);
    if(a.background!=null){if(!/^#[0-9a-f]{6}$/i.test(a.background))fail("background must be #rrggbb");out.background=a.background;}
    if(a.studio!=null){if(typeof a.studio!=="boolean")fail("studio must be boolean");out.studio=a.studio;}
    if(a.rotation!=null)out.rotation=number(a.rotation,-360,360,"rotation");
    if(a.hdri!==undefined){if(a.hdri!==null && r.assets[a.hdri]?.mime!=="image/vnd.radiance")fail("HDRI must be an imported local asset");out.hdri=a.hdri;}
    if(a.sun!==undefined){
      if(a.sun===null)out.sun=null;
      else {
        const sun=bus.handlers.get("sun").run(a.sun);
        out.sun={date:sun.date,time:sun.time,timezone:sun.timezone,direction:vec(sun.direction),above_horizon:sun.above_horizon};
      }
    }
    r.environment=out;return clone(out);
  }));
  bus.register("material_library",a=>edit(r=>{
    if(a.material){const m=material(a.material);for(const k of ["map","normalMap"])if(m[k]&&!r.assets[m[k]])fail("import texture asset first");r.materials[m.id]=m;return m;}
    if(a.delete){id(a.delete);if(r.assignments.some(x=>x.material===a.delete))fail("material is assigned");delete r.materials[a.delete];return {deleted:a.delete};}
    fail("give material or delete; use render_settings to list");
  }));
  bus.register("render_asset",a=>edit(r=>{
    if(!/^sha256:[0-9a-f]{64}$/.test(a.hash||""))fail("invalid SHA-256 asset hash");
    if(!["image/png","image/jpeg","image/webp","image/vnd.radiance","application/x-oidn-tza"].includes(a.mime))fail("unsupported asset type");
    r.assets[a.hash]={hash:a.hash,name:String(a.name||"asset").replace(/[\\/]/g,"_").slice(0,120),mime:a.mime,
      bytes:number(a.bytes,1,64*1024*1024,"asset bytes"),licence:String(a.licence||"user-provided").slice(0,120),source:"local-import"};
    return r.assets[a.hash];
  }));
  bus.register("material_assign",a=>edit(r=>{
    if(!r.materials[a.material])fail("unknown presentation material");
    if(!Array.isArray(a.ids)||!a.ids.length||a.ids.length>10000)fail("give 1–10000 element IDs");
    const ids=[...new Set(a.ids.map(String))]; for(const key of ids)if(!bus.time.has(key))fail("unknown element "+key);
    const face=a.face||"all";if(!["all","top","bottom","east","west","north","south"].includes(face))fail("unsupported semantic face");
    const projection=a.projection||"existing";if(!["existing","box","planar"].includes(projection))fail("unsupported UV projection");
    const uv={projection,scale:vec(a.scale||[1,1],2),offset:vec(a.offset||[0,0],2),rotation:number(a.rotation??0,-360,360,"UV rotation")};
    if(uv.scale.some(x=>x<=0))fail("UV scale must be positive");
    for(const key of ids){
      r.assignments=r.assignments.filter(x=>!(x.elementId===key&&x.face===face));
      r.assignments.push({elementId:key,face,material:a.material,uv,source:"explicit-command"});
    }
    return {assigned:ids.length,face,material:a.material};
  }));
  bus.register("material_suggest",a=>{
    const materials=Object.values(get().materials),ids=a.ids || bus.model.elements.map(e=>e.id);
    return {suggestions:ids.flatMap(key=>{
      const e=bus.model.data.elements[key];if(!e)return [];
      const source=String(e.material||"").toLowerCase();
      const m=materials.find(m=>source&&m.name.toLowerCase().includes(source));
      return m?[{elementId:key,material:m.id,confidence:0.7,evidence:"name match: "+source,requiresHumanApproval:true}]:[];
    }),applied:false};
  },read);
  bus.register("camera_path",a=>edit(r=>{
    if(a.delete){id(a.delete);delete r.cameraPaths[a.delete];return {deleted:a.delete};}
    const p=cameraPath(a);r.cameraPaths[p.id]=p;return p;
  }));
  bus.register("render_manifest",a=>makeManifest(bus,a),read);
  bus.register("render_4d",a=>({manifest:makeManifest(bus,a),pixels:false,note:"Attach a browser to export PNG frames."}),read);
  return bus;
}
