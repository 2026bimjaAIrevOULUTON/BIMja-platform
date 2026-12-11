// DWG reading for site plans. LibreDWG compiled to WebAssembly (@mlightcad/libredwg-web, GPL-3.0) is a separately
// licensed, optional module: it is fetched only when a DWG is opened, the same way the GPL Blender worker stays outside
// src/. Without it, DXF still works and the error says how to get the DWG reader.
// Output: the neutral entity list of siteplan.js ({type, layer, pts, closed?, r?, text?, h?, block?}) and $INSUNITS.

import { bulgePts } from "./siteplan.js";

let lib = null, loading = null, loadError = null;
export const DWG_READER = "@mlightcad/libredwg-web@0.9.11";
const CDN = `https://cdn.jsdelivr.net/npm/${DWG_READER}/`;

/** Start (or reuse) loading the reader. Resolves true when DWG files can be read. */
export function loadDWG(from) {
  if (lib) return Promise.resolve(true);
  loading ||= (async () => {
    const isNode = typeof process !== "undefined" && !!process.versions?.node;
    // Browser: the pinned build from the npm CDN, fetched only when a DWG is opened. Node: the installed package.
    const spec = from || (isNode ? "@mlightcad/libredwg-web" : `${CDN}dist/libredwg-web.js`);
    const mod = await import(/* @vite-ignore */ spec);
    const wasmDir = isNode ? new URL("../../node_modules/@mlightcad/libredwg-web/wasm/", import.meta.url).pathname : `${CDN}wasm/`;
    lib = { mod, dwg: await mod.LibreDwg.create(wasmDir) };
    return true;
  })().catch((e) => { loadError = e; loading = null; throw e; });
  return loading;
}
export const dwgReady = () => !!lib;

/** Read a DWG (Uint8Array) into site plan entities. Synchronous once loadDWG() has resolved. */
export function readDWG(u8) {
  if (!lib) {
    loadDWG().catch(() => {});
    return { ok: false, code: "unavailable", error: loadError ? `the DWG reader could not load (${loadError.message}); save the drawing as DXF, or install @mlightcad/libredwg-web (GPL-3.0)` : "the DWG reader is loading (about 10 MB, once per session): run the command again in a moment, or save the drawing as DXF" };
  }
  const head = String.fromCharCode(...u8.slice(0, 6)); if (!/^AC10\d\d/.test(head)) return { ok: false, error: "not a DWG file (no AC10xx version header)" };
  const { mod, dwg: L } = lib; let raw;
  try { raw = L.dwg_read_data(u8, mod.Dwg_File_Type.DWG); } catch (e) { return { ok: false, error: `DWG could not be read: ${e.message}` }; }
  if (!raw) return { ok: false, error: "DWG could not be read" };
  let db; try { db = L.convert(raw); } finally { try { L.dwg_free(raw); } catch { /* already freed */ } }
  return { ok: true, entities: dwgEntities(db), units: db.header?.INSUNITS ?? db.header?.insUnits ?? null, version: head };
}

const P = (p) => (p ? [+p.x, +p.y, +(p.z || 0)] : null);
/** DwgDatabase (libredwg-web convert()) → neutral entities. Model space only; block inserts are kept as points. */
export function dwgEntities(db) {
  const out = []; const ents = db.entities || [];
  for (const e of ents) {
    const layer = String(e.layer || "0"); const t = String(e.type || "").toUpperCase();
    if (t === "LINE") out.push({ type: "line", layer, pts: [P(e.startPoint), P(e.endPoint)] });
    else if (t === "LWPOLYLINE") { const vs = e.vertices || [], closed = !!(e.flag & 1 || e.closed);
      out.push({ type: "polyline", layer, closed, pts: bulgePts(vs.map((v) => [+v.x, +v.y, +(e.elevation || 0)]), vs.map((v) => +v.bulge || 0), closed) }); }
    else if (t === "POLYLINE2D" || t === "POLYLINE3D" || t === "POLYLINE") { if (e.flag & 16 || e.flag & 64) continue; // polygon meshes and polyface meshes are not site plan linework (as in the DXF reader)
      const vs = (e.vertices || []).filter((v) => !(v.flag & 128)), closed = !!(e.flag & 1 || e.closed), z2 = t === "POLYLINE2D" ? +(e.elevation || 0) : null;
      out.push({ type: "polyline", layer, closed, pts: bulgePts(vs.map((v) => { const p = P(v.point || v); if (z2 !== null && !+(v.z || 0)) p[2] = z2; return p; }), vs.map((v) => (t === "POLYLINE3D" ? 0 : +v.bulge || 0)), closed) }); }
    else if (t === "CIRCLE") out.push({ type: "circle", layer, pts: [P(e.center)], r: +e.radius });
    else if (t === "ARC") { const c = e.center, r = +e.radius; let a0 = +e.startAngle, a1 = +e.endAngle; if (a1 < a0) a1 += 2 * Math.PI; const n = Math.max(2, Math.ceil((a1 - a0) / 0.17));
      out.push({ type: "polyline", layer, closed: false, pts: Array.from({ length: n + 1 }, (_, k) => { const a = a0 + ((a1 - a0) * k) / n; return [c.x + r * Math.cos(a), c.y + r * Math.sin(a), +(c.z || 0)]; }) }); }
    else if (t === "TEXT" || t === "MTEXT") { const s = String(e.text ?? e.contents ?? "").replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;|[{}]/g, "").trim(); const at = P(e.startPoint || e.insertionPoint || e.position);
      if (s && at) out.push({ type: "text", layer, pts: [at], text: s, h: +(e.textHeight || e.height || 0) }); }
    else if (t === "POINT") out.push({ type: "point", layer, pts: [P(e.position || e.point)] });
    else if (t === "INSERT") out.push({ type: "insert", layer, block: String(e.name || e.blockName || ""), pts: [P(e.insertionPoint || e.position)] });
  }
  return out.filter((e) => e.pts.length && e.pts.every((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1])));
}
