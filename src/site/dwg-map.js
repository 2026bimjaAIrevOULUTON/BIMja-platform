// DWG database (libredwg-web convert()) to the neutral site plan entities. Loaded together with the DWG reader.
import { bulgePts } from "./bulge.js";
import { splinePts, ellipsePts } from "./curves.js";
export { dxfCurve } from "./curves.js";

const P = (p) => (p ? [+p.x, +p.y, +(p.z || 0)] : null);
/** DwgDatabase (libredwg-web convert()) → neutral entities. Model space only (layout title blocks and viewports stay
 * out); block inserts are kept as points, and their attribute values (spot levels, tree tags) as text. */
export function dwgEntities(db) {
  const out = []; const ms = (db.tables?.BLOCK_RECORD?.entries || []).find((b) => /^\*model_space$/i.test(b.name || ""))?.handle;
  const ents = (db.entities || []).filter((e) => !ms || e.ownerBlockRecordSoftId == null || e.ownerBlockRecordSoftId === ms);
  const txt = (s) => String(s ?? "").replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;|[{}]/g, "").trim();
  for (const e of ents) {
    const layer = String(e.layer || "0"); const t = String(e.type || "").toUpperCase();
    if (t === "LINE") out.push({ type: "line", layer, pts: [P(e.startPoint), P(e.endPoint)] });
    else if (t === "LWPOLYLINE") { const vs = e.vertices || [], closed = !!(e.flag & 1 || e.closed);
      out.push({ type: "polyline", layer, closed, pts: bulgePts(vs.map((v) => [+v.x, +v.y, +(e.elevation || 0)]), vs.map((v) => +v.bulge || 0), closed) }); }
    else if (t === "POLYLINE2D" || t === "POLYLINE3D" || t === "POLYLINE") { if (e.flag & 16 || e.flag & 64) continue; // polygon meshes and polyface meshes are not site plan linework (as in the DXF reader)
      const vs = (e.vertices || []).filter((v) => !(v.flag & 128)), closed = !!(e.flag & 1 || e.closed), z2 = t === "POLYLINE2D" ? +(e.elevation || 0) : null;
      out.push({ type: "polyline", layer, closed, pts: bulgePts(vs.map((v) => { const p = P(v.point || v); if (z2 !== null && !+(v.z || 0)) p[2] = z2; return p; }), vs.map((v) => (t === "POLYLINE3D" ? 0 : +v.bulge || 0)), closed) }); }
    else if (t === "CIRCLE") out.push({ type: "circle", layer, pts: [P(e.center)], r: +e.radius });
    else if (t === "ARC") { const c = e.center, r = +e.radius; let a0 = +e.startAngle, a1 = +e.endAngle; if (a1 < a0) a1 += 2 * Math.PI; const n = Math.max(2, Math.ceil((a1 - a0) / 0.17));
      out.push({ type: "polyline", layer, closed: false, pts: Array.from({ length: n + 1 }, (_, k) => { const a = a0 + ((a1 - a0) * k) / n; return [c.x + r * Math.cos(a), c.y + r * Math.sin(a), +(c.z || 0)]; }) }); }
    else if (t === "TEXT" || t === "MTEXT") { const s = txt(e.text ?? e.contents); const at = P(e.startPoint || e.insertionPoint || e.position);
      if (s && at) out.push({ type: "text", layer, pts: [at], text: s, h: +(e.textHeight || e.height || 0) }); }
    else if (t === "POINT") out.push({ type: "point", layer, pts: [P(e.position || e.point)] });
    else if (t === "INSERT") { out.push({ type: "insert", layer, block: String(e.name || e.blockName || ""), pts: [P(e.insertionPoint || e.position)] });
      for (const a of e.attribs || []) { const tx = typeof a.text === "object" ? a.text : a, s = txt(tx.text ?? tx.value), at = P(tx.startPoint || tx.insertionPoint);
        if (s && at) out.push({ type: "text", layer: String(a.layer || layer), pts: [at], text: s, h: +(tx.textHeight || 0) }); } }
    else if (t === "SPLINE") { // libredwg's spline `flag` is not the DXF closed flag (the sample DWGs read 9 where their DXF twins say open), so closure is geometric
      const src = (e.fitPoints?.length ? e.fitPoints : e.controlPoints) || [], closed = src.length > 2 && Math.hypot(src[0].x - src.at(-1).x, src[0].y - src.at(-1).y) < 1e-9, pts = splinePts({ degree: +e.degree || 3, knots: e.knots || [], ctrl: (e.controlPoints || []).map(P), fit: (e.fitPoints || []).map(P), weights: e.weights || [], closed, t0: P(e.startTangent), t1: P(e.endTangent) });
      if (pts.length > 1) out.push({ type: "polyline", layer, closed, pts }); }
    else if (t === "ELLIPSE") { const full = Math.abs((+e.endAngle || 0) - (+e.startAngle || 0) - 2 * Math.PI) < 1e-6 || (+e.endAngle || 0) === (+e.startAngle || 0);
      out.push({ type: "polyline", layer, closed: full, pts: ellipsePts(P(e.center), P(e.majorAxisEndPoint), +e.axisRatio || 1, +e.startAngle || 0, full ? (+e.startAngle || 0) + 2 * Math.PI : +e.endAngle) }); }
  }
  return out.filter((e) => e.pts.length && e.pts.every((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1])));
}
