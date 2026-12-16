// Anonymous usage stats for the live app (PostHog, posthog-js bundled in a lazy chunk; no third-party script). Loaded lazily after the page has started, so it adds nothing to
// the first load. Off unless the build sets VITE_POSTHOG_KEY (repo variable POSTHOG_KEY), so forks, local dev and
// tests send nothing. What is sent: page views, the names of commands and features used, and the type of file opened
// (extension only). Never sent: model contents, file names, element data, command arguments, names or emails.
// A visitor can turn it off on privacy.html; Do Not Track and Global Privacy Control are respected.
export const OPT_OUT_KEY = "bimja.usage";
const DEFAULT_HOST = "https://us.i.posthog.com";

/** True when this visit may send usage stats. Pure, so tests can call it without a browser. */
export function usageAllowed({ key, nav = {}, store = null, embedded = false } = {}) {
  if (!key || embedded) return false;
  if (nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return false;
  try { if (store?.getItem(OPT_OUT_KEY) === "off") return false; } catch { /* storage blocked: treat as allowed */ }
  return true;
}

/** Turns one bus command into at most one event per command name and actor kind per page visit. */
export function featureTracker(capture) {
  const seen = new Set();
  return (input, result) => {
    if (!input?.name || !result || result.ok === false) return;
    const actor = String(input.actor || "human").startsWith("agent") ? "agent" : "human";
    const k = `${actor}:${input.name}`; if (seen.has(k)) return; seen.add(k);
    capture("feature_used", { command: input.name, actor });
  };
}

/** The extension of a file name, lower case, and nothing else of the name. */
export const fileKind = (name) => { const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || "")); return m ? m[1].toLowerCase() : "other"; };

/** Drops query strings and hashes (e.g. ?model=) from every URL property before an event leaves the browser. */
export function stripUrls(ev) {
  const p = ev?.properties; if (!p) return ev;
  for (const k of ["$current_url", "$referrer", "$initial_current_url", "$initial_referrer"]) if (typeof p[k] === "string") p[k] = p[k].replace(/[?#].*$/, "");
  return ev;
}

export async function installUsage(bus) {
  const key = import.meta.env.VITE_POSTHOG_KEY; const host = (import.meta.env.VITE_POSTHOG_HOST || DEFAULT_HOST).replace(/\/$/, "");
  let embedded = false; try { embedded = window.self !== window.top; } catch { embedded = true; }
  let store = null; try { store = window.localStorage; } catch { /* blocked */ }
  if (!usageAllowed({ key, nav: navigator, store, embedded })) return false;
  let ph; try { ph = (await import("posthog-js")).default; } catch { return false; } // offline: carry on silently
  ph.init(key, {
    api_host: host, persistence: "localStorage", person_profiles: "identified_only", before_send: stripUrls,
    autocapture: false, capture_pageview: true, capture_pageleave: true, rageclick: false, capture_heatmaps: false,
    capture_dead_clicks: false, capture_exceptions: false, capture_performance: false, disable_session_recording: true,
    disable_surveys: true, disable_web_experiments: true, advanced_disable_flags: true, disable_external_dependency_loading: true,
    mask_all_text: true, mask_all_element_attributes: true,
  });
  const capture = (ev, props) => { try { ph.capture(ev, props); } catch { /* never let stats break the app */ } };
  const track = featureTracker(capture); const ex = bus.execute.bind(bus);
  bus.execute = (input) => { const r = ex(input); track(input, r); return r; };
  document.addEventListener("change", (e) => { const t = e.target; if (t?.type === "file" && t.files?.[0]) capture("file_opened", { input: t.id || "file", kind: fileKind(t.files[0].name) }); }, true);
  const local = document.querySelector("#status .local");
  if (local) local.innerHTML = 'Your models stay in your browser. Anonymous usage stats on · <a href="privacy.html" target="_blank" rel="noopener">Privacy</a>';
  return true;
}
