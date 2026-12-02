// A deterministic first investigation runs inside the same project transaction as intake.
import { ROLES } from "./team.js";
import { reviewDelivery } from "../site/delivery-review.js";

const roleFor = { survey: "surveyor", drawings: "draftsman", model: "coordinator",
  coordination: "coordinator", simulation: "mep_engineer" };
const text = value => typeof value === "string" && value.trim().length > 0;
function investigate(bus, role, ids) {
  const state = bus.extra;
  const elements = bus.model.data.elements;
  const observations = ids.map(id => {
    const e = elements[id] || Object.values(elements).find(candidate => candidate.params?.ExchangeGUID === id);
    return e ? { id, name: e.name, level: e.level, asset: e.params?.AssetID,
      material: e.material, source: e.params?.SourceSheet } : { id, missing: true };
  });
  return { agent: role, observations, surveySources: role === "surveyor" ? (state.site?.sources || []).map(s => s.name) : undefined,
    sheetCount: state.docs?.sheets?.length ?? 0 };
}

export function dispatch(bus, item) {
  if (![item.key,item.scope,item.message,item.action].every(text) || !Object.hasOwn(ROLES,item.role)) throw Error("Supply scope, stable key, finding, action and a recognised agent role");
  const ids = item.assets ?? [];
  if (!Array.isArray(ids) || !ids.every(text)) throw Error("assets must be native element IDs");
  const tasks = bus.extra.blockerTasks ||= [];
  let task = tasks.find(t => t.key === item.key && t.scope === item.scope);
  const inspection = investigate(bus,item.role,ids);
  if (!task) {
    task = {id: "T" + (1 + Math.max(0,...tasks.map(t => Number(t.id.slice(1))))), history: []};
    tasks.push(task);
  }
  if (task.status !== "awaiting-evidence" || task.role !== item.role || task.message !== item.message ||
      task.action !== item.action || JSON.stringify(task.inspection) !== JSON.stringify(inspection)) {
    task.history.push({event:"investigated",role:item.role,revision:bus.rev});
  }
  Object.assign(task,{key:item.key,scope:item.scope,role:item.role,message:item.message,action:item.action,assets:ids,inspection,status:"awaiting-evidence"});
  return task;
}

export function installBlockers(bus) {
  bus.register("blocker_dispatch", item => dispatch(bus,item));
  bus.register("delivery_review", ({scope,manifest}) => {
    if (!text(scope)) throw Error("Supply a package and revision scope");
    const report = reviewDelivery(manifest);
    const tasks = report.findings.map(f => dispatch(bus,{scope,key:JSON.stringify([f.group,f.message]),
      message:f.message,action:f.message,role:roleFor[f.group]}).id);
    const open = (bus.extra.blockerTasks || []).filter(t => t.scope === scope && t.status !== "verified").map(t => t.id);
    return {...report,status:open.length ? "hold" : report.status, tasks:[...new Set(tasks)], open};
  });
  bus.register("blocker_progress", ({id,evidence,result,next},cmd) => {
    const task = bus.extra.blockerTasks?.find(t => t.id === id);
    if (!task || task.status === "verified" || ![evidence,result,next].every(text)) throw Error("Supply an open task, evidence, result and next action");
    task.history.push({event:"progress",by:cmd.actor,evidence,result,next,revision:bus.rev});
    return task;
  });
  bus.register("blocker_verify", ({id,evidence,check},cmd) => {
    const task = bus.extra.blockerTasks?.find(t => t.id === id);
    if (!task || !text(evidence) || !text(check)) throw Error("Supply an existing task, evidence reference and verification result");
    if (cmd.actor === "agent:" + task.role) throw Error("Use an independent reviewer");
    if (task.status !== "verified") task.history.push({event:"verified",reviewer:cmd.actor,evidence,check,revision:bus.rev});
    task.status = "verified";
    return task;
  });
  bus.register("blocker_tasks", ({scope,role}) => ({tasks:(bus.extra.blockerTasks || []).filter(t => (!scope || t.scope === scope) && (!role || role === t.role))}), {kind:"read"});
}

export function dispatchField(bus,r) {
  if (!(["rfi","ncr"].includes(r.type) || (r.type === "inspection" && r.result === "fail"))) return;
  if (["closed","answered","accepted"].includes(r.status)) return;
  const byDiscipline = {A:"architect",S:"structural_engineer",M:"mep_engineer",E:"electrical_engineer",P:"plumbing_engineer",C:"civil_engineer",L:"surveyor",F:"fire_engineer"};
  dispatch(bus,{scope:"field",key:r.id,role:Object.hasOwn(ROLES,r.assigned_to) ? r.assigned_to : (Object.hasOwn(byDiscipline,r.discipline) ? byDiscipline[r.discipline] : "coordinator"),
    message:r.title,action:r.description || "Investigate the field record and document the corrective action.", assets:r.elements || []});
}
