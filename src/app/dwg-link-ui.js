// Linked DWGs in the app: pick a file, see it in the 3D view, and follow it while it is worked on in CAD. In Chrome and
// Edge the browser gives a read-only handle to the file itself. It is kept in this browser (IndexedDB), so the link still
// works after a reload; the page never learns the folder and cannot write to the file. Other browsers give a one-time
// copy: there a reload asks for the file again.
import * as THREE from "three";
import { loadDWG } from "../site/dwg.js";
import { loadLinks } from "../site/commands.js";

const LIVE = typeof showOpenFilePicker === "function", EVERY = 2500, KEEP_DAYS = 365;
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
let base; const db = () => (base ||= new Promise((res, rej) => { const r = indexedDB.open("bimja-links", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const table = async (mode) => (await db()).transaction("files", mode).objectStore("files");
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const TYPES = [{ description: "AutoCAD drawing", accept: { "image/vnd.dwg": [".dwg"] } }];

export async function installDwgLinks({ bus, viewer, run, toast, group }) {
  const K = await loadLinks(), $box = document.querySelector("#dwgLinks"), hint = $box.textContent, button = document.querySelector("#dwgLink");
  const root = new THREE.Group(); root.name = "linked drawings"; root.userData = { keep: true, siteLine: true };
  const live = new Map(); // link id -> { handle, stamp (the version last read), next (a newer one, seen once), state, busy }
  const at = (id) => { let x = live.get(id); if (!x) live.set(id, (x = { state: "" })); return x; };
  const links = () => bus.extra.dwgLinks?.list || [], byId = (id) => links().find((l) => l.id === id);
  const stampOf = (f) => `${f.lastModified}|${f.size}`;

  // ---------- drawing ----------
  /** What a drawing's height and look take from the site: its origin, floor level and survey (every level counts: a replaced survey can have as many points). */
  const ground = () => { const s = bus.extra.site; let sum = 0; for (const p of s?.points || []) sum = (sum * 31 + p[0] + p[1] * 7 + p[2] * 13) % 1e9; return [s?.origin, s?.ffl, s?.points?.length, sum]; };
  let drawn = "", again = 0;
  function draw() {
    const geo = bus.extra.geo?.anchor, terrain = !!bus.extra.site?.points?.length;
    const key = JSON.stringify([links().map((l) => [l.id, l.loaded, l.file.hash, !!K.sceneOf(bus, l), l.layers, l.offset, l.rotation, l.scale, l.coords, l.levels, l.base]), geo, ground()]);
    if (key === drawn) return; drawn = key;
    for (const g of root.children.slice()) { g.children.forEach((c) => { c.geometry.dispose(); c.material.dispose(); }); root.remove(g); }
    for (const l of links()) { const s = l.loaded && K.sceneOf(bus, l); if (!s) continue; const P = K.placer(bus, l), o = P([...l.file.middle, 0]), g = new THREE.Group(); g.name = l.name; g.position.set(o[0], 0, -o[1]); // positions near zero keep millimetres on the graphics card
      const boxOf = ([x0, y0, x1, y1]) => new THREE.Box3().setFromPoints([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((c) => { const p = P([...c, 0]); return new THREE.Vector3(p[0] - o[0], 0, -(p[1] - o[1])); }));
      const frame = boxOf(l.file.view), core = boxOf(K.frameOf(s.layers, l.file.view).core); // Zoom shows the drawing; a view of the whole site counts only where its linework is dense, so that one wide survey does not push the site out of sight
      for (const y of s.layers) { if (!(l.layers[y.name] ?? y.on)) continue; const n = y.cols.length, pos = new Float32Array(n * 6), col = new Float32Array(n * 6), c = new THREE.Color();
        for (let i = 0; i < n; i++) { c.setHex(y.cols[i]); for (let e = 0; e < 2; e++) { const j = i * 6 + e * 3, p = P([y.segs[j], y.segs[j + 1], y.segs[j + 2]]); pos[j] = p[0] - o[0]; pos[j + 1] = p[2] + 0.06; pos[j + 2] = -(p[1] - o[1]); col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b; } }
        const geom = new THREE.BufferGeometry(); geom.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
        geom.boundingBox = core.clone(); // what a view of the site counts; the lines themselves are all drawn
        const m = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: !terrain })); m.renderOrder = 3; m.userData = { siteLine: true, link: l.id, layer: y.name, frame, core }; g.add(m); }
      root.add(g); }
    // how far the drawings reach from the project's location: the ground picture is drawn that wide
    let reach = 0; if (bus.extra.geo?.location) root.traverse((m) => { const f = m.userData.frame; if (f) for (const x of [f.min.x, f.max.x]) for (const z of [f.min.z, f.max.z]) reach = Math.max(reach, Math.hypot(x + m.parent.position.x, z + m.parent.position.z)); });
    if (Math.abs(reach - (bus.dwgReach || 0)) > 0.1 * Math.max(reach, bus.dwgReach || 0)) { bus.dwgReach = reach; clearTimeout(again); again = setTimeout(() => bus.groundAgain?.(), 400); }
    if (!root.children.length) group.remove(root); // an empty site must not look like something to frame
    else { group.add(root); const w = document.querySelector("#welcome"); if (w) w.hidden = true; } viewer.touch?.();
  }

  /** Show a whole drawing (or all of them). */
  const zoom = (o) => { const each = (k) => o.traverse((m) => { if (m.userData.frame) m.geometry.boundingBox = m.userData[k].clone(); }); each("frame"); viewer.fitObject(o); each("core"); viewer.touch?.(); };

  // ---------- reading ----------
  /** Reads the file and brings the link up to date. The project changes only when the drawing did. */
  async function take(file, id, opts = {}) {
    if (!/\.dwg$/i.test(file.name)) throw new Error("choose a .dwg file (a DXF goes through Import site plan)");
    const stamp = stampOf(file), u8 = new Uint8Array(await file.arrayBuffer()); toast(`Reading ${file.name}…`); await loadDWG(); await new Promise((r) => setTimeout(r, 30));
    const l = id && byId(id); if (id && !l) return null; // detached meanwhile
    const read = K.readLink(bus, u8, { scale: l?.scale_given ? l.scale : undefined }); if (l) at(id).stamp = stamp;
    if (l && read.hash === l.file.hash) { if (!l.loaded) await run("dwg_link_set", { id, loaded: true }); drawn = ""; draw(); return { same: true, name: l.name }; }
    const r = await run("dwg_link", { ...(id ? { id } : {}), name: file.name, modified: new Date(file.lastModified).toISOString(), file: read, ...opts }); if (!r.ok) throw new Error(r.refusals[0].message);
    at(r.data.id).stamp = stamp; draw(); return r.data;
  }
  async function pick(id) {
    let file, handle = null;
    if (LIVE) { try { [handle] = await showOpenFilePicker({ types: TYPES, id: "bimja-dwg", mode: "read" }); } catch (e) { if (e.name === "AbortError") return; throw e; } file = await handle.getFile(); }
    else file = await new Promise((res) => { const i = el("input", { type: "file", accept: ".dwg" }); i.onchange = () => res(i.files[0]); i.oncancel = () => res(null); i.click(); });
    if (!file) return; const first = !links().length, d = await take(file, id); if (!d) return; const x = at(id || d.id); x.state = ""; x.handle = handle;
    if (handle) try { (await table("readwrite")).put({ handle, at: Date.now() }, id || d.id); } catch { /* private window: the link lasts until this tab closes */ }
    toast(d.same ? `${d.name} is connected again` : `${d.name}: ${d.lines} lines linked${d.warnings.length ? `. Note: ${d.warnings[0]}` : ""}`); if (!id && first) setTimeout(() => zoom(root), 50); render();
  }
  const say = (id, e) => { const x = at(id); x.state = e.name === "NotFoundError" ? "missing" : e.name === "NotAllowedError" ? "ask" : `error: ${e.message}`; render(); };
  /** One link at a time: read the file again through its handle. `ask` may show the browser's permission question (needs a click). */
  async function reload(id, { ask = false } = {}) {
    const l = byId(id), x = at(id); if (!l || x.busy) return; x.busy = true;
    try {
      if (!x.handle) x.handle = (await wrap((await table("readonly")).get(id)).catch(() => null))?.handle;
      if (!x.handle) { if (ask) { x.busy = false; return await pick(id); } x.state = K.sceneOf(bus, l) ? "" : "missing"; return; }
      let p = await x.handle.queryPermission({ mode: "read" }); if (p === "prompt" && ask) p = await x.handle.requestPermission({ mode: "read" }); if (p !== "granted") { x.state = "ask"; return; }
      const d = await take(await x.handle.getFile(), id); x.state = ""; x.next = null; if (d && (ask || !d.same)) toast(d.same ? `${l.name} is up to date` : `${l.name} reloaded`);
    } catch (e) { say(id, e); if (ask && at(id).state === "missing") toast(`${l.name} is not where it was. Press Find file.`); } finally { x.busy = false; render(); }
  }
  /** Bring back the drawings of a project that has just been opened, as far as this browser may without a click. */
  async function reconnect() { for (const l of links()) if (l.loaded && !K.sceneOf(bus, l) && !live.get(l.id)?.state) await reload(l.id); }
  // A CAD program can take seconds to write a file: a new version is read once it has looked the same twice.
  let polling = false;
  setInterval(async () => {
    if (polling || document.hidden) return; polling = true;
    try { for (const l of links()) { const x = live.get(l.id); if (!x?.handle || x.busy || !l.loaded || x.state === "ask") continue;
      try { const s = stampOf(await x.handle.getFile()); if (x.state === "missing") { x.state = ""; render(); } if (s === x.stamp) { x.next = null; continue; } if (x.next !== s) { x.next = s; continue; }
        if (l.auto) { await reload(l.id); if (x.state.startsWith("error")) x.stamp = s; } else if (x.state !== "changed") { x.state = "changed"; toast(`${l.name} was saved in CAD. Press Reload to see it.`); render(); } }
      catch (e) { if (x.state !== "missing") say(l.id, e); } } } finally { polling = false; }
  }, EVERY);

  // ---------- panel ----------
  const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  const set = (args) => act(async () => { const r = await run("dwg_link_set", args); if (!r.ok) throw new Error(r.refusals[0].message); });
  function render() {
    const open = new Set([...$box.querySelectorAll("details[open]")].map((d) => d.dataset.id)); if (!links().length) { $box.textContent = hint; return; } $box.textContent = "";
    for (const d of K.dwg_links(bus).links) { const l = byId(d.id), x = at(d.id), shown = d.state === "loaded";
      const state = d.state === "unloaded" ? "unloaded" : x.state === "ask" ? "needs your permission to read the file" : x.state === "missing" ? "file not found" : x.state === "changed" ? "saved in CAD since: press Reload" : x.state || (shown ? (x.handle ? (l.auto ? "live: follows the file" : "loaded") : "loaded, not connected to the file") : "reading…");
      const b = (text, title, fn) => el("button", { className: "btn mini", textContent: text, title, onclick: act(fn) });
      const card = el("div", { className: "dwg-link" }, el("b", { textContent: d.name }), el("div", { className: "note", textContent: `${state}${d.modified ? ` · saved ${new Date(d.modified).toLocaleString()}` : ""} · ${d.lines} lines · ${d.units}` }));
      card.dataset.link = d.id; card.dataset.state = d.state === "unloaded" ? "unloaded" : x.state || d.state;
      card.append(el("div", { className: "row" },
        x.state === "ask" ? b("Allow", "Let BIMja read this file again", () => reload(d.id, { ask: true })) : x.state === "missing" || (!x.handle && d.state !== "unloaded") ? b("Find file…", "Choose the DWG again", () => pick(d.id)) : b("Reload", "Read the file again now", () => reload(d.id, { ask: true })),
        d.state === "unloaded" ? b("Load", "Show the drawing again", async () => { await run("dwg_link_set", { id: d.id, loaded: true }); await reload(d.id, { ask: true }); }) : b("Unload", "Hide the drawing and stop reading the file; the link stays", () => run("dwg_link_set", { id: d.id, loaded: false })),
        b("Detach", "Remove the link. The DWG is not touched", () => run("dwg_unlink", { id: d.id })), ...(shown ? [b("Zoom", "Show the whole drawing", () => { const g = root.children.find((c) => c.children[0]?.userData.link === d.id); if (g) zoom(g); })] : [])));
      if (LIVE) card.append(el("label", { className: "note" }, el("input", { type: "checkbox", checked: l.auto, onchange: (e) => set({ id: d.id, auto: e.target.checked })() }), " Reload when the file is saved"));
      if (d.levels) { const v = d.levels, pick = el("select", { title: "Heights of this drawing in the model", onchange: (e) => set({ id: d.id, levels: e.target.value })() }, ...[["auto", "Heights: automatic"], ["flat", "Flat on the ground"], ["drawn", "Drawn levels"]].map(([value, textContent]) => el("option", { value, textContent }))); pick.value = v.chosen === "by BIMja" ? "auto" : v.mode;
        const row = el("div", { className: "row" }, pick); if (v.mode === "drawn") row.append(el("input", { type: "number", step: "0.01", value: v.base_m, title: "The drawn level, in metres, that stands at the model's zero (ground and floor level)", style: "width:6.5em", onchange: (e) => set({ id: d.id, base: e.target.value === "" ? null : +e.target.value })() }));
        card.append(row, el("div", { className: "note", textContent: v.mode === "flat" ? `Heights: flat on the ground (${v.chosen === "by BIMja" ? v.why : "your choice"}).` : `Heights: drawn levels, ${v.base_m.toFixed(2)} m stands at the ground (${v.base_from}).` })); card.dataset.level = v.mode; }
      if (d.nested.length) card.append(el("div", { className: "note", style: "color:#E63346;font-weight:600", textContent: `${d.nested.length} drawing${d.nested.length > 1 ? "s" : ""} inside this one ${d.nested.length > 1 ? "are" : "is"} NOT shown: ${d.nested.map((n) => n.path.split(/[\\/]/).pop() || n.name).join(", ")}. Link ${d.nested.length > 1 ? "them" : "it"} separately; until then this drawing's extents are smaller than in CAD.` }));
      for (const w of d.warnings) if (!/referred to inside this one/.test(w)) card.append(el("div", { className: "note", textContent: `Note: ${w}.` }));
      if (d.layers) { const box = el("details", { open: open.has(d.id) }, el("summary", { textContent: `Layers (${d.layers.filter((y) => y.on).length} of ${d.layers.length} on)` })); box.dataset.id = d.id;
        for (const y of d.layers) box.append(el("label", { className: "note", style: "display:block" }, el("input", { type: "checkbox", checked: y.on, onchange: (e) => set({ id: d.id, layers: { [y.name]: e.target.checked } })() }), ` ${y.name}`)); card.append(box); }
      $box.append(card); }
  }

  button.onclick = act(() => pick());
  let was = ""; const sync = () => { const k = links().length ? JSON.stringify([links(), bus.extra.geo?.anchor, ground()]) : "[]"; if (k !== was) { was = k; draw(); render(); reconnect(); } };
  bus.onSettled(sync); sync();
  table("readwrite").then(async (t) => { for (const k of await wrap(t.getAllKeys())) { const v = await wrap(t.get(k)); if (Date.now() - v.at > KEEP_DAYS * 864e5) t.delete(k); } }).catch(() => {});
}
