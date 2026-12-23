// For a program without a window of its own: the gateway when the ChatGPT desktop app starts it as a local (STDIO)
// server, with nothing but its own path. It finds this folder's start window (connect.mjs), or starts it unseen, and
// reads which BIMja window the person chose for the desktop app. No dependencies.
//
// The start window is found the way a second start finds the first: through ~/.bimja/chatgpt-start.json (this user
// only), and it must prove with a keyed hash that it holds the secret written there. So another program, or another
// user of this PC, cannot name an address for BIMja to open.
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..", "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const configFile = () => process.env.BIMJA_CHATGPT_CONFIG || join(homedir(), ".bimja", "chatgpt.json");
/** The same name connect.mjs gives this folder in chatgpt-start.json. */
export const folderId = (repo = REPO) => createHash("sha256").update(process.platform === "win32" ? repo.toLowerCase() : repo).digest("hex").slice(0, 16);
/** Where the start window writes the window chosen for the desktop app (this user only; removed when the choice ends). */
export const localLinkFile = () => join(dirname(configFile()), "chatgpt-local-link.json");
/** Whether this folder can serve BIMja by itself: an unzipped package (the built app, no dev server). */
export const packed = () => !existsSync(join(REPO, "node_modules", "vite", "bin", "vite.js")) && existsSync(join(REPO, "dist", "index.html")) && existsSync(join(HERE, "connect.mjs"));

/** This folder's running start window, once it has proved itself: { app, port, key } (key: its secret, for this module). Null when none answers. */
export async function findStart({ waitMs = 0 } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    let mine = null; try { mine = JSON.parse(readFileSync(join(dirname(configFile()), "chatgpt-start.json"), "utf8"))[folderId()]; } catch { /* no start window yet */ }
    if (mine && Number.isInteger(mine.port) && mine.port > 0 && mine.port < 65536 && typeof mine.nonce === "string") {
      const c = randomBytes(18).toString("base64url"); let got = null;
      try { got = await (await fetch(`http://127.0.0.1:${mine.port}/who?c=${c}`, { signal: AbortSignal.timeout(1500) })).json(); } catch { /* gone, or not up yet */ }
      if (got && typeof got === "object" && got.ready) {
        const want = Buffer.from(createHmac("sha256", mine.nonce).update(`${c}|${String(got.app)}`).digest("hex"), "hex"), have = Buffer.from(String(got.proof || ""), "hex");
        let u = null; try { u = new URL(got.app); } catch { /* not an address */ }
        // Only a local http address is taken, written out again from its parts.
        if (have.length === want.length && timingSafeEqual(have, want) && u && u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return { app: `http://${u.hostname}${/^\d+$/.test(u.port) ? `:${u.port}` : ""}/`, port: mine.port, key: mine.nonce };
        return null; // something else answers there
      }
    }
    if (Date.now() >= until) return null;
    await sleep(300);
  }
}

/**
 * This folder's start window, started when none runs: unseen, with no browser tab, and for only as long as the
 * program `keeper` (a process id) lives. Returns { app, port, started } or null when it did not come up.
 */
export async function ensureStart({ keeper = process.pid, log = () => {}, waitMs = 40000 } = {}) {
  const there = await findStart();
  if (there) { // one that runs unseen for another program is asked to stay for this one too (a start window the person opened stays anyway)
    const c = randomBytes(18).toString("base64url"), p = createHmac("sha256", there.key).update(`${c}|keep|${keeper}`).digest("hex");
    try { await fetch(`http://127.0.0.1:${there.port}/keep?pid=${keeper}&c=${c}&p=${p}`, { signal: AbortSignal.timeout(1500) }); } catch { /* it stays as long as its first program */ }
    return { app: there.app, port: there.port, started: false };
  }
  log("starting BIMja's local server for this folder (it stops when this program does)");
  try { spawn(process.execPath, [join(HERE, "connect.mjs"), "--no-open", "--keeper", String(keeper)], { cwd: REPO, stdio: "ignore", detached: true, windowsHide: true }).on("error", (e) => log(e.message)).unref(); }
  catch (e) { log(e.message); return null; }
  const up = await findStart({ waitMs }); return up ? { app: up.app, port: up.port, started: true } : null;
}

/**
 * The window the person chose for the desktop app, as the text of its file, or "" when there is none. A file left
 * behind by a start window that is gone counts as none: then nothing says the person still wants that window used.
 */
export async function localChoice() {
  let text = ""; try { text = readFileSync(localLinkFile(), "utf8"); } catch { return ""; }
  try { const j = JSON.parse(text); if (!(Number.isInteger(j.port) && j.port > 0 && /^[\w-]{16,}$/.test(j.token || "") && new URL(j.app).origin)) return ""; } catch { return ""; }
  return (await findStart()) ? text : "";
}
