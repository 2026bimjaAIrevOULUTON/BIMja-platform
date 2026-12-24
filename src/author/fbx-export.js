// Authored model -> binary FBX 7.4 (metres, Z up). Object tree: project > named model > level > type > element, so the
// selection tree of a review program reads like the model. No library: the file is a tree of records, written here.
import { solidOf } from "./solids.js";
import { clashSolids } from "../coord/clash-solids.js";
import { triangulate } from "./geom.js";

const COLORS = { wall: "#d9dde3", floor: "#b9bec7", roof: "#8c939e", mass: "#d9dde3" };
const NAMED = { Glass: "#9fc6dc", Marble: "#f1ede4", Stone: "#b8ab94", Concrete: "#c4c2bc", Steel: "#9aa0a8", Brick: "#b0715a", Timber: "#a77a4f" };
const utf8 = new TextEncoder();
// typed values: a plain string is S, a boolean C; numbers say their width
const I = (v) => ["I", v], L = (v) => ["L", v], D = (v) => ["D", v], node = (id, props = [], kids = []) => ({ id, props, kids });
const P70 = (rows) => node("Properties70", [], rows.map((r) => node("P", r)));

function sizeProp(p) {
  if (typeof p === "string") return 5 + utf8.encode(p).length;
  if (typeof p === "boolean") return 2;
  if (p instanceof Uint8Array) return 5 + p.length;
  if (p instanceof Float64Array || p instanceof Int32Array) return 13 + p.byteLength;
  return p[0] === "I" ? 5 : 9;
}
const NULL_RECORD = 13, needsEnd = (n) => n.kids.length > 0 || !n.props.length;
function size(n) { n.plen = n.props.reduce((s, p) => s + sizeProp(p), 0); n.name = utf8.encode(n.id); n.size = 13 + n.name.length + n.plen + n.kids.reduce((s, k) => s + size(k), 0) + (needsEnd(n) ? NULL_RECORD : 0); return n.size; }

class Out {
  constructor(len) { this.u8 = new Uint8Array(len); this.dv = new DataView(this.u8.buffer); this.at = 0; }
  u32(v) { this.dv.setUint32(this.at, v, true); this.at += 4; }
  raw(b) { this.u8.set(b, this.at); this.at += b.length; }
  tag(c) { this.u8[this.at++] = c.charCodeAt(0); }
  prop(p) {
    if (typeof p === "string") { const b = utf8.encode(p); this.tag("S"); this.u32(b.length); this.raw(b); return; }
    if (typeof p === "boolean") { this.tag("C"); this.u8[this.at++] = p ? 1 : 0; return; }
    if (p instanceof Uint8Array) { this.tag("R"); this.u32(p.length); this.raw(p); return; }
    if (p instanceof Float64Array || p instanceof Int32Array) { const f = p instanceof Float64Array; this.tag(f ? "d" : "i"); this.u32(p.length); this.u32(0); this.u32(p.byteLength); for (const v of p) { if (f) { this.dv.setFloat64(this.at, v, true); this.at += 8; } else { this.dv.setInt32(this.at, v, true); this.at += 4; } } return; }
    this.tag(p[0]); if (p[0] === "I") { this.dv.setInt32(this.at, p[1], true); this.at += 4; } else if (p[0] === "L") { this.dv.setBigInt64(this.at, BigInt(p[1]), true); this.at += 8; } else { this.dv.setFloat64(this.at, p[1], true); this.at += 8; }
  }
  node(n) { this.u32(this.at + n.size); this.u32(n.props.length); this.u32(n.plen); this.u8[this.at++] = n.name.length; this.raw(n.name); for (const p of n.props) this.prop(p); for (const k of n.kids) this.node(k); if (needsEnd(n)) this.at += NULL_RECORD; }
}
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const HEAD = Uint8Array.from([...utf8.encode("Kaydara FBX Binary  "), 0, 0x1a, 0]);
// the file id, the creation time and the first footer key belong together; readers check them
const FILE_ID = hex("28b32aebb624ccc2bfc8b02aa92bfcf1"), TIME = "1970-01-01 10:00:00:000", FOOT_1 = hex("fabcab09d0c8d466b176fb831cf7267e"), FOOT_2 = hex("f85a8c6adef5d97eece90ce3758f290b");

const label = (name, cls) => `${name}\u0000\u0001${cls}`;
function solidsOf(model, e) { if (e.kind === "mass") return [solidOf(e)]; if (["wall", "floor", "roof"].includes(e.kind)) return clashSolids(model, e); return []; }

export function exportFBX(model, opts = {}) { return model.indexed(() => writeFBX(model, opts)); }
function writeFBX(model, { neutral = false } = {}) {
  let id = 1000000; const objects = [], links = [], counts = { Model: 0, Geometry: 0, Material: 0, NodeAttribute: 0 };
  const join = (child, parent) => links.push(node("C", ["OO", L(child), L(parent)]));
  const group = (name, parent) => { const m = ++id, a = ++id; counts.Model++; counts.NodeAttribute++;
    objects.push(node("NodeAttribute", [L(a), label(name, "NodeAttribute"), "Null"], [node("TypeFlags", ["Null"])]), node("Model", [L(m), label(name, "Model"), "Null"], [node("Version", [I(232)]), node("Shading", [true]), node("Culling", ["CullingOff"])])); join(m, parent); join(a, m); return m; };
  const groups = new Map(), at = (path) => { let key = "", parent = 0; for (const name of path) { key += `/${name}`; if (!groups.has(key)) groups.set(key, group(name, parent)); parent = groups.get(key); } return parent; };
  const mats = new Map(), material = (name, hexColor, glass) => { const k = `${name}/${hexColor}`; if (mats.has(k)) return mats.get(k); const m = ++id; counts.Material++; const rgb = [1, 3, 5].map((i) => D(parseInt(hexColor.slice(i, i + 2), 16) / 255));
    objects.push(node("Material", [L(m), label(name, "Material"), ""], [node("Version", [I(102)]), node("ShadingModel", ["lambert"]), node("MultiLayer", [I(0)]), P70([["DiffuseColor", "Color", "", "A", ...rgb], ["DiffuseFactor", "Number", "", "A", D(1)], ["AmbientColor", "Color", "", "A", ...rgb], ["TransparentColor", "Color", "", "A", D(1), D(1), D(1)], ["TransparencyFactor", "Number", "", "A", D(glass ? 0.5 : 0)], ["Opacity", "double", "Number", "", D(glass ? 0.5 : 1)]])])); mats.set(k, m); return m; };
  const root = model.data.name || "Project"; let written = 0;
  for (const e of model.elements) {
    const solids = solidsOf(model, e); if (!solids.length) continue; const z = model.level(e.level).elevation, V = [], F = [];
    for (const s of solids) { const o = V.length / 3; for (const v of s.verts) V.push(v[0] / 1000, v[1] / 1000, (v[2] + z) / 1000);
      for (const f of s.faces) { let parts = [f]; if (f.length > 4) { const p = f.map((i) => s.verts[i]), flat = p.every((q) => Math.abs(q[2] - p[0][2]) < 1e-6); if (flat) { let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); const order = a < 0 ? [...f].reverse() : f; parts = triangulate(order.map((i) => s.verts[i].slice(0, 2))).map((t) => (a < 0 ? [t[0], t[2], t[1]] : t).map((i) => order[i])); } }
        for (const q of parts) q.forEach((i, k) => F.push(k === q.length - 1 ? -(i + o) - 1 : i + o)); } }
    const name = String(e.name || e.id), type = e.family || e.type_name || e.type || (e.ifc_class || "Element").replace(/^Ifc/, "");
    const parent = at([root, ...(e.model ? [model.data.models?.[e.model]?.title || e.model] : []), model.level(e.level).name, type]);
    const g = ++id, m = ++id; counts.Geometry++; counts.Model++; written++;
    objects.push(node("Geometry", [L(g), label(name, "Geometry"), "Mesh"], [node("Vertices", [Float64Array.from(V)]), node("PolygonVertexIndex", [Int32Array.from(F)]), node("GeometryVersion", [I(124)]),
      node("LayerElementMaterial", [I(0)], [node("Version", [I(101)]), node("Name", [""]), node("MappingInformationType", ["AllSame"]), node("ReferenceInformationType", ["IndexToDirect"]), node("Materials", [Int32Array.from([0])])]),
      node("Layer", [I(0)], [node("Version", [I(100)]), node("LayerElement", [], [node("Type", ["LayerElementMaterial"]), node("TypedIndex", [I(0)])])])]));
    const data = Object.entries({ ElementId: e.id, Class: e.ifc_class || e.kind, Type: type, Level: model.level(e.level).name, ...(e.material ? { Material: e.material } : {}), ...(e.params || {}) });
    objects.push(node("Model", [L(m), label(name, "Model"), "Mesh"], [node("Version", [I(232)]), P70(data.map(([k, v]) => [k, "KString", "", "U", String(v)])), node("Shading", [true]), node("Culling", ["CullingOff"])]));
    join(m, parent); join(g, m); join(material(e.material || type, e.color || NAMED[e.material] || COLORS[e.kind] || COLORS.mass, e.material === "Glass" || e.ifc_class === "IfcCurtainWall"), m);
  }
  if (!written) throw Object.assign(new Error("nothing to export: the model has no solids"), { code: "bad_arg" });
  const by = neutral ? "" : "BIMja", total = Object.values(counts).reduce((s, n) => s + n, 0) + 1;
  const top = [
    node("FBXHeaderExtension", [], [node("FBXHeaderVersion", [I(1003)]), node("FBXVersion", [I(7400)]), node("EncryptionType", [I(0)]), node("CreationTimeStamp", [], [["Version", 1000], ["Year", 1970], ["Month", 1], ["Day", 1], ["Hour", 10], ["Minute", 0], ["Second", 0], ["Millisecond", 0]].map(([k, v]) => node(k, [I(v)]))), node("Creator", [by])]),
    node("FileId", [FILE_ID]), node("CreationTime", [TIME]), node("Creator", [by]),
    node("GlobalSettings", [], [node("Version", [I(1000)]), P70([["UpAxis", 2], ["UpAxisSign", 1], ["FrontAxis", 1], ["FrontAxisSign", -1], ["CoordAxis", 0], ["CoordAxisSign", 1], ["OriginalUpAxis", 2], ["OriginalUpAxisSign", 1]].map(([k, v]) => [k, "int", "Integer", "", I(v)]).concat([["UnitScaleFactor", "double", "Number", "", D(100)], ["OriginalUnitScaleFactor", "double", "Number", "", D(100)]]))]),
    node("Documents", [], [node("Count", [I(1)]), node("Document", [L(999999), "", "Scene"], [node("RootNode", [L(0)])])]), node("References"),
    node("Definitions", [], [node("Version", [I(100)]), node("Count", [I(total)]), node("ObjectType", ["GlobalSettings"], [node("Count", [I(1)])]), ...Object.entries(counts).filter(([, n]) => n).map(([k, n]) => node("ObjectType", [k], [node("Count", [I(n)])]))]),
    node("Objects", [], objects), node("Connections", [], links)];
  const body = HEAD.length + 4 + top.reduce((s, n) => s + size(n), 0) + NULL_RECORD, foot = body + 16 + 4, pad = 16 - (foot % 16);
  const o = new Out(foot + pad + 4 + 120 + 16); o.raw(HEAD); o.u32(7400); for (const n of top) o.node(n); o.at += NULL_RECORD; o.raw(FOOT_1); o.at += 4 + pad; o.u32(7400); o.at += 120; o.raw(FOOT_2);
  return o.u8;
}
