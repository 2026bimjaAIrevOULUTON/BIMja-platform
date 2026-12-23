// The proxy that Windows already uses for this user, found for OpenAI's tunnel program only.
// tunnel-client does not read the Windows proxy settings: it takes a proxy from its own settings or from HTTPS_PROXY. Behind
// a company proxy it would therefore not reach api.openai.com, although the browser on the same PC does.
// Nothing in Windows is changed and the proxy is never gone around: this only reads which proxy Windows would use for
// https://api.openai.com/ and the companion hands that to tunnel-client alone, in that program's environment.
// The address is never printed or logged: an address set by hand can hold a password.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

export const TARGET = "https://api.openai.com/";
const run = (cmd, args) => { try { const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 20000, windowsHide: true }); return r.status === 0 ? String(r.stdout || "") : null; } catch { return null; } };

/** An http proxy address from "host:port", "http://host:port" or Windows' per-protocol list "http=a:80;https=b:443". "" when there is none. */
export function fromProxyServer(value) {
  const parts = String(value || "").split(";").map((s) => s.trim()).filter(Boolean); if (!parts.length) return "";
  const named = Object.fromEntries(parts.filter((p) => /^[a-z]+=/i.test(p)).map((p) => [p.slice(0, p.indexOf("=")).toLowerCase(), p.slice(p.indexOf("=") + 1)]));
  const pick = named.https || named.http || parts.find((p) => !/^[a-z]+=/i.test(p)) || ""; if (!pick) return ""; // a list with only socks or ftp is of no use to an https client
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(pick) ? pick : `http://${pick}`); return /^https?:$/.test(u.protocol) && u.hostname ? `${u.protocol}//${u.host}` : ""; } catch { return ""; }
}

/** Whether Windows' exception list ("*.corp.example;10.*;<local>") leaves this host out of the proxy. */
export function bypassed(host, list) {
  host = String(host).toLowerCase();
  return String(list || "").split(";").map((s) => s.trim().toLowerCase()).filter(Boolean).some((rule) =>
    rule === "<local>" ? !host.includes(".") : new RegExp(`^${rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`).test(host));
}

/** The values of `reg query "HKCU\...\Internet Settings"` that matter here. */
export function fromRegistry(text) {
  const get = (name) => (new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, "mi").exec(String(text || "")) || [])[1]?.trim() || "";
  return { enabled: /^0x0*1$/i.test(get("ProxyEnable")), server: get("ProxyServer"), override: get("ProxyOverride"), script: get("AutoConfigURL") };
}

/** What the PowerShell question below answered: { url } for a proxy, { direct: true }, or null when it could not say. */
export function fromPowerShell(out) {
  const m = /^BIMJA-(DIRECT|PROXY)\s*(\S*)\s*$/m.exec(String(out || "")); if (!m) return null;
  if (m[1] === "DIRECT") return { direct: true };
  try { const u = new URL(m[2]); if (!/^https?:$/.test(u.protocol)) return null; return u.host === new URL(TARGET).host ? { direct: true } : { url: `${u.protocol}//${u.host}` }; } catch { return null; }
}

/**
 * The proxy for the tunnel program: { url, source, script }.
 *   source "environment": a proxy is already set for this window (HTTPS_PROXY or tunnel-client's own variable); it is left alone.
 *   source "windows":     url is what Windows uses for this user, also when that comes from an automatic proxy script.
 *   source "":            no proxy. script true then means Windows uses an automatic script that could not be read here.
 * Windows itself answers which proxy applies (the .NET call covers a fixed proxy, an automatic script and automatic
 * detection, with no package to install). Where that call is not allowed, the fixed proxy is read from the user's settings.
 */
export function systemProxy({ env = process.env, platform = process.platform, exec = run } = {}) {
  if (env.TUNNEL_CLIENT_HTTP_PROXY || env.HTTPS_PROXY || env.https_proxy) return { url: "", source: "environment", script: false };
  if (platform !== "win32") return { url: "", source: "", script: false };
  const ps = join(env.SystemRoot || env.windir || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const asked = fromPowerShell(exec(ps, ["-NoProfile", "-NonInteractive", "-Command",
    `$u=[uri]'${TARGET}'; $p=[System.Net.WebRequest]::GetSystemWebProxy(); if ($p.IsBypassed($u)) { 'BIMJA-DIRECT' } else { 'BIMJA-PROXY ' + $p.GetProxy($u).AbsoluteUri }`]));
  if (asked) return { url: asked.url || "", source: asked.url ? "windows" : "", script: false };
  const reg = fromRegistry(exec("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"]));
  const fixed = reg.enabled && !bypassed(new URL(TARGET).hostname, reg.override) ? fromProxyServer(reg.server) : "";
  return { url: fixed, source: fixed ? "windows" : "", script: !fixed && !!reg.script };
}
