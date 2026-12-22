// Design wind speed and pressure to IS 875 (Part 3): 2015, Wind Loads: the parts a wall and frame check needs.
// Own implementation of the formulas and factors; the standard itself is not reproduced. Clause numbers are given so
// an engineer can check each step. Not covered here: roof coefficients (Tables 6 to 23), topography (k3 is an
// input), interference, and the dynamic response of slender buildings (clause 9), which is flagged instead.
const bad = (m) => { throw Object.assign(new Error(m), { code: "bad_arg" }); };
export const lerp = (xs, ys, x) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]); return ys.at(-1); };

export const ZONES = [33, 39, 44, 47, 50, 55]; // basic wind speeds Vb, m/s (Fig. 1)
export const TERRAIN = { 1: { name: "Open sea coast, flat treeless plains", z0: 0.002 }, 2: { name: "Open land, scattered obstructions 1.5 to 10 m", z0: 0.02 }, 3: { name: "Suburbs, towns, industrial areas, up to 10 m high", z0: 0.2 }, 4: { name: "City centre, many tall close buildings", z0: 2 } };
const HEIGHTS = [10, 15, 20, 30, 50, 100, 150, 200, 250, 300]; // Table 2, k2 (gust speed)
const K2 = { 1: [1.05, 1.09, 1.12, 1.15, 1.2, 1.26, 1.3, 1.32, 1.34, 1.35], 2: [1, 1.05, 1.07, 1.12, 1.17, 1.24, 1.28, 1.3, 1.32, 1.34], 3: [0.91, 0.97, 1.01, 1.06, 1.12, 1.2, 1.24, 1.27, 1.29, 1.31], 4: [0.8, 0.8, 0.8, 0.97, 1.1, 1.2, 1.24, 1.27, 1.28, 1.3] };
export const k2 = (z, terrain) => lerp(HEIGHTS, K2[terrain], z);
/** Table 1: probability factor by design life (years) and basic wind speed. */
export const LIVES = { 50: "General buildings, 50 years", 100: "Important buildings, 100 years", 25: "Low hazard, 25 years", 5: "Temporary, 5 years" };
const K1 = { 50: [1, 1, 1, 1, 1, 1], 100: [1.05, 1.06, 1.07, 1.07, 1.08, 1.08], 25: [0.94, 0.92, 0.91, 0.9, 0.9, 0.89], 5: [0.82, 0.76, 0.73, 0.71, 0.7, 0.67] };
export const k1 = (life, vb) => lerp(ZONES, K1[life], vb);
/** Mean wind profile over the terrain (clause 6.4 roughness lengths): the shape of the wind that enters the tunnel. */
export const profile = (z, terrain, H) => { const { z0 } = TERRAIN[terrain]; return Math.log((Math.max(0, z) + z0) / z0) / Math.log((H + z0) / z0); };
export const areaFactor = (m2) => lerp([10, 25, 100], [1, 0.9, 0.8], m2); // Ka, Table 4
export const OPENINGS = { 0.2: "Closed building, openings up to 5%", 0.5: "Openings 5 to 20% of the wall", 0.7: "Openings over 20%" }; // Cpi, clause 7.3.2

/** Everything that turns a height into a design pressure. */
export function designWind({ vb, terrain = 2, life = 50, k3 = 1, k4 = 1, cyclonic = false, cpi = 0.2 } = {}) {
  vb = +vb; terrain = +terrain; life = +life; k3 = +k3; k4 = +k4; cpi = Math.abs(+cpi);
  if (!(vb >= 20 && vb <= 90)) bad("vb: basic wind speed between 20 and 90 m/s"); if (!TERRAIN[terrain]) bad("terrain: category 1, 2, 3 or 4"); if (!K1[life]) bad("life: 50, 100, 25 or 5 years");
  if (!(k3 >= 1 && k3 <= 1.36)) bad("k3 (topography) between 1.0 and 1.36"); if (!(k4 >= 1 && k4 <= 1.3)) bad("k4 (importance, cyclonic region) between 1.0 and 1.3"); if (!(cpi >= 0 && cpi <= 0.7)) bad("cpi between 0 and 0.7");
  const K1v = k1(life, vb), Kd = cyclonic ? 1 : 0.9;
  const speed = (z) => vb * K1v * k2(z, terrain) * k3 * k4, pz = (z) => 0.6 * speed(z) ** 2; // m/s, Pa
  const pd = (z, area = 10, kd = Kd) => Math.max(0.7, kd * areaFactor(area)) * pz(z); // clause 7.2, Kc taken as 1
  return { vb, terrain, life, k1: K1v, k3, k4, cyclonic: !!cyclonic, kd: Kd, cpi, speed, pz, pd };
}

// Table 5, walls of rectangular clad buildings, by h/w (up to 0.5, 1.5, 6) then l/w (up to 1.5, 4):
// wind on the long side [A, B, C, D], wind on the short side [A, B, C, D], local
const T5 = [[[[0.7, -0.2, -0.5, -0.5], [-0.5, -0.5, 0.7, -0.2], -0.8], [[0.7, -0.25, -0.6, -0.6], [-0.5, -0.5, 0.7, -0.1], -1]],
  [[[0.7, -0.25, -0.6, -0.6], [-0.6, -0.6, 0.7, -0.25], -1.1], [[0.7, -0.3, -0.7, -0.7], [-0.5, -0.5, 0.7, -0.1], -1.1]],
  [[[0.8, -0.25, -0.8, -0.8], [-0.8, -0.8, 0.8, -0.25], -1.2], [[0.7, -0.4, -0.7, -0.7], [-0.5, -0.5, 0.8, -0.1], -1.2]]];
/** Wall coefficients for wind square on to a face. across: plan size across the wind, along: plan size along it, h: height (m). */
export function wallCp(across, along, h) {
  const w = Math.min(across, along), l = Math.max(across, along), hw = h / w, lw = l / w; const row = T5[hw <= 0.5 ? 0 : hw <= 1.5 ? 1 : 2][lw <= 1.5 ? 0 : 1];
  const long = across >= along, c = row[long ? 0 : 1];
  return { windward: long ? c[0] : c[2], leeward: long ? c[1] : c[3], side: long ? c[2] : c[0], local: row[2], in_table: hw < 6 && lw < 4 };
}

// Annex A: basic wind speed of cities, with approximate positions so that a located project can suggest its own.
export const CITIES = `Agra 47 27.18 78.01|Ahmedabad 39 23.02 72.57|Ajmer 47 26.45 74.64|Almora 47 29.6 79.66|Amritsar 47 31.63 74.87|Asansol 47 23.68 86.98|Aurangabad 39 19.88 75.34|Bahraich 47 27.57 81.6|Bengaluru 33 12.97 77.59|Barauni 47 25.47 85.97|Bareilly 47 28.37 79.42|Bhatinda 47 30.21 74.95|Bhilai 39 21.21 81.38|Bhopal 39 23.26 77.41|Bhubaneswar 50 20.3 85.82|Bhuj 50 23.24 69.67|Bikaner 47 28.02 73.31|Bokaro 47 23.67 86.15|Chandigarh 47 30.73 76.78|Chennai 50 13.08 80.27|Coimbatore 39 11.02 76.96|Cuttack 50 20.46 85.88|Darbhanga 55 26.15 85.9|Darjeeling 47 27.04 88.26|Dehradun 47 30.32 78.03|Delhi 47 28.61 77.21|Durgapur 47 23.52 87.31|Gangtok 47 27.33 88.61|Guwahati 50 26.14 91.74|Gaya 39 24.79 85|Gorakhpur 47 26.76 83.37|Hyderabad 44 17.39 78.49|Imphal 47 24.82 93.94|Jabalpur 47 23.18 79.99|Jaipur 47 26.91 75.79|Jamshedpur 47 22.8 86.2|Jhansi 47 25.45 78.57|Jodhpur 47 26.24 73.02|Kanpur 47 26.45 80.33|Kohima 44 25.67 94.11|Kolkata 50 22.57 88.36|Kozhikode 39 11.26 75.78|Kurnool 39 15.83 78.04|Lucknow 47 26.85 80.95|Ludhiana 47 30.9 75.86|Madurai 39 9.93 78.12|Mandi 39 31.71 76.93|Mangaluru 39 12.91 74.86|Moradabad 47 28.84 78.77|Mumbai 44 19.08 72.88|Mysuru 33 12.3 76.64|Nagpur 44 21.15 79.09|Nainital 47 29.38 79.46|Nashik 39 20 73.79|Nellore 50 14.44 79.99|Panaji 39 15.49 73.83|Patiala 47 30.34 76.39|Patna 47 25.59 85.14|Puducherry 50 11.94 79.81|Port Blair 44 11.62 92.73|Pune 39 18.52 73.86|Raipur 39 21.25 81.63|Rajkot 39 22.3 70.8|Ranchi 39 23.34 85.31|Roorkee 39 29.85 77.89|Rourkela 39 22.26 84.85|Shimla 39 31.1 77.17|Srinagar 39 34.08 74.8|Surat 44 21.17 72.83|Tiruchirappalli 47 10.79 78.7|Thiruvananthapuram 39 8.52 76.94|Udaipur 47 24.59 73.71|Vadodara 44 22.31 73.18|Varanasi 47 25.32 82.97|Vijayawada 50 16.51 80.65|Visakhapatnam 50 17.69 83.22`
  .split("|").map((s) => { const m = s.match(/^(.*) (\S+) (\S+) (\S+)$/); return { name: m[1], vb: +m[2], lat: +m[3], lon: +m[4] }; });
/** The nearest listed city within 60 km of a located project, or null: outside that the map in the standard decides. */
export function cityNear({ lat, lon } = {}) {
  let best = null; for (const c of CITIES) { const km = Math.hypot((c.lat - lat) * 111.2, (c.lon - lon) * 111.2 * Math.cos((lat * Math.PI) / 180)); if (km <= 60 && !(best?.km <= km)) best = { ...c, km: Math.round(km) }; } return best;
}
