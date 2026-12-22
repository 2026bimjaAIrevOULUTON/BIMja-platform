// The two loops of the wind tunnel that cost time, for WebAssembly with SIMD (four cells at once).
// Build: node scripts/build-wind-kernel.mjs   (clang with the wasm32 target; writes lbm.wasm.js, which is committed)
// 19 directions, regularised collision, Smagorinsky eddy viscosity. Distributions are stored as f - weight, which
// keeps the small pressure differences accurate in 32-bit floats. See lbm.js for the set-up and the units.
#include <wasm_simd128.h>
typedef v128_t V;
#define Q 19
static const int CX[Q] = {0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0};
static const int CY[Q] = {0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1};
static const int CZ[Q] = {0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1};
static const int OPP[Q] = {0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17};
static const int MIRZ[Q] = {0, 1, 2, 3, 4, 6, 5, 7, 8, 9, 10, 13, 14, 11, 12, 17, 18, 15, 16};
static const float WT[Q] = {1.f / 3, 1.f / 18, 1.f / 18, 1.f / 18, 1.f / 18, 1.f / 18, 1.f / 18, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36, 1.f / 36};
#define add wasm_f32x4_add
#define sub wasm_f32x4_sub
#define mul wasm_f32x4_mul
#define dvd wasm_f32x4_div
#define K(v) wasm_f32x4_splat(v)

extern unsigned char __heap_base;
__attribute__((export_name("heap"))) int heap(void) { return (int)&__heap_base; }

// flag: 0 air away from solids, 1 air beside a solid, 2 solid. nx is a multiple of 4. N cells per direction, ghosts included.
__attribute__((export_name("collide"))) void collide(const float *a, float *b, const unsigned char *flag, const float *sponge, int nx, int ny, int nz, int N, float tau0, float cs2) {
  const int X = nx + 2, XY = X * (ny + 2); int off[Q]; for (int d = 0; d < Q; d++) off[d] = CX[d] + CY[d] * X + CZ[d] * XY;
  const V one = K(1.f), half = K(.5f), third = K(1.f / 3), k15 = K(1.5f), k3 = K(3.f), k45 = K(4.5f), T0 = K(tau0), TT = K(tau0 * tau0), SG = K(18.f * 1.41421356f * cs2), two = K(2.f);
  for (int k = 1; k <= nz; k++) for (int j = 1; j <= ny; j++) for (int i = 1; i <= nx; i += 4) {
    const int c = i + X * (j + (ny + 2) * k); const unsigned fl = *(const unsigned *)(flag + c); if (fl == 0x02020202u) continue;
    V f[Q]; for (int d = 0; d < Q; d++) f[d] = wasm_v128_load(a + (long)d * N + c - off[d]);
    if (fl) for (int l = 0; l < 4; l++) if (flag[c + l] == 1) for (int d = 1; d < Q; d++) if (flag[c + l - off[d]] == 2) ((float *)&f[d])[l] = a[(long)OPP[d] * N + c + l]; // out of a wall comes what went into it, turned back
    V s = f[0]; for (int d = 1; d < Q; d++) s = add(s, f[d]);
    const V r = add(one, s), ir = dvd(one, r);
#define D(p, q) sub(f[p], f[q])
#define S(p, q) add(f[p], f[q])
    const V mx = add(add(add(D(1, 2), D(7, 8)), add(D(9, 10), D(11, 12))), D(13, 14));
    const V my = add(sub(add(D(3, 4), D(7, 8)), D(9, 10)), add(D(15, 16), D(17, 18)));
    const V mz = add(sub(add(D(5, 6), D(11, 12)), D(13, 14)), sub(D(15, 16), D(17, 18)));
    const V x = mul(mx, ir), y = mul(my, ir), z = mul(mz, ir);
    const V e1 = add(S(7, 8), S(9, 10)), e2 = add(S(11, 12), S(13, 14)), e3 = add(S(15, 16), S(17, 18)), p = mul(s, third);
    // stress carried by the part that is out of equilibrium
    const V pxx = sub(sub(add(S(1, 2), add(e1, e2)), p), mul(mx, x)), pyy = sub(sub(add(S(3, 4), add(e1, e3)), p), mul(my, y)), pzz = sub(sub(add(S(5, 6), add(e2, e3)), p), mul(mz, z));
    const V pxy = sub(sub(S(7, 8), S(9, 10)), mul(mx, y)), pxz = sub(sub(S(11, 12), S(13, 14)), mul(mx, z)), pyz = sub(sub(S(15, 16), S(17, 18)), mul(my, z));
    const V n2 = add(add(mul(pxx, pxx), add(mul(pyy, pyy), mul(pzz, pzz))), mul(two, add(mul(pxy, pxy), add(mul(pxz, pxz), mul(pyz, pyz)))));
    const V tau = add(mul(half, add(T0, wasm_f32x4_sqrt(add(TT, mul(mul(SG, wasm_f32x4_sqrt(n2)), ir))))), wasm_v128_load(sponge + i + X * j));
    const V m = mul(k45, sub(one, dvd(one, tau))), t = mul(third, add(pxx, add(pyy, pzz)));
    const V q = mul(k15, add(mul(x, x), add(mul(y, y), mul(z, z))));
    wasm_v128_store(b + c, mul(K(1.f / 3), sub(sub(s, mul(r, q)), mul(m, t))));
#define PAIR(d, w, U, P) { const V u = mul(k3, U), ev = mul(K(w), add(add(s, mul(r, sub(mul(half, mul(u, u)), q))), mul(m, sub(P, t)))), od = mul(K(w), mul(r, u)); \
    wasm_v128_store(b + (long)(d) * N + c, add(ev, od)); wasm_v128_store(b + (long)((d) + 1) * N + c, sub(ev, od)); }
    const float w1 = 1.f / 18, w2 = 1.f / 36;
    PAIR(1, w1, x, pxx) PAIR(3, w1, y, pyy) PAIR(5, w1, z, pzz)
    PAIR(7, w2, add(x, y), add(add(pxx, pyy), mul(two, pxy))) PAIR(9, w2, sub(x, y), sub(add(pxx, pyy), mul(two, pxy)))
    PAIR(11, w2, add(x, z), add(add(pxx, pzz), mul(two, pxz))) PAIR(13, w2, sub(x, z), sub(add(pxx, pzz), mul(two, pxz)))
    PAIR(15, w2, add(y, z), add(add(pyy, pzz), mul(two, pyz))) PAIR(17, w2, sub(y, z), sub(add(pyy, pzz), mul(two, pyz)))
  }
}

// kind: 1 inlet (velocity given), 2 outlet (pressure given), 0 side (nothing passes). Ghost cell c takes the state of its neighbour n.
static void edge(float *f, int N, int c, int n, int kind, int axis, float ux, float uy) {
  float g[Q], s = 0, x = 0, y = 0, z = 0; for (int d = 0; d < Q; d++) { const float v = g[d] = f[(long)d * N + n]; s += v; x += v * CX[d]; y += v * CY[d]; z += v * CZ[d]; }
  const float r = 1 + s; x /= r; y /= r; z /= r; float s1 = s, x1 = x, y1 = y, z1 = z;
  if (kind == 1) { x1 = ux; y1 = uy; z1 = 0; } else if (kind == 2) s1 = 0; else if (axis == 0) x1 = 0; else if (axis == 1) y1 = 0; else z1 = 0;
  const float r1 = 1 + s1, q = 1.5f * (x * x + y * y + z * z), q1 = 1.5f * (x1 * x1 + y1 * y1 + z1 * z1);
  for (int d = 0; d < Q; d++) { const float e = 3 * (CX[d] * x + CY[d] * y + CZ[d] * z), h = 3 * (CX[d] * x1 + CY[d] * y1 + CZ[d] * z1);
    f[(long)d * N + c] = WT[d] * (s1 + r1 * (h + .5f * h * h - q1)) + g[d] - WT[d] * (s + r * (e + .5f * e * e - q)); }
}
__attribute__((export_name("bounds"))) void bounds(float *f, const unsigned char *flag, const float *ux, const float *uy, int nx, int ny, int nz, int N, int x0, int x1, int y0, int y1) {
  const int X = nx + 2, Y = ny + 2, XY = X * Y;
  // ground: the air slides along it, so the approaching wind keeps its profile up to the building
  for (int d = 0; d < Q; d++) if (CZ[d] > 0) { float *to = f + (long)d * N; const float *from = f + (long)MIRZ[d] * N + XY; for (int j = 1; j <= ny; j++) for (int i = 1; i <= nx; i++) { const int c = i + X * j; if (flag[c + XY] != 2) to[c] = from[c]; } }
  for (int j = 1; j <= ny; j++) for (int i = 1; i <= nx; i++) { const int n = i + X * (j + Y * nz); edge(f, N, n + XY, n, 0, 2, 0, 0); }
  for (int k = 0; k < nz + 2; k++) { const int l = XY * k;
    for (int j = 1; j <= ny; j++) { const int r = X * j + l; edge(f, N, r, r + 1, x0, 0, ux[k], uy[k]); edge(f, N, r + nx + 1, r + nx, x1, 0, ux[k], uy[k]); }
    for (int i = 0; i < X; i++) { const int r = i + l; edge(f, N, r, r + X, y0, 1, ux[k], uy[k]); edge(f, N, r + X * (ny + 1), r + X * ny, y1, 1, ux[k], uy[k]); } }
}
__attribute__((export_name("start"))) void start(float *f, const unsigned char *flag, const float *ux, const float *uy, int XY, int N) {
  for (int c = 0; c < N; c++) { const int k = c / XY; const float x = flag[c] == 2 ? 0 : ux[k], y = flag[c] == 2 ? 0 : uy[k], q = 1.5f * (x * x + y * y);
    for (int d = 0; d < Q; d++) { const float e = 3 * (CX[d] * x + CY[d] * y); f[(long)d * N + c] = WT[d] * (e + .5f * e * e - q); } }
}
// velocity (3 per cell, divided by U) and density minus one, added to what is there times keep (0 = replace, 1 = running sum)
__attribute__((export_name("read"))) void rd(const float *f, const unsigned char *flag, float *vel, float *rho, int nx, int ny, int nz, int N, float U, float keep) {
  const int X = nx + 2, Y = ny + 2; long o = 0;
  for (int k = 1; k <= nz; k++) for (int j = 1; j <= ny; j++) for (int i = 1; i <= nx; i++, o++) { const int c = i + X * (j + Y * k); float s = 0, x = 0, y = 0, z = 0;
    if (flag[c] != 2) { for (int d = 0; d < Q; d++) { const float v = f[(long)d * N + c]; s += v; x += v * CX[d]; y += v * CY[d]; z += v * CZ[d]; } const float g = 1 / ((1 + s) * U); x *= g; y *= g; z *= g; }
    vel[3 * o] = vel[3 * o] * keep + x; vel[3 * o + 1] = vel[3 * o + 1] * keep + y; vel[3 * o + 2] = vel[3 * o + 2] * keep + z; rho[o] = rho[o] * keep + s; }
}
