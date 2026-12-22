// Invented Sentinel-2 scenes for tests: a green ground with one red 10 m pixel at a known place, and scene classes that
// are clear, cloudy or missing. No real place is shown.
import { deflateSync } from "node:zlib"; import { toUtm } from "../../src/geo/utm.js";
export const SIZE = 1200;
/** A tiled 8-bit GeoTIFF, differenced and deflated like the real pictures; big: BigTIFF; packed: false leaves it uncompressed. */
export function tiff(values, width, bands, res, [E0, N1], epsg, { big = false, packed = true, tile = 256 } = {}) {
  const n = Math.ceil(width / tile), tiles = []; for (let ty = 0; ty < n; ty++) for (let tx = 0; tx < n; tx++) { const t = Buffer.alloc(tile * tile * bands); for (let y = 0; y < tile && ty * tile + y < width; y++) { const from = ((ty * tile + y) * width + tx * tile) * bands; Buffer.from(values.buffer, from, Math.min(tile, width - tx * tile) * bands).copy(t, y * tile * bands); if (packed) for (let k = tile * bands - 1; k >= bands; k--) t[y * tile * bands + k] -= t[y * tile * bands + k - bands]; } tiles.push(packed ? deflateSync(t) : t); }
  const u16 = (a) => { const b = Buffer.alloc(a.length * 2); a.forEach((v, i) => b.writeUInt16LE(v, i * 2)); return [3, a.length, b]; }, u32 = (a) => { const b = Buffer.alloc(a.length * 4); a.forEach((v, i) => b.writeUInt32LE(v, i * 4)); return [4, a.length, b]; }, f64 = (a) => { const b = Buffer.alloc(a.length * 8); a.forEach((v, i) => b.writeDoubleLE(v, i * 8)); return [12, a.length, b]; };
  const make = (offsets) => { const tags = [[256, u32([width])], [257, u32([width])], [258, u16(Array(bands).fill(8))], [259, u16([packed ? 8 : 1])], [262, u16([bands === 3 ? 2 : 1])], [277, u16([bands])], [284, u16([1])], [317, u16([packed ? 2 : 1])], [322, u16([tile])], [323, u16([tile])], [324, u32(offsets)], [325, u32(tiles.map((t) => t.length))], [33550, f64([res, res, 0])], [33922, f64([0, 0, 0, E0, N1, 0])], [34735, u16([1, 1, 0, 1, 3072, 0, 1, epsg])]];
    const P = big ? 8 : 4, S = big ? 20 : 12, start = big ? 16 : 8, dir = Buffer.alloc((big ? 8 : 2) + tags.length * S + P), extra = []; let end = start + dir.length; big ? dir.writeBigUInt64LE(BigInt(tags.length)) : dir.writeUInt16LE(tags.length);
    tags.forEach(([tag, [type, count, data]], i) => { const p = (big ? 8 : 2) + i * S; dir.writeUInt16LE(tag, p); dir.writeUInt16LE(type, p + 2); big ? dir.writeBigUInt64LE(BigInt(count), p + 4) : dir.writeUInt32LE(count, p + 4); if (data.length <= P) data.copy(dir, p + 4 + P); else { big ? dir.writeBigUInt64LE(BigInt(end), p + 4 + P) : dir.writeUInt32LE(end, p + 4 + P); extra.push(data); end += data.length; } });
    const h = Buffer.alloc(start); h.write("II"); h.writeUInt16LE(big ? 43 : 42, 2); if (big) { h.writeUInt16LE(8, 4); h.writeBigUInt64LE(16n, 8); } else h.writeUInt32LE(8, 4); return Buffer.concat([h, dir, ...extra]); };
  const size = make(tiles.map(() => 0)).length; let at = size; const offsets = tiles.map((t) => { const o = at; at += t.length; return o; }); return Buffer.concat([make(offsets), ...tiles]);
}
export function scene({ lat, lon, mark, cls = 4, covers = true }) {
  const zone = Math.floor((lon + 180) / 6) + 1, epsg = (lat < 0 ? 32700 : 32600) + zone, u = toUtm(lat, lon, zone), E0 = Math.round(u.E / 10) * 10 - (covers ? 6000 : 500), N1 = Math.round(u.N / 10) * 10 + 6000;
  const tif = (values, width, bands, res) => tiff(values, width, bands, res, [E0, N1], epsg);
  const rgb = new Uint8Array(SIZE * SIZE * 3); for (let i = 0; i < rgb.length; i += 3) { rgb[i] = 30; rgb[i + 1] = 110; rgb[i + 2] = 40; }
  if (mark) { const m = toUtm(mark.lat, mark.lon, zone), k = 3 * (Math.floor((N1 - m.N) / 10) * SIZE + Math.floor((m.E - E0) / 10)); rgb[k] = 250; rgb[k + 1] = 0; rgb[k + 2] = 0; }
  return { picture: tif(rgb, SIZE, 3, 10), classes: tif(new Uint8Array((SIZE / 2) ** 2).fill(cls), SIZE / 2, 1, 20) };
}
export const item = (id, date, cloud) => ({ id, properties: { datetime: `${date}T05:30:00Z`, "eo:cloud_cover": cloud }, assets: { visual: { href: `https://sentinel.test/${id}/TCI.tif` }, scl: { href: `https://sentinel.test/${id}/SCL.tif` } } });
