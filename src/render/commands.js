import { clone, fail, id, number, vec, defaults, renderState, profile, material, cameraPath } from "./state.js";
import { renderJob } from "./job.js";
import { makeManifest } from "./manifest.js";

// Validate a presentation-scenery block: numbers in range, colours #rrggbb, booleans. Unknown keys are refused.
function scenery(name,v,spec){
  if(!v||typeof v!=="object"||Array.isArray(v))fail(name+" must be an object, true, or null");
  const out={};
  for(const [k,x] of Object.entries(v)){
    const s=spec[k];if(!s)fail("unknown "+name+" field: "+k);
    if(s==="c"){if(!/^#[0-9a-f]{6}$/i.test(x))fail(name+"."+k+" must be #rrggbb");out[k]=x;}
    else if(s==="b"){if(typeof x!=="boolean")fail(name+"."+k+" must be boolean");out[k]=x;}
    else out[k]=number(x,s[0],s[1],name+"."+k);
  }
  return out;
}
// Named looks: one call sets profile, sky, sun, ground and entourage. Sun from the project location and the given date/time.
export const PRESETS={
  daylight:{profile:{mode:"realtime",shadows:true,exposure:0.55},time:"10:30",env:{sky:"physical",sky_turbidity:3,studio:false}},
  sunset:{profile:{mode:"realtime",shadows:true,exposure:0.75},time:"17:15",env:{sky:"physical",sky_turbidity:8,studio:false}},
  overcast:{profile:{mode:"realtime",shadows:false,exposure:1.0},time:"12:00",env:{sky:"physical",sky_turbidity:18,studio:true}},
  clay:{profile:{mode:"realtime",shadows:true,exposure:1.0},time:"11:00",env:{sky:"none",studio:true,background:"#f2f1ee"}},
  coordination:{profile:{mode:"coordination",shadows:false,exposure:1},time:null,env:{sky:"none",studio:false,ground:null,entourage:null,context:null,background:"#1f2024"}}
};
// Starter presentation materials (procedural textures, no downloads). Appearance only, never a specification.
export const MATERIAL_PRESETS=[
  {id:"brick_terracotta",name:"Brick, terracotta (running bond)",color:"#b3664a",roughness:0.88,pattern:"brick",pattern_scale:[0.9,0.3]},
  {id:"brick_red",name:"Brick, red",color:"#9c4a3a",roughness:0.88,pattern:"brick",pattern_scale:[0.9,0.3]},
  {id:"glass_clear",name:"Glass, clear (reflective)",color:"#9fb7c4",roughness:0.04,metalness:0.1,opacity:0.45,transmission:0.4,ior:1.5},
  {id:"glass_tinted",name:"Glass, tinted",color:"#4d6472",roughness:0.05,metalness:0.2,opacity:0.6,transmission:0.2,ior:1.5},
  {id:"metal_charcoal",name:"Metal, charcoal powder-coat",color:"#2e3134",roughness:0.45,metalness:0.6},
  {id:"metal_steel",name:"Steel, galvanised",color:"#a9adb1",roughness:0.35,metalness:0.85},
  {id:"concrete_fair",name:"Concrete, fair-faced",color:"#b4afa6",roughness:0.92,pattern:"concrete",pattern_scale:[3,3]},
  {id:"plaster_white",name:"Plaster, painted white",color:"#ece8e0",roughness:0.9,pattern:"plaster",pattern_scale:[3,3]},
  {id:"plaster_charcoal",name:"Render, charcoal band",color:"#3a3c3f",roughness:0.8,pattern:"plaster",pattern_scale:[3,3]},
  {id:"stone_grey",name:"Stone, grey slabs",color:"#8f8c87",roughness:0.7,pattern:"stone",pattern_scale:[1.2,0.6]},
  {id:"paving_grey",name:"Paving, grey blocks",color:"#9e9a94",roughness:0.85,pattern:"paving",pattern_scale:[1.2,1.2]},
  {id:"timber_teak",name:"Timber, teak",color:"#8a5a35",roughness:0.6,pattern:"timber",pattern_scale:[1.2,1.2]},
  {id:"cladding_metal",name:"Cladding, standing seam",color:"#7d8287",roughness:0.4,metalness:0.6,pattern:"cladding",pattern_scale:[1.2,3]}
];

export function installRender(bus) {
  const read={kind:"read"};
  const get=()=>renderState(bus.extra);
  const edit=(fn)=>{const r=get();const out=fn(r);bus.extra.render=r;return out;};
  bus.register("render_capabilities",()=>({headless:true,manifest:true,camera_paths:true,material_proposals:true,
    webgl:false,webgpu:false,pathtracer:false,offline:"probe using node scripts/render-offline.mjs --probe",reason:"pixel rendering requires an attached browser"}),read);
  bus.register("render_settings",()=>get(),read);
  // Path-traced render job for the Blender Cycles worker (skills/bimja/scripts/render_cycles.mjs): headless, read-only.
  bus.register("render_job",(a={})=>{
    if(a.width!=null)number(a.width,320,7680,"width");if(a.height!=null)number(a.height,240,4320,"height");if(a.samples!=null)number(a.samples,1,4096,"samples");
    if(a.views!=null){if(!Array.isArray(a.views)||a.views.length>40)fail("views must be up to 40 cameras");for(const v of a.views){if(!v||typeof v.name!=="string"||!/^[\w.-]{1,60}$/.test(v.name))fail("each view needs a name (letters, digits, _ . -)");vec(v.pos);vec(v.target);if(v.fov_v_deg!=null)number(v.fov_v_deg,5,120,"fov_v_deg");}}
    const sunAt=(date,time)=>{try{return bus.handlers.get("sun").run({date,time});}catch{return null;}};
    try{return renderJob(bus.model,get(),sunAt,a);}catch(e){fail(e.message);}
  },read);
  bus.register("render_profile",a=>edit(r=>(r.profile=profile(a,r.profile))));
  bus.register("environment",a=>edit(r=>{
    const out={...r.environment};
    for(const k of Object.keys(a)) if(!["background","studio","sun","hdri","rotation","sky","sky_turbidity","ground","entourage","context"].includes(k)) fail("unknown environment field: "+k);
    if(a.sky!=null){if(!["none","physical"].includes(a.sky))fail("sky must be none or physical");out.sky=a.sky;}
    if(a.sky_turbidity!==undefined)out.sky_turbidity=a.sky_turbidity===null?null:number(a.sky_turbidity,1,20,"sky_turbidity");
    if(a.ground!==undefined)out.ground=a.ground===null||a.ground===false?null:scenery("ground",a.ground===true?{}:a.ground,{y:[-500,500],radius:[20,5000],apron:[0,100],color:"c",apron_color:"c"});
    if(a.entourage!==undefined){if(a.entourage===null||a.entourage===false)out.entourage=null;else{const {keep_clear,...rest}=a.entourage;out.entourage=scenery("entourage",rest,{trees:[0,400],people:[0,300],seed:[0,1e6],palms:"b"});
      if(keep_clear!=null){if(!Array.isArray(keep_clear)||keep_clear.length>200)fail("keep_clear must be up to 200 rectangles");out.entourage.keep_clear=keep_clear.map(r=>{const v=vec(r,4);if(v[2]<=v[0]||v[3]<=v[1])fail("keep_clear rectangle must be [x0,z0,x1,z1] with x1>x0, z1>z0");return v;});}}}
    if(a.context!==undefined)out.context=a.context===null||a.context===false?null:scenery("context",a.context,{buildings:[0,80],min_height:[2,200],max_height:[2,300],ring:[5,2000],seed:[0,1e6]});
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
  bus.register("render_preset",a=>{
    const p=PRESETS[a.preset];if(!p)fail("preset must be one of "+Object.keys(PRESETS).join(", "));
    const env={...p.env};
    let tzNote=null;
    if(p.time){const t=a.time||p.time;if(!/^\d{2}:\d{2}$/.test(t))fail("time must be HH:MM");
      const L=bus.extra.geo?.location;let tz=a.timezone;
      // The clock time is local: without a project timezone, assume the nearest half-hour solar zone and say so.
      if(tz==null&&L&&L.timezone==null){tz=Math.round(L.lon/7.5)/2;tzNote="timezone assumed from longitude: UTC"+(tz>=0?"+":"")+tz+" (set geolocate timezone to fix)";}
      env.sun={date:a.date||"2026-12-21",time:t,...(tz!=null?{timezone:tz}:{})};}
    else env.sun=null;
    if(p.env.sky!=="none"||a.preset==="clay"){
      // environment merges into the stored settings, so a switched-off option must be sent as null to clear it.
      env.ground=a.ground===false?null:a.ground&&typeof a.ground==="object"?a.ground:{};
      env.entourage=a.entourage===false?null:a.entourage&&typeof a.entourage==="object"?a.entourage:{trees:24,people:12,seed:3};
      env.context=a.context?(a.context===true?{buildings:10}:a.context):null;
    }
    const out=bus.handlers.get("environment").run(env); // first, so a missing location refuses before anything changes
    bus.handlers.get("render_profile").run(p.profile);
    return {preset:a.preset,profile:get().profile,environment:out,...(tzNote?{timezone_note:tzNote}:{}),note:"Presentation only: scenery, people and context are illustrative and never enter the model, IFC or quantities."};
  });
  bus.register("material_presets",a=>edit(r=>{
    const ids=a?.ids;const pick=ids?MATERIAL_PRESETS.filter(m=>ids.includes(m.id)):MATERIAL_PRESETS;
    for(const m of pick)r.materials[m.id]=material({...m,licence:"BIMja procedural",source:"preset"});
    return {added:pick.map(m=>m.id)};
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
    const pat=r.materials[a.material].pattern,tile=r.materials[a.material].pattern_scale||{brick:[0.9,0.3],paving:[1.2,1.2],grass:[4,4],concrete:[3,3],stone:[1.2,0.6],timber:[1.2,1.2],cladding:[1.2,3],plaster:[3,3]}[pat];
    const projection=a.projection||(pat?"box":"existing");if(pat&&!a.scale)a={...a,scale:tile};if(!["existing","box","planar"].includes(projection))fail("unsupported UV projection");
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
