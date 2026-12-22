// Invented Sentinel-2 scenes for tests: a green ground with one red 10 m pixel at a known place, and scene classes that
// are clear, cloudy or missing. No real place is shown.
import { writeArrayBuffer } from "geotiff"; import { toUtm } from "../../src/geo/utm.js";
export const SIZE = 1200;
export function scene({ lat, lon, mark, cls = 4, covers = true }) {
  const zone = Math.floor((lon + 180) / 6) + 1, epsg = (lat < 0 ? 32700 : 32600) + zone, u = toUtm(lat, lon, zone), E0 = Math.round(u.E / 10) * 10 - (covers ? 6000 : 500), N1 = Math.round(u.N / 10) * 10 + 6000;
  const tif = (values, width, bands, res) => writeArrayBuffer(values, { width, height: width, SamplesPerPixel: bands, BitsPerSample: Array(bands).fill(8), PhotometricInterpretation: bands === 3 ? 2 : 1, ModelPixelScale: [res, res, 0], ModelTiepoint: [0, 0, 0, E0, N1, 0], GTModelTypeGeoKey: 1, GTRasterTypeGeoKey: 1, ProjectedCSTypeGeoKey: epsg });
  const rgb = new Uint8Array(SIZE * SIZE * 3); for (let i = 0; i < rgb.length; i += 3) { rgb[i] = 30; rgb[i + 1] = 110; rgb[i + 2] = 40; }
  if (mark) { const m = toUtm(mark.lat, mark.lon, zone), k = 3 * (Math.floor((N1 - m.N) / 10) * SIZE + Math.floor((m.E - E0) / 10)); rgb[k] = 250; rgb[k + 1] = 0; rgb[k + 2] = 0; }
  return { picture: tif(rgb, SIZE, 3, 10), classes: tif(new Uint8Array((SIZE / 2) ** 2).fill(cls), SIZE / 2, 1, 20) };
}
export const item = (id, date, cloud) => ({ id, properties: { datetime: `${date}T05:30:00Z`, "eo:cloud_cover": cloud }, assets: { visual: { href: `https://sentinel.test/${id}/TCI.tif` }, scl: { href: `https://sentinel.test/${id}/SCL.tif` } } });
