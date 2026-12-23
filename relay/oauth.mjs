// BIMja relay, sign-in: the OAuth 2.1 side that ChatGPT uses for a "Server URL" connection (ChatGPT cannot send an API
// key of ours; OpenAI's page: https://developers.openai.com/plugins/build/auth). The same on every host.
//
// What a person does: ChatGPT opens this relay's sign-in page; the person pastes the link key shown in their own BIMja
// window (Settings, ChatGPT connection, Online link), and that window must be connected at that moment. ChatGPT then
// gets a token of its own for that one link. The link key itself is never given to ChatGPT.
//
//   GET  /.well-known/oauth-protected-resource[/mcp]   which server signs people in for /mcp (this one)
//   GET  /.well-known/oauth-authorization-server       its addresses; PKCE with S256 only
//   POST /register                                     dynamic client registration; nothing is stored
//   GET  /authorize                                    the sign-in page
//   POST /authorize                                    the pasted link key; answers with a redirect that carries a code
//   POST /token                                        the code and its PKCE verifier for a token
//
// Who may be a client: the relay keeps no list of clients. What it holds to instead is where the code may be sent
// (REDIRECTS: ChatGPT's two callback addresses, and this computer for a tool such as MCP Inspector), and that the code
// is of use only with the PKCE verifier of whoever started the sign-in. Codes last two minutes and work once. A token
// has no end date: "Sign ChatGPT out" or "New key" in the BIMja window ends it. Per link the relay keeps the SHA-256
// of its codes and tokens, never the values, and never the link key.
import { KEY, roomOf } from "./core.mjs";

export const SCOPE = "bimja";
export const CODE = /^bimjac_([0-9a-f]{64})_([A-Za-z0-9_-]{43})$/;
export const AUTH = { form: 16384 }; // the largest form or registration this side reads; codes and tokens: LIMITS in core.mjs
/** Where an authorization code may be sent. ChatGPT's callbacks are named on OpenAI's authentication page. */
export const REDIRECTS = [/^https:\/\/chatgpt\.com\/connector_platform_oauth_redirect$/, /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/[A-Za-z0-9_\-./]{0,128}$/];
export const redirectOk = (uri) => typeof uri === "string" && uri.length <= 400 && REDIRECTS.some((r) => r.test(uri));

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const secret = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
/** PKCE, S256: the challenge of a verifier. */
export const challengeOf = async (verifier) => b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
/** The `resource` a client names must be this relay's MCP address (ChatGPT sends the Server URL the person typed). */
export const resourceOk = (origin, r) => !r || [origin, `${origin}/`, `${origin}/mcp`, `${origin}/mcp/`].includes(r);

/** The two documents a client reads first. */
export function metadata(origin) {
  return {
    resource: { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: [SCOPE], bearer_methods_supported: ["header"], resource_name: "BIMja-agent" },
    server: { issuer: origin, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, registration_endpoint: `${origin}/register`,
      response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"], scopes_supported: [SCOPE], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true },
  };
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PASS = ["response_type", "client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method", "resource", "scope"];
/** The sign-in page. `p` holds the request's own parameters, carried on as hidden fields; `error` is said above the field. */
export function page(p, error = "") {
  const who = (() => { try { const h = new URL(p.redirect_uri).hostname; return h === "chatgpt.com" ? "ChatGPT" : h; } catch { return "the app"; } })();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Connect to your BIMja window</title>
<style>body{margin:0;background:#050507;color:#f3f0ea;font:15px/1.5 system-ui,Segoe UI,sans-serif}main{max-width:460px;margin:8vh auto;padding:0 20px}h1{font-size:20px;margin:0 0 4px}h1 b{color:#E63346}
ol{padding-left:20px;margin:14px 0}li{margin:6px 0}label{display:block;margin:16px 0 6px;font-weight:600}input{width:100%;box-sizing:border-box;padding:10px;background:#111116;color:inherit;border:1px solid #3a3a44;border-radius:8px;font:13px ui-monospace,Consolas,monospace}
button{margin-top:14px;padding:10px 18px;background:#E63346;color:#fff;border:0;border-radius:8px;font:600 15px system-ui,sans-serif;cursor:pointer}.err{margin:14px 0 0;padding:10px;border:1px solid #E63346;border-radius:8px}.note{color:#b9b5ad;font-size:13px;margin-top:18px}</style></head>
<body><main><h1><b>BIMja</b>: connect ${esc(who)} to your window</h1>
<ol><li>Open BIMja on your PC.</li><li>Settings, ChatGPT connection, Online link: press <b>Connect this window</b>.</li><li>Press <b>Copy</b> next to <b>Link key</b> there and paste it here.</li></ol>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="/authorize" autocomplete="off">${PASS.map((k) => (p[k] ? `<input type="hidden" name="${k}" value="${esc(p[k])}">` : "")).join("")}
<label for="key">Link key</label><input id="key" name="key" type="password" required autofocus spellcheck="false" autocomplete="off" placeholder="bimja_…"><button type="submit">Connect</button></form>
<p class="note">After this, ${esc(who)} can read and change the project open in that BIMja window, until you press Sign ChatGPT out or New key there. Paste the key only if you started this from ChatGPT yourself. The key is not kept here and is not given to ${esc(who)}.</p></main></body></html>`;
}

/** Checks the parameters of an authorization request. Returns "" or what is wrong (said on the page, never redirected to an unchecked address). */
export function wrong(p, origin) {
  if (!redirectOk(p.redirect_uri)) return "This sign-in was not started by ChatGPT: the address to return to is not one this relay knows. Nothing was connected.";
  if (p.response_type !== "code") return "This sign-in asks for something other than a code. Nothing was connected.";
  if (!p.client_id || p.client_id.length > 400) return "This sign-in names no app. Nothing was connected.";
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge || "")) return "This sign-in is not protected the way this relay requires (PKCE, S256). Nothing was connected.";
  if (!resourceOk(origin, p.resource)) return "This sign-in is for another server. Nothing was connected.";
  if ((p.state || "").length > 2000) return "This sign-in carries too much. Nothing was connected.";
  return "";
}

/**
 * The OAuth addresses. Returns null for any other address, else { status, headers, body }.
 *   get(name)            a request header          query        URLSearchParams of the address
 *   read()               the body as text          room(id, op, args)   asks a room: "grant" or "redeem"
 */
export async function oauth({ method, pathname, origin, get, query, read, room }) {
  const head = { "cache-control": "no-store", "x-content-type-options": "nosniff" }, open = { "access-control-allow-origin": "*" };
  const json = (status, o, more = {}) => ({ status, headers: { ...head, ...open, "content-type": "application/json", ...more }, body: JSON.stringify(o) });
  const html = (status, body) => ({ status, body, headers: { ...head, "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "referrer-policy": "same-origin", // not "no-referrer": a browser then sends the form with Origin "null"
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" } });
  const meta = metadata(origin), known = { "/.well-known/oauth-protected-resource": meta.resource, "/.well-known/oauth-protected-resource/mcp": meta.resource, "/.well-known/oauth-authorization-server": meta.server };
  const isAuth = known[pathname] || ["/register", "/authorize", "/token"].includes(pathname); if (!isAuth) return null;
  if (method === "OPTIONS") return { status: 204, headers: { ...open, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type, mcp-protocol-version", "access-control-max-age": "600" }, body: "" };
  if (known[pathname]) return method === "GET" ? json(200, known[pathname], { "cache-control": "max-age=300" }) : json(405, { error: "invalid_request" }, { allow: "GET" });
  const body = async () => { const t = method === "POST" ? await read() : ""; return t.length > AUTH.form ? null : t; };

  if (pathname === "/register") {
    if (method !== "POST") return json(405, { error: "invalid_request" }, { allow: "POST" });
    let m; try { m = JSON.parse((await body()) || ""); } catch { return json(400, { error: "invalid_client_metadata", error_description: "the body is not JSON" }); }
    const uris = Array.isArray(m?.redirect_uris) ? m.redirect_uris : [];
    if (!uris.length || uris.length > 8 || !uris.every(redirectOk)) return json(400, { error: "invalid_redirect_uri", error_description: "this relay signs in ChatGPT only" });
    return json(201, { client_id: `bimja-client-${secret().slice(0, 16)}`, client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris, token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"], response_types: ["code"], scope: SCOPE, ...(typeof m.client_name === "string" ? { client_name: m.client_name.slice(0, 80) } : {}) });
  }

  if (pathname === "/authorize") {
    if (method === "GET") { const p = Object.fromEntries(PASS.map((k) => [k, query.get(k) || ""])), bad = wrong(p, origin); return bad ? html(400, page({}, bad).replace(/<form[\s\S]*<\/form>/, "")) : html(200, page(p)); }
    if (method !== "POST") return html(405, page({}, "Open this page from ChatGPT.").replace(/<form[\s\S]*<\/form>/, ""));
    const from = get("origin"); if (from && from !== origin) return html(403, page({}, "This form was sent from another site. Nothing was connected.").replace(/<form[\s\S]*<\/form>/, ""));
    const t = await body(); if (t === null) return html(413, page({}, "Too much was sent. Nothing was connected.").replace(/<form[\s\S]*<\/form>/, ""));
    const f = new URLSearchParams(t), p = Object.fromEntries(PASS.map((k) => [k, f.get(k) || ""])), bad = wrong(p, origin);
    if (bad) return html(400, page({}, bad).replace(/<form[\s\S]*<\/form>/, ""));
    const key = (f.get("key") || "").trim();
    if (!KEY.test(key)) return html(400, page(p, "That is not a BIMja link key. It starts with bimja_ and is copied with the Copy button next to Link key in BIMja."));
    const id = await roomOf(key), r = await room(id, "grant", { challenge: p.code_challenge, redirect: p.redirect_uri, client: p.client_id });
    if (!r?.code) return html(r?.error === "busy" ? 429 : 409, page(p, r?.error === "busy" ? "Too many sign-ins were started for this link. Wait two minutes and try again."
      : "No BIMja window is connected with this key right now. In BIMja: Settings, ChatGPT connection, Online link, press Connect this window. Then press Connect here again."));
    const to = new URL(p.redirect_uri); to.searchParams.set("code", r.code); if (p.state) to.searchParams.set("state", p.state); to.searchParams.set("iss", origin);
    return { status: 303, headers: { ...head, location: to.href, "referrer-policy": "no-referrer" }, body: "" };
  }

  // /token
  if (method !== "POST") return json(405, { error: "invalid_request" }, { allow: "POST" });
  const t = await body(); if (t === null) return json(413, { error: "invalid_request" });
  const f = new URLSearchParams(t), c = CODE.exec(f.get("code") || ""), verifier = f.get("code_verifier") || "";
  if (f.get("grant_type") !== "authorization_code") return json(400, { error: "unsupported_grant_type" });
  if (!c || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return json(400, { error: "invalid_grant" });
  if (!resourceOk(origin, f.get("resource") || "")) return json(400, { error: "invalid_target" });
  const r = await room(c[1], "redeem", { secret: c[2], challenge: await challengeOf(verifier), redirect: f.get("redirect_uri") || "", client: f.get("client_id") || "" });
  if (!r?.token) return json(400, { error: "invalid_grant" });
  return json(200, { access_token: r.token, token_type: "Bearer", scope: SCOPE }, { pragma: "no-cache" });
}
