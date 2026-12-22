// Keeps the open project across a reload. After each change a copy goes to this browser's IndexedDB (nothing leaves the
// computer); a reload brings it back by itself, and any other way of returning to the page offers it. One copy per tab,
// removed after 14 days. It holds what Save holds: the authored model and the project data, not an opened IFC file.
const TAB = "bimja.tab", LAST = "bimja.last", DAYS = 14, STORE = "projects";
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
let handle; const db = () => (handle ||= new Promise((res, rej) => { const r = indexedDB.open("bimja-recover", 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const table = async (mode) => (await db()).transaction(STORE, mode).objectStore(STORE);

export async function installRecover({ bus, toast }) {
  const how = performance.getEntriesByType("navigation")[0]?.type; const before = sessionStorage.getItem(TAB);
  // Only a reload is the same tab again; a duplicated tab starts with a copy of this storage and needs its own record.
  const id = before && how === "reload" ? before : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; sessionStorage.setItem(TAB, id);
  const last = JSON.parse(sessionStorage.getItem(LAST) || "null"); // written as the page left, so never older than the database copy
  const old = last?.id === before && last ? last : before ? await wrap((await table("readonly")).get(before)) : null;

  const bar = document.createElement("div"); bar.id = "recoverBar"; bar.hidden = true; document.querySelector("#view").appendChild(bar);
  const say = (text, buttons) => { bar.innerHTML = ""; bar.append(text, ...buttons.map(([t, fn]) => { const b = document.createElement("button"); b.className = "btn mini"; b.textContent = t; b.onclick = () => { bar.hidden = true; fn?.(); }; return b; })); bar.hidden = false; };
  async function restore() { await window.__bimjaKernel; if (bus.rev) return toast("This tab already has changes. Undo them or open a new tab first."); bus.adopt(JSON.parse(old.json)); }

  // ---------- keep a copy ----------
  let timer = null, changes = 0, kept = 0, cost = 0, warned = false;
  async function keep(leaving) {
    clearTimeout(timer); timer = null; if (changes === kept) return; const upTo = changes, t = performance.now();
    try { const rec = { id, at: Date.now(), json: JSON.stringify({ format: "bimja-project", version: 1, rev: bus.rev, model: bus.model.data, extra: bus.extra, log: bus.log }) }; cost = performance.now() - t;
      // A page that is going away does not wait for the database. The tab's own storage is written at once (up to about 5 MB) and emptied when the database has the copy.
      if (leaving) try { sessionStorage.setItem(LAST, JSON.stringify(rec)); } catch { sessionStorage.removeItem(LAST); }
      await wrap((await table("readwrite")).put(rec)); kept = Math.max(kept, upTo); if (JSON.parse(sessionStorage.getItem(LAST) || "null")?.at <= rec.at) sessionStorage.removeItem(LAST); }
    catch (e) { if (!warned) { warned = true; toast("This project is too large to keep across a reload. Use Save to keep a file."); console.warn("recovery copy:", e); } }
  }
  // On each change, not on the batched redraw: a reload can come before that redraw does.
  bus.on((ev) => { if (ev.type !== "applied") return; changes++; timer ||= setTimeout(() => keep(), Math.max(1500, cost * 20)); });
  addEventListener("pagehide", () => keep(true)); document.addEventListener("visibilitychange", () => { if (document.hidden) keep(true); });

  // A reload keeps the view too: whatever is redrawn after it (the model, the ground, linked drawings) frames itself, and would lose the place the person was looking at.
  const CAM = "bimja.cam", V = () => window.__bimjaViewer, seen = JSON.parse(sessionStorage.getItem(CAM) || "null"); sessionStorage.removeItem(CAM);
  addEventListener("pagehide", () => { const v = V(); if (v && bus.rev) try { sessionStorage.setItem(CAM, JSON.stringify({ id, p: v.camera.position.toArray(), t: v.controls.target.toArray(), n: v.camera.near, f: v.camera.far })); } catch { /* full storage: the view is fitted as before */ } });
  function look() { let mine = true; const stop = () => { mine = false; }, c = V()?.renderer?.domElement; c?.addEventListener("pointerdown", stop, { once: true }); c?.addEventListener("wheel", stop, { once: true, passive: true });
    for (const ms of [0, 200, 600, 1500, 4000]) setTimeout(() => { const v = V(); if (!mine || !v || v.chosen) return; v.camera.position.fromArray(seen.p); v.controls.target.fromArray(seen.t); v.camera.near = seen.n; v.camera.far = seen.f; v.camera.lookAt(v.controls.target); v.camera.updateProjectionMatrix(); v.camera.updateMatrixWorld(true); v.controls.update?.(); v.touch?.(); }, ms); }
  if (old?.json && !bus.rev) {
    if (how === "reload") { await restore(); if (seen?.id === before && seen.p?.every(Number.isFinite)) look(); say("Your project is back after the reload.", [["Start empty", async () => { kept = changes; await wrap((await table("readwrite")).delete(id)); sessionStorage.removeItem(TAB); sessionStorage.removeItem(LAST); location.reload(); }], ["OK"]]); setTimeout(() => { bar.hidden = true; }, 15000); }
    else say("Reopen the project you had in this tab?", [["Reopen", restore], ["No"]]);
  }
  table("readwrite").then(async (t) => { for (const r of await wrap(t.getAllKeys())) { const rec = await wrap(t.get(r)); if (rec && Date.now() - rec.at > DAYS * 864e5) t.delete(r); } }).catch(() => {});
}
