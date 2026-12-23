// Linked DWGs in the app: the Drawings list. Add one or many DWG files, see each in the 3D view as its own entry, hide,
// show, unload, zoom to and remove each, and follow the files while they are worked on in CAD. In Chrome and Edge the
// browser gives a read-only handle to the file itself. It is kept in this browser (IndexedDB), so the link still works
// after a reload; the page never learns the folder and cannot write to the file. Other browsers give a one-time copy:
// there a reload asks for the file again. Files are read in a worker and drawn in slices, so a drawing of millions of
// lines does not freeze the page; an unloaded drawing holds no linework at all.
import * as THREE from "three";
import { loadDWG } from "../site/dwg.js";
import { loadLinks } from "../site/commands.js";

const LIVE = typeof showOpenFilePicker === "function", EVERY = 2500, KEEP_DAYS = 365, SLICE = 120000, OPEN = "bimja.drawings";
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
let base; const db = () => (base ||= new Promise((res, rej) => { const r = indexedDB.open("bimja-links", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const table = async (mode) => (await db()).transaction("files", mode).objectStore("files");
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const TYPES = [{ description: "AutoCAD drawings", accept: { "image/vnd.dwg": [".dwg"] } }];
const breathe = () => new Promise((r) => setTimeout(r)); // lets the page draw and answer between two slices of work
const CSS = `#dwgPanel{position:absolute;right:12px;top:12px;z-index:6;width:340px;max-width:calc(100% - 24px);max-height:calc(100% - 96px);display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:var(--r-lg);box-shadow:0 6px 24px #0006}
#dwgPanel[hidden]{display:none}#dwgPanel header{display:flex;gap:6px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--line)}#dwgPanel header b{flex:1}
#dwgPanel .bar{display:flex;gap:6px;flex-wrap:wrap;padding:8px 10px}#dwgList{overflow:auto;padding:0 10px 10px}#dwgBusy{padding:0 10px 6px}
.dwg-link{border-top:1px solid var(--line);padding:7px 0}.dwg-link .top{display:flex;gap:6px;align-items:center}.dwg-link .top b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dwg-link[data-visible="false"] .top b,.dwg-link[data-state="unloaded"] .top b{opacity:.5}.dwg-link .more{padding-top:6px}.dwg-link .more .row{flex-wrap:wrap}.dwg-link .eye{min-width:52px}`;

export async function installDwgLinks({ bus, viewer, run, toast, group }) {
  const K = await loadLinks(), $box = document.querySelector("#dwgLinks"), hint = $box.textContent;
  const root = new THREE.Group(); root.name = "linked drawings"; root.userData = { keep: true, siteLine: true };
  const live = new Map(); // link id -> { handle, stamp (the version last read), next (a newer one, seen once), state, busy }
  const at = (id) => { let x = live.get(id); if (!x) live.set(id, (x = { state: "" })); return x; };
  const links = () => bus.extra.dwgLinks?.list || [], byId = (id) => links().find((l) => l.id === id);
  const stampOf = (f) => `${f.lastModified}|${f.size}`;
  const must = (r) => { if (!r.ok) throw new Error(r.refusals[0].message); return r.data; };

  // ---------- drawing: one group per link, one set of lines per layer, built when first shown ----------
  /** What a drawing's height and look take from the site: its origin, floor level and survey (every level counts: a replaced survey can have as many points). */
  const ground = () => { const s = bus.extra.site; let sum = 0; for (const p of s?.points || []) sum = (sum * 31 + p[0] + p[1] * 7 + p[2] * 13) % 1e9; return [s?.origin, s?.ffl, s?.points?.length, sum]; };
  const shown = new Map(); // link id -> { key, g (group), built: Map(layer name -> lines) }
  const jobs = []; let pumping = false, again = 0, working = "";
  const drop = (id) => { const c = shown.get(id); if (!c) return; for (const m of c.built.values()) { m.geometry.dispose(); m.material.dispose(); } root.remove(c.g); shown.delete(id); };
  /** The lines of one layer, made in slices so that the page keeps answering. Returns null when the link changed meanwhile. */
  async function lines(l, c, y, P, o, terrain) {
    const n = y.cols.length, pos = new Float32Array(n * 6), col = new Float32Array(n * 6), tint = new THREE.Color();
    for (let i = 0; i < n; i++) { tint.setHex(y.cols[i]); for (let e = 0; e < 2; e++) { const j = i * 6 + e * 3, p = P([y.segs[j], y.segs[j + 1], y.segs[j + 2]]); pos[j] = p[0] - o[0]; pos[j + 1] = p[2] + 0.06; pos[j + 2] = -(p[1] - o[1]); col[j] = tint.r; col[j + 1] = tint.g; col[j + 2] = tint.b; }
      if (i % SLICE === SLICE - 1) { await breathe(); if (shown.get(l.id) !== c) return null; } }
    const geom = new THREE.BufferGeometry(); geom.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geom.boundingBox = c.core.clone(); // what a view of the site counts; the lines themselves are all drawn
    const m = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: !terrain })); m.renderOrder = 3; m.userData = { siteLine: true, link: l.id, layer: y.name, n, frame: c.frame, core: c.core }; return m;
  }
  async function pump() {
    if (pumping) return; pumping = true;
    try { while (jobs.length) { const { id, name, key } = jobs.shift(), l = byId(id), c = shown.get(id), s = l && K.sceneOf(bus, l), y = s?.layers.find((k) => k.name === name);
        if (!c || c.key !== key || !y || y.held === false || c.built.has(name) || !(l.layers[name] ?? y.on)) continue;
        working = `Drawing ${l.name}…`; status(); const m = await lines(l, c, y, c.P, c.o, c.terrain); if (!m) continue;
        if (shown.get(id) !== c) { m.geometry.dispose(); m.material.dispose(); continue; }
        const now = byId(id); m.visible = !!now && (now.layers[name] ?? y.on); c.built.set(name, m); c.g.add(m); attach(); viewer.touch?.(); await breathe(); } }
    finally { pumping = false; working = ""; status(); reachOut(); }
  }
  const attach = () => { if (!root.children.some((g) => g.children.length)) group.remove(root); else if (root.parent !== group) { group.add(root); const w = document.querySelector("#welcome"); if (w) w.hidden = true; } }; // an empty site must not look like something to frame
  /** How far the drawings reach from the project's location: the ground picture is drawn that wide. */
  function reachOut() {
    let reach = 0; if (bus.extra.geo?.location) for (const c of shown.values()) if (c.g.visible && c.g.children.length) for (const x of [c.frame.min.x, c.frame.max.x]) for (const z of [c.frame.min.z, c.frame.max.z]) reach = Math.max(reach, Math.hypot(x + c.g.position.x, z + c.g.position.z));
    if (Math.abs(reach - (bus.dwgReach || 0)) > 0.1 * Math.max(reach, bus.dwgReach || 0)) { bus.dwgReach = reach; clearTimeout(again); again = setTimeout(() => bus.groundAgain?.(), 400); }
  }
  /** A layer of a large drawing was switched on whose lines were not kept: read the file again, once for each such wish, with the name and the seconds on the row meanwhile. */
  const fetched = new Set();
  function fetchLayers(l, s) { const want = s.layers.filter((y) => y.held === false && (l.layers[y.name] ?? y.on)).map((y) => y.name), key = `${l.id}|${l.file.hash}|${want.join("|")}`; if (fetched.has(key) || at(l.id).busy) return; fetched.add(key);
    setTimeout(async () => { await reload(l.id, { again: true }); const now = byId(l.id), s2 = now && K.sceneOf(bus, now); if (s2 && !s2.layers.some((y) => want.includes(y.name) && y.held === false)) fetched.delete(key); }, 0); } // once it has come, the same wish may be made again later (the layer can be let go by another reading); one that failed is not tried over and over
  /** Brings the view in line with the project: cheap changes (hide, show, a layer that is already built) at once, new linework through the queue. */
  function draw() {
    const where = JSON.stringify([bus.extra.geo?.anchor, ground()]), terrain = !!bus.extra.site?.points?.length;
    for (const id of [...shown.keys()]) { const l = byId(id); if (!l || !l.loaded || !K.sceneOf(bus, l)) drop(id); }
    for (const l of links()) { const s = l.loaded && K.sceneOf(bus, l); if (!s) continue;
      const key = JSON.stringify([l.file.hash, l.offset, l.rotation, l.scale, l.coords, l.levels, l.base, where]); let c = shown.get(l.id);
      if (c?.key !== key) { drop(l.id); const P = K.placer(bus, l), o = P([...l.file.middle, 0]), g = new THREE.Group(); g.name = l.name; g.position.set(o[0], 0, -o[1]); // positions near zero keep millimetres on the graphics card
        const boxOf = ([x0, y0, x1, y1]) => new THREE.Box3().setFromPoints([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((q) => { const p = P([...q, 0]); return new THREE.Vector3(p[0] - o[0], 0, -(p[1] - o[1])); }));
        // Zoom shows the drawing; a view of the whole site counts only where its linework is dense, so that one wide survey does not push the site out of sight
        c = { key, g, P, o, terrain, built: new Map(), frame: boxOf(l.file.view), core: boxOf(K.frameOf(s.layers, l.file.view).core) }; shown.set(l.id, c); root.add(g); }
      c.g.visible = !l.hidden;
      for (const y of s.layers) { const on = l.layers[y.name] ?? y.on; let m = c.built.get(y.name); if (m && (y.held === false || m.userData.n !== y.cols.length)) { c.g.remove(m); m.geometry.dispose(); m.material.dispose(); c.built.delete(y.name); m = null; } /* read again and this layer is not held, or holds other lines than those drawn (cut at the limit elsewhere): what is drawn follows what is held */ if (m) m.visible = on; else if (on && y.held === false) fetchLayers(l, s); else if (on && !l.hidden && !jobs.some((j) => j.id === l.id && j.name === y.name && j.key === key)) jobs.push({ id: l.id, name: y.name, key }); } }
    attach(); viewer.touch?.(); reachOut(); pump();
  }
  /** Show a whole drawing (or all of them). */
  const zoom = (o) => { const each = (k) => o.traverse((m) => { if (m.userData.frame) m.geometry.boundingBox = m.userData[k].clone(); }); each("frame"); viewer.fitObject(o); each("core"); viewer.touch?.(); };

  // ---------- reading ----------
  let worker = null, asked = 0; const waiting = new Map();
  /** Reads a DWG off the page's thread. Falls back to reading here when a worker cannot be had. */
  async function parse(u8, opt) {
    if (worker !== false) try {
      if (!worker) { try { worker = new Worker(new URL("../site/dwg-worker.js", import.meta.url), { type: "module" }); } catch { worker = false; throw new Error("no worker"); /* blocked by the page's policy: read here */ }
        worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); w?.(e.data); }; worker.onerror = () => { worker = false; for (const w of waiting.values()) w(null); waiting.clear(); }; }
      const id = ++asked, copy = u8.slice().buffer, r = await new Promise((res) => { waiting.set(id, res); worker.postMessage({ id, bytes: copy, ...opt }, [copy]); });
      if (r?.ok) return { file: r.file, scene: r.scene }; if (r) throw Object.assign(new Error(r.error), { code: r.code });
    } catch (e) { if (e.code || worker !== false) throw e; }
    await loadDWG(); await breathe(); return K.parseLink(u8, opt);
  }
  /** Reads with a sign of life: the name and the seconds so far, on the Drawings button and in the list. One drawing at a time. */
  let line = Promise.resolve();
  function reading(name, u8, opt) {
    const go = async () => { const t0 = Date.now(), say = () => { working = `Reading ${name}… ${Math.round((Date.now() - t0) / 1000)} s (${(u8.length / 1e6).toFixed(1)} MB)`; status(); }, tick = setInterval(say, 1000); say();
      try { return await parse(u8, bus.dwgLimits ? { ...opt, ...bus.dwgLimits } : opt); /* dwgLimits ({ keepOff, most }): for tests, a small drawing that behaves as a large one */ } finally { clearInterval(tick); working = ""; status(); } };
    const r = line.then(go, go); line = r.catch(() => {}); return r;
  }
  bus.readDWG = (u8, opt, name = "drawing") => reading(name, u8, opt); // commands that bring a DWG as base64 are read here too, off the page's thread
  /** Reads the file and brings the link up to date. The project changes only when the drawing did. */
  async function take(file, id, opts = {}) {
    if (!/\.dwg$/i.test(file.name)) throw new Error(`${file.name}: choose .dwg files (a DXF goes through Import site plan)`);
    const stamp = stampOf(file), u8 = new Uint8Array(await file.arrayBuffer()), l0 = id && byId(id), opt = { scale: l0?.scale_given ? l0.scale : undefined, layers: l0 ? { ...l0.layers } : undefined };
    let read = await reading(file.name, u8, opt); const all = K.shared(bus, read.file.hash, id, opt.layers); if (all) read = await reading(file.name, u8, { ...opt, layers: all }); // another link shows the same file with other layers: read for both
    const l = id && byId(id); if (id && !l) return null; // removed meanwhile
    K.keepScene(bus, read.file.hash, read.scene); if (l) at(id).stamp = stamp;
    const told = (f) => JSON.stringify([f.not_shown, f.lines_on ?? null]); // the same bytes read with other layers can be cut where they were whole: then the record changes too
    if (l && read.file.hash === K.fileOf(l).hash && told(read.file) === told(K.fileOf(l))) { if (!l.loaded) await run("dwg_link_set", { id, loaded: true }); draw(); return { same: true, name: l.name }; }
    const d = must(await run("dwg_link", { ...(id ? { id } : {}), name: file.name, modified: new Date(file.lastModified).toISOString(), file: read.file, ...opts }));
    at(d.id).stamp = stamp; draw(); return d;
  }
  /** Add drawings: one or many files at once, each its own entry. With an id: choose the file of that entry again. */
  async function pick(id) {
    let got = [];
    if (LIVE) { let hs; try { hs = await showOpenFilePicker({ types: TYPES, id: "bimja-dwg", mode: "read", multiple: !id }); } catch (e) { if (e.name === "AbortError") return; throw e; } for (const handle of hs) got.push({ handle, file: await handle.getFile() }); }
    else got = await new Promise((res) => { const i = el("input", { type: "file", accept: ".dwg", multiple: !id }); i.onchange = () => res([...i.files].map((file) => ({ file, handle: null }))); i.oncancel = () => res([]); i.click(); });
    if (!got.length) return; const first = !links().length, done = [], failed = []; show(true);
    for (const [n, { file, handle }] of got.entries()) {
      count = got.length > 1 ? `${n + 1} of ${got.length}: ` : "";
      try { const twin = !id && links().find((l) => l.name === file.name), d = await take(file, id || twin?.id); if (!d) continue; const key = id || twin?.id || d.id, x = at(key); x.state = ""; x.handle = handle;
        if (handle) try { (await table("readwrite")).put({ handle, at: Date.now() }, key); } catch { /* private window: the link lasts until this tab closes */ }
        done.push(d); render(); }
      catch (e) { failed.push(`${file.name}: ${e.message}`); }
    }
    count = ""; status();
    if (done.length === 1 && !failed.length) { const d = done[0]; toast(d.same ? `${d.name} is connected again` : `${d.name}: ${d.lines} lines added${d.warnings.length ? `. Note: ${d.warnings[0]}` : ""}`); }
    else if (done.length) toast(`${done.length} drawings added${failed.length ? `, ${failed.length} could not be read` : ""}`);
    if (failed.length) toast(failed[0]); if (!id && first && done.length) setTimeout(() => zoom(root), 300); render();
  }
  const say = (id, e) => { const x = at(id); x.state = e.name === "NotFoundError" ? "missing" : e.name === "NotAllowedError" ? "ask" : `error: ${e.message}`; render(); };
  /** One link at a time: read the file again through its handle. `ask` may show the browser's permission question (needs a click). */
  async function reload(id, { ask = false, again = false } = {}) {
    const l = byId(id), x = at(id); if (!l || x.busy) return; x.busy = true;
    try {
      if (!x.handle) x.handle = (await wrap((await table("readonly")).get(id)).catch(() => null))?.handle;
      if (!x.handle) { if (ask) { x.busy = false; return await pick(id); } x.state = K.sceneOf(bus, l) ? "" : "missing"; return; }
      let p = await x.handle.queryPermission({ mode: "read" }); if (p === "prompt" && ask) p = await x.handle.requestPermission({ mode: "read" }); if (p !== "granted") { x.state = "ask"; return; }
      x.reading = again; render(); const d = await take(await x.handle.getFile(), id); x.state = ""; x.next = null; if (d && (ask || !d.same)) toast(d.same ? `${l.name} is up to date` : `${l.name} reloaded`);
    } catch (e) { say(id, e); if (ask && at(id).state === "missing") toast(`${l.name} is not where it was. Press Find file.`); } finally { x.busy = false; x.reading = false; render(); draw(); } // draw: a layer that was switched on while this reading ran was not part of it, and is asked for now
  }
  /** Bring back the drawings of a project that has just been opened, as far as this browser may without a click. One after the other. */
  let coming = false; async function reconnect() { if (coming) return; coming = true; try { for (const l of links()) if (l.loaded && !K.sceneOf(bus, l) && !live.get(l.id)?.state) await reload(l.id); } finally { coming = false; } }
  // A CAD program can take seconds to write a file: a new version is read once it has looked the same twice.
  let polling = false;
  setInterval(async () => {
    if (polling || document.hidden) return; polling = true;
    try { for (const l of links()) { const x = live.get(l.id); if (!x?.handle || x.busy || !l.loaded || x.state === "ask") continue;
      try { const s = stampOf(await x.handle.getFile()); if (x.state === "missing") { x.state = ""; render(); } if (s === x.stamp) { x.next = null; continue; } if (x.next !== s) { x.next = s; continue; }
        if (l.auto) { await reload(l.id); if (x.state.startsWith("error")) x.stamp = s; } else if (x.state !== "changed") { x.state = "changed"; toast(`${l.name} was saved in CAD. Press Reload to see it.`); render(); } }
      catch (e) { if (x.state !== "missing") say(l.id, e); } } } finally { polling = false; }
  }, EVERY);

  // ---------- the Drawings list ----------
  document.head.append(el("style", { textContent: CSS }));
  const $list = el("div", { id: "dwgList" }), $busy = el("div", { id: "dwgBusy", className: "note" }), $btn = document.querySelector("#dwgBtn"); let count = "";
  const act = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message); } };
  const set = (args) => act(async () => { must(await run("dwg_link_set", args)); });
  // what the row says of a drawing's size: what is shown of what the file holds, so that the file's total is not taken for what is loaded
  const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n.toLocaleString());
  const sizeOf = (d) => { if (!d.complete) return `${most(d)} shown of ${big(d.lines)} lines`; const on = d.layers ? d.layers.reduce((n, y) => n + (y.on && !y.not_read ? y.lines : 0), 0) : d.lines; return on < d.lines ? `${big(on)} shown of ${big(d.lines)} lines, the rest on hidden layers` : `${d.lines.toLocaleString()} lines`; };
  // a drawing that is cut: the limit it was cut at (the count kept beside it also holds lines on hidden layers, so it is not the size of the file)
  const most = (d) => (d.warnings.find((w) => w.startsWith("INCOMPLETE"))?.match(/\(([\d.]+ million) lines/)?.[1] || d.lines.toLocaleString());
  const all = (visible) => act(async () => { const c = links().filter((l) => !l.hidden !== visible).map((l) => ({ name: "dwg_link_set", args: { id: l.id, visible } })); if (c.length) must(await run("script", { commands: c })); const off = links().filter((l) => !l.loaded).length; if (visible && off) toast(`${off} unloaded drawing${off > 1 ? "s stay" : " stays"} unloaded: press Load on ${off > 1 ? "each" : "it"}`); });
  const bb = (text, title, fn, cls = "") => el("button", { className: `btn mini ${cls}`, textContent: text, title, onclick: act(fn) });
  const $panel = el("div", { id: "dwgPanel", hidden: true }, el("header", {}, el("b", { textContent: "Drawings" }), bb("Close", "Close this list. The drawings stay.", () => show(false))),
    el("div", { className: "bar" }, bb("Add drawings…", "Choose one or more DWG files. Each becomes its own entry; the files are never changed.", () => pick(), "primary"), bb("Show all", "Show every loaded drawing. Unloaded drawings stay unloaded: press Load on each.", all(true)), bb("Hide all", "Hide every drawing. They stay loaded.", all(false))), $busy, $list);
  $panel.querySelector(".primary").id = "dwgAdd"; document.querySelector("#view").append($panel);
  function show(on) { $panel.hidden = !on; try { sessionStorage.setItem(OPEN, on ? "1" : ""); } catch { /* no storage: the list opens on demand */ } $btn?.classList.toggle("on", on); }
  function status() { $busy.textContent = working ? `${count}${working}` : ""; $busy.hidden = !working; label(); }
  function label() { const n = links().length; if ($btn) { $btn.textContent = working ? `${count}${working}` : n ? `Drawings (${n})` : "Drawings"; $btn.dataset.busy = working ? "true" : "false"; } }
  const opened = new Set(); // entries whose details are open
  function render() {
    const n = links().length; label();
    $box.textContent = n ? `${n} linked drawing${n > 1 ? "s" : ""}. They are in the Drawings list, at the bottom of the 3D view.` : hint;
    const layersOpen = new Set([...$list.querySelectorAll("details[open]")].map((d) => d.dataset.id)); $list.textContent = "";
    if (!n) { $list.append(el("div", { className: "note", textContent: "No drawings yet. Press Add drawings… and choose your DWG files. Each one is shown at its own coordinates and stays your file: it is never changed." })); return; }
    for (const d of K.dwg_links(bus).links) { const l = byId(d.id), x = at(d.id), loaded = d.state === "loaded";
      if (x.state === "missing" && !x.handle && loaded) x.state = ""; // read since, through a command: it is on screen, so nothing is missing
      const state = d.state === "unloaded" ? "unloaded" : x.reading ? "reading the file again for a layer that was switched on…" : x.state === "ask" ? "needs your permission to read the file" : x.state === "missing" ? "file not found" : x.state === "changed" ? "saved in CAD since: press Reload" : x.state || (loaded ? (!d.visible ? "hidden" : x.handle ? (l.auto ? "live: follows the file" : "loaded") : "loaded, not connected to the file") : "reading…");
      const card = el("div", { className: "dwg-link" }); card.dataset.link = d.id; card.dataset.state = d.state === "unloaded" ? "unloaded" : x.state || d.state; card.dataset.visible = String(d.visible);
      const fix = x.state === "ask" ? bb("Allow", "Let BIMja read this file again", () => reload(d.id, { ask: true })) : x.state === "missing" || (!x.handle && d.state !== "unloaded") ? bb("Find file…", "Choose the DWG again", () => pick(d.id)) : null;
      card.append(el("div", { className: "top" },
        d.state === "unloaded" ? bb("Load", x.handle || K.sceneOf(bus, l) ? "Read the file and show the drawing again" : "Show the drawing again. BIMja asks for the file, because it is not connected to it.", async () => { must(await run("dwg_link_set", { id: d.id, loaded: true, visible: true })); if (!K.sceneOf(bus, byId(d.id)) || at(d.id).handle) await reload(d.id, { ask: true }); }, "eye") : !loaded && d.visible && l.file == null ? "" : bb(d.visible ? "Hide" : "Show", d.visible ? "Hide this drawing. It stays loaded, so Show is instant." : "Show this drawing", () => run("dwg_link_set", { id: d.id, visible: !d.visible }), "eye"), // nothing to hide of a link that lost its drawing
        el("b", { textContent: d.name, title: d.name }), ...(loaded && d.visible ? [bb("Zoom", "Show the whole drawing", () => { const c = shown.get(d.id); if (c) zoom(c.g); })] : []),
        bb(opened.has(d.id) ? "Less" : "More", "Reload, unload, remove, heights and layers", () => { if (!opened.delete(d.id)) opened.add(d.id); render(); })),
        el("div", { className: "note", textContent: `${state}${d.modified ? ` · saved ${new Date(d.modified).toLocaleString()}` : ""} · ${sizeOf(d)} · ${d.units}` }));
      if (fix) card.append(el("div", { className: "row" }, fix));
      if (!d.complete) { card.dataset.complete = "false"; card.append(el("div", { className: "note", style: "color:#E63346;font-weight:600", textContent: `INCOMPLETE: only the first ${most(d)} lines of this drawing are shown. The rest is missing here: its visible layers hold ${(d.lines_on_visible_layers ?? d.lines).toLocaleString()} lines. Split the drawing in CAD, or freeze and purge what is not needed, then Reload.` })); }
      const inside = d.nested.filter((k) => !k.linked); // those that are linked as their own entries are shown
      if (inside.length) card.append(el("div", { className: "note", style: "color:#E63346;font-weight:600", textContent: `${inside.length} drawing${inside.length > 1 ? "s" : ""} inside this one ${inside.length > 1 ? "are" : "is"} NOT shown: ${inside.map((k) => k.path.split(/[\\/]/).pop() || k.name).join(", ")}. Add ${inside.length > 1 ? "them" : "it"} too; until then this drawing's extents are smaller than in CAD.` }));
      if (opened.has(d.id)) { const more = el("div", { className: "more" });
        more.append(el("div", { className: "row" }, ...(d.state === "unloaded" || x.state === "ask" ? [] : [bb("Reload", x.handle ? "Read the file again now" : "Read the file again now. BIMja asks for the file, because it is not connected to it.", () => reload(d.id, { ask: true }))]),
          ...(d.state === "unloaded" ? [] : [bb("Unload", "Stop reading the file and free its memory. The entry stays; Load brings it back.", () => run("dwg_link_set", { id: d.id, loaded: false }))]),
          bb("Remove", "Take this drawing out of the list. The DWG file is not touched.", () => run("dwg_unlink", { id: d.id }))));
        if (LIVE) more.append(el("label", { className: "note" }, el("input", { type: "checkbox", checked: l.auto, onchange: (e) => set({ id: d.id, auto: e.target.checked })() }), " Reload when the file is saved"));
        if (d.levels) { const v = d.levels, sel = el("select", { title: "Heights of this drawing in the model", onchange: (e) => set({ id: d.id, levels: e.target.value })() }, ...[["auto", "Heights: automatic"], ["flat", "Flat on the ground"], ["drawn", "Drawn levels"]].map(([value, textContent]) => el("option", { value, textContent }))); sel.value = v.chosen === "by BIMja" ? "auto" : v.mode;
          const row = el("div", { className: "row" }, sel); if (v.mode === "drawn") row.append(el("input", { type: "number", step: "0.01", value: v.base_m, title: "The drawn level, in metres, that stands at the model's zero (ground and floor level)", style: "width:6.5em", onchange: (e) => set({ id: d.id, base: e.target.value === "" ? null : +e.target.value })() }));
          more.append(row, el("div", { className: "note", textContent: v.mode === "flat" ? `Heights: flat on the ground (${v.chosen === "by BIMja" ? v.why : "your choice"}).` : `Heights: drawn levels, ${v.base_m.toFixed(2)} m stands at the ground (${v.base_from}).` })); card.dataset.level = v.mode; }
        for (const w of d.warnings) if (!/referred to inside this one/.test(w)) more.append(el("div", { className: "note", textContent: `Note: ${w}.` }));
        if (d.layers) { const box = el("details", { open: layersOpen.has(d.id) }, el("summary", { textContent: `Layers (${d.layers.filter((y) => y.on).length} of ${d.layers.length} on)` })); box.dataset.id = d.id;
          for (const y of d.layers) box.append(el("label", { className: "note", style: "display:block" }, el("input", { type: "checkbox", checked: y.on, onchange: (e) => set({ id: d.id, layers: { [y.name]: e.target.checked } })() }), ` ${y.name}${y.not_read && y.on ? (x.reading ? " (reading the file for this layer…)" : (x.handle ? " (not read yet: press Reload under More)" : " (not read yet: press Find file… above and choose this DWG)")) : y.cut ? " (cut at the limit)" : ""}`)); more.append(box); }
        card.append(more); }
      else if (d.levels) card.dataset.level = d.levels.mode;
      $list.append(card); }
  }

  if ($btn) $btn.onclick = () => show($panel.hidden);
  document.querySelector("#dwgLink").onclick = act(async () => { show(true); if (!links().length) await pick(); });
  let reopen = ""; try { reopen = sessionStorage.getItem(OPEN); } catch { /* no storage */ } // the list was open before the page was refreshed: open it again once the project is back
  let was = ""; const sync = () => { if (reopen && links().length) { reopen = ""; show(true); } const k = links().length ? JSON.stringify([links(), links().map((l) => !!K.sceneOf(bus, l)), bus.extra.geo?.anchor, ground()]) : "[]"; if (k !== was) { was = k; K.dropUnloaded(bus); draw(); render(); reconnect(); } };
  bus.onSettled(sync); sync(); status();
  table("readwrite").then(async (t) => { for (const k of await wrap(t.getAllKeys())) { const v = await wrap(t.get(k)); if (Date.now() - v.at > KEEP_DAYS * 864e5) t.delete(k); } }).catch(() => {});
}
