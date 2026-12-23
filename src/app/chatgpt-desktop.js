// The ChatGPT desktop app's part of Settings, ChatGPT connection. That app runs BIMja-agent itself as a local server
// (STDIO, no tunnel and no key): its form "Connect to a custom MCP" takes a command, an argument and a working
// directory, which depend on where the BIMja folder is. The start window knows its own folder and gives them here,
// ready to copy. Where the desktop app works is the person's choice: a new, empty BIMja window (the default), or this
// window, which the start window then notes for the gateway (plugin/chatgpt/local.mjs).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** `api`: { send(message), state(): the start window's status or null, live(): whether it answers }. Returns { render, message }. */
export function mountDesktop(host, api) {
  const field = "width:100%;box-sizing:border-box;padding:6px;background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px;font:12px var(--mono,monospace)";
  const row = (id, label) => `<label style="display:block;margin:6px 0">${label}<span class="row"><input id="${id}" readonly style="${field}"><button class="btn mini" type="button" data-copy="${id}">Copy</button></span></label>`;
  host.innerHTML = `
    <h4 style="margin:14px 0 6px;padding-top:12px;border-top:1px solid var(--line-2,#36363e)">ChatGPT desktop app: local server, no tunnel, no key</h4>
    <p id="cdState" style="margin:0 0 6px"></p>
    <div id="cdVals" hidden>
      <p style="margin:0 0 4px">In the ChatGPT desktop app, the form "Connect to a custom MCP" takes: Name BIMja-agent, Type STDIO, and these, for this folder:</p>
      ${row("cdCmd", "Command to launch")}${row("cdArg", "Arguments (one)")}${row("cdDir", "Working directory")}
      <p class="note" style="margin:4px 0 8px">Environment variables and passthrough stay empty. Save, then restart the desktop app.</p>
      <div class="row"><button class="btn" id="cdHere" type="button">Let the desktop app work in this window</button><button class="btn" id="cdGo" type="button" hidden>Let go of this window</button></div>
    </div>
    <p id="cdHint" role="status" hidden style="margin:8px 0 0;color:var(--med,#e8b339)"></p>
    <p class="note">The desktop app starts BIMja-agent on this PC itself, so nothing is typed here. By default it opens a new, empty BIMja window at its first request and this window stays private. If you let it work in this window, ChatGPT can read and change the project open here, and what it reads passes through OpenAI: choose that only for a project that may go there.</p>`;
  const $ = (s) => host.querySelector(s); let hint = "", mine = "", asking = false; // mine: the address handed to this window for the desktop app
  const lk = () => window.__bimjaLink || {};
  function render() {
    const st = api.state(), live = api.live(), d = st?.desktop, on = !!st?.local?.on, here = on && !!mine && !!lk().chosen, linked = here && !!lk().connected;
    $("#cdVals").hidden = !(live && d);
    if (d) { $("#cdCmd").value = d.command; $("#cdArg").value = d.args.join(" "); $("#cdDir").value = d.cwd; }
    $("#cdState").innerHTML = !live ? "The values for this folder: double-click <code>INSTALL-BIMJA-IN-CHATGPT.cmd</code> in the BIMja folder (it writes them to a text file). They are also shown here while BIMja's start window runs."
      : `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${linked ? "var(--ok,#46c37b)" : here ? "var(--med,#e8b339)" : "var(--faint,#6f6c6a)"}"></span> <b>${esc(linked ? "The ChatGPT desktop app works in this window" : here ? "This window is chosen. It connects when the desktop app next uses BIMja-agent" : on ? "The desktop app works in another BIMja window, not in this one" : "The desktop app opens a new, empty BIMja window at its first request")}</b>`;
    $("#cdHere").hidden = here; $("#cdGo").hidden = !on; $("#cdHere").textContent = on && !here ? "Move the desktop app to this window" : "Let the desktop app work in this window";
    $("#cdGo").textContent = here ? "Let go of this window" : "Back to a new, empty window";
    $("#cdHint").textContent = hint; $("#cdHint").hidden = !hint;
  }
  $("#cdHere").onclick = () => { hint = api.send({ type: "cg.local", on: true }) ? "" : "The start window did not answer."; render(); };
  $("#cdGo").onclick = () => { hint = ""; if (mine) { mine = ""; lk().release?.(); } api.send({ type: "cg.local", on: false }); render(); };
  host.addEventListener("click", async (e) => { const b = e.target.closest("[data-copy]"); if (!b) return; const box = $(`#${b.dataset.copy}`);
    try { await navigator.clipboard.writeText(box.value); hint = "Copied."; } catch { box.select(); hint = "The browser did not allow copying. The text is selected: press Ctrl+C."; } render(); });
  addEventListener("bimja-link-chosen", render);
  return { render,
    /** A message from the start window. True when it was for this part. */
    message(m) {
      if (m.type === "cg.link" && m.local && typeof m.url === "string") { asking = false; mine = m.url; lk().choose?.(m.url); render(); return true; }
      if (m.type === "cg.unlink" && m.local) { if (mine) { mine = ""; lk().release?.(); } render(); return true; }
      if (m.type === "cg.local.none") { asking = false; render(); return "none"; }
      return false;
    },
    /** Whether this window is held for the desktop app, or may be (then the tunnel's state says nothing about it). */
    holds: () => !!mine || asking,
    /** After a reload the tab still holds an address (the agent link keeps it): the start window is asked whether it is the desktop app's. */
    ask(kept) { if (kept && api.send({ type: "cg.local.have", url: kept })) asking = true; },
  };
}
