// The newest clear satellite picture: cloudy, partial and unreadable scenes are passed over, and what the picture shows
// lands on its true coordinates in project metres, north and south of the equator and for a turned building.
import assert from "node:assert/strict"; import { fromArrayBuffer } from "geotiff";
import { Bus } from "../src/core/bus.js"; import { installCore } from "../src/core/handlers.js"; import { latestPicture, drape, sceneQuery, scenes } from "../src/geo/sentinel.js"; import { localToLatLon } from "../src/geo/utm.js"; import { tilesAround, sharperTiles, nasaDay } from "../src/geo/context.js";
import { scene, item } from "./fixtures/sentinel.mjs";
const NOW = Date.parse("2026-12-20T00:00:00Z"); let worst = 0;
for (const [lat, lon, orient] of [[10.5, 20.5, 0], [10.5, 20.5, 37], [-33.2, 20.9, 12]]) {
  const bus = installCore(new Bus()); assert.ok(bus.execute({ name: "geolocate", args: { lat, lon, orient_deg: orient }, actor: "human" }).ok); const geo = bus.extra.geo, at = [430, -270], mark = localToLatLon(geo, ...at);
  const files = { cloudy: scene({ lat, lon, cls: 9 }), edge: scene({ lat, lon, covers: false }), clear: scene({ lat, lon, mark }), older: scene({ lat, lon }) }, opened = [];
  const list = [item("older", "2026-11-01", 1), item("clear", "2026-12-08", 20), item("cloudy", "2026-12-18", 5), item("edge", "2026-12-16", 0), item("broken", "2026-12-13", 0)];
  const open = async (url) => { const [, id, f] = /test\/(\w+)\/(\w+)/.exec(url); opened.push(`${id}/${f}`); if (!files[id]) throw new Error("unreadable"); return fromArrayBuffer(f === "TCI" ? files[id].picture : files[id].classes); };
  const pic = await latestPicture(geo, 1500, { now: NOW, open, fetch: async () => ({ ok: true, json: async () => ({ features: list }) }) });
  assert.equal(pic.date, "2026-12-08"); assert.equal(pic.hidden_pct, 0); assert.deepEqual(opened, ["cloudy/SCL", "edge/SCL", "broken/SCL", "clear/SCL", "clear/TCI"], "newest first, stops at the first clear one, reads one picture");
  let k = -1; for (let i = 0; i < pic.width * pic.height; i++) if (pic.rgba[4 * i] > 200) { assert.equal(k, -1); k = i; } assert.ok(k >= 0, "the marker is in the picture");
  const u = ((k % pic.width) + 0.5) / pic.width, v = (Math.floor(k / pic.width) + 0.5) / pic.height, D = drape(pic, geo), n = D.cells + 1, i = Math.min(D.cells - 1, Math.floor(u * D.cells)), j = Math.min(D.cells - 1, Math.floor(v * D.cells)), fu = u * D.cells - i, fv = v * D.cells - j, P = (a, b) => D.positions[b * n + a];
  const spot = [0, 1].map((c) => (1 - fv) * ((1 - fu) * P(i, j)[c] + fu * P(i + 1, j)[c]) + fv * ((1 - fu) * P(i, j + 1)[c] + fu * P(i + 1, j + 1)[c])), off = Math.hypot(spot[0] - at[0], spot[1] - at[1]); worst = Math.max(worst, off); assert.ok(off <= 7.1, `marker ${off.toFixed(1)} m from where it is (half a pixel's diagonal is 7.1 m)`);
  const none = await latestPicture(geo, 1500, { now: NOW, open, fetch: async () => ({ ok: true, json: async () => ({ features: [list[2]] }) }) }); assert.equal(none.hidden_pct, 100, "only a cloudy one: shown, and said so");
  await assert.rejects(latestPicture(geo, 1500, { now: NOW, open, fetch: async () => ({ ok: true, json: async () => ({ features: [] }) }) }), /no satellite picture/); await assert.rejects(latestPicture(geo, 1500, { now: NOW, open, fetch: async () => ({ ok: false, status: 503 }) }), /503/);
  // NASA's daily picture and Esri's sharper zoom
  const nasa = tilesAround(geo, 60000, null, { nasaDate: nasaDay(1, NOW) }); assert.ok(nasa.tiles.length <= 36 && nasa.tiles.every((t) => t.url === `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/2026-12-19/GoogleMapsCompatible_Level9/${t.z}/${t.y}/${t.x}.jpg` && t.z <= 9), JSON.stringify(nasa.tiles[0]));
  const map = (value, shift = 0) => async (url) => { const [, z, y, x, w, h] = /tilemap\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)/.exec(url); assert.equal(z, "19"); return { ok: true, json: async () => ({ location: { left: +x + shift, top: +y, width: +w, height: +h }, data: Array(w * h).fill(value) }) }; };
  assert.ok((await sharperTiles(geo, 250, 19, "k", map(1))).length >= 4); for (const no of [map(0), map(1, 1), async () => ({ ok: false }), async () => { throw new Error("offline"); }]) assert.deepEqual(await sharperTiles(geo, 250, 19, "k", no), []);
}
assert.deepEqual(scenes({ features: [{ id: "x", properties: { datetime: "2026-01-01" }, assets: { visual: { href: "javascript:1" }, scl: { href: "https://a" } } }] }), []); assert.deepEqual(scenes(null), []); assert.deepEqual(sceneQuery({ lat: 1, lon: 2 }, NOW).intersects.coordinates, [2, 1]);
console.log(`ok sentinel: newest clear picture, cloud and edges passed over, marker within ${worst.toFixed(1)} m (10 m pixels), NASA day, sharper tiles only when Esri has them`);
