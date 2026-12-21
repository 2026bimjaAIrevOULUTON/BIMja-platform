// Keeps the open project across a reload. After each change a copy goes to this browser's IndexedDB (nothing leaves the
// computer); a reload brings it back by itself, and any other way of returning to the page offers it. One copy per tab,
// removed after 14 days. It holds what Save holds: the authored model and the project data, not an opened IFC file.
const TAB = "bimja.tab", DAYS = 14, STORE = "projects";
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
let handle; const db = () => (handle ||= new Promise((res, rej) => { const r = indexedDB.open("bimja-recover", 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const table = async (mode) => (await db()).transaction(STORE, mode).objectStore(STORE);

export async function installRecover({ bus, toast }) {
  const how = performance.getEntriesByType("navigation")[0]?.type; const before = sessionStorage.getItem(TAB);
  // Only a reload is the same tab again; a duplicated tab starts with a copy of this storage and needs its own record.
  const id = before && how === "reload" ? before : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; sessionStorage.setItem(TAB, id);
  const old = before ? await wrap((await table("readonly")).get(before)) : null;

  const bar = document.createElement("div"); bar.id = "recoverBar"; bar.hidden = true; document.querySelector("#view").appendChild(bar);
  const say = (text, buttons) => { bar.innerHTML = ""; bar.append(text, ...buttons.map(([t, fn]) => { const b = document.createElement("button"); b.className = "btn mini"; b.textContent = t; b.onclick = () => { bar.hidden = true; fn?.(); }; return b; })); bar.hidden = false; };
  async function restore() { await window.__bimjaKernel; if (bus.rev) return toast("This tab already has changes. Undo them or open a new tab first."); bus.adopt(JSON.parse(old.json)); }

  // ---------- keep a copy ----------
  let timer = null, dirty = false, cost = 0, warned = false;
  async function keep() {
    clearTimeout(timer); timer = null; if (!dirty) return; dirty = false; const t = performance.now();
    try { const json = JSON.stringify({ format: "bimja-project", version: 1, rev: bus.rev, model: bus.model.data, extra: bus.extra, log: bus.log }); cost = performance.now() - t; await wrap((await table("readwrite")).put({ id, at: Date.now(), json })); }
    catch (e) { if (!warned) { warned = true; toast("This project is too large to keep across a reload. Use Save to keep a file."); console.warn("recovery copy:", e); } }
  }
  bus.onSettled(() => { dirty = true; timer ||= setTimeout(keep, Math.max(1500, cost * 20)); });
  addEventListener("pagehide", keep); document.addEventListener("visibilitychange", () => { if (document.hidden) keep(); });

  if (old?.json && !bus.rev) {
    if (how === "reload") { await restore(); say("Your project is back after the reload.", [["Start empty", async () => { dirty = false; await wrap((await table("readwrite")).delete(id)); sessionStorage.removeItem(TAB); location.reload(); }], ["OK"]]); setTimeout(() => { bar.hidden = true; }, 15000); }
    else say("Reopen the project you had in this tab?", [["Reopen", restore], ["No"]]);
  }
  table("readwrite").then(async (t) => { for (const r of await wrap(t.getAllKeys())) { const rec = await wrap(t.get(r)); if (rec && Date.now() - rec.at > DAYS * 864e5) t.delete(r); } }).catch(() => {});
}
