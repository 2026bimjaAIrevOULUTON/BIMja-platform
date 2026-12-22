// Real coordinates under the cursor, and the design checked against what is mapped around the site (src/geo/existing.js).
// Loaded once a project is on the earth.
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js"; import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js"; import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { localToMap } from "../geo/geo.js";
import { localToLatLon } from "../geo/utm.js";
import { KINDS, existingQuery, existingFeatures, siteFit } from "../geo/existing.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fail = (m, code) => Object.assign(new Error(m), { code });
const COLOURS = { building: 0xff8c1a, road: 0xffe14d, railway: 0xc792ff, power: 0xff4d4d, water: 0x4db8ff, aeroway: 0x5adcff, pipeline: 0xff8a65 };
const SETTING = /^Ifc(Site|GeographicElement|Annotation|Grid|Space|OpeningElement)/i; // ground, planting and voids are not the design's footprint
const CITY = new Set(["A-BUILDING", "A-INFILL", "A-FURNITURE", "C-ROAD", "C-FOOTWAY", "C-KERB", "C-PAVING", "E-DUCT", "E-LIGHTING", "P-SEWER", "P-STORM", "P-WATER", "L-TREES"]); // surroundings made by "Build city": already the existing site

/** "19.123456, 72.123456 · E 123456.7 N 1234567.8 (EPSG:32643)" for a point in project metres. */
export function placeText(geo, x, y) {
  if (!geo?.anchor) return ""; const [E, N] = localToMap([x, y, 0], geo.anchor), grid = `E ${E.toFixed(1)}  N ${N.toFixed(1)}${geo.crs ? `  (${geo.crs})` : ""}`;
  if (!geo.location) return grid; const p = localToLatLon(geo, x, y); return `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}  ·  ${grid}`;
}

export function installGisUI({ bus, viewer, groundY, credit }) {
  const geo = () => bus.extra.geo, group = new THREE.Group(); group.name = "existing-site"; viewer.scene.add(group);

  // ---------- coordinates under the cursor ----------
  const out = document.createElement("div"); out.id = "geoCursor"; out.hidden = true; out.title = "Coordinates of the ground under the cursor"; viewer.renderer.domElement.parentElement.append(out);
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0)), hit = new THREE.Vector3(); let due = null;
  const show = () => { const { x, y } = due; due = null; const r = viewer.renderer.domElement.getBoundingClientRect(); plane.constant = -groundY();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), viewer.camera); const on = geo()?.anchor && ray.ray.intersectPlane(plane, hit) && Math.hypot(hit.x, hit.z) < 50000;
    out.hidden = !on; if (on) out.textContent = placeText(geo(), hit.x, -hit.z); };
  viewer.renderer.domElement.addEventListener("pointermove", (e) => { if (!due) requestAnimationFrame(show); due = { x: e.clientX, y: e.clientY }; });
  viewer.renderer.domElement.addEventListener("pointerleave", () => { out.hidden = true; });

  // ---------- fit against the existing site ----------
  /** The design in plan: triangles of every visible building element, or the site boundary while there is no model. */
  function design() {
    const parts = [], els = bus.model.data.elements, v = new THREE.Vector3(), city = Object.values(els).some((e) => /^(Kerb (left|right) \(|Indicative infill block)/.test(e.name || "")); let skipped = 0; const around = new Set();
    for (const m of viewer.meshes()) { if (!m.visible || !m.geometry?.attributes?.position) continue; const e = els[m.userData.authoredId], cls = e?.ifc_class || m.userData.ifcClass || m.userData.cls || "";
      if (SETTING.test(cls) || /\(context/i.test(e?.name || "")) continue; if (city && CITY.has(e?.layer)) { around.add(m.userData.authoredId); continue; } if (!m.userData.authoredId && viewer.offset) { skipped++; continue; }
      m.updateWorldMatrix(true, false); const P = m.geometry.attributes.position, I = m.geometry.index, n = I ? I.count : P.count, pts = [], tris = []; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); pts.push([v.x, -v.z]); }
      for (let i = 0; i + 2 < n; i += 3) tris.push([0, 1, 2].map((k) => pts[I ? I.getX(i + k) : i + k])); if (tris.length) parts.push({ tris }); }
    if (parts.length) return { parts, basis: "model", skipped, around: around.size };
    for (const f of bus.extra.site?.plan?.features || []) if (f.cls === "boundary" && f.closed && f.pts?.length > 2) { const c = f.pts.map((p) => new THREE.Vector2(p[0], p[1])); parts.push({ tris: THREE.ShapeUtils.triangulateShape(c, []).map((t) => t.map((i) => [f.pts[i][0], f.pts[i][1]])) }); }
    return { parts, basis: "site boundary", skipped, around: around.size };
  }
  const clear = () => { for (const c of group.children) { c.geometry.dispose(); c.material.dispose(); } group.clear(); };
  const lines = (pairs, colour, y, order = 1) => { const g = new LineSegmentsGeometry().setPositions(pairs.flatMap(([a, b]) => [a[0], y, -a[1], b[0], y, -b[1]])), l = new LineSegments2(g, new LineMaterial({ color: colour, linewidth: 2.5, depthTest: order === 1 })); l.renderOrder = order; l.userData.context = true; group.add(l); };
  let turn = 0, held = null; // the last answer, so that a second check after moving the design asks nobody

  const draw = (features, r, y) => {
    for (const kind of Object.keys(KINDS)) { const pairs = features.filter((f) => f.kind === kind).flatMap((f) => f.rings.flatMap((r) => r.slice(0, f.area ? undefined : -1).map((p, i) => [p, r[(i + 1) % r.length]]))); if (pairs.length) lines(pairs, COLOURS[kind], y); }
    const measured = Object.values(r.nearest); if (measured.length) lines(measured.map((n) => [n.from, n.to]), 0xc8ff3d, y + 0.02, 3);
  };
  async function fit(a = {}) {
    const mine = ++turn; if (a.show === false) { clear(); $("#siteFitResult").textContent = ""; return { shown: false }; }
    const g = geo(); if (!g?.location) throw fail("place the project on the earth first: geolocate {lat, lon}", "no_location");
    if (!$("#ctxImagery").checked) throw fail("The online map is off for this site, so nothing about it is sent out. Turn on Online map to check against OpenStreetMap.", "unavailable");
    const radius_m = Math.max(50, Math.min(2000, +(a.radius_m ?? $("#ctxRadius").value) || 500)), key = JSON.stringify([g.location, g.anchor, radius_m]);
    let found = held; if (found?.key !== key) { const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: existingQuery(g.location, radius_m) }) });
      if (!res.ok) throw fail(res.status === 429 || res.status === 504 ? "OpenStreetMap's query service is busy. Try again in a minute." : `OpenStreetMap's query service answered ${res.status}`, "unavailable");
      const json = await res.json(); if (/error|timed out/i.test(json.remark || "") || (json.remark && !json.elements?.length)) /* a list cut short would look complete */ throw fail(`OpenStreetMap's query service: ${String(json.remark).slice(0, 120)}`, "unavailable"); found = held = { key, features: existingFeatures(json, g), at: json.osm3s?.timestamp_osm_base || null }; }
    const { features, at } = found, D = design(), r = siteFit(features, D.parts, { within_m: radius_m * 2 }), y = groundY() + 0.03;
    if (mine === turn) { clear(); draw(features, r, y); } // cleared or asked again meanwhile: answer, but leave the screen alone
    const answer = { ...r, basis: D.parts.length ? D.basis : null, radius_m, mapped_until: at, accuracy: "OpenStreetMap, plan distances only: usually within a few metres, not complete, not a survey", ...(D.skipped || D.around ? { warning: [D.skipped && "The opened IFC file was moved to the view's centre, so it is not placed on the map and was left out of this check.", D.around && `${D.around} elements on the layers that Build city uses were taken as surroundings and left out.`].filter(Boolean).join(" ") } : {}) };
    if (mine === turn) { table(answer); credit(); } return answer;
  }
  function table(r) {
    const label = (f) => `${esc(KINDS[f.kind])}${f.name || f.what ? `: ${esc([f.name, f.what].filter(Boolean).join(", "))}` : ""}`, row = (f, t) => `<tr data-at="${f.to.join(",")}" tabindex="0" title="Show it"><td>${label(f)}</td><td class="num">${t}</td></tr>`, total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    $("#siteFitResult").innerHTML = (!total ? `<p class="note">Nothing is mapped within ${r.radius_m} m. That does not mean nothing is there.</p>` : !r.basis ? `<p class="note">${total} mapped features drawn. Add a model or a site boundary to measure against them.</p>`
      : `<table>${r.crossed.slice(0, 50).map((f) => row(f, "<b>overlaps</b>")).join("")}${Object.values(r.nearest).sort((a, b) => a.distance_m - b.distance_m).map((f) => row(f, `${f.distance_m.toFixed(1)} m`)).join("")}</table><p class="note">Measured in plan from the ${r.basis}.${r.crossed.length > 50 ? ` ${r.crossed.length} overlaps in all.` : ""}</p>`)
      + `<p class="note">© OpenStreetMap contributors${r.mapped_until ? `, map data of ${esc(r.mapped_until.slice(0, 10))}` : ""}. Usually within a few metres, not complete, not a survey: confirm on site before you rely on a distance.${r.warning ? ` ${esc(r.warning)}` : ""}</p>`;
  }
  const go = (e) => { const at = e.target.closest?.("[data-at]")?.dataset.at; if (at && (e.type === "click" || e.key === "Enter")) bus.execute({ name: "camera", args: { center: at.split(",").map(Number), radius: 40, top: true }, actor: "human" }); };
  $("#siteFitResult").onclick = go; $("#siteFitResult").onkeydown = go;
  return { fit };
}
