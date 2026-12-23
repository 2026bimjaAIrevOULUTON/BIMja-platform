// Reads a linked DWG off the page's own thread, so that a drawing of millions of lines does not freeze the app.
// In: { id, bytes: ArrayBuffer, scale }. Out: { id, ok, file, scene } with the linework handed over, not copied, or { id, ok: false, error, code }.
import { loadDWG } from "./dwg.js";
import { parseLink } from "./dwg-read.js";

onmessage = async (e) => {
  const { id, bytes, scale, layers, keepOff, most } = e.data;
  try { await loadDWG(); const r = parseLink(new Uint8Array(bytes), { scale, layers, keepOff, most }); postMessage({ id, ok: true, file: r.file, scene: r.scene }, r.scene.layers.flatMap((l) => [l.segs.buffer, l.cols.buffer])); }
  catch (err) { postMessage({ id, ok: false, error: err.message, code: err.code }); }
};
