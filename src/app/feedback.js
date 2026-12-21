// Feature requests from inside the app. Pure functions (no DOM).
// A request is: what the person is trying to finish, the delivery stage, what would help, and (optional) how they do it
// today. These are the same four questions as the GitHub issue form (.github/ISSUE_TEMPLATE/feature_request.yml).
//   On the public app there is no account, so the request opens as a filled-in GitHub issue for the person to submit.
//   On a team server the request is also saved with the signed-in person's name (POST /api/feedback).
// A copy of what was asked from this browser is kept on the device, so the person can see their own requests.
import { REPO } from "./repo-status.js";

export const STAGES = ["Brief", "Site", "Design", "Coordinate", "Document", "Construct", "Handover", "Agents / MCP", "Other"];
export const LIMITS = { task: 300, idea: 2000, today: 1000 };
const clean = (s, n) => String(s ?? "").replace(/\r/g, "").trim().slice(0, n);

/** Returns { ok, request } or { ok:false, error }. */
export function checkRequest(input = {}) {
  const request = { task: clean(input.task, LIMITS.task), stage: STAGES.includes(input.stage) ? input.stage : "Other", idea: clean(input.idea, LIMITS.idea), today: clean(input.today, LIMITS.today) };
  if (request.task.length < 8) return { ok: false, error: "Say what you are trying to finish (a short sentence)." };
  if (request.idea.length < 8) return { ok: false, error: "Say what would help." };
  return { ok: true, request };
}

/** A short title from the first line of the task. */
export const titleOf = (request) => { const t = clean(request.task, 300).split("\n")[0]; return t.length > 72 ? `${t.slice(0, 69).trimEnd()}...` : t; };

/** The GitHub "new issue" address with the form filled in. The person reviews it there and presses Submit. */
export function issueUrl(request, repo = REPO) {
  const q = new URLSearchParams({ template: "feature_request.yml", title: titleOf(request), task: request.task, stage: request.stage, idea: request.idea });
  if (request.today) q.set("today", request.today);
  let url = `https://github.com/${repo}/issues/new?${q}`;
  // browsers and GitHub cut very long addresses: shorten the longest answer until it fits
  for (let n = request.idea.length; url.length > 6000 && n > 200; n -= 200) { q.set("idea", `${request.idea.slice(0, n)}…`); url = `https://github.com/${repo}/issues/new?${q}`; }
  return url;
}

const KEY = "bimja.requests";
/** Requests sent from this browser, newest first (kept on the device only). */
export function myRequests(store) { try { const a = JSON.parse(store?.getItem(KEY) || "[]"); return Array.isArray(a) ? a.filter((r) => r && typeof r.task === "string") : []; } catch { return []; } }
export function rememberRequest(store, request, extra = {}) {
  const list = [{ ...request, at: new Date().toISOString(), ...extra }, ...myRequests(store)].slice(0, 30);
  try { store?.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked: nothing to remember */ }
  return list;
}
