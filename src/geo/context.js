// Map context around a located project: OpenStreetMap raster tiles draped on the ground, and OSM building
// footprints (Overpass API) extruded to their tagged height. Context only: never part of the BIM model or its IFC.
// Pure functions here (tested headless); fetching and drawing live in the browser UI.
import { latLonToLocal } from "./utm.js";

export const OSM_TILES = { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "© OpenStreetMap contributors", maxZoom: 19 };
// Satellite pictures. Esri's terms ask for an ArcGIS account and a key with every request (location.arcgis.com/help/licensing-and-attribution),
// so each person uses their own key. Tiles are z/y/x.
export const SAT_TILES = { service: "https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer", attribution: "Powered by Esri | Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community", maxZoom: 18 };
// The whole region as NASA's VIIRS saw it on one day. Coarse (250 m), so it shows weather, smoke and floods around a site, never the site itself. Tiles are z/y/x.
export const NASA_TILES = { service: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default", attribution: "NASA GIBS/ESDIS, VIIRS NOAA-20", maxZoom: 9, minRadius: 60000 };
export const nasaDay = (days_ago = 1, now = Date.now()) => new Date(now - days_ago * 86400000).toISOString().slice(0, 10);
export const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
export const lat2y = (lat, z) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
export const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
export const y2lat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };

/** Tiles covering a radius (m) around the located origin; each tile with its four corners in local metres. */
export function tilesAround(geo, radius_m = 400, zoom = null, { satelliteKey = null, nasaDate = null } = {}) {
  const sat = !!satelliteKey, SRC = nasaDate ? NASA_TILES : sat ? SAT_TILES : OSM_TILES, url = nasaDate ? `${NASA_TILES.service}/${nasaDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg` : sat ? `${SAT_TILES.service}/tile/{z}/{y}/{x}?token=${encodeURIComponent(satelliteKey)}` : OSM_TILES.url;
  const { lat, lon } = geo.location; const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180));
  const z = zoom ?? Math.max(nasaDate ? 6 : 12, Math.min(nasaDate ? NASA_TILES.maxZoom : 18, Math.round(Math.log2(mpp / (radius_m / 600))) + (sat ? 1 : 0)));
  const cx = lon2x(lon, z), cy = lat2y(lat, z); const span = radius_m / (mpp / 2 ** z) / 256;
  const out = [];
  for (let ty = Math.floor(cy - span); ty <= Math.floor(cy + span); ty++) for (let tx = Math.floor(cx - span); tx <= Math.floor(cx + span); tx++) {
    const corner = (x, y) => latLonToLocal(geo, y2lat(y, z), x2lon(x, z));
    out.push({ z, x: tx, y: ty, url: url.replace("{z}", z).replace("{x}", tx).replace("{y}", ty), nw: corner(tx, ty), ne: corner(tx + 1, ty), se: corner(tx + 1, ty + 1), sw: corner(tx, ty + 1) });
  }
  return { zoom: z, tiles: out, attribution: SRC.attribution };
}

/** Whether Esri really has zoom z for these tiles (its Tile Map answer); anything unclear counts as no, because missing tiles come back as "not available" pictures. */
export async function sharperTiles(geo, radius_m, z, satelliteKey, get = fetch) {
  const T = tilesAround(geo, radius_m, z, { satelliteKey }), xs = T.tiles.map((t) => t.x), ys = T.tiles.map((t) => t.y), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x + 1, h = Math.max(...ys) - y + 1;
  try { const r = await get(`${SAT_TILES.service}/tilemap/${z}/${y}/${x}/${w}/${h}?f=json&token=${encodeURIComponent(satelliteKey)}`); if (!r.ok) return []; const m = await r.json(), l = m.location;
    return l?.left === x && l?.top === y && l?.width === w && l?.height === h && m.data?.length === w * h && m.data.every((v) => v === 1) ? T.tiles : []; } catch { return []; }
}

/** Overpass QL for buildings within a radius of the location. */
export const overpassQuery = (geo, radius_m = 400) => `[out:json][timeout:25];(way["building"](around:${Math.round(radius_m)},${geo.location.lat},${geo.location.lon});relation["building"](around:${Math.round(radius_m)},${geo.location.lat},${geo.location.lon}););out geom;`;

/** Overpass JSON -> [{id, name, outline:[[x,y] m], height_m, min_height_m}] in local metres; skips footprints over `exclude` (a local bbox). */
export function osmBuildings(json, geo, { exclude = null, default_height_m = 9, level_m = 3.2 } = {}) {
  const out = []; const els = Array.isArray(json?.elements) ? json.elements : [];
  const h = (t) => { const v = parseFloat(String(t?.height ?? "").replace(",", ".")); if (Number.isFinite(v) && v > 0 && v < 1000) return v; const l = parseFloat(t?.["building:levels"]); return Number.isFinite(l) && l > 0 && l < 300 ? l * level_m : default_height_m; };
  const mh = (t) => { const v = parseFloat(t?.min_height); if (Number.isFinite(v) && v >= 0) return v; const l = parseFloat(t?.["building:min_level"]); return Number.isFinite(l) && l >= 0 ? l * level_m : 0; };
  const ring = (geom) => (Array.isArray(geom) ? geom.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon)).map((p) => latLonToLocal(geo, p.lat, p.lon)) : []);
  const push = (id, tags, pts) => {
    if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts = pts.slice(0, -1); if (pts.length < 3 || pts.length > 2000) return;
    const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
    if (exclude && c[0] > exclude[0] && c[0] < exclude[2] && c[1] > exclude[1] && c[1] < exclude[3]) return;
    const H = h(tags), m = Math.min(mh(tags), H - 0.5); out.push({ id, name: String(tags?.name || "").slice(0, 80), outline: pts.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]), height_m: +H.toFixed(2), min_height_m: +Math.max(0, m).toFixed(2) });
  };
  for (const e of els) {
    if (e.type === "way" && e.tags?.building) push(`w${e.id}`, e.tags, ring(e.geometry));
    else if (e.type === "relation" && e.tags?.building && Array.isArray(e.members)) for (const [k, m] of e.members.entries()) if (m.role === "outer" && m.type === "way") push(`r${e.id}.${k}`, e.tags, ring(m.geometry));
  }
  return out;
}
