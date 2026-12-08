// Call Sheet maker: edit on the left, live paper preview on the right.
// Pulls a shoot day from a project server's stripboard (scenes, cast) plus crew positions, then sends it to the crew.
import { db, collection, doc, getDoc, getDocs, setDoc, query, where, onSnapshot, deleteDoc, serverTimestamp } from "../fb.js";
import { h, icon, modal, field, select, chips, busy, fail, toast, confirmBox, empty, errorBox, toDate, plural } from "../ui.js";
import { state, navigate } from "../state.js";
import { getUser, notify } from "../people.js";
import { toolHead, listSaved, loadSaved, saveTool, deleteSaved, autosaver, printNode, usesFahrenheit, newId, todayISO } from "./tool-kit.js";
import { sunTimes, localMidnight, fmtTime, deviceTZ, weatherFor, inForecastRange, weatherLabel, nearestHospitals, mapsLink, fmtDist } from "./tool-sky.js";
import { placePicker } from "./tool-place.js";
import { fmtPages, dayDate } from "./schedule.js";

const STATUS = ["", "SW", "W", "WF", "SWF", "H"];
const STATUS_HELP = "SW start work · W work · WF work finish · SWF start & finish · H hold";
const blank = () => ({
  title: "", company: "", date: todayISO(), dayNum: 1, dayTotal: 1,
  crewCall: "07:00", shootCall: "08:00", lunch: "13:00", wrap: "19:00",
  place: null, locationName: "", parking: "", locationNotes: "",
  hospital: { name: "", address: "", phone: "" },
  weather: null,
  scenes: [], cast: [], crew: [],
  notes: "", safety: "", walkies: "", advance: "",
  serverId: null, serverName: "",
});

// ── entry ─────────────────────────────────────────────────────
export async function renderCallsheet(view, ctx, args = []) {
  if (args[0] === "new") return createNew(args[1] || null);
  if (args[0]) return editor(view, ctx, args[0]);
  return listPage(view, ctx);
}

async function createNew(sid) {
  const id = newId();
  const data = blank();
  if (sid) data.serverId = sid;
  try { await saveTool(id, "callsheet", "Untitled call sheet", data); } catch (e) { fail(e); return; }
  if (sid) sessionStorage.setItem("cs-import", sid);
  if (location.hash.startsWith("#/tools/callsheet/new")) history.replaceState(null, "", "#/tools/callsheet");
  navigate(`/tools/callsheet/${id}`);
}

async function listPage(view, ctx) {
  const list = h("div", { class: "cs-list" }, h("div", { class: "dim" }, "Loading…"));
  view.append(
    toolHead("Call Sheet", "Make a call sheet, print it or send it to your crew.",
      h("button", { class: "btn primary", onclick: () => createNew(null) }, icon("plus"), h("span", {}, "New call sheet"))),
    list,
  );
  try {
    const items = await listSaved("callsheet");
    if (!ctx.alive()) return;
    list.replaceChildren(...(items.length ? items.map((x, i) => {
      const d = x.data || {};
      const date = d.date ? new Date(d.date + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : "No date";
      return h("a", { class: "cs-item", href: `#/tools/callsheet/${x.id}`, style: { "--i": i } },
        h("span", { class: "cs-item-ic" }, icon("clock")),
        h("div", { class: "grow" }, h("b", {}, d.title || "Untitled"), h("div", { class: "dim small" }, `${date} · Day ${d.dayNum || 1} of ${d.dayTotal || 1}${d.serverName ? " · " + d.serverName : ""}`)),
        icon("back", "chev"));
    }) : [empty("No call sheets yet", "Start one from scratch, or open a project server's #scheduling channel and make one from a shoot day.",
      h("button", { class: "btn primary", onclick: () => createNew(null) }, "New call sheet"))]));
  } catch (e) { list.replaceChildren(errorBox(e)); }
}

// ── editor ────────────────────────────────────────────────────
async function editor(view, ctx, id) {
  view.classList.add("cs-editor-view");
  const saved = await loadSaved(id).catch(() => null);
  if (!ctx.alive()) return;
  if (!saved) { view.append(toolHead("Call Sheet"), empty("Call sheet not found", "It may have been deleted.", h("a", { class: "btn", href: "#/tools/callsheet" }, "All call sheets"))); return; }
  const cs = Object.assign(blank(), saved.data || {});
  cs.hospital = Object.assign({ name: "", address: "", phone: "" }, cs.hospital || {});

  const status = h("span", { class: "save-state" }, "Saved");
  const saver = autosaver(() => saveTool(id, "callsheet", cs.title || "Untitled call sheet", cs), status);
  const changed = () => { saver.poke(); schedulePreview(); };

  const sendBtn = h("button", { class: "btn primary", onclick: sendModal }, icon("send"), h("span", {}, "Send to crew"));
  const head = toolHead(cs.title || "Call Sheet", null, status,
    h("button", { class: "btn", onclick: importModal }, icon("download"), h("span", {}, "Import day")),
    h("button", { class: "btn", onclick: () => printNode(paper(cs, { print: true })) }, icon("printer"), h("span", {}, "Print / PDF")),
    sendBtn,
    h("button", { class: "icon-btn", title: "More", onclick: moreMenu }, icon("dots")));
  const titleEl = head.querySelector("h1");

  const modeTabs = chips(["Edit", "Preview"], ["Edit"], { single: true, segmented: true });
  modeTabs.el.classList.add("cs-mode");
  modeTabs.el.addEventListener("change", () => view.classList.toggle("cs-show-preview", modeTabs.value()[0] === "Preview"));

  const form = h("div", { class: "cs-form" });
  const previewHost = h("div", { class: "cs-preview" });
  view.append(head, modeTabs.el, h("div", { class: "cs-layout" }, form, h("div", { class: "cs-preview-wrap" }, previewHost)));

  let previewQueued = false;
  function schedulePreview() {
    if (previewQueued) return; previewQueued = true;
    requestAnimationFrame(() => { previewQueued = false; previewHost.replaceChildren(paper(cs)); titleEl.textContent = cs.title || "Call Sheet"; });
  }

  // ── small form helpers ──
  const inp = (key, attrs = {}, obj = cs) => {
    const el = h(attrs.multiline ? "textarea" : "input", { ...attrs, multiline: null, value: obj[key] ?? "" });
    if (attrs.multiline) el.value = obj[key] ?? "";
    el.addEventListener("input", () => { obj[key] = attrs.type === "number" ? Math.max(0, +el.value || 0) : el.value; changed(); });
    return el;
  };
  const section = (title, ic, ...body) => h("section", { class: "cs-sec" }, h("h3", {}, icon(ic), title), ...body);
  const grid = (...kids) => h("div", { class: "cs-grid" }, ...kids);

  // ── location + weather ──
  const weatherBox = h("div", { class: "cs-wx" });
  const picker = placePicker({ value: cs.place, placeholder: "Search the address or neighborhood", onPick: (p) => {
    cs.place = p;
    if (!cs.locationName && p.name !== "Current location") { cs.locationName = p.name; locName.value = p.name; }
    changed(); refreshWeather(true);
  } });
  const locName = inp("locationName", { placeholder: "e.g. Rami's Bodega" });
  const dateIn = inp("date", { type: "date", class: "tool-date" });
  dateIn.addEventListener("change", () => refreshWeather(true));

  const hosp = (k, attrs) => {
    const el = h("input", { ...attrs, value: cs.hospital[k] || "" });
    el.addEventListener("input", () => { cs.hospital[k] = el.value; changed(); });
    return el;
  };
  const hospName = hosp("name", { placeholder: "Hospital name" });
  const hospAddr = hosp("address", { placeholder: "Address" });
  const hospPhone = hosp("phone", { placeholder: "Phone", type: "tel" });
  const findHosp = h("button", { class: "btn sm", onclick: findHospital }, icon("hospital"), "Find nearest");

  // ── tables ──
  const scenesEl = h("div", { class: "cs-table cs-scenes" });
  const castEl = h("div", { class: "cs-table cs-cast" });
  const crewEl = h("div", { class: "cs-table cs-crew" });

  form.append(
    section("Production", "slate",
      grid(field("Title", inp("title", { placeholder: "Night Shift", maxlength: 80 })), field("Production company", inp("company", { placeholder: "TRELIAZORI" }))),
      grid(field("Shoot date", dateIn), field("Day", h("div", { class: "cs-dayof" }, inp("dayNum", { type: "number", min: 1, max: 999 }), h("span", {}, "of"), inp("dayTotal", { type: "number", min: 1, max: 999 }))))),
    section("Times", "clock",
      h("div", { class: "cs-grid four" },
        field("Crew call", inp("crewCall", { type: "time" })), field("Shooting call", inp("shootCall", { type: "time" })),
        field("Lunch", inp("lunch", { type: "time" })), field("Est. wrap", inp("wrap", { type: "time" })))),
    section("Location", "pin",
      field("Address", picker.el, "Used for the weather, sunrise and sunset."),
      grid(field("Location name", locName), field("Parking / basecamp", inp("parking", { placeholder: "Street parking on Knickerbocker" }))),
      field("Location notes", inp("locationNotes", { multiline: true, rows: 2, placeholder: "Load in through the side door. Keep noise down after 10 PM." })),
      weatherBox),
    section("Nearest hospital", "hospital",
      grid(field("Name", hospName), field("Phone", hospPhone)),
      h("div", { class: "cs-row-end" }, field("Address", hospAddr), findHosp),
      h("div", { class: "cs-hosp-results" })),
    section("Scenes", "script", scenesEl),
    section("Cast", "users", h("p", { class: "dim small" }, STATUS_HELP), castEl),
    section("Crew", "crown", crewEl),
    section("Notes", "edit",
      field("Special instructions", inp("notes", { multiline: true, rows: 3, placeholder: "Props, wardrobe, vehicles, special equipment…" })),
      grid(field("Safety", inp("safety", { multiline: true, rows: 2, placeholder: "Working at night: hi-vis vests outside." })), field("Walkie channels", inp("walkies", { multiline: true, rows: 2, placeholder: "Ch 1 Production · Ch 2 Camera · Ch 3 G&E" }))),
      field("Advance schedule (next day)", inp("advance", { multiline: true, rows: 2, placeholder: "Day 2: Sc 12, 14 — EXT Rooftop" }))),
  );

  drawScenes(); drawCast(); drawCrew(); drawWeather(); schedulePreview();
  if (!cs.weather && cs.place) refreshWeather(false);

  const pendingImport = sessionStorage.getItem("cs-import");
  if (pendingImport) { sessionStorage.removeItem("cs-import"); importModal(pendingImport); }

  // ── rows ──
  function rowTable(el, list, cols, make, addLabel) {
    el.replaceChildren(
      h("div", { class: "cs-tr cs-th", style: { "--cols": cols.map((c) => c[1]).join(" ") } }, cols.map((c) => h("span", {}, c[0])), h("span", {})),
      ...list.map((row, i) => h("div", { class: "cs-tr", style: { "--cols": cols.map((c) => c[1]).join(" ") } },
        ...make(row, i),
        h("button", { class: "icon-btn sm", title: "Remove", onclick: () => { list.splice(i, 1); changed(); el.redraw(); } }, icon("x")))),
      h("button", { class: "btn ghost sm cs-add", onclick: () => { list.push(el.newRow()); changed(); el.redraw(); el.querySelector(".cs-tr:last-of-type input")?.focus(); } }, icon("plus"), addLabel));
  }
  function cell(row, key, attrs = {}) {
    const el = h("input", { ...attrs, value: row[key] ?? "" });
    el.addEventListener("input", () => { row[key] = el.value; changed(); });
    return el;
  }
  function pagesCell(row) {
    const el = h("input", { value: row.pages ? fmtPages(row.pages) : "", placeholder: "1 2/8", inputmode: "text" });
    el.addEventListener("change", () => { row.pages = parsePages(el.value); el.value = row.pages ? fmtPages(row.pages) : ""; changed(); });
    return el;
  }
  function selCell(row, key, opts) {
    const el = select(opts, row[key] || opts[0]);
    el.addEventListener("change", () => { row[key] = el.value; changed(); });
    return el;
  }
  function drawScenes() {
    scenesEl.newRow = () => ({ scene: "", set: "", ie: "INT", dn: "DAY", pages: 8, cast: "", location: "" });
    scenesEl.redraw = drawScenes;
    rowTable(scenesEl, cs.scenes, [["Sc", "52px"], ["Set & description", "minmax(140px, 1fr)"], ["I/E", "78px"], ["D/N", "86px"], ["Pgs", "64px"], ["Cast", "74px"]],
      (r) => [cell(r, "scene", { placeholder: "12" }), cell(r, "set", { placeholder: "Bodega — Rami closes up" }), selCell(r, "ie", ["INT", "EXT", "INT/EXT"]), selCell(r, "dn", ["DAY", "NIGHT", "DAWN", "DUSK"]), pagesCell(r), cell(r, "cast", { placeholder: "1, 2" })],
      "Add scene");
  }
  function drawCast() {
    castEl.newRow = () => ({ num: String((cs.cast.length || 0) + 1), character: "", actor: "", status: "W", pickup: "", hmu: "", onset: "" });
    castEl.redraw = drawCast;
    rowTable(castEl, cs.cast, [["#", "42px"], ["Character", "minmax(90px, 1fr)"], ["Actor", "minmax(90px, 1fr)"], ["Status", "72px"], ["Pickup", "96px"], ["HMU", "96px"], ["On set", "96px"]],
      (r) => [cell(r, "num"), cell(r, "character", { placeholder: "Rami" }), cell(r, "actor", { placeholder: "Name" }), selCell(r, "status", STATUS), cell(r, "pickup", { type: "time" }), cell(r, "hmu", { type: "time" }), cell(r, "onset", { type: "time" })],
      "Add cast member");
  }
  function drawCrew() {
    crewEl.newRow = () => ({ position: "", name: "", phone: "", call: "" });
    crewEl.redraw = drawCrew;
    rowTable(crewEl, cs.crew, [["Position", "minmax(90px, 1fr)"], ["Name", "minmax(100px, 1fr)"], ["Phone", "minmax(100px, 1fr)"], ["Call", "96px"]],
      (r) => [cell(r, "position", { placeholder: "DP", list: "cs-positions" }), cell(r, "name", { placeholder: "Name" }), cell(r, "phone", { type: "tel", placeholder: "Phone" }), cell(r, "call", { type: "time" })],
      "Add crew member");
    if (!document.getElementById("cs-positions")) document.body.append(h("datalist", { id: "cs-positions" }, POSITIONS.map((p) => h("option", { value: p }))));
  }

  // ── weather ──
  async function refreshWeather(force) {
    if (!cs.place || !cs.date) { cs.weather = null; drawWeather(); schedulePreview(); return; }
    if (!inForecastRange(cs.date)) { cs.weather = { far: true }; drawWeather(); schedulePreview(); return; }
    if (!force && cs.weather && !cs.weather.far) return;
    weatherBox.replaceChildren(h("div", { class: "dim small row gap-s" }, h("span", { class: "spin" }), "Getting the forecast…"));
    try {
      const F = usesFahrenheit();
      const w = await weatherFor(cs.place.lat, cs.place.lng, cs.date, { fahrenheit: F });
      if (!cs.place.tz && w.tz) cs.place.tz = w.tz;
      const d = w.day;
      cs.weather = d ? { code: d.code, label: weatherLabel(d.code)[0], hi: Math.round(d.hi), lo: Math.round(d.lo), rainChance: d.rainChance ?? 0, wind: Math.round(d.wind), units: w.units, at: Date.now() } : null;
      changed();
    } catch { cs.weather = null; toast("Couldn't load the forecast"); }
    drawWeather();
  }
  function drawWeather() {
    const sun = sunFor(cs);
    const w = cs.weather;
    weatherBox.replaceChildren(...[
      sun ? h("div", { class: "cs-wx-sun" }, h("span", {}, icon("sun"), `Sunrise ${sun.rise}`), h("span", {}, icon("moon"), `Sunset ${sun.set}`)) : h("span", { class: "dim small" }, "Pick an address to add weather, sunrise and sunset."),
      w && !w.far ? h("div", { class: "cs-wx-day" }, icon(weatherLabel(w.code)[1]), h("b", {}, w.label), `${w.hi}° / ${w.lo}° · ${w.rainChance}% rain · wind ${w.wind} ${w.units?.wind || ""}`,
        h("button", { class: "linkish", onclick: () => refreshWeather(true) }, "Refresh")) : null,
      w?.far ? h("span", { class: "dim small" }, "The forecast shows up 16 days before the shoot. Open this again closer to the date.") : null,
    ].filter(Boolean));
  }
  async function findHospital() {
    if (!cs.place) return toast("Pick the location address first");
    const out = form.querySelector(".cs-hosp-results");
    busy(findHosp, true, "Searching…");
    try {
      const list = await nearestHospitals(cs.place.lat, cs.place.lng);
      out.replaceChildren(...(list.length ? list.map((x) => h("button", { class: "cs-hosp", onclick: () => {
        Object.assign(cs.hospital, { name: x.name, address: x.address, phone: x.phone });
        hospName.value = x.name; hospAddr.value = x.address; hospPhone.value = x.phone;
        changed(); out.replaceChildren();
      } }, icon("hospital"), h("span", { class: "grow" }, h("b", {}, x.name), h("small", {}, [x.address, x.er ? "Emergency room" : ""].filter(Boolean).join(" · ") || "Address not listed")), h("small", { class: "dim" }, fmtDist(x.meters, usesFahrenheit())))) : [h("p", { class: "dim small" }, "No hospitals found nearby. Search a map for the closest emergency room.")]),
        h("p", { class: "dim small" }, "From OpenStreetMap. Double-check the address and that it has an emergency room."));
    } catch { toast("Couldn't search for hospitals right now"); }
    busy(findHosp, false);
  }

  // ── import a shoot day from a project server ──
  async function importModal(presetSid) {
    const body = h("div", { class: "stack" }, h("div", { class: "dim" }, "Loading your servers…"));
    let servers = [], mine = [], schedule = null, picked = null, sel = null, optScenes = null, optCrew = null, crewRow = null;
    const source = () => { const [k, sid] = sel.value.split(":"); return k === "p" ? { personal: true, id: null, sched: sid, name: mine.find((x) => x.id === sid)?.title || "" } : servers.find((x) => x.id === sid); };
    const go = h("button", { class: "btn primary", disabled: true, onclick: async () => {
      busy(go, true, "Importing…");
      try {
        const server = source();
        await applyImport(server, schedule, picked, { scenes: optScenes.checked, crew: optCrew.checked && !server.personal });
        m.close(); toast("Imported");
      } catch (e) { fail(e); busy(go, false); }
    } }, "Import");
    const m = modal({ title: "Import a shoot day", cls: "wide", body, actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
    try {
      const [snap, own] = await Promise.all([getDocs(query(collection(db, "servers"), where("members", "array-contains", ctx.uid))), listSaved("schedule").catch(() => [])]);
      servers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mine = own;
    } catch (e) { body.replaceChildren(errorBox(e)); return; }
    if (!servers.length && !mine.length) { body.replaceChildren(h("p", { class: "muted" }, "No schedules yet. Make one in Tools → Schedule, or post a project — its server comes with a shared stripboard.")); return; }
    servers.sort((a, b) => (b.projectId ? 1 : 0) - (a.projectId ? 1 : 0) || a.name.localeCompare(b.name));
    const opts = [...servers.map((x) => ["s:" + x.id, x.name]), ...mine.map((x) => ["p:" + x.id, `${x.title || "Untitled"} (my schedule)`])];
    const pre = presetSid ? "s:" + presetSid : cs.serverId ? "s:" + cs.serverId : cs.schedId ? "p:" + cs.schedId : opts[0][0];
    sel = select(opts, opts.some((o) => o[0] === pre) ? pre : opts[0][0]);
    const days = h("div", { class: "cs-days" });
    optScenes = h("input", { type: "checkbox", checked: true });
    optCrew = h("input", { type: "checkbox", checked: true });
    go.disabled = false;
    crewRow = h("label", { class: "check" }, optCrew, h("span", {}, h("b", {}, "Crew"), " — everyone with a position on the server"));
    body.replaceChildren(field("Schedule", sel), days,
      h("label", { class: "check" }, optScenes, h("span", {}, h("b", {}, "Scenes & cast"), " from the stripboard")), crewRow);
    async function loadDays() {
      days.replaceChildren(h("div", { class: "dim small" }, "Loading schedule…"));
      picked = null;
      const src = source();
      crewRow.hidden = !!src.personal;
      try {
        const s = await getDoc(src.personal ? doc(db, "users", ctx.uid, "tools", src.sched) : doc(db, "servers", src.id, "schedule", "main"));
        schedule = s.exists() ? s.data() : null;
      } catch { schedule = null; }
      const list = splitDays(schedule);
      if (!list.length) { days.replaceChildren(h("p", { class: "dim small" }, src.personal ? "This schedule has no scenes yet." : "This server has no scenes on its stripboard yet. You can still import the crew.")); return; }
      days.replaceChildren(h("div", { class: "field-label" }, "Shoot day"), h("div", { class: "cs-day-list" }, list.map((d) => h("button", {
        type: "button", class: "cs-day",
        onclick: (e) => { picked = d; days.querySelectorAll(".cs-day").forEach((b) => b.classList.remove("on")); e.currentTarget.classList.add("on"); },
      }, h("b", {}, `Day ${d.n}`), h("span", {}, d.date ? d.date.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : "No date set"),
        h("small", {}, `${plural(d.scenes.length, "scene")} · ${fmtPages(d.pages)} pgs`)))));
      picked = list.find((d) => d.n === cs.dayNum) || list[0];
      days.querySelectorAll(".cs-day")[list.indexOf(picked)]?.classList.add("on");
    }
    sel.addEventListener("change", loadDays);
    loadDays();
  }

  async function applyImport(server, schedule, day, opts) {
    if (server.personal) { cs.schedId = server.sched; if (!cs.title) cs.title = server.name; }
    else { cs.serverId = server.id; cs.serverName = server.name; }
    if (!cs.title) cs.title = server.name;
    if (opts.scenes && day) {
      const castList = schedule?.cast || [];
      const used = new Set();
      cs.scenes = day.scenes.map((s) => {
        (s.cast || []).forEach((c) => used.add(c));
        return {
          scene: s.scene || "", set: [s.set, s.synopsis].filter(Boolean).join(" — "), ie: s.ie || "INT", dn: s.dn || "DAY", pages: s.pages || 0,
          cast: (s.cast || []).map((cid) => castList.find((c) => c.id === cid)?.num).filter((n) => n != null).sort((a, b) => a - b).join(", "),
          location: s.location || "",
        };
      });
      const prev = new Map(cs.cast.map((c) => [String(c.num), c]));
      cs.cast = castList.filter((c) => used.has(c.id)).sort((a, b) => a.num - b.num).map((c) => {
        const p = prev.get(String(c.num)) || {};
        return { num: String(c.num), character: c.character || "", actor: c.actor || p.actor || "", status: p.status || "W", pickup: p.pickup || "", hmu: p.hmu || "", onset: p.onset || "" };
      });
      cs.dayNum = day.n; cs.dayTotal = day.total;
      if (day.date) cs.date = isoOf(day.date);
      const loc = day.scenes.map((s) => s.location).find(Boolean);
      if (loc && !cs.locationName) cs.locationName = loc;
    }
    if (opts.crew) {
      const roles = server.roles || {};
      const ids = (server.members || []).filter((u) => roles[u]);
      const users = await Promise.all(ids.map((u) => getUser(u)));
      const prev = new Map(cs.crew.map((c) => [c.name.toLowerCase(), c]));
      const fresh = users.filter(Boolean).map((u) => {
        const p = prev.get((u.name || "").toLowerCase()) || {};
        return { position: roles[u.id], name: u.name || "", phone: p.phone || "", call: p.call || "", uid: u.id };
      }).filter((c) => !/^(actor|actress|cast|lead)/i.test(c.position));
      const keep = cs.crew.filter((c) => !fresh.some((f) => f.name.toLowerCase() === c.name.toLowerCase()));
      cs.crew = [...fresh, ...keep].sort((a, b) => deptIndex(a.position) - deptIndex(b.position));
    }
    // save, then rebuild the form with the new values
    await saver.now();
    view.replaceChildren();
    editor(view, ctx, id);
  }

  function sendModal() {
    if (!cs.serverId) {
      const mm = modal({ title: "Send to crew", body: h("div", { class: "stack" },
        h("p", { class: "muted" }, "Link this call sheet to a project server first: use Import day and pick the server. Then everyone on it can open the call sheet, and they get a notification."),
        h("p", { class: "muted" }, "Not using a server? Use Print / PDF and share the file.")),
        actions: [h("button", { class: "btn primary", onclick: () => { mm.close(); importModal(); } }, "Import day")] });
      return;
    }
    const notifyBox = h("input", { type: "checkbox", checked: true });
    const go = h("button", { class: "btn primary", onclick: async () => {
      busy(go, true, "Sending…");
      try {
        const server = (await getDoc(doc(db, "servers", cs.serverId))).data();
        const dayLabel = `Day ${cs.dayNum}${cs.date ? " · " + new Date(cs.date + "T12:00:00").toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : ""}`;
        await saver.now();
        await setDoc(doc(db, "servers", cs.serverId, "callsheets", id), { ...cs, dayLabel, sentBy: ctx.uid, sentByName: state.profile?.name || "", sentAt: serverTimestamp() });
        if (notifyBox.checked) await Promise.all((server.members || []).map((u) => notify(u, { kind: "callsheet", serverId: cs.serverId, serverName: server.name, csId: id, dayLabel })));
        m.close();
        toast(notifyBox.checked ? `Sent to ${Math.max(0, (server.members || []).length - 1)} ${(server.members || []).length - 1 === 1 ? "person" : "people"}` : "Call sheet updated on the server");
      } catch (e) {
        busy(go, false);
        if (e.code === "permission-denied") fail(new Error("Only the server owner and people with schedule edit access can send call sheets."));
        else fail(e);
      }
    } }, "Send");
    const m = modal({ title: "Send to crew", body: h("div", { class: "stack" },
      h("p", { class: "muted" }, `Everyone on ${cs.serverName || "the server"} will be able to open this call sheet from the #scheduling channel. Sending again updates it.`),
      h("label", { class: "check" }, notifyBox, h("span", {}, h("b", {}, "Notify everyone"), " — they get a notification with a link."))),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
  }

  function moreMenu() {
    const m = modal({ title: cs.title || "Call sheet", body: h("div", { class: "menu" },
      h("button", { class: "menu-item", onclick: async () => {
        m.close();
        const copyId = newId();
        await saveTool(copyId, "callsheet", (cs.title || "Untitled") + " (copy)", { ...structuredClone(cs), dayNum: (+cs.dayNum || 1) + 1 }).catch(fail);
        navigate(`/tools/callsheet/${copyId}`); toast("Duplicated — set the next day's details");
      } }, icon("copy"), "Duplicate for next day"),
      h("a", { class: "menu-item", href: "#/tools/callsheet", onclick: () => m.close() }, icon("clock"), "All call sheets"),
      h("button", { class: "menu-item danger-t", onclick: async () => {
        m.close();
        if (!(await confirmBox("Delete this call sheet? A copy already sent to a server stays there."))) return;
        await deleteSaved(id).catch(fail); navigate("/tools/callsheet");
      } }, icon("trash"), "Delete")) });
  }
}

// ── shared, read-only (what the crew opens) ───────────────────
export function renderSharedCallsheet(view, ctx, sid, csId) {
  view.classList.add("pad-view", "tool-view", "cs-shared-view");
  const host = h("div", { class: "cs-preview" }, h("div", { class: "dim" }, "Loading…"));
  const actions = h("div", { class: "tool-actions" });
  view.append(h("header", { class: "view-head tool-head" },
    h("div", { class: "tool-title" }, h("a", { class: "tool-back", href: `#/s/${sid}` }, icon("back"), h("span", {}, "Server")), h("h1", {}, "Call Sheet")), actions), host);
  ctx.track(onSnapshot(doc(db, "servers", sid, "callsheets", csId), (snap) => {
    if (!snap.exists()) { host.replaceChildren(empty("Call sheet not found", "It may have been taken down.")); return; }
    const cs = snap.data();
    view.querySelector("h1").textContent = cs.title || "Call Sheet";
    host.replaceChildren(paper(cs, { links: true }));
    actions.replaceChildren(...[
      cs.sentBy === ctx.uid ? h("a", { class: "btn", href: `#/tools/callsheet/${csId}` }, icon("edit"), h("span", {}, "Edit")) : null,
      h("button", { class: "btn primary", onclick: () => printNode(paper(cs, { print: true })) }, icon("printer"), h("span", {}, "Print / PDF")),
    ].filter(Boolean));
  }, (e) => host.replaceChildren(errorBox(e))));
}

// List of call sheets sent to a server (used by the #scheduling channel)
export function mountServerCallsheets(host, ctx, { sid, canSend }) {
  const list = h("div", { class: "cs-srv-list" }, h("div", { class: "dim" }, "Loading…"));
  host.replaceChildren(h("div", { class: "cs-srv" },
    h("div", { class: "cs-srv-head" }, h("h2", {}, "Call sheets"),
      canSend() ? h("button", { class: "btn primary sm", onclick: () => createNew(sid) }, icon("plus"), "New call sheet") : null),
    list));
  ctx.track(onSnapshot(collection(db, "servers", sid, "callsheets"), (snap) => {
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.date || "").localeCompare(a.date || "") || toDate(b.sentAt) - toDate(a.sentAt));
    list.replaceChildren(...(items.length ? items.map((x, i) => h("a", { class: "cs-item", href: `#/cs/${sid}/${x.id}`, style: { "--i": i } },
      h("span", { class: "cs-item-ic" }, h("b", {}, x.dayNum || "?"), h("small", {}, "DAY")),
      h("div", { class: "grow" },
        h("b", {}, x.date ? new Date(x.date + "T12:00:00").toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) : (x.title || "Call sheet")),
        h("div", { class: "dim small" }, [x.crewCall ? `Crew call ${fmt12(x.crewCall)}` : "", x.locationName || "", `${plural((x.scenes || []).length, "scene")}`].filter(Boolean).join(" · "))),
      icon("back", "chev"))) : [empty("No call sheets yet", canSend() ? "Make one from a shoot day on the stripboard and send it to everyone here." : "When production sends a call sheet, it shows up here.")]));
  }, (e) => list.replaceChildren(errorBox(e))));
}

// ── the paper ─────────────────────────────────────────────────
const POSITIONS = ["Director", "Producer", "Line Producer", "1st AD", "2nd AD", "Script Supervisor", "DP", "Camera Op", "1st AC", "2nd AC", "DIT", "Gaffer", "Best Boy Electric", "Key Grip", "Grip", "Sound Mixer", "Boom Op", "Production Designer", "Art Director", "Props", "Costume Designer", "Wardrobe", "Makeup", "Hair", "PA", "Location Manager", "Photographer", "Editor"];
const DEPTS = [
  ["Direction", /direct(?!.*(art|photo|casting))|\bad\b|1st ad|2nd ad|script sup/i],
  ["Production", /produc|\bpa\b|upm|coordinat|location|manager/i],
  ["Camera", /\bdp\b|cinematograph|camera|\bac\b|focus|\bdit\b|photograph|steadicam|drone/i],
  ["Grip & Electric", /gaffer|grip|electric|best boy|lighting/i],
  ["Sound", /sound|boom|mixer|audio/i],
  ["Art", /design|\bart\b|props|set dec/i],
  ["Wardrobe", /costume|wardrobe/i],
  ["Hair & Makeup", /makeup|hair|\bmua\b|hmu/i],
  ["Post", /edit|color|vfx|post/i],
];
function deptOf(pos = "") { for (const [n, re] of DEPTS) if (re.test(pos)) return n; return "Other"; }
function deptIndex(pos) { const n = deptOf(pos); const i = DEPTS.findIndex((d) => d[0] === n); return i < 0 ? 99 : i; }
const findRole = (crew, re, not) => (crew || []).find((c) => re.test(c.position || "") && !(not && not.test(c.position || "")));

export function fmt12(t) {
  if (!t) return "";
  const [H, M] = t.split(":").map(Number);
  if (isNaN(H)) return t;
  const d = new Date(2000, 0, 1, H, M || 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function parsePages(v = "") {
  v = String(v).trim();
  if (!v) return 0;
  const m = v.match(/^(\d+)?\s*(?:(\d)\s*\/\s*8)?$/);
  if (!m) return Math.max(0, Math.round(parseFloat(v) * 8) || 0);
  return (+(m[1] || 0)) * 8 + (+(m[2] || 0));
}
function isoOf(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
function sunFor(cs) {
  if (!cs.place || !cs.date) return null;
  const tz = cs.place.tz || deviceTZ();
  const t = sunTimes(new Date(localMidnight(cs.date, tz).getTime() + 12 * 36e5), cs.place.lat, cs.place.lng);
  return { rise: fmtTime(t.sunrise, tz), set: fmtTime(t.sunset, tz) };
}
function splitDays(sch) {
  if (!sch) return [];
  const out = []; let cur = { scenes: [], pages: 0 };
  for (const it of sch.board || []) {
    if (it.type === "day") { if (cur.scenes.length) out.push(cur); cur = { scenes: [], pages: 0 }; }
    else if (it.type === "scene") { cur.scenes.push(it); cur.pages += it.pages || 0; }
  }
  if (cur.scenes.length) out.push(cur);
  return out.map((d, i) => ({ ...d, n: i + 1, total: out.length, date: dayDate(sch.startDate, i + 1, sch.skipWeekends !== false) }));
}

export function paper(cs, { links = false } = {}) {
  const date = cs.date ? new Date(cs.date + "T12:00:00") : null;
  const sun = sunFor(cs);
  const w = cs.weather && !cs.weather.far ? cs.weather : null;
  const tel = (p) => p ? (links ? h("a", { href: `tel:${p.replace(/[^\d+]/g, "")}` }, p) : p) : "";
  const key = [
    ["Director", findRole(cs.crew, /direct/i, /art|photo|casting|assistant/i)],
    ["Producer", findRole(cs.crew, /producer/i)],
    ["1st AD", findRole(cs.crew, /1st ad|first ad|^ad$|assistant director/i)],
  ].filter(([, c]) => c && c.name);
  const totalPages = (cs.scenes || []).reduce((a, s) => a + (+s.pages || 0), 0);
  const addr = cs.place?.address && cs.place.name !== "Current location" ? cs.place.address : "";
  const box = (label, ...kids) => h("div", { class: "pp-box" }, h("div", { class: "pp-label" }, label), ...kids);

  const crewByDept = new Map();
  (cs.crew || []).filter((c) => c.name || c.position).forEach((c) => {
    const d = deptOf(c.position);
    if (!crewByDept.has(d)) crewByDept.set(d, []);
    crewByDept.get(d).push(c);
  });
  const deptOrder = [...crewByDept.keys()].sort((a, b) => (DEPTS.findIndex((d) => d[0] === a) + 100) % 100 - (DEPTS.findIndex((d) => d[0] === b) + 100) % 100);

  return h("article", { class: "pp" },
    h("header", { class: "pp-top" },
      h("div", { class: "pp-prod" },
        h("div", { class: "pp-title" }, cs.title || "Untitled"),
        cs.company ? h("div", { class: "pp-company" }, cs.company) : null,
        h("div", { class: "pp-keys" }, key.map(([l, c]) => h("div", {}, h("span", {}, l), h("b", {}, c.name), c.phone ? h("small", {}, tel(c.phone)) : null)))),
      h("div", { class: "pp-center" },
        h("div", { class: "pp-kicker" }, "Call Sheet"),
        h("div", { class: "pp-date" }, date ? date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "Date TBD"),
        h("div", { class: "pp-day" }, `Day ${cs.dayNum || 1} of ${cs.dayTotal || 1}`),
        h("div", { class: "pp-call" }, h("small", {}, "Crew call"), h("b", {}, fmt12(cs.crewCall) || "TBD")),
        h("div", { class: "pp-times" },
          h("div", {}, h("small", {}, "Shooting"), h("b", {}, fmt12(cs.shootCall) || "—")),
          h("div", {}, h("small", {}, "Lunch"), h("b", {}, fmt12(cs.lunch) || "—")),
          h("div", {}, h("small", {}, "Est. wrap"), h("b", {}, fmt12(cs.wrap) || "—")))),
      h("div", { class: "pp-side" },
        box("Weather",
          w ? h("div", { class: "pp-wx" }, h("b", {}, w.label), ` ${w.hi}° / ${w.lo}°`, h("div", {}, `${w.rainChance}% rain · wind ${w.wind} ${w.units?.wind || ""}`)) : h("div", { class: "pp-muted" }, cs.weather?.far ? "Forecast not out yet" : "—"),
          sun ? h("div", { class: "pp-sun" }, `Sunrise ${sun.rise} · Sunset ${sun.set}`) : null),
        box("Nearest hospital",
          cs.hospital?.name ? h("b", {}, cs.hospital.name) : h("div", { class: "pp-muted" }, "—"),
          cs.hospital?.address ? h("div", {}, links ? h("a", { href: mapsLink(cs.hospital.name + " " + cs.hospital.address), target: "_blank", rel: "noopener" }, cs.hospital.address) : cs.hospital.address) : null,
          cs.hospital?.phone ? h("div", {}, tel(cs.hospital.phone)) : null,
          h("div", { class: "pp-911" }, "Emergency: 911")))),

    h("section", { class: "pp-loc" },
      box("Location",
        h("b", {}, cs.locationName || (addr ? "" : "TBD")),
        addr ? h("div", {}, links ? h("a", { href: mapsLink(addr), target: "_blank", rel: "noopener" }, addr) : addr) : null),
      box("Parking / basecamp", cs.parking ? h("div", {}, cs.parking) : h("div", { class: "pp-muted" }, "—")),
      cs.locationNotes ? box("Location notes", h("div", { class: "pp-pre" }, cs.locationNotes)) : null),

    h("section", { class: "pp-sec" },
      h("h4", {}, "Scenes", h("span", {}, `${plural((cs.scenes || []).length, "scene")} · ${fmtPages(totalPages)} pgs`)),
      (cs.scenes || []).length ? h("table", { class: "pp-table" },
        h("thead", {}, h("tr", {}, ["Sc", "Set & description", "I/E", "D/N", "Pages", "Cast"].map((x) => h("th", {}, x)))),
        h("tbody", {}, cs.scenes.map((s) => h("tr", {},
          h("td", { class: "b" }, s.scene), h("td", {}, s.set), h("td", {}, s.ie), h("td", {}, s.dn), h("td", { class: "num" }, fmtPages(+s.pages || 0)), h("td", {}, s.cast))))) : h("p", { class: "pp-muted" }, "No scenes added.")),

    h("section", { class: "pp-sec" },
      h("h4", {}, "Cast"),
      (cs.cast || []).length ? h("table", { class: "pp-table" },
        h("thead", {}, h("tr", {}, ["#", "Character", "Cast", "Status", "Pickup", "HMU", "On set"].map((x) => h("th", {}, x)))),
        h("tbody", {}, cs.cast.map((c) => h("tr", {},
          h("td", { class: "b" }, c.num), h("td", {}, c.character), h("td", {}, c.actor), h("td", {}, c.status), h("td", {}, fmt12(c.pickup)), h("td", {}, fmt12(c.hmu)), h("td", { class: "b" }, fmt12(c.onset)))))) : h("p", { class: "pp-muted" }, "No cast called.")),

    h("section", { class: "pp-sec" },
      h("h4", {}, "Crew"),
      crewByDept.size ? h("div", { class: "pp-crew" }, deptOrder.map((d) => h("div", { class: "pp-dept" },
        h("div", { class: "pp-dept-h" }, d),
        crewByDept.get(d).map((c) => h("div", { class: "pp-crew-row" },
          h("span", { class: "pp-pos" }, c.position), h("span", { class: "pp-name" }, c.name), h("span", { class: "pp-ph" }, tel(c.phone)), h("span", { class: "pp-cc" }, fmt12(c.call) || fmt12(cs.crewCall))))))) : h("p", { class: "pp-muted" }, "No crew listed.")),

    (cs.notes || cs.safety || cs.walkies) ? h("section", { class: "pp-notes" },
      cs.notes ? box("Special instructions", h("div", { class: "pp-pre" }, cs.notes)) : null,
      cs.safety ? box("Safety", h("div", { class: "pp-pre" }, cs.safety)) : null,
      cs.walkies ? box("Walkie channels", h("div", { class: "pp-pre" }, cs.walkies)) : null) : null,
    cs.advance ? h("section", { class: "pp-advance" }, box("Advance schedule", h("div", { class: "pp-pre" }, cs.advance))) : null,
    h("footer", { class: "pp-foot" }, h("span", {}, "No forced calls without approval of production. Please be on time."), h("span", { class: "pp-brand" }, "PROJECT", h("i", {}, "."))),
  );
}
