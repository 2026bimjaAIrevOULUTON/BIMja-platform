// BIMja service worker: the app keeps working on site without a connection.
// Pages: network first (always checked with the server, as an older page names files an update removed), falling back to the cached app. Files: cache first (built files have hashed names), filled
// as they are used, or all at once by "Make available offline" (precache.json lists every built file).
const RUNTIME = "bimja-runtime-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith("bimja-runtime-") && k !== RUNTIME) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener("message", (e) => {
  if (e.data?.type !== "precache") return;
  e.waitUntil((async () => {
    const list = await (await fetch("precache.json", { cache: "no-store" })).json(); const c = await caches.open(RUNTIME); let done = 0, failed = 0;
    for (const f of list.files) { try { const r = await fetch(f, { cache: "no-cache" }); if (r.ok) { await c.put(new Request(new URL(f, self.registration.scope)), r); done++; } else failed++; } catch { failed++; } }
    e.source?.postMessage({ type: "precached", done, failed, version: list.version });
  })());
});
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return; const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return; // map tiles and other sites are not cached here
  if (req.mode === "navigate") {
    e.respondWith((async () => { try { const r = await fetch(req, { cache: "no-cache" }); const c = await caches.open(RUNTIME); c.put(new URL("./", self.registration.scope).href, r.clone()); return r; } catch { return (await caches.match(new URL("./", self.registration.scope).href)) || (await caches.match(new URL("index.html", self.registration.scope).href)) || Response.error(); } })());
    return;
  }
  e.respondWith((async () => { const hit = await caches.match(req); if (hit) return hit; const r = await fetch(req); if (r.ok && (url.pathname.includes("/assets/") || /\.(wasm|png|json|ifc|xml|csv)$/.test(url.pathname))) { const c = await caches.open(RUNTIME); c.put(req, r.clone()); } return r; })());
});
