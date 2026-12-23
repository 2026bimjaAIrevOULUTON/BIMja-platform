// The proxy for OpenAI's tunnel program (plugin/chatgpt/win-proxy.mjs): tunnel-client does not read the Windows proxy
// settings, so the companion asks Windows which proxy this user has for api.openai.com and hands it to that program alone.
// Checks, with Windows' answers played here: a fixed proxy, a per-protocol list, the exception list, an automatic proxy
// script (answered by Windows itself, or said to be unreadable), a proxy already set for the window, and other systems.
import assert from "assert/strict";
import { bypassed, fromPowerShell, fromProxyServer, fromRegistry, systemProxy, TARGET } from "../plugin/chatgpt/win-proxy.mjs";

assert.equal(fromProxyServer("proxy.corp.example:8080"), "http://proxy.corp.example:8080");
assert.equal(fromProxyServer("http=web.corp.example:80;https=secure.corp.example:8443;ftp=old:21"), "http://secure.corp.example:8443", "the https entry of a per-protocol list");
assert.equal(fromProxyServer("http=web.corp.example:8000"), "http://web.corp.example:8000");
assert.equal(fromProxyServer("http://proxy.corp.example:3128/"), "http://proxy.corp.example:3128");
assert.equal(fromProxyServer("socks=10.0.0.1:1080"), "", "a socks-only list is of no use to an https client");
assert.equal(fromProxyServer(""), "");
assert.equal(bypassed("api.openai.com", "*.corp.example;10.*;<local>"), false);
assert.equal(bypassed("api.openai.com", "*.openai.com"), true); assert.equal(bypassed("intranet", "<local>"), true); assert.equal(bypassed("api.openai.com", "api.openai.com.evil.example"), false);

const REG = (rows) => `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\r\n${rows.map(([k, t, v]) => `    ${k}    ${t}    ${v}`).join("\r\n")}\r\n`;
assert.deepEqual(fromRegistry(REG([["ProxyEnable", "REG_DWORD", "0x1"], ["ProxyServer", "REG_SZ", "proxy.corp.example:8080"], ["ProxyOverride", "REG_SZ", "*.corp.example;<local>"]])), { enabled: true, server: "proxy.corp.example:8080", override: "*.corp.example;<local>", script: "" });
assert.deepEqual(fromPowerShell("BIMJA-PROXY http://proxy.corp.example:8080/\r\n"), { url: "http://proxy.corp.example:8080" });
assert.deepEqual(fromPowerShell("BIMJA-DIRECT\r\n"), { direct: true });
assert.deepEqual(fromPowerShell(`BIMJA-PROXY ${TARGET}\r\n`), { direct: true }, "Windows answering with the address itself means: no proxy");
assert.equal(fromPowerShell("Cannot invoke method. Method invocation is supported only on core types in this language mode."), null);

const win = (answers, env = { SystemRoot: "C:\\Windows" }) => { const asked = []; const r = systemProxy({ env, platform: "win32", exec: (cmd, args) => { asked.push(cmd); return answers[/powershell/i.test(cmd) ? "ps" : "reg"] ?? null; } }); return { ...r, asked }; };
// Windows answers itself: this also covers an automatic proxy script and automatic detection.
let r = win({ ps: "BIMJA-PROXY http://pac-chosen.corp.example:9090/\r\n" }); assert.equal(r.url, "http://pac-chosen.corp.example:9090"); assert.equal(r.source, "windows"); assert.equal(r.asked.length, 1, "the settings are not read a second way when Windows answered");
assert.match(r.asked[0], /System32[\\/]WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/, "Windows' own PowerShell, by its full path");
r = win({ ps: "BIMJA-DIRECT\r\n" }); assert.deepEqual([r.url, r.source, r.script], ["", "", false], "no proxy: nothing is handed over");
// Where that question is not allowed (a locked-down PowerShell), the fixed proxy is read from the user's settings.
r = win({ ps: null, reg: REG([["ProxyEnable", "REG_DWORD", "0x1"], ["ProxyServer", "REG_SZ", "proxy.corp.example:8080"]]) }); assert.deepEqual([r.url, r.source], ["http://proxy.corp.example:8080", "windows"]);
r = win({ ps: null, reg: REG([["ProxyEnable", "REG_DWORD", "0x0"], ["ProxyServer", "REG_SZ", "proxy.corp.example:8080"]]) }); assert.equal(r.url, "", "a proxy that is switched off is not used");
r = win({ ps: null, reg: REG([["ProxyEnable", "REG_DWORD", "0x1"], ["ProxyServer", "REG_SZ", "proxy.corp.example:8080"], ["ProxyOverride", "REG_SZ", "*.openai.com"]]) }); assert.equal(r.url, "", "an exception for the address is respected");
// An automatic proxy script that cannot be read here: nothing is guessed, and it is said.
r = win({ ps: null, reg: REG([["ProxyEnable", "REG_DWORD", "0x0"], ["AutoConfigURL", "REG_SZ", "http://wpad.corp.example/proxy.pac"]]) }); assert.deepEqual([r.url, r.script], ["", true]);
r = win({ ps: null, reg: null }); assert.deepEqual([r.url, r.source, r.script], ["", "", false], "no answer at all: no proxy, no guess");
// A proxy already set for the window is left alone (tunnel-client reads it itself), and Windows is not asked.
r = win({ ps: "BIMJA-PROXY http://other:1/\r\n" }, { HTTPS_PROXY: "http://user:secret@set-by-hand:8080" }); assert.deepEqual([r.url, r.source, r.asked.length], ["", "environment", 0]);
assert.ok(!JSON.stringify(r).includes("secret"), "an address set by hand is never passed around");
assert.deepEqual(systemProxy({ env: {}, platform: "linux", exec: () => { throw new Error("not asked"); } }), { url: "", source: "", script: false }, "other systems: nothing is asked");
console.log("ok chatgpt-proxy: the proxy Windows uses for api.openai.com is found (fixed, per protocol, exceptions, automatic script through Windows itself), an unreadable script is said and not guessed, a proxy set by hand is left alone and never shown");
