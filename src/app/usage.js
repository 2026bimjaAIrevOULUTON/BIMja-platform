// Anonymous usage stats for the live app (PostHog, posthog-js bundled in a lazy chunk; no third-party script). Loaded lazily after the page has started, so it adds nothing to
// the first load. Off unless the build sets VITE_POSTHOG_KEY (repo variable POSTHOG_KEY), so forks, local dev and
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

// The SDK can add a title (BIMja displays the filename), campaign parameters, and nested
// first-touch URLs. Build a fresh payload so new SDK fields cannot silently expand collection.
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

export async function installUsage(bus) {
  const key = import.meta.env.VITE_POSTHOG_KEY; const host = (import.meta.env.VITE_POSTHOG_HOST || DEFAULT_HOST).replace(/\/$/, "");
  let embedded = false; try { embedded = window.self !== window.top; } catch { embedded = true; }
  let store = null; try { store = window.localStorage; } catch { /* blocked */ }
  const allowed = () => !!store && usageAllowed({ key, nav: navigator, store, embedded });
  if (!allowed()) return false;
  let ph; try { ph = (await import("posthog-js")).default; } catch { return false; } // offline: carry on silently
  ph.init(key, {
    api_host: host, persistence: "localStorage", person_profiles: "identified_only",
    before_send: (ev) => allowed() ? usageEvent(ev) : null,
    save_campaign_params: false,
    autocapture: false, capture_pageview: true, capture_pageleave: true, rageclick: false, capture_heatmaps: false,
    capture_dead_clicks: false, capture_exceptions: false, capture_performance: false, disable_session_recording: true,
    disable_surveys: true, disable_web_experiments: true, advanced_disable_flags: true, disable_external_dependency_loading: true,
    mask_all_text: true, mask_all_element_attributes: true,
  });
  const capture = (ev, props) => { try { ph.capture(ev, props); } catch { /* never let stats break the app */ } };
  const track = featureTracker(capture); const ex = bus.execute.bind(bus);
  bus.execute = (input) => { const r = ex(input); track(input, r); return r; };
  trackFiles(capture, window, document);
  window.addEventListener("bimja:feature-requested", ({ detail }) => capture("feature_requested", { stage: detail?.stage })); // that a request was made, and its stage
  const local = document.querySelector("#status .local"); // the footer links Terms and Privacy permanently
  if (local) local.innerHTML = 'Your models stay in your browser. Anonymous usage stats on';
  return true;
}
