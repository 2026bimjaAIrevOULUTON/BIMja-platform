// The wind tunnel in the 3D view: a panel with the wind and the loads, air moving around the model, pressures painted
// on its walls, and slices of the air speed. The simulation itself is in src/wind (a worker); pressures and loads are
// scaled here, so another wind speed or code factor shows at once, and only a new direction or terrain runs again.
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { runJob, splitScene, siteWind, levelsOf, modelScene } from "../wind/run.js";
import { windLoads, envelope, compass } from "../wind/study.js";
import { ZONES, TERRAIN, LIVES, OPENINGS, CITIES, designWind, profile } from "../wind/is875.js";
import "./wind.css";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, d = 0) => (v == null ? "–" : (+v).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
const SPEED = [[0.10, 0.14, 0.42], [0.13, 0.45, 0.75], [0.25, 0.78, 0.80], [0.98, 0.85, 0.35], [0.93, 0.27, 0.20]], PRESS = [[0.12, 0.20, 0.60], [0.30, 0.58, 0.90], [0.93, 0.93, 0.92], [0.95, 0.55, 0.40], [0.78, 0.10, 0.16]];
const ramp = (R, t, out = []) => { const x = Math.min(0.9999, Math.max(0, t)) * (R.length - 1), i = Math.floor(x), f = x - i; for (let c = 0; c < 3; c++) out[c] = R[i][c] + (R[i + 1][c] - R[i][c]) * f; return out; };
const css = (R) => `linear-gradient(90deg,${R.map((c) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`).join(",")})`;
const VMAX = 1.5, CP0 = -1.4, CP1 = 1; // ends of the two colour scales: share of the roof-height wind speed, pressure coefficient (zero sits in the middle, so the two halves have their own step)

/** Every visible mesh of the 3D view as elements in model axes (metres, z up), so an opened IFC works like a drawn model. */
export function viewScene(bus, viewer) {
  const out = [], v = new THREE.Vector3(); viewer.scene.updateMatrixWorld(true);
  const add = (m, e) => { const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count, t = new Float32Array(n - (n % 3) ? (n - (n % 3)) * 3 : 0); for (let i = 0; i < t.length / 3; i++) { v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); t[3 * i] = v.x; t[3 * i + 1] = -v.z; t[3 * i + 2] = v.y; } out.push({ ...e, tris: t }); };
  for (const m of viewer.meshes()) { if (!m.isMesh || !m.visible || m.userData.isSpace) continue; const id = m.userData.authoredId ?? m.userData.expressID, el = bus.model.data.elements[id]; add(m, { id, cls: el?.ifc_class || m.userData.ifcClass, layer: el?.layer }); }
  viewer.scene.getObjectByName("map-context")?.traverse((m) => { if (m.isMesh && m.geometry.type === "ExtrudeGeometry") add(m, { id: "map", layer: "A-BUILDING" }); }); // neighbours from the map
  return out;
}

export function installWindUI({ bus, viewer, toast, download }) {
  bus.windScene = () => (viewer.meshes().length ? viewScene(bus, viewer) : modelScene(bus)); bus.windLevel0 = () => -(viewer.offset?.[1] || 0);
  const site = siteWind(bus);
  const st = { on: false, from: 270, touched: false, quality: "standard", vb: site.vb ?? 47, vbTouched: false, terrain: 2, life: 50, cpi: 0.2, k3: 1, k4: 1, cyclonic: false, mode: "design", only: false, show: { air: true, pressure: true, people: false, section: false }, live: null, sim: null, frame: null, loads: null, all: null, busy: null, progress: 0, stale: false, error: "" };
  let busyAll = "", stop = null;

  // ---------- panel ----------
  const el = document.createElement("section"); el.id = "windPanel"; el.hidden = true; el.setAttribute("aria-label", "Wind tunnel"); document.querySelector("#view").appendChild(el);
  const opt = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${String(k) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("");
  el.innerHTML = `<div class="wt-head"><b>Wind tunnel</b><button class="btn icon" data-a="close" aria-label="Close the wind tunnel">✕</button></div><div class="wt-body">
    <div class="wt-dir"><svg viewBox="-50 -50 100 100" role="img" aria-label="Wind direction. Drag to turn"><circle r="36"/><text y="-43">N</text><text x="43">E</text><text y="43">S</text><text x="-43">W</text><g data-o="needle"><path class="wt-arrow" d="M0 -31V21M-9 11L0 22L9 11"/></g></svg>
      <div><label>Wind from <input type="number" min="0" max="360" step="5" data-f="from" aria-label="Wind direction, degrees"><span data-o="point"></span></label><button class="btn" data-a="useLive" hidden></button></div></div>
    <div class="wt-row"><select data-f="quality" aria-label="Tunnel quality">${opt({ quick: "Quick tunnel", standard: "Standard tunnel", fine: "Fine tunnel" }, st.quality)}</select><button class="btn primary" data-a="run">Run</button></div>
    <div data-o="busy" hidden><div class="wt-bar"><i></i></div><div class="note" data-o="busyText" role="status"></div></div><div data-o="msg" class="wt-warn" hidden></div>
    <div class="wt-seg" role="group" aria-label="Wind speed shown"><button data-mode="design">Design wind</button><button data-mode="live">Live wind now</button></div>
    <div class="wt-row" data-o="show">${Object.entries({ air: "Moving air", pressure: "Wall pressure", people: "Street level", section: "Section" }).map(([k, t]) => `<label class="chk"><input type="checkbox" data-s="${k}"> ${t}</label>`).join("")}</div>
    <div class="wt-scale" data-o="speedScale"><i style="background:${css(SPEED)}"></i><span></span></div><div class="wt-scale" data-o="pressScale"><i style="background:${css(PRESS)}"></i><span></span></div>
    <div data-o="results"></div>
    <details><summary>Design basis (IS 875 Part 3: 2015)</summary><div class="wt-form">
      <label>Site</label><select data-f="city"><option value="">Choose a city</option>${CITIES.map((c) => `<option>${esc(c.name)}</option>`).join("")}</select>
      <label>Basic wind speed Vb, m/s</label><input type="number" min="20" max="90" step="1" data-f="vb" list="wtZones"><datalist id="wtZones">${ZONES.map((z) => `<option>${z}</option>`).join("")}</datalist>
      <label>Terrain</label><select data-f="terrain">${opt(Object.fromEntries(Object.entries(TERRAIN).map(([k, t]) => [k, `${k}: ${t.name}`])), 2)}</select>
      <label>Design life (k1)</label><select data-f="life">${opt(LIVES, 50)}</select>
      <label>Openings (inside pressure)</label><select data-f="cpi">${opt(OPENINGS, 0.2)}</select>
      <label>Hills and slopes (k3)</label><input type="number" min="1" max="1.36" step="0.01" data-f="k3">
      <label>Importance on cyclone coasts (k4)</label><select data-f="k4">${opt({ 1: "1.0 General", 1.15: "1.15 Industrial", 1.3: "1.30 Post-cyclone use" }, 1)}</select>
      <label>In a cyclone region (Kd = 1)</label><input type="checkbox" data-f="cyclonic">
      <label>Test the selected element only</label><input type="checkbox" data-f="only"></div><p class="note" data-o="vbNote"></p></details></div>`;
  const o = (k) => el.querySelector(`[data-o="${k}"]`), f = (k) => el.querySelector(`[data-f="${k}"]`);
  const code = () => ({ vb: st.vb, terrain: st.terrain, life: st.life, k3: st.k3, k4: st.k4, cyclonic: st.cyclonic, cpi: st.cpi });

  /** Wind speed at roof height now shown, m/s: the design gust, or the live wind carried up from its 10 m. */
  const topSpeed = () => { const s = st.sim || st.grid; if (st.mode === "live" && st.live) return (st.live.wind_ms || 0) / Math.max(0.2, profile(10, st.terrain, s?.H || 10)); try { return designWind(code()).speed(s?.H || 10); } catch { return st.vb; } };
  const scaleText = () => { const U = topSpeed(), q = 0.6 * U * U, pa = (c) => (Math.abs(c * q) >= 1000 ? `${fmt((c * q) / 1000, 1)} kPa` : `${fmt(c * q)} Pa`);
    o("speedScale").hidden = !(st.show.air || st.show.people || st.show.section); o("pressScale").hidden = !st.show.pressure; o("speedScale").lastElementChild.innerHTML = [0, 0.5, 1].map((t) => `<span>${fmt(t * VMAX * U, U < 10 ? 1 : 0)}${t === 1 ? "+" : ""} m/s</span>`).join(""); o("pressScale").lastElementChild.innerHTML = `<span>Suction ${pa(-CP0)}</span><span>0</span><span>Push ${pa(CP1)}</span>`; };

  function results() {
    const l = st.loads; if (!l) { o("results").innerHTML = st.busy ? `<p class="note">Loads appear here when the air has settled.</p>` : ""; return; } const b = l.base, live = st.mode === "live" && st.live;
    const worstPush = Math.max(...l.walls.map((w) => w.push_kpa)), worstSuck = Math.max(...l.walls.map((w) => w.suction_kpa)), p = l.people, U = topSpeed();
    const tile = (v, u, t) => `<div><b>${v} <small>${u}</small></b>${t}</div>`;
    o("results").innerHTML = `${live ? `<p class="note">Live wind: ${fmt(st.live.wind_ms, 1)} m/s from ${esc(st.live.wind_from)} at 10 m, about ${fmt(U, 1)} m/s at the roof. The colours show this wind. The loads below stay those of the design wind.</p>` : ""}
      <div class="wt-tiles">${tile(fmt(l.wind.design_ms, 1), "m/s", `design wind at the roof (${l.wind.design_kmh} km/h)`)}${tile(fmt(b.shear_kn), "kN", "total sideways load")}${tile(fmt(b.moment_knm), "kNm", "overturning at the base")}${tile(`${fmt(worstPush, 2)} / ${fmt(worstSuck, 2)}`, "kPa", "cladding: push / suction at edges")}</div>
      ${l.warnings.length ? `<div class="wt-warn">${l.warnings.map((w) => `<div>${esc(w)}</div>`).join("")}</div>` : ""}
      <h5>Tunnel beside the code</h5><table><tr><th>Sideways load</th><th>Tunnel</th><th>IS 875</th></tr><tr><td>Total, kN</td><td>${fmt(b.tunnel_along_kn)}</td><td>${fmt(b.code_shear_kn)}</td></tr><tr><td>Overturning, kNm</td><td>${fmt(b.tunnel_moment_knm)}</td><td>${fmt(b.code_moment_knm)}</td></tr><tr><td>Force coefficient</td><td>${fmt(b.drag_coefficient, 2)}</td><td>${fmt(b.code_coefficient, 2)}</td></tr>${b.roof_uplift_kn != null ? `<tr><td>Roof uplift, kN</td><td>${fmt(b.roof_uplift_kn)}</td><td>–</td></tr>` : ""}</table><p class="note">Design loads take the larger value on each storey, and for the overturning at the base. The tunnel's overturning includes the pressure on the roof.</p>
      <h5>Walls</h5><table><tr><th>Facing</th><th>Mean Cp</th><th>Code Cp</th><th>Push kPa</th><th>Edge suction kPa</th></tr>${[...l.walls, ...(l.roof ? [l.roof] : [])].map((w) => `<tr><td>${esc(w.facade.replace(" walls", ""))}${w.role === "roof" ? "" : `, ${w.role}`}</td><td>${fmt(w.cp_mean, 2)}</td><td>${fmt(w.cp_code, 2)}</td><td>${fmt(w.push_kpa, 2)}</td><td>${fmt(w.suction_kpa, 2)}</td></tr>`).join("")}</table>
      <h5>Storeys</h5><table><tr><th>Height m</th><th>Wind m/s</th><th>Load kN</th><th>Shear kN</th></tr>${[...l.storeys].reverse().map((s) => `<tr><td>${fmt(s.from_m, 1)} to ${fmt(s.to_m, 1)}</td><td>${fmt(s.wind_ms, 1)}</td><td>${fmt(s.design_kn)}</td><td>${fmt(s.shear_kn)}</td></tr>`).join("")}</table>
      <h5>Where people walk</h5><p class="note">${fmt(p.height_m, 1)} m above ground, the strongest spot is ${fmt(p.strongest, 1)} times the open wind. ${fmt(p.windy_share * 100)}% of the area around the building is windier than open ground, and ${fmt(p.sheltered_share * 100)}% is sheltered.</p>
      ${st.all ? `<h5>All directions</h5><table><tr><th>From</th><th>Load kN</th><th>Moment kNm</th><th>Suction kPa</th></tr>${st.all.directions.map((d) => `<tr><td>${d === st.all.worst ? `<b>${d.from} (worst)</b>` : d.from}</td><td>${fmt(d.shear_kn)}</td><td>${fmt(d.moment_knm)}</td><td>${fmt(d.suction_kpa, 2)}</td></tr>`).join("")}</table>` : ""}
      <div class="wt-row"><button class="btn" data-a="all" ${st.busy ? "disabled" : ""}>Test 8 directions</button><button class="btn" data-a="csv">Loads as CSV</button></div><p class="note">${esc(l.method)}</p>`;
  }
  function draw() {
    document.querySelector("#windBtn").classList.toggle("on", st.on); el.hidden = !st.on; if (document.activeElement !== f("from")) f("from").value = Math.round(st.from); o("point").textContent = compass(st.from); o("needle").setAttribute("transform", `rotate(${st.from})`);
    for (const k of ["quality", "vb", "terrain", "life", "cpi", "k3", "k4"]) if (document.activeElement !== f(k)) f(k).value = st[k]; f("cyclonic").checked = st.cyclonic; f("only").checked = st.only;
    for (const b of el.querySelectorAll("[data-mode]")) { b.classList.toggle("on", b.dataset.mode === st.mode); b.setAttribute("aria-pressed", b.dataset.mode === st.mode); if (b.dataset.mode === "live") { b.disabled = !st.live; b.title = st.live ? "" : "Turn on Weather and wind in Handover, Live twin"; } }
    for (const c of el.querySelectorAll("[data-s]")) c.checked = st.show[c.dataset.s]; const lv = el.querySelector('[data-a="useLive"]'); lv.hidden = !st.live || Math.abs(st.live.wind_from_deg - st.from) < 1; if (st.live) lv.textContent = `Use live wind (${st.live.wind_from})`;
    const go = el.querySelector('[data-a="run"]'); go.textContent = st.busy ? "Stop" : st.sim ? "Run again" : "Run"; go.classList.toggle("primary", !st.busy); const m = st.error || (st.stale && !st.busy ? "The model or the wind changed since this run. Run again to update." : ""); o("msg").hidden = !m; o("msg").textContent = m;
    const near = siteWind(bus).city; o("vbNote").textContent = st.vbTouched ? "" : near ? `Vb is that of ${near.name}, ${near.km} km from the site (Annex A). Confirm it on the wind map of the code.` : "Vb 47 m/s is an assumption: choose the city, or read it from the wind map of the code."; progress(); scaleText();
  }
  function progress() { o("busy").hidden = !st.busy; if (st.busy) { o("busy").querySelector("i").style.width = `${Math.round(st.progress * 100)}%`; o("busyText").textContent = `${busyAll}${st.averaging ? "Averaging the pressures" : "The air is settling"}: ${Math.round(st.progress * 100)}%`; } }
  const relist = () => { if (st.sim) try { st.loads = windLoads(st.sim, code(), { levels: viewer.root.children.length ? null : levelsOf(bus, st.sim.ground) }); st.error = ""; } catch (e) { st.error = e.message; } results(); draw(); };

  // ---------- running ----------
  const selected = () => window.__bimjaSelectedAuthored ? [window.__bimjaSelectedAuthored] : viewer._hl?.length ? [...viewer._hl] : null;
  function job(from, quality) { const ids = st.only ? selected() : null; if (st.only && !ids) throw new Error("Select the element to test first, or untick that option"); const scene = splitScene(bus.windScene(), ids); return { ...scene, ids, options: { from_deg: from, orient_deg: siteWind(bus).orient_deg, terrain: st.terrain, quality, level0: bus.windLevel0() } }; }
  async function start() {
    stop?.abort(); const ctl = (stop = new AbortController()); Object.assign(st, { busy: true, progress: 0, averaging: false, error: "", stale: false, sim: null, grid: null, frame: null, loads: null, all: null }); clear(); results(); draw();
    try { const j = job(st.from, st.quality); st.ids = j.ids;
      const sim = await runJob(j, { signal: ctl.signal, onGrid: (g) => { if (stop === ctl) { st.grid = g; stage(); draw(); } }, onFrame: (fr) => { if (stop !== ctl) return; st.frame = fr; st.progress = fr.progress; st.averaging = fr.averaging; paint(); progress(); } });
      if (stop !== ctl) return; stop = null; st.busy = null; if (!sim) return draw(), results(); st.sim = sim; st.frame = sim; paint(); relist();
    } catch (e) { if (stop === ctl) { stop = null; st.busy = null; st.error = e.message; clear(); draw(); results(); } }
  }
  async function every() { // eight directions, on the quick tunnel; the direction on screen stays
    const ctl = (stop = new AbortController()), list = []; st.busy = true; st.progress = 0; results(); draw(); try { for (let i = 0; i < 8 && !ctl.signal.aborted; i++) { const from = i * 45; busyAll = `Direction ${i + 1} of 8 (${compass(from)}). `; const sim = await runJob(job(from, "quick"), { signal: ctl.signal, onFrame: (fr) => { st.progress = (i + fr.progress) / 8; st.averaging = fr.averaging; progress(); } }); if (!sim) break; list.push(windLoads(sim, code(), { levels: levelsOf(bus, sim.ground) })); st.all = envelope(list); results(); } } catch (e) { st.error = e.message; } busyAll = ""; if (stop === ctl) { stop = null; st.busy = null; } draw(); results();
  }

  // ---------- 3D: everything in tunnel axes inside one turned group ----------
  const G = new THREE.Group(); G.name = "wind-tunnel"; viewer.scene.add(G); let air = null, tex = null, wallMat = null, painted = [], planes = {}, raf = 0, data = null;
  const drop = (x) => { x.traverse((m) => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } }); x.removeFromParent(); };
  function unpaint() { for (const [m, mat, base] of painted) { m.userData.baseMat = base; if (m.material === wallMat) m.material = mat; } painted = []; viewer.touch?.(); }
  function clear() { unpaint(); for (const c of [...G.children]) drop(c); air = null; planes = {}; tex?.dispose(); tex = null; wallMat?.dispose(); wallMat = null; cancelAnimationFrame(raf); raf = 0; }
  const frameOf = (g) => { const a = (g.axis * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return new THREE.Matrix4().makeBasis(new THREE.Vector3(c, 0, -s), new THREE.Vector3(-s, 0, -c), new THREE.Vector3(0, 1, 0)); }; // tunnel (x, y, z up) to the viewer (y up)
  function label(text, size) { const c = document.createElement("canvas"), x = c.getContext("2d"); x.font = "600 44px Inter, system-ui, sans-serif"; c.width = Math.ceil(x.measureText(text).width) + 48; c.height = 76; x.font = "600 44px Inter, system-ui, sans-serif"; x.fillStyle = "#111114dd"; x.beginPath(); x.roundRect(0, 0, c.width, 76, 18); x.fill(); x.fillStyle = "#f3f0ea"; x.textBaseline = "middle"; x.fillText(text, 24, 40); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set((size * c.width) / 76, size, 1); s.renderOrder = 20; return s; }
  function stage() { // the tunnel's outline, and a rake of arrows: longer where the approaching wind is faster
    const g = st.grid, [X, Y, Z] = [g.nx * g.dx, g.ny * g.dx, g.nz * g.dx]; G.matrixAutoUpdate = false; G.matrix.copy(frameOf(g)); G.matrixWorldNeedsUpdate = true;
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(X, Y, Z)), new THREE.LineBasicMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.35 })); box.position.set(g.origin[0] + X / 2, g.origin[1] + Y / 2, g.origin[2] + Z / 2); G.add(box);
    const [wx, wy] = g.wind, mid = [mean(g, 0), mean(g, 1)], half = (Math.abs(wx) * g.Ly + Math.abs(wy) * g.Lx) / 2 + 0.25 * g.D, depth = (Math.abs(wx) * g.Lx + Math.abs(wy) * g.Ly) / 2 + 0.9 * g.D, top = Math.max(g.H * 1.35, 0.6 * g.D), P = []; const L = 0.55 * g.D, tip = 0.055 * g.D;
    for (let i = -2; i <= 2; i++) for (let k = 0; k < 6; k++) { const h = ((k + 0.5) / 6) * top, len = L * Math.min(1.2, profile(h, g.terrain, g.H)), s = (i / 2) * half, bx = mid[0] - wx * depth - wy * s, by = mid[1] - wy * depth + wx * s, z = g.origin[2] + h, a = [bx - wx * len, by - wy * len, z], b = [bx, by, z]; P.push(...a, ...b); for (const q of [-1, 1]) P.push(...b, b[0] - wx * tip * 1.6 - wy * tip * q, b[1] - wy * tip * 1.6 + wx * tip * q, z); }
    const geo = new LineSegmentsGeometry().setPositions(P); const rake = new LineSegments2(geo, new LineMaterial({ color: 0xf3f0ea, linewidth: 1.6, transparent: true, opacity: 0.8 })); rake.frustumCulled = false; G.add(rake);
    const s = label(`Wind from ${compass(st.from)}`, 0.13 * Math.max(g.D, g.H * 0.6)); s.position.set(mid[0] - wx * (depth + L / 2), mid[1] - wy * (depth + L / 2), g.origin[2] + top * 1.12); G.add(s); viewer.touch?.();
    if (!st.framed && !viewer.walk) { st.framed = true; // look from upwind and to one side, with the building clear of the panel
      const to = new THREE.Vector3(mid[0], mid[1], g.origin[2] + 0.45 * g.H).applyMatrix4(G.matrix), dir = new THREE.Vector3(-0.62 * wx - 0.75 * wy, -0.62 * wy + 0.75 * wx, 0.42).transformDirection(G.matrix), R = 1.15 * g.D + 0.6 * Math.hypot(g.Lx, g.Ly, g.H), side = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), wide = viewer.el.clientWidth > 900 ? 0.17 * R : 0;
      to.addScaledVector(side, -wide); const pos = to.clone().addScaledVector(dir, 2.25 * R); viewer.camera.near = R / 100; viewer.camera.far = R * 60; viewer.camera.updateProjectionMatrix(); viewer.flyTo({ position: pos.toArray(), target: to.toArray() }, 1200); }
  }
  function mean(g, a) { if (g._mid) return g._mid[a]; let i0 = 1e9, i1 = 0, j0 = 1e9, j1 = 0; for (let k = 0; k < g.nz; k++) for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) if (g.solid[i + g.nx * (j + g.ny * k)] === 1) { if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; } g._mid = [g.origin[0] + ((i0 + i1 + 1) / 2) * g.dx, g.origin[1] + ((j0 + j1 + 1) / 2) * g.dx]; return g._mid[a]; }

  function paint() { const g = st.grid; if (!g || !st.frame || !st.on) return; data = st.frame; pressure(g); slices(g); streaks(g); viewer.touch?.(); }

  // Wall pressure: the coefficients as a 3D texture, read on the side of each surface that faces the camera and air.
  function pressure(g) {
    if (!st.show.pressure) return unpaint(); const n = g.nx * g.ny * g.nz, px = tex?.image.data || new Uint8Array(2 * n);
    for (let i = 0; i < n; i++) if (g.solid[i]) px[2 * i] = px[2 * i + 1] = 0; else { px[2 * i] = Math.round(255 * Math.min(1, Math.max(0, (data.cp[i] - CP0) / (CP1 - CP0)))); px[2 * i + 1] = 255; }
    if (!tex) { tex = new THREE.Data3DTexture(px, g.nx, g.ny, g.nz); tex.format = THREE.RGFormat; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.unpackAlignment = 1; } tex.needsUpdate = true;
    if (!wallMat) { const u = { wtMap: { value: tex }, wtInv: { value: frameOf(g).invert() }, wtO: { value: new THREE.Vector3(...g.origin) }, wtS: { value: new THREE.Vector3(g.nx * g.dx, g.ny * g.dx, g.nz * g.dx) }, wtD: { value: g.dx } }, col = (c) => `vec3(${c.map((v) => v.toFixed(3)).join(",")})`;
      wallMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, clippingPlanes: [viewer.section] });
      wallMat.onBeforeCompile = (s) => { Object.assign(s.uniforms, u);
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 wtP;").replace("#include <project_vertex>", "#include <project_vertex>\nwtP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nprecision highp sampler3D;\nvarying vec3 wtP; uniform sampler3D wtMap; uniform mat4 wtInv; uniform vec3 wtO, wtS; uniform float wtD;
          vec3 wtRamp(float c) { float t = c < 0.0 ? 0.5 - 0.5 * c / ${CP0.toFixed(2)} : 0.5 + 0.5 * c / ${CP1.toFixed(2)}; t = clamp(t, 0.0, 0.9999) * 4.0; vec3 a[5] = vec3[5](${PRESS.map(col).join(",")}); int i = int(t); return mix(a[i], a[i + 1], fract(t)); }`)
          .replace("#include <color_fragment>", `#include <color_fragment>
          { vec3 n = normalize(cross(dFdx(wtP), dFdy(wtP))); if (dot(n, cameraPosition - wtP) < 0.0) n = -n; vec2 v = vec2(0.0); for (int i = 1; i <= 3; i++) { vec3 q = ((wtInv * vec4(wtP + n * wtD * (0.35 + 0.35 * float(i)), 1.0)).xyz - wtO) / wtS; v = texture(wtMap, q).rg; if (v.g > 0.3) break; }
            vec3 c = v.g > 0.05 ? wtRamp(v.r / v.g * ${(CP1 - CP0).toFixed(2)} + ${CP0.toFixed(2)}) : vec3(0.35); diffuseColor.rgb = c * c; }`); }; } // squared: from screen colour to light
    if (!painted.length) { const only = st.ids && new Set(st.ids); for (const m of viewer.meshes()) { if (!m.isMesh || m.userData.isSpace || (only && !only.has(m.userData.authoredId ?? m.userData.expressID))) continue; painted.push([m, m.material, m.userData.baseMat]); m.userData.baseMat = wallMat; m.material = wallMat; } }
  }

  // Slices of the air speed: at street level, and upright through the middle of the building along the wind.
  const speedAt = (g, x, y, z) => { const i = Math.floor((x - g.origin[0]) / g.dx), j = Math.floor((y - g.origin[1]) / g.dx), k = Math.floor((z - g.origin[2]) / g.dx); if (i < 0 || j < 0 || k < 0 || i >= g.nx || j >= g.ny || k >= g.nz) return -1; const c = i + g.nx * (j + g.ny * k); return g.solid[c] ? -1 : Math.hypot(data.vel[3 * c], data.vel[3 * c + 1], data.vel[3 * c + 2]); };
  function slices(g) {
    const [wx, wy] = g.wind, m = mean(g, 0), n = mean(g, 1), W = 2.6 * g.D + Math.hypot(g.Lx, g.Ly) / 2, zc = (Math.floor(1.75 / g.dx) + 0.5) * g.dx, up = Math.min(g.nz * g.dx, g.H + 1.6 * g.D);
    for (const [k, w, h, at] of [["people", 2 * W, 2 * W, (a, b) => [m + a, n + b, g.origin[2] + zc]], ["section", 2 * W, up, (a, b) => [m + a * wx, n + a * wy, g.origin[2] + b + up / 2]]]) {
      if (!st.show[k]) { if (planes[k]) planes[k].visible = false; continue; } let p = planes[k]; const nx = 256, ny = Math.max(16, Math.round((256 * h) / w));
      if (!p) { const t = new THREE.DataTexture(new Uint8Array(4 * nx * ny), nx, ny); t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; p = planes[k] = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false })); if (k === "people") p.position.set(m, n, g.origin[2] + zc); else { p.matrixAutoUpdate = false; p.matrix.makeBasis(new THREE.Vector3(wx, wy, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(wy, -wx, 0)).setPosition(m, n, g.origin[2] + up / 2); } p.renderOrder = 5; G.add(p); }
      p.visible = true; const px = p.material.map.image.data, c = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = ((i + 0.5) / nx - 0.5) * w, b = ((j + 0.5) / ny - 0.5) * h, s = speedAt(g, ...at(a, b)), q = 4 * (i + nx * j), r = k === "people" ? Math.hypot(a, b) / W : Math.abs(a) / W; ramp(SPEED, s / VMAX, c); px[q] = c[0] * 255; px[q + 1] = c[1] * 255; px[q + 2] = c[2] * 255; px[q + 3] = s < 0 ? 0 : 215 * Math.min(1, Math.max(0, (1 - r) * 4)); } p.material.map.needsUpdate = true; }
  }

  // Moving air: particles carried by the simulated wind, each drawn with the last stretch of its path.
  const N = 900, K = 12;
  function streaks(g) {
    if (!st.show.air) { if (air) air.mesh.visible = false; return; } if (air) { air.mesh.visible = true; if (!raf) raf = requestAnimationFrame(tick); return; }
    const geo = new LineSegmentsGeometry().setPositions(new Float32Array(6 * N * (K - 1))).setColors(new Float32Array(6 * N * (K - 1))); const mesh = new LineSegments2(geo, new LineMaterial({ vertexColors: true, linewidth: 1.8, transparent: true, opacity: 0.9, depthWrite: false })); mesh.material.vertexShader = mesh.material.vertexShader.replace("void main() {", `varying float wtFade;\nvoid main() { wtFade = 1.0 - float(gl_InstanceID % ${K - 1}) / ${K - 1}.0;`); mesh.material.fragmentShader = mesh.material.fragmentShader.replace("void main() {", "varying float wtFade;\nvoid main() {").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= wtFade * wtFade;"); // the tail fades out
    mesh.frustumCulled = false; mesh.renderOrder = 6; G.add(mesh);
    air = { mesh, g, path: new Float32Array(3 * N * K), tone: new Float32Array(N * K), age: new Float32Array(N), pos: geo.attributes.instanceStart.data, col: geo.attributes.instanceColorStart.data, seed: 7, last: performance.now() }; for (let i = 0; i < N; i++) spawn(i, true); raf = requestAnimationFrame(tick);
  }
  const rnd = () => (air.seed = (air.seed * 16807) % 2147483647) / 2147483647;
  function spawn(i, anywhere) { const { g, path, tone, age } = air, [wx, wy] = g.wind, half = (Math.abs(wx) * g.Ly + Math.abs(wy) * g.Lx) / 2 + 0.9 * g.D, len = (Math.abs(wx) * g.Lx + Math.abs(wy) * g.Ly) / 2; let x, y, z, n = 0;
    do { const a = anywhere ? -len - 1.3 * g.D + rnd() * (2 * len + 4 * g.D) : -len - 1.3 * g.D + rnd() * 0.5 * g.D, s = (rnd() * 2 - 1) * half; x = mean(g, 0) + a * wx - s * wy; y = mean(g, 1) + a * wy + s * wx; z = g.origin[2] + Math.pow(rnd(), 1.3) * (g.H + 0.7 * g.D); } while (speedAt(g, x, y, z) < 0 && ++n < 20);
    for (let k = 0; k < K; k++) { const o = 3 * (i * K + k); path[o] = x; path[o + 1] = y; path[o + 2] = z; tone[i * K + k] = 0; } age[i] = rnd() * 3; }
  const vel = [0, 0, 0]; function wind(g, x, y, z) { // between the eight cells around a point
    const V = data.vel, fx = (x - g.origin[0]) / g.dx - 0.5, fy = (y - g.origin[1]) / g.dx - 0.5, fz = Math.max(0, (z - g.origin[2]) / g.dx - 0.5), i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz); if (i < 0 || j < 0 || i >= g.nx - 1 || j >= g.ny - 1 || k >= g.nz - 1) return false; const a = fx - i, b = fy - j, c = fz - k; vel[0] = vel[1] = vel[2] = 0;
    for (let q = 0; q < 8; q++) { const w = (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? c : 1 - c), o = 3 * (i + (q & 1) + g.nx * (j + ((q >> 1) & 1) + g.ny * (k + (q >> 2)))); vel[0] += w * V[o]; vel[1] += w * V[o + 1]; vel[2] += w * V[o + 2]; } return true; }
  function tick(now) {
    raf = 0; if (!air || !st.on || !st.show.air) return; raf = requestAnimationFrame(tick); const dt = (now - air.last) / 1000; if (dt < 0.03) return; air.last = now; const { g, path, tone, age, pos, col } = air, step = Math.min(0.08, dt) * 0.55 * g.D, c = [], [wx, wy] = g.wind, far = (Math.abs(wx) * g.Lx + Math.abs(wy) * g.Ly) / 2 + 3 * g.D; // the air crosses the building's size in about two seconds, at any wind speed
    for (let i = 0; i < N; i++) { const h = 3 * i * K; path.copyWithin(h + 3, h, h + 3 * (K - 1)); tone.copyWithin(i * K + 1, i * K, i * K + K - 1); let x = path[h], y = path[h + 1], z = path[h + 2]; age[i] += dt;
      const ok = wind(g, x, y, z), s = ok ? Math.hypot(vel[0], vel[1], vel[2]) : 0; x += vel[0] * step; y += vel[1] * step; z += vel[2] * step; const a = (x - mean(g, 0)) * wx + (y - mean(g, 1)) * wy; if (!ok || a > far || age[i] > 14 || (s < 0.03 && age[i] > 4) || speedAt(g, x, y, z) < 0) { spawn(i, false); continue; } path[h] = x; path[h + 1] = y; path[h + 2] = Math.max(g.origin[2] + 0.02 * g.dx, z); tone[i * K] = s; }
    const P = pos.array, C = col.array; for (let i = 0, q = 0; i < N; i++) for (let k = 0; k < K - 1; k++, q += 6) { const o = 3 * (i * K + k); for (let a = 0; a < 6; a++) P[q + a] = path[o + a]; ramp(SPEED, tone[i * K + k] / VMAX, c); for (let a = 0; a < 3; a++) C[q + a] = C[q + 3 + a] = c[a] * c[a]; }
    pos.needsUpdate = col.needsUpdate = true; viewer.touch?.();
  }

  // ---------- events ----------
  /** Live wind is shown from where it blows: turns the tunnel when it stands another way. */
  const faceLive = () => { if (st.mode !== "live" || !st.live || Math.round(st.live.wind_from_deg) % 360 === st.from) return false; turned(st.live.wind_from_deg); start(); return true; };
  const turned = (deg) => { st.from = ((Math.round(deg) % 360) + 360) % 360; st.touched = true; if (st.sim || st.busy) st.stale = true; draw(); };
  const dial = el.querySelector(".wt-dir svg"); dial.addEventListener("pointerdown", (e) => dial.setPointerCapture(e.pointerId)); const aim = (e) => { const r = dial.getBoundingClientRect(); turned(Math.round((Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 36) / Math.PI) * 5); }; dial.addEventListener("pointermove", (e) => { if (e.buttons & 1) aim(e); }); dial.addEventListener("pointerup", (e) => { aim(e); start(); });
  el.addEventListener("click", (e) => { const a = e.target.closest("[data-a]")?.dataset.a, m = e.target.closest("[data-mode]"); if (m) { st.mode = m.dataset.mode; if (!faceLive()) { draw(); results(); } } if (a === "close") toggle(false); if (a === "run") { if (st.busy) { stop?.abort(); st.busy = null; stop = null; busyAll = ""; if (!st.sim) clear(); draw(); results(); } else start(); } if (a === "useLive") { turned(st.live.wind_from_deg); start(); } if (a === "all") every(); if (a === "csv") csv(); });
  el.addEventListener("change", (e) => { const s = e.target.dataset.s, k = e.target.dataset.f; if (s) { st.show[s] = e.target.checked; paint(); scaleText(); return; } if (!k) return; const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    if (k === "from") { turned(+v || 0); return start(); } if (k === "quality") { st.quality = v; if (st.sim) st.stale = true; return draw(); } if (k === "city") { const c = CITIES.find((x) => x.name === v); if (c) { st.vb = c.vb; st.vbTouched = true; } return relist(); } if (k === "only") { st.only = v; if (st.sim) st.stale = true; return draw(); } if (k === "cyclonic") st.cyclonic = v; else st[k] = +v; if (k === "vb") st.vbTouched = true; if (k === "terrain" && st.sim) { st.stale = true; return draw(); } relist(); });
  function csv() { const l = st.loads; if (!l) return; const rows = [["Wind loads", l.wind.from, `${l.wind.design_ms} m/s at the roof`, "IS 875 (Part 3): 2015"], [], ["From m", "To m", "Wind m/s", "Tunnel kN", "Code kN", "Design kN", "Shear kN", "Moment kNm"], ...l.storeys.map((s) => [s.from_m, s.to_m, s.wind_ms, s.tunnel_kn, s.code_kn, s.design_kn, s.shear_kn, s.moment_knm]), [], ["Wall", "Role", "Area m2", "Mean Cp", "Code Cp", "Push kPa", "Suction kPa"], ...[...l.walls, ...(l.roof ? [l.roof] : [])].map((w) => [w.facade, w.role, w.area_m2, w.cp_mean, w.cp_code, w.push_kpa, w.suction_kpa]), [], ...l.warnings.map((w) => [w]), [l.method]]; download("wind-loads.csv", rows.map((r) => r.map((v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : v ?? "")).join(",")).join("\n"), "text/csv"); }
  bus.onSettled((evs) => { if (!st.on || !evs.some((e) => e.result?.diff && (e.result.diff.added.length || e.result.diff.removed.length || e.result.diff.modified.length))) return; if (st.busy) return start(); if (st.sim) { unpaint(); st.stale = true; draw(); } });

  function toggle(on = !st.on) { st.on = on; if (!on) { st.framed = false; stop?.abort(); stop = null; st.busy = null; busyAll = ""; clear(); st.sim = st.frame = st.grid = null; st.loads = st.all = null; st.stale = false; st.error = ""; viewer.touch?.(); draw(); return st; }
    if (!st.vbTouched) st.vb = siteWind(bus).vb ?? 47; draw(); start(); return st; }
  /** The live weather reading arrived: turning the wind on opens the tunnel with it. */
  function live(w) { if (w?.wind_from_deg == null || w.wind_ms == null) return; const first = !st.live; st.live = w; if (first && !st.on) { if (!st.touched) st.from = Math.round(w.wind_from_deg) % 360; toggle(true); } else { draw(); results(); } }
  function command(a = {}) {
    if (a.from_deg != null) { if (!(a.from_deg >= 0 && a.from_deg <= 360)) throw Object.assign(new Error("from_deg: compass bearing the wind comes from, 0 to 360"), { code: "bad_arg" }); } const again = (a.from_deg != null && a.from_deg !== st.from) || (a.quality && a.quality !== st.quality) || (a.terrain && +a.terrain !== st.terrain);
    if (a.vb != null || a.terrain != null) designWind({ ...code(), ...(a.vb != null && { vb: a.vb }), ...(a.terrain != null && { terrain: a.terrain }) }); if (a.quality && !["quick", "standard", "fine"].includes(a.quality)) throw Object.assign(new Error("quality: quick, standard or fine"), { code: "bad_arg" });
    if (a.from_deg != null) { st.from = a.from_deg % 360; st.touched = true; } if (a.quality) st.quality = a.quality; if (a.vb != null) { st.vb = +a.vb; st.vbTouched = true; } if (a.terrain) st.terrain = +a.terrain; if (a.speed) { st.mode = a.speed === "live" && st.live ? "live" : "design"; if (a.from_deg == null && st.on && faceLive()) return command(); } if (a.show) for (const k in st.show) if (a.show[k] != null) st.show[k] = !!a.show[k];
    if (a.on === false) toggle(false); else if (a.on && !st.on) toggle(true); else if (st.on && (a.run || again)) start(); else if (st.on) { relist(); paint(); }
    return { on: st.on, running: !!st.busy, progress: +st.progress.toFixed(2), from_deg: st.from, error: st.error || undefined, stale: st.stale || undefined, loads: st.loads };
  }
  draw(); return { toggle, live, command, state: st, group: G };
}
