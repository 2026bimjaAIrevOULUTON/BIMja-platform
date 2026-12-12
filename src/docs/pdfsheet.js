// Drawings from other tools (PDF): read page size, sheet size, scale text and title-block text with pdf.js
// (Apache-2.0, loaded only when a PDF is opened), and align a page to the model from picked point pairs.
// Alignment is a least-squares similarity (uniform scale, rotation, translation) for plans; the residual in mm
// says how well the picks agree. Revit sheets do not need this: their transforms come through the bridge.

const PT = 25.4 / 72; // PDF points to mm
const SIZES = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], "ARCH B": [305, 457], "ARCH C": [457, 610], "ANSI D": [559, 864], "ANSI E": [864, 1118], "ARCH D": [610, 914], "ARCH E": [914, 1219] };
export function sheetSize([w, h]) { const a = Math.min(w, h), b = Math.max(w, h); for (const [k, [x, y]] of Object.entries(SIZES)) if (Math.abs(a - x) <= 6 && Math.abs(b - y) <= 6) return k; return null; }
/** "1:100 @ A1", "SCALE 1 : 50", "1/100" -> 100 */
export function scaleFrom(texts) {
  const joined = texts.join(" "); const m = joined.match(/\b1\s*[:/]\s*(\d{1,4})\b/); if (!m) return null; const n = +m[1];
  return [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 200, 250, 500, 1000, 1250, 2000, 2500, 5000].includes(n) ? n : null;
}

let pdfjs = null;
export async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  if (typeof window === "undefined") { const name = "pdfjs-dist/legacy/build/pdf.mjs"; pdfjs = await import(/* @vite-ignore */ name); }
  else { pdfjs = await import("pdfjs-dist"); const w = await import("pdfjs-dist/build/pdf.worker.min.mjs?url"); pdfjs.GlobalWorkerOptions.workerSrc = w.default; }
  return pdfjs;
}
/** Read a PDF: per page its size in mm, the sheet size, scale text and the text runs (mm, origin bottom left). */
export async function readPdf(bytes, { maxText = 4000 } = {}) {
  const lib = await loadPdfjs(); const task = lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }); const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i); const vp = p.getViewport({ scale: 1 }); const u = p.userUnit || 1;
    const w = (vp.width * PT) * u, h = (vp.height * PT) * u; const tc = await p.getTextContent();
    const texts = tc.items.filter((t) => t.str && t.str.trim()).slice(0, maxText).map((t) => ({ text: t.str.trim(), at: [Math.round(t.transform[4] * PT * u * 10) / 10, Math.round(t.transform[5] * PT * u * 10) / 10], h: Math.round(Math.abs(t.transform[3]) * PT * u * 10) / 10, w: Math.round((t.width || 0) * PT * u * 10) / 10 }));
    pages.push({ page: i, size_mm: [Math.round(w * 10) / 10, Math.round(h * 10) / 10], sheet_size: sheetSize([w, h]), scale: scaleFrom(texts.map((t) => t.text)), texts });
  }
  await (task.destroy?.() ?? doc.cleanup?.()); return pages;
}

/**
 * Least-squares similarity from paper points (mm) to model points (mm): model = s R paper + t (Umeyama, 2D).
 * Returns { s, theta, t, rms_mm, residuals }.
 */
export function fitSimilarity(paper, model) {
  const n = paper.length; if (n < 2) throw Object.assign(new Error("give at least two point pairs"), { code: "bad_arg" });
  const mp = [0, 0], mm = [0, 0]; for (let i = 0; i < n; i++) { mp[0] += paper[i][0] / n; mp[1] += paper[i][1] / n; mm[0] += model[i][0] / n; mm[1] += model[i][1] / n; }
  let sxx = 0, sxy = 0, vp = 0; // cross terms of centred points: a = sum(p.q), b = sum(p x q)
  for (let i = 0; i < n; i++) { const p = [paper[i][0] - mp[0], paper[i][1] - mp[1]], q = [model[i][0] - mm[0], model[i][1] - mm[1]]; sxx += p[0] * q[0] + p[1] * q[1]; sxy += p[0] * q[1] - p[1] * q[0]; vp += p[0] * p[0] + p[1] * p[1]; }
  if (vp < 1e-9) throw Object.assign(new Error("the paper points are on top of each other: pick points far apart"), { code: "bad_arg" });
  const theta = Math.atan2(sxy, sxx); const s = Math.hypot(sxx, sxy) / vp; const c = Math.cos(theta) * s, d = Math.sin(theta) * s;
  const t = [mm[0] - (c * mp[0] - d * mp[1]), mm[1] - (d * mp[0] + c * mp[1])];
  const residuals = paper.map((p, i) => Math.hypot(c * p[0] - d * p[1] + t[0] - model[i][0], d * p[0] + c * p[1] + t[1] - model[i][1]));
  return { s, theta, t, rms_mm: Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / n), residuals };
}
/** 4x4 column-major sheet-to-model matrix for a plan aligned by fitSimilarity, sitting at height z (mm). */
export function similarityMatrix({ s, theta, t }, z) { const c = Math.cos(theta) * s, d = Math.sin(theta) * s; return [c, d, 0, 0, -d, c, 0, 0, 0, 0, 1, 0, t[0], t[1], z, 1]; }

/**
 * Align a plan from its grid bubbles: text runs that read as grid labels are matched to the model's grid lines.
 * A bubble on a grid line that runs north-south fixes x; one on an east-west line fixes y. Scale votes come from
 * pairs of bubbles on the same axis (or from the sheet's stated scale); translation from every bubble; the most
 * agreed values win, so stray text such as a "1" in a dimension is outvoted. Assumes the plan is not rotated on the
 * sheet (the usual case); rotated sheets use picked points.
 */
export function alignByGrids(texts, grids, { stated = null, maxText = 12 } = {}) {
  const ax = [], ay = []; // {label, at (model coordinate fixed by this grid)}
  for (const g of grids) { const dx = g.end[0] - g.start[0], dy = g.end[1] - g.start[1];
    if (Math.abs(dx) < 1e-6 * Math.abs(dy) + 1) ax.push({ label: g.name, c: g.start[0] }); else if (Math.abs(dy) < 1e-6 * Math.abs(dx) + 1) ay.push({ label: g.name, c: g.start[1] }); }
  const centre = (t) => [t.at[0] + (t.w || t.h * 0.6 * t.text.length) / 2, t.at[1] + t.h * 0.35];
  const cand = (list, k) => list.flatMap((g) => texts.filter((t) => t.text === g.label && t.h > 0 && t.h <= maxText).map((t) => ({ label: g.label, c: g.c, p: centre(t)[k] })));
  const cx = cand(ax, 0), cy = cand(ay, 1);
  if (!cx.length || !cy.length) throw Object.assign(new Error(`grid labels not found on the sheet (need bubbles for both directions; model grids: ${[...ax, ...ay].map((g) => g.label).join(", ") || "none"})`), { code: "no_such_element" });
  // scale: stated, else the most agreed value from same-axis pairs of different labels
  let s = stated; const votes = [];
  if (!s) { for (const C of [cx, cy]) for (let i = 0; i < C.length; i++) for (let j = i + 1; j < C.length; j++) { const a = C[i], b = C[j]; if (a.label === b.label || Math.abs(a.p - b.p) < 5) continue; const v = (a.c - b.c) / (a.p - b.p); if (v > 0) votes.push(v); }
    if (!votes.length) throw Object.assign(new Error("need two grid lines in one direction (or a stated scale) to find the scale"), { code: "bad_arg" });
    let best = null; for (const v of votes) { const n = votes.filter((w) => Math.abs(w - v) / v < 0.01).length; if (!best || n > best.n) best = { v, n }; }
    s = votes.filter((w) => Math.abs(w - best.v) / best.v < 0.01).reduce((a, w, _, arr) => a + w / arr.length, 0); }
  const mode = (vals, tol) => { let best = null; for (const v of vals) { const n = vals.filter((w) => Math.abs(w - v) <= tol).length; if (!best || n > best.n) best = { v, n }; } const ins = vals.filter((w) => Math.abs(w - best.v) <= tol); return { v: ins.reduce((a, w) => a + w / ins.length, 0), n: ins.length }; };
  const tx = mode(cx.map((q) => q.c - s * q.p), 25 * s / 50 + 40), ty = mode(cy.map((q) => q.c - s * q.p), 25 * s / 50 + 40);
  const inX = cx.filter((q) => Math.abs(q.c - s * q.p - tx.v) <= 25 * s / 50 + 40), inY = cy.filter((q) => Math.abs(q.c - s * q.p - ty.v) <= 25 * s / 50 + 40);
  const res = [...inX.map((q) => q.c - (s * q.p + tx.v)), ...inY.map((q) => q.c - (s * q.p + ty.v))];
  return { s, theta: 0, t: [tx.v, ty.v], rms_mm: Math.sqrt(res.reduce((a, r) => a + r * r, 0) / res.length), matched: { x: [...new Set(inX.map((q) => q.label))], y: [...new Set(inY.map((q) => q.label))] }, bubbles: inX.length + inY.length, rejected: cx.length + cy.length - inX.length - inY.length, stated_scale_used: !!stated };
}
