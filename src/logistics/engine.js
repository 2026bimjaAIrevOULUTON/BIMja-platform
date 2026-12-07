// Pure, seekable kinematic evaluator. Metres, right-handed Z-up; seconds are presentation time.
import { createHash } from '../im/hash.js';
export const VERSION='1.0.0';
const fail=m=>{throw Object.assign(Error(m),{code:'bad_arg'});};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(finite);
const distance=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
export const fingerprint=s=>createHash(JSON.stringify(s));
export function parseScenario(input){
  const s=structuredClone(input);
  if(!s||s.version!==1||s.units!=='m'||s.up!=='Z')fail('Expected logistics version 1, metres, Z-up');
  if(!finite(s.duration)||s.duration<=0||s.duration>86400)fail('duration must be 0–86400 seconds');
  if(!finite(s.days)||s.days<=0||!/^\d{4}-\d{2}-\d{2}$/.test(s.start)||(!Number.isFinite(Date.parse(s.start))||new Date(s.start).toISOString().slice(0,10)!==s.start))fail('Valid start date and positive construction days required');
  for(const k of ['equipment','routes','zones','terrain','transactions','phases'])if(!Array.isArray(s[k])||s[k].length>2000)fail(k+' must be a bounded array');
  if(s.equipment.length>100||s.routes.reduce((n,r)=>n+(r.points?.length||0),0)>10000)fail('Scenario exceeds equipment/route complexity limits');
  const ids=new Set();const id=x=>{if(typeof x.id!=='string'||! /^[\w.-]{1,80}$/.test(x.id)||ids.has(x.id))fail('Missing or duplicate ID');ids.add(x.id);};
  for(const list of [s.equipment,s.routes,s.zones,s.terrain,s.phases])list.forEach(id);
  const interval=x=>{if(!finite(x.start)||!finite(x.end)||x.start<0||x.end>s.duration||x.end<=x.start)fail('Invalid time interval '+x.id);};
  for(const r of s.routes){if(!Array.isArray(r.points)||r.points.length<2||r.points.length>2000||!r.points.every(vector)||!finite(r.width)||r.width<=0)fail('Invalid route '+r.id);for(let i=1;i<r.points.length;i++)if(distance(r.points[i-1],r.points[i])===0)fail('Zero-length route segment');for(const c of r.closures||[])interval(c);}
  for(const z of s.zones){interval(z);if(!vector(z.min)||!vector(z.max)||z.min.some((x,i)=>x>=z.max[i])||!finite(z.capacity)||z.capacity<0)fail('Invalid zone '+z.id);}
  for(const e of s.equipment){interval(e);if(!vector(e.size)||e.size.some(x=>x<=0)||!vector(e.at)||!finite(e.radius)||e.radius<Math.hypot(e.size[0],e.size[1])/2||!finite(e.maxSpeed)||e.maxSpeed<=0||!finite(e.maxAcceleration)||e.maxAcceleration<=0||!e.licence)fail('Equipment dimensions, limits and licence required');if(!Array.isArray(e.moves))fail('moves required');let end=-1;let previous=e.at;
    for(const m of e.moves){interval(m);const r=s.routes.find(r=>r.id===m.route);if(!r||m.start<end||m.start<e.start||m.end>e.end||distance(previous,r.points[0])>1e-6)fail('Disconnected, overlapping or unknown route movement '+e.id);previous=r.points.at(-1);end=m.end;}
    for(const p of e.poses||[]){if(!finite(p.t)||p.t<e.start||p.t>e.end||!p.joints||Object.values(p.joints).some(x=>!finite(x)))fail('Invalid rig pose');for(const [j,v]of Object.entries(p.joints)){const l=e.limits?.[j];if(!l||l.length!==2||!l.every(finite)||l[0]>l[1]||v<l[0]||v>l[1])fail('Joint limit '+e.id+'.'+j);}}if((e.poses||[]).some((p,i,a)=>i&&p.t<=a[i-1].t))fail('Rig times must increase');
  }
  for(const p of s.phases)interval(p);
  for(const c of s.terrain){if(!vector(c.min)||!vector(c.max)||c.min.some((x,i)=>x>=c.max[i])||!finite(c.cutAt)||c.cutAt<0||c.cutAt>s.duration||!finite(c.swell)||c.swell<=0||!s.zones.some(z=>z.id===c.yard))fail('Invalid excavation cell');}
  for(let i=0;i<s.terrain.length;i++)for(const b of s.terrain.slice(i+1)){const a=s.terrain[i];if(a.min.every((v,j)=>v<b.max[j]&&a.max[j]>b.min[j]))fail('Overlapping excavation cells would double-count volume');}
  for(const t of s.transactions){if(!finite(t.t)||t.t<0||t.t>s.duration||!finite(t.amount)||!['import','export','consume','transfer'].includes(t.kind)||t.amount<=0||!s.zones.some(z=>z.id===t.from)||t.kind==='transfer'&&!s.zones.some(z=>z.id===t.to))fail('Invalid loose-m3 transaction');if(t.compactionFactor!==undefined&&(t.kind!=='consume'||!finite(t.compactionFactor)||t.compactionFactor<=0))fail('Supply positive loose-to-compacted factor on a consumption only');}
  for(const l of s.loads||[]){interval(l);if(!s.equipment.some(e=>e.id===l.source)||!s.equipment.some(e=>e.id===l.target)||!finite(l.reach)||l.reach<=0||!finite(l.volume)||l.volume<=0)fail('Invalid loading event');}
  return s;
}
export function routeLength(r){return r.points.slice(1).reduce((v,p,i)=>v+distance(p,r.points[i]),0);}
export function routePose(r,d){let left=d;for(let i=1;i<r.points.length;i++){const a=r.points[i-1],b=r.points[i],n=distance(a,b);if(left<=n||i===r.points.length-1){const f=Math.max(0,Math.min(1,left/n));return {position:a.map((x,j)=>x+(b[j]-x)*f),yaw:Math.atan2(b[1]-a[1],b[0]-a[0])};}left-=n;}}
const active=(x,t)=>t>=x.start&&t<x.end;
export function equipmentPose(s,e,t){let position=[...e.at],yaw=e.yaw||0,speed=0,travel=0,route=null;
  for(const m of e.moves){if(t<m.start)break;const r=s.routes.find(r=>r.id===m.route),len=routeLength(r),u=Math.min(1,(t-m.start)/(m.end-m.start)),f=u*u*(3-2*u);({position,yaw}=routePose(r,len*f));travel+=len*f;if(u<1){speed=len*6*u*(1-u)/(m.end-m.start);route=r.id;break;}}
  let joints={};const poses=e.poses||[];for(let i=0;i<poses.length;i++){const p=poses[i];if(t<p.t)break;const q=poses[i+1]||p,u=q===p?0:Math.min(1,(t-p.t)/(q.t-p.t));joints=Object.fromEntries(Object.keys(p.joints).map(j=>[j,p.joints[j]+((q.joints[j]??p.joints[j])-p.joints[j])*u]));}
  return {id:e.id,type:e.type,position,yaw,speed,travel,route,joints,active:active(e,t),radius:e.radius};
}
export function evaluate(s,t){if(!finite(t)||t<0||t>s.duration)fail('Time outside scenario');
  const stock=Object.fromEntries(s.zones.map(z=>[z.id,0]));let bank=0,loose=0,exported=0,imported=0,consumed=0,compacted=0;
  const cuts=s.terrain.filter(c=>c.cutAt<=t);for(const c of cuts){const v=c.max.reduce((n,x,i)=>n*(x-c.min[i]),1);bank+=v;loose+=v*c.swell;stock[c.yard]+=v*c.swell;}
  for(const x of s.transactions.filter(x=>x.t<=t)){if(x.kind==='import'){stock[x.from]+=x.amount;imported+=x.amount;}else{stock[x.from]-=x.amount;if(x.kind==='transfer')stock[x.to]+=x.amount;else if(x.kind==='export')exported+=x.amount;else {consumed+=x.amount;if(x.compactionFactor)compacted+=x.amount*x.compactionFactor;}}}
  return {time:t,date:new Date(Date.parse(s.start)+t/s.duration*s.days*86400000).toISOString(),phase:s.phases.find(p=>active(p,t))?.name||'Complete',equipment:s.equipment.map(e=>equipmentPose(s,e,t)).filter(e=>e.active),zones:s.zones.filter(z=>active(z,t)).map(z=>z.id),cuts:cuts.map(c=>c.id),ledger:{unit:'loose m3',bank_m3:bank,cut_loose_m3:loose,imported,exported,consumed,compacted_m3:compacted,stock,balance:loose+imported-exported-consumed-Object.values(stock).reduce((a,b)=>a+b,0)}};
}
// Conservative swept bounding boxes include every traversed route vertex, never only frame endpoints.
function bounds(s,e,a,b){const ps=[equipmentPose(s,e,a).position,equipmentPose(s,e,b).position];for(const m of e.moves){if(m.start>=b||m.end<=a)continue;const r=s.routes.find(r=>r.id===m.route),len=routeLength(r);const f=t=>{const u=Math.max(0,Math.min(1,(t-m.start)/(m.end-m.start)));return len*u*u*(3-2*u);};let d=0;for(let i=0;i<r.points.length;i++){if(i)d+=distance(r.points[i-1],r.points[i]);if(d>=f(a)&&d<=f(b))ps.push(r.points[i]);}}return {min:[0,1,2].map(i=>Math.min(...ps.map(p=>p[i]))-(i===2?0:e.radius+Math.max(0,s.clearance||0)/2)),max:[0,1,2].map(i=>Math.max(...ps.map(p=>p[i]))+(i===2?e.size[2]:e.radius+Math.max(0,s.clearance||0)/2))};}
const intersects=(a,b)=>a.min.every((x,i)=>x<=b.max[i]&&a.max[i]>=b.min[i]);
export function validate(s){const findings=[];const add=(rule,ids,interval,detail)=>findings.push({rule,ids,interval,detail,review:'unreviewed'});
  for(const e of s.equipment){for(const m of e.moves){const r=s.routes.find(r=>r.id===m.route),len=routeLength(r),dt=m.end-m.start;if(1.5*len/dt>e.maxSpeed+1e-6||6*len/dt**2>e.maxAcceleration+1e-6)add('motion-limit',[e.id,r.id],[m.start,m.end],'Peak cubic-ease speed/acceleration exceeds machine limit');if(r.width<e.size[1]+2*(s.clearance??0))add('road-width',[e.id,r.id],[m.start,m.end],'Width below body + twice clearance');for(let i=1;i<r.points.length;i++){const a=r.points[i-1],b=r.points[i],grade=Math.abs(b[2]-a[2])/Math.hypot(b[0]-a[0],b[1]-a[1]);if(!finite(s.maxGrade)||grade>s.maxGrade)add('road-grade',[e.id,r.id],[m.start,m.end],'Gradient exceeds limit or criterion missing');}if(r.points.length>2)add('turn-review',[e.id,r.id],[m.start,m.end],'Polyline corners require surveyed turning-envelope review; no steering dynamics certification');for(const c of r.closures||[])if(c.start<m.end&&c.end>m.start)add('closed-route',[e.id,r.id],[Math.max(c.start,m.start),Math.min(c.end,m.end)],'Route closed');}}
  for(const l of s.loads||[]){const a=s.equipment.find(e=>e.id===l.source),b=s.equipment.find(e=>e.id===l.target);if(l.start<a.start||l.end>a.end||l.start<b.start||l.end>b.end)add('loading-availability',[a.id,b.id],[l.start,l.end],'Equipment unavailable during loading');if(b.moves.some(m=>m.start<l.end&&m.end>l.start)||a.moves.some(m=>m.start<l.end&&m.end>l.start))add('loading-interlock',[a.id,b.id],[l.start,l.end],'Both machines must be stationary throughout transfer');if(distance(equipmentPose(s,a,l.start).position,equipmentPose(s,b,l.start).position)>l.reach)add('loading-reach',[a.id,b.id],[l.start,l.end],'Receiver outside supplied reach');}
  if(!finite(s.clearance)||s.clearance<0)add('missing-criterion',[],[0,s.duration],'Separation criteria missing');
  const times=[...new Set([0,s.duration,...s.equipment.flatMap(e=>[e.start,e.end,...e.moves.flatMap(m=>[m.start,m.end])]),...s.zones.flatMap(z=>[z.start,z.end]),...s.terrain.map(c=>c.cutAt),...s.transactions.map(x=>x.t)])].sort((a,b)=>a-b);
  for(let i=1;i<times.length;i++){const a=times[i-1],b=times[i],es=s.equipment.filter(e=>e.start<b&&e.end>a);for(let j=0;j<es.length;j++){const e=es[j],box=bounds(s,e,a,b);for(const z of s.zones.filter(z=>z.start<b&&z.end>a&&['pedestrian','emergency','exclusion'].includes(z.type)))if(intersects(box,z))add('zone-swept-conflict',[e.id,z.id],[a,b],'Conservative swept envelope intersects restricted zone');for(const f of es.slice(j+1))if(intersects(box,bounds(s,f,a,b)))add('equipment-swept-conflict',[e.id,f.id],[a,b],'Conservative swept envelopes overlap; review timing and clearances');}}
  for(const t of times){const v=evaluate(s,t);for(const z of s.zones){const n=v.ledger.stock[z.id];if(n< -1e-6||n>z.capacity+1e-6)add('yard-capacity',[z.id],[t,t],`Loose m3 stock ${n}; capacity ${z.capacity}`);}}
  return {evaluator:VERSION,fingerprint:fingerprint(s),status:findings.length?'review-required':'screened-only',certified:false,assumptions:s.assumptions||[],findings};
}
export function bake(s,fps=30){if(!Number.isInteger(fps)||fps<1||fps>60||(s.duration*fps>30000||s.duration*fps*Math.max(1,s.equipment.length)>500000))fail('Bake limited to 30000 frames at 1–60 fps');return {version:1,evaluator:VERSION,fingerprint:fingerprint(s),units:'m',up:'Z',fps,scenario:s,validation:validate(s),frames:Array.from({length:Math.ceil(s.duration*fps)+1},(_,i)=>evaluate(s,Math.min(s.duration,i/fps)))};}
