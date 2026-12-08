// Script Analyzer: reads a screenplay (PDF, Final Draft .fdx, Fountain / plain text) on your device —
// nothing is uploaded — and breaks it down: scenes, page eighths, characters, locations, runtime.
// Can send the scenes straight to a stripboard: your own schedule or a project server's.
import { db, collection, doc, getDoc, getDocs, query, where, runTransaction, serverTimestamp } from "../fb.js";
import { h, icon, modal, field, select, chips, busy, fail, toast, empty, rid, plural } from "../ui.js";
import { toolHead, download, csv, printNode, listSaved, newId } from "./tool-kit.js";
import { fmtPages } from "./schedule.js";

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";
let lastResult = null;   // keep the analysis while you move around the app

export function renderScript(view, ctx) {
  const body = h("div", { class: "sa-body" });
  view.append(toolHead("Script Analyzer", "PDF, Final Draft (.fdx) or Fountain. Your script stays on your device."), body);
  if (lastResult) show(lastResult); else drop();

  function drop(msg) {
    const input = h("input", { type: "file", accept: ".pdf,.fdx,.fountain,.txt,.spmd,application/pdf,text/plain", hidden: true });
    input.addEventListener("change", () => input.files[0] && run(input.files[0]));
    const zone = h("label", { class: "sa-drop" }, input,
      h("span", { class: "sa-drop-ic" }, icon("script")),
      h("b", {}, "Drop your script here"),
      h("span", { class: "dim" }, "or click to choose a file"),
      h("span", { class: "sa-formats" }, ["PDF", "Final Draft", "Fountain", "TXT"].map((f) => h("i", {}, f))),
      msg ? h("p", { class: "sa-err" }, msg) : null);
    ["dragenter", "dragover"].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.add("on"); }));
    ["dragleave", "drop"].forEach((e) => zone.addEventListener(e, (ev) => { ev.preventDefault(); zone.classList.remove("on"); }));
    zone.addEventListener("drop", (ev) => { const f = ev.dataTransfer.files?.[0]; if (f) run(f); });
    body.replaceChildren(zone,
      h("div", { class: "sa-how" },
        h("div", {}, icon("lock"), h("span", {}, h("b", {}, "Private. "), "The file is read in your browser and never uploaded.")),
        h("div", {}, icon("clock"), h("span", {}, h("b", {}, "Eighths & runtime. "), "Every scene measured in 1/8 pages, about a minute of screen time per page.")),
        h("div", {}, icon("calendar"), h("span", {}, h("b", {}, "Straight to the stripboard. "), "Send all the scenes and cast to your project's schedule in one click."))));
  }

  async function run(file) {
    const prog = h("div", { class: "sa-loading" }, h("span", { class: "spin" }), h("span", {}, `Reading ${file.name}…`));
    body.replaceChildren(prog);
    try {
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      let lines;
      if (ext === "pdf" || file.type === "application/pdf") lines = await readPdf(file, (p, n) => { prog.lastChild.textContent = `Reading page ${p} of ${n}…`; });
      else if (ext === "fdx") lines = readFdx(await file.text());
      else lines = readFountain(await file.text());
      const res = analyze(lines, file.name.replace(/\.[^.]+$/, ""));
      if (!res.scenes.length) throw new Error("No scene headings found. Scenes need to start with INT. or EXT. — scanned (image) PDFs can't be read.");
      lastResult = res;
      if (ctx.alive()) show(res);
    } catch (e) {
      console.error(e);
      if (ctx.alive()) drop(e.message || "Couldn't read that file.");
    }
  }

  function show(r) {
    const ie = count(r.scenes, (s) => s.ie === "EXT" ? "EXT" : s.ie === "INT/EXT" ? "INT/EXT" : "INT", (s) => s.pages);
    const dn = count(r.scenes, (s) => s.dn, (s) => s.pages);
    const stat = (big, label, sub) => h("div", { class: "sa-stat" }, h("b", {}, big), h("span", {}, label), sub ? h("small", {}, sub) : null);
    const runtime = Math.max(1, Math.round(r.totalEighths / 8));
    const split = (title, map, colors) => {
      const total = Object.values(map).reduce((a, b) => a + b, 0) || 1;
      const keys = Object.keys(map).sort((a, b) => map[b] - map[a]);
      return h("div", { class: "sa-split" }, h("div", { class: "sa-split-h" }, title),
        h("div", { class: "sa-bar" }, keys.map((k) => h("i", { style: { width: `${(map[k] / total) * 100}%`, background: colors[k] || "#8e8e93" }, title: `${k} ${Math.round((map[k] / total) * 100)}%` }))),
        h("div", { class: "sa-bar-key" }, keys.map((k) => h("span", {}, h("i", { style: { background: colors[k] || "#8e8e93" } }), `${k} ${Math.round((map[k] / total) * 100)}%`))));
    };
    const tabs = chips(["Scenes", "Characters", "Locations"], ["Scenes"], { single: true, segmented: true });
    const panel = h("div", { class: "sa-panel" });
    let filter = null;
    const drawPanel = () => {
      const t = tabs.value()[0];
      if (t === "Scenes") panel.replaceChildren(scenesTable(r, filter, () => { filter = null; drawPanel(); }));
      else if (t === "Characters") panel.replaceChildren(charsList(r, (name) => { filter = name; tabs.el.querySelectorAll(".chip")[0].click(); }));
      else panel.replaceChildren(locList(r));
    };
    tabs.el.addEventListener("change", drawPanel);

    body.replaceChildren(
      h("div", { class: "sa-top" },
        h("div", { class: "sa-file" }, icon("script"), h("div", {}, h("b", {}, r.title), h("small", {}, `${r.source} · ${plural(r.pageCount, "page")}`))),
        h("div", { class: "tool-actions" },
          h("button", { class: "btn primary", onclick: () => sendModal(r) }, icon("calendar"), h("span", {}, "Send to stripboard")),
          h("button", { class: "btn", onclick: () => exportCsv(r) }, icon("download"), h("span", {}, "CSV")),
          h("button", { class: "btn", onclick: () => printNode(report(r)) }, icon("printer"), h("span", {}, "Print")),
          h("button", { class: "btn ghost", onclick: () => { lastResult = null; drop(); } }, icon("upload"), h("span", {}, "New script")))),
      h("div", { class: "sa-stats" },
        stat(fmtPages(r.totalEighths), "pages", `${r.totalEighths} eighths`),
        stat(`~${runtime}`, "minutes", "about a page a minute"),
        stat(r.scenes.length, "scenes", `avg ${fmtPages(Math.round(r.totalEighths / r.scenes.length))} pgs`),
        stat(r.chars.length, "speaking roles", r.chars[0] ? `lead: ${title(r.chars[0].name)}` : ""),
        stat(r.locs.length, "locations", r.locs[0] ? `most: ${title(r.locs[0].set)}` : "")),
      h("div", { class: "sa-splits" },
        split("Interior / exterior", ie, { INT: "#ffd60a", EXT: "#30d158", "INT/EXT": "#64d2ff" }),
        split("Day / night", dn, { DAY: "#ffd60a", NIGHT: "#0a84ff", DAWN: "#ff9f0a", DUSK: "#bf5af2" })),
      tabs.el, panel);
    drawPanel();
  }

  function scenesTable(r, only, clear) {
    const list = only ? r.scenes.filter((s) => s.chars.includes(only)) : r.scenes;
    const max = Math.max(...r.scenes.map((s) => s.pages));
    return h("div", {},
      only ? h("div", { class: "sa-filter" }, `Scenes with ${title(only)} · ${list.length}`, h("button", { class: "linkish", onclick: clear }, "Show all")) : null,
      h("div", { class: "sa-table" },
        h("div", { class: "sa-tr sa-th" }, ["Sc", "", "Set", "D/N", "Pages", "Characters"].map((x) => h("span", {}, x))),
        list.map((s, i) => h("div", { class: "sa-tr", style: { "--i": Math.min(i, 30) } },
          h("span", { class: "sa-num" }, s.num),
          h("span", { class: `sa-ie ${stripCls(s)}` }, s.ie),
          h("span", { class: "sa-set" }, h("b", {}, s.set || s.heading), s.synopsis ? h("small", {}, s.synopsis) : null),
          h("span", { class: "sa-dn" }, s.dn),
          h("span", { class: "sa-pg" }, h("i", { style: { width: `${(s.pages / max) * 100}%` } }), fmtPages(s.pages)),
          h("span", { class: "sa-chars" }, s.chars.map(title).join(", "))))));
  }
  function charsList(r, pick) {
    const max = r.chars[0]?.speeches || 1;
    return h("div", { class: "sa-chars-list" }, r.chars.map((c, i) => h("button", { class: "sa-char", style: { "--i": Math.min(i, 30) }, onclick: () => pick(c.name), title: "Show their scenes" },
      h("span", { class: "sa-rank" }, i + 1),
      h("div", { class: "grow" },
        h("div", { class: "sa-char-h" }, h("b", {}, title(c.name)), h("small", {}, `${plural(c.scenes, "scene")} · ${plural(c.speeches, "line")} · ${c.words.toLocaleString()} words`)),
        h("div", { class: "sa-meter" }, h("i", { style: { width: `${(c.speeches / max) * 100}%` } }))),
      h("small", { class: "dim" }, `first in sc ${c.first}`))));
  }
  function locList(r) {
    const max = r.locs[0]?.eighths || 1;
    return h("div", { class: "sa-chars-list" }, r.locs.map((l, i) => h("div", { class: "sa-char", style: { "--i": Math.min(i, 30) } },
      h("span", { class: "sa-rank" }, i + 1),
      h("div", { class: "grow" },
        h("div", { class: "sa-char-h" }, h("b", {}, title(l.set)), h("small", {}, `${l.ie.join(" & ")} · ${plural(l.scenes, "scene")} · ${fmtPages(l.eighths)} pgs`)),
        h("div", { class: "sa-meter loc" }, h("i", { style: { width: `${(l.eighths / max) * 100}%` } }))))));
  }

  function exportCsv(r) {
    const rows = [["Scene", "I/E", "Set", "D/N", "Pages", "Eighths", "Characters", "Synopsis"],
      ...r.scenes.map((s) => [s.num, s.ie, s.set, s.dn, fmtPages(s.pages), s.pages, s.chars.map(title).join(", "), s.synopsis])];
    download(`${r.title} - breakdown.csv`, csv(rows), "text/csv");
  }

  // ── send scenes + cast to a project server's stripboard ──
  async function sendModal(r) {
    const body = h("div", { class: "stack" }, h("div", { class: "dim" }, "Finding schedules…"));
    let servers = [], mine = [];
    const where2 = chips(["Board", "Boneyard"], ["Board"], { single: true, segmented: true });
    const replace = h("input", { type: "checkbox" });
    let sel = null;
    const go = h("button", { class: "btn primary", disabled: true, onclick: async () => {
      busy(go, true, "Sending…");
      try {
        const [k, id0] = sel.value.split(":");
        const list = where2.value()[0] === "Boneyard" ? "boneyard" : "board";
        if (k !== "s") {                                       // one of your own schedules (or a new one)
          const id = k === "new" ? newId() : id0;
          const ref = doc(db, "users", ctx.uid, "tools", id);
          const n = await toStripboard(ref, r, list, replace.checked, k === "new" ? { kind: "schedule", title: (r.title || "Script").slice(0, 120), updatedAt: serverTimestamp() } : null);
          m.close(); toast(`${plural(n, "scene")} added to the schedule`);
          location.hash = `#/tools/schedule/${id}`;
          return;
        }
        const n = await toStripboard(doc(db, "servers", id0, "schedule", "main"), r, list, replace.checked);
        m.close(); toast(`${plural(n, "scene")} added to the stripboard`);
        const chans = await getDocs(query(collection(db, "servers", id0, "channels"), where("name", "==", "scheduling"))).catch(() => null);
        location.hash = `#/s/${id0}${chans?.docs[0] ? "/" + chans.docs[0].id : ""}`;
      } catch (e) {
        busy(go, false);
        fail(e.code === "permission-denied" ? new Error("Only the server owner and people with schedule edit access can change the stripboard.") : e);
      }
    } }, "Send");
    const m = modal({ title: "Send to stripboard", body, actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
    try {
      const [snap, own] = await Promise.all([getDocs(query(collection(db, "servers"), where("members", "array-contains", ctx.uid))), listSaved("schedule").catch(() => [])]);
      mine = own;
      const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      for (const s of all) {
        if (s.ownerId === ctx.uid) { servers.push(s); continue; }
        try { if (((await getDoc(doc(db, "servers", s.id, "schedule", "main"))).data()?.editors || []).includes(ctx.uid)) servers.push(s); } catch {}
      }
    } catch (e) { body.replaceChildren(h("p", { class: "sa-err" }, e.message)); return; }
    servers.sort((a, b) => (b.projectId ? 1 : 0) - (a.projectId ? 1 : 0));
    const opts = [["new:", "New schedule (only you)"], ...mine.map((x) => ["p:" + x.id, `${x.title || "Untitled"} (my schedule)`]), ...servers.map((x) => ["s:" + x.id, `${x.name} (server, shared)`])];
    sel = select(opts, servers[0] ? "s:" + servers[0].id : opts[0][0]);
    body.replaceChildren(
      h("p", { class: "muted" }, `${plural(r.scenes.length, "scene")} and ${plural(r.chars.length, "character")} will be added. Characters become the cast list, numbered by size of role.`),
      field("Send to", sel),
      field("Put scenes on", where2.el),
      h("label", { class: "check" }, replace, h("span", {}, h("b", {}, "Replace what's there"), " — clears the current strips first.")));
    go.disabled = false;
  }
}

async function toStripboard(ref, r, list, replace, extra = null) {
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists() ? snap.data() : { board: [], boneyard: [], cast: [], startDate: "", skipWeekends: true };
    d.board = replace ? [] : (d.board || []);
    d.boneyard = replace ? [] : (d.boneyard || []);
    d.cast = d.cast || [];
    // cast: match by character name, otherwise add — leads get the lowest numbers
    const byName = new Map(d.cast.map((c) => [c.character.toUpperCase(), c]));
    let next = Math.max(0, ...d.cast.map((c) => c.num || 0)) + 1;
    const order = [...r.chars].sort((a, b) => b.scenes - a.scenes || b.speeches - a.speeches);
    for (const c of order) if (!byName.has(c.name)) { const nc = { id: rid(6), num: next++, character: c.name, actor: "" }; d.cast.push(nc); byName.set(c.name, nc); }
    const strips = r.scenes.map((s) => ({
      id: rid(8), type: "scene", scene: String(s.num), ie: s.ie, dn: s.dn, set: s.set || s.heading, synopsis: s.synopsis || "",
      pages: s.pages, scriptDay: "", location: "", cast: s.chars.map((n) => byName.get(n)?.id).filter(Boolean), el: {}, notes: "",
    }));
    d[list] = [...d[list], ...strips];
    if (snap.exists()) tx.update(ref, { board: d.board, boneyard: d.boneyard, cast: d.cast });
    else tx.set(ref, { ...d, ...(extra || {}) });
    return strips.length;
  });
}

// ── reading files → [{ t: type, text, pos }]  (pos = page position, 1.0 = one page) ──
async function readPdf(file, onPage) {
  let lib;
  try { lib = await import(PDFJS); }
  catch { throw new Error("Couldn't load the PDF reader. Check your connection, or export your script as .fdx or .fountain."); }
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const raw = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onPage?.(p, pdf.numPages);
    const page = await pdf.getPage(p);
    const vh = page.getViewport({ scale: 1 }).height;
    const tc = await page.getTextContent();
    const rows = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 2) * 2;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x: it.transform[4], w: it.width || 0, s: it.str });
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([y, items]) => {
      items.sort((a, b) => a.x - b.x);
      let text = "", end = null;
      for (const it of items) {
        if (end != null && it.x - end > 1.5 && !text.endsWith(" ") && !it.s.startsWith(" ")) text += " ";
        text += it.s; end = it.x + it.w;
      }
      // body area: 1" margins on a letter page
      const pos = (p - 1) + Math.max(0, Math.min(1, (vh - 72 - y) / (vh - 144)));
      raw.push({ text: text.replace(/\s+/g, " ").trim(), x: items[0].x, pos, page: p });
    });
  }
  // left edge of action text = the most common x
  const xs = new Map();
  raw.forEach((l) => { const k = Math.round(l.x / 4) * 4; xs.set(k, (xs.get(k) || 0) + 1); });
  const base = [...xs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 108;
  const out = [];
  let inSpeech = false;
  for (const l of raw) {
    const t = l.text, dx = l.x - base;
    if (/^\d+\.?$/.test(t) || /^\(?(MORE|CONTINUED)\)?:?$/i.test(t) || /^CONTINUED:?(\s*\(\d+\))?$/i.test(t)) continue;
    const bare = stripSceneNums(t);
    if (dx < 40 && SLUG.test(bare)) { out.push({ t: "scene", text: bare, num: sceneNum(t), pos: l.pos }); inSpeech = false; continue; }
    if (dx >= 120 && dx < 260 && isCue(t)) { out.push({ t: "character", text: t, pos: l.pos }); inSpeech = true; continue; }
    if (dx >= 230 || (/TO:$/.test(t) && isUpper(t))) { out.push({ t: "transition", text: t, pos: l.pos }); inSpeech = false; continue; }
    if (inSpeech && dx >= 40) { out.push({ t: t.startsWith("(") ? "paren" : "dialogue", text: t, pos: l.pos }); continue; }
    inSpeech = false;
    out.push({ t: "action", text: t, pos: l.pos });
  }
  out.pageCount = pdf.numPages;
  out.source = "PDF";
  return out;
}

function readFdx(xml) {
  const dom = new DOMParser().parseFromString(xml, "application/xml");
  if (dom.querySelector("parsererror")) throw new Error("That .fdx file couldn't be read.");
  const paras = [...dom.querySelectorAll("Content > Paragraph")];
  const map = { "Scene Heading": "scene", Character: "character", Dialogue: "dialogue", Parenthetical: "paren", Action: "action", Transition: "transition", Shot: "action", General: "action" };
  const out = []; let lines = 0;
  for (const p of paras) {
    const t = map[p.getAttribute("Type")] || "action";
    const text = [...p.querySelectorAll("Text")].map((x) => x.textContent).join("").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (t === "scene" || t === "action" || t === "transition") lines += 1;      // blank line before
    out.push({ t, text, num: t === "scene" ? (p.getAttribute("Number") || null) : null, pos: lines / LINES_PER_PAGE });
    lines += wrapLines(text, t);
  }
  out.pageCount = Math.max(1, Math.ceil(lines / LINES_PER_PAGE));
  out.source = "Final Draft";
  return out;
}

function readFountain(src) {
  src = src.replace(/\r\n?/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\[\[[\s\S]*?\]\]/g, "");
  // drop a Fountain title page (key: value block at the top)
  if (/^(Title|Credit|Author|Draft date|Contact)\s*:/im.test(src.split("\n\n")[0])) src = src.slice(src.indexOf("\n\n") + 2);
  const L = src.split("\n");
  const out = []; let lines = 0, inSpeech = false;
  for (let i = 0; i < L.length; i++) {
    const raw = L[i], t = raw.trim();
    const prevBlank = i === 0 || !L[i - 1].trim(), nextBlank = i === L.length - 1 || !L[i + 1].trim();
    if (!t) { inSpeech = false; lines += 1; continue; }
    if (/^(={3,}|#|=)/.test(t) || /^\d+\.?$/.test(t)) continue;                     // page breaks, sections, synopses
    let type = "action", text = t;
    if (prevBlank && (/^\.[A-Z0-9]/i.test(t) || SLUG.test(stripSceneNums(t)))) { type = "scene"; text = t.replace(/^\./, ""); }
    else if (/^>.*[^<]$/.test(t) || (prevBlank && nextBlank && /TO:$/.test(t) && isUpper(t))) { type = "transition"; text = t.replace(/^>\s*/, ""); }
    else if (prevBlank && !nextBlank && (t.startsWith("@") || isCue(t))) { type = "character"; text = t.replace(/^@/, ""); inSpeech = true; }
    else if (inSpeech) type = t.startsWith("(") ? "paren" : "dialogue";
    const num = type === "scene" ? (text.match(/#([\w.-]+)#\s*$/)?.[1] || sceneNum(text)) : null;
    if (type === "scene") text = stripSceneNums(text.replace(/#[\w.-]+#\s*$/, ""));
    out.push({ t: type, text, num, pos: lines / LINES_PER_PAGE });
    lines += wrapLines(text, type);
  }
  out.pageCount = Math.max(1, Math.ceil(lines / LINES_PER_PAGE));
  out.source = "Fountain";
  return out;
}

// ── analysis ──────────────────────────────────────────────────
const LINES_PER_PAGE = 55;
const SLUG = /^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|INT|EXT|EST)[.\s]/i;
const TIMES = { DAY: "DAY", MORNING: "DAY", AFTERNOON: "DAY", NOON: "DAY", "LATE AFTERNOON": "DAY", NIGHT: "NIGHT", EVENING: "NIGHT", "LATE NIGHT": "NIGHT", MIDNIGHT: "NIGHT", DAWN: "DAWN", SUNRISE: "DAWN", "EARLY MORNING": "DAWN", DUSK: "DUSK", SUNSET: "DUSK", TWILIGHT: "DUSK", "MAGIC HOUR": "DUSK", "GOLDEN HOUR": "DUSK" };
const CONT = /^(CONTINUOUS|LATER|MOMENTS LATER|SAME|SAME TIME|SIMULTANEOUS|CONT'?D|A MOMENT LATER|SECONDS LATER)$/i;
const isUpper = (t) => /[A-Z]/.test(t) && t === t.toUpperCase();
function isCue(t) {
  const name = cueName(t);
  return isUpper(t.replace(/\(.*?\)/g, "")) && name.length >= 1 && name.length <= 32 && !/[!?:;]$/.test(name) && !SLUG.test(name) && !/^(THE END|FADE|CUT|INTERCUT|SUPER|TITLE|BACK TO|END OF|MONTAGE|FLASHBACK|SERIES OF)/.test(name) && /[A-Z]/.test(name);
}
const cueName = (t) => t.replace(/\^$/, "").replace(/\((V\.?O\.?|O\.?S\.?|O\.?C\.?|CONT['’]?D|CONT|INTO PHONE|ON PHONE|PRE-?LAP|FILTERED|SUBTITLED|[^)]*)\)/gi, "").replace(/CONT['’]D/gi, "").replace(/\s+/g, " ").trim();
const stripSceneNums = (t) => t.replace(/^\s*[A-Z]?\d+[A-Z]?\.?\s+(?=(INT|EXT|I\/E|EST))/i, "").replace(/\s+[A-Z]?\d+[A-Z]?\.?\s*$/, "").trim();
const sceneNum = (t) => t.match(/^\s*([A-Z]?\d+[A-Z]?)\.?\s+(?=(INT|EXT|I\/E|EST))/i)?.[1] || null;
function wrapLines(text, t) {
  const width = t === "dialogue" ? 35 : t === "paren" ? 25 : t === "character" ? 40 : 61;
  return Math.max(1, Math.ceil(text.length / width));
}

function parseHeading(head, prevDn) {
  const m = head.match(/^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E|INT|EXT|EST)[.\s]+(.*)$/i);
  let ie = "INT", rest = head;
  if (m) {
    const k = m[1].toUpperCase().replace(/[\s.]/g, "");
    ie = k.includes("/") ? "INT/EXT" : k === "EXT" || k === "EST" ? "EXT" : "INT";
    rest = m[2];
  }
  const parts = rest.split(/\s+[-–—]+\s+/).map((x) => x.trim()).filter(Boolean);
  let dn = null;
  while (parts.length > 1) {
    const last = parts[parts.length - 1].toUpperCase().replace(/\(.*?\)/g, "").replace(/[().]/g, "").trim();
    if (TIMES[last]) { dn = dn || TIMES[last]; parts.pop(); }
    else if (CONT.test(last)) { dn = dn || prevDn; parts.pop(); }
    else if (/^(DAY|NIGHT)\s*\d+$/.test(last)) { parts.pop(); }
    else break;
  }
  return { ie, set: parts.join(" - ").replace(/\s+/g, " ").toUpperCase(), dn: dn || prevDn || "DAY" };
}

function analyze(lines, fileTitle) {
  const scenes = []; const chars = new Map();
  let cur = null, speaker = null, n = 0;
  const endPos = lines.length ? lines[lines.length - 1].pos + 0.02 : 0;
  for (const l of lines) {
    if (l.t === "scene") {
      const prev = scenes[scenes.length - 1];
      const hd = parseHeading(l.text, prev?.dn);
      cur = { num: l.num || String(++n), heading: l.text.toUpperCase(), ...hd, start: l.pos, chars: [], synopsis: "" };
      if (l.num) n = parseInt(l.num, 10) || n;
      scenes.push(cur); speaker = null; continue;
    }
    if (!cur) continue;    // title page / anything before the first scene
    if (l.t === "character") {
      const name = cueName(l.text).toUpperCase();
      if (!name) continue;
      speaker = name;
      if (!chars.has(name)) chars.set(name, { name, speeches: 0, words: 0, scenes: new Set(), first: cur.num });
      const c = chars.get(name); c.speeches++; c.scenes.add(cur.num);
      if (!cur.chars.includes(name)) cur.chars.push(name);
    } else if (l.t === "dialogue" && speaker) {
      chars.get(speaker).words += l.text.split(/\s+/).length;
    } else if (l.t === "action" && !cur.synopsis) {
      cur.synopsis = l.text.length > 90 ? l.text.slice(0, 87).replace(/\s+\S*$/, "") + "…" : l.text;
    }
  }
  scenes.forEach((s, i) => {
    const end = i + 1 < scenes.length ? scenes[i + 1].start : endPos;
    s.pages = Math.max(1, Math.round((end - s.start) * 8));
  });
  // a name that only appears once with 1-2 words is often a mis-read; keep everyone else
  const charList = [...chars.values()].map((c) => ({ ...c, scenes: c.scenes.size })).filter((c) => c.speeches > 0)
    .sort((a, b) => b.speeches - a.speeches || b.words - a.words);
  const locs = new Map();
  scenes.forEach((s) => {
    const k = s.set || s.heading;
    if (!locs.has(k)) locs.set(k, { set: k, scenes: 0, eighths: 0, ie: [] });
    const L = locs.get(k); L.scenes++; L.eighths += s.pages; if (!L.ie.includes(s.ie)) L.ie.push(s.ie);
  });
  return {
    title: fileTitle, source: lines.source || "Script", pageCount: lines.pageCount || Math.ceil(endPos),
    scenes, chars: charList, locs: [...locs.values()].sort((a, b) => b.eighths - a.eighths),
    totalEighths: scenes.reduce((a, s) => a + s.pages, 0),
  };
}

// ── helpers ───────────────────────────────────────────────────
function count(list, keyFn, wFn) { const m = {}; list.forEach((x) => { const k = keyFn(x); m[k] = (m[k] || 0) + wFn(x); }); return m; }
function title(s = "") { return s.toLowerCase().replace(/(^|[\s\-'/.(])([a-z])/g, (m, a, b) => a + b.toUpperCase()); }
function stripCls(s) {
  if (s.dn === "DAWN" || s.dn === "DUSK") return "s-dawn";
  return `s-${s.ie !== "INT" ? "ext" : "int"}-${s.dn === "NIGHT" ? "night" : "day"}`;
}
function report(r) {
  return h("article", { class: "pp sa-report" },
    h("header", { class: "pp-top sa-rep-top" },
      h("div", {}, h("div", { class: "pp-title" }, r.title), h("div", { class: "pp-company" }, "Script breakdown")),
      h("div", { class: "sa-rep-stats" },
        h("div", {}, h("b", {}, fmtPages(r.totalEighths)), " pages"), h("div", {}, h("b", {}, `~${Math.round(r.totalEighths / 8)}`), " min"),
        h("div", {}, h("b", {}, r.scenes.length), " scenes"), h("div", {}, h("b", {}, r.chars.length), " speaking roles"))),
    h("section", { class: "pp-sec" }, h("h4", {}, "Scenes"),
      h("table", { class: "pp-table" }, h("thead", {}, h("tr", {}, ["Sc", "I/E", "Set", "D/N", "Pages", "Characters"].map((x) => h("th", {}, x)))),
        h("tbody", {}, r.scenes.map((s) => h("tr", {}, h("td", { class: "b" }, s.num), h("td", {}, s.ie), h("td", {}, s.set), h("td", {}, s.dn), h("td", { class: "num" }, fmtPages(s.pages)), h("td", {}, s.chars.map(title).join(", "))))))),
    h("section", { class: "pp-sec" }, h("h4", {}, "Characters"),
      h("table", { class: "pp-table" }, h("thead", {}, h("tr", {}, ["#", "Character", "Scenes", "Lines", "Words", "First"].map((x) => h("th", {}, x)))),
        h("tbody", {}, r.chars.map((c, i) => h("tr", {}, h("td", { class: "b" }, i + 1), h("td", {}, title(c.name)), h("td", {}, c.scenes), h("td", {}, c.speeches), h("td", {}, c.words), h("td", {}, c.first)))))),
    h("section", { class: "pp-sec" }, h("h4", {}, "Locations"),
      h("table", { class: "pp-table" }, h("thead", {}, h("tr", {}, ["Set", "I/E", "Scenes", "Pages"].map((x) => h("th", {}, x)))),
        h("tbody", {}, r.locs.map((l) => h("tr", {}, h("td", {}, l.set), h("td", {}, l.ie.join(" & ")), h("td", {}, l.scenes), h("td", { class: "num" }, fmtPages(l.eighths))))))),
    h("footer", { class: "pp-foot" }, h("span", {}, "Page counts are estimates in eighths of a page."), h("span", { class: "pp-brand" }, "PROJECT", h("i", {}, "."))));
}

export const _test = { analyze, readFountain, readFdx, parseHeading };
