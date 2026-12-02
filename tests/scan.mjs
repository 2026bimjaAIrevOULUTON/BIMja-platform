// Scan to BIM: every reader (E57 written here with paging, CRC slots, two scans with poses and a scaled-integer
// field; LAS; PLY ascii + binary; PTS; PTX with a transform; XYZ/CSV with a header; float32 points), placement of
// survey coordinates, detection on a synthetic room (levels, slab thickness, wall thickness and corners, round and
// rectangular columns, a pipe), modelling with provenance, deviation, the Revit point cloud route, agent approval.
// Real-world files are checked too when present (libE57Format test data, PDAL LAS/LAZ): node tests/scan.mjs --real
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Bus } from "../src/core/bus.js";
import { installCore } from "../src/core/handlers.js";
import { readE57, readLAS, readPLY, readText, readPoints, readLAZ, sniff } from "../src/scan/readers.js";
import { syntheticRoom } from "./fixtures/synthetic-scan.mjs";

const run = (b, n, a = {}, actor = "human") => b.execute({ name: n, args: a, actor });
const ok = (r) => { assert.ok(r.ok, JSON.stringify(r.refusals || r).slice(0, 400)); return r.data; };
const refusal = (r) => r.refusals?.[0]?.code;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

// ---------- E57 writer (enough of ASTM E2807 for a reader test): pages of 1020 data bytes + 4 CRC bytes
function e57({ scans }) {
  const logical = []; const at = () => logical.length; const push = (u8) => { for (const x of u8) logical.push(x); };
  push(new Uint8Array(48)); // header placeholder (written physically below)
  const secs = [];
  for (const sc of scans) {
    while (at() % 4) logical.push(0);
    const secStart = at(); push(new Uint8Array(32)); const dataStart = at();
    // one data packet: header 6 bytes + stream lengths + streams
    const streams = sc.fields.map((f) => f.bytes);
    const hdrLen = 6 + 2 * streams.length; const body = streams.reduce((s, b) => s + b.length, 0); const plen = hdrLen + body; const pad = (4 - (plen % 4)) % 4;
    const pk = new Uint8Array(plen + pad); const dv = new DataView(pk.buffer); pk[0] = 1; dv.setUint16(2, plen + pad - 1, true); dv.setUint16(4, streams.length, true);
    streams.forEach((s, i) => dv.setUint16(6 + 2 * i, s.length, true)); let o = hdrLen; for (const s of streams) { pk.set(s, o); o += s.length; } push(pk);
    const end = at(); secs.push({ secStart, dataStart, len: end - secStart });
  }
  const phys = (l) => Math.floor(l / 1020) * 1024 + (l % 1020);
  for (const [i, s] of secs.entries()) { const h = new Uint8Array(32); const dv = new DataView(h.buffer); h[0] = 1; dv.setBigUint64(8, BigInt(s.len), true); dv.setBigUint64(16, BigInt(phys(s.dataStart)), true); dv.setBigUint64(24, 0n, true); logical.splice(s.secStart, 32, ...h); scans[i].fileOffset = phys(s.secStart); }
  while (at() % 4) logical.push(0);
  const proto = (f) => f.type === "Float" ? `<${f.name} type="Float" precision="${f.precision}"/>` : `<${f.name} type="${f.type}" minimum="${f.min}" maximum="${f.max}"${f.type === "ScaledInteger" ? ` scale="${f.scale}" offset="0"` : ""}/>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?><e57Root type="Structure" xmlns="http://www.astm.org/COMMIT/E57/2010-e57-v1.0"><formatName type="String"><![CDATA[ASTM E57 3D Imaging Data File]]></formatName><data3D type="Vector" allowHeterogeneousChildren="1">${scans.map((s) => `<vectorChild type="Structure"><name type="String"><![CDATA[${s.name}]]></name>${s.pose ? `<pose type="Structure"><rotation type="Structure"><w type="Float">${s.pose.q[0]}</w><x type="Float">${s.pose.q[1]}</x><y type="Float">${s.pose.q[2]}</y><z type="Float">${s.pose.q[3]}</z></rotation><translation type="Structure"><x type="Float">${s.pose.t[0]}</x><y type="Float">${s.pose.t[1]}</y><z type="Float">${s.pose.t[2]}</z></translation></pose>` : ""}<points type="CompressedVector" fileOffset="${s.fileOffset}" recordCount="${s.n}"><prototype type="Structure">${s.fields.map(proto).join("")}</prototype><codecs type="Vector" allowHeterogeneousChildren="1"></codecs></points></vectorChild>`).join("")}</data3D><images2D type="Vector" allowHeterogeneousChildren="1"></images2D></e57Root>`;
  const xmlStart = at(); push(new TextEncoder().encode(xml)); const xmlLen = at() - xmlStart;
  const pages = Math.ceil(logical.length / 1020); const out = new Uint8Array(pages * 1024);
  for (let p = 0; p < pages; p++) out.set(logical.slice(p * 1020, p * 1020 + 1020), p * 1024); // CRC slots left as zero (the reader does not verify)
  const h = new Uint8Array(48); const dv = new DataView(h.buffer); h.set(new TextEncoder().encode("ASTM-E57")); dv.setUint32(8, 1, true); dv.setBigUint64(16, BigInt(out.length), true); dv.setBigUint64(24, BigInt(phys(xmlStart)), true); dv.setBigUint64(32, BigInt(xmlLen), true); dv.setBigUint64(40, 1024n, true);
  out.set(h, 0); return out;
}
const f64 = (arr) => new Uint8Array(new Float64Array(arr).buffer);
const f32 = (arr) => new Uint8Array(new Float32Array(arr).buffer);
const packBits = (vals, bits) => { const out = new Uint8Array(Math.ceil((vals.length * bits) / 8) + 8); let bit = 0; for (const v of vals) { for (let k = 0; k < bits; k++) { if (Math.floor(v / 2 ** k) % 2) out[(bit + k) >> 3] |= 1 << ((bit + k) & 7); } bit += bits; } return out.subarray(0, Math.ceil(bit / 8)); };

{ // two scans: scan A in doubles with colour (8-bit Integer), scan B scaled integers (mm) with a pose (90° about z, +10 m x)
  const A = [[0, 0, 0], [1, 2, 3], [4.5, -2.25, 1]]; const B = [[1, 0, 0], [0, 2, 0.5]];
  const sA = { name: "A", n: A.length, fields: [{ name: "cartesianX", type: "Float", precision: "double", bytes: f64(A.map((p) => p[0])) }, { name: "cartesianY", type: "Float", precision: "double", bytes: f64(A.map((p) => p[1])) }, { name: "cartesianZ", type: "Float", precision: "single", bytes: f32(A.map((p) => p[2])) },
    { name: "colorRed", type: "Integer", min: 0, max: 255, bytes: packBits([255, 10, 0], 8) }, { name: "colorGreen", type: "Integer", min: 0, max: 255, bytes: packBits([0, 20, 128], 8) }, { name: "colorBlue", type: "Integer", min: 0, max: 255, bytes: packBits([0, 30, 255], 8) }] };
  const sc = 0.001, mn = -100000; const enc = (v) => Math.round(v / sc) - mn; // 18 bits for ±100 m in mm
  const sB = { name: "B", n: B.length, pose: { q: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], t: [10, 0, 0] }, fields: ["cartesianX", "cartesianY", "cartesianZ"].map((name, k) => ({ name, type: "ScaledInteger", min: mn, max: 100000, scale: sc, bytes: packBits(B.map((p) => enc(p[k])), 18) })) };
  const file = e57({ scans: [sA, sB] }); assert.equal(sniff("x.bin", file), "e57");
  const r = readE57(file, { units: "m" }); assert.ok(r.ok, r.error); assert.equal(r.count, 5); assert.equal(r.info.scans.length, 2);
  const P = (i) => [0, 1, 2].map((k) => r.points[i * 3 + k] + r.origin[k]);
  near(P(1)[0], 1000, 0.01, "A x"); near(P(1)[1], 2000, 0.01, "A y"); near(P(2)[2], 1000, 0.01, "A z float32"); assert.deepEqual([...r.colors.subarray(3, 6)], [10, 20, 30]);
  // B[0] = (1,0,0) rotated 90° about z -> (0,1,0) + (10,0,0) = (10,1,0) m
  near(P(3)[0], 10000, 0.6, "pose x"); near(P(3)[1], 1000, 0.6, "pose y"); near(P(4)[0], 8000, 0.6, "pose B1 x"); near(P(4)[2], 500, 0.6, "scaled z");
  // a file spanning several pages: 2000 points of doubles (one packet; packets hold at most 64 KiB)
  const N = 2000; const xs = Array.from({ length: N }, (_, i) => i * 0.01); const big = e57({ scans: [{ name: "big", n: N, fields: [{ name: "cartesianX", type: "Float", precision: "double", bytes: f64(xs) }, { name: "cartesianY", type: "Float", precision: "double", bytes: f64(xs.map((x) => -x)) }, { name: "cartesianZ", type: "Float", precision: "double", bytes: f64(xs.map(() => 1.5)) }] }] });
  assert.ok(big.length > 20 * 1024); const rb = readE57(big); assert.equal(rb.count, N); near(rb.points[(N - 1) * 3] + rb.origin[0], 19990, 0.01, "last point across pages");
  assert.ok(!readE57(new Uint8Array(100)).ok);
}
{ // LAS 1.2 point format 2 (RGB)
  const n = 4; const rec = 26, off = 227; const b = new Uint8Array(off + n * rec); const dv = new DataView(b.buffer);
  b.set(new TextEncoder().encode("LASF")); b[24] = 1; b[25] = 2; dv.setUint16(94, 227, true); dv.setUint32(96, off, true); b[104] = 2; dv.setUint16(105, rec, true); dv.setUint32(107, n, true);
  dv.setFloat64(131, 0.001, true); dv.setFloat64(139, 0.001, true); dv.setFloat64(147, 0.001, true); dv.setFloat64(155, 800000, true); dv.setFloat64(163, 800000, true); dv.setFloat64(171, 0, true);
  for (let i = 0; i < n; i++) { const o = off + i * rec; dv.setInt32(o, i * 1000, true); dv.setInt32(o + 4, i * 2000, true); dv.setInt32(o + 8, 3000, true); dv.setUint16(o + 20, 65535, true); dv.setUint16(o + 22, 0, true); dv.setUint16(o + 24, 257 * 128, true); }
  const r = readLAS(b); assert.ok(r.ok, r.error); assert.equal(r.count, 4); near(r.points[9] + r.origin[0], 800000000 + 3000, 1, "LAS x in mm"); assert.deepEqual([...r.colors.subarray(0, 3)], [255, 0, 128]);
  assert.ok(Math.abs(r.points[9]) < 1e6, "points stored near the origin (float32 precision)");
}
{ // PLY ascii and binary (with a face element after the vertices)
  const ascii = "ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 1 2 3\n1 0 0 4 5 6\n0 1 0.5 7 8 9\n3 0 1 2\n";
  const ra = readPLY(ascii); assert.ok(ra.ok, ra.error); assert.equal(ra.count, 3); near(ra.points[8] + ra.origin[2], 500, 0.01, "ply ascii z"); assert.deepEqual([...ra.colors.subarray(6, 9)], [7, 8, 9]);
  const head = new TextEncoder().encode("ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty double x\nproperty double y\nproperty double z\nproperty float intensity\nend_header\n");
  const body = new Uint8Array(2 * 28); const dv = new DataView(body.buffer); [[1, 2, 3, 0.5], [4, 5, 6, 0.25]].forEach((p, i) => { dv.setFloat64(i * 28, p[0], true); dv.setFloat64(i * 28 + 8, p[1], true); dv.setFloat64(i * 28 + 16, p[2], true); dv.setFloat32(i * 28 + 24, p[3], true); });
  const all = new Uint8Array(head.length + body.length); all.set(head); all.set(body, head.length); const rb = readPLY(all, { units: "mm" }); assert.ok(rb.ok, rb.error); near(rb.points[3] + rb.origin[0], 4, 1e-6, "ply binary"); near(rb.intensity[1], 0.25, 1e-6, "intensity");
}
{ // PTS, PTX (scan transform), XYZ/CSV with header
  const pts = readText("2\n1.0 2.0 3.0 -100 10 20 30\n4 5 6 -200 40 50 60\n", { format: "pts" }); assert.ok(pts.ok); assert.equal(pts.count, 2); assert.deepEqual([...pts.colors.subarray(3, 6)], [40, 50, 60]);
  const ptx = readText("1\n2\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n1 0 0 0\n0 1 0 0\n0 0 1 0\n100 200 0 1\n1 1 1 0.5\n0 0 0 0\n", { format: "ptx" });
  assert.ok(ptx.ok, ptx.error); assert.equal(ptx.count, 1, "0 0 0 rows are missing returns"); near(ptx.points[0] + ptx.origin[0], 101000, 0.01, "ptx translation");
  const csv = readText("X,Y,Z,Intensity\n1,2,3,4\n5,6,7,8\n", { format: "csv" }); assert.ok(csv.ok); near(csv.points[3] + csv.origin[0], 5000, 0.01, "csv"); near(csv.intensity[1], 8, 0, "csv intensity");
  const pr = readPoints(Buffer.from(new Float32Array([1, 2, 3, 4, 5, 6]).buffer).toString("base64")); assert.equal(pr.count, 2);
}

// ---------- detection on the synthetic room
const b = installCore(new Bus()); b.scanStage.set("t1", Buffer.from(syntheticRoom().buffer).toString("base64"));
const imp = ok(run(b, "scan_import", { stage: "t1", format: "points", units: "mm", name: "room.e57" })); assert.ok(imp.points > 500000);
assert.equal(refusal(run(b, "scan_import", { data: "a b c", format: "rcp" })), "unsupported_format");
const det = ok(run(b, "scan_detect", {}));
assert.deepEqual(det.levels.map((l) => l.z), [0, 3300]); assert.deepEqual([det.counts.wall, det.counts.column, det.counts.pipe, det.counts.floor], [4, 2, 1, 2]);
const all = ok(run(b, "scan_detections", {})).elements;
for (const w of all.filter((e) => e.kind === "wall")) { assert.equal(w.thickness, 200, "wall thickness from paired faces"); near(w.height, 3000, 10, "wall up to the ceiling"); for (const p of [w.start, w.end]) assert.ok([-100, 8100].includes(p[0]) || [-100, 6100].includes(p[1]), `corner joined: ${p}`); }
const rc = all.find((e) => e.kind === "column" && e.shape === "round"); near(rc.diameter, 400, 6, "round column"); near(rc.center[0], 2000, 5, "round x");
const sq = all.find((e) => e.kind === "column" && e.shape === "rect"); near(Math.max(sq.width, sq.depth), 500, 15, "rect long side"); near(Math.min(sq.width, sq.depth), 300, 15, "rect short side");
const pipe = all.find((e) => e.kind === "pipe"); near(pipe.diameter, 150, 6, "pipe diameter"); near(pipe.start[2], 2600, 6, "pipe height");
const upper = all.find((e) => e.kind === "floor" && e.level_z === 3300); assert.equal(upper.thickness, 300, "slab thickness from underside + top");
assert.ok(all.every((e) => e.loa === null || /^LOA[1-5]0$/.test(e.loa)));

// ---------- modelling: agents propose, people apply; provenance; Revit route
const prop = run(b, "scan_to_bim", {}, "agent:surveyor"); assert.ok(prop.ok && prop.proposal, "agent modelling is a proposal");
b.applyProposal(prop.proposal);
const walls = b.model.elements.filter((e) => e.kind === "wall"); assert.equal(walls.length, 4);
assert.ok(walls.every((w) => w.type === "Scan wall 200") && b.model.data.types.wall["Scan wall 200"].thickness === 200);
assert.ok(b.model.data.levels.some((l) => l.elevation === 3300), "upper level added");
const cols = b.model.elements.filter((e) => e.ifc_class === "IfcColumn"); assert.equal(cols.length, 2);
assert.ok(b.model.elements.some((e) => e.ifc_class === "IfcPipeSegment"));
assert.equal(b.extra.im.props[walls[0].id].BIMja_Provenance.Source, "Point cloud room.e57");
const dev = ok(run(b, "scan_deviation", {})); assert.ok(dev.median_rms_mm <= 5, `median rms ${dev.median_rms_mm}`);
const ifc = ok(run(b, "export_ifc", {})); assert.ok(/IFCPIPESEGMENT|IFCCOLUMN/.test(typeof ifc === "string" ? ifc : JSON.stringify(ifc)));
assert.equal(refusal(run(b, "revit_pointcloud", { action: "link", path: "D:/x.e57" })), "bad_arg");
const lk = ok(run(b, "revit_pointcloud", { action: "link", path: "D:/Scans/Site.rcp" })); assert.equal(lk.queued, 1);
const sm = ok(run(b, "revit_pointcloud", { action: "sample", max_points: 50000 })); const outbox = b.extra.revit.outbox.filter((o) => o.op === "pointcloud"); assert.deepEqual(outbox.map((o) => o.action), ["link", "sample"]); assert.equal(outbox[1].max_points, 50000);
// points from the bridge are staged and imported as a proposal (what link.js does on the ack)
b.scanStage.set("revit:9", { data: Buffer.from(new Float32Array([0, 0, 0, 1000, 0, 0, 0, 1000, 0]).buffer).toString("base64"), colors: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9]).toString("base64") });
const rp = run(b, "scan_import", { stage: "revit:9", format: "points", units: "mm", name: "Site.rcp" }, "agent:revit"); assert.ok(rp.proposal); b.applyProposal(rp.proposal);
assert.ok(Object.values(b.extra.scan.clouds).some((c) => c.name === "Site.rcp" && c.source === "revit" && c.count === 3));
// saved project keeps metadata and detections, not the points
const saved = ok(run(b, "save")); assert.ok(saved.extra.scan.detections.SCAN1 && JSON.stringify(saved).length < 2e6);
const b2 = installCore(new Bus()); ok(run(b2, "load_project", { project: saved })); assert.equal(refusal(run(b2, "scan_detect", { scan: "SCAN1" })), "unavailable");

// a slab detected near (not at) an existing level keeps its scanned elevation
{ const bl = installCore(new Bus()); await bl.scanReady;
  const det2 = { elements: [{ id: "F1", kind: "floor", level_z: 100, thickness: 200, boundary: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], rms: 3 }] };
  bl.extra.scan = { clouds: { SCANX: { id: "SCANX", name: "t", count: 1 } }, detections: { SCANX: det2 } };
  const r = ok(run(bl, "scan_to_bim", { scan: "SCANX" })); const el = bl.model.elements.find((x) => x.id === r.elements[0].id);
  const L = bl.model.level(el.level); assert.equal(L.elevation + el.base + el.height, 100, `slab top at scanned 100 mm (got ${L.elevation + el.base + el.height})`); }
// headless runner: scan_import by path works on the first command
{ const { writeFileSync: wf, mkdtempSync } = await import("node:fs"); const os = await import("node:os"); const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(os.tmpdir() + "/bimja-scan-"); wf(dir + "/p.xyz", "0 0 0\n1 0 0\n0 1 0\n");
  wf(dir + "/plan.json", JSON.stringify({ commands: [{ name: "scan_import", args: { path: dir + "/p.xyz", units: "m" } }, { name: "scan_list", args: {} }] }));
  const out = execFileSync(process.execPath, ["skills/bimja/scripts/bimja.mjs", dir + "/plan.json", "--out", dir], { encoding: "utf8" });
  assert.ok(!/cannot read files/.test(out), "runner can read scan files: " + out.slice(0, 300)); }
// ---------- real files (optional)
if (process.argv.includes("--real")) {
  for (const [f, n] of [["/tmp/e57data/reference/bunnyDouble.e57", 30571], ["/tmp/e57data/reference/bunnyInt32.e57", 30571], ["/tmp/e57data/self/ColouredCubeFloat.e57", 7680]]) if (existsSync(f)) { const r = readE57(readFileSync(f)); assert.ok(r.ok && r.count === n, `${f}: ${r.error || r.count}`); }
  if (existsSync("/tmp/lazt/simple.laz")) { const a = readLAS(readFileSync("/tmp/lazt/simple.las")), z = await readLAZ(readFileSync("/tmp/lazt/simple.laz")); assert.equal(z.count, a.count); for (let i = 0; i < a.points.length; i++) assert.equal(z.points[i], a.points[i]); }
  console.log("ok real files");
}
console.log(`ok scan: readers e57/las/ply/pts/ptx/csv/points, detected ${det.counts.wall} walls, ${det.counts.column} columns, ${det.counts.pipe} pipe, levels ${det.levels.map((l) => l.z).join("/")}; modelled with provenance`);
