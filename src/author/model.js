// BIMja authoring model: levels, types, walls (chains, joins), hosted doors/windows, floors, roofs, rooms, and
// free-form solids (mass: extrude with taper/shift/twist/lean; revolve: domes, minarets, columns).
// Every change is a JSON command, so people (UI) and agents (window.bimja / MCP) drive the same code.
// Units: millimetres in plan and height. Commands refuse invalid input and change nothing.
import { solidOf, specSolid, transformSpec, MASS_CLASSES } from "./solids.js";
import { PROFILE_NAMES, mouldingProfile, chhajjaProfile, bracketProfile, patternSegments, panelToWorld } from "./ornament.js";
import { add, dist, mul, norm, perp, sub, near, polygonArea, polygonPerimeter, pointInPolygon, projectToSegment, planarFaces } from "./geom.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
export class CommandError extends Error { constructor(msg, code = "bad_arg") { super(msg); this.code = code; } }
const fail = (msg, code) => { throw new CommandError(msg, code); };
const num = (v, name, { min = -Infinity, max = Infinity } = {}) => {
  const n = Number(v); if (!Number.isFinite(n)) fail(`${name} must be a number`); if (n < min || n > max) fail(`${name} must be between ${min} and ${max}`); return n;
};
const pt = (v, name) => { if (!Array.isArray(v) || v.length !== 2) fail(`${name} must be [x, y] in mm`); return [num(v[0], name), num(v[1], name)]; };
const poly = (v, name) => { if (!Array.isArray(v) || v.length < 3) fail(`${name} needs at least 3 points`); return v.map((p, i) => pt(p, `${name}[${i}]`)); };

export function newProject(name = "BIMja project") {
  return {
    format: "bimja-model", version: 1, name, units: "mm", nextId: 1,
    levels: [{ id: "L1", name: "Level 1", elevation: 0 }, { id: "L2", name: "Level 2", elevation: 3000 }],
    types: {
      wall: {
        "Exterior 230": { thickness: 230, isExternal: true, loadBearing: true, layers: [{ material: "Plaster", thickness: 15 }, { material: "Brick", thickness: 200 }, { material: "Plaster", thickness: 15 }] },
        "Interior 115": { thickness: 115, isExternal: false, loadBearing: false, layers: [{ material: "Plaster", thickness: 12.5 }, { material: "Brick", thickness: 90 }, { material: "Plaster", thickness: 12.5 }] },
      },
      door: {
        "Single 900x2100": { width: 900, height: 2100, fireRating: "None", operation: "SINGLE_SWING_LEFT", material: "Timber" },
        "Double 1500x2100": { width: 1500, height: 2100, fireRating: "None", operation: "DOUBLE_DOOR_SINGLE_SWING", material: "Timber" },
        "Fire door 1000x2100": { width: 1000, height: 2100, fireRating: "60 min", operation: "SINGLE_SWING_LEFT", material: "Steel" },
      },
      window: {
        "Window 1200x1200": { width: 1200, height: 1200, sill: 900, material: "Aluminium" },
        "Window 600x600": { width: 600, height: 600, sill: 1500, material: "Aluminium" },
      },
      floor: { "RCC slab 150": { thickness: 150, material: "Concrete" } },
      roof: { "RCC roof 150": { thickness: 150, material: "Concrete" } },
    },
    elements: {},
  };
}

export class Model {
  constructor(data = newProject()) { this.data = data; this.undoStack = []; this.redoStack = []; this.listeners = new Set(); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }
  get elements() { return Object.values(this.data.elements); }
  el(id) { return this.data.elements[id] || fail(`no element ${id}`, "no_such_element"); }
  level(idOrName) {
    const l = this.data.levels.find((x) => x.id === idOrName || x.name === idOrName); return l || fail(`no level ${idOrName}`);
  }
  defaultLevel() { return this.data.levels[0].id; }
  levelAbove(levelId) { const ls = [...this.data.levels].sort((a, b) => a.elevation - b.elevation); const i = ls.findIndex((l) => l.id === levelId); return ls[i + 1] || null; }
  type(kind, name) { const t = this.data.types[kind]?.[name]; return t || fail(`no ${kind} type "${name}". Types: ${Object.keys(this.data.types[kind] || {}).join(", ")}`); }
  /** A new id that is not already used by a level, element, grid or zone (the default levels L1/L2 predate the counter). */
  newId(prefix) {
    const d = this.data; const taken = (id) => !!d.elements?.[id] || (d.levels || []).some((l) => l.id === id) || (d.grids || []).some((g) => g.id === id) || (d.zones || []).some((z) => z.id === id);
    let id; do { id = `${prefix}${d.nextId++}`; } while (taken(id)); return id;
  }

  /** Run one command. {dry_run} validates and reports without changing the model. */
  execute(cmd, { dry_run = false, record = true, inScript = false } = {}) {
    if (!cmd || typeof cmd !== "object" || !cmd.cmd) fail('a command is {"cmd": "<name>", ...args}');
    const fn = COMMANDS[cmd.cmd]; if (!fn) fail(`unknown command "${cmd.cmd}". Try list_commands`, "unknown_command");
    if (fn.read) return fn.run(this, cmd);
    if (inScript) return { ok: true, ...fn.run(this, cmd) }; // inside an atomic script: the script holds the one snapshot and emits once
    const before = JSON.stringify(this.data);
    try {
      const result = fn.run(this, cmd);
      if (dry_run) { this.data = JSON.parse(before); return { dry_run: true, ok: true, would: result }; }
      if (record) { this.undoStack.push(before); this.redoStack = []; if (this.undoStack.length > 200) this.undoStack.shift(); }
      this.emit(); return { ok: true, ...result };
    } catch (e) { this.data = JSON.parse(before); throw e; }
  }
  /** Run many commands. atomic: all or nothing (one undo step). Returns per-command results. */
  script(cmds, { atomic = true, dry_run = false } = {}) {
    const before = JSON.stringify(this.data); const results = [];
    for (let i = 0; i < cmds.length; i++) {
      try { results.push(this.execute(cmds[i], { record: false, inScript: atomic })); }
      catch (e) {
        results.push({ ok: false, error: e.message, index: i });
        if (atomic) { this.data = JSON.parse(before); this.emit(); return { ok: false, atomic, failedAt: i, error: e.message, results }; }
      }
    }
    if (dry_run) { this.data = JSON.parse(before); this.emit(); return { ok: true, dry_run: true, results }; }
    this.undoStack.push(before); this.redoStack = []; this.emit();
    return { ok: results.every((r) => r.ok), results };
  }
  undo() { const s = this.undoStack.pop(); if (!s) return false; this.redoStack.push(JSON.stringify(this.data)); this.data = JSON.parse(s); this.emit(); return true; }
  redo() { const s = this.redoStack.pop(); if (!s) return false; this.undoStack.push(JSON.stringify(this.data)); this.data = JSON.parse(s); this.emit(); return true; }
  load(data) { if (data?.format !== "bimja-model") fail("not a BIMja model file"); this.undoStack.push(JSON.stringify(this.data)); this.data = clone(data); this.emit(); }
  toJSON() { return clone(this.data); }

  // ---------- derived geometry ----------
  /**
   * Runs a read-only pass over the model with lookups by level, host and wall end, so work done per wall (joins, hosted
   * openings) does not rescan every element. The lookups live only while fn runs: nothing may edit the model inside it.
   */
  indexed(fn) {
    if (this._ix) return fn();
    const walls = new Map(), hosted = new Map(), CELL = 5000, cells = new Map(); const put = (m, k, v) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
    for (const e of this.elements) {
      if (e.kind === "door" || e.kind === "window") put(hosted, e.host, e);
      if (e.kind !== "wall") continue; put(walls, e.level, e);
      const [x0, x1] = [Math.min(e.a[0], e.b[0]) - 2, Math.max(e.a[0], e.b[0]) + 2].map((v) => Math.floor(v / CELL)), [y0, y1] = [Math.min(e.a[1], e.b[1]) - 2, Math.max(e.a[1], e.b[1]) + 2].map((v) => Math.floor(v / CELL));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) put(cells, `${e.level}|far`, e); // a very long wall is checked everywhere
      else for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) put(cells, `${e.level}|${x}|${y}`, e);
    }
    this._ix = { walls, hosted, near: (level, p) => [...(cells.get(`${level}|${Math.floor(p[0] / CELL)}|${Math.floor(p[1] / CELL)}`) || []), ...(cells.get(`${level}|far`) || [])] };
    try { return fn(); } finally { this._ix = null; }
  }
  wallsOn(levelId) { if (this._ix) return this._ix.walls.get(levelId) || []; return this.elements.filter((e) => e.kind === "wall" && e.level === levelId); }
  hosted(wallId) { if (this._ix) return this._ix.hosted.get(wallId) || []; return this.elements.filter((e) => (e.kind === "door" || e.kind === "window") && e.host === wallId); }
  wallLength(w) { return dist(w.a, w.b); }
  wallHeight(w) {
    if (w.height) return w.height;
    const up = this.levelAbove(w.level); return up ? up.elevation - this.level(w.level).elevation : 3000;
  }
  /**
   * Wall end adjustments (mm) so walls meet without gaps or overlaps (butt joins, like a modeller's wall joins):
   * at a shared corner the "winning" wall extends by half the other's thickness and the other trims back by half the
   * winner's; a wall ending on another wall's body trims back to its face. So per-element volumes add up exactly and
   * IFC quantities match the geometry (checked against IfcOpenShell ifc5d).
   */
  wallExtents(w) {
    const T = (x) => this.type("wall", x.type);
    const rank = (x) => [T(x).isExternal ? 1 : 0, T(x).thickness, -parseInt(String(x.id).replace(/\D/g, "") || "0", 10)];
    const beats = (x, y) => { const a = rank(x), b = rank(y); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
    const end = (p) => {
      let ext = 0, trim = 0;
      for (const o of this._ix ? this._ix.near(w.level, p) : this.wallsOn(w.level)) {
        if (o.id === w.id) continue; const half = T(o).thickness / 2;
        if (near(p, o.a) || near(p, o.b)) { if (beats(w, o)) ext = Math.max(ext, half); else trim = Math.max(trim, half); }
        else { const q = projectToSegment(p, o.a, o.b); if (q.t > 0 && q.t < 1 && q.d < 1) trim = Math.max(trim, half); } // T-junction
      }
      return trim ? -trim : ext;
    };
    return { ea: end(w.a), eb: end(w.b) };
  }
  /** Length as built (after joins), mm. */
  wallBuiltLength(w) { const { ea, eb } = this.wallExtents(w); return dist(w.a, w.b) + ea + eb; }
  /** Opening interval along the wall (mm from its start) for a door/window. */
  openingSpan(o) { const t = this.type(o.kind, o.type); return { from: o.offset - t.width / 2, to: o.offset + t.width / 2, sill: o.kind === "window" ? (o.sill ?? t.sill) : 0, height: t.height, width: t.width }; }
  checkOpeningFits(host, o, ignoreId) {
    const L = this.wallLength(host), s = this.openingSpan(o), H = this.wallHeight(host);
    const { ea, eb } = this.wallExtents(host);
    if (s.from < Math.max(0, -ea) + 50 || s.to > L + Math.min(0, eb) - 50) fail(`${o.kind} (${s.width} mm wide) does not fit wall ${host.id} at offset ${Math.round(o.offset)} (wall is ${Math.round(L)} mm)`, "out_of_bounds");
    if (s.sill + s.height > H) fail(`${o.kind} is taller than wall ${host.id} (${H} mm)`, "out_of_bounds");
    for (const x of this.hosted(host.id)) {
      if (x.id === ignoreId) continue; const r = this.openingSpan(x);
      if (s.from < r.to + 50 && r.from < s.to + 50) fail(`${o.kind} overlaps ${x.id} (${x.mark}) on wall ${host.id}`, "would_overlap");
    }
  }
  /** Closed outlines formed by the walls on a level (centre lines). */
  wallFaces(levelId) { return planarFaces(this.wallsOn(levelId).map((w) => [w.a, w.b])); }
  /** Outline around all the walls on a level (centre lines), CCW, or null if they do not close. */
  outerOutline(levelId) {
    const outer = planarFaces(this.wallsOn(levelId).map((w) => [w.a, w.b]), 1, { outer: true });
    return outer.sort((x, y) => polygonArea(y) - polygonArea(x))[0] || null;
  }
  roomArea(r) { return Math.abs(polygonArea(r.boundary)) / 1e6; }
  nextMark(kind) {
    const prefix = kind === "door" ? "D" : "W"; let n = 0;
    for (const e of this.elements) if (e.kind === kind && e.mark?.startsWith(prefix)) n = Math.max(n, parseInt(e.mark.slice(prefix.length)) || 0);
    return `${prefix}${String(n + 1).padStart(2, "0")}`;
  }
}

// ---------- commands ----------
const C = {};
const def = (name, help, run, read = false) => (C[name] = { name, help, run, read });

def("level", "Add a level: {name, elevation(mm)}", (m, c) => {
  const elevation = num(c.elevation, "elevation"); const name = String(c.name || `Level ${m.data.levels.length + 1}`);
  if (m.data.levels.some((l) => l.name === name)) fail(`a level named "${name}" exists`);
  const id = m.newId("L"); m.data.levels.push({ id, name, elevation }); m.data.levels.sort((a, b) => a.elevation - b.elevation); return { id };
});
def("wall", "Add a wall: {start:[x,y], end:[x,y], level?, type?, height?}", (m, c) => {
  const a = pt(c.start, "start"), b = pt(c.end, "end"); if (dist(a, b) < 100) fail("a wall must be at least 100 mm long");
  const level = m.level(c.level || m.defaultLevel()).id; const type = c.type || "Exterior 230"; m.type("wall", type);
  const id = m.newId("W"); m.data.elements[id] = { id, kind: "wall", level, a, b, type, ...(c.height ? { height: num(c.height, "height", { min: 300 }) } : {}), name: c.name || `${type} ${id}` };
  return { id };
});
def("walls", "Add a chain of walls: {points:[[x,y],...], closed?, level?, type?, height?}", (m, c) => {
  const pts = (c.points || []).map((p, i) => pt(p, `points[${i}]`)); if (pts.length < 2) fail("points needs at least 2 points");
  const ids = []; const n = c.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) ids.push(C.wall.run(m, { start: pts[i], end: pts[(i + 1) % pts.length], level: c.level, type: c.type, height: c.height }).id);
  return { ids };
});
for (const kind of ["door", "window"]) {
  def(kind, `Add a ${kind} hosted in a wall: {wall, offset(mm from wall start to centre) | at:[x,y], type?${kind === "window" ? ", sill?" : ""}}`, (m, c) => {
    const host = m.el(c.wall || nearestWall(m, c.at, c.level)?.id); if (host.kind !== "wall") fail(`${host.id} is not a wall`);
    const type = c.type || Object.keys(m.data.types[kind])[0]; m.type(kind, type);
    const offset = c.at ? projectToSegment(pt(c.at, "at"), host.a, host.b).t * m.wallLength(host) : num(c.offset, "offset");
    const o = { kind, host: host.id, offset, type, ...(kind === "window" && c.sill != null ? { sill: num(c.sill, "sill", { min: 0 }) } : {}), ...(kind === "door" ? doorHand(c) : {}) };
    m.checkOpeningFits(host, o);
    const id = m.newId(kind === "door" ? "D" : "N"); const mark = c.mark || m.nextMark(kind);
    m.data.elements[id] = { id, ...o, level: host.level, mark, name: `${type} ${mark}` }; return { id, mark };
  });
}
// door handing for plans: hinge at the wall's start or end, leaf opening to the left or right of the wall direction
function doorHand(c) { const o = {}; if (c.hinge != null) { if (!["start", "end"].includes(c.hinge)) fail("hinge must be start or end"); o.hinge = c.hinge; }
  if (c.side != null) { if (!["left", "right"].includes(c.side)) fail("side must be left or right"); o.side = c.side; } return o; }
function nearestWall(m, at, level) {
  if (!at) fail("give wall (an id) or at:[x,y]"); const p = pt(at, "at"); let best = null;
  for (const w of m.elements.filter((e) => e.kind === "wall" && (!level || e.level === m.level(level).id))) {
    const d = projectToSegment(p, w.a, w.b).d; if (d < m.type("wall", w.type).thickness / 2 + 300 && (!best || d < best.d)) best = { id: w.id, d };
  }
  return best || fail(`no wall near ${JSON.stringify(p)}`);
}
def("floor", "Add a floor: {boundary:[[x,y],...] | from_walls:true, level?, type?, offset?}", (m, c) => {
  const level = m.level(c.level || m.defaultLevel()).id; const type = c.type || "RCC slab 150"; m.type("floor", type);
  let boundary = c.boundary ? poly(c.boundary, "boundary") : c.from_walls ? m.outerOutline(level) : fail("give boundary or from_walls:true");
  if (!boundary) fail(`no closed outline of walls on ${level}`);
  if (polygonArea(boundary) < 0) boundary = boundary.slice().reverse();
  const id = m.newId("F"); m.data.elements[id] = { id, kind: "floor", level, boundary, type, offset: num(c.offset ?? 0, "offset"), name: `${type} ${id}` }; return { id, area_m2: +(polygonArea(boundary) / 1e6).toFixed(2) };
});
def("roof", "Add a flat roof over the walls or a boundary: {level?, boundary? | from_walls, type?, overhang?}", (m, c) => {
  const level = m.level(c.level || m.data.levels[m.data.levels.length - 1].id).id; const type = c.type || "RCC roof 150"; m.type("roof", type);
  const below = m.data.levels.filter((l) => l.elevation < m.level(level).elevation).pop();
  let boundary = c.boundary ? poly(c.boundary, "boundary") : m.outerOutline(c.walls_level || below?.id || level) || fail("no closed wall outline to roof over");
  if (polygonArea(boundary) < 0) boundary = boundary.slice().reverse();
  const id = m.newId("R"); m.data.elements[id] = { id, kind: "roof", level, boundary, type, overhang: num(c.overhang ?? 0, "overhang", { min: 0, max: 3000 }), name: `${type} ${id}` }; return { id };
});
def("room", "Add a room: {name, number?, at:[x,y] (inside walls) | boundary, level?}", (m, c) => {
  const level = m.level(c.level || m.defaultLevel()).id; let boundary;
  if (c.boundary) boundary = poly(c.boundary, "boundary");
  else {
    const p = pt(c.at, "at"); const faces = m.wallFaces(level).filter((f) => pointInPolygon(p, f)).sort((a, b) => polygonArea(a) - polygonArea(b));
    boundary = faces[0] || fail(`no closed walls around ${JSON.stringify(p)} on ${level}`);
  }
  if (polygonArea(boundary) < 0) boundary = boundary.slice().reverse();
  for (const r of m.elements.filter((e) => e.kind === "room" && e.level === level)) {
    const ctr = centroid(boundary); if (pointInPolygon(ctr, r.boundary)) fail(`that space already has room ${r.number} ${r.name}`, "would_overlap");
  }
  const n = m.elements.filter((e) => e.kind === "room").length + 1;
  const id = m.newId("S"); m.data.elements[id] = { id, kind: "room", level, boundary, name: String(c.name || `Room ${n}`), number: String(c.number || n), at: c.at || centroid(boundary) };
  return { id, area_m2: +(Math.abs(polygonArea(boundary)) / 1e6).toFixed(2) };
});
const massCommon = (m, c, e) => {
  e.level = m.level(c.level || m.defaultLevel()).id;
  e.base = num(c.base ?? 0, "base");
  e.ifc_class = c.ifc_class || "IfcBuildingElementProxy"; if (!MASS_CLASSES.includes(e.ifc_class)) fail(`ifc_class must be one of ${MASS_CLASSES.join(", ")}`);
  if (c.material != null) e.material = String(c.material).slice(0, 80);
  if (c.color != null) { if (!/^#[0-9a-f]{6}$/i.test(c.color)) fail("color must be #rrggbb"); e.color = c.color.toLowerCase(); }
  if (c.lean_deg) { e.lean_deg = num(c.lean_deg, "lean_deg", { min: -45, max: 45 }); e.lean_dir_deg = num(c.lean_dir_deg ?? 0, "lean_dir_deg"); }
  if (c.pivot) { if (!Array.isArray(c.pivot) || c.pivot.length !== 3) fail("pivot must be [x, y, z] in mm"); e.pivot = c.pivot.map((v, i) => num(v, `pivot[${i}]`)); }
  if (c.segments != null) e.segments = Math.round(num(c.segments, "segments", { min: 1, max: 96 }));
  if (c.system != null) { if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{0,39}$/.test(String(c.system))) fail("system: a line or circuit name like CHW-F-01 or LV-A (letters, digits, - . _ /)"); e.system = String(c.system); }
  if (c.params != null) { if (typeof c.params !== "object" || Array.isArray(c.params) || Object.keys(c.params).length > 24) fail("params: up to 24 {name: number|string|boolean}");
    e.params = Object.fromEntries(Object.entries(c.params).map(([k, v]) => { if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) fail(`params name "${k}": letters, digits, _`); if (!["number", "string", "boolean"].includes(typeof v) || (typeof v === "number" && !Number.isFinite(v))) fail(`params.${k} must be a number, text or true/false`); return [k, typeof v === "string" ? v.slice(0, 80) : v]; })); }
  if (c.type_name != null) { const t = String(c.type_name).trim(); if (!t || t.length > 60) fail("type_name: 1 to 60 characters, e.g. Steel pipe DN200 (exported as the IFC type, COBie Type)"); e.type_name = t; }
  if (c.layer != null) { if (!LAYER_RE.test(c.layer)) fail("layer like C-ROAD or P-SEWER: discipline role code, hyphen, upper-case name (BS EN ISO 13567 style)"); e.layer = c.layer; }
  if (c.discipline != null) { if (!/^[ASMEPCLF]$/.test(c.discipline)) fail("discipline must be one role code: A architecture, S structure, M mechanical, E electrical, P public health, C civil, L landscape, F fire"); e.discipline = c.discipline; }
  if (c.model != null) { if (!m.data.models?.[c.model]) fail(`no model ${c.model}: add it first with named_model`); e.model = c.model; }
  let sol; try { sol = solidOf(e); } catch (err) { if (err.code === "unavailable") throw new CommandError(err.message, "unavailable"); fail(`bad geometry: ${err.message}`); } if (!(sol.volume > 1)) fail("the solid has no volume: check the outline/profile");
  const id = m.newId("M"); e.id = id; e.name = String(c.name || `${e.ifc_class.replace(/^Ifc/, "")} ${id}`); m.data.elements[id] = e;
  return { id, volume_m3: +(sol.volume / 1e9).toFixed(3), height_m: +((sol.zmax - sol.zmin) / 1000).toFixed(3) };
};
def("mass", "Add a free-form solid by extruding an outline: {outline:[[x,y],...], height, level?, base?, top_scale?, top_shift?:[dx,dy], twist_deg?, segments?, lean_deg?, lean_dir_deg?, pivot?:[x,y,z], ifc_class?, type_name?, material?, color?:#rrggbb, name?}", (m, c) => {
  const e = { kind: "mass", shape: "extrude", outline: poly(c.outline, "outline"), height: num(c.height, "height", { min: 10, max: 1e6 }) };
  if (Math.abs(polygonArea(e.outline)) < 100) fail("outline area is too small");
  if (c.holes != null) { if (!Array.isArray(c.holes)) fail("holes: a list of outlines"); const hs = c.holes.map((h, i) => poly(h, `holes[${i}]`)); hs.forEach((h, i) => { if (h.some((p) => !pointInPolygon(p, e.outline))) fail(`holes[${i}] must lie inside the outline`); }); if (hs.length) e.holes = hs; }
  if (c.top_scale != null) e.top_scale = num(c.top_scale, "top_scale", { min: 0.01, max: 10 });
  if (c.top_shift) e.top_shift = pt(c.top_shift, "top_shift");
  if (c.twist_deg) e.twist_deg = num(c.twist_deg, "twist_deg", { min: -720, max: 720 });
  return massCommon(m, c, e);
});
def("revolve", "Add a solid of revolution (dome, minaret, column, drum): {center:[x,y], profile:[[r,z],...] (closed back to the first point; r=0 on the axis), level?, base?, segments?, lean_deg?, lean_dir_deg?, pivot?, ifc_class?, material?, color?, name?}", (m, c) => {
  const prof = c.profile; if (!Array.isArray(prof) || prof.length < 3) fail("profile needs at least 3 [r, z] points");
  const e = { kind: "mass", shape: "revolve", center: pt(c.center, "center"), profile: prof.map((q, i) => { const [r, z] = pt(q, `profile[${i}]`); if (r < 0) fail("profile radius must be ≥ 0"); return [r, z]; }) };
  return massCommon(m, c, e);
});
def("mesh", "Add a closed body from {verts:[[x,y,z],...] mm, faces:[[i,j,k,...],...]}: terrain, roads draped on it, any shape that is not an extrusion. Takes the same fields as mass", (m, c) => {
  if (!Array.isArray(c.verts) || c.verts.length < 4 || !Array.isArray(c.faces) || c.faces.length < 4) fail("a mesh needs 4 or more verts and faces");
  const verts = c.verts.map((p, i) => { if (!Array.isArray(p) || p.length !== 3) fail(`verts[${i}] must be [x, y, z]`); return p.map((v) => num(v, `verts[${i}]`)); });
  return massCommon(m, c, { kind: "mass", shape: "mesh", verts, faces: c.faces.map((f) => { if (!Array.isArray(f)) fail("faces are lists of vertex numbers"); return f.slice(); }) });
});
/** The named model an element belongs to; a door or window without one of its own goes with its wall. */
export const modelOf = (data, e) => e.model || (e.host && data.elements[e.host]?.model) || undefined;
const MODEL_CODE = /^[A-Z0-9][A-Z0-9_-]{0,15}$/;
def("named_model", "Add, rename or delete a named model of the federation (existing architecture, site, underground services): {code, title?, status?, ids?: elements to put in it} or {code, delete: true}. Each one is switched on and off and exported on its own", (m, c) => {
  const code = String(c.code || "").toUpperCase(); if (!MODEL_CODE.test(code)) fail("code: 1 to 16 capital letters, digits, - or _, e.g. EX-ARC"); const all = (m.data.models ||= {});
  if (c.delete) { if (!all[code]) fail(`no model ${code}`); const used = m.elements.filter((e) => e.model === code); for (const e of used) m.data.elements[e.id] = Object.fromEntries(Object.entries(e).filter(([k]) => k !== "model")); delete all[code]; return { deleted: code, released: used.length }; }
  const ids = c.ids || []; if (!Array.isArray(ids)) fail("ids must be a list of element ids"); ids.forEach((id) => m.el(id));
  all[code] = { ...all[code], title: String(c.title ?? all[code]?.title ?? code).slice(0, 80), ...(c.status != null ? { status: String(c.status).slice(0, 120) } : {}) };
  for (const id of ids) m.data.elements[id] = { ...m.data.elements[id], model: code };
  return { model: code, moved: ids.length };
});
// ---------- free-form modelling: sweep, booleans, openings, arrays, families ----------
const GEOM_KEYS = ["shape", "outline", "height", "top_scale", "top_shift", "twist_deg", "segments", "lean_deg", "lean_dir_deg", "pivot", "center", "profile", "path", "closed", "min", "max", "at", "dir_deg", "width", "depth", "arch", "op", "a", "tools", "parts", "base", "sections", "segs", "w", "d", "normal", "offset", "verts", "faces", "holes"];
const geomOf = (e) => Object.fromEntries(GEOM_KEYS.filter((k) => e[k] !== undefined).map((k) => [k, clone(e[k])]));
const checkSpec = (sp) => { let sol; try { sol = specSolid(sp); } catch (e) { if (e.code === "unavailable") throw new CommandError(e.message, "unavailable"); fail(`bad geometry: ${e.message}`); } if (!(sol.volume > 1)) fail("the solid has no volume"); return sol; };
def("sweep", "Sweep a profile along a path: {profile:[[u,v],...] mm (CCW, in the plane across the path), path:[[x,y,z],...] mm, closed?, level?, base?, ifc_class?, type_name?, material?, color?, name?}. Cornices, mouldings, handrails, kerbs, pipes, ducts", (m, c) => {
  if (!Array.isArray(c.path) || c.path.length < 2) fail("path needs at least 2 [x, y, z] points"); const prof = poly(c.profile, "profile");
  const e = { kind: "mass", shape: "sweep", profile: prof, path: c.path.map((p, i) => { if (!Array.isArray(p) || p.length < 2) fail(`path[${i}] must be [x, y, z]`); return [num(p[0], "x"), num(p[1], "y"), num(p[2] ?? 0, "z")]; }), ...(c.closed ? { closed: true } : {}) };
  return massCommon(m, c, e);
});
def("boolean", "Combine solids with the geometry kernel: {base: id, tools: [id or geometry spec], op: difference|union|intersect, keep_tools?}. The base keeps its id and data", (m, c) => {
  const base = m.el(c.base); if (base.kind !== "mass") fail("base must be a mass/solid element (use opening for arches in masses)");
  const op = c.op || "difference"; if (!["difference", "union", "intersect"].includes(op)) fail("op must be difference, union or intersect");
  if (!Array.isArray(c.tools) || !c.tools.length) fail("give tools: element ids or geometry specs");
  const lvl = m.level(base.level).elevation; const tools = c.tools.map((t) => { if (typeof t === "string") { const te = m.el(t); if (te.kind !== "mass") fail(`${t} is not a solid`); return transformSpec(geomOf(te), { dz: m.level(te.level).elevation - lvl }); } return clone(t); });
  const next = { ...geomOf(base) }; for (const k of GEOM_KEYS) delete base[k];
  Object.assign(base, { shape: "csg", op, a: next, tools });
  checkSpec(base); if (!c.keep_tools) for (const t of c.tools) if (typeof t === "string") delete m.data.elements[t];
  const sol = solidOf(base); return { id: base.id, volume_m3: +(sol.volume / 1e9).toFixed(3) };
});
def("opening", "Cut an arched or square opening through a solid: {target, at:[x,y,z] mm (z from the target's level), dir_deg (wall direction), width, height, depth, arch: rect|semi|segmental|pointed|mughal}", (m, c) => {
  const t = m.el(c.target); if (t.kind !== "mass") fail("target must be a solid (mass/revolve/sweep); walls take doors and windows");
  const tool = { shape: "opening", at: [num(c.at?.[0], "at x"), num(c.at?.[1], "at y"), num(c.at?.[2] ?? 0, "at z")], dir_deg: num(c.dir_deg ?? 0, "dir_deg"), width: num(c.width, "width", { min: 10 }), height: num(c.height, "height", { min: 10 }), depth: num(c.depth, "depth", { min: 10 }), arch: ["rect", "semi", "segmental", "pointed", "mughal"].includes(c.arch || "semi") ? c.arch || "semi" : fail("arch must be rect, semi, segmental, pointed or mughal") };
  if (t.shape === "csg" && t.op === "difference") t.tools.push(tool); else { const g = geomOf(t); for (const k of GEOM_KEYS) delete t[k]; Object.assign(t, { shape: "csg", op: "difference", a: g, tools: [tool] }); }
  checkSpec(t); return { id: t.id, openings: t.tools.length };
});
def("array", "Copy a solid: {source, count, step:[dx,dy,dz] mm} or {source, polar:{center:[x,y], count, angle_deg?}}; returns the new ids", (m, c) => {
  const src = m.el(c.source); if (src.kind !== "mass") fail("array works on solids (mass, revolve, sweep, boolean, family instances)"); const ids = []; const g = geomOf(src);
  const mk = (tr, i) => { const id = m.newId("M"); m.data.elements[id] = { ...clone(src), ...transformSpec(g, tr), ...(tr.rot_deg && src.family ? { rot: (((src.rot || 0) + tr.rot_deg) % 360 + 360) % 360 } : {}), id, name: `${src.name} ${i + 1}`, ...(src.mark ? { mark: `${src.mark}.${i + 1}` } : {}) }; ids.push(id); };
  if (c.polar) { const n = Math.round(num(c.polar.count, "polar.count", { min: 2, max: 2000 })); const A = num(c.polar.angle_deg ?? 360, "angle_deg"); const [cx, cy] = pt(c.polar.center, "polar.center"); const stepA = A >= 360 ? A / n : A / (n - 1);
    for (let i = 1; i < n; i++) mk({ rot_deg: stepA * i, cx, cy }, i); }
  else { const n = Math.round(num(c.count, "count", { min: 2, max: 2000 })); const st = c.step; if (!Array.isArray(st) || st.length < 2) fail("step must be [dx, dy, dz] mm");
    for (let i = 1; i < n; i++) mk({ dx: st[0] * i, dy: st[1] * i, dz: (st[2] || 0) * i }, i); }
  return { ids, count: ids.length + 1 };
});
// ---------- ornament and fine detail: mouldings, lofts, eaves with brackets, pierced screens, stone inlay ----------
const PATTERNS = ["lattice", "grid", "star8", "hex", "rosette", "vine", "border", "solid", "script"];
const path3 = (v, name = "path") => { if (!Array.isArray(v) || v.length < 2) fail(`${name} needs at least 2 [x, y, z] points`); return v.map((p, i) => { if (!Array.isArray(p) || p.length < 2) fail(`${name}[${i}] must be [x, y, z]`); return [num(p[0], "x"), num(p[1], "y"), num(p[2] ?? 0, "z")]; }); };
const orn = (c, cls) => ({ ...c, ifc_class: c.ifc_class || cls, material: c.material ?? "Marble" });
def("profiles", "List the moulding profile library (classical and Mughal): {name?, height?: mm, projection?: multiplier}. Returns each profile's [u, v] points (u outward from the wall face, v up) ready for sweep or moulding", (m, c) => {
  const h = num(c.height ?? 300, "height", { min: 5, max: 5000 }), k = num(c.projection ?? 1, "projection", { min: 0.1, max: 5 });
  const names = c.name ? [String(c.name)] : PROFILE_NAMES; if (c.name && !PROFILE_NAMES.includes(c.name)) fail(`name must be one of ${PROFILE_NAMES.join(", ")}`);
  return { profiles: names.map((n) => ({ name: n, height: h, profile: mouldingProfile(n, h, k) })), eave: { chhajja: chhajjaProfile(), bracket: bracketProfile() }, patterns: PATTERNS };
}, true);
def("moulding", "Run a library or custom moulding along a path: {profile: name|[[u,v],...], path:[[x,y,z],...] (wall face line; for counter-clockwise building outlines the profile projects outward), height?: mm (300), projection?: ×, closed?, offset?:[du,dv] mm, level?, base?, material?, color?, ifc_class?, name?}. Architraves, cornices, plinths, string courses, dado rails, copings", (m, c) => {
  const h = num(c.height ?? 300, "height", { min: 5, max: 5000 }), k = num(c.projection ?? 1, "projection", { min: 0.1, max: 5 });
  let prof = typeof c.profile === "string" ? (PROFILE_NAMES.includes(c.profile) ? mouldingProfile(c.profile, h, k) : fail(`profile must be one of ${PROFILE_NAMES.join(", ")} or [[u, v], ...]`)) : poly(c.profile, "profile");
  if (c.offset) { const [du, dv] = pt(c.offset, "offset"); prof = prof.map(([u, v]) => [u + du, v + dv]); }
  const e = { kind: "mass", shape: "sweep", profile: prof, path: path3(c.path), ...(c.closed ? { closed: true } : {}) };
  return massCommon(m, orn({ name: `Moulding (${typeof c.profile === "string" ? c.profile : "custom"})`, ...c }, "IfcMember"), e);
});
def("loft", "Loft a solid through horizontal sections: {sections:[{z, outline:[[x,y],...]} | {z, radius, center?:[x,y], sides?}], level?, base?, material?, color?, ifc_class?, name?}. Every section needs the same point count (radius sections use sides, default 24). Balusters, finials, lotus bases, column capitals, kalash", (m, c) => {
  if (!Array.isArray(c.sections) || c.sections.length < 2 || c.sections.length > 200) fail("sections: 2 to 200 {z, outline} or {z, radius}");
  const sides = Math.round(num(c.sides ?? 24, "sides", { min: 3, max: 96 }));
  const secs = c.sections.map((q, i) => { const z = num(q?.z, `sections[${i}].z`);
    if (q.radius != null) { const r = num(q.radius, `sections[${i}].radius`, { min: 0.5 }); const [cx, cy] = q.center ? pt(q.center, "center") : [0, 0]; return { z, outline: Array.from({ length: sides }, (_, j) => [Math.round((cx + r * Math.cos((2 * Math.PI * j) / sides)) * 10) / 10, Math.round((cy + r * Math.sin((2 * Math.PI * j) / sides)) * 10) / 10]) }; }
    return { z, outline: poly(q.outline, `sections[${i}].outline`) }; });
  if (secs.some((q) => q.outline.length !== secs[0].outline.length)) fail("every section needs the same number of points");
  for (let i = 1; i < secs.length; i++) if (!(secs[i].z > secs[i - 1].z)) fail("section z must increase");
  return massCommon(m, orn({ name: "Loft", ...c }, "IfcMember"), { kind: "mass", shape: "loft", sections: secs });
});
def("eave", "Sloping stone eave (chhajja) with carved brackets along a wall: {path:[[x,y,z],...] (wall face at the eave top; counter-clockwise outlines project outward), closed?, depth?: 900, thickness?: 150, slope_deg?: 18, drip?: 60, brackets?: {spacing: 1500, projection?, height?, width?: 200} | false, slab?: false for corbels only (balconies), level?, material?, color?, name?}. Returns the eave and bracket ids", (m, c) => {
  const D = num(c.depth ?? 900, "depth", { min: 100, max: 5000 }), t = num(c.thickness ?? 150, "thickness", { min: 30, max: 1000 }), sl = num(c.slope_deg ?? 18, "slope_deg", { min: 0, max: 45 }), dr = num(c.drip ?? 60, "drip", { min: 0, max: 500 });
  const path = path3(c.path); const name = c.name || "Chhajja";
  const slab = c.slab !== false; const eave = slab ? massCommon(m, orn({ ...c, name }, "IfcCovering"), { kind: "mass", shape: "sweep", profile: chhajjaProfile(D, t, sl, dr), path, ...(c.closed ? { closed: true } : {}) }) : null;
  if (!slab && c.brackets === false) fail("slab:false needs brackets (corbels only)");
  const out = { id: eave?.id ?? null, eave: eave?.id ?? null, brackets: null, bracket_count: 0 };
  if (c.brackets !== false) { const b = c.brackets || {}; const sp = num(b.spacing ?? 1500, "brackets.spacing", { min: 300 }); const bp = num(b.projection ?? D * 0.72, "brackets.projection", { min: 50 }), bh = num(b.height ?? D, "brackets.height", { min: 50 }), bw = num(b.width ?? 200, "brackets.width", { min: 30, max: 1000 });
    const prof = bracketProfile(bp, bh).map(([u, v]) => [u, v - (slab ? t * 0.4 : 0)]); const parts = []; const pts = c.closed ? [...path, path[0]] : path;
    for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], q = pts[i + 1]; const L = Math.hypot(q[0] - a[0], q[1] - a[1]); if (L < sp * 0.5) continue; const n = Math.max(1, Math.floor(L / sp)); const d = [(q[0] - a[0]) / L, (q[1] - a[1]) / L];
      for (let j = 0; j < n; j++) { const s = (L / n) * (j + 0.5); const z = a[2] + (q[2] - a[2]) * (s / L); parts.push({ shape: "sweep", profile: prof, path: [[a[0] + d[0] * (s - bw / 2), a[1] + d[1] * (s - bw / 2), z], [a[0] + d[0] * (s + bw / 2), a[1] + d[1] * (s + bw / 2), z]] }); } }
    if (parts.length) { if (parts.length > 2000) fail("too many brackets: raise brackets.spacing"); const r = massCommon(m, orn({ ...c, name: `${name} brackets`, ifc_class: "IfcMember" }, "IfcMember"), { kind: "mass", shape: "group", parts }); out.brackets = r.id; out.bracket_count = parts.length; if (!slab) out.id = r.id; } }
  return out;
});
const panelArgs = (c) => { const at = c.at; if (!Array.isArray(at) || at.length < 2) fail("at: [x, y, z] mm, the bottom-left corner of the panel on the wall face");
  return { at: [num(at[0], "at x"), num(at[1], "at y"), num(at[2] ?? 0, "at z")], dir: num(c.dir_deg ?? 0, "dir_deg"), W: num(c.width, "width", { min: 100, max: 50000 }), H: num(c.height, "height", { min: 100, max: 50000 }), pattern: PATTERNS.includes(c.pattern) ? c.pattern : fail(`pattern must be one of ${PATTERNS.join(", ")}`), cell: num(c.cell ?? 200, "cell", { min: 40, max: 5000 }) }; };
const outward = (dir) => { const a = (dir * Math.PI) / 180; return [Math.sin(a), -Math.cos(a), 0]; };
def("jali", "Pierced stone screen in a wall opening: {at:[x,y,z] bottom-left on the wall plane, dir_deg (along the wall, the screen's outward face is to the right), width, height, pattern: lattice|grid|star8|hex|rosette|vine|border, cell?: 200, bar?: 40, depth?: 60, frame?: 120, level?, material?, color?, name?}", (m, c) => {
  const P = panelArgs(c); const bar = num(c.bar ?? 40, "bar", { min: 5, max: 500 }), dep = num(c.depth ?? 60, "depth", { min: 5, max: 1000 }), fr = num(c.frame ?? 120, "frame", { min: 0, max: 2000 });
  const ins = fr > 0 ? fr / 2 : bar / 2; if (P.W <= 2 * ins + bar || P.H <= 2 * ins + bar) fail("panel too small for its frame"); // bars end inside the frame
  const segs = patternSegments(P.pattern, P.W - 2 * ins, P.H - 2 * ins, P.cell).map((g) => g.map(([a, b]) => [a + ins, b + ins])); if (segs.length > 4000) fail("pattern too fine for this panel: raise cell");
  const W = (s, t) => panelToWorld(P.at, P.dir, s, t); const all = segs.map(([a, b]) => [W(...a), W(...b)]);
  if (fr > 0) { const h = fr / 2; for (const [a, b] of [[[0, h], [P.W, h]], [[0, P.H - h], [P.W, P.H - h]], [[h, 0], [h, P.H]], [[P.W - h, 0], [P.W - h, P.H]]]) all.push([W(...a), W(...b)]); }
  const e = { kind: "mass", shape: "group", parts: [{ shape: "bars", segs: segs.map(([a, b]) => [W(...a), W(...b)]), w: bar, d: dep, normal: outward(P.dir) }, ...(fr > 0 ? [{ shape: "bars", segs: all.slice(segs.length), w: fr, d: dep * 1.4, normal: outward(P.dir) }] : [])] };
  const r = massCommon(m, orn({ name: `Jali (${P.pattern})`, ...c }, "IfcPlate"), e); return { ...r, bars: segs.length };
});
def("inlay", "Stone inlay (pietra dura / parchin kari) set into a wall face: {at:[x,y,z] bottom-left on the wall face, dir_deg (along the wall; the face looks to the right), width, height, pattern: lattice|grid|star8|hex|rosette|vine|border|solid|script (stylised lettering, represented), cell?: 200, line?: 30, proud?: 3, color?: '#7a1f1f', material?: 'Jasper inlay', level?, name?}. Thin coloured strips standing 'proud' mm off the face so they render and schedule", (m, c) => {
  const P = panelArgs(c); const line = num(c.line ?? 30, "line", { min: 2, max: 500 }), pr = num(c.proud ?? 3, "proud", { min: 0.5, max: 50 });
  const segs = patternSegments(P.pattern, P.W, P.H, P.cell); if (segs.length > 4000) fail("pattern too fine for this panel: raise cell");
  const W = (s, t) => panelToWorld(P.at, P.dir, s, t);
  const e = { kind: "mass", shape: "bars", segs: segs.map(([a, b]) => [W(...a), W(...b)]), w: line, d: pr, normal: outward(P.dir), offset: pr / 2 };
  const r = massCommon(m, { name: `Inlay (${P.pattern})`, color: "#7a1f1f", material: "Jasper inlay", ...c, ifc_class: c.ifc_class || "IfcCovering" }, e); return { ...r, strips: segs.length };
});
const LAYER_RE = /^[ASMEPCLF]-[A-Z0-9][A-Z0-9-]{1,40}$/;
const MEDIA = ["power", "data", "chw", "hhw", "cw", "fire", "fuel", "air", "drain", "process"];
def("connect", "Connect two elements in a system (for single-line diagrams and schematics): {from: id, to: id, medium: power|data|chw|hhw|cw|fire|fuel|air|drain|process, rating?: '2500 kVA', label?}", (m, c) => {
  const a = m.el(c.from), b = m.el(c.to); if (a.id === b.id) fail("from and to must be different elements"); if (!MEDIA.includes(c.medium)) fail(`medium must be one of ${MEDIA.join(", ")}`);
  const list = (m.data.connections ||= []); if (list.some((k) => k.from === a.id && k.to === b.id && k.medium === c.medium)) fail("already connected");
  const k = { id: `K${list.length + 1}`, from: a.id, to: b.id, medium: c.medium, ...(c.rating ? { rating: String(c.rating).slice(0, 40) } : {}), ...(c.label ? { label: String(c.label).slice(0, 60) } : {}) }; list.push(k); return { id: k.id };
});
def("grid", "Add a structural grid line: {name: '1' | 'A', start:[x,y], end:[x,y], zone?: code}. Drafted plans draw it with bubbles and dimension chains", (m, c) => {
  const name = String(c.name || "").trim(); if (!/^[A-Z0-9][A-Z0-9.'-]{0,5}$/i.test(name)) fail("name: a grid label such as 1, 12 or A");
  const a = pt(c.start, "start"), b = pt(c.end, "end"); if (dist(a, b) < 1000) fail("a grid line must be at least 1 m long");
  const zone = c.zone ? String(c.zone).toUpperCase() : null; const list = (m.data.grids ||= []);
  const i = list.findIndex((g) => g.name === name && (g.zone || null) === zone); const g = { name, a, b, ...(zone ? { zone } : {}) };
  if (i >= 0) list[i] = g; else list.push(g); return { grid: name };
});
def("zone", "Name a zone (a data hall, a plant yard): {name, code: 1-3 letters/digits used as the ISO 19650 volume code, outline: [[x,y],...] mm, parent?: code of the zone this one is a part of (a sheet split; it shares the parent's grids)} or {code, delete: true}. Drawing packs add zone-cropped sheets", (m, c) => {
  const code = String(c.code || "").toUpperCase(); if (!/^[A-Z0-9]{1,3}$/.test(code)) fail("code: 1 to 3 letters or digits, e.g. HA for Hall A");
  const list = (m.data.zones ||= []); const i = list.findIndex((z) => z.code === code);
  if (c.delete) { if (i < 0) fail(`no zone ${code}`); list.splice(i, 1); return { deleted: code }; }
  if (!Array.isArray(c.outline) || c.outline.length < 3 || c.outline.some((p) => !Array.isArray(p) || !p.slice(0, 2).every(Number.isFinite))) fail("outline: three or more [x, y] points in mm");
  const parent = c.parent ? String(c.parent).toUpperCase() : null; if (parent && !list.some((x) => x.code === parent)) fail(`parent: no zone ${parent}`);
  const z = { code, name: String(c.name || code).slice(0, 60), outline: c.outline.map((p) => [+p[0], +p[1]]), ...(parent ? { parent } : {}) }; if (i >= 0) list[i] = z; else list.push(z); return { code };
});
def("family", "Define a reusable family (like a Revit family): {name, ifc_class?, uniclass?:{code,title}, description?, parameters?:{...}, psets?:{Pset_X:{...}}, parts:[geometry specs, origin at 0,0,0]}", (m, c) => {
  const name = String(c.name || fail("a family needs a name")).slice(0, 80); if (!Array.isArray(c.parts) || !c.parts.length) fail("parts: one or more geometry specs (box, extrude, revolve, sweep, opening, csg)");
  const cls = c.ifc_class || "IfcBuildingElementProxy"; if (!MASS_CLASSES.includes(cls)) fail(`ifc_class must be one of ${MASS_CLASSES.join(", ")}`);
  if (c.uniclass && !/^[A-Z][A-Za-z]_\d{2}(_\d{2}){0,3}$/.test(c.uniclass.code || "")) fail("uniclass.code like Pr_40_50_29, Ss_25_10 or EF_30_10");
  checkSpec({ shape: "group", parts: c.parts });
  if (c.discipline != null && !/^[ASMEPCLF]$/.test(c.discipline)) fail("discipline must be one role code: A, S, M, E, P, C, L or F"); if (c.layer != null && !LAYER_RE.test(c.layer)) fail("layer like C-ROAD or P-SEWER (role code, hyphen, upper-case name)");
  (m.data.families ||= {})[name] = { name, ifc_class: cls, ...(c.uniclass ? { uniclass: { code: c.uniclass.code, title: String(c.uniclass.title || "") } } : {}), description: String(c.description || ""), parameters: clone(c.parameters || {}), psets: clone(c.psets || {}), parts: clone(c.parts), ...(c.material ? { material: String(c.material) } : {}), ...(c.color ? { color: c.color } : {}), ...(c.discipline ? { discipline: c.discipline } : {}), ...(c.layer ? { layer: c.layer } : {}) };
  return { family: name, parts: c.parts.length };
});
def("place", "Place a family instance: {family, at:[x,y,z?] mm, rotation_deg?, level?, name?, mark?}", (m, c) => {
  const fam = m.data.families?.[c.family] || fail(`no family ${c.family}. Families: ${Object.keys(m.data.families || {}).join(", ") || "none"}`, "no_such_element");
  const [x, y] = pt([c.at?.[0], c.at?.[1]], "at"); const z = num(c.at?.[2] ?? 0, "z"); const rot = num(c.rotation_deg ?? 0, "rotation_deg");
  const parts = fam.parts.map((p) => transformSpec(transformSpec(p, { rot_deg: rot }), { dx: x, dy: y, dz: z }));
  const e = { kind: "mass", shape: "group", parts, family: fam.name, at: [x, y, z], ...(rot ? { rot } : {}), ...(fam.uniclass ? { uniclass: fam.uniclass } : {}), ...(c.mark ? { mark: String(c.mark) } : {}) };
  const r = massCommon(m, { ...c, ifc_class: fam.ifc_class, material: c.material ?? fam.material, color: c.color ?? fam.color, discipline: c.discipline ?? fam.discipline, layer: c.layer ?? fam.layer, name: c.name || `${fam.name}` }, e);
  return { ...r, family: fam.name };
});
export function centroid(p) { let x = 0, y = 0; p.forEach((q) => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; }
// ---------- structure, stairs, pitched roofs: ordinary solids with the right IFC class, so drawings, clash, quantities and IFC export all see them ----------
const rot2 = (p, deg, c = [0, 0]) => { const a = (deg * Math.PI) / 180, s = Math.sin(a), k = Math.cos(a), x = p[0] - c[0], y = p[1] - c[1]; return [Math.round((c[0] + x * k - y * s) * 1000) / 1000, Math.round((c[1] + x * s + y * k) * 1000) / 1000]; };
const storeyHeight = (m, levelId) => { const up = m.levelAbove(levelId); return up ? up.elevation - m.level(levelId).elevation : 3000; };
const nextClassMark = (m, cls, prefix) => { let n = 0; for (const e of m.elements) if (e.ifc_class === cls && e.mark?.startsWith(prefix)) n = Math.max(n, parseInt(e.mark.slice(prefix.length)) || 0); return `${prefix}${String(n + 1).padStart(2, "0")}`; };
def("column", "Add a structural column: {at:[x,y], width?: 300, depth?: width, diameter? (round column), height?: to the level above, level?, base?, rotation_deg?, material?: Concrete, mark?, name?}", (m, c) => {
  const at = pt(c.at, "at"); const level = m.level(c.level || m.defaultLevel()).id; const H = num(c.height ?? storeyHeight(m, level), "height", { min: 100, max: 1e5 });
  let outline, size;
  if (c.diameter != null) { const r = num(c.diameter, "diameter", { min: 50, max: 5000 }) / 2; outline = Array.from({ length: 24 }, (_, i) => [Math.round((at[0] + r * Math.cos((Math.PI * i) / 12)) * 10) / 10, Math.round((at[1] + r * Math.sin((Math.PI * i) / 12)) * 10) / 10]); size = `Ø${r * 2}`; }
  else { const w = num(c.width ?? 300, "width", { min: 50, max: 5000 }), d = num(c.depth ?? w, "depth", { min: 50, max: 5000 }), rot = num(c.rotation_deg ?? 0, "rotation_deg");
    outline = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map((p) => rot2([at[0] + p[0], at[1] + p[1]], rot, at)); size = `${w}x${d}`; }
  const material = c.material ?? "Concrete"; const mark = String(c.mark || nextClassMark(m, "IfcColumn", "C"));
  const r = massCommon(m, { discipline: "S", ...c, level, ifc_class: "IfcColumn", material, type_name: c.type_name || `${material} column ${size}`, name: c.name || `Column ${mark}` }, { kind: "mass", shape: "extrude", outline, height: H, mark });
  return { ...r, mark, size };
});
def("beam", "Add a structural beam between two points: {start:[x,y], end:[x,y], width?: 230, depth?: 450, top?: mm above the level to the top of the beam (default: the level above), level?, material?: Concrete, mark?, name?}", (m, c) => {
  const a = pt(c.start, "start"), b = pt(c.end, "end"); if (dist(a, b) < 100) fail("a beam must be at least 100 mm long");
  const level = m.level(c.level || m.defaultLevel()).id; const w = num(c.width ?? 230, "width", { min: 30, max: 3000 }), d = num(c.depth ?? 450, "depth", { min: 30, max: 5000 });
  const top = num(c.top ?? storeyHeight(m, level), "top"); const material = c.material ?? "Concrete"; const mark = String(c.mark || nextClassMark(m, "IfcBeam", "B"));
  const r = massCommon(m, { discipline: "S", ...c, level, ifc_class: "IfcBeam", material, type_name: c.type_name || `${material} beam ${w}x${d}`, name: c.name || `Beam ${mark}` },
    { kind: "mass", shape: "sweep", profile: [[-w / 2, -d], [w / 2, -d], [w / 2, 0], [-w / 2, 0]], path: [[a[0], a[1], top], [b[0], b[1], top]], mark });
  return { ...r, mark, length_m: +(dist(a, b) / 1000).toFixed(3) };
});
def("stair", "Add a straight stair flight: {start:[x,y] (centre of the first riser), dir_deg?: 0 (direction of travel, anticlockwise from +x), width?: 1000, rise?: to the level above, risers?: from a 170 mm riser, going?: 270, level?, material?: Concrete, name?}. Returns the riser and going so they can be checked against the code", (m, c) => {
  const s = pt(c.start, "start"); const level = m.level(c.level || m.defaultLevel()).id; const rise = num(c.rise ?? storeyHeight(m, level), "rise", { min: 150, max: 12000 });
  const n = Math.round(num(c.risers ?? Math.max(2, Math.round(rise / 170)), "risers", { min: 2, max: 60 })); const r = rise / n;
  const g = num(c.going ?? 270, "going", { min: 150, max: 600 }), w = num(c.width ?? 1000, "width", { min: 500, max: 6000 }), dir = num(c.dir_deg ?? 0, "dir_deg");
  const parts = []; for (let i = 0; i < n; i++) { const z0 = Math.max(0, i * r - 150); // each step is a block down to a 150 mm waist
    parts.push({ shape: "extrude", outline: [[i * g, -w / 2], [(i + 1) * g, -w / 2], [(i + 1) * g, w / 2], [i * g, w / 2]].map((p) => rot2([s[0] + p[0], s[1] + p[1]], dir, s)), base: Math.round(z0 * 100) / 100, height: Math.round(((i + 1) * r - z0) * 100) / 100 }); }
  const material = c.material ?? "Concrete";
  const res = massCommon(m, { ...c, level, ifc_class: "IfcStair", material, type_name: c.type_name || `${material} stair ${w} wide`, name: c.name || "Stair", params: { riser: +r.toFixed(1), going: g, width: w, ...(c.params || {}) } }, { kind: "mass", shape: "group", parts });
  return { ...res, risers: n, riser_mm: +r.toFixed(1), going_mm: g, run_m: +((n * g) / 1000).toFixed(3) };
});
def("pitched_roof", "Add a pitched roof over the walls or a boundary: {shape?: gable|mono, pitch_deg?: 30, overhang?: 400, thickness?: 150, ridge?: long|short (which way the ridge runs), gables?: true (fill the gable ends with wall), gable_thickness?: 230, level? (default: the top level), boundary? | walls_level?, material?: Tile, name?}. The roof covers the bounding rectangle of the outline", (m, c) => {
  const level = m.level(c.level || m.data.levels[m.data.levels.length - 1].id).id; const shape = c.shape || "gable"; if (!["gable", "mono"].includes(shape)) fail("shape must be gable or mono");
  const below = m.data.levels.filter((l) => l.elevation < m.level(level).elevation).pop();
  const boundary = c.boundary ? poly(c.boundary, "boundary") : m.outerOutline(c.walls_level || below?.id || level) || fail("no closed wall outline to roof over: give boundary");
  const p = num(c.pitch_deg ?? 30, "pitch_deg", { min: 2, max: 70 }), o = num(c.overhang ?? 400, "overhang", { min: 0, max: 3000 }), t = num(c.thickness ?? 150, "thickness", { min: 20, max: 1000 });
  let ax = [1, 0], best = 0; for (let i = 0; i < boundary.length; i++) { const q = sub(boundary[(i + 1) % boundary.length], boundary[i]); const l = Math.hypot(q[0], q[1]); if (l > best) { best = l; ax = [q[0] / l, q[1] / l]; } } // the longest edge sets the axes
  const ext = (d) => { const v = boundary.map((q) => q[0] * d[0] + q[1] * d[1]); return [Math.min(...v), Math.max(...v)]; };
  let dA = ax, dB = [-ax[1], ax[0]]; let [a0, a1] = ext(dA), [b0, b1] = ext(dB);
  if ((c.ridge || "long") === "short" ? a1 - a0 > b1 - b0 : a1 - a0 < b1 - b0) { [dA, dB] = [dB, [-dA[0], -dA[1]]]; [a0, a1] = ext(dA); [b0, b1] = ext(dB); } // dA runs along the ridge
  if (c.ridge != null && !["long", "short"].includes(c.ridge)) fail("ridge must be long or short");
  const L = a1 - a0, W = b1 - b0, cb = (b0 + b1) / 2; const tan = Math.tan((p * Math.PI) / 180), tv = t / Math.cos((p * Math.PI) / 180), half = W / 2, sp = half + o;
  const world = (sa, sb, z) => [Math.round((dA[0] * sa + dB[0] * sb) * 100) / 100, Math.round((dA[1] * sa + dB[1] * sb) * 100) / 100, z];
  // sweep frame: u is to the right of travel (= -dB when travelling along dA), v is up
  const under = shape === "gable" ? (u) => (half - Math.abs(u)) * tan : (u) => (half - u) * tan; const rise = shape === "gable" ? half * tan : W * tan;
  const profile = shape === "gable" ? [[-sp, under(sp)], [0, under(0)], [sp, under(sp)], [sp, under(sp) + tv], [0, under(0) + tv], [-sp, under(sp) + tv]] : [[-sp, under(-sp)], [sp, under(sp)], [sp, under(sp) + tv], [-sp, under(-sp) + tv]];
  const material = c.material ?? "Tile";
  const roof = massCommon(m, { ...c, level, base: c.base ?? 0, ifc_class: "IfcRoof", material, type_name: c.type_name || `${shape === "gable" ? "Gable" : "Mono-pitch"} roof ${p}°`, name: c.name || `${shape === "gable" ? "Gable" : "Mono-pitch"} roof` },
    { kind: "mass", shape: "sweep", profile, path: [world(a0 - o, cb, 0), world(a1 + o, cb, 0)] });
  const gables = [];
  if (c.gables !== false) { const gt = num(c.gable_thickness ?? 230, "gable_thickness", { min: 50, max: 1000 }); const tri = shape === "gable" ? [[-half, 0], [half, 0], [0, rise]] : [[-half, 0], [half, 0], [-half, rise]];
    for (const [s0, s1] of [[a0 - gt / 2, a0 + gt / 2], [a1 - gt / 2, a1 + gt / 2]]) gables.push(massCommon(m, { level, base: c.base ?? 0, ifc_class: "IfcWall", material: "Brick", discipline: "A", type_name: `Gable wall ${gt}`, name: "Gable wall" }, { kind: "mass", shape: "sweep", profile: tri, path: [world(s0, cb, 0), world(s1, cb, 0)] }).id); }
  return { id: roof.id, shape, pitch_deg: p, rise_m: +(rise / 1000).toFixed(3), plan_m: [+(L / 1000).toFixed(3), +(W / 1000).toFixed(3)], volume_m3: roof.volume_m3, gables };
});
// ---------- copy and rotate ----------
const PREFIX = { wall: "W", floor: "F", roof: "R", room: "S", mass: "M", door: "D", window: "N" };
def("copy", "Copy elements: {ids:[...], by:[dx,dy] mm, count?: 1 (copies, each a further step of by), dz?: mm (solids only), to_level?: id (put the copies on another level)}. A wall takes its doors and windows; returns the new ids", (m, c) => {
  const d = pt(c.by ?? [0, 0], "by"); const n = Math.round(num(c.count ?? 1, "count", { min: 1, max: 500 })); const dz = num(c.dz ?? 0, "dz"); const toLevel = c.to_level != null ? m.level(c.to_level).id : null;
  if (!d[0] && !d[1] && !dz && !toLevel) fail("give by:[dx,dy], dz or to_level: the copy would sit on the original");
  const ids = c.ids || (c.id ? [c.id] : []); if (!ids.length) fail("give ids: the elements to copy"); const out = [];
  for (const id of ids) { const e = m.el(id); if (e.host) fail(`${id} is a ${e.kind}: copy its wall, or add a ${e.kind}`);
    for (let i = 1; i <= n; i++) { const by = [d[0] * i, d[1] * i]; const nid = m.newId(PREFIX[e.kind] || "M"); const x = clone(e); x.id = nid; if (toLevel) x.level = toLevel;
      if (e.kind === "wall") { x.a = add(e.a, by); x.b = add(e.b, by); x.name = `${e.type} ${nid}`;
        for (const h of m.hosted(id)) { const hid = m.newId(PREFIX[h.kind]); const mark = m.nextMark(h.kind); m.data.elements[hid] = { ...clone(h), id: hid, host: nid, level: x.level, mark, name: `${h.type} ${mark}` }; out.push(hid); } }
      else if (e.boundary) { x.boundary = e.boundary.map((q) => add(q, by)); if (e.at) x.at = add(e.at, by);
        if (e.kind === "room") { x.number = String(m.elements.filter((r) => r.kind === "room").length + 1); } else x.name = `${e.type} ${nid}`; }
      else if (e.kind === "mass") { Object.assign(x, transformSpec(geomOf(e), { dx: by[0], dy: by[1], dz: dz * i })); if (e.mark) x.mark = e.ifc_class === "IfcColumn" || e.ifc_class === "IfcBeam" ? nextClassMark(m, e.ifc_class, e.mark.replace(/\d+$/, "")) : `${e.mark}.${i}`;
        if (e.mark && e.name === `${e.ifc_class === "IfcColumn" ? "Column" : "Beam"} ${e.mark}`) x.name = `${e.ifc_class === "IfcColumn" ? "Column" : "Beam"} ${x.mark}`; }
      else fail(`${id} (${e.kind}) cannot be copied`);
      m.data.elements[nid] = x; out.push(nid); } }
  return { ids: out, copies: n };
});
def("rotate", "Rotate elements in plan: {ids:[...], angle_deg (anticlockwise), center?:[x,y] (default: the middle of the selection)}. Doors and windows turn with their wall", (m, c) => {
  const ang = num(c.angle_deg, "angle_deg", { min: -360, max: 360 }); const ids = c.ids || (c.id ? [c.id] : []); if (!ids.length) fail("give ids: the elements to rotate");
  const els = ids.map((id) => m.el(id)); for (const e of els) if (e.host) fail(`${e.id} is a ${e.kind}: rotate its wall`);
  const ptsOf = (e) => e.kind === "wall" ? [e.a, e.b] : e.boundary ? e.boundary : (() => { const s = solidOf(e); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const v of s.verts) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); } return [[x0, y0], [x1, y1]]; })();
  let ctr; if (c.center) ctr = pt(c.center, "center"); else { const all = els.flatMap(ptsOf); const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]); ctr = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; }
  for (const e of els) {
    if (e.kind === "wall") { e.a = rot2(e.a, ang, ctr); e.b = rot2(e.b, ang, ctr); }
    else if (e.boundary) { e.boundary = e.boundary.map((q) => rot2(q, ang, ctr)); if (e.at) e.at = rot2(e.at, ang, ctr); }
    else if (e.kind === "mass") { Object.assign(e, transformSpec(geomOf(e), { rot_deg: ang, cx: ctr[0], cy: ctr[1] })); if (e.family) e.rot = ((((e.rot || 0) + ang) % 360) + 360) % 360; }
    else fail(`${e.id} (${e.kind}) cannot be rotated`);
  }
  return { rotated: ids, center: ctr };
});
def("delete", "Delete elements: {ids:[...]} (a wall takes its doors and windows)", (m, c) => {
  const ids = c.ids || [c.id]; const gone = [];
  for (const id of ids) { m.el(id); for (const h of m.hosted(id)) { delete m.data.elements[h.id]; gone.push(h.id); } delete m.data.elements[id]; gone.push(id); }
  return { deleted: gone };
});
def("move", "Move elements: {ids:[...], by:[dx,dy]} (doors and windows slide along their wall)", (m, c) => {
  const d = pt(c.by, "by"); const ids = c.ids || [c.id];
  for (const id of ids) {
    const e = m.el(id);
    if (e.kind === "wall") { e.a = add(e.a, d); e.b = add(e.b, d); for (const h of m.hosted(id)) m.checkOpeningFits(e, h, h.id); }
    else if (e.boundary) { e.boundary = e.boundary.map((p) => add(p, d)); if (e.at) e.at = add(e.at, d); }
    else if (e.kind === "mass") Object.assign(e, transformSpec(geomOf(e), { dx: d[0], dy: d[1] }));
    else if (e.host) { const w = m.el(e.host); const dir = norm(sub(w.b, w.a)); e.offset += d[0] * dir[0] + d[1] * dir[1]; m.checkOpeningFits(w, e, e.id); }
  }
  return { moved: ids };
});
def("set", "Change fields: {id, type?, name?, height?, offset?, sill?, mark?, level?}; doors also hinge (start|end), side (left|right); rooms also floor_finish, skirting, wall_finish, dado, ceiling_finish, ceiling_height (mm), ceiling_grid ('600x600'), remarks", (m, c) => {
  const e = m.el(c.id); const FIN = ["floor_finish", "skirting", "wall_finish", "dado", "ceiling_finish", "ceiling_height", "ceiling_grid", "remarks"]; // room finishes (finishes schedule, RCP)
  const allowed = ["type", "name", "height", "offset", "sill", "mark", "number", "level", "material", "color", ...(e.kind === "room" ? FIN : []), ...(e.kind === "door" ? ["hinge", "side"] : [])];
  if (e.kind === "door") doorHand(c);
  if (c.ceiling_height != null) num(c.ceiling_height, "ceiling_height", { min: 1000, max: 30000 }); for (const k of FIN) if (c[k] != null && k !== "ceiling_height") c[k] = String(c[k]).replace(/[\u0000-\u001f]/g, " ").slice(0, 80);
  for (const k of Object.keys(c)) if (!["cmd", "id"].includes(k) && !allowed.includes(k)) fail(`cannot set ${k}`);
  if (c.type) m.type(e.kind === "room" ? fail("rooms have no type") : e.kind, c.type);
  if (c.level) c.level = m.level(c.level).id;
  Object.assign(e, Object.fromEntries(allowed.filter((k) => c[k] !== undefined).map((k) => [k, ["height", "offset", "sill", "ceiling_height"].includes(k) ? num(c[k], k) : c[k]])));
  if (e.host) m.checkOpeningFits(m.el(e.host), e, e.id);
  if (e.kind === "wall") for (const h of m.hosted(e.id)) m.checkOpeningFits(e, h, h.id);
  return { id: e.id };
});
def("type", "Add or edit a type: {kind: wall|door|window|floor|roof, name, ...fields}", (m, c) => {
  const kinds = Object.keys(m.data.types); if (!kinds.includes(c.kind)) fail(`kind must be one of ${kinds.join(", ")}`);
  const { cmd, kind, name, ...fields } = c; if (!name) fail("name is required");
  const t = (m.data.types[kind][name] ||= {});
  for (const [k, v] of Object.entries(fields)) t[k] = typeof v === "number" ? num(v, k, { min: 0 }) : v;
  if (kind === "wall" && !(t.thickness > 0)) fail("a wall type needs a thickness");
  if ((kind === "door" || kind === "window") && !(t.width > 0 && t.height > 0)) fail("needs width and height");
  return { kind, name };
});

// read-only
def("list_commands", "List commands and their arguments", () => ({ commands: Object.values(C).map((x) => ({ name: x.name, help: x.help, writes: !x.read })) }), true);
def("inspect", "Summary of the model", (m) => {
  const count = {}; m.elements.forEach((e) => (count[e.kind] = (count[e.kind] || 0) + 1));
  return { name: m.data.name, levels: m.data.levels, counts: count, types: Object.fromEntries(Object.entries(m.data.types).map(([k, v]) => [k, Object.keys(v)])) };
}, true);
def("query", "Find elements: {kind?, level?, type?}", (m, c) => ({
  elements: m.elements.filter((e) => (!c.kind || e.kind === c.kind) && (!c.level || e.level === m.level(c.level).id) && (!c.type || e.type === c.type)),
}), true);
def("schedule", "A schedule: {kind: wall|door|window|room|floor|roof|column|beam|stair}", (m, c) => ({ rows: schedule(m, c.kind || "wall") }), true);

export function schedule(m, kind) { return m.indexed(() => scheduleRows(m, kind)); }
function scheduleRows(m, kind) {
  const lv = (id) => m.level(id).name;
  if (kind === "wall") return m.elements.filter((e) => e.kind === "wall").map((w) => {
    const t = m.type("wall", w.type), L = m.wallLength(w), H = m.wallHeight(w);
    const openings = m.hosted(w.id).reduce((s, o) => { const sp = m.openingSpan(o); return s + (sp.width * sp.height) / 1e6; }, 0);
    return { id: w.id, type: w.type, level: lv(w.level), length_m: +(L / 1000).toFixed(3), height_m: +(H / 1000).toFixed(3), thickness_mm: t.thickness, net_area_m2: +((L * H) / 1e6 - openings).toFixed(2), volume_m3: +(((L * H) / 1e6 - openings) * t.thickness / 1000).toFixed(3) };
  });
  if (kind === "door" || kind === "window") return m.elements.filter((e) => e.kind === kind).sort((a, b) => a.mark.localeCompare(b.mark)).map((o) => {
    const s = m.openingSpan(o); const t = m.type(kind, o.type);
    return { mark: o.mark, type: o.type, level: lv(o.level), wall: o.host, width_mm: s.width, height_mm: s.height, ...(kind === "window" ? { sill_mm: s.sill } : { fire_rating: t.fireRating }) };
  });
  if (kind === "room") return m.elements.filter((e) => e.kind === "room").sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map((r) => ({ number: r.number, name: r.name, level: lv(r.level), area_m2: +m.roomArea(r).toFixed(2), perimeter_m: +(polygonPerimeter(r.boundary) / 1000).toFixed(2) }));
  if (kind === "floor" || kind === "roof") return m.elements.filter((e) => e.kind === kind).map((f) => ({ id: f.id, type: f.type, level: lv(f.level), area_m2: +(Math.abs(polygonArea(f.boundary)) / 1e6).toFixed(2), thickness_mm: m.type(kind, f.type).thickness }));
  const STRUCT = { column: "IfcColumn", beam: "IfcBeam", stair: "IfcStair" };
  if (STRUCT[kind]) return m.elements.filter((e) => e.kind === "mass" && e.ifc_class === STRUCT[kind]).sort((a, b) => String(a.mark || a.id).localeCompare(String(b.mark || b.id), undefined, { numeric: true })).map((e) => {
    const s = solidOf(e); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const v of s.verts) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); }
    return { mark: e.mark || e.id, type: e.type_name || "", level: lv(e.level), material: e.material || "", ...(kind === "column" ? { height_m: +((s.zmax - s.zmin) / 1000).toFixed(3) } : kind === "beam" ? { length_m: +((e.path ? Math.hypot(e.path[1][0] - e.path[0][0], e.path[1][1] - e.path[0][1]) : Math.hypot(x1 - x0, y1 - y0)) / 1000).toFixed(3) } : { rise_m: +((s.zmax - s.zmin) / 1000).toFixed(3) }), volume_m3: +(s.volume / 1e9).toFixed(3) };
  });
  fail(`no schedule for ${kind}`);
}

export const COMMANDS = C;
export { clone, mul, perp, norm, sub, add, dist };
