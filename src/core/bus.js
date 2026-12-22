// BIMja command bus: the single path for every change, from a person (UI), an agent (window.bimja / MCP) or a replay.
//   command: { id, name, args, rev?, actor?, dry_run?, session?, apply? }
//   result:  { ok, rev, changed[], diff?, refusals?[], proposal?, data? }
// Refusals are typed, write nothing and bump no rev. No DOM here: it runs in the browser and in Node (headless MCP).
import { Model } from "../author/model.js";

export const REFUSALS = ["stale_rev", "locked", "out_of_bounds", "would_overlap", "no_such_element", "bad_arg", "paused", "expired", "unknown_command", "not_implemented", "unavailable"];
const LOCK_TTL_MS = 3000, PROPOSAL_TTL_MS = 2 * 60 * 60 * 1000;
const approvedCommands = new WeakMap();
function requiresMaterialApproval(before, after, modified) {
  if(before.render!==JSON.stringify(after.extra.render))return true;
  for(const key of modified){
    const old=before.element(key),next=after.model.data.elements[key];
    if(!old||!next)continue;
    for(const field of ["material","materials","parameters","properties"])
      if(JSON.stringify(old[field])!==JSON.stringify(next[field]))return true;
  }
  const typeChanged=(old,next)=>{
    if(!old||!next||typeof old!=="object"||typeof next!=="object")return false;
    for(const field of ["material","materials"])
      if(JSON.stringify(old[field])!==JSON.stringify(next[field]))return true;
    return Object.keys(old).some(k=>typeof old[k]==="object"&&typeChanged(old[k],next[k]));
  };
  return typeChanged(before.types,after.model.data.types);
}

const clone = (x) => JSON.parse(JSON.stringify(x));
let seq = 0; const uid = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

// ---------- state in parts ----------
// The project is kept as one JSON string per part (each element, each other model field, each extra domain). A command
// then costs two passes over the model instead of eight, a change replaces only the parts it touched (so caches held
// by untouched parts survive), and undo steps share the strings of everything that did not change.
const partsOf = (o, prev) => { const ids = Object.keys(o || {}); const map = new Map();
  for (const k of ids) { const ref = o[k]; let str = JSON.stringify(ref); const was = prev?.get(k); if (was && was.str === str) str = was.str; map.set(k, { str, ref }); } return map; };
const parse = (str) => (str === undefined ? undefined : JSON.parse(str));
/** The live object rebuilt from its parts, in the parts' order: an untouched part keeps its object, any other is parsed. */
function build(want, live) { const out = {}; for (const [k, w] of want) { const n = live?.get(k); const v = n && n.str === w.str && n.ref === w.ref ? w.ref : parse(w.str); if (v !== undefined) out[k] = v; } return out; }
function capture(bus, prev) { const { elements, ...rest } = bus.model.data;
  return { elements: partsOf(elements, prev?.elements), model: partsOf(rest, prev?.model), extra: partsOf(bus.extra, prev?.extra), order: Object.keys(bus.model.data) }; }
function put(bus, want, live) { const elements = build(want.elements, live.elements), rest = build(want.model, live.model); const data = {};
  for (const k of want.order) if (k === "elements") data.elements = elements; else if (k in rest) data[k] = rest[k];
  bus.model.data = data; bus.extra = build(want.extra, live.extra); }
/** After a change: parts the command replaced or edited are re-read from their own JSON, so nothing in the project is shared with the arguments, the log or the result. */
function settle(bus, before, after) {
  const fresh = (obj, was, now) => { for (const [k, n] of now) { const w = was.get(k); if (w && w.str === n.str && w.ref === n.ref) continue; const v = parse(n.str); if (v === undefined) delete obj[k]; else obj[k] = v; n.ref = v; } };
  fresh(bus.model.data.elements, before.elements, after.elements); fresh(bus.model.data, before.model, after.model); fresh(bus.extra, before.extra, after.extra);
}
function diffParts(before, after) { const added = [], removed = [], modified = [];
  for (const [k, n] of after) { const w = before.get(k); if (!w) added.push(k); else if (w.str !== n.str) modified.push(k); }
  for (const k of before.keys()) if (!after.has(k)) removed.push(k);
  return { added, removed, modified }; }
// What a change does, kept with a waiting proposal and compared with the same command run later: the elements it adds,
// edits and removes, and every other value it changes. What only follows the order of approval does not count: ids, the
// marks and numbers given to new things, counters and clock times.
const CLOCK = /"\d{4}-\d\d-\d\dT[\d:.]+Z"/g, NUMBERED = /"(?:number|seq)":(?:"[^"]*"|\d+)/g, NEW_ID = /"(?:id|mark|bimja_id)":"([^"]+)"/g, COUNTERS = new Set(["nextId", "next", "seq"]);
const isMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function delta(was, now, path, out) {
  if (COUNTERS.has(path.at(-1)) || JSON.stringify(was) === JSON.stringify(now)) return;
  if (isMap(now) && (was == null || isMap(was))) { for (const k of new Set([...Object.keys(was || {}), ...Object.keys(now)])) delta(was?.[k], now[k], [...path, k], out); }
  else if (Array.isArray(now) && (was == null || (Array.isArray(was) && was.every((x, i) => JSON.stringify(x) === JSON.stringify(now[i]))))) { for (const x of now.slice(was?.length || 0)) out.push([path, "+", x]); }
  else out.push([path, was ?? null, now ?? null]);
}
function effectOf(before, after, diff) {
  const rest = [], had = new Set(), made = [...diff.added];
  for (const part of ["model", "extra"]) for (const k of new Set([...before[part].keys(), ...after[part].keys()])) {
    const w = before[part].get(k)?.str, n = after[part].get(k)?.str; if (w === n) continue;
    delta(parse(w), parse(n), [part, k], rest); for (const m of (w || "").matchAll(NEW_ID)) had.add(m[1]);
    for (const m of (n || "").matchAll(NEW_ID)) if (!had.has(m[1])) made.push(m[1]);
  }
  for (const k of diff.added) for (const m of after.elements.get(k).str.matchAll(NEW_ID)) made.push(m[1]);
  const order = new Map([...new Set(made)].map((k, i) => [k, `#${i}`]));
  const text = (x) => JSON.stringify(x).replace(CLOCK, '"now"').replace(NUMBERED, '"numbered":0').replace(/"([^"\\]+)"/g, (q, id) => (order.has(id) ? `"${order.get(id)}"` : q)).replace(/\b[A-Za-z][\w-]*/g, (id) => order.get(id) || id);
  return { rest, keys: rest.map(text), elements: text([diff.added.map((k) => parse(after.elements.get(k).str)), diff.modified.map((k) => [k, parse(after.elements.get(k).str)]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), [...diff.removed].sort()]) };
}
/** The same change: nothing new in it, and what it no longer needs to do is already so in the project. */
function sameEffect(shown, now, bus) {
  const is = new Set(now.keys), was = new Set(shown.keys);
  return now.elements === shown.elements && now.keys.every((k) => was.has(k)) && shown.rest.every(([path, op, value], i) => {
    if (is.has(shown.keys[i])) return true;
    let at = path[0] === "model" ? bus.model.data : bus.extra; for (const k of path.slice(1)) at = at?.[k]; if (op === "+") { const x = JSON.stringify(value); return Array.isArray(at) && at.some((y) => JSON.stringify(y) === x); } return JSON.stringify(at ?? null) === JSON.stringify(value); });
}
const changedIds = (d) => [...d.added, ...d.removed, ...d.modified];

/**
 * What the log keeps of a command. Opening a project is kept without that project's own log: kept whole, every save and
 * reopen would put the earlier project (its log, and the projects opened in it) inside the new one.
 * In memory the entry holds the opened model, so that the session's log replays. A saved log holds only what was opened
 * (format, revision, number of elements): the file must not grow with every reopen, and it replays from that point on only.
 */
const opened = (p) => ({ format: p.format, rev: p.rev, elements: Object.keys(p.model?.elements || {}).length });
const logged = (name, args) => (name === "load_project" && args?.project?.model ? { ...args, project: { format: args.project.format, version: args.project.version, rev: args.project.rev, model: args.project.model, extra: args.project.extra } } : args);
/** A copy of a log for a file: without the projects that were opened (files that grew under older versions open and save small again). */
const slim = (log) => (Array.isArray(log) ? log : []).map((e) => (e?.name === "load_project" && e.args?.project?.model ? clone({ ...e, args: { ...e.args, project: opened(e.args.project) } }) : clone(e)));
export class Bus {
  constructor({ model = new Model(), now = () => Date.now() } = {}) {
    this.model = model; this.now = now;
    this.rev = 0; this.log = []; this.seen = new Map(); this.history = []; // history[i] = diff that produced rev i+1
    this.undoStack = []; this.redoStack = [];
    this.locks = new Map(); // elementId -> {holder, until}
    this.paused = false; this.proposals = new Map();
    this.handlers = new Map(); this.listeners = new Set();
    this.settled = new Set(); this.batch = []; this.due = false; this.schedule = (flush) => flush();
    this.extra = {}; // state owned by other domains (coordination, time, geo, cost), saved with the project
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) try { fn(ev, this); } catch (e) { console.error(e); }
    if (ev.type === "applied" && this.settled.size) { this.batch.push(ev); if (!this.due) { this.due = true; this.schedule(() => this.flush()); } } }
  /**
   * For anything that redraws: fn gets the "applied" events since its last call, once per batch. The app decides when
   * (this.schedule: soon, but once for a burst of commands); flush() runs it at once, for a command that reads the view.
   */
  onSettled(fn) { this.settled.add(fn); return () => this.settled.delete(fn); }
  flush() { this.due = false; if (!this.batch.length) return; const evs = this.batch; this.batch = []; for (const fn of this.settled) try { fn(evs, this); } catch (e) { console.error(e); } }

  /** Register a command handler. kind: "write" changes project state; "read" doesn't; "view" acts on the viewer only. */
  register(name, run, { kind = "write" } = {}) { this.handlers.set(name, { run, kind }); return this; }
  has(name) { return this.handlers.has(name); }

  snapshot() { return JSON.stringify({ model: this.model.data, extra: this.extra }); }

  lock(ids, holder) { const until = this.now() + LOCK_TTL_MS; for (const id of ids) this.locks.set(id, { holder, until }); this.emit({ type: "lock", ids, holder }); }
  lockedBy(id, actor) { const l = this.locks.get(id); if (!l) return null; if (l.until < this.now()) { this.locks.delete(id); return null; } return l.holder !== actor ? l.holder : null; }
  pause(on = !this.paused) { this.paused = !!on; this.emit({ type: "pause", paused: this.paused }); return this.paused; }

  diffSince(rev) { const d = { added: new Set(), removed: new Set(), modified: new Set() }; for (const h of this.history.slice(rev)) { h.added.forEach((x) => d.added.add(x)); h.removed.forEach((x) => d.removed.add(x)); h.modified.forEach((x) => d.modified.add(x)); } return { added: [...d.added], removed: [...d.removed], modified: [...d.modified] }; }

  refuse(cmd, code, message, extra = {}) {
    const r = { ok: false, rev: this.rev, changed: [], refusals: [{ code, message }], ...extra };
    this.emit({ type: "refused", cmd, result: r }); return r;
  }

  /** Execute one command. Agents propose by default: their writes return a proposal (a dry-run diff) unless apply:true. */
  execute(input) {
    const cmd = { id: input.id || uid(), name: input.name, args: input.args || {}, rev: input.rev, actor: input.actor || "human", dry_run: !!input.dry_run, session: input.session || input.id || null, apply: !!input.apply };
    if (this.seen.has(cmd.id)) return this.seen.get(cmd.id); // idempotent: a replayed id changes state once
    const h = this.handlers.get(cmd.name);
    if (!h) return this.refuse(cmd, "unknown_command", `unknown command "${cmd.name}". Call "commands" for the list.`);
    const isAgent = cmd.actor.startsWith("agent");
    if (h.kind !== "write") {
      try { const data = h.run(cmd.args, cmd, this); return { ok: true, rev: this.rev, changed: [], data }; }
      catch (e) { return this.refuse(cmd, e.code || "bad_arg", e.message); }
    }
    if (cmd.rev != null && cmd.rev !== this.rev) return this.refuse(cmd, "stale_rev", `model is at rev ${this.rev}, command was made at rev ${cmd.rev}`, { diff: this.diffSince(cmd.rev) });

    // dry run on the live state, then roll back
    const before = capture(this, this._last); const rollback = () => put(this, before, capture(this, before));
    const materialBefore=isAgent?{element:(id)=>parse(before.elements.get(id)?.str),render:before.extra.get("render")?.str,types:parse(before.model.get("types")?.str)||{}}:null;
    let data;
    try { data = h.run(cmd.args, cmd, this); }
    catch (e) { rollback(); return this.refuse(cmd, e.code || "bad_arg", e.message); }
    const after = capture(this, before); const diff = diffParts(before.elements, after.elements); const ids = changedIds(diff);
    const materialChange=isAgent&&requiresMaterialApproval(materialBefore,this,diff.modified);
    const undoChange = () => put(this, before, after);
    if (cmd.read_only && !ids.length && !materialChange) { undoChange(); return { ok: true, rev: this.rev, changed: [], data }; }

    for (const id of ids) { const holder = this.lockedBy(id, cmd.actor); if (!holder) continue; undoChange(); return this.refuse(cmd, "locked", `${id} is being edited by ${holder}`, { holder }); }
    if (cmd.dry_run) { const effect = input.compare ? effectOf(before, after, diff) : undefined; undoChange(); return { ok: true, rev: this.rev, changed: ids, diff, dry_run: true, data, ...(effect && { effect }) }; }
    const needsApproval = isAgent && materialChange && approvedCommands.get(this) !== cmd.id;
    if (isAgent && (this.paused || !cmd.apply || needsApproval)) {
      const effect = effectOf(before, after, diff); undoChange();
      const pid = `p${cmd.id}`; this.proposals.set(pid, { id: pid, cmd: { ...cmd, apply: true }, diff, expires: this.now() + PROPOSAL_TTL_MS, rev: this.rev, strict: materialChange, effect });
      this.emit({ type: "proposal", id: pid, cmd, diff });
      if (this.paused) return this.refuse(cmd, "paused", "agents are paused; the change was queued as a proposal", { proposal: pid, diff });
      return { ok: true, rev: this.rev, changed: [], diff, proposal: pid, note: needsApproval ? "Presentation/material changes require human apply_proposal, including headless sessions." : "proposed: a person applies it (apply_proposal), or send apply:true for headless runs" };
    }
    // commit
    settle(this, before, after); this._last = after;
    this.rev++; this.history.push(diff);
    this.undoStack.push({ session: cmd.session, before, actor: cmd.actor }); this.redoStack = [];
    const entry = { id: cmd.id, name: cmd.name, args: cmd.args, actor: cmd.actor, session: cmd.session, rev: this.rev, changed: ids }; // what listeners get (a server passes the command on as it was given)
    this.log.push(cmd.name === "load_project" ? { ...entry, args: logged(cmd.name, cmd.args) } : entry);
    const result = { ok: true, rev: this.rev, changed: ids, diff, data };
    this.seen.set(cmd.id, result);
    this.emit({ type: "applied", entry, result });
    return result;
  }

  applyProposal(pid, actor = "human") {
    if(String(actor).startsWith("agent")) return this.refuse({name:"apply_proposal"},"bad_arg","only a person applies proposals");
    const p=this.proposals.get(pid);
    if(!p)return this.refuse({name:"apply_proposal"},"no_such_element","no proposal "+pid);
    if(p.expires<this.now()){this.proposals.delete(pid);return this.refuse({name:"apply_proposal"},"expired","proposal expired");}
    if(p.rev!==this.rev&&!this.stillTrue(p))return this.refuse({name:"apply_proposal"},"stale_rev","The project changed since this was proposed, and the change would no longer be the one shown. Ask the agent to propose it again.");
    const commandId=p.cmd.id+":applied";
    approvedCommands.set(this,commandId);
    try {
      const r=this.execute({...p.cmd,id:commandId,rev:this.rev,apply:true});
      if(r.ok && !r.proposal){
        this.proposals.delete(pid);
        const entry=this.log.at(-1);
        if(entry){entry.approvedBy=actor;entry.proposalId=pid;entry.approvedAt=this.now();}
      }
      return r;
    } finally { approvedCommands.delete(this); }
  }
  /**
   * The project moved on after a proposal was made (often because the person applied another one first). It may still be
   * applied when it would do exactly what the person was shown: nothing it edits or removes was touched since, and run
   * now it gives the same result. Material and presentation changes always need a fresh proposal.
   */
  stillTrue(p) {
    if(p.strict)return false;
    const since=this.diffSince(p.rev),touched=new Set(changedIds(since)),own=[...p.diff.modified,...p.diff.removed];
    if(own.some((id)=>touched.has(id)))return false;
    const now=this.execute({...p.cmd,id:uid(),rev:undefined,dry_run:true,compare:true});
    return now.ok&&sameEffect(p.effect,now.effect,this);
  }
  rejectProposal(pid, actor = "human") {
    if(String(actor).startsWith("agent"))throw Object.assign(new Error("only a person rejects proposals"),{code:"bad_arg"});
    const p=this.proposals.get(pid),ok=this.proposals.delete(pid);
    if(ok)this.log.push({id:uid(),name:"proposal_rejected",args:{proposalId:pid,command:p.cmd.name},actor,rev:this.rev,changed:[]});
    this.emit({type:"proposal_rejected",id:pid});return ok;
  }

  /** Who made the changes the next undo (or redo) would reverse: every actor in that session group. */
  undoActors() { const st = this.undoStack; if (!st.length) return []; const session = st[st.length - 1].session; const out = new Set();
    for (let i = st.length - 1; i >= 0; i--) { out.add(st[i].actor); if (session == null || i === 0 || st[i - 1].session !== session) break; } return [...out].filter(Boolean); }
  redoActors() { return (this.redoStack[this.redoStack.length - 1]?.actors || []).filter(Boolean); }
  /** Undo the last session (an agent's whole run undoes as one step). */
  undo() {
    if (!this.undoStack.length) return false;
    const session = this.undoStack[this.undoStack.length - 1].session; const cur = capture(this, this._last);
    let first;
    const actors = new Set();
    do { first = this.undoStack.pop(); actors.add(first.actor); } while (session != null && this.undoStack.length && this.undoStack[this.undoStack.length - 1].session === session);
    this.redoStack.push({ session, after: cur, before: first.before, actors: [...actors] });
    put(this, first.before, cur); const diff = diffParts(cur.elements, first.before.elements); this.rev++; this.history.push(diff);
    this.log.push({ id: uid(), name: "undo", args: {}, actor: "human", session, rev: this.rev, changed: changedIds(diff) });
    this.emit({ type: "applied", entry: this.log[this.log.length - 1], result: { diff } }); return true;
  }
  redo() {
    const r = this.redoStack.pop(); if (!r) return false;
    const cur = capture(this, this._last); this.undoStack.push({ session: r.session, before: r.before, actor: r.actors?.[0] });
    put(this, r.after, cur); const diff = diffParts(cur.elements, r.after.elements); this.rev++; this.history.push(diff);
    this.log.push({ id: uid(), name: "redo", args: {}, actor: "human", session: r.session, rev: this.rev, changed: changedIds(diff) });
    this.emit({ type: "applied", entry: this.log[this.log.length - 1], result: { diff } }); return true;
  }

  /** Replay a log onto a fresh bus: same commands, same bytes out. */
  static replay(log, makeBus) {
    const b = makeBus();
    for (const e of log) {
      if (e.name === "undo") b.undo(); else if (e.name === "redo") b.redo();
      else if (e.name === "load_project" && !e.args?.project?.model) throw Object.assign(new Error("this log opens a project that it does not hold (a log keeps what was done, not the projects that were opened): replay the part after it on that project"), { code: "not_replayable" });
      else if(e.name!=="proposal_rejected") {
        if(e.approvedBy && !String(e.approvedBy).startsWith("agent"))approvedCommands.set(b,e.id);
        try { b.execute({id:e.id,name:e.name,args:e.args,actor:e.actor,session:e.session,apply:true}); }
        finally { approvedCommands.delete(b); }
      }
    }
    return b;
  }
  /** Opens a saved project as it was (a reload, a shared project): its revision and log continue, and undo starts afresh. */
  adopt(snap) {
    const r = this.execute({ name: "load_project", args: { project: snap }, actor: "human", apply: true }); if (!r.ok) return r;
    this.undoStack = []; this.redoStack = []; this.rev = snap.rev || 0; this.log = slim(snap.log || []); this.history = Array.from({ length: this.rev }, () => ({ added: [], removed: [], modified: [] }));
    this.emit({ type: "applied", entry: { name: "load_project", args: {} } }); return r;
  }
  saveProject() { return { format: "bimja-project", version: 1, rev: this.rev, model: clone(this.model.data), extra: clone(this.extra), log: slim(this.log) }; }
}
