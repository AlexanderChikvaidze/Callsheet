// Production Tracker — a ShotGrid-style shot / asset / task tracker that runs entirely in your browser.
// Nothing goes to the server: projects autosave on this device (IndexedDB) and save/open as .treli files.
import { h, icon, toast, fail, modal, confirmBox, field, select, empty, plural, compressImage, pickFile, colorFor, initials } from "../ui.js";
import { state } from "../state.js";
import { toolHead, download, csv } from "./tool-kit.js";

// ── constants ─────────────────────────────────────────────────
const FORMAT = "treli", VERSION = 1;
const STATUS = [
  ["wtg", "Waiting", "#8e8e93"], ["rdy", "Ready", "#64d2ff"], ["ip", "In progress", "#ffd60a"], ["rev", "Pending review", "#ff9f0a"],
  ["fix", "Retake", "#ff453a"], ["apr", "Approved", "#30d158"], ["fin", "Final", "#0a84ff"], ["omt", "Omit", "#48484a"],
];
const ST = Object.fromEntries(STATUS.map(([k, l, c]) => [k, { k, l, c }]));
const DONE = new Set(["apr", "fin"]);
const DEFAULT_STEPS = { shot: ["Roto", "Track", "Layout", "Anim", "FX", "Lighting", "Comp"], asset: ["Model", "Texture", "Rig", "LookDev"] };
const ASSET_TYPES = ["Character", "Prop", "Environment", "Vehicle", "FX", "Matte painting"];
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const now = () => new Date().toISOString();
const me = () => state.profile?.name || "You";
const fmtDate = (iso) => iso ? new Date(iso + (iso.length === 10 ? "T12:00" : "")).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const overdue = (task) => task?.due && !DONE.has(task.status) && task.status !== "omt" && task.due < todayISO();

// ── local storage (IndexedDB: survives reloads, holds big thumbnails) ──
let dbp;
function idb() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open("project-tracker", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("projects", { keyPath: "project.id" }); r.result.createObjectStore("handles"); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function store(name, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction(name, mode); const out = fn(tx.objectStore(name)); tx.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); tx.onerror = () => rej(tx.error); });
}
const dbAll = () => store("projects", "readonly", (s) => s.getAll());
const dbGet = (id) => store("projects", "readonly", (s) => s.get(id));
const dbPut = (doc) => store("projects", "readwrite", (s) => s.put(doc));
const dbDel = (id) => store("projects", "readwrite", (s) => { s.delete(id); });
const handleGet = (id) => store("handles", "readonly", (s) => s.get(id)).catch(() => null);
const handleSet = (id, hd) => store("handles", "readwrite", (s) => s.put(hd, id)).catch(() => {});

// ── document model ────────────────────────────────────────────
function newDoc(name, code) {
  return {
    format: FORMAT, version: VERSION, kind: "tracker", savedAt: null,
    project: {
      id: uid(), name: name || "Untitled project", code: (code || "PRJ").toUpperCase().slice(0, 8), fps: 24, res: "3840x2160",
      created: now(), updated: now(), steps: structuredClone(DEFAULT_STEPS), people: [], sequences: [], shots: [], assets: [],
    },
  };
}
function validate(doc) {
  if (!doc || doc.format !== FORMAT || doc.kind !== "tracker" || !doc.project?.id) throw new Error("This isn't a PROJECT. tracker (.treli) file.");
  if (doc.version > VERSION) throw new Error("This .treli file was made with a newer version. Refresh the site and try again.");
  const p = doc.project;
  p.steps ||= structuredClone(DEFAULT_STEPS); p.people ||= []; p.sequences ||= []; p.shots ||= []; p.assets ||= [];
  for (const e of [...p.shots, ...p.assets]) { e.tasks ||= {}; e.versions ||= []; e.notes ||= []; e.status ||= "wtg"; }
  return doc;
}
const taskOf = (e, step) => (e.tasks[step] ||= { status: "wtg", who: "", due: "", bid: "" });
function progress(entities, steps) {
  let total = 0, done = 0;
  for (const e of entities) { if (e.status === "omt") continue; for (const s of steps) { const t = e.tasks[s]; if (t?.status === "omt") continue; total++; if (t && DONE.has(t.status)) done++; } }
  return total ? done / total : 0;
}

// ── .treli files ──────────────────────────────────────────────
const fileName = (p) => `${(p.code || p.name || "project").replace(/[^\w-]+/g, "_")}.treli`;
async function saveTreli(doc, { as = false } = {}) {
  doc.savedAt = now();
  const text = JSON.stringify(doc);
  if (window.showSaveFilePicker) {
    try {
      let hd = as ? null : await handleGet(doc.project.id);
      if (hd && (await hd.queryPermission?.({ mode: "readwrite" })) !== "granted") {
        if ((await hd.requestPermission?.({ mode: "readwrite" })) !== "granted") hd = null;
      }
      if (!hd) hd = await window.showSaveFilePicker({ suggestedName: fileName(doc.project), types: [{ description: "PROJECT. tracker", accept: { "application/json": [".treli"] } }] });
      const w = await hd.createWritable(); await w.write(text); await w.close();
      await handleSet(doc.project.id, hd);
      return hd.name;
    } catch (e) { if (e.name === "AbortError") return null; console.warn("file picker failed, downloading instead", e); }
  }
  download(fileName(doc.project), text, "application/json");
  return fileName(doc.project);
}
async function readTreli(file) {
  if (!/\.treli$|\.json$/i.test(file.name)) throw new Error("Pick a .treli file.");
  let doc;
  try { doc = JSON.parse(await file.text()); } catch { throw new Error("This file is damaged or isn't a .treli file."); }
  return validate(doc);
}
async function importDoc(doc) {
  const local = await dbGet(doc.project.id);
  if (local && local.project.updated > doc.project.updated) {
    const keep = await confirmBox(`Your copy of “${local.project.name}” on this device has newer changes than this file. Replace it with the file?`, "Use the file", false);
    if (!keep) return local.project.id;
  }
  await dbPut(doc);
  return doc.project.id;
}

// ═════════════════════════════════════════════════════════════
export async function renderTracker(view, ctx, args = []) {
  view.classList.add("tk-view");
  if ("launchQueue" in window) launchQueue.setConsumer(async (p) => {           // opened by double-clicking a .treli (installed app)
    for (const fh of p.files || []) { try { const id = await importDoc(await readTreli(await fh.getFile())); await handleSet(id, fh); location.hash = `#/tools/tracker/${id}`; } catch (e) { fail(e); } }
  });
  if (args[0]) return projectView(view, ctx, args[0]);
  return homeView(view, ctx);
}

// ── home: local projects + open/new ───────────────────────────
async function homeView(view, ctx) {
  const openBtn = h("button", { class: "btn", onclick: openFile }, icon("file"), h("span", {}, "Open .treli"));
  const newBtn = h("button", { class: "btn primary", onclick: newProject }, icon("plus"), h("span", {}, "New project"));
  const list = h("div", { class: "tk-list" });
  const drop = h("div", { class: "tk-intro" },
    h("div", { class: "tk-intro-ic" }, icon("film")),
    h("div", {}, h("b", {}, "Shots, assets and tasks, like ShotGrid, on your own computer."),
      h("p", {}, "Projects save automatically on this device and never go online. Use ", h("b", {}, "Save .treli"), " to keep a file you can back up, send to your team, or open anywhere. Drop a .treli file here to open it.")));
  view.append(toolHead("Production Tracker", null, openBtn, newBtn), drop, list);
  view.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("hot"); });
  view.addEventListener("dragleave", () => drop.classList.remove("hot"));
  view.addEventListener("drop", async (e) => { e.preventDefault(); drop.classList.remove("hot"); const f = e.dataTransfer.files[0]; if (f) openFrom(f); });
  draw();

  async function draw() {
    let all = [];
    try { all = (await dbAll()).sort((a, b) => b.project.updated.localeCompare(a.project.updated)); } catch (e) { list.replaceChildren(empty("Local storage is blocked", "Your browser isn't letting this site save files on this device (private mode?). You can still open and save .treli files.")); return; }
    if (!ctx.alive()) return;
    if (!all.length) { list.replaceChildren(empty("No projects yet", "Start a project, then add your sequences, shots and assets.", newBtn.cloneNode(true))); list.querySelector(".btn").onclick = newProject; return; }
    list.replaceChildren(...all.map((d, i) => {
      const p = d.project, pr = progress(p.shots, p.steps.shot) * .7 + progress(p.assets, p.steps.asset) * .3;
      const more = h("button", { class: "icon-btn", title: "More", onclick: (e) => { e.preventDefault(); e.stopPropagation(); itemMenu(d); } }, icon("dots"));
      return h("a", { class: "tk-item", href: `#/tools/tracker/${p.id}`, style: { "--i": i } },
        h("span", { class: "tk-badge", style: { background: colorFor(p.id) } }, (p.code || "P").slice(0, 3)),
        h("div", { class: "grow" }, h("b", {}, p.name), h("div", { class: "dim small" }, `${plural(p.shots.length, "shot")} · ${plural(p.assets.length, "asset")} · edited ${new Date(p.updated).toLocaleDateString()}`),
          h("div", { class: "tk-bar" }, h("i", { style: { width: Math.round(pr * 100) + "%" } }))),
        h("span", { class: "tk-pct" }, Math.round(pr * 100) + "%"), more);
    }));
  }
  function itemMenu(d) {
    const m = modal({ title: d.project.name, body: h("div", { class: "menu" },
      h("button", { class: "menu-item", onclick: async () => { m.close(); const n = await saveTreli(d, { as: true }); if (n) toast(`Saved ${n}`); } }, icon("download"), "Save as .treli"),
      h("button", { class: "menu-item", onclick: async () => { m.close(); const c = structuredClone(d); c.project.id = uid(); c.project.name += " copy"; c.project.updated = now(); await dbPut(c); draw(); } }, icon("copy"), "Duplicate"),
      h("button", { class: "menu-item danger-t", onclick: async () => { m.close(); if (await confirmBox(`Delete “${d.project.name}” from this device? Save a .treli first if you want to keep it.`)) { await dbDel(d.project.id); draw(); } } }, icon("trash"), "Delete from this device")) });
  }
  async function openFile() { const f = await pickFile(".treli,application/json"); if (f) openFrom(f); }
  async function openFrom(f) { try { const id = await importDoc(await readTreli(f)); location.hash = `#/tools/tracker/${id}`; } catch (e) { fail(e); } }
  function newProject() {
    const name = h("input", { placeholder: "Night Shift", maxlength: 80 }), code = h("input", { placeholder: "NSH", maxlength: 8, style: { textTransform: "uppercase" } });
    const fps = select(["23.976", "24", "25", "29.97", "30", "48", "60"], "24"), res = select(["1920x1080", "2048x1080", "3840x2160", "4096x2160", "4608x2592 (Komodo 6K)", "6144x3240"], "3840x2160");
    name.oninput = () => { if (!code.dataset.touched) code.value = name.value.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 4).toUpperCase(); };
    code.oninput = () => (code.dataset.touched = 1);
    const go = h("button", { class: "btn primary", onclick: async () => {
      const d = newDoc(name.value.trim(), code.value.trim() || "PRJ"); d.project.fps = +fps.value; d.project.res = res.value.split(" ")[0];
      await dbPut(d); m.close(); location.hash = `#/tools/tracker/${d.project.id}`;
    } }, "Create");
    const m = modal({ title: "New project", body: h("div", { class: "stack" }, field("Project name", name), h("div", { class: "grid2" }, field("Code", code, "Used in shot names and file names"), field("Frame rate", fps)), field("Resolution", res)),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
  }
}

// ── one project ───────────────────────────────────────────────
async function projectView(view, ctx, id) {
  let doc;
  try { doc = await dbGet(id); } catch (e) { view.append(toolHead("Production Tracker"), empty("Couldn't open local storage", String(e.message || e))); return; }
  if (!ctx.alive()) return;
  if (!doc) { view.append(toolHead("Production Tracker"), empty("Project not on this device", "Open its .treli file to load it here.", h("a", { class: "btn", href: "#/tools/tracker" }, "All projects"))); return; }
  validate(doc);
  const P = doc.project;
  let tab = sessionStorage.getItem("tk-tab-" + id) || "shots", filt = { seq: "", status: "", who: "", step: "", q: "" }, dirtyFile = false;

  // saving
  const saveState = h("span", { class: "tk-save" });
  let tmr;
  function changed(redraw = true) {
    P.updated = now(); dirtyFile = true;
    clearTimeout(tmr); saveState.textContent = "Saving…";
    tmr = setTimeout(async () => { try { await dbPut(doc); saveState.replaceChildren(icon("check"), "Saved on this device"); } catch (e) { saveState.textContent = "Couldn't save locally"; fail(e); } }, 400);
    if (redraw) draw();
  }
  saveState.replaceChildren(icon("check"), "Saved on this device");
  async function saveFile(as) { const n = await saveTreli(doc, { as }); if (n) { dirtyFile = false; await dbPut(doc); toast(`Saved ${n}`); } }
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveFile(e.shiftKey); } };
  document.addEventListener("keydown", onKey); ctx.track(() => document.removeEventListener("keydown", onKey));
  const beforeUnload = (e) => { if (dirtyFile) { /* local copy is safe; nothing to block */ } };
  addEventListener("beforeunload", beforeUnload); ctx.track(() => removeEventListener("beforeunload", beforeUnload));

  // header
  const title = h("h1", { class: "tk-title", contenteditable: "plaintext-only", spellcheck: "false", onblur: () => { const v = title.textContent.trim() || "Untitled project"; if (v !== P.name) { P.name = v; changed(false); } }, onkeydown: (e) => e.key === "Enter" && (e.preventDefault(), title.blur()) }, P.name);
  const saveBtn = h("button", { class: "btn primary", onclick: () => saveFile(false), title: "Ctrl/⌘ + S" }, icon("download"), h("span", {}, "Save .treli"));
  const moreBtn = h("button", { class: "icon-btn", title: "More", onclick: projectMenu }, icon("dots"));
  const head = h("header", { class: "view-head tool-head" },
    h("div", { class: "tool-title" }, h("a", { class: "tool-back", href: "#/tools/tracker" }, icon("back"), h("span", {}, "Projects")), title,
      h("p", { class: "tool-sub" }, h("span", { class: "tk-code" }, P.code), ` · ${P.fps} fps · ${P.res} · `, saveState)),
    h("div", { class: "tool-actions" }, saveBtn, moreBtn));
  const tabs = h("div", { class: "tk-tabs" });
  const bar = h("div", { class: "tk-toolbar" });
  const body = h("div", { class: "tk-body" });
  view.append(head, tabs, bar, body);

  function draw() {
    sessionStorage.setItem("tk-tab-" + id, tab);
    const T = [["overview", "Overview"], ["shots", `Shots · ${P.shots.length}`], ["assets", `Assets · ${P.assets.length}`], ["tasks", "Tasks"]];
    tabs.replaceChildren(...T.map(([k, l]) => h("button", { class: `tk-tab ${tab === k ? "on" : ""}`, onclick: () => { tab = k; draw(); } }, l)));
    if (tab === "overview") return drawOverview();
    if (tab === "tasks") return drawTasks();
    return drawTable(tab === "shots" ? "shot" : "asset");
  }

  // ── toolbar bits ──
  const search = () => { const s = h("input", { class: "tk-search", type: "search", placeholder: "Search", value: filt.q }); s.oninput = () => { filt.q = s.value; drawRows(); }; return s; };
  const fsel = (key, opts, label) => { const s = select([["", label], ...opts], filt[key], { class: "tk-filter" }); s.onchange = () => { filt[key] = s.value; draw(); }; return s; };
  const peopleOpts = () => P.people.map((p) => [p.id, p.name]);
  let drawRows = () => {};

  // ── shots / assets table ──
  function drawTable(kind) {
    const isShot = kind === "shot", steps = P.steps[kind], list = isShot ? P.shots : P.assets;
    bar.replaceChildren(
      h("button", { class: "btn primary sm", onclick: () => isShot ? addShots() : addAsset() }, icon("plus"), isShot ? "Add shots" : "Add asset"),
      isShot ? h("button", { class: "btn sm", onclick: addSequence }, icon("plus"), "Sequence") : null,
      isShot ? fsel("seq", P.sequences.map((s) => [s.id, s.code]), "All sequences") : fsel("seq", ASSET_TYPES.map((t) => [t, t]), "All types"),
      fsel("status", STATUS.map(([k, l]) => [k, l]), "Any status"), fsel("who", peopleOpts(), "Anyone"), search(),
      isShot ? h("button", { class: "btn ghost sm", onclick: importCsv, title: "Import a shot list (CSV)" }, icon("upload"), "CSV") : null);
    const table = h("div", { class: "tk-table", style: { "--steps": steps.length } });
    const headRow = h("div", { class: "tk-tr tk-th" }, h("span", { class: "c-thumb" }), h("span", { class: "c-name" }, isShot ? "Shot" : "Asset"),
      isShot ? [h("span", { class: "c-num" }, "Cut in"), h("span", { class: "c-num" }, "Cut out"), h("span", { class: "c-num" }, "Dur")] : h("span", { class: "c-type" }, "Type"),
      h("span", { class: "c-status" }, "Status"), steps.map((s) => h("span", { class: "c-step" }, s)));
    const rows = h("div", { class: "tk-rows" });
    table.append(headRow, rows);
    body.replaceChildren(list.length ? h("div", { class: "tk-scroll" }, table) : empty(isShot ? "No shots yet" : "No assets yet",
      isShot ? "Add a sequence, then add shots in bulk (SH010, SH020…), or import a shot list from your edit as CSV." : "Add characters, props and environments your shots need.",
      h("button", { class: "btn primary", onclick: () => isShot ? addShots() : addAsset() }, isShot ? "Add shots" : "Add asset")));
    drawRows = () => {
      const q = filt.q.trim().toLowerCase();
      const vis = list.filter((e) => (!filt.status || e.status === filt.status) && (!filt.seq || (isShot ? e.seq === filt.seq : e.type === filt.seq))
        && (!filt.who || steps.some((s) => e.tasks[s]?.who === filt.who)) && (!q || `${e.code || e.name} ${e.desc || ""} ${(e.tags || []).join(" ")}`.toLowerCase().includes(q)));
      const out = [];
      if (isShot) {
        const seqs = [...P.sequences, { id: "", code: "No sequence" }];
        for (const sq of seqs) {
          const sh = vis.filter((e) => (e.seq || "") === sq.id).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
          if (!sh.length) continue;
          const pr = progress(sh, steps);
          out.push(h("div", { class: "tk-tr tk-group" }, h("b", {}, sq.code), sq.name ? h("span", { class: "dim" }, sq.name) : null, h("span", { class: "dim" }, plural(sh.length, "shot")),
            h("span", { class: "tk-bar sm" }, h("i", { style: { width: pr * 100 + "%" } })), h("span", { class: "dim" }, Math.round(pr * 100) + "%")));
          sh.forEach((e) => out.push(row(e)));
        }
      } else vis.sort((a, b) => a.name.localeCompare(b.name)).forEach((e) => out.push(row(e)));
      rows.replaceChildren(...(out.length ? out : [h("div", { class: "tk-none dim" }, "Nothing matches these filters.")]));
    };
    function row(e) {
      const dur = e.cutOut && e.cutIn ? e.cutOut - e.cutIn + 1 : "";
      return h("div", { class: `tk-tr ${e.status === "omt" ? "omit" : ""}`, onclick: (ev) => { if (!ev.target.closest(".pill")) openEntity(kind, e); } },
        h("span", { class: "c-thumb" }, e.thumb ? h("img", { src: e.thumb, alt: "" }) : h("i", {}, icon(isShot ? "film" : "file"))),
        h("span", { class: "c-name" }, h("b", {}, isShot ? e.code : e.name), e.desc ? h("small", {}, e.desc) : null),
        isShot ? [h("span", { class: "c-num" }, e.cutIn ?? ""), h("span", { class: "c-num" }, e.cutOut ?? ""), h("span", { class: "c-num" }, dur)] : h("span", { class: "c-type dim" }, e.type || ""),
        h("span", { class: "c-status" }, pill(e.status, (v) => { e.status = v; changed(); })),
        steps.map((s) => { const t = e.tasks[s]; return h("span", { class: "c-step" }, taskPill(e, s, t)); }));
    }
    drawRows();
  }

  // status pill with a quick picker
  function pill(status, onPick, extra) {
    const s = ST[status] || ST.wtg;
    return h("button", { class: "pill", style: { "--c": s.c }, title: s.l, onclick: (ev) => { ev.stopPropagation(); statusPicker(ev.currentTarget, status, onPick); } }, h("i"), s.k.toUpperCase(), extra || null);
  }
  function taskPill(e, step, t) {
    if (!t) return h("button", { class: "pill empty", title: `Add ${step} task`, onclick: (ev) => { ev.stopPropagation(); taskEditor(e, step); } }, "+");
    const who = P.people.find((p) => p.id === t.who);
    const b = h("button", { class: `pill ${overdue(t) ? "late" : ""}`, style: { "--c": ST[t.status].c }, title: `${step} · ${ST[t.status].l}${who ? " · " + who.name : ""}${t.due ? " · due " + fmtDate(t.due) : ""}`, onclick: (ev) => { ev.stopPropagation(); taskEditor(e, step); } },
      h("i"), t.status.toUpperCase(), who ? h("span", { class: "who", style: { background: who.color } }, initials(who.name)) : null);
    return b;
  }
  function statusPicker(anchor, cur, onPick) {
    document.querySelector(".tk-pop")?.remove();
    const r = anchor.getBoundingClientRect();
    const pop = h("div", { class: "tk-pop", style: { left: Math.min(innerWidth - 220, r.left) + "px", top: Math.min(innerHeight - 330, r.bottom + 6) + "px" } },
      STATUS.map(([k, l, c]) => h("button", { class: cur === k ? "on" : "", onclick: () => { pop.remove(); onPick(k); } }, h("i", { style: { background: c } }), h("b", {}, k.toUpperCase()), l)));
    document.body.append(pop);
    setTimeout(() => document.addEventListener("pointerdown", function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener("pointerdown", off); } }), 0);
  }
  function taskEditor(e, step) {
    const t = taskOf(e, step);
    const st = select(STATUS.map(([k, l]) => [k, `${k.toUpperCase()} — ${l}`]), t.status);
    const who = select([["", "Unassigned"], ...peopleOpts(), ["__new", "+ Add a person…"]], t.who);
    const due = h("input", { type: "date", value: t.due || "" }), bid = h("input", { type: "number", min: 0, step: .5, value: t.bid || "", placeholder: "0" });
    who.onchange = async () => { if (who.value === "__new") { const p = await addPerson(); if (p) { who.append(h("option", { value: p.id }, p.name)); who.value = p.id; } else who.value = t.who; } };
    const m = modal({ title: `${e.code || e.name} · ${step}`, body: h("div", { class: "stack" }, field("Status", st), field("Assigned to", who), h("div", { class: "grid2" }, field("Due", due), field("Bid (days)", bid))),
      actions: [h("button", { class: "btn ghost danger-t", onclick: () => { delete e.tasks[step]; m.close(); changed(); } }, "Remove task"), h("button", { class: "btn primary", onclick: () => {
        Object.assign(t, { status: st.value, who: who.value === "__new" ? "" : who.value, due: due.value, bid: bid.value ? +bid.value : "" }); m.close(); changed();
      } }, "Save")] });
  }

  // ── entity details (drawer) ──
  function openEntity(kind, e) {
    const isShot = kind === "shot", steps = P.steps[kind];
    const thumb = h("button", { class: "tk-thumb", title: "Set thumbnail", onclick: async () => { const f = await pickFile("image/*"); if (!f) return; e.thumb = await toThumb(f); thumb.replaceChildren(h("img", { src: e.thumb })); changed(); } },
      e.thumb ? h("img", { src: e.thumb }) : h("span", {}, icon("image"), "Add a frame"));
    const name = h("input", { value: isShot ? e.code : e.name, maxlength: 40 });
    const desc = h("textarea", { rows: 2, placeholder: isShot ? "What happens in the shot, what the VFX are" : "Description" }, e.desc || "");
    const seq = isShot ? select([["", "No sequence"], ...P.sequences.map((s) => [s.id, s.code])], e.seq || "") : select(ASSET_TYPES, e.type || ASSET_TYPES[0]);
    const cin = h("input", { type: "number", value: e.cutIn ?? "" }), cout = h("input", { type: "number", value: e.cutOut ?? "" });
    const tags = h("input", { value: (e.tags || []).join(", "), placeholder: "greenscreen, hero, night" });
    const save = () => {
      const n = name.value.trim(); if (n) isShot ? (e.code = n.toUpperCase()) : (e.name = n);
      e.desc = desc.value.trim(); if (isShot) { e.seq = seq.value; e.cutIn = cin.value === "" ? "" : +cin.value; e.cutOut = cout.value === "" ? "" : +cout.value; } else e.type = seq.value;
      e.tags = tags.value.split(",").map((x) => x.trim()).filter(Boolean); changed();
    };
    [name, desc, seq, cin, cout, tags].forEach((x) => x.addEventListener("change", save));
    const tasksBox = h("div", { class: "tk-tasks" });
    const drawTasks = () => tasksBox.replaceChildren(...steps.map((s) => { const t = e.tasks[s]; const who = P.people.find((p) => p.id === t?.who);
      return h("div", { class: "tk-task", onclick: () => { taskEditor(e, s); const iv = setInterval(() => { if (!document.querySelector(".modal .field select")) { clearInterval(iv); drawTasks(); } }, 300); } },
        h("b", {}, s), t ? h("span", { class: "pill", style: { "--c": ST[t.status].c } }, h("i"), t.status.toUpperCase()) : h("span", { class: "dim small" }, "No task"),
        h("span", { class: "dim small grow" }, who ? who.name : ""), t?.due ? h("span", { class: `small ${overdue(t) ? "late-t" : "dim"}` }, fmtDate(t.due)) : null); }));
    drawTasks();
    // versions
    const verBox = h("div", { class: "tk-vers" });
    const drawVers = () => verBox.replaceChildren(...(e.versions.length ? [...e.versions].reverse().map((v) => h("div", { class: "tk-ver" },
      v.thumb ? h("img", { src: v.thumb }) : h("i", {}, icon("film")),
      h("div", { class: "grow" }, h("b", {}, `${isShot ? e.code : e.name}_v${String(v.n).padStart(3, "0")}`, v.step ? h("span", { class: "dim" }, ` · ${v.step}`) : null),
        v.note ? h("div", { class: "small" }, v.note) : null, v.path ? h("div", { class: "dim small mono" }, v.path) : null, h("div", { class: "dim small" }, `${v.by} · ${new Date(v.at).toLocaleString()}`)),
      pill(v.status || "rev", (k) => { v.status = k; changed(false); drawVers(); }))) : [h("div", { class: "dim small" }, "No versions yet. Add one when you render a new take.")]));
    drawVers();
    const addVer = h("button", { class: "btn sm", onclick: async () => {
      const step = select(["", ...steps].map((s) => [s, s || "Any step"]), ""), note = h("textarea", { rows: 2, placeholder: "What changed?" }), path = h("input", { placeholder: "renders/SH010/comp/SH010_comp_v004.%04d.exr" });
      let vthumb = null; const tb = h("button", { class: "btn ghost sm", onclick: async () => { const f = await pickFile("image/*"); if (f) { vthumb = await toThumb(f); tb.replaceChildren(icon("check"), "Frame added"); } } }, icon("image"), "Add a frame");
      const mm = modal({ title: "New version", body: h("div", { class: "stack" }, field("Step", step), field("Notes", note), field("File path (optional)", path), tb),
        actions: [h("button", { class: "btn primary", onclick: () => { const n = (e.versions.at(-1)?.n || 0) + 1; e.versions.push({ id: uid(), n, step: step.value, note: note.value.trim(), path: path.value.trim(), thumb: vthumb, by: me(), at: now(), status: "rev" }); if (vthumb) { e.thumb = vthumb; thumb.replaceChildren(h("img", { src: vthumb })); } if (step.value) taskOf(e, step.value).status = "rev"; mm.close(); changed(); drawVers(); drawTasks(); } }, "Add version")] });
    } }, icon("plus"), "Version");
    // notes
    const noteIn = h("textarea", { rows: 2, placeholder: "Leave a note for the team…" });
    const noteBox = h("div", { class: "tk-notes" });
    const drawNotes = () => noteBox.replaceChildren(...[...e.notes].reverse().map((n) => h("div", { class: "tk-note" }, h("span", { class: "who", style: { background: colorFor(n.by) } }, initials(n.by)), h("div", {}, h("b", {}, n.by), h("span", { class: "dim small" }, " · " + new Date(n.at).toLocaleString()), h("p", {}, n.text)))));
    drawNotes();
    const post = h("button", { class: "btn sm primary", onclick: () => { const t = noteIn.value.trim(); if (!t) return; e.notes.push({ id: uid(), by: me(), at: now(), text: t }); noteIn.value = ""; drawNotes(); changed(false); } }, "Post");
    const del = h("button", { class: "btn ghost danger-t", onclick: async () => { if (await confirmBox(`Delete ${isShot ? e.code : e.name}?`)) { const L = isShot ? P.shots : P.assets; L.splice(L.indexOf(e), 1); m.close(); changed(); } } }, icon("trash"), "Delete");
    const m = modal({ title: isShot ? `Shot ${e.code}` : e.name, cls: "tk-drawer", body: h("div", { class: "tk-detail" },
      h("div", { class: "tk-dtop" }, thumb, h("div", { class: "stack grow" }, h("div", { class: "grid2" }, field(isShot ? "Shot" : "Name", name), field(isShot ? "Sequence" : "Type", seq)),
        h("div", { class: "tk-st" }, h("span", { class: "field-label" }, "Status"), pill(e.status, (k) => { e.status = k; changed(); m.el.querySelector(".tk-st .pill").replaceWith(pill(k, () => {})); })))),
      field("Description", desc),
      isShot ? h("div", { class: "grid3" }, field("Cut in", cin), field("Cut out", cout), field("Tags", tags)) : field("Tags", tags),
      h("h3", { class: "tk-h" }, "Tasks"), tasksBox,
      h("h3", { class: "tk-h" }, "Versions", addVer), verBox,
      h("h3", { class: "tk-h" }, "Notes"), h("div", { class: "tk-compose" }, noteIn, post), noteBox),
      actions: [del, h("button", { class: "btn primary", onclick: () => { save(); m.close(); } }, "Done")] });
  }

  // ── adders ──
  function addSequence(after) {
    const code = h("input", { placeholder: "SQ010", maxlength: 16, value: "SQ" + String((P.sequences.length + 1) * 10).padStart(3, "0") }), name = h("input", { placeholder: "Bodega" });
    const m = modal({ title: "New sequence", body: h("div", { class: "grid2" }, field("Code", code), field("Name", name)),
      actions: [h("button", { class: "btn primary", onclick: () => { const s = { id: uid(), code: code.value.trim().toUpperCase() || "SQ", name: name.value.trim() }; P.sequences.push(s); m.close(); changed(); typeof after === "function" && after(s); } }, "Add")] });
  }
  function addShots() {
    const seq = select([...P.sequences.map((s) => [s.id, `${s.code}${s.name ? " · " + s.name : ""}`]), ["__new", "+ New sequence…"]], P.sequences.at(-1)?.id || "__new");
    const prefix = h("input", { value: "SH" }), start = h("input", { type: "number", value: 10 }), step = h("input", { type: "number", value: 10 }), count = h("input", { type: "number", value: 10, min: 1, max: 500 }), pad = select(["3", "4"], "3");
    const first = h("input", { type: "number", value: 1001 }), len = h("input", { type: "number", value: 96 }), handles = h("input", { type: "number", value: 8 });
    const tasksFor = h("div", { class: "chips" }); const on = new Set(P.steps.shot.filter((s) => ["Comp"].includes(s)));
    const drawChips = () => tasksFor.replaceChildren(...P.steps.shot.map((s) => h("button", { type: "button", class: `chip ${on.has(s) ? "on" : ""}`, onclick: () => { on.has(s) ? on.delete(s) : on.add(s); drawChips(); } }, s))); drawChips();
    const preview = h("div", { class: "dim small" });
    const names = () => Array.from({ length: Math.min(500, +count.value || 0) }, (_, i) => (prefix.value.trim().toUpperCase() || "SH") + String((+start.value || 0) + i * (+step.value || 10)).padStart(+pad.value, "0"));
    const upd = () => { const n = names(); preview.textContent = n.length ? `${n[0]} → ${n.at(-1)} · ${plural(n.length, "shot")}` : ""; };
    [prefix, start, step, count, pad].forEach((x) => x.addEventListener("input", upd)); pad.onchange = upd; upd();
    const go = async () => {
      let sid = seq.value;
      if (sid === "__new") { await new Promise((r) => addSequence((s) => { sid = s.id; r(); })); if (sid === "__new") return; }
      const taken = new Set(P.shots.map((s) => s.code));
      for (const code of names()) if (!taken.has(code)) {
        const ci = (+first.value || 1001) + (+handles.value || 0), co = ci + (+len.value || 1) - 1;
        const e = { id: uid(), code, seq: sid, desc: "", cutIn: ci, cutOut: co, status: "wtg", thumb: null, tags: [], tasks: {}, versions: [], notes: [] };
        on.forEach((s) => taskOf(e, s)); P.shots.push(e);
      }
      m.close(); changed();
    };
    const m = modal({ title: "Add shots", body: h("div", { class: "stack" }, field("Sequence", seq),
      h("div", { class: "grid4" }, field("Prefix", prefix), field("Start at", start), field("Step", step), field("How many", count)),
      h("div", { class: "grid4" }, field("Digits", pad), field("First frame", first), field("Handles", handles), field("Length (frames)", len)),
      h("div", {}, h("span", { class: "field-label" }, "Create tasks for"), tasksFor), preview),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), h("button", { class: "btn primary", onclick: go }, "Add shots")] });
  }
  function addAsset() {
    const name = h("input", { placeholder: "Bodega counter" }), type = select(ASSET_TYPES, "Prop");
    const m = modal({ title: "New asset", body: h("div", { class: "grid2" }, field("Name", name), field("Type", type)),
      actions: [h("button", { class: "btn primary", onclick: () => { if (!name.value.trim()) return name.focus(); P.assets.push({ id: uid(), name: name.value.trim(), type: type.value, desc: "", status: "wtg", thumb: null, tags: [], tasks: {}, versions: [], notes: [] }); m.close(); changed(); } }, "Add")] });
  }
  function addPerson() {
    return new Promise((resolve) => {
      let done = false;
      const name = h("input", { placeholder: "Murdoc" }), role = h("input", { placeholder: "Compositor" });
      const m = modal({ title: "Add a person", body: h("div", { class: "grid2" }, field("Name", name), field("Role", role)),
        actions: [h("button", { class: "btn primary", onclick: () => { if (!name.value.trim()) return name.focus(); const p = { id: uid(), name: name.value.trim(), role: role.value.trim(), color: colorFor(name.value) }; P.people.push(p); done = true; m.close(); changed(false); resolve(p); } }, "Add")] });
      const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(null); } }); obs.observe(document.body, { childList: true });
    });
  }
  async function importCsv() {
    const f = await pickFile(".csv,text/csv"); if (!f) return;
    const rows = (await f.text()).split(/\r?\n/).filter(Boolean).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
    if (!rows.length) return;
    const hd = rows[0].map((x) => x.toLowerCase());
    const col = (...names) => hd.findIndex((x) => names.some((n) => x.includes(n)));
    const iCode = col("shot", "code", "name"), iDesc = col("desc", "note", "action"), iIn = col("cut in", "in"), iOut = col("cut out", "out"), iSeq = col("seq");
    if (iCode < 0) return toast("Couldn't find a Shot column in that CSV", "err");
    let added = 0; const taken = new Set(P.shots.map((s) => s.code));
    for (const r of rows.slice(1)) {
      const code = (r[iCode] || "").toUpperCase(); if (!code || taken.has(code)) continue;
      let sid = "";
      if (iSeq >= 0 && r[iSeq]) { let s = P.sequences.find((x) => x.code === r[iSeq].toUpperCase()); if (!s) { s = { id: uid(), code: r[iSeq].toUpperCase(), name: "" }; P.sequences.push(s); } sid = s.id; }
      P.shots.push({ id: uid(), code, seq: sid, desc: iDesc >= 0 ? r[iDesc] : "", cutIn: iIn >= 0 && r[iIn] !== "" ? +r[iIn] : "", cutOut: iOut >= 0 && r[iOut] !== "" ? +r[iOut] : "", status: "wtg", thumb: null, tags: [], tasks: {}, versions: [], notes: [] });
      taken.add(code); added++;
    }
    changed(); toast(`${plural(added, "shot")} imported`);
  }

  // ── tasks list ──
  function drawTasks() {
    const all = [];
    for (const [kind, L] of [["shot", P.shots], ["asset", P.assets]]) for (const e of L) for (const s of P.steps[kind]) { const t = e.tasks[s]; if (t) all.push({ kind, e, step: s, t }); }
    bar.replaceChildren(fsel("who", [["__none", "Unassigned"], ...peopleOpts()], "Everyone"), fsel("status", STATUS.map(([k, l]) => [k, l]), "Any status"),
      fsel("step", [...new Set([...P.steps.shot, ...P.steps.asset])].map((s) => [s, s]), "Any step"), search(),
      h("button", { class: "btn sm", onclick: async () => { await addPerson(); draw(); } }, icon("plus"), "Person"));
    const list = h("div", { class: "tk-tlist" });
    body.replaceChildren(all.length ? list : empty("No tasks yet", "Click the + in a step column on the Shots or Assets tab to create a task."));
    drawRows = () => {
      const q = filt.q.trim().toLowerCase();
      const vis = all.filter(({ e, step, t }) => (!filt.who || (filt.who === "__none" ? !t.who : t.who === filt.who)) && (!filt.status || t.status === filt.status) && (!filt.step || step === filt.step) && (!q || `${e.code || e.name} ${step}`.toLowerCase().includes(q)))
        .sort((a, b) => (overdue(b.t) - overdue(a.t)) || (a.t.due || "9999").localeCompare(b.t.due || "9999") || (a.e.code || a.e.name).localeCompare(b.e.code || b.e.name, undefined, { numeric: true }));
      list.replaceChildren(...(vis.length ? vis.map(({ kind, e, step, t }) => { const who = P.people.find((p) => p.id === t.who);
        return h("div", { class: "tk-trow", onclick: (ev) => { if (!ev.target.closest(".pill")) taskEditor(e, step); } },
          h("span", { class: "c-thumb" }, e.thumb ? h("img", { src: e.thumb }) : h("i", {}, icon(kind === "shot" ? "film" : "file"))),
          h("div", { class: "grow" }, h("b", {}, `${e.code || e.name} · ${step}`), h("div", { class: "dim small" }, kind === "shot" ? (P.sequences.find((s) => s.id === e.seq)?.code || "") + (e.desc ? " · " + e.desc : "") : e.type)),
          who ? h("span", { class: "tk-person" }, h("span", { class: "who", style: { background: who.color } }, initials(who.name)), who.name) : h("span", { class: "dim small" }, "Unassigned"),
          h("span", { class: `small tk-due ${overdue(t) ? "late-t" : "dim"}` }, t.due ? (overdue(t) ? "Late · " : "Due ") + fmtDate(t.due) : ""),
          pill(t.status, (k) => { t.status = k; changed(); }));
      }) : [h("div", { class: "tk-none dim" }, "Nothing matches these filters.")]));
    };
    drawRows();
  }

  // ── overview ──
  function drawOverview() {
    bar.replaceChildren();
    const tasks = []; for (const [kind, L] of [["shot", P.shots], ["asset", P.assets]]) for (const e of L) for (const s of P.steps[kind]) if (e.tasks[s]) tasks.push({ kind, e, step: s, t: e.tasks[s] });
    const live = tasks.filter((x) => x.t.status !== "omt");
    const done = live.filter((x) => DONE.has(x.t.status)).length, late = live.filter((x) => overdue(x.t)), retakes = live.filter((x) => x.t.status === "fix").length, review = live.filter((x) => x.t.status === "rev").length;
    const frames = P.shots.filter((s) => s.status !== "omt").reduce((a, s) => a + (s.cutOut && s.cutIn ? s.cutOut - s.cutIn + 1 : 0), 0);
    const card = (n, l, c) => h("div", { class: "tk-stat", style: c ? { "--c": c } : {} }, h("b", {}, n), h("span", {}, l));
    const stepBars = (kind) => P.steps[kind].map((s) => { const ts = (kind === "shot" ? P.shots : P.assets).map((e) => e.tasks[s]).filter(Boolean);
      return h("div", { class: "tk-srow" }, h("span", { class: "lbl" }, s), h("div", { class: "tk-stack" }, ts.length ? STATUS.map(([k, , c]) => { const n = ts.filter((t) => t.status === k).length; return n ? h("i", { style: { flex: n, background: c }, title: `${ST[k].l}: ${n}` }) : null; }) : h("em", {}, "no tasks")),
        h("span", { class: "dim small num" }, ts.length ? Math.round(ts.filter((t) => DONE.has(t.status)).length / ts.length * 100) + "%" : "")); });
    const people = P.people.map((p) => { const mine = live.filter((x) => x.t.who === p.id && !DONE.has(x.t.status)); return { p, n: mine.length, late: mine.filter((x) => overdue(x.t)).length }; }).sort((a, b) => b.n - a.n);
    const upcoming = live.filter((x) => x.t.due && !DONE.has(x.t.status)).sort((a, b) => a.t.due.localeCompare(b.t.due)).slice(0, 8);
    body.replaceChildren(h("div", { class: "tk-ov" },
      h("div", { class: "tk-stats" }, card(P.shots.length, plural(P.shots.length, "shot").replace(/^\d+ /, "")), card(P.assets.length, P.assets.length === 1 ? "asset" : "assets"), card(live.length ? Math.round(done / live.length * 100) + "%" : "—", "tasks approved", "#30d158"),
        card(review, "waiting for review", "#ff9f0a"), card(retakes, retakes === 1 ? "retake" : "retakes", "#ff453a"), card(late.length, "overdue", late.length ? "#ff453a" : null),
        card(frames ? `${frames}` : "—", frames ? `frames · ${(frames / P.fps).toFixed(1)}s` : "frames")),
      h("div", { class: "tk-cols" },
        h("section", { class: "tk-card" }, h("h3", {}, "Shot pipeline"), P.shots.length ? stepBars("shot") : h("p", { class: "dim small" }, "Add shots to see progress per step."),
          P.assets.length ? [h("h3", { style: { marginTop: "18px" } }, "Asset pipeline"), stepBars("asset")] : null,
          h("div", { class: "tk-legend" }, STATUS.map(([k, l, c]) => h("span", {}, h("i", { style: { background: c } }), l)))),
        h("section", { class: "tk-card" }, h("h3", {}, "Coming up"), upcoming.length ? upcoming.map(({ e, step, t }) => h("div", { class: "tk-up", onclick: () => taskEditor(e, step) }, h("b", {}, `${e.code || e.name}`), h("span", { class: "dim" }, step), h("span", { class: `grow small ${overdue(t) ? "late-t" : "dim"}`, style: { textAlign: "right" } }, (overdue(t) ? "Late · " : "") + fmtDate(t.due)), h("span", { class: "pill sm", style: { "--c": ST[t.status].c } }, h("i"), t.status.toUpperCase())))
          : h("p", { class: "dim small" }, "Give tasks due dates to see what's next."),
          h("h3", { style: { marginTop: "18px" } }, "Team"), people.length ? people.map(({ p, n, late: l }) => h("div", { class: "tk-up" }, h("span", { class: "who", style: { background: p.color } }, initials(p.name)), h("b", {}, p.name), h("span", { class: "dim small grow" }, p.role || ""), h("span", { class: "small" }, plural(n, "open task")), l ? h("span", { class: "small late-t" }, ` · ${l} late`) : null))
          : h("button", { class: "btn sm", onclick: async () => { await addPerson(); draw(); } }, icon("plus"), "Add your team")))));
  }

  // ── project menu ──
  function projectMenu() {
    const item = (ic, label, fn, cls = "") => h("button", { class: `menu-item ${cls}`, onclick: () => { m.close(); fn(); } }, icon(ic), label);
    const m = modal({ title: P.name, body: h("div", { class: "menu" },
      item("download", "Save as a new .treli file…", () => saveFile(true)),
      item("file", "Open another .treli…", async () => { const f = await pickFile(".treli,application/json"); if (!f) return; try { const nid = await importDoc(await readTreli(f)); location.hash = `#/tools/tracker/${nid}`; } catch (e) { fail(e); } }),
      item("copy", "Export shot list (CSV)", exportCsv),
      item("sliders", "Project settings, steps and team", settings),
      h("a", { class: "menu-item", href: "#/tools/tracker", onclick: () => m.close() }, icon("back"), "All projects")) });
  }
  function exportCsv() {
    const rows = [["Sequence", "Shot", "Description", "Cut in", "Cut out", "Duration", "Status", ...P.steps.shot.map((s) => `${s} status`), ...P.steps.shot.map((s) => `${s} artist`), "Tags", "Latest version"]];
    for (const e of P.shots) rows.push([P.sequences.find((s) => s.id === e.seq)?.code || "", e.code, e.desc || "", e.cutIn ?? "", e.cutOut ?? "", e.cutIn && e.cutOut ? e.cutOut - e.cutIn + 1 : "", e.status,
      ...P.steps.shot.map((s) => e.tasks[s]?.status || ""), ...P.steps.shot.map((s) => P.people.find((p) => p.id === e.tasks[s]?.who)?.name || ""), (e.tags || []).join("; "), e.versions.length ? "v" + String(e.versions.at(-1).n).padStart(3, "0") : ""]);
    download(`${P.code}_shotlist.csv`, csv(rows), "text/csv");
  }
  draw();

  function settings() {
    const name = h("input", { value: P.name }), code = h("input", { value: P.code, maxlength: 8 }), fps = h("input", { value: P.fps }), res = h("input", { value: P.res });
    const ss = h("textarea", { rows: 2 }, P.steps.shot.join(", ")), as = h("textarea", { rows: 2 }, P.steps.asset.join(", "));
    const ppl = h("div", { class: "tk-ppl" });
    const drawP = () => ppl.replaceChildren(...P.people.map((p) => h("div", { class: "tk-up" }, h("span", { class: "who", style: { background: p.color } }, initials(p.name)), h("b", {}, p.name), h("span", { class: "dim small grow" }, p.role || ""),
      h("button", { class: "icon-btn", title: "Remove", onclick: () => { P.people.splice(P.people.indexOf(p), 1); for (const e of [...P.shots, ...P.assets]) for (const t of Object.values(e.tasks)) if (t.who === p.id) t.who = ""; drawP(); changed(false); } }, icon("x")))),
      h("button", { class: "btn sm", onclick: async () => { await addPerson(); drawP(); } }, icon("plus"), "Add a person"));
    drawP();
    const m = modal({ title: "Project settings", body: h("div", { class: "stack" }, h("div", { class: "grid2" }, field("Name", name), field("Code", code)), h("div", { class: "grid2" }, field("Frame rate", fps), field("Resolution", res)),
      field("Shot steps", ss, "Comma separated, in pipeline order"), field("Asset steps", as), h("div", {}, h("span", { class: "field-label" }, "Team"), ppl)),
      actions: [h("button", { class: "btn primary", onclick: () => {
        P.name = name.value.trim() || P.name; P.code = (code.value.trim() || P.code).toUpperCase(); P.fps = +fps.value || P.fps; P.res = res.value.trim() || P.res;
        const parse = (t) => [...new Set(t.value.split(",").map((x) => x.trim()).filter(Boolean))];
        P.steps.shot = parse(ss).length ? parse(ss) : P.steps.shot; P.steps.asset = parse(as).length ? parse(as) : P.steps.asset;
        title.textContent = P.name; head.querySelector(".tk-code").textContent = P.code; m.close(); changed();
      } }, "Save")] });
  }
}

async function toThumb(file) {
  const { blob } = await compressImage(file, 480, .78);
  return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
}
