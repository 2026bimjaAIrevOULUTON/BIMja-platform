// The phase layout: the model tree by discipline with the data of each IFC class, the view cube, the tools menu of
// the phase, Import and Settings. Loaded with the shell UI, off the first load.
const $ = (q) => document.querySelector(q);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CODES = { A: "Architecture", S: "Structure", M: "Mechanical", E: "Electrical", P: "Public health", C: "Civil", L: "Landscape and site", F: "Fire" };
const RULES = [
  [/Column|Beam|Slab|Footing|Member|Pile|Reinforc|Tendon|Bearing|Deep|Caisson/, "Structure"],
  [/FireSuppression|Alarm|Sprinkler/, "Fire"],
  [/Duct|Fan|Chiller|Coil|AirTerminal|Boiler|Pump|Tank|Valve|HeatExchanger|Unitary|CoolingTower|Damper|Compressor|Humidifier|Burner|Engine|Filter/, "Mechanical"],
  [/Pipe|Sanitary|WasteTerminal|Interceptor|StackTerminal/, "Public health"],
  [/Cable|Electric|Light|Lamp|Outlet|Switch|Transformer|Junction|Protective|Communication|Audio|Sensor|Controller|Actuator|SolarDevice/, "Electrical"],
  [/Flow|Distribution|Energy/, "Building services"],
  [/Road|Pavement|Kerb|Earthworks|Alignment|Course|Bridge|Rail(?!ing)|Civil|Marine|Tunnel/, "Civil"],
  [/Geographic|Site|Annotation|Grid/, "Landscape and site"],
];
const ORDER = ["Architecture", "Structure", "Mechanical", "Electrical", "Public health", "Fire", "Building services", "Civil", "Landscape and site"];
/** The discipline an element belongs to: its own code when it has one, else read from its IFC class. */
export const disciplineOfClass = (cls, code) => CODES[code] || (RULES.find(([re]) => re.test(String(cls).replace(/^Ifc/, ""))) || [])[1] || "Architecture";

/** One flat list of what is in the project: the opened IFC and the elements modelled here. */
export function projectRows(ifcModel, authored) {
  const rows = [];
  if (ifcModel) for (const e of ifcModel.index.elements.values()) rows.push({ id: e.id, name: e.name, cls: e.ifcClass, disc: disciplineOfClass(e.ifcClass), where: e.storey, type: e.type, gid: e.globalId, ifc: e });
  for (const e of Object.values(authored?.elements || {})) {
    const cls = e.ifc_class || { wall: "IfcWall", floor: "IfcSlab", door: "IfcDoor", window: "IfcWindow", room: "IfcSpace", roof: "IfcRoof" }[e.kind] || "IfcBuildingElementProxy";
    rows.push({ id: e.id, name: e.name || e.mark || e.id, cls, disc: disciplineOfClass(cls, e.discipline), where: e.level, type: e.type || e.type_name || (e.family && `Family: ${e.family}`), gid: e.id, own: e, fam: authored.families?.[e.family] });
  }
  return rows;
}

/** What the elements of one class carry: every property set and parameter, how many elements have it and the values seen. */
export function classData(rows) {
  const sets = {}; const add = (set, key, v) => { if (v == null || v === "" || typeof v === "object") return; const p = ((sets[set] ||= {})[key] ||= { n: 0, values: new Set() }); p.n++; if (p.values.size < 4) p.values.add(typeof v === "number" ? +v.toFixed(3) : String(v)); };
  for (const r of rows.slice(0, 5000)) {
    add("Identity", "Name", r.name); add("Identity", "Type", r.type); add("Identity", "Storey or level", r.where);
    if (r.ifc) { add("Identity", "Material", r.ifc.materials.join(", ")); for (const [n, p] of Object.entries(r.ifc.psets)) for (const [k, v] of Object.entries(p)) add(n, k, v); for (const [n, p] of Object.entries(r.ifc.quantities)) for (const [k, v] of Object.entries(p)) add(n, k, v); }
    if (r.own) { add("Identity", "Material", r.own.material); add("Identity", "Mark", r.own.mark); for (const [k, v] of Object.entries({ ...(r.fam?.parameters || {}), ...(r.own.parameters || {}), ...(r.own.params || {}) })) add("Parameters", k, v); // a placed family carries its family's data; its own values win
      for (const [n, p] of Object.entries(r.fam?.psets || {})) for (const [k, v] of Object.entries(p || {})) add(n, k, v); for (const k of ["height", "thickness", "width", "depth", "length"]) add("Dimensions", k, r.own[k]); }
  }
  return Object.entries(sets).map(([set, props]) => ({ set, props: Object.entries(props).map(([name, p]) => ({ name, filled: p.n, values: [...p.values] })) }));
}

export function installLayoutUI({ bus, viewer, run, toast, state, select }) {
  // ---------- model tree: discipline, IFC class, elements. Elements are listed only when their class is opened. ----------
  const CAP = 400; let rows = [], groups = new Map(), dirty = false, filter = "";
  const items = (list, all) => list.slice(0, all ? list.length : CAP).map((r) => `<div class="item${state.selected === r.id ? " sel" : ""}" data-id="${esc(r.id)}" title="${esc(r.gid)}">${esc(r.name || "(no name)")}${r.where ? `<b>${esc(r.where)}</b>` : ""}</div>`).join("") + (!all && list.length > CAP ? `<button class="btn ghost" data-more>Show all ${list.length}</button>` : "");
  function render(f = filter) {
    filter = f; dirty = false; rows = projectRows(state.model, bus.model.data); groups = new Map();
    const q = f.trim().toLowerCase(), hit = (r) => !q || [r.name, r.cls, r.gid, r.where, r.type, r.disc].some((x) => String(x || "").toLowerCase().includes(q));
    for (const r of rows) if (hit(r)) { const k = `${r.disc}|${r.cls}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    let html = "";
    for (const d of ORDER) { const mine = [...groups].filter(([k]) => k.startsWith(d + "|")).sort(); if (!mine.length) continue;
      html += `<details open><summary>${d}<span class="count">${mine.reduce((n, [, l]) => n + l.length, 0)}</span></summary>` + mine.map(([k, l]) =>
        `<details data-g="${esc(k)}" style="margin-left:10px"${q ? " open" : ""}><summary>${esc(k.split("|")[1])}<button class="btn ghost" data-data title="Parameters and data of this class">Data</button><span class="count">${l.length}</span></summary>${q ? items(l) : ""}</details>`).join("") + `</details>`; }
    $("#tree").innerHTML = html || `<p class="note">${rows.length ? "Nothing matches." : "Open an IFC or model something: it is listed here by discipline and IFC class."}</p>`;
    if (!state.model && rows.length) $("#meta").textContent = `${rows.length} elements modelled here`;
  }
  $("#tree").addEventListener("toggle", (e) => { const d = e.target; if (d.open && d.dataset?.g && !d.querySelector(".item")) d.insertAdjacentHTML("beforeend", items(groups.get(d.dataset.g) || [])); }, true);
  $("#tree").addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]"), list = g && (groups.get(g.dataset.g) || []);
    if (e.target.closest("[data-data]")) { e.preventDefault(); return showClass(g.dataset.g.split("|")[1], list); }
    if (e.target.closest("[data-more]")) { g.querySelectorAll(".item, [data-more]").forEach((n) => n.remove()); return g.insertAdjacentHTML("beforeend", items(list, true)); }
    const it = e.target.closest(".item"); if (it) select(/^\d+$/.test(it.dataset.id) ? +it.dataset.id : it.dataset.id, true);
  });
  function showClass(cls, list) {
    const data = classData(list), box = $("#props");
    box.innerHTML = `<span class="x" id="closeProps">✕</span><div class="cls">${esc(list[0]?.disc || "")} · class data</div><h3>${esc(cls)}</h3><div class="kv"><b>Elements</b><span>${list.length}${list.length > 5000 ? " (first 5000 read)" : ""}</span></div>
      ${data.map((s) => `<div class="set">${esc(s.set)}</div><div class="kv">${s.props.map((p) => `<b title="${esc(p.name)}">${esc(p.name)}</b><span>${p.filled} of ${Math.min(list.length, 5000)} · ${esc(p.values.join(", "))}${p.values.length === 4 ? ", …" : ""}</span>`).join("")}</div>`).join("")}
      <div class="row"><button class="btn" id="clsShow">Show only these</button></div>`;
    box.hidden = false; $("#closeProps").onclick = () => { box.hidden = true; };
    $("#clsShow").onclick = () => { const ids = list.map((r) => r.id); viewer.highlight(ids, true); viewer.fit(ids); };
  }
  window.__bimjaTree = render;
  const stale = () => { if (document.body.dataset.ws === "model") { clearTimeout(stale.t); stale.t = setTimeout(render, 300); } else dirty = true; };
  bus.on((ev) => { if (ev.type === "applied" || ev.type === "loaded" || ev.type === "undo" || ev.type === "redo") stale(); });
  document.addEventListener("click", (e) => { if (dirty && e.target.closest('[data-tab="model"], #stageBar')) setTimeout(() => document.body.dataset.ws === "model" && render(), 0); });
  render();

  // ---------- view cube: turns with the camera; a face gives that view ----------
  const cube = $("#viewPresets .vc"); let was = "";
  const sync = () => { const e = viewer.camera.matrixWorldInverse.elements, t = `matrix3d(${[e[0], -e[1], e[2], 0, -e[4], e[5], -e[6], 0, e[8], -e[9], e[10], 0, 0, 0, 0, 1].map((v) => +v.toFixed(4)).join(",")})`; if (t !== was) cube.style.transform = was = t; };
  viewer.onFrame(sync); // after each drawn frame: the cube needs no loop of its own

  // ---------- the tools of the phase, in one menu ----------
  const menu = $("#phaseMenu"), tabBtn = (t) => $(`#subtabs button[data-tab="${t}"]`);
  $("#phaseToolsBtn").onclick = (e) => {
    e.stopPropagation(); if (!menu.hidden) { menu.hidden = true; return; }
    const tabs = [...document.querySelectorAll("#subtabs button")].filter((b) => !b.hidden && b.dataset.tab !== "model");
    menu.innerHTML = tabs.map((b) => { const pane = $(`.pane[data-pane="${b.dataset.tab}"]`), secs = [...pane.querySelectorAll("h4.sec")].filter((h) => !h.hidden);
      return `<h5>${esc(b.textContent)}</h5>` + (secs.length ? secs.map((h, i) => `<button data-t="${b.dataset.tab}" data-i="${i}">${esc(h.textContent.trim())}</button>`).join("") : `<button data-t="${b.dataset.tab}">Open</button>`); }).join("")
      + `<h5>View</h5>${[["walkBtn", "Walk through"], ["xray", "X-ray"], ["edgesBtn", "Edges"], ["spaces", "Spaces"], ["showAll", "Show all"], ["shot", "Save a PNG picture"], ["dwgBtn", "Drawings (DWG)"], ...({ site: [["windBtn", "Wind tunnel"]], construct: [["logisticsWorkspace", "4D logistics"]], document: [["renderWorkspace", "Live render"], ["presentBtn", "Present"]] }[document.body.dataset.stage] || [])].map(([id, t]) => `<button data-click="${id}">${t}</button>`).join("")}`;
    const r = e.currentTarget.getBoundingClientRect(); menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 580))}px`; menu.style.top = `${r.bottom + 4}px`; menu.hidden = false;
  };
  menu.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; menu.hidden = true;
    if (b.dataset.click) return $("#" + b.dataset.click).click();
    tabBtn(b.dataset.t).click(); const h = [...$(`.pane[data-pane="${b.dataset.t}"]`).querySelectorAll("h4.sec")].filter((x) => !x.hidden)[+b.dataset.i]; if (!h) return;
    if (h.classList.contains("folded")) h.click(); h.scrollIntoView({ block: "start", behavior: "smooth" }); };
  document.addEventListener("click", (e) => { if (!menu.hidden && !e.target.closest("#phaseMenu")) menu.hidden = true; });

  // ---------- import: one place for every file the app reads, and a plain word on what it does not ----------
  const IMPORTS = [
    ["IFC model", ".ifc", null, "file"], ["BIMja project", ".bimja.json, saved from here", null, "projectFile"],
    ["Drawings (DWG)", "linked under the model, kept in the Drawings list", null, "dwgBtn"], ["Site plan", ".dwg, .dxf as site lines", "site", "sitePlanFile"],
    ["Survey and terrain", ".csv, .xyz, .dxf, LandXML, .las, .laz, .ply, .e57", "site", "surveyFile"], ["Point cloud scan", ".e57, .las, .laz, .ply, .pts, .xyz", "coord", "scanFile"],
    ["Another IFC to federate", ".ifc beside the open model", "coord", "fedFile"], ["Issues (BCF)", ".bcf, .bcfzip", "coord", "bcfFile"],
    ["Schedule", "Primavera P6 or MS Project .xml", "4d", "schedFile"], ["PDF drawings", ".pdf sheets from other tools", "docs", "pdfFile"],
  ];
  let dlg = null;
  $("#importBtn").onclick = () => {
    if (!dlg) { dlg = document.createElement("dialog"); dlg.id = "importDlg"; dlg.setAttribute("aria-label", "Import");
      dlg.innerHTML = `<div class="help-head"><b>Import</b><button class="btn icon" data-x aria-label="Close">✕</button></div><h4>What the app reads</h4><div class="imp">${IMPORTS.map(([t, d], i) => `<button data-i="${i}"><b>${t}</b><small>${d}</small></button>`).join("")}</div>
        <h4>Not read yet</h4><p class="note">FBX, DWFx, SAT, SKP, Fragments (.frag) and glTF / GLB cannot be opened here today. Export IFC or DWG from that tool and import that. Revit models come in through the BIMja Bridge add-in, under Coordinate.</p>`;
      document.body.append(dlg);
      dlg.onclick = (e) => { if (e.target.closest("[data-x]") || e.target === dlg) return dlg.close(); const b = e.target.closest("[data-i]"); if (!b) return; const [, , tab, id] = IMPORTS[+b.dataset.i]; dlg.close(); if (tab) tabBtn(tab).click(); $("#" + id).click(); }; }
    dlg.showModal();
  };

  // ---------- settings ----------
  let chatgpt = null; // the ChatGPT connection section loads the first time Settings opens
  const loadChatgpt = () => (chatgpt ||= import("./chatgpt-connect.js").then((m) => m.mountChatgptConnect($("#setChatgpt"), { link: window.__bimjaChatgptLink || m.DEFAULT_LINK }))).then((c) => c.retry()).catch((e) => { chatgpt = null; $("#setChatgpt").textContent = e.message; });
  const set = $("#settingsDlg"); $("#settingsBtn").onclick = $("#ctxKeyOpen").onclick = () => { set.showModal(); loadChatgpt(); }; $("#settingsClose").onclick = () => set.close();
  // A window chosen for ChatGPT (also after a reload) loads the section unseen, so that the bar on the view can say whether the tunnel reached OpenAI.
  const onlineWanted = () => { try { return sessionStorage.getItem("bimja.online.on") === "1"; } catch { return false; } }; // this tab was connected over the online link before a reload
  const chosenForChatgpt = () => { if ((window.__bimjaLink?.chosen || onlineWanted()) && !chatgpt) loadChatgpt(); }; addEventListener("bimja-link-chosen", chosenForChatgpt); chosenForChatgpt();
  set.addEventListener("click", (e) => { if (e.target === set) set.close(); });
  return { render };
}
