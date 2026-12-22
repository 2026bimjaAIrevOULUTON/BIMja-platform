// Connect ChatGPT: a small panel that hands the OpenAI tunnel ID and the tunnel key to the local companion
// (plugin/chatgpt/connect.mjs), which runs OpenAI's tunnel-client. Loaded only when the app is opened with the
// companion's private link (#chatgpt=ws://127.0.0.1:…), so it costs nothing on first load.
// The key is sent once to 127.0.0.1 and then cleared from the field. It is never put in localStorage, in the project
// or anywhere else by this page. The tunnel ID is remembered by the companion, not here.
const A = 'style="color:var(--sel,#3aa0ff)"';
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const WORDS = { idle: "Not connected", checking: "Checking…", running: "Connected", stopping: "Disconnecting…", failed: "Not connected" };

export function installChatgptConnect({ link, toast = () => {} }) {
  const box = document.createElement("aside"); box.id = "chatgptConnect"; box.setAttribute("aria-label", "Connect ChatGPT");
  box.style.cssText = "position:fixed;right:16px;top:64px;z-index:70;width:min(380px,calc(100vw - 32px));background:var(--panel,#111114);color:var(--text,#f3f0ea);border:1px solid var(--line-2,#36363e);border-radius:var(--r-lg,12px);box-shadow:0 18px 60px #000c;padding:14px;font:13px/1.45 var(--font,system-ui,sans-serif)";
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px"><b style="font-size:14px">Connect ChatGPT</b><span id="cgState" style="margin-left:auto"></span><button class="btn icon" id="cgClose" aria-label="Close">✕</button></div>
    <p style="margin:8px 0;color:var(--muted,#a6a3a0)">Puts BIMja-agent into ChatGPT through OpenAI's Secure MCP Tunnel. What ChatGPT asks and what BIMja answers passes through OpenAI, so keep confidential projects closed while connected.</p>
    <form id="cgForm" autocomplete="off">
      <label style="display:block;margin:6px 0">Tunnel ID<input id="cgId" spellcheck="false" placeholder="tunnel_…" style="width:100%;box-sizing:border-box;padding:6px;font:12px var(--mono,monospace);background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px"></label>
      <label style="display:block;margin:6px 0">Tunnel key<input id="cgKey" type="password" autocomplete="off" placeholder="typed here, sent to this PC only, not saved" style="width:100%;box-sizing:border-box;padding:6px;background:var(--sunk,#060607);color:inherit;border:1px solid var(--line-2,#36363e);border-radius:6px"></label>
      <div style="display:flex;gap:8px;margin-top:8px"><button class="btn primary" id="cgGo" type="submit">Connect</button><button class="btn" id="cgStop" type="button" hidden>Disconnect</button></div>
    </form>
    <div id="cgHelp" style="margin-top:8px"></div>
    <pre id="cgLog" style="margin:8px 0 0;max-height:120px;overflow:auto;white-space:pre-wrap;font:11px ui-monospace,monospace;opacity:.8"></pre>`;
  document.body.appendChild(box);
  const $ = (s) => box.querySelector(s); let ws = null, st = null, typedId = false;
  $("#cgId").addEventListener("input", () => { typedId = true; });
  $("#cgClose").onclick = () => { box.hidden = true; };
  const send = (o) => { if (ws?.readyState === 1) { ws.send(JSON.stringify(o)); return true; } return false; };

  function render() {
    const live = ws?.readyState === 1, s = st?.state || "idle", on = s === "running";
    $("#cgState").innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${on ? "#16a34a" : s === "checking" ? "#d97706" : "#9ca3af"}"></span> ${esc(live ? WORDS[s] : "Companion not running")}`;
    if (st && !typedId && !$("#cgId").value) $("#cgId").value = st.tunnelId || "";
    $("#cgGo").disabled = !live || s === "checking" || on; $("#cgStop").hidden = !on; $("#cgKey").disabled = on; $("#cgId").disabled = on;
    $("#cgLog").textContent = (st?.log || []).join("\n");
    $("#cgHelp").innerHTML = !live ? `Start it again on this PC: double-click <code>START-BIMJA-FOR-CHATGPT.cmd</code> in the BIMja folder.`
      : st && !st.tunnelClient ? `OpenAI's <code>tunnel-client</code> was not found. Download it from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>Tunnels page</a> and unzip it into <code>${esc(st.tunnelClientFolder)}</code>.`
      : on ? `<b>Next:</b> on <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener" ${A}>chatgpt.com/plugins</a> press +, Add custom MCP server, name it BIMja-agent, Connection: Tunnel, pick this tunnel, Create as a plugin. Then type @ in a chat and choose BIMja-agent.`
      : `The tunnel ID and key come from the <a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener" ${A}>OpenAI Tunnels page</a>.`;
  }
  $("#cgForm").onsubmit = (e) => {
    e.preventDefault(); const key = $("#cgKey").value; $("#cgKey").value = ""; // the key leaves the page at once
    if (!send({ type: "cg.connect", tunnelId: $("#cgId").value.trim(), key })) toast("The local companion is not running.");
  };
  $("#cgStop").onclick = () => send({ type: "cg.stop" });

  function open() {
    try { ws = new WebSocket(link); } catch { return render(); }
    ws.onopen = render; ws.onclose = render; ws.onerror = render;
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.type === "cg.status") { st = m.status; render(); } };
  }
  open(); render();
  return { show: () => { box.hidden = false; }, state: () => st, element: box };
}
