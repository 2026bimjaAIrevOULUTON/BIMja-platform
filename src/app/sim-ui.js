// Twin workspace, simulation side: locate the project from a pin, drape OpenStreetMap context (imagery and
// buildings) under it, put the real sun in the sky for any date and time with shadows, play a day, and run the
// solar study (sun hours, kWh/m², ground shadow) with an exposure heatmap on the model.
import * as THREE from "three";
import { tilesAround, sharperTiles, nasaDay, NASA_TILES, overpassQuery, osmBuildings } from "../geo/context.js";
import { parseOSM, cityLayers } from "../geo/osm-city.js";
import { modelOf } from "../author/model.js";
import { installNorthUI } from "./north-ui.js";
import { LIVE_SOURCES, weatherUrl, airUrl, quakesUrl, normalizeWeather, normalizeAir, normalizeQuakes } from "../twin/live.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const M = 0.001;

export function installSimUI({ bus, viewer, run, toast, download, downloadBlob, rebuild, wind }) {
  const ctx = new THREE.Group(); ctx.name = "map-context"; viewer.scene.add(ctx);
  const tileGroup = new THREE.Group(), bldGroup = new THREE.Group(); ctx.add(tileGroup, bldGroup);
  const loader = new THREE.TextureLoader(); loader.setCrossOrigin("anonymous");
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.38 })); catcher.rotation.x = -Math.PI / 2; catcher.receiveShadow = true; catcher.visible = false; viewer.scene.add(catcher);
  const sun = viewer.scene.children.find((o) => o.isDirectionalLight); viewer.scene.add(sun.target);
  let sunOn = false, playing = null, exposure = false;
  const geo = () => bus.extra.geo;
  const ground = () => { const b = new THREE.Box3().setFromObject(viewer.auth); return b.isEmpty() ? 0 : b.min.y; };

  // ---------- location ----------
  function renderLoc() {
    const g = geo(); const L = g?.location;
    $("#locInfo").innerHTML = L ? `<b>${esc(L.label || "Located")}</b> · ${L.lat.toFixed(5)}, ${L.lon.toFixed(5)} · ${esc(g.crs)} · UTC${L.timezone >= 0 ? "+" : ""}${L.timezone} · convergence ${L.convergence_deg.toFixed(3)}° · <a href="https://www.google.com/maps/@${L.lat},${L.lon},18z" target="_blank" rel="noopener">Open in Google Maps</a>` : "Not located yet: paste a Google Maps pin (lat, lon).";
    if (L) { $("#locLat").value = L.lat; $("#locLon").value = L.lon; $("#locTz").value = L.timezone; $("#locOrient").value = L.orient_deg || 0; }
  }
  $("#geoLocate").onclick = async () => { const [la, lo] = $("#locLat").value.includes(",") ? $("#locLat").value.split(",") : [$("#locLat").value, $("#locLon").value];
    const r = await run("geolocate", { lat: +la, lon: +lo, timezone: $("#locTz").value === "" ? undefined : +$("#locTz").value, orient_deg: +$("#locOrient").value || 0, height_m: +$("#locH").value || 0 });
    if (r.ok) { toast(`Located: ${r.data.crs}`); renderLoc(); if ($("#ctxImagery").checked) mapContext(); } else toast(r.refusals[0].message); };
  $("#locInfoBtn").onclick = async () => { const r = await run("location", {}); if (r.ok) renderLoc(); };

  // ---------- map context ----------
  const KEY = "bimja.esri", stored = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage blocked: this visit only */ } return null; };
  let satKey = stored(KEY) || ""; if (stored("bimja.ground")) $("#ctxImagery").checked = false; // a person who turned the online map off keeps it off
  const SOURCES = ["satellite", "sentinel", "nasa", "osm"], chosen = stored("bimja.source"); $("#ctxSource").value = SOURCES.includes(chosen) && (chosen !== "satellite" || satKey) ? chosen : satKey ? "satellite" : "osm"; // Esri's pictures with the person's key, the street map without one
  const wanted = () => $("#ctxImagery").checked && $("#ctxSource").value;
  const showKey = () => { $("#ctxSource").options[0].disabled = !satKey; $("#ctxKey").placeholder = satKey ? "ArcGIS key saved in this browser" : "Your ArcGIS key, for sharp pictures";
    $("#setMapNow").textContent = satKey ? "An ArcGIS key is saved in this browser: the ground shows Esri’s satellite pictures." : "No ArcGIS key yet: the ground shows the OpenStreetMap street map."; $("#ctxKeyClear").hidden = !satKey; };
  const say = (t) => { $("#ctxInfo").textContent = t; };
  let round = 0, reading = null, floorY = 0; // floorY: height of the ground picture in the view
  const groundMat = (lift = 0) => new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 32 - lift }); // behind site lines a few cm above it, also from far away
  const addGround = (geom, mat) => { geom.computeVertexNormals(); const m = new THREE.Mesh(geom, mat); m.receiveShadow = true; m.userData.context = true; tileGroup.add(m); };
  const clearGround = () => { for (const m of tileGroup.children) { m.material.map?.dispose(); m.material.dispose(); m.geometry.dispose(); } tileGroup.clear(); };
  /** Lays tiles down; resolves with how many arrived. */
  const layTiles = (tiles, y, mine, lift = 0) => Promise.all(tiles.map((t) => new Promise((done) => {
    const geom = new THREE.BufferGeometry(); const P = [t.nw, t.ne, t.se, t.sw].map(([x, n]) => [x, y, -n]);
    geom.setAttribute("position", new THREE.Float32BufferAttribute([...P[0], ...P[3], ...P[1], ...P[1], ...P[3], ...P[2]], 3)); geom.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0], 2));
    const mat = groundMat(lift); if (lift) mat.visible = false; addGround(geom, mat);
    loader.load(t.url, (tex) => { if (mine !== round) { tex.dispose(); return done(0); } tex.colorSpace = THREE.SRGBColorSpace; mat.map = tex; mat.visible = true; mat.needsUpdate = true; done(1); }, undefined, () => done(0));
  }))).then((n) => n.reduce((a, b) => a + b, 0));

  /** Draws one ground picture and says what it is: source, date and size of a pixel. A source that gives nothing hands over to the next, so the ground is never blank without a reason. */
  async function drawGround(source, g, radius_m, y0, mine, credit) {
    const live = () => mine === round, next = async (to, why) => { if (!live()) return; toast(why); clearGround(); await drawGround(to, g, radius_m, y0, mine, credit); };
    if (source === "satellite" && !satKey) source = "osm";
    if (source === "sentinel") {
      say("Looking for the latest clear satellite picture…"); reading = new AbortController(); const { signal } = reading, slow = setTimeout(() => reading?.signal === signal && reading.abort(), 60000);
      try {
        const S = await import("../geo/sentinel.js"), pic = await S.latestPicture(g, Math.min(5000, Math.max(1500, radius_m)), { signal }); if (!live()) return;
        const c = document.createElement("canvas"); c.width = pic.width; c.height = pic.height; c.getContext("2d").putImageData(new ImageData(pic.rgba, pic.width, pic.height), 0, 0);
        const D = S.drape(pic, g), n = D.cells + 1, index = []; for (let j = 0; j < D.cells; j++) for (let i = 0; i < D.cells; i++) { const a = j * n + i; index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
        const geom = new THREE.BufferGeometry(); geom.setAttribute("position", new THREE.Float32BufferAttribute(D.positions.flatMap(([x, y]) => [x, y0, -y]), 3)); geom.setAttribute("uv", new THREE.Float32BufferAttribute(D.uvs.flat(), 2)); geom.setIndex(index);
        const mat = groundMat(); mat.map = new THREE.CanvasTexture(c); mat.map.colorSpace = THREE.SRGBColorSpace; addGround(geom, mat);
        credit(`Satellite ${pic.date}, 10 m per pixel`); credit(pic.attribution);
        say(`Sentinel-2, taken ${pic.date}, 10 m per pixel${pic.hidden_pct > 2 ? `, ${pic.hidden_pct}% under cloud or shadow` : ""}. It shows roads, fields and large buildings, not small ones. ${satKey ? "" : "Add a free ArcGIS key for sharp pictures. "}Not survey accurate.`);
      } catch (e) { if (live()) await next("osm", `Satellite picture: ${signal.aborted ? "it took too long" : e.message}. Showing the street map.`); } finally { clearTimeout(slow); }
      return;
    }
    if (source === "nasa") {
      for (const ago of [1, 2, 3]) { const date = nasaDay(ago), T = tilesAround(g, Math.max(NASA_TILES.minRadius, radius_m), null, { nasaDate: date }); say("Reading NASA’s picture…"); const n = await layTiles(T.tiles, y0, mine); if (!live()) return; if (!n) { clearGround(); continue; }
        credit(`${date}, 250 m per pixel`); credit(T.attribution); say(`NASA, taken ${date}, 250 m per pixel. The newest daily picture of the region: weather, smoke, floods. Far too coarse to see a building.`); return; }
      return next("osm", "NASA’s picture did not load. Showing the street map.");
    }
    const sat = source === "satellite", T = tilesAround(g, radius_m, null, { satelliteKey: sat ? satKey : null }); say(sat ? "Reading Esri’s satellite pictures…" : "Reading the street map…"); credit(T.attribution);
    const n = await layTiles(T.tiles, y0, mine); if (!live()) return;
    if (!n) { credit(null); if (sat) return next("osm", "Esri’s pictures did not load. Check your ArcGIS key in Settings. Showing the street map."); say("The street map did not load. Check your connection."); return toast("The map did not load. Check your connection."); }
    // linked drawings that reach beyond the chosen radius get a wider, coarser picture underneath, so that none of them hangs over a blank ground
    const wide = Math.min(5000, bus.dwgReach || 0); if (wide > radius_m * 1.15) await layTiles(tilesAround(g, wide, null, { satelliteKey: sat ? satKey : null }).tiles, y0 - 0.05, mine, -8); if (!live()) return;
    if (!sat) return say("OpenStreetMap: a drawn street map, not a photograph. Not survey accurate.");
    const px = (z) => ((156543.03392 * Math.cos((g.location.lat * Math.PI) / 180)) / 2 ** z).toFixed(1), tell = (z) => say(`Esri World Imagery, shown at up to ${px(z)} m per pixel. Not live: Esri mixes dates, often one to several years old. Not survey accurate.`); tell(T.zoom);
    if (T.zoom === 18) { const near = await sharperTiles(g, Math.min(radius_m, 250), 19, satKey); if (live() && near.length && (await layTiles(near, y0 + 0.01, mine, 8)) && live()) tell(19); }
  }

  const place = () => { const g = geo(); return g?.location ? JSON.stringify([g.anchor, g.location.lat, g.location.lon, g.location.orient_deg]) : ""; }; let standsOn = ""; // where the ground in view was drawn for
  bus.groundAgain = () => { if (geo()?.location && wanted()) mapContext(); }; // the linked drawings reach further than before
  async function mapContext({ imagery = wanted(), buildings = $("#ctxBuildings").checked, radius_m = +$("#ctxRadius").value || 500 } = {}) {
    const mine = ++round, credits = [], credit = (t) => { if (mine !== round) return; if (t === null) credits.length = 0; else if (t && !credits.includes(t)) credits.push(t); $("#mapAttribution").innerHTML = credits.map((c) => esc(c).replace(/^Powered by Esri/, 'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>')).join(" · "); $("#mapAttribution").hidden = !credits.length; };
    standsOn = place(); reading?.abort(); reading = null; clearGround(); bldGroup.clear(); $("#mapAttribution").hidden = true; say(""); const g = geo(); if (!g?.location) return { imagery: 0, buildings: 0 };
    const y0 = (floorY = Math.min(ground(), 0) - 0.06); let nB = 0; viewer.grid.visible = !imagery;
    const drawn = imagery ? drawGround(imagery === true ? "osm" : imagery, g, radius_m, y0, mine, credit) : null;
    if (buildings) {
      try { const b = new THREE.Box3().setFromObject(viewer.auth); const ex = b.isEmpty() ? null : [b.min.x, -b.max.z, b.max.x, -b.min.z];
        const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: overpassQuery(g, radius_m) }) }); if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const found = await res.json(); if (mine !== round) return { imagery: 0, buildings: 0 }; // asked again meanwhile
        const list = osmBuildings(found, g, { exclude: ex }); const mat = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.9, transparent: true, opacity: 0.92 });
        for (const bd of list) { const sh = new THREE.Shape(bd.outline.map(([x, y]) => new THREE.Vector2(x, y))); const geom = new THREE.ExtrudeGeometry(sh, { depth: bd.height_m - bd.min_height_m, bevelEnabled: false });
          geom.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geom, mat); m.position.y = y0 + bd.min_height_m; m.castShadow = m.receiveShadow = true; m.userData.context = true; bldGroup.add(m); nB++; }
        credit("© OpenStreetMap contributors");
      } catch (e) { toast(`OSM buildings: ${e.message}`); }
    }
    await drawn; if (mine !== round) return { imagery: 0, buildings: 0 }; dispatchEvent(new Event("bimja:map")); if (sunOn) applySun(); return { imagery: tileGroup.children.length, buildings: nB };
  }
  // coordinates under the cursor and the check against what stands around the site: off the first load, once a project is located
  let gis = null; const loadGis = () => (gis ||= import("./gis-ui.js").then((m) => m.installGisUI({ bus, viewer, groundY: () => floorY, credit: () => { const el = $("#mapAttribution"), t = "© OpenStreetMap contributors"; if (el.hidden) el.textContent = t; else if (!el.textContent.includes(t)) el.append(` · ${t}`); el.hidden = false; } }))).catch((e) => { gis = null; throw e; });
  bus.onSettled(() => { if (!gis && geo()?.anchor) loadGis().catch(() => {}); });
  bus.register("site_fit", (a) => loadGis().then((g) => g.fit(a)), { kind: "view" });
  $("#siteFit").onclick = async () => { $("#siteFitResult").textContent = "Reading the existing buildings, roads and utilities…"; const r = await run("site_fit", { radius_m: +$("#ctxRadius").value || 500 }); if (!r.ok && /^Reading/.test($("#siteFitResult").textContent)) $("#siteFitResult").textContent = r.refusals[0].message; };
  $("#siteFitOff").onclick = () => run("site_fit", { show: false });
  bus.register("map_context", (a, cmd) => {
    const imagery = a.imagery === false ? false : SOURCES.includes(a.imagery) ? a.imagery : $("#ctxSource").value;
    if (typeof a.imagery === "string" && !SOURCES.includes(a.imagery)) throw Object.assign(new Error(`imagery is true, false or one of ${SOURCES.join(", ")}`), { code: "bad_arg" });
    $("#ctxImagery").checked = !!imagery; if (imagery) $("#ctxSource").value = imagery; $("#ctxBuildings").checked = !!a.buildings; $("#ctxRadius").value = a.radius_m ?? 500; showKey(); // locating the project again keeps this choice
    const person = !cmd?.actor || cmd.actor === "human", off = stored("bimja.ground"); // "off": turned off by a person, "agent": by an agent. Both last; an agent can end its own, only a person ends a person's
    if (!imagery) { if (person || !off) stored("bimja.ground", person ? "off" : "agent"); } else if (person || off === "agent") stored("bimja.ground", "");
    mapContext(); return { requested: true, imagery, buildings: !!a.buildings, ...(imagery === "satellite" ? { sharp: !!satKey } : {}) };
  }, { kind: "view" });
  $("#ctxImagery").onchange = () => { stored("bimja.ground", $("#ctxImagery").checked ? "" : "off"); mapContext(); }; $("#ctxBuildings").onchange = () => mapContext();
  $("#ctxSource").onchange = () => { const v = $("#ctxSource").value; stored("bimja.source", v); showKey(); if (!$("#ctxImagery").checked) return; mapContext(); if (v === "nasa" && geo()?.location) run("camera", { center: [0, 0], radius: 40000, top: true }); };
  const setKey = (k) => { satKey = k; stored(KEY, satKey); $("#ctxKey").value = ""; $("#ctxSource").value = satKey ? "satellite" : "osm"; stored("bimja.source", $("#ctxSource").value); showKey(); toast(satKey ? "Key saved in this browser only" : "Key removed"); mapContext(); };
  $("#ctxKeySave").onclick = () => setKey($("#ctxKey").value.trim()); $("#ctxKeyClear").onclick = () => setKey(""); showKey();

  // ---------- city context: OpenStreetMap -> layered commands ----------
  let cityPlan = null;
  async function planCity() {
    const g = geo(); if (!g?.location) throw new Error("Locate the project first");
    const { lat, lon } = g.location; const r = Math.min(1500, Math.max(100, +$("#cityRadius").value || 800));
    const dlat = r / 111320, dlon = r / (111320 * Math.cos((lat * Math.PI) / 180)); const res = await fetch(`https://api.openstreetmap.org/api/0.6/map?bbox=${(lon - dlon).toFixed(5)},${(lat - dlat).toFixed(5)},${(lon + dlon).toFixed(5)},${(lat + dlat).toFixed(5)}`); if (!res.ok) throw new Error(`OpenStreetMap API ${res.status}`); const text = await res.text();
    const box = new THREE.Box3().setFromObject(viewer.auth); const ex = box.isEmpty() ? null : [box.min.x - 2, -box.max.z - 2, box.max.x + 2, -box.min.z + 2];
    cityPlan = cityLayers(parseOSM(text), g, { radius_m: r, exclude: ex, infill: $("#cityInfill").checked, services: $("#cityServices").checked, furniture: $("#cityFurniture").checked }); return cityPlan;
  }
  async function runCityLayer(i) { const l = cityPlan.layers[i]; const r = await run("script", { commands: l.commands }); $("#cityStatus").textContent = `${l.layer}: ${l.title} (${l.commands.length})${r.ok ? "" : " failed: " + r.refusals?.[0]?.message}`; return r.ok; }
  $("#cityBuild").onclick = async () => { try { $("#cityStatus").textContent = "Reading OpenStreetMap…"; const p = await planCity(); await run("script", { commands: p.families });
      for (let i = 0; i < p.layers.length; i++) { if (!(await runCityLayer(i))) break; await new Promise((r) => setTimeout(r, 30)); }
      $("#cityStatus").textContent = `City built: ${p.stats.commands} commands in ${p.layers.length} layers · ${p.stats.osm_buildings} mapped buildings, ${p.stats.infill_blocks} indicative infill blocks, ${p.stats.roads} roads · ${p.attribution}`; } catch (e) { $("#cityStatus").textContent = e.message; } };
  window.__bimjaCity = { plan: planCity, runLayer: runCityLayer, families: () => run("script", { commands: cityPlan.families }) };

  // ---------- layers ----------
  const hidden = new Set(), modelsOff = new Set();
  function applyLayers() { const els = bus.model.data.elements; viewer.auth.traverse((o) => { if (o.isMesh && o.userData?.authoredId) { const e = els[o.userData.authoredId]; o.visible = !((e?.layer && hidden.has(e.layer)) || (e && modelsOff.has(modelOf(bus.model.data, e)))); } }); viewer.touch?.(); }
  // named models: one switch each, with its own IFC and FBX file
  function renderModels() { const all = bus.model.data.models || {}, codes = Object.keys(all); $("#modelHead").hidden = $("#modelAll").hidden = !codes.length; if (!codes.length) { $("#modelList").innerHTML = ""; return; }
    const mapped = !!bus.extra.geo?.crs, n = {}; for (const e of Object.values(bus.model.data.elements)) { const k = modelOf(bus.model.data, e); if (k) n[k] = (n[k] || 0) + 1; }
    $("#modelList").innerHTML = codes.map((k) => `<div class="fmodel"><label class="chk lay" title="${esc(all[k].status || "")}"><input type="checkbox" data-model="${esc(k)}" ${modelsOff.has(k) ? "" : "checked"}> <b>${esc(all[k].title)}</b> <span class="num">${n[k] || "empty"}</span></label>${n[k] ? `<button class="btn mini" data-ifc="${esc(k)}" title="Export this model as IFC4, near the origin, with its map position inside (for Revit)">IFC</button>${mapped ? `<button class="btn mini" data-utm="${esc(k)}" title="Export this model as IFC4 placed at its map coordinates (for Navisworks)">UTM</button>` : ""}<button class="btn mini" data-fbx="${esc(k)}" title="Export this model as FBX">FBX</button>` : ""}</div>`).join(""); }
  const fileName = (code, ext) => `${code}_${bus.model.data.models[code].title.replace(/[^\w.-]+/g, "_")}.${ext}`;
  $("#modelList").addEventListener("change", (e) => { const k = e.target.dataset.model; if (k) run("model_visibility", { models: { [k]: e.target.checked } }); });
  $("#modelList").addEventListener("click", async (e) => { const b = e.target.closest("button"); if (!b) return; const k = b.dataset.ifc || b.dataset.utm || b.dataset.fbx, fbx = !!b.dataset.fbx; b.disabled = true; await new Promise((r) => setTimeout(r, 20));
    const r = await run(fbx ? "export_fbx" : "export_ifc", { model: k, neutral: true, ...(b.dataset.utm ? { coordinates: "utm" } : {}) }); b.disabled = false; if (!r.ok) return toast(r.refusals[0].message);
    if (!fbx) download(fileName(k, b.dataset.utm ? "utm.ifc" : "ifc"), r.data, "application/x-step"); else downloadBlob(fileName(k, "fbx"), new Blob([Uint8Array.from(atob(r.data.base64), (c) => c.charCodeAt(0))])); });
  $("#modelAll").addEventListener("click", (e) => { const v = e.target.dataset.all; if (v != null) run("model_visibility", { models: Object.fromEntries(Object.keys(bus.model.data.models || {}).map((k) => [k, !!v])) }); });
  bus.register("model_visibility", (a) => { const all = bus.model.data.models || {}; for (const k of Object.keys(a.models || {})) if (!all[k]) throw Object.assign(new Error(`no model ${k}`), { code: "bad_arg" }); for (const [k, v] of Object.entries(a.models || {})) { if (v) modelsOff.delete(k); else modelsOff.add(k); } applyLayers(); renderModels(); return { off: [...modelsOff] }; }, { kind: "view" });
  function renderLayers() { const counts = {}; for (const e of Object.values(bus.model.data.elements)) if (e.layer) counts[e.layer] = (counts[e.layer] || 0) + 1; const names = Object.keys(counts).sort();
    $("#layerHead").hidden = !names.length; $("#layerList").innerHTML = names.map((n) => `<label class="chk lay"><input type="checkbox" data-layer="${esc(n)}" ${hidden.has(n) ? "" : "checked"}> <b>${esc(n)}</b> <span class="num">${counts[n]}</span></label>`).join(""); }
  $("#layerList").onchange = (e) => { const n = e.target.dataset.layer; if (!n) return; run("layer_visibility", { layers: { [n]: e.target.checked } }); };
  bus.register("layer_visibility", (a) => { for (const [n, v] of Object.entries(a.layers || {})) { if (v) hidden.delete(n); else hidden.add(n); } applyLayers(); renderLayers(); return { hidden: [...hidden] }; }, { kind: "view" });
  bus.onSettled(() => { clearTimeout(window.__layT); window.__layT = setTimeout(() => { renderModels(); renderLayers(); applyLayers(); }, 60); });

  // ---------- live data (weather, wind, air, quakes) ----------
  const live = { weather: null, air: null, quakes: null, at: {} }; const timers = {};
  const card = (k, v, sub = "") => `<div class="livecard"><span class="k">${esc(k)}</span><b>${esc(v)}</b>${esc(sub)}</div>`;
  function renderLive() { const w = live.weather, a = live.air, qs = live.quakes; const c = [];
    if (w) c.push(card("Temperature", `${w.temp_c} °C`, `RH ${w.rh}% · cloud ${w.cloud_pct}%`), card("Wind", `${w.wind_ms} m/s from ${w.wind_from}`, `gusts ${w.gust_ms} m/s`), card("Sunlight now", `${w.ghi_w_m2} W/m²`, `rain ${w.rain_mm} mm`));
    if (a) c.push(card("Air quality (US AQI)", `${a.us_aqi} · ${a.us_band}`, `PM2.5 ${a.pm2_5} · PM10 ${a.pm10} µg/m³`));
    if (qs) c.push(card("Earthquakes M2.5+, 7 days", `${qs.length} within 1000 km`, qs[0] ? `nearest M${qs[0].mag} ${qs[0].distance_km} km` : "none"));
    $("#liveCards").innerHTML = c.join(""); $("#liveCredits").textContent = Object.keys(live.at).map((k) => `${LIVE_SOURCES[k].credit} (${LIVE_SOURCES[k].licence}), ${live.at[k]}`).join(" · "); }
  installNorthUI({ bus, viewer, run, toast });
  async function poll(kind) { const g = geo(); if (!g?.location) return; const loc = g.location;
    try { const r = await fetch(kind === "weather" ? weatherUrl(loc) : kind === "air" ? airUrl(loc) : quakesUrl()); if (!r.ok) throw new Error(`${LIVE_SOURCES[kind].name} ${r.status}`); const j = await r.json();
      const v = kind === "weather" ? normalizeWeather(j) : kind === "air" ? normalizeAir(j) : normalizeQuakes(j, loc, 1000); if (!v) throw new Error(`${LIVE_SOURCES[kind].name}: unexpected response`);
      live[kind] = v; live.at[kind] = new Date().toLocaleTimeString(); renderLive(); if (kind === "weather" && $("#liveWeather").checked) wind?.(v); } catch (e) { toast(e.message); } }
  function setLive(kind, on) { clearInterval(timers[kind]); if (on) { poll(kind); timers[kind] = setInterval(() => poll(kind), LIVE_SOURCES[kind].every_s * 1000); } else { live[kind] = null; delete live.at[kind]; renderLive(); } }
  for (const [id, kind] of [["#liveWeather", "weather"], ["#liveAir", "air"], ["#liveQuakes", "quakes"]]) $(id).onchange = (e) => { if (!geo()?.location) { e.target.checked = false; return toast("Locate the project first"); } setLive(kind, e.target.checked); };
  bus.register("live_data", (a) => { if (!geo()?.location) throw Object.assign(new Error("locate the project first"), { code: "no_location" });
    for (const [kind, id] of [["weather", "#liveWeather"], ["air", "#liveAir"], ["quakes", "#liveQuakes"]]) if (a[kind] != null) { $(id).checked = !!a[kind]; setLive(kind, !!a[kind]); }
    return { weather: live.weather && { ...live.weather, hourly: undefined }, air: live.air, quakes: live.quakes?.slice(0, 10), updated: live.at }; }, { kind: "view" });
  const liveClouds = () => { const h = live.weather?.hourly; if (!$("#liveClouds").checked || !h?.length) return undefined; const day = $("#simDate").value; const v = Array.from({ length: 24 }, (_, i) => h.find((x) => x.time === `${day}T${String(i).padStart(2, "0")}:00`)?.cloud_pct); return v.every((x) => x != null) ? v : undefined; };

  // ---------- sun and shadows ----------
  const timeStr = () => { const v = +$("#simTime").value; return `${String(Math.floor(v)).padStart(2, "0")}:${String(Math.round((v % 1) * 60)).padStart(2, "0")}`; };
  async function applySun() {
    if (!sunOn) { viewer.renderer.shadowMap.enabled = false; sun.castShadow = false; catcher.visible = false; sun.position.set(30, 60, 20); sun.intensity = 1.6; return; }
    const r = await run("sun", { date: $("#simDate").value, time: timeStr() }); if (!r.ok) { toast(r.refusals[0].message); sunOn = false; $("#simSun").classList.remove("on"); return; }
    const d = r.data; $("#simSunInfo").textContent = `${d.time} · azimuth ${d.azimuth_deg.toFixed(1)}° · elevation ${d.elevation_deg.toFixed(1)}° · DNI ${d.dni_w_m2} W/m² · sunrise ${d.sunrise} · sunset ${d.sunset}`;
    const b = new THREE.Box3().setFromObject(viewer.auth); const c = b.getCenter(new THREE.Vector3()); const R = Math.max(10, b.getSize(new THREE.Vector3()).length());
    const [sx, sy, sz] = d.direction; const dir = new THREE.Vector3(sx, sz, -sy).normalize();
    viewer.renderer.shadowMap.enabled = true; viewer.renderer.shadowMap.type = THREE.PCFSoftShadowMap; sun.castShadow = d.above_horizon; sun.intensity = d.above_horizon ? 0.6 + 2.2 * Math.max(0, dir.y) : 0.15;
    sun.position.copy(c).addScaledVector(dir, R * 1.5); sun.target.position.copy(c); sun.target.updateMatrixWorld();
    const reach = Math.min(R * 3, R / Math.max(0.12, dir.y)); const cam = sun.shadow.camera; cam.left = cam.bottom = -reach; cam.right = cam.top = reach; cam.near = 0.1; cam.far = R * 5; cam.updateProjectionMatrix();
    sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = R / 2000; sun.shadow.map?.dispose(); sun.shadow.map = null;
    viewer.auth.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    catcher.visible = !tileGroup.children.length; catcher.scale.set(reach * 2.2, reach * 2.2, 1); catcher.position.set(c.x, ground() - 0.03, c.z);
  }
  $("#simSun").onclick = () => { sunOn = !sunOn; $("#simSun").classList.toggle("on", sunOn); applySun(); };
  $("#simTime").oninput = () => { $("#simTimeLabel").textContent = timeStr(); if (sunOn) applySun(); };
  $("#simDate").onchange = () => { if (sunOn) applySun(); };
  $("#simPlay").onclick = () => { if (playing) { clearInterval(playing); playing = null; $("#simPlay").textContent = "Play day"; return; }
    if (!sunOn) $("#simSun").click(); $("#simPlay").textContent = "Stop"; $("#simTime").value = 5;
    playing = setInterval(() => { const v = +$("#simTime").value + 0.25; if (v > 20) { clearInterval(playing); playing = null; $("#simPlay").textContent = "Play day"; return; } $("#simTime").value = v; $("#simTime").oninput(); }, 160); };

  // ---------- solar study + exposure heatmap ----------
  const heat = (t) => new THREE.Color().setHSL(0.66 - 0.66 * Math.min(1, Math.max(0, t)), 0.85, 0.5);
  $("#simRun").onclick = async () => {
    $("#simResult").innerHTML = '<span class="note">Simulating the day…</span>'; await new Promise((r) => setTimeout(r, 30));
    const clouds = liveClouds(); if ($("#liveClouds").checked && !clouds) toast("No live cloud forecast for that date: turn on Weather, and pick today or tomorrow"); const r = await run("solar_study", { date: $("#simDate").value, step_min: 30, ...(clouds ? { cloud_cover: clouds } : {}) }); if (!r.ok) { $("#simResult").textContent = r.refusals[0].message; return; }
    const d = r.data; const peak = Math.max(...d.steps.map((s) => s.ground_shadow_m2), 0);
    $("#simResult").innerHTML = `<div class="note">${esc(d.date)} · sunrise ${d.sunrise} · noon ${d.solar_noon} · sunset ${d.sunset} · ${d.day_length_h} h of daylight · peak ground shadow ${peak.toLocaleString()} m²</div>
      <table class="qto"><tr><th>Facade</th><th>Area m²</th><th>Sun hours</th><th>kWh/m²·day</th></tr>${d.facades.map((f) => `<tr><td>${f.facade}</td><td>${f.area_m2.toLocaleString()}</td><td>${f.sun_hours}</td><td>${f.kwh_m2_day}</td></tr>`).join("")}</table>
      <div class="note">${esc(d.method)}</div>`;
    exposure = true; showExposure();
  };
  function showExposure() {
    const sim = bus.simCache; if (!sim) return; const vals = Object.values(sim.elements); const hi = Math.max(0.01, ...vals);
    viewer.auth.traverse((o) => { if (o.isMesh && o.userData?.authoredId && sim.elements[o.userData.authoredId] != null) { o.userData._mat ||= o.material; o.material = new THREE.MeshStandardMaterial({ color: heat(sim.elements[o.userData.authoredId] / hi), roughness: 0.8, side: THREE.DoubleSide }); } });
    $("#simLegend").innerHTML = `<span style="background:linear-gradient(90deg,${[0, 0.25, 0.5, 0.75, 1].map((t) => "#" + heat(t).getHexString()).join(",")})"></span> 0 – ${hi.toFixed(1)} kWh/m² per day`; $("#simLegend").hidden = false; $("#simExposureOff").hidden = false;
  }
  $("#simExposureOff").onclick = () => { exposure = false; $("#simLegend").hidden = true; $("#simExposureOff").hidden = true; rebuild(); };
  bus.onSettled((evs) => { renderLoc(); if (place() !== standsOn && $("#ctxImagery").checked) mapContext(); /* located, opened from a file, brought back or undone */ else if (sunOn && evs.some((ev) => !["sun", "solar_study"].includes(ev.entry?.name))) setTimeout(applySun, 50); });
  $("#simDate").value ||= "2026-06-21"; $("#simTimeLabel").textContent = timeStr(); renderLoc();
  return { mapContext, applySun, renderLoc, setSun: (on) => { sunOn = on; $("#simSun").classList.toggle("on", on); return applySun(); } };
}
