// DWG reading for site plans. LibreDWG compiled to WebAssembly (@mlightcad/libredwg-web, GPL-3.0) is a separately
// licensed, optional module: it is fetched only when a DWG is opened, the same way the GPL Blender worker stays outside
// src/. Without it, DXF still works and the error says how to get the DWG reader.
// Output: the neutral entity list of siteplan.js ({type, layer, pts, closed?, r?, text?, h?, block?}) and $INSUNITS.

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
    // No slash at the end: the reader adds its own, and the CDN has no file at "wasm//…". On Windows a file path has no slash before the drive.
    const wasmDir = isNode ? decodeURIComponent(new URL("../../node_modules/@mlightcad/libredwg-web/wasm", import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, "") : `${CDN}wasm`;
    const { dwgEntities } = await import("./dwg-map.js"); // the entity mapping loads with the reader, not in the first load
    lib = { mod, dwg: await mod.LibreDwg.create(wasmDir), map: dwgEntities };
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
  return { ok: true, entities: lib.map(db), units: db.header?.INSUNITS ?? db.header?.insUnits ?? null, version: head };
}

/** The whole database of a DWG, for a linked drawing (src/site/dwg-links.js): layers, blocks, model space, and the path of every DWG it refers to itself. */
export function readDWGdb(u8) {
  if (!lib) return readDWG(u8); // says that the reader is loading, or why it could not
  const head = String.fromCharCode(...u8.slice(0, 6)); if (!/^AC10\d\d/.test(head)) return { ok: false, error: "not a DWG file (no AC10xx version header)" };
  const { mod, dwg: L } = lib; let raw;
  try {
    raw = L.dwg_read_data(u8, mod.Dwg_File_Type.DWG); if (!raw) return { ok: false, error: "DWG could not be read" };
    const db = L.convert(raw), xrefs = {}, get = (h, k) => { try { return L.dwg_dynapi_entity_data(h, k); } catch { return null; } };
    for (const h of L.dwg_getall_BLOCK_HEADER(raw)) if (get(h, "blkisxref") || get(h, "xrefoverlaid")) xrefs[String(get(h, "name")).toUpperCase()] = String(get(h, "xref_pname") || "");
    return { ok: true, db, xrefs, total: L.dwg_getall_entities_in_model_space(raw).length, units: db.header?.INSUNITS ?? null, version: head };
  } catch (e) { return { ok: false, error: `DWG could not be read: ${e.message}` }; } finally { if (raw) try { L.dwg_free(raw); } catch { /* already freed */ } }
}
