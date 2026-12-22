// Anonymous usage stats for the live app (PostHog's public event address, called directly: no analytics library is
// loaded and nothing is watched on the page). Loaded after the page has started; events wait and go out together. Off unless the build sets VITE_POSTHOG_KEY (repo variable POSTHOG_KEY), so forks, local dev and
// tests send nothing. What is sent: page views, the names of commands and features used, the type of file opened
// (extension only), and that a feature request was made (its delivery stage only). Never sent: model contents, file names, element data, command arguments, names or emails.
// A visitor can turn it off on privacy.html; Do Not Track and Global Privacy Control are respected.
import { byName } from "../commands/registry.js";

export const OPT_OUT_KEY = "bimja.usage";
const DEFAULT_HOST = "https://us.i.posthog.com";

/** True when this visit may send usage stats. Pure, so tests can call it without a browser. */
export function usageAllowed({ key, nav = {}, store = null, embedded = false } = {}) {
  if (!key || embedded) return false;
  if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return false;
  try { if (store?.getItem(OPT_OUT_KEY) === "off") return false; } catch { return false; }
  return true;
}

/** Turns one bus command into at most one event per command name and actor kind per page visit. */
export function featureTracker(capture) {
  const seen = new Set();
  return (input, result) => {
    if (!result?.ok || typeof input?.name !== "string" || !Object.hasOwn(byName, input.name)) return;
    const actor = String(input.actor || "human").startsWith("agent") ? "agent" : "human";
    const k = `${actor}:${input.name}`; if (seen.has(k)) return; seen.add(k);
    capture("feature_used", { command: input.name, actor });
  };
}

// A suffix can itself be a project code. Only report recognized formats.
const formats = new Set("ifc ifczip json csv txt xyz pts ptx asc dxf dwg xml landxml las ply e57 laz bcf bcfzip zip pdf tza png jpg jpeg webp hdr".split(" "));
export function fileKind(name) {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(String(name || ""))?.[1].toLowerCase();
  return formats.has(ext) ? ext : "other";
}

export function trackFiles(capture, win, doc) {
  // The IFC picker and drag-and-drop share this success event. Never send the model summary.
  win.addEventListener("bimja:loaded", ({ detail }) => {
    if (detail?.file) capture("file_opened", { kind: fileKind(detail.file) });
  });
  doc.addEventListener("change", ({ target }) => {
    if (target?.type !== "file" || target.id === "file") return;
    for (const file of target.files || []) capture("file_selected", { kind: fileKind(file.name) });
  }, true);
}

// Every event is rebuilt from this list, so that a new field cannot silently expand what is collected.
const metrics = new Set([
  "token", "distinct_id", "$device_id", "$session_id", "$window_id", "$pageview_id",
  "$lib", "$lib_version", "$process_person_profile", "$is_identified", "$geoip_disable",
  "$browser", "$browser_version", "$os", "$os_version", "$device_type", "$screen_width", "$screen_height",
  "$viewport_width", "$viewport_height", "$prev_pageview_duration_s", "$prev_pageview_id"
]);
const events = new Set(["$pageview", "$pageleave", "feature_used", "file_opened", "file_selected", "feature_requested"]);
// the same list as the feature request form (src/app/feedback.js); the text of a request is never sent
const stages = new Set(["Brief", "Site", "Design", "Coordinate", "Document", "Construct", "Handover", "Agents / MCP", "Other"]);
export function usageEvent(ev) {
  if (!events.has(ev?.event) || !ev.properties) return null;
  const p = ev.properties, properties = {};
  for (const k of metrics) {
    if (["string", "boolean", "number"].includes(typeof p[k])) properties[k] = p[k];
  }
  if (ev.event === "feature_used") {
    if (typeof p.command !== "string" || !Object.hasOwn(byName, p.command)) return null;
    properties.command = p.command;
    properties.actor = p.actor === "agent" ? "agent" : "human";
  }
  if (ev.event === "file_opened" || ev.event === "file_selected") {
    properties.kind = formats.has(p.kind) ? p.kind : "other";
  }
  if (ev.event === "feature_requested") properties.stage = stages.has(p.stage) ? p.stage : "Other";
  for (const key of ["$current_url", "$referrer"]) {
    try {
      const u = new URL(p[key]);
      if (!["https:", "http:"].includes(u.protocol)) continue;
      if (key === "$referrer") {
        properties.$referrer = u.origin;
        properties.$referring_domain = u.hostname;
      } else {
        properties.$host = u.host;
        properties.$pathname = u.pathname.startsWith("/BIMja-platform/") ? "/BIMja-platform/" : "/";
        properties.$current_url = u.origin + properties.$pathname;
      }
    } catch { /* direct visit or invalid URL */ }
  }
  const { event, uuid, timestamp } = ev;
  return { event, uuid, timestamp, properties };
}

/** Time-ordered random id (UUID version 7), the form PostHog expects for a session. */
export function uuid7(now = Date.now(), rnd = crypto.getRandomValues(new Uint8Array(10))) {
  const t = now.toString(16).padStart(12, "0"), b = [...rnd]; b[0] = (b[0] & 0x0f) | 0x70; b[2] = (b[2] & 0x3f) | 0x80;
  const x = t + b.map((v) => v.toString(16).padStart(2, "0")).join(""); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
/** The random visitor id. A browser that was counted by the earlier library keeps its id, so it is not counted twice. */
export function visitorId(store, key) {
  const KEY = "bimja.visitor"; let id = store.getItem(KEY);
  if (!id) { try { id = JSON.parse(store.getItem(`ph_${key}_posthog`) || "{}").distinct_id; } catch { /* unreadable: a new id */ } if (typeof id !== "string" || !id) id = uuid7(); store.setItem(KEY, id); store.removeItem(`ph_${key}_posthog`); }
  return id;
}
export function deviceOf(nav = {}, win = {}) {
  const ua = nav.userAgent || "", first = (list) => list.find(([, re]) => re.test(ua))?.[0], mobile = /Mobi|Android|iPhone|iPad/.test(ua);
  const browser = first([["Microsoft Edge", /Edg\//], ["Opera", /OPR\//], ["Firefox", /Firefox\//], ["Chrome", /Chrome\//], ["Safari", /Safari\//]]), v = /(?:Edg|OPR|Firefox|Chrome|Version)\/(\d+)/.exec(ua)?.[1];
  return { $browser: browser, $browser_version: v && +v, $os: first([["Windows", /Windows/], ["iOS", /iPhone|iPad/], ["Mac OS X", /Mac OS X/], ["Android", /Android/], ["Linux", /Linux/]]), $device_type: mobile ? "Mobile" : "Desktop",
    $screen_width: win.screen?.width, $screen_height: win.screen?.height, $viewport_width: win.innerWidth, $viewport_height: win.innerHeight };
}
const WAIT_MS = 10000;
/** capture(event, props) queues; the queue goes out in one request after ten seconds, or as the page closes. A failed request is dropped. */
export function usageSender({ key, host, store, allowed, win, send = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {}) }) {
  const base = { distinct_id: visitorId(store, key), $session_id: uuid7(), $lib: "bimja", $process_person_profile: false, ...deviceOf(win.navigator, win) }; let queue = [], timer = null;
  const flush = () => { clearTimeout(timer); timer = null; const batch = queue; queue = []; if (batch.length && allowed()) try { send(`${host}/batch/`, JSON.stringify({ api_key: key, batch })); } catch { /* never let stats break the app */ } };
  const capture = (event, props = {}) => { if (!allowed()) return;
    const ev = usageEvent({ event, uuid: uuid7(), timestamp: new Date().toISOString(), properties: { ...base, $current_url: win.location.href, $referrer: win.document.referrer, ...props } });
    if (ev) { queue.push(ev); timer ??= setTimeout(flush, WAIT_MS); } };
  return Object.assign(capture, { flush });
}

export async function installUsage(bus) {
  const key = import.meta.env.VITE_POSTHOG_KEY; const host = (import.meta.env.VITE_POSTHOG_HOST || DEFAULT_HOST).replace(/\/$/, "");
  let embedded = false; try { embedded = window.self !== window.top; } catch { embedded = true; }
  let store = null; try { store = window.localStorage; } catch { /* blocked */ }
  const allowed = () => !!store && usageAllowed({ key, nav: navigator, store, embedded });
  if (!allowed()) return false;
  const capture = usageSender({ key, host, store, allowed, win: window });
  capture("$pageview"); window.addEventListener("pagehide", () => { capture("$pageleave"); capture.flush(); });
  const track = featureTracker(capture); const ex = bus.execute.bind(bus);
  bus.execute = (input) => { const r = ex(input); track(input, r); return r; };
  trackFiles(capture, window, document);
  window.addEventListener("bimja:feature-requested", ({ detail }) => capture("feature_requested", { stage: detail?.stage })); // that a request was made, and its stage
  const local = document.querySelector("#status .local"); // the footer links Terms and Privacy permanently
  if (local) local.innerHTML = 'Your models stay in your browser. Anonymous usage stats on';
  return true;
}
