// The whole setup on a clean Windows PC, as a person does it: the unzipped folder is started by its start file with no
// installed Node.js in reach, BIMja is opened in Edge, Settings finds the start window, a made-up tunnel ID and key are
// entered, OpenAI's real tunnel-client runs and OpenAI refuses the key (401), which Settings must say in plain words.
// Then Disconnect, and the made-up key must be nowhere on disk. No real key is used and ChatGPT is not part of this.
import { spawn, execFileSync } from "node:child_process"; import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"; import { join } from "node:path";
import { chromium } from "playwright";
const FOLDER = process.env.FOLDER, HOME = process.env.USERPROFILE, SHOTS = process.env.SHOTS, sys = process.env.SystemRoot;
const KEY = "sk-made-up-" + "0123456789abcdefghij".repeat(2), ID = "tunnel_" + "0123456789abcdef".repeat(2);
mkdirSync(SHOTS, { recursive: true });
const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(path|https?_proxy|tunnel_client_http_proxy)$/i.test(k)) delete env[k];
env.PATH = `${sys}\\System32;${sys}`; // Windows itself only: no installed Node.js, npm or Git
const ok = (m) => console.log(`ok   ${m}`);
const p = spawn("cmd.exe", ["/d", "/c", join(FOLDER, "START-BIMJA-FOR-CHATGPT.cmd")], { env, cwd: HOME, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let said = ""; p.stdout.on("data", (d) => { said += d; }); p.stderr.on("data", (d) => { said += d; });
const until = async (f, what, ms = 30000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 250)); } };
const running = (exe) => execFileSync("tasklist", ["/fi", `imagename eq ${exe}`, "/fo", "csv", "/nh"], { encoding: "utf8" }).includes(exe);
let browser, page;
try {
  await until(() => /Leave this window open/.test(said), "the start window is up", 60000);
  const app = /BIMja is served from this folder at (http:\/\/localhost:\d+\/)/.exec(said)?.[1]; assert.ok(app, "the start window says where BIMja is served");
  assert.ok(!/Installing packages|Node\.js 20 or later is needed/.test(said), "nothing is installed and no Node.js is asked for");
  ok(`the start file starts with the folder's own Node.js; BIMja is served at ${app}`);
  browser = await chromium.launch({ channel: "msedge" }); page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })).newPage();
  await page.goto(app); await page.waitForFunction(() => window.bimja && document.querySelector("#settingsBtn"), null, { timeout: 60000 });
  ok(`BIMja opens in Edge ${browser.version()}`);
  const text = (sel) => page.locator(sel).innerText(), state = () => text("#cgState");
  await page.click("#settingsBtn");
  await until(async () => /Not connected/.test(await state()) && await page.locator("#cgGo").isEnabled(), "Settings finds the start window");
  assert.ok(!/was not found|npm ci/.test(await text("#cgHelp")), "tunnel-client and the packages are found in the folder");
  ok("Settings, ChatGPT connection finds the start window and the tunnel-client in the folder");
  await page.fill("#cgId", ID); await page.fill("#cgKey", KEY); await page.click("#cgGo");
  await until(async () => /Choose where ChatGPT works/.test(await text("#cgHint")), "no window chosen is refused"); assert.ok(!running("tunnel-client.exe"));
  ok("Connect without a choice of window starts nothing");
  await page.fill("#cgKey", KEY); await page.check('[name=cgTarget][value="window"]'); await page.click("#cgGo");
  await until(() => running("tunnel-client.exe"), "OpenAI's tunnel-client.exe runs", 60000); ok("OpenAI's tunnel-client.exe runs");
  await until(async () => /refused the tunnel key \(401\)/.test(await state()), "Settings says that OpenAI refused the key", 180000);
  assert.match(await state(), /Started, but not connected to OpenAI/); assert.equal(await page.inputValue("#cgKey"), "", "the key field is empty again");
  assert.ok(!(await page.content()).includes(KEY) && !(await text("#cgLog")).includes(KEY.slice(0, 12)), "the key is not shown anywhere on the page");
  await page.locator("#settingsDlg").screenshot({ path: join(SHOTS, "settings-key-refused.png") });
  ok("with a made-up key, Settings says: started, but OpenAI refused the tunnel key (401); the key is not shown");
  await page.click("#cgStop");
  await until(async () => /Not connected/.test(await state()) && !running("tunnel-client.exe"), "Disconnect stops the tunnel program");
  await page.locator("#settingsDlg").screenshot({ path: join(SHOTS, "settings-disconnected.png") });
  ok("Disconnect stops tunnel-client.exe");
  // The made-up key on disk: nowhere. The tunnel ID is remembered.
  const hits = []; const walk = (dir, depth) => { let list = []; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) { const f = join(dir, e.name); if (e.isDirectory()) { if (depth > 0 && e.name !== "node_modules" && e.name !== "dist") walk(f, depth - 1); } else try { if (statSync(f).size < 2e6 && readFileSync(f).includes(KEY)) hits.push(f); } catch { /* in use */ } } };
  for (const d of [join(HOME, ".bimja"), join(HOME, ".config"), join(process.env.APPDATA, "tunnel-client"), join(process.env.LOCALAPPDATA, "tunnel-client"), FOLDER, process.env.TEMP]) walk(d, 4);
  assert.deepEqual(hits, [], "the key is in no file");
  assert.ok(readFileSync(join(HOME, ".bimja", "chatgpt.json"), "utf8").includes(ID), "the tunnel ID is remembered");
  ok("the key is in no file on the PC; the tunnel ID is remembered in the user's .bimja folder");
  console.log("PASSED");
} catch (e) {
  console.log(`FAILED: ${e.message}`); try { await page?.screenshot({ path: join(SHOTS, "failed.png") }); console.log(await page?.locator("#setChatgpt").innerText()); } catch { /* no page */ }
  console.log("--- the start window said:\n" + said.split(KEY).join("***")); process.exitCode = 1;
} finally {
  await browser?.close(); try { execFileSync("taskkill", ["/pid", String(p.pid), "/t", "/f"], { stdio: "ignore" }); } catch { /* gone */ }
}
