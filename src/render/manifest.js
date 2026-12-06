import { stateAt, toMs, span } from "../time/schedule.js";
import { clone, fail, number, renderState, cameraAt, fingerprint } from "./state.js";

export function timelineState(extra, date, view="planned", baseline) {
  if (!["planned", "baseline", "actual", "variance"].includes(view)) fail("unknown 4D view");
  const schedule=extra.time;
  if (!schedule || !Object.keys(schedule.activities).length) fail("a linked schedule is required");
  const t=toMs(date); if(!Number.isFinite(t)) fail("invalid schedule date");
  let s=schedule;
  const baselineId=baseline || extra.controls?.active;
  if (view==="baseline" || view==="variance") {
    const base=extra.controls?.baselines?.[baselineId]; if(!base) fail("select an existing schedule baseline");
    s=clone(schedule);
    for(const a of Object.values(s.activities)) {
      if(!base.activities[a.id]) fail("activity missing from baseline: "+a.id);
      Object.assign(a,{start:base.activities[a.id].start,finish:base.activities[a.id].finish});
    }
  }
  if(view==="actual") {
    const dd=toMs(extra.controls?.data_date);
    if(!Number.isFinite(dd) || t>dd+86399999) fail("actual view requires a data date at or after the frame");
    s=clone(schedule);
    // Actual dates only. Missing starts remain unstarted; missing finishes remain active.
    for(const a of Object.values(s.activities)) {
      a.start=a.actual_start || "9998-01-01";
      a.finish=a.actual_finish || "9999-01-01";
    }
  }
  const r=stateAt(s,t);
  const elements=Object.fromEntries(r.elements);
  const variance=view==="variance" ? Object.fromEntries([...stateAt(schedule,t).elements].map(([key,value])=>[key,{baseline:elements[key] ?? null,planned:value,different:elements[key]!==value}])) : null;
  return { date:r.date, elements, counts:r.counts, active:r.active, view, baseline:baselineId||null, variance };
}
export function makeManifest(bus,a={}) {
  const r=renderState(bus.extra), path=a.camera_path ? r.cameraPaths[a.camera_path] : null;
  if(a.camera_path && !path) fail("unknown camera path");
  const count=Math.round(number(a.frames ?? 1,1,2000,"frames"));
  const width=Math.round(number(a.width ?? 1280,64,7680,"width")), height=Math.round(number(a.height ?? 720,64,4320,"height"));
  if(width*height>33177600) fail("frame dimensions exceed pixel budget");
  const fps=number(a.fps ?? 25,1,120,"fps"), seed=Math.round(number(a.seed ?? 1,0,4294967295,"seed"));
  const scheduled=a.from!=null || a.to!=null || a.view!=null;
  const sp=scheduled ? span(bus.extra.time || {activities:{}}) : null;
  if(scheduled && !sp) fail("schedule has no activities");
  const start=scheduled?toMs(a.from ?? sp.start):0, end=scheduled?toMs(a.to ?? sp.finish):0;
  if(scheduled && (!Number.isFinite(start)||!Number.isFinite(end)||end<start)) fail("invalid frame date range");
  const duration=path?.keyframes.at(-1).t ?? (count-1)/fps;
  const source={model:bus.model.data,render:r,time:bus.extra.time||null,controls:bus.extra.controls||null,geo:bus.extra.geo||null};
  const frames=Array.from({length:count},(_,i)=>{
    const u=count===1?0:i/(count-1), camera=path?cameraAt(path,u*duration):null;
    const timeline=scheduled?timelineState(bus.extra,new Date(start+(end-start)*u).toISOString(),a.view||"planned",a.baseline):null;
    const input={index:i,camera,timeline,seed};
    return {...input,inputFingerprint:fingerprint(input),image:"frame_"+String(i).padStart(6,"0")+".png"};
  });
  return {schema:"bimja-render-manifest@1",sourceRevision:bus.rev,sourceFingerprint:fingerprint(source),
    fingerprintAlgorithm:"FNV-1a-32 (input comparison only; exported files receive SHA-256)",width,height,fps,seed,
    profile:r.profile,environment:r.environment,assets:r.assets,frames,coordinates:"viewer-y-up",units:"metres"};
}
