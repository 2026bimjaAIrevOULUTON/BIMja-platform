// Reads a part of a Cloud-Optimised GeoTIFF: tiled 8-bit pictures, uncompressed or Deflate, with or without horizontal
// differencing, in a WGS 84 / UTM zone. That is how the open Sentinel-2 pictures are stored; anything else is refused
// with the reason. Only the header and the tiles asked for are read. TIFF 6.0 and BigTIFF; GeoTIFF 1.1 for the place.
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };
const no = (m) => { throw new Error(`satellite picture: ${m}`); };

/** Byte ranges of a file on the web. A server that ignores the range is refused, so a whole scene is never downloaded. */
export const httpRanges = (url, signal) => async (from, to) => {
  const r = await fetch(url, { headers: { range: `bytes=${from}-${to - 1}` }, signal }); if (r.status !== 206) { r.body?.cancel().catch(() => {}); no(`the server answered ${r.status}`); }
  return new Uint8Array(await r.arrayBuffer());
};
const inflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());

/** read(from, to) -> Uint8Array. Resolves to {width, height, samples, epsg, origin: [E, N], res: [x, y], read([x0, y0, x1, y1]) -> interleaved bytes}. */
export async function openCog(read) {
  const head = await read(0, 65536), get = async (from, n) => { const b = from + n <= head.length ? head.subarray(from, from + n) : await read(from, from + n); if (b.length < n) no("it ends too early"); return new DataView(b.buffer, b.byteOffset, n); };
  if (head.length < 16) no("it is empty"); const h = await get(0, 16), order = h.getUint16(0), le = order === 0x4949; if (!le && order !== 0x4d4d) no("not a TIFF"); const magic = h.getUint16(2, le), big = magic === 43; if (!big && magic !== 42) no("not a TIFF");
  const long = (v, at) => (big ? Number(v.getBigUint64(at, le)) : v.getUint32(at, le)), ptr = big ? 8 : 4, step = big ? 20 : 12, at = big ? long(h, 8) : h.getUint32(4, le);
  const n = big ? long(await get(at, 8), 0) : (await get(at, 2)).getUint16(0, le); if (n > 4096) no("its header is damaged"); const dir = await get(at + (big ? 8 : 2), n * step), tags = {};
  for (let i = 0; i < n; i++) { const p = i * step, type = dir.getUint16(p + 2, le), count = long(dir, p + 4), len = count * (SIZE[type] || 1), v = p + 4 + ptr; if (len > 1 << 24) no("its header is damaged"); tags[dir.getUint16(p, le)] = { type, count, len, at: len <= ptr ? null : long(dir, v), inline: v }; }
  const values = async (tag) => { const t = tags[tag]; if (!t) return []; const v = t.at === null ? dir : await get(t.at, t.len), o = t.at === null ? t.inline : 0, s = SIZE[t.type];
    return Array.from({ length: t.count }, (_, i) => { const p = o + i * s; return t.type === 12 ? v.getFloat64(p, le) : s === 8 ? Number(v.getBigUint64(p, le)) : s === 4 ? v.getUint32(p, le) : s === 2 ? v.getUint16(p, le) : v.getUint8(p); }); };
  const one = async (tag, other) => (await values(tag))[0] ?? other;
  const width = await one(256), height = await one(257), samples = await one(277, 1), packing = await one(259, 1), predictor = await one(317, 1), tw = await one(322), th = await one(323);
  if ((await values(258)).some((b) => b !== 8)) no("not 8-bit"); if (![1, 8, 32946].includes(packing)) no(`compression ${packing} is not supported`); if (predictor > 2) no(`predictor ${predictor} is not supported`); if (!tw || !th) no("not tiled"); if (samples > 1 && (await one(284, 1)) !== 1) no("its colours are stored apart");
  const [offsets, sizes, scale, tie, keys] = await Promise.all([324, 325, 33550, 33922, 34735].map(values)); if (scale.length < 2 || tie.length < 6) no("it has no place on the earth");
  let epsg = 0; for (let i = 4; i + 3 < keys.length; i += 4) if (keys[i] === 3072 && keys[i + 1] === 0) epsg = keys[i + 3];
  const across = Math.ceil(width / tw);
  const tile = async (i) => { if (!sizes[i]) return null; const raw = await read(offsets[i], offsets[i] + sizes[i]), t = packing === 1 ? raw.slice() : await inflate(raw); if (t.length < tw * th * samples) no("a tile is incomplete");
    if (predictor === 2) for (let y = 0; y < th; y++) for (let k = y * tw * samples + samples, end = (y + 1) * tw * samples; k < end; k++) t[k] += t[k - samples]; return t; };
  return { width, height, samples, epsg, origin: [tie[3] - tie[0] * scale[0], tie[4] + tie[1] * scale[1]], res: [scale[0], scale[1]],
    async read([x0, y0, x1, y1]) {
      const w = x1 - x0, out = new Uint8Array(w * (y1 - y0) * samples), jobs = [];
      for (let ty = Math.floor(y0 / th); ty * th < y1; ty++) for (let tx = Math.floor(x0 / tw); tx * tw < x1; tx++) jobs.push(tile(ty * across + tx).then((t) => { if (!t) return; // an empty tile has no data: zeros
        const a = Math.max(x0, tx * tw), b = Math.min(x1, (tx + 1) * tw); for (let y = Math.max(y0, ty * th); y < Math.min(y1, (ty + 1) * th); y++) { const s = ((y - ty * th) * tw + a - tx * tw) * samples; out.set(t.subarray(s, s + (b - a) * samples), ((y - y0) * w + a - x0) * samples); } }));
      await Promise.all(jobs); return out;
    } };
}
