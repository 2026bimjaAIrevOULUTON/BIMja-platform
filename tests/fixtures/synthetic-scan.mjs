// A synthetic scan of a single room for scan-to-BIM tests: 8 x 6 m inside, 200 mm walls scanned on both faces,
// floor at 0, ceiling at 3000, a 300 mm slab above with its top scanned (upper floor), a round column (D 400), a
// rectangular column 300 x 500, and a horizontal pipe (D 150). Points in mm with 2 mm noise; deterministic.
export function syntheticRoom({ step = 25, noise = 2, seed = 7 } = {}) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const nz = () => (rnd() + rnd() + rnd() - 1.5) * noise;
  const P = []; const add = (x, y, z) => P.push(x + nz(), y + nz(), z + nz());
  const plane = (o, u, v, lu, lv) => { for (let a = 0; a <= lu; a += step) for (let b = 0; b <= lv; b += step) add(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b); };
  const W = 8000, D = 6000, H = 3000, T = 200;
  plane([0, 0, 0], [1, 0, 0], [0, 1, 0], W, D);                 // floor
  plane([0, 0, H], [1, 0, 0], [0, 1, 0], W, D);                 // ceiling
  plane([-T, -T, H + 300], [1, 0, 0], [0, 1, 0], W + 2 * T, D + 2 * T); // upper floor (top of the slab)
  for (const [o, u, L] of [[[0, 0], [1, 0], W], [[W, 0], [0, 1], D], [[W, D], [-1, 0], W], [[0, D], [0, -1], D]]) { // inner faces
    plane([o[0], o[1], 0], [u[0], u[1], 0], [0, 0, 1], L, H); }
  for (const [o, u, L] of [[[-T, -T], [1, 0], W + 2 * T], [[W + T, -T], [0, 1], D + 2 * T], [[W + T, D + T], [-1, 0], W + 2 * T], [[-T, D + T], [0, -1], D + 2 * T]]) { // outer faces
    plane([o[0], o[1], 0], [u[0], u[1], 0], [0, 0, 1], L, H); }
  // round column D400 at (2000, 2000)
  for (let z = 0; z <= H; z += step) for (let a = 0; a < 360; a += 4) { const t = (a * Math.PI) / 180; add(2000 + 200 * Math.cos(t), 2000 + 200 * Math.sin(t), z); }
  // rectangular column 300 x 500 at (5500, 3500)
  for (let z = 0; z <= H; z += step) { for (let x = -150; x <= 150; x += step) { add(5500 + x, 3250, z); add(5500 + x, 3750, z); } for (let y = -250; y <= 250; y += step) { add(5350, 3500 + y, z); add(5650, 3500 + y, z); } }
  // pipe D150 along x at y=1000, z=2600 (lower half visible to a scanner below)
  for (let x = 1000; x <= 7000; x += step) for (let a = 180; a <= 360; a += 10) { const t = (a * Math.PI) / 180; add(x, 1000 + 75 * Math.cos(t), 2600 + 75 * Math.sin(t)); }
  return new Float32Array(P);
}
