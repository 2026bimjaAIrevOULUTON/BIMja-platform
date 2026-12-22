// The latest clear satellite picture of a site, without a key: Copernicus Sentinel-2 (10 m per pixel, a new pass every
// few days). Scenes come from the Earth Search catalogue; pictures are Cloud-Optimised GeoTIFFs in the AWS Open Data
// programme, of which only the part around the site is read. Loaded on demand. Shows what stands around a site and when;
// 10 m pixels are too coarse to set out from. Testable headless: pass `fetch` and `open`.
import { toUtm, fromUtm, latLonToLocal } from "./utm.js";
import { openCog, httpRanges } from "./cog.js";

export const SEARCH = "https://earth-search.aws.element84.com/v1/search";
export const PIXEL_M = 10;
const HIDDEN = new Set([0, 3, 8, 9, 10]); // scene classes that hide the ground: no data, cloud shadow, cloud (two), thin cirrus
const CLEAR = 0.02, DAY = 86400000;

export const sceneQuery = ({ lat, lon }, now = Date.now()) => ({ collections: ["sentinel-2-l2a"], intersects: { type: "Point", coordinates: [lon, lat] }, datetime: `${new Date(now - 365 * DAY).toISOString()}/${new Date(now).toISOString()}`, query: { "eo:cloud_cover": { lt: 60 } }, sortby: [{ field: "properties.datetime", direction: "desc" }], limit: 80 });

/** Search answer -> [{id, date, cloud_pct, picture, classes}], newest first. */
export function scenes(json) {
  const https = (u) => (/^https:\/\//.test(u || "") ? u : null);
  return (Array.isArray(json?.features) ? json.features : []).map((f) => ({ id: String(f.id), date: String(f.properties?.datetime || ""), cloud_pct: +f.properties?.["eo:cloud_cover"], picture: https(f.assets?.visual?.href), classes: https(f.assets?.scl?.href) }))
    .filter((s) => s.picture && s.classes && Number.isFinite(Date.parse(s.date))).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/** The pixels of a UTM picture within radius_m of the site: {window, bounds: [E0, N0, E1, N1], epsg}, or null where the picture does not reach that far. */
export function windowOf(image, { lat, lon }, radius_m) {
  const { epsg } = image; if (!((epsg > 32600 && epsg <= 32660) || (epsg > 32700 && epsg <= 32760))) return null;
  const { E, N } = toUtm(lat, lon, epsg % 100), n = epsg > 32700 && lat >= 0 ? N + 1e7 : epsg < 32700 && lat < 0 ? N - 1e7 : N;
  const [ox, oy] = image.origin, [sx, sy] = image.res;
  const window = [Math.floor((E - radius_m - ox) / sx), Math.floor((oy - n - radius_m) / sy), Math.ceil((E + radius_m - ox) / sx), Math.ceil((oy - n + radius_m) / sy)];
  if (window[0] < 0 || window[1] < 0 || window[2] > image.width || window[3] > image.height) return null;
  return { window, epsg, bounds: [ox + window[0] * sx, oy - window[3] * sy, ox + window[2] * sx, oy - window[1] * sy] };
}

const openUrl = (url, signal) => openCog(httpRanges(url, signal));

/** Newest scene whose ground around the site is clear; if none is, the clearest of those looked at. A scene that cannot be read is passed over. */
export async function latestPicture(geo, radius_m, { fetch: get = fetch, open = openUrl, now = Date.now(), signal, tries = 12 } = {}) {
  const L = geo.location; const res = await get(SEARCH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sceneQuery(L, now)), signal });
  if (!res.ok) throw new Error(`satellite catalogue answered ${res.status}`);
  const part = async (url, use) => { try { const im = await open(url, signal), w = windowOf(im, L, radius_m); return w && use(await im.read(w.window), w, im.samples); } catch (e) { if (signal?.aborted) throw e; return null; } }; // null: unreadable, or it does not reach that far
  const picture = ({ s, hidden }) => part(s.picture, (px, { window, epsg, bounds }, n) => {
    if (n < 3) return null; const width = window[2] - window[0], height = window[3] - window[1], rgba = new Uint8ClampedArray(width * height * 4); for (let i = 0; i < width * height; i++) { rgba[4 * i] = px[n * i]; rgba[4 * i + 1] = px[n * i + 1]; rgba[4 * i + 2] = px[n * i + 2]; rgba[4 * i + 3] = 255; }
    return { rgba, width, height, epsg, bounds, date: s.date.slice(0, 10), scene: s.id, hidden_pct: Math.round(hidden * 100), attribution: `Contains modified Copernicus Sentinel data ${s.date.slice(0, 4)} · Earth Search` };
  });
  const cloudy = [];
  for (const s of scenes(await res.json()).slice(0, tries)) {
    const hidden = await part(s.classes, (cls) => { let n = 0; for (const c of cls) if (HIDDEN.has(c)) n++; return n / cls.length; }); if (hidden === null) continue;
    if (hidden > CLEAR) { cloudy.push({ s, hidden }); continue; } const pic = await picture({ s, hidden }); if (pic) return pic;
  }
  for (const c of cloudy.sort((a, b) => a.hidden - b.hidden)) { const pic = await picture(c); if (pic) return pic; }
  throw new Error("no satellite picture of this place could be read");
}

/** The picture as a grid in project metres (rows from the north): {positions: [[x, y]], uvs, cells}. Bends with the map projection, so it stays true over kilometres. */
export function drape(pic, geo, cells = 8) {
  const [E0, N0, E1, N1] = pic.bounds, positions = [], uvs = [];
  for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) { const u = i / cells, v = 1 - j / cells, p = fromUtm(E0 + u * (E1 - E0), N0 + v * (N1 - N0), pic.epsg % 100, pic.epsg > 32700); positions.push(latLonToLocal(geo, p.lat, p.lon)); uvs.push([u, v]); }
  return { positions, uvs, cells };
}
