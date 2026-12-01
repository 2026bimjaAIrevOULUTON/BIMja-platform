// Point cloud readers: E57 (ASTM E2807), LAS 1.0-1.4, LAZ (laz-perf, Apache-2.0, loaded on demand), PLY (ascii and
// binary), PTS, PTX (multi-scan with transforms), XYZ / TXT / CSV / ASC, and raw float32 points from the Revit bridge
// (how Autodesk RCP/RCS arrive: Revit reads them, the bridge samples them).
// Every reader returns { ok, points: Float32Array [x,y,z…] in mm, colors?: Uint8Array [r,g,b…], intensity?: Float32Array,
// count, read, bbox:{min,max} (absolute), origin:[x,y,z] (points are relative to it, mm), info } and keeps at most `max` points (uniform stride) so a laptop browser stays responsive.

const bad = (m) => ({ ok: false, error: m });
const UNIT = { m: 1000, mm: 1, cm: 10, ft: 304.8, in: 25.4 };
export const FORMATS = ["e57", "las", "laz", "ply", "pts", "ptx", "xyz", "txt", "csv", "asc", "points"];
export const NATIVE_ELSEWHERE = { rcp: "Autodesk ReCap project: link it in Revit through the bridge (revit_pointcloud) and sample it", rcs: "Autodesk ReCap scan: link it in Revit through the bridge (revit_pointcloud) and sample it",
  fls: "FARO scan: export E57 from FARO SCENE", lgs: "Leica LGS: export E57 from Leica Cyclone", tzf: "Trimble scan: export E57 from Trimble RealWorks", zfs: "Z+F scan: export E57 from Z+F LaserControl", pod: "Bentley POD: export E57 or LAS from Pointools/ContextCapture", rdbx: "RIEGL RDB: export LAS/LAZ or E57 from RiSCAN" };

class Sink { // stride-thinned accumulator
  constructor(total, max) { this.total = Math.max(1, total || 1); this.max = max; this.step = total > max ? total / max : 1; this.next = 0; this.i = 0; this.n = 0;
    const cap = Math.min(max, total || max); this.p = new Float32Array(cap * 3); this.c = null; this.k = null; this.cap = cap; this.min = [Infinity, Infinity, Infinity]; this.max3 = [-Infinity, -Infinity, -Infinity]; }
  want() { const w = this.i >= this.next; this.i++; if (w) this.next += this.step; return w && this.n < this.cap; }
  push(x, y, z, r, g, b, inten) { if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return; const j = this.n++;
    // float32 keeps ~7 digits: store points relative to an origin near the first point (survey coordinates are large)
    if (!this.o) this.o = [Math.round(x / 1000) * 1000, Math.round(y / 1000) * 1000, Math.round(z / 1000) * 1000];
    this.p[j * 3] = x - this.o[0]; this.p[j * 3 + 1] = y - this.o[1]; this.p[j * 3 + 2] = z - this.o[2];
    if (x < this.min[0]) this.min[0] = x; if (y < this.min[1]) this.min[1] = y; if (z < this.min[2]) this.min[2] = z; if (x > this.max3[0]) this.max3[0] = x; if (y > this.max3[1]) this.max3[1] = y; if (z > this.max3[2]) this.max3[2] = z;
    if (r != null) { (this.c ||= new Uint8Array(this.cap * 3)); this.c[j * 3] = r; this.c[j * 3 + 1] = g; this.c[j * 3 + 2] = b; }
    if (inten != null) { (this.k ||= new Float32Array(this.cap)); this.k[j] = inten; } }
  done(info) { if (!this.n) return bad("no points found"); const r = (v) => Math.round(v);
    return { ok: true, points: this.p.subarray(0, this.n * 3), colors: this.c ? this.c.subarray(0, this.n * 3) : null, intensity: this.k ? this.k.subarray(0, this.n) : null, count: this.n, read: this.i,
      bbox: { min: this.min.map(r), max: this.max3.map(r) }, origin: this.o, info }; }
}

const u8 = (d) => d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : typeof d === "string" ? new TextEncoder().encode(d) : new Uint8Array(d.buffer || d, d.byteOffset || 0, d.byteLength);
const txt = (d) => typeof d === "string" ? d : new TextDecoder().decode(u8(d));

export function sniff(name = "", data) {
  const ext = String(name).toLowerCase().split(".").pop(); const b = data && typeof data !== "string" ? u8(data) : null;
  if (b && b.length >= 8 && String.fromCharCode(...b.subarray(0, 8)) === "ASTM-E57") return "e57";
  if (b && b.length >= 4 && String.fromCharCode(...b.subarray(0, 4)) === "LASF") { const fmt = b.length > 104 ? b[104] : 0; return (fmt & 0x80) || ext === "laz" ? "laz" : "las"; }
  if (b && b.length >= 3 && String.fromCharCode(...b.subarray(0, 3)) === "ply") return "ply";
  return ext;
}

// ------------------------------------------------------------------ LAS / LAZ
function lasHeader(b) {
  if (b.length < 227 || String.fromCharCode(b[0], b[1], b[2], b[3]) !== "LASF") return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const minor = b[25];
  const offset = dv.getUint32(96, true), fmt = b[104] & 0x3f, rec = dv.getUint16(105, true);
  let n = dv.getUint32(107, true); if (minor >= 4 && b.length >= 255) { const n64 = Number(dv.getBigUint64(247, true)); if (n64) n = n64; }
  return { minor, offset, fmt, rec, n, sx: dv.getFloat64(131, true), sy: dv.getFloat64(139, true), sz: dv.getFloat64(147, true), ox: dv.getFloat64(155, true), oy: dv.getFloat64(163, true), oz: dv.getFloat64(171, true), compressed: !!(b[104] & 0x80) };
}
const RGB_AT = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 }; // byte offset of red in each point format
function lasPoint(dv, o, h, U, sink) {
  const x = (dv.getInt32(o, true) * h.sx + h.ox) * U, y = (dv.getInt32(o + 4, true) * h.sy + h.oy) * U, z = (dv.getInt32(o + 8, true) * h.sz + h.oz) * U;
  const inten = dv.getUint16(o + 12, true); const ro = RGB_AT[h.fmt];
  if (ro != null && o + ro + 6 <= dv.byteLength) { const r = dv.getUint16(o + ro, true), g = dv.getUint16(o + ro + 2, true), bl = dv.getUint16(o + ro + 4, true); const k = Math.max(r, g, bl) > 255 ? 257 : 1; sink.push(x, y, z, Math.round(r / k), Math.round(g / k), Math.round(bl / k), inten); }
  else sink.push(x, y, z, null, null, null, inten);
}
export function readLAS(data, { max = 2e6, units = "m" } = {}) {
  const b = u8(data); const h = lasHeader(b); if (!h) return bad("not a LAS file (no LASF signature)"); if (h.compressed) return bad("this is a compressed LAZ file: read it as LAZ");
  if (h.fmt > 10 || h.rec < 20) return bad(`unsupported LAS point format ${h.fmt}`);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const U = UNIT[units] ?? 1000; const n = Math.min(h.n, Math.floor((b.length - h.offset) / h.rec)); const sink = new Sink(n, max);
  for (let i = 0; i < n; i++) if (sink.want()) lasPoint(dv, h.offset + i * h.rec, h, U, sink);
  return sink.done({ format: "las", version: `1.${h.minor}`, point_format: h.fmt, points_in_file: h.n, units });
}
let lazModule = null;
async function lazPerf() {
  if (lazModule) return lazModule;
  if (typeof window === "undefined") { const m = await import("laz-perf"); lazModule = await (m.createLazPerf || m.default.createLazPerf)(); }
  else { const [{ createLazPerf }, wasm] = await Promise.all([import("laz-perf/lib/web/index.js"), import("laz-perf/lib/web/laz-perf.wasm?url")]); lazModule = await createLazPerf({ locateFile: () => wasm.default }); }
  return lazModule;
}
export async function warmLaz() { return lazPerf(); }
/** Synchronous LAZ read once the decoder is loaded (warmLaz); refuses politely while it is still loading. */
export function readLAZSync(data, { max = 2e6, units = "m" } = {}) {
  const b = u8(data); const h = lasHeader(b); if (!h) return bad("not a LAZ file (no LASF signature)");
  if (!h.compressed) return readLAS(b, { max, units });
  if (!lazModule) { lazPerf().catch(() => {}); return bad("the LAZ decoder is still loading: try again in a moment"); }
  const L = lazModule; const fp = L._malloc(b.length); const pp = L._malloc(h.rec + 64);
  try {
    L.HEAPU8.set(b, fp); const z = new L.LASZip(); z.open(fp, b.length); const n = z.getCount(); const rec = z.getPointLength(); const U = UNIT[units] ?? 1000; const sink = new Sink(n, max);
    const hh = { ...h, fmt: z.getPointFormat() & 0x3f };
    for (let i = 0; i < n; i++) { z.getPoint(pp); if (sink.want()) { const dv = new DataView(L.HEAPU8.buffer, pp, rec); lasPoint(dv, 0, hh, U, sink); } }
    z.delete?.();
    return sink.done({ format: "laz", version: `1.${h.minor}`, point_format: hh.fmt, points_in_file: n, units });
  } finally { L._free(fp); L._free(pp); }
}
export async function readLAZ(data, opts = {}) { await lazPerf(); return readLAZSync(data, opts); }

// ------------------------------------------------------------------ PLY
export function readPLY(data, { max = 2e6, units = "m" } = {}) {
  const b = u8(data); const head = txt(b.subarray(0, Math.min(b.length, 65536))); const end = head.indexOf("end_header");
  if (!head.startsWith("ply") || end < 0) return bad("not a PLY file");
  const hdr = head.slice(0, end).split(/\r?\n/); const fmt = (hdr.find((l) => l.startsWith("format")) || "").split(/\s+/)[1];
  const els = []; let cur = null;
  for (const l of hdr) { const t = l.trim().split(/\s+/); if (t[0] === "element") els.push(cur = { name: t[1], n: +t[2], props: [] }); else if (t[0] === "property" && cur) cur.props.push(t[1] === "list" ? { list: true, ct: t[2], it: t[3], name: t[4] } : { type: t[1], name: t[2] }); }
  const vi = els.findIndex((e) => e.name === "vertex"); if (vi < 0) return bad("PLY has no vertex element"); const V = els[vi];
  const P = (n) => V.props.findIndex((p) => p.name === n); const ix = P("x"), iy = P("y"), iz = P("z");
  if (ix < 0 || iy < 0 || iz < 0) return bad("PLY vertices have no x, y, z");
  const ir = [P("red"), P("diffuse_red"), P("r")].find((i) => i >= 0) ?? -1, ig = [P("green"), P("diffuse_green"), P("g")].find((i) => i >= 0) ?? -1, ib = [P("blue"), P("diffuse_blue"), P("b")].find((i) => i >= 0) ?? -1, ii = [P("intensity"), P("scalar_intensity")].find((i) => i >= 0) ?? -1;
  const U = UNIT[units] ?? 1000; const sink = new Sink(V.n, max);
  const after = head.indexOf("\n", end) + 1; const body = new TextEncoder().encode(head.slice(0, after)).length;
  if (fmt === "ascii") {
    const lines = txt(b.subarray(body)).split(/\r?\n/); let li = 0;
    for (let e = 0; e < vi; e++) li += els[e].n;
    for (let k = 0; k < V.n; k++) { const line = lines[li + k]; if (line == null) break; if (!sink.want()) continue; const t = line.trim().split(/\s+/).map(Number);
      sink.push(t[ix] * U, t[iy] * U, t[iz] * U, ir >= 0 ? t[ir] : null, ig >= 0 ? t[ig] : null, ib >= 0 ? t[ib] : null, ii >= 0 ? t[ii] : null); }
    return sink.done({ format: "ply", encoding: "ascii", points_in_file: V.n, units });
  }
  const le = fmt === "binary_little_endian"; if (!le && fmt !== "binary_big_endian") return bad(`PLY format ${fmt} is not supported`);
  const SZ = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const rd = (t, o) => { switch (t) { case "char": case "int8": return dv.getInt8(o); case "uchar": case "uint8": return dv.getUint8(o); case "short": case "int16": return dv.getInt16(o, le); case "ushort": case "uint16": return dv.getUint16(o, le);
    case "int": case "int32": return dv.getInt32(o, le); case "uint": case "uint32": return dv.getUint32(o, le); case "float": case "float32": return dv.getFloat32(o, le); default: return dv.getFloat64(o, le); } };
  let o = body;
  for (let e = 0; e < vi; e++) { const E = els[e]; if (E.props.some((p) => p.list)) return bad("PLY elements before the vertices contain lists; save the vertices first"); o += E.n * E.props.reduce((s, p) => s + SZ[p.type], 0); }
  if (V.props.some((p) => p.list)) return bad("PLY vertex element has list properties");
  const offs = []; let stride = 0; for (const p of V.props) { offs.push(stride); stride += SZ[p.type] || 0; }
  const n = Math.min(V.n, Math.floor((b.length - o) / stride));
  for (let k = 0; k < n; k++, o += stride) { if (!sink.want()) continue; const g = (i) => i >= 0 ? rd(V.props[i].type, o + offs[i]) : null; const r = g(ir), gg = g(ig), bb = g(ib);
    const sc = V.props[ir]?.type && /float|double/.test(V.props[ir].type) ? 255 : 1;
    sink.push(g(ix) * U, g(iy) * U, g(iz) * U, r != null ? Math.round(r * sc) : null, gg != null ? Math.round(gg * sc) : null, bb != null ? Math.round(bb * sc) : null, g(ii)); }
  return sink.done({ format: "ply", encoding: fmt, points_in_file: V.n, units });
}

// ------------------------------------------------------------------ text formats: PTS, PTX, XYZ / TXT / CSV / ASC
export function readText(data, { max = 2e6, units = "m", format = "xyz" } = {}) {
  const s = txt(data); const lines = s.split(/\r?\n/); const U = UNIT[units] ?? 1000;
  if (format === "ptx") return readPTX(lines, { max, U, units });
  let start = 0; if (format === "pts" && /^\s*\d+\s*$/.test(lines[0])) start = 1;
  const sample = lines.slice(start, start + 20).find((l) => /\d/.test(l)) || ""; const delim = sample.includes(",") ? "," : sample.includes(";") ? ";" : /\t/.test(sample) ? "\t" : /\s+/;
  let header = null; if (lines[start] && /[a-df-zA-DF-Z]/.test(lines[start].replace(/e[-+]?\d/gi, ""))) { header = lines[start].split(delim).map((h) => h.trim().toLowerCase().replace(/^\/\/\s*/, "")); start++; }
  const col = (names, fallback) => { if (!header) return fallback; const i = header.findIndex((h) => names.includes(h)); return i >= 0 ? i : -1; };
  const ix = col(["x", "east", "easting", "e"], 0), iy = col(["y", "north", "northing", "n"], 1), iz = col(["z", "elev", "elevation", "h", "height"], 2);
  const first = (lines[start] || "").trim().split(delim).length;
  const ir = col(["r", "red"], format === "pts" ? (first >= 7 ? 4 : -1) : first >= 6 ? first - 3 : -1), ig = col(["g", "green"], ir >= 0 ? ir + 1 : -1), ib = col(["b", "blue"], ir >= 0 ? ir + 2 : -1);
  const ii = col(["i", "intensity", "int"], format === "pts" ? (first >= 4 ? 3 : -1) : first === 4 || first === 7 ? 3 : -1);
  const n = lines.length - start; const sink = new Sink(n, max);
  for (let k = start; k < lines.length; k++) { const l = lines[k]; if (!l || !/\d/.test(l)) continue; if (!sink.want()) continue; const t = l.trim().split(delim);
    sink.push(+t[ix] * U, +t[iy] * U, +t[iz] * U, ir >= 0 ? +t[ir] : null, ig >= 0 ? +t[ig] : null, ib >= 0 ? +t[ib] : null, ii >= 0 ? +t[ii] : null); }
  return sink.done({ format, units, columns: header || `x y z${ii >= 0 ? " i" : ""}${ir >= 0 ? " r g b" : ""}` });
}
function readPTX(lines, { max, U, units }) {
  // each scan: cols, rows, scanner position, 3 scanner axes, 4x4 transform (rows; translation in the last row), then rows*cols points "x y z i [r g b]"
  let i = 0, total = 0; const scans = [];
  while (i < lines.length) { while (i < lines.length && !lines[i].trim()) i++; if (i >= lines.length) break; const cols = +lines[i], rows = +lines[i + 1]; if (!(cols > 0 && rows > 0)) return bad(`PTX header expected at line ${i + 1}`);
    const M = [6, 7, 8, 9].map((k) => lines[i + k].trim().split(/\s+/).map(Number)); scans.push({ at: i + 10, n: cols * rows, M }); total += cols * rows; i += 10 + cols * rows; }
  if (!scans.length) return bad("no PTX scans found"); const sink = new Sink(total, max);
  for (const sc of scans) { const M = sc.M;
    for (let k = 0; k < sc.n; k++) { const l = lines[sc.at + k]; if (!sink.want() || !l) continue; const t = l.trim().split(/\s+/).map(Number); const [x, y, z] = t; if (x === 0 && y === 0 && z === 0) continue;
      const X = x * M[0][0] + y * M[1][0] + z * M[2][0] + M[3][0], Y = x * M[0][1] + y * M[1][1] + z * M[2][1] + M[3][1], Z = x * M[0][2] + y * M[1][2] + z * M[2][2] + M[3][2];
      sink.push(X * U, Y * U, Z * U, t.length >= 7 ? t[4] : null, t.length >= 7 ? t[5] : null, t.length >= 7 ? t[6] : null, t[3]); } }
  return sink.done({ format: "ptx", scans: scans.length, units });
}

// ------------------------------------------------------------------ E57
// Binary file of 1024-byte pages (1020 bytes data + CRC32C), an XML section describing scans (data3D) and images, and
// CompressedVector binary sections with bit-packed bytestreams per field. We read Cartesian or spherical coordinates
// (Float, ScaledInteger, Integer), colour and intensity, honour invalid-state fields, and apply each scan's pose.
function e57Physical(b, logicalStart, length) { // read a logical byte range, skipping the 4-byte CRC at the end of each page
  const out = new Uint8Array(length); let p = 0, l = logicalStart;
  while (p < length) { const page = Math.floor(l / 1020), off = l % 1020; const n = Math.min(1020 - off, length - p); out.set(b.subarray(page * 1024 + off, page * 1024 + off + n), p); p += n; l += n; }
  return out;
}
const phys2log = (x) => Math.floor(x / 1024) * 1020 + (x % 1024);
function xmlParse(s) { // tiny XML parser: elements, attributes, text (no DTD, no CDATA beyond plain text)
  const root = { name: "#root", attrs: {}, kids: [], text: "" }; const stack = [root]; const re = /<(\/?)([\w:.-]+)([^>]*?)(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|([^<]+)/g; let m;
  while ((m = re.exec(s))) { const top = stack[stack.length - 1];
    if (m[6] != null) { top.text += m[6]; continue; } if (m[5] != null) { top.text += m[5]; continue; } if (!m[2]) continue;
    if (m[1]) { stack.pop(); continue; }
    const attrs = {}; for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2]; const el = { name: m[2], attrs, kids: [], text: "" }; top.kids.push(el); if (!m[4]) stack.push(el); }
  return root;
}
const kid = (e, n) => e?.kids.find((k) => k.name === n); const val = (e) => e ? (e.attrs.type === "Integer" || e.attrs.type === "Float" || e.attrs.type === "ScaledInteger" ? +e.text.trim() : e.text.trim()) : undefined;
function bitReader(bytes) { let bit = 0; return { read(nb) { // little-endian bit order, up to 53 bits
  let v = 0, shift = 0; while (nb > 0) { const byte = bytes[bit >> 3] ?? 0, off = bit & 7, take = Math.min(8 - off, nb); v += ((byte >> off) & ((1 << take) - 1)) * 2 ** shift; shift += take; nb -= take; bit += take; } return v; },
  f32() { const dv = new DataView(bytes.buffer, bytes.byteOffset + (bit >> 3), 4); bit += 32; return dv.getFloat32(0, true); }, f64() { const dv = new DataView(bytes.buffer, bytes.byteOffset + (bit >> 3), 8); bit += 64; return dv.getFloat64(0, true); } }; }
export function readE57(data, { max = 2e6, units = "m" } = {}) {
  const b = u8(data); if (b.length < 48 || String.fromCharCode(...b.subarray(0, 8)) !== "ASTM-E57") return bad("not an E57 file (no ASTM-E57 signature)");
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const xmlOff = Number(dv.getBigUint64(24, true)), xmlLen = Number(dv.getBigUint64(32, true)), pageSize = Number(dv.getBigUint64(40, true));
  if (pageSize !== 1024) return bad(`unsupported E57 page size ${pageSize}`);
  const xml = xmlParse(new TextDecoder().decode(e57Physical(b, phys2log(xmlOff), xmlLen)));
  const e57 = kid(xml, "e57Root"); if (!e57) return bad("E57 XML has no e57Root");
  const scans = kid(e57, "data3D")?.kids || []; if (!scans.length) return bad("E57 has no 3D scans (data3D is empty)");
  const U = UNIT[units] ?? 1000; let total = 0; for (const s of scans) total += +(kid(s, "points")?.attrs.recordCount || 0);
  const sink = new Sink(total, max); const done = []; const skipped = [];
  for (const [si, scan] of scans.entries()) {
    const pts = kid(scan, "points"); if (!pts || pts.attrs.type !== "CompressedVector") { skipped.push(`scan ${si}: no points`); continue; }
    const n = +pts.attrs.recordCount; const proto = kid(pts, "prototype")?.kids || [];
    const fields = proto.map((f) => ({ name: f.name, type: f.attrs.type, precision: f.attrs.precision || "double", min: +(f.attrs.minimum ?? 0), max: +(f.attrs.maximum ?? 0), scale: +(f.attrs.scale ?? 1), offset: +(f.attrs.offset ?? 0) }));
    for (const f of fields) f.bits = f.type === "Float" ? (f.precision === "single" ? 32 : 64) : Math.ceil(Math.log2(f.max - f.min + 1));
    // gather each field's bytestream across all data packets of this binary section
    const sec = e57Physical(b, phys2log(Number(pts.attrs.fileOffset)), 32); const sdv = new DataView(sec.buffer);
    if (sec[0] !== 1) { skipped.push(`scan ${si}: unexpected section id ${sec[0]}`); continue; }
    const secLen = Number(sdv.getBigUint64(8, true)), dataOff = Number(sdv.getBigUint64(16, true));
    const secEndLog = phys2log(Number(pts.attrs.fileOffset)) + secLen; let at = phys2log(dataOff); const streams = fields.map(() => []);
    while (at < secEndLog) { const ph = e57Physical(b, at, 6); const type = ph[0], plen = (ph[2] | (ph[3] << 8)) + 1; if (type !== 1) { at += plen; if (type === 0 || type === 2) continue; break; }
      const pk = e57Physical(b, at, plen); const pdv = new DataView(pk.buffer); const cnt = pdv.getUint16(4, true); let o = 6 + cnt * 2;
      for (let k = 0; k < cnt; k++) { const len = pdv.getUint16(6 + k * 2, true); if (k < streams.length) streams[k].push(pk.subarray(o, o + len)); o += len; }
      at += plen; }
    const readers = streams.map((parts) => { const len = parts.reduce((s, p) => s + p.length, 0); const all = new Uint8Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return bitReader(all); });
    const idx = Object.fromEntries(fields.map((f, i) => [f.name, i]));
    const get = (i) => { const f = fields[i], r = readers[i]; if (f.type === "Float") return f.bits === 32 ? r.f32() : r.f64(); const raw = f.bits ? r.read(f.bits) : 0; return f.type === "ScaledInteger" ? (raw + f.min) * f.scale + f.offset : raw + f.min; };
    // pose: rotation quaternion (w, x, y, z) and translation
    const pose = kid(scan, "pose"); const q = kid(pose, "rotation"), t = kid(pose, "translation");
    const w = q ? +val(kid(q, "w")) : 1, qx = q ? +val(kid(q, "x")) : 0, qy = q ? +val(kid(q, "y")) : 0, qz = q ? +val(kid(q, "z")) : 0;
    const R = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * w), 2 * (qx * qz + qy * w), 2 * (qx * qy + qz * w), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * w), 2 * (qx * qz - qy * w), 2 * (qy * qz + qx * w), 1 - 2 * (qx * qx + qy * qy)];
    const T = [t ? +val(kid(t, "x")) : 0, t ? +val(kid(t, "y")) : 0, t ? +val(kid(t, "z")) : 0];
    const cart = idx.cartesianX != null, sph = idx.sphericalRange != null; if (!cart && !sph) { skipped.push(`scan ${si}: no cartesian or spherical coordinates`); continue; }
    const cr = kid(scan, "colorLimits"), cmax = cr ? Math.max(1, +val(kid(cr, "colorRedMaximum")) || 255) : 255; const il = kid(scan, "intensityLimits"), imin = il ? +val(kid(il, "intensityMinimum")) || 0 : 0, imax = il ? +val(kid(il, "intensityMaximum")) || 1 : 1;
    for (let k = 0; k < n; k++) { const v = fields.map((_, i) => get(i)); if (!sink.want()) continue;
      if (cart && idx.cartesianInvalidState != null && v[idx.cartesianInvalidState] === 2) continue;
      if (sph && idx.sphericalInvalidState != null && v[idx.sphericalInvalidState] === 2) continue;
      let x, y, z; if (cart) { x = v[idx.cartesianX]; y = v[idx.cartesianY]; z = v[idx.cartesianZ]; }
      else { const r = v[idx.sphericalRange], az = v[idx.sphericalAzimuth], el = v[idx.sphericalElevation]; x = r * Math.cos(el) * Math.cos(az); y = r * Math.cos(el) * Math.sin(az); z = r * Math.sin(el); }
      const X = R[0] * x + R[1] * y + R[2] * z + T[0], Y = R[3] * x + R[4] * y + R[5] * z + T[1], Z = R[6] * x + R[7] * y + R[8] * z + T[2];
      const hasC = idx.colorRed != null; const sc = 255 / cmax;
      sink.push(X * U, Y * U, Z * U, hasC ? Math.round(v[idx.colorRed] * sc) : null, hasC ? Math.round(v[idx.colorGreen] * sc) : null, hasC ? Math.round(v[idx.colorBlue] * sc) : null, idx.intensity != null ? (v[idx.intensity] - imin) / (imax - imin || 1) : null); }
    done.push({ scan: si, name: val(kid(scan, "name")) || `scan ${si}`, points: n });
  }
  return sink.done({ format: "e57", scans: done, skipped, units });
}

// ------------------------------------------------------------------ raw float32 (Revit bridge samples), and dispatch
export function readPoints(b64OrBytes, colorsB64) {
  const bytes = typeof b64OrBytes === "string" ? fromB64(b64OrBytes) : u8(b64OrBytes); const f = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.byteLength & ~3)));
  const n = Math.floor(f.length / 3); const c = colorsB64 ? fromB64(colorsB64) : null; const sink = new Sink(n, n);
  for (let i = 0; i < n; i++) { sink.want(); sink.push(f[i * 3], f[i * 3 + 1], f[i * 3 + 2], c ? c[i * 3] : null, c ? c[i * 3 + 1] : null, c ? c[i * 3 + 2] : null, null); }
  return sink.done({ format: "points", units: "mm" });
}
export function fromB64(s) { if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(s, "base64")); const bin = atob(s); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }

export async function readCloud(name, data, opts = {}) {
  const f = (opts.format || sniff(name, data)).toLowerCase();
  if (NATIVE_ELSEWHERE[f]) return bad(`.${f}: ${NATIVE_ELSEWHERE[f]}`);
  try {
    switch (f) {
      case "e57": return readE57(data, opts);
      case "las": return readLAS(data, opts);
      case "laz": return await readLAZ(data, opts);
      case "ply": return readPLY(data, opts);
      case "pts": case "ptx": case "xyz": case "txt": case "csv": case "asc": return readText(data, { ...opts, format: f });
      case "points": return readPoints(data, opts.colors);
      default: return bad(`unknown point cloud format "${f}": use ${FORMATS.filter((x) => x !== "points").join(", ")}`);
    }
  } catch (e) { return bad(`could not read ${f.toUpperCase()}: ${e.message}`); }
}
