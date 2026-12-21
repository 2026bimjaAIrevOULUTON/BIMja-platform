// Repository status and live updates. Pure functions (no DOM), so tests call them with a fake fetch.
//   BUILD            what this copy of the app was built from (version, commit, time), set by vite.config.js
//   deployedVersion  reads version.txt next to the app: the commit that is live on this address right now
//   fetchRepoStatus  reads the public GitHub API: latest commits, release, deploy run, open pull requests, feature requests
// Nothing about the visitor is sent: these are plain reads of public data, without a token or a cookie.
export const REPO = "2026bimjaAIrevOULUTON/BIMja-platform";
export const API = "https://api.github.com";
export const BUILD = Object.freeze(typeof __BIMJA_BUILD__ !== "undefined" && __BIMJA_BUILD__ ? __BIMJA_BUILD__ : { version: "dev", sha: "", time: "" });

const short = (sha) => String(sha || "").slice(0, 7);
const text = (s, n = 140) => String(s ?? "").split("\n")[0].trim().slice(0, n);
const link = (u) => (/^https:\/\/github\.com\//.test(String(u || "")) ? String(u) : ""); // only github.com links reach the page

/** "current": this build is the newest; "behind": a newer one exists; "unknown": a local build, or nothing to compare. */
export function compareBuild(build, sha) {
  if (!build?.sha || !sha) return "unknown";
  const a = String(build.sha).toLowerCase(), b = String(sha).toLowerCase(), n = Math.min(a.length, b.length);
  return n >= 7 && a.slice(0, n) === b.slice(0, n) ? "current" : "behind";
}

/** The build that is deployed where this page came from, or null (local dev, offline, an older deploy without the file). */
export async function deployedVersion({ fetch: f = globalThis.fetch, base = "./", now = Date.now } = {}) {
  try {
    const r = await f(`${base}version.txt?t=${now().toString(36)}`, { cache: "no-store", credentials: "omit" });
    if (!r.ok) return null;
    const v = parseVersion(await r.text()); return v.sha ? v : null;
  } catch { return null; }
}
/** version.txt is "key value" lines. A page served in its place (a host that answers 404 with the app) parses to nothing. */
export function parseVersion(body) {
  const out = { version: "", sha: "", time: "" };
  for (const line of String(body || "").slice(0, 400).split("\n")) {
    const m = /^(version|sha|time) ([\w.:+-]{1,40})$/.exec(line.trim()); if (m) out[m[1]] = m[2];
  }
  if (!/^[0-9a-f]{7,40}$/i.test(out.sha)) out.sha = "";
  return out;
}

const commit = (c) => ({ sha: String(c?.sha || ""), short: short(c?.sha), message: text(c?.commit?.message), author: text(c?.commit?.author?.name || c?.author?.login, 60), date: c?.commit?.author?.date || "", url: link(c?.html_url) });
const issue = (i) => ({ number: +i.number, title: text(i.title, 120), url: link(i.html_url), comments: +i.comments || 0, votes: +i.reactions?.["+1"] || 0, created: i.created_at || "" });

/**
 * One read of the repository's public status. Each part fails on its own: a part that could not be read is null and
 * its reason is in `errors`. `limited` is true when GitHub's hourly limit for this network address is used up.
 */
export async function fetchRepoStatus({ fetch: f = globalThis.fetch, repo = REPO, branch = "main", now = Date.now } = {}) {
  const errors = {}; let limited = false;
  const get = async (name, path, map) => {
    try {
      const r = await f(`${API}/repos/${repo}${path}`, { headers: { accept: "application/vnd.github+json" }, credentials: "omit" });
      if (r.status === 404) return null; // for example: no release yet
      if (r.status === 403 || r.status === 429) { limited = true; throw new Error("GitHub's hourly limit is used up; try again later"); }
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      return map(await r.json());
    } catch (e) { errors[name] = e.message || "could not be read"; return null; }
  };
  const [commits, release, deploy, pulls, requests, info] = await Promise.all([
    get("commits", `/commits?sha=${encodeURIComponent(branch)}&per_page=6`, (j) => (Array.isArray(j) ? j.map(commit) : [])),
    get("release", "/releases/latest", (j) => ({ tag: text(j.tag_name, 40), name: text(j.name || j.tag_name, 80), date: j.published_at || "", url: link(j.html_url) })),
    get("deploy", `/actions/workflows/deploy.yml/runs?branch=${encodeURIComponent(branch)}&per_page=1`, (j) => {
      const r = j?.workflow_runs?.[0]; return r ? { state: r.status === "completed" ? String(r.conclusion || "completed") : String(r.status || ""), sha: String(r.head_sha || ""), short: short(r.head_sha), date: r.updated_at || "", url: link(r.html_url) } : null; }),
    get("pulls", "/pulls?state=open&per_page=100", (j) => (Array.isArray(j) ? j.map((p) => ({ number: +p.number, title: text(p.title, 120), url: link(p.html_url), draft: !!p.draft, author: text(p.user?.login, 40), updated: p.updated_at || "" })) : [])),
    get("requests", "/issues?state=open&labels=enhancement&sort=comments&direction=desc&per_page=30", (j) => (Array.isArray(j) ? j.filter((i) => !i.pull_request).map(issue).sort((a, b) => b.votes - a.votes || b.comments - a.comments) : [])),
    get("info", "", (j) => ({ openIssuesAndPulls: +j.open_issues_count || 0, stars: +j.stargazers_count || 0, pushed: j.pushed_at || "", url: link(j.html_url) })),
  ]);
  const openIssues = info && pulls ? Math.max(0, info.openIssuesAndPulls - pulls.length) : null;
  return { repo, branch, at: new Date(now()).toISOString(), head: commits?.[0] || null, commits: commits || [], release, deploy, pulls, requests, openIssues, stars: info?.stars ?? null, url: info?.url || `https://github.com/${repo}`, limited, errors };
}

/** Reads through a small cache (shared by the tabs of one browser), so open tabs stay well inside GitHub's limit. */
export async function cachedRepoStatus({ store = null, maxAgeMs = 10 * 60e3, force = false, now = Date.now, ...opts } = {}) {
  const KEY = "bimja.repoStatus";
  let old = null; try { old = JSON.parse(store?.getItem(KEY) || "null"); } catch { /* unreadable: fetch */ }
  const age = old?.at ? now() - Date.parse(old.at) : Infinity;
  if (old && old.repo === (opts.repo || REPO) && age >= 0 && age < (force ? 60e3 : maxAgeMs)) return { ...old, cached: true };
  const fresh = await fetchRepoStatus({ now, ...opts });
  if (!fresh.head && old?.head) return { ...old, cached: true, stale: true, limited: fresh.limited, errors: fresh.errors }; // keep the last good answer
  try { store?.setItem(KEY, JSON.stringify(fresh)); } catch { /* storage full or blocked */ }
  return fresh;
}

/** "3 minutes ago", "2 days ago". */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso); if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  for (const [n, unit] of [[86400 * 365, "year"], [86400 * 30, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]]) if (s >= n) { const v = Math.floor(s / n); return `${v} ${unit}${v > 1 ? "s" : ""} ago`; }
  return "just now";
}
