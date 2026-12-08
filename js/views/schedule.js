// Stripboard scheduler (Movie Magic Scheduling style) for a server's #scheduling channel.
// Stored in servers/{sid}/schedule/main — one document, edited live by all members.
import { db, doc, onSnapshot, runTransaction, serverTimestamp } from "../fb.js";
import { h, icon, modal, field, select, chips, busy, fail, toast, confirmBox, rid, empty } from "../ui.js";

const IE = ["INT", "EXT", "INT/EXT"];
const DN = ["DAY", "NIGHT", "DAWN", "DUSK"];
const ELEMENTS = [
  ["extras", "Background / Extras"], ["props", "Props"], ["wardrobe", "Wardrobe"], ["makeup", "Makeup / Hair"],
  ["vehicles", "Vehicles"], ["sfx", "Special Effects"], ["equipment", "Special Equipment"], ["sound", "Sound / Music"],
];
const BANNER_COLORS = [["#ff9f0a", "Orange"], ["#ff453a", "Red"], ["#bf5af2", "Purple"], ["#64d2ff", "Cyan"], ["#8e8e93", "Gray"]];
export const EMPTY = () => ({ board: [], boneyard: [], cast: [], startDate: "", skipWeekends: true });

// ── helpers ───────────────────────────────────────────────────
export function fmtPages(e = 0) {
  const w = Math.floor(e / 8), r = e % 8;
  if (!w && !r) return "0";
  return w ? (r ? `${w} ${r}/8` : `${w}`) : `${r}/8`;
}
const stripClass = (s) => {
  if (s.dn === "DAWN" || s.dn === "DUSK") return "s-dawn";
  const ext = s.ie !== "INT", night = s.dn === "NIGHT";
  return `s-${ext ? "ext" : "int"}-${night ? "night" : "day"}`;
};
export function dayDate(start, n, skipWeekends) {
  if (!start) return null;
  const d = new Date(start + "T12:00:00");
  if (isNaN(d)) return null;
  let left = n - 1;
  while (skipWeekends && (d.getDay() === 0 || d.getDay() === 6)) d.setDate(d.getDate() + 1);
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (skipWeekends && (d.getDay() === 0 || d.getDay() === 6)) continue;
    left--;
  }
  return d;
}
const fmtDate = (d) => d ? d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) : "";
const castIds = (s, cast) => (s.cast || []).map((id) => cast.find((c) => c.id === id)).filter(Boolean).map((c) => c.num).sort((a, b) => a - b).join(", ");

// ── main ──────────────────────────────────────────────────────
export function mountSchedule(host, ctx, { sid, server, ref: ownRef = null, personal = false }) {
  // Owner always edits; the owner can give edit access to other members. Everyone else sees the schedule document.
  const isOwner = () => server()?.ownerId === ctx.uid;
  const canEdit = () => isOwner() || (data.editors || []).includes(ctx.uid);
  let preview = false;
  const ref = ownRef || doc(db, "servers", sid, "schedule", "main");
  let data = EMPTY();
  let dragging = false, pending = null, loaded = false;

  const summary = h("div", { class: "sb-summary" });
  const boardEl = h("div", { class: "sb-list", dataset: { list: "board" } });
  const boneEl = h("div", { class: "sb-list bone", dataset: { list: "boneyard" } });
  const boneWrap = h("details", { class: "sb-bone", open: true }, h("summary", {}, icon("back"), h("span", {}, "Boneyard"), h("span", { class: "sb-bone-count" })), boneEl);

  const tb = (ic, label, fn, cls = "") => h("button", { class: `btn sm ${cls}`, onclick: fn }, icon(ic), h("span", {}, label));
  const toolbar = h("div", { class: "sb-toolbar" });
  const drawToolbar = () => {
    const editor = canEdit();
    toolbar.replaceChildren(...[
      editor && !preview ? [
        tb("plus", "Scene", () => sheet(null), "primary"),
        tb("calendar", "Day break", addDayBreak),
        tb("edit", "Banner", () => bannerModal(null)),
      ] : null,
      editor && preview ? h("span", { class: "sb-preview-note" }, icon("users"), "This is what the cast & crew see") : null,
      h("div", { class: "grow" }),
      editor && !preview ? tb("users", "Cast", castModal, "ghost") : null,
      editor && !preview ? tb("sliders", "Dates", settingsModal, "ghost") : null,
      isOwner() && !personal && !preview ? tb("lock", "Access", accessModal, "ghost") : null,
      editor && !personal ? tb(preview ? "edit" : "feed", preview ? "Back to editing" : "Preview", () => { preview = !preview; render(); }, preview ? "primary" : "ghost") : null,
      !preview ? tb("users", "Day out of Days", doodModal, "ghost") : null,
      tb("file", "Print", printBoard, "ghost"),
    ].flat().filter(Boolean));
  };
  const docEl = h("div", { class: "sb-doc-wrap" });
  const legend = h("div", { class: "sb-legend" },
    [["s-int-day", "Int Day"], ["s-ext-day", "Ext Day"], ["s-int-night", "Int Night"], ["s-ext-night", "Ext Night"], ["s-dawn", "Dawn / Dusk"]]
      .map(([c, l]) => h("span", {}, h("i", { class: c }), l)));

  const scrollEl = h("div", { class: "sb-scroll" }, boardEl, boneWrap, legend);
  host.replaceChildren(h("div", { class: "sb" }, toolbar, summary, scrollEl, docEl));

  ctx.track(onSnapshot(ref, (snap) => {
    const next = snap.exists() ? { ...EMPTY(), ...snap.data() } : EMPTY();
    loaded = true;
    if (dragging) { pending = next; return; }
    data = next;
    render();
  }, (e) => { host.replaceChildren(empty("Couldn't load the schedule", e.message)); }));

  // Apply locally right away, then save with a transaction (safe with several people editing).
  async function mutate(fn) {
    const local = structuredClone(data);
    fn(local); data = local; render();
    try {
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref);
        const d = s.exists() ? { ...EMPTY(), ...s.data() } : EMPTY();
        delete d.updatedAt;
        fn(d);
        tx.set(ref, { ...d, updatedAt: serverTimestamp(), updatedBy: ctx.uid });
      });
    } catch (e) { fail(e); }
  }

  // ── rendering ──
  function render() {
    drawToolbar();
    const docMode = !canEdit() || preview;
    scrollEl.hidden = docMode; summary.hidden = docMode; docEl.hidden = !docMode;
    if (docMode) { renderDoc(); return; }
    const before = new Map([...host.querySelectorAll(".strip[data-id]")].map((el) => [el.dataset.id, el.getBoundingClientRect().top]));
    const cast = data.cast || [];
    let day = 1, pages = 0, scenes = 0, totalPages = 0, totalScenes = 0, days = 0;
    const rows = [];
    data.board.forEach((it, i) => {
      if (it.type === "day") {
        days++;
        rows.push(dayRow(it, i, day, pages, scenes));
        day++; pages = 0; scenes = 0;
      } else if (it.type === "banner") rows.push(bannerRow(it, i, "board"));
      else { pages += it.pages || 0; scenes++; totalPages += it.pages || 0; totalScenes++; rows.push(sceneRow(it, i, "board", cast)); }
    });
    if (scenes) rows.push(h("div", { class: "sb-open-day" }, `Day ${day} so far: ${fmtPages(pages)} pgs · ${scenes} scene${scenes === 1 ? "" : "s"}`, canEdit() ? h("button", { class: "linkish", onclick: addDayBreak }, "End day here") : null));
    if (!data.board.length) rows.push(h("div", { class: "sb-empty" },
      h("b", {}, loaded ? "Your stripboard is empty" : "Loading…"),
      loaded ? h("span", {}, canEdit() ? "Add scenes, then drag them into shooting order and drop day breaks between days." : "Nothing scheduled yet.") : null));
    boardEl.replaceChildren(...rows);

    boneEl.replaceChildren(...(data.boneyard.length
      ? data.boneyard.map((it, i) => it.type === "banner" ? bannerRow(it, i, "boneyard") : sceneRow(it, i, "boneyard", cast))
      : [h("div", { class: "sb-bone-empty" }, "Drag strips here to take them off the schedule.")]));
    boneWrap.querySelector(".sb-bone-count").textContent = data.boneyard.length || "";

    const bonePages = data.boneyard.reduce((a, s) => a + (s.pages || 0), 0);
    summary.replaceChildren(...[
      stat(days, days === 1 ? "shoot day" : "shoot days"),
      stat(fmtPages(totalPages), "pages scheduled"),
      stat(totalScenes, totalScenes === 1 ? "scene" : "scenes"),
      data.boneyard.length ? stat(fmtPages(bonePages), "pgs in boneyard") : null,
      data.startDate ? stat(fmtDate(dayDate(data.startDate, 1, data.skipWeekends)), "first day") : null,
    ].filter(Boolean));

    // FLIP: strips that moved glide to their new place
    host.querySelectorAll(".strip[data-id]").forEach((el) => {
      const old = before.get(el.dataset.id);
      if (old == null) { if (before.size) el.animate([{ opacity: 0, transform: "scale(.98)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "ease-out" }); return; }
      const dy = old - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.32,.72,0,1)" });
    });
  }
  const stat = (v, l) => h("div", { class: "sb-stat" }, h("b", {}, v), h("span", {}, l));

  function handle(it, list, idx) {
    if (!canEdit()) return null;
    return h("span", { class: "sb-handle", title: "Drag to move", onpointerdown: (e) => startDrag(e, it, list, idx) }, h("i"), h("i"), h("i"));
  }

  function sceneRow(s, idx, list, cast) {
    return h("div", { class: `strip scene ${stripClass(s)}`, dataset: { id: s.id, list, idx }, onclick: (e) => { if (!e.target.closest(".sb-handle")) sheet(s, list); } },
      handle(s, list, idx),
      h("span", { class: "c-sc" }, s.scene || "—"),
      h("span", { class: "c-ie" }, s.ie),
      h("span", { class: "c-set" }, h("b", {}, s.set || "Untitled set"), s.synopsis ? h("small", {}, s.synopsis) : null),
      h("span", { class: "c-dn" }, s.dn),
      h("span", { class: "c-pg" }, fmtPages(s.pages || 0), h("small", {}, "pgs")),
      h("span", { class: "c-cast" }, castIds(s, cast)));
  }
  function dayRow(it, idx, n, pages, scenes) {
    const d = dayDate(data.startDate, n, data.skipWeekends);
    return h("div", { class: "strip day", dataset: { id: it.id, list: "board", idx }, onclick: (e) => { if (!e.target.closest(".sb-handle")) dayMenu(it); } },
      handle(it, "board", idx),
      h("span", { class: "day-t" }, `End of Day ${n}`, d ? h("small", {}, ` — ${fmtDate(d)}`) : null),
      h("span", { class: "day-p" }, `${fmtPages(pages)} pgs · ${scenes} sc`));
  }
  function bannerRow(it, idx, list) {
    return h("div", { class: "strip banner", style: { "--bc": it.color || "#ff9f0a" }, dataset: { id: it.id, list, idx }, onclick: (e) => { if (!e.target.closest(".sb-handle")) bannerModal(it); } },
      handle(it, list, idx), h("span", { class: "banner-t" }, it.text || "Banner"));
  }

  // ── Read-only "exported" shooting schedule (what cast & crew see) ──
  function renderDoc() {
    const cast = data.cast || [];
    const castName = (id) => { const c = cast.find((x) => x.id === id); return c ? `${c.num}. ${c.character}` : null; };
    const days = []; let cur = { items: [], pages: 0 };
    for (const it of data.board) {
      if (it.type === "day") { days.push(cur); cur = { items: [], pages: 0 }; }
      else { cur.items.push(it); if (it.type === "scene") cur.pages += it.pages || 0; }
    }
    const unscheduled = cur.items.filter((x) => x.type === "scene").length ? cur : null;
    const totalPages = days.reduce((a, d) => a + d.pages, 0);
    const longDate = (d) => d ? d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "";
    const first = dayDate(data.startDate, 1, data.skipWeekends), last = days.length ? dayDate(data.startDate, days.length, data.skipWeekends) : null;

    const row = (it) => it.type === "banner"
      ? h("div", { class: "doc-banner", style: { "--bc": it.color || "#ff9f0a" } }, it.text)
      : h("div", { class: "doc-row" },
          h("span", { class: `doc-chip ${stripClass(it)}` }),
          h("span", { class: "doc-sc" }, it.scene || "—"),
          h("div", { class: "doc-set" }, h("b", {}, `${it.ie}. ${it.set || "UNTITLED SET"} — ${it.dn}`), it.synopsis ? h("span", {}, it.synopsis) : null,
            it.location ? h("span", { class: "doc-loc" }, icon("pin"), it.location) : null),
          h("span", { class: "doc-cast" }, (it.cast || []).map(castName).filter(Boolean).join(", ")),
          h("span", { class: "doc-pg" }, fmtPages(it.pages || 0)));
    const dayBlock = (d, n) => h("section", { class: "doc-day" },
      h("header", { class: "doc-day-h" },
        h("b", {}, n ? `Day ${n} of ${days.length}` : "Not yet scheduled"),
        n && data.startDate ? h("span", {}, longDate(dayDate(data.startDate, n, data.skipWeekends))) : null),
      h("div", { class: "doc-cols" }, h("span"), h("span", {}, "Sc."), h("span", {}, "Set / description"), h("span", {}, "Cast"), h("span", {}, "Pages")),
      d.items.map(row),
      h("footer", { class: "doc-day-f" }, n ? `End of Day ${n}` : "", h("span", {}, `Total pages: ${fmtPages(d.pages)}`)));

    docEl.replaceChildren(h("article", { class: "sb-doc" },
      h("header", { class: "doc-head" },
        h("div", {}, h("div", { class: "doc-kicker" }, "Shooting schedule"), h("h1", {}, server()?.name || "Production")),
        h("div", { class: "doc-meta" },
          h("div", {}, h("span", {}, "Shoot days"), h("b", {}, days.length)),
          h("div", {}, h("span", {}, "Pages"), h("b", {}, fmtPages(totalPages))),
          first ? h("div", {}, h("span", {}, "Dates"), h("b", {}, `${fmtDate(first)}${last && days.length > 1 ? " – " + fmtDate(last) : ""}`)) : null)),
      days.length || unscheduled ? [...days.map((d, i) => dayBlock(d, i + 1)), unscheduled ? dayBlock(unscheduled, 0) : null]
        : h("p", { class: "doc-empty" }, "The schedule hasn't been made yet. Check back soon."),
      cast.length ? h("section", { class: "doc-castlist" }, h("h2", {}, "Cast"),
        h("div", {}, cast.slice().sort((a, b) => a.num - b.num).map((c) => h("div", {}, h("b", {}, c.num), ` ${c.character}`, c.actor ? h("span", {}, ` — ${c.actor}`) : null)))) : null,
      h("footer", { class: "doc-foot" }, data.updatedAt?.toDate ? `Updated ${data.updatedAt.toDate().toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""),
    ));
  }

  // ── Owner: choose who can edit ──
  async function accessModal() {
    const { getUser } = await import("../people.js");
    const members = (await Promise.all((server()?.members || []).map((id) => getUser(id)))).filter(Boolean);
    const editors = new Set(data.editors || []);
    const list = h("div", { class: "toggles" }, members.map((u) => {
      const owner = u.id === server().ownerId;
      const box = h("input", { type: "checkbox", checked: owner || editors.has(u.id), disabled: owner, onchange: (e) => { e.target.checked ? editors.add(u.id) : editors.delete(u.id); } });
      return h("label", { class: "toggle-row" }, h("span", {}, h("b", {}, u.name), h("small", {}, owner ? "Owner — can always edit" : (u.crafts || []).slice(0, 2).join(" · ") || `@${u.handle}`)), box, h("i", { class: "switch" }));
    }));
    const save = h("button", { class: "btn primary", onclick: () => { m.close(); mutate((d) => { d.editors = [...editors].filter((id) => id !== server().ownerId); }); toast("Access updated"); } }, "Save");
    const m = modal({ title: "Who can edit the schedule", body: h("div", { class: "stack" },
      h("p", { class: "dim small" }, "Editors use the stripboard. Everyone else in the server sees the finished shooting schedule."), list),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save] });
  }

  // ── drag & drop (mouse + touch) ──
  function startDrag(e, item, fromList, fromIdx) {
    e.preventDefault(); e.stopPropagation();
    const src = e.currentTarget.closest(".strip");
    const r = src.getBoundingClientRect();
    const ghost = src.cloneNode(true);
    ghost.classList.add("sb-ghost");
    Object.assign(ghost.style, { width: r.width + "px", left: r.left + "px", top: r.top + "px" });
    document.body.append(ghost);
    src.classList.add("sb-src");
    const line = h("div", { class: "sb-drop" });
    host.querySelector(".sb-scroll").append(line);
    const scroller = host.querySelector(".sb-scroll");
    const startY = e.clientY;
    let target = null, lastY = e.clientY, raf = 0;
    dragging = true;
    if (boneWrap && !boneWrap.open) boneWrap.open = true;

    const findTarget = (y) => {
      const lists = [boardEl, boneEl];
      let list = lists.find((l) => { const b = l.getBoundingClientRect(); return y >= b.top - 6 && y <= b.bottom + 6; });
      if (!list) list = y < boneEl.getBoundingClientRect().top ? boardEl : boneEl;
      const name = list.dataset.list;
      if (name === "boneyard" && item.type === "day") return null; // day breaks stay on the board
      const rows = [...list.querySelectorAll(".strip[data-id]")].filter((el) => el !== src);
      for (const el of rows) {
        const b = el.getBoundingClientRect();
        if (y < b.top + b.height / 2) return { list: name, idx: +el.dataset.idx, el, before: true };
      }
      const last = rows.at(-1);
      return { list: name, idx: data[name].length, el: last, before: false, emptyList: !last ? list : null };
    };
    const showLine = (t) => {
      if (!t) { line.style.opacity = 0; return; }
      const sb = scroller.getBoundingClientRect();
      let y;
      if (t.el) { const b = t.el.getBoundingClientRect(); y = t.before ? b.top - 3 : b.bottom + 1; }
      else { const b = t.emptyList.getBoundingClientRect(); y = b.top + 4; }
      line.style.opacity = 1;
      line.style.transform = `translateY(${y - sb.top + scroller.scrollTop}px)`;
    };
    const tick = () => {
      // auto-scroll near the edges
      const sb = scroller.getBoundingClientRect();
      if (lastY < sb.top + 50) scroller.scrollTop -= 12;
      else if (lastY > sb.bottom - 50) scroller.scrollTop += 12;
      target = findTarget(lastY); showLine(target);
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => { lastY = ev.clientY; ghost.style.transform = `translateY(${ev.clientY - startY}px) rotate(.6deg) scale(1.02)`; };
    const up = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      ghost.remove(); line.remove(); src.classList.remove("sb-src");
      dragging = false;
      if (pending) { data = pending; pending = null; }
      if (!target) { render(); return; }
      let { list, idx } = target;
      if (list === fromList && (idx === fromIdx || idx === fromIdx + 1)) { render(); return; }
      if (list === fromList && idx > fromIdx) idx -= 1;
      mutate((d) => {
        const i = d[fromList].findIndex((x) => x.id === item.id);
        if (i < 0) return;
        const [it] = d[fromList].splice(i, 1);
        d[list].splice(Math.min(idx, d[list].length), 0, it);
      });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    raf = requestAnimationFrame(tick);
  }

  // ── edits ──
  function addDayBreak() { mutate((d) => d.board.push({ id: rid(8), type: "day" })); }

  function dayMenu(it) {
    if (!canEdit()) return;
    const m = modal({ title: "Day break", body: h("div", { class: "menu" },
      h("button", { class: "menu-item danger-t", onclick: () => { m.close(); mutate((d) => { d.board = d.board.filter((x) => x.id !== it.id); }); } }, icon("trash"), "Remove day break")) });
  }

  function bannerModal(it) {
    if (it && !canEdit()) return;
    const text = h("input", { value: it?.text || "", maxlength: 80, placeholder: "e.g. COMPANY MOVE, LUNCH, HOLIDAY" });
    let color = it?.color || BANNER_COLORS[0][0];
    const sw = h("div", { class: "sb-swatches" });
    const drawSw = () => sw.replaceChildren(...BANNER_COLORS.map(([c, l]) => h("button", { type: "button", class: `sw ${c === color ? "on" : ""}`, title: l, style: { background: c }, onclick: () => { color = c; drawSw(); } })));
    drawSw();
    const save = h("button", { class: "btn primary", onclick: () => {
      const t = text.value.trim().toUpperCase() || "BANNER";
      m.close();
      mutate((d) => {
        if (it) { for (const l of ["board", "boneyard"]) { const x = d[l].find((y) => y.id === it.id); if (x) Object.assign(x, { text: t, color }); } }
        else d.board.push({ id: rid(8), type: "banner", text: t, color });
      });
    } }, it ? "Save" : "Add banner");
    const m = modal({ title: it ? "Edit banner" : "New banner", body: h("div", { class: "stack" }, field("Text", text), field("Color", sw)),
      actions: [it ? h("button", { class: "btn ghost danger-t", onclick: () => { m.close(); mutate((d) => { for (const l of ["board", "boneyard"]) d[l] = d[l].filter((x) => x.id !== it.id); }); } }, "Delete") : null,
        h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save] });
  }

  // Breakdown sheet — create or edit a scene strip
  function sheet(s, list = "board") {
    const editing = !!s;
    if (!editing && !canEdit()) return;
    const v = s ? structuredClone(s) : { id: rid(8), type: "scene", scene: "", ie: "INT", dn: "DAY", set: "", synopsis: "", pages: 8, scriptDay: "", location: "", cast: [], el: {} };
    const ro = !canEdit();
    const inp = (val, attrs = {}) => h("input", { value: val || "", disabled: ro, ...attrs });
    const scene = inp(v.scene, { placeholder: "12A", maxlength: 10 });
    const ie = select(IE, v.ie, { disabled: ro });
    const set = inp(v.set, { placeholder: "BODEGA - FRONT COUNTER", maxlength: 80 });
    const dn = select(DN, v.dn, { disabled: ro });
    const whole = select(Array.from({ length: 31 }, (_, i) => [String(i), String(i)]), String(Math.floor((v.pages || 0) / 8)), { disabled: ro });
    const eighth = select(Array.from({ length: 8 }, (_, i) => [String(i), i ? `${i}/8` : "0/8"]), String((v.pages || 0) % 8), { disabled: ro });
    const synopsis = inp(v.synopsis, { placeholder: "Rami realizes the customer won't leave", maxlength: 140 });
    const scriptDay = inp(v.scriptDay, { placeholder: "D1", maxlength: 10 });
    const location = inp(v.location, { placeholder: "Real location / address", maxlength: 100 });
    const castSel = new Set(v.cast || []);
    const castEl = h("div", { class: "chips" });
    const drawCast = () => castEl.replaceChildren(...((data.cast || []).length
      ? data.cast.slice().sort((a, b) => a.num - b.num).map((c) => h("button", { type: "button", disabled: ro, class: `chip ${castSel.has(c.id) ? "on" : ""}`, onclick: () => { castSel.has(c.id) ? castSel.delete(c.id) : castSel.add(c.id); drawCast(); } }, `${c.num}. ${c.character}`))
      : [h("span", { class: "dim small" }, "No cast yet. "), canEdit() ? h("button", { type: "button", class: "linkish", onclick: () => castModal(drawCast) }, "Add cast members") : null]));
    drawCast();
    const els = Object.fromEntries(ELEMENTS.map(([k, l]) => [k, h("textarea", { rows: 2, disabled: ro, placeholder: "One per line" }, (v.el || {})[k] || "")]));
    const notes = h("textarea", { rows: 2, disabled: ro, placeholder: "Notes" }, v.notes || "");
    const headBar = h("div", { class: `bd-head ${stripClass(v)}` });
    const drawHead = () => {
      headBar.className = `bd-head ${stripClass({ ie: ie.value, dn: dn.value })}`;
      headBar.replaceChildren(h("span", {}, `Sc. ${scene.value || "—"}`), h("span", {}, `${ie.value} · ${dn.value}`), h("span", {}, fmtPages(+whole.value * 8 + +eighth.value), " pgs"));
    };
    [scene, ie, dn, whole, eighth].forEach((x) => x.addEventListener("input", drawHead));
    [ie, dn, whole, eighth].forEach((x) => x.addEventListener("change", drawHead));
    drawHead();

    const body = h("div", { class: "stack bd" }, headBar,
      h("div", { class: "bd-grid" }, field("Scene #", scene), field("I/E", ie), field("D/N", dn),
        field("Pages", h("div", { class: "row gap-s" }, whole, eighth)), field("Script day", scriptDay)),
      field("Set", set), field("Synopsis", synopsis), field("Location", location),
      field("Cast", castEl),
      h("div", { class: "bd-els" }, ELEMENTS.map(([k, l]) => field(l, els[k]))),
      field("Notes", notes));

    const save = h("button", { class: "btn primary", onclick: () => {
      const next = {
        ...v, scene: scene.value.trim().toUpperCase(), ie: ie.value, dn: dn.value, set: set.value.trim().toUpperCase(),
        synopsis: synopsis.value.trim(), pages: +whole.value * 8 + +eighth.value, scriptDay: scriptDay.value.trim(),
        location: location.value.trim(), cast: [...castSel], notes: notes.value.trim(),
        el: Object.fromEntries(ELEMENTS.map(([k]) => [k, els[k].value.trim()]).filter(([, x]) => x)),
      };
      m.close();
      mutate((d) => {
        if (!editing) { d.board.push(next); return; }
        for (const l of ["board", "boneyard"]) { const i = d[l].findIndex((x) => x.id === v.id); if (i >= 0) d[l][i] = next; }
      });
    } }, editing ? "Save" : "Add scene");

    const actions = ro ? [h("button", { class: "btn ghost", onclick: () => m.close() }, "Close")] : [
      editing ? h("button", { class: "btn ghost danger-t", onclick: async () => {
        if (!(await confirmBox(`Delete scene ${v.scene || ""}?`))) return;
        m.close(); mutate((d) => { for (const l of ["board", "boneyard"]) d[l] = d[l].filter((x) => x.id !== v.id); });
      } }, "Delete") : null,
      editing ? h("button", { class: "btn ghost", onclick: () => {
        m.close(); mutate((d) => {
          for (const l of ["board", "boneyard"]) { const i = d[l].findIndex((x) => x.id === v.id); if (i >= 0) d[l].splice(i + 1, 0, { ...structuredClone(d[l][i]), id: rid(8) }); }
        }); toast("Scene duplicated");
      } }, "Duplicate") : null,
      editing ? h("button", { class: "btn ghost", onclick: () => {
        m.close(); mutate((d) => {
          const from = d.board.some((x) => x.id === v.id) ? "board" : "boneyard", to = from === "board" ? "boneyard" : "board";
          const i = d[from].findIndex((x) => x.id === v.id); const [it] = d[from].splice(i, 1); d[to].push(it);
        });
      } }, list === "boneyard" ? "To board" : "To boneyard") : null,
      save,
    ];
    const m = modal({ title: editing ? "Breakdown sheet" : "New scene", cls: "wide", body, actions });
  }

  async function castModal(after) {
    const rows = h("div", { class: "cast-list" });
    let cast = structuredClone(data.cast || []);
    const { getUser } = await import("../people.js");
    const members = (await Promise.all((server()?.members || []).map((u) => getUser(u).catch(() => null)))).filter(Boolean);
    const memberSel = (c) => {
      const el = select([["", "Not on PROJECT"], ...members.map((u) => [u.id, u.name])], c.uid || "");
      el.title = "Their PROJECT account — they'll see their shoot days";
      el.addEventListener("change", () => { c.uid = el.value || null; if (el.value && !c.actor) { c.actor = members.find((u) => u.id === el.value)?.name || ""; draw(); } });
      return el;
    };
    const draw = () => rows.replaceChildren(...(cast.length ? cast.slice().sort((a, b) => a.num - b.num).map((c) => h("div", { class: "cast-row" },
      h("span", { class: "cast-num" }, c.num),
      canEdit() ? h("input", { value: c.character, placeholder: "Character", oninput: (e) => { c.character = e.target.value.toUpperCase(); } }) : h("b", {}, c.character),
      canEdit() ? h("input", { value: c.actor || "", placeholder: "Actor (optional)", oninput: (e) => { c.actor = e.target.value; } }) : h("span", { class: "dim" }, c.actor || ""),
      canEdit() && members.length ? memberSel(c) : null,
      canEdit() ? h("button", { class: "icon-btn sm", title: "Remove", onclick: () => { cast = cast.filter((x) => x.id !== c.id); draw(); } }, icon("x")) : null,
    )) : [h("p", { class: "dim small" }, "No cast members yet.")]));
    draw();
    const add = canEdit() ? h("button", { class: "btn ghost sm", onclick: () => {
      const num = Math.max(0, ...cast.map((c) => c.num)) + 1;
      cast.push({ id: rid(6), num, character: "", actor: "" }); draw();
      rows.querySelector(".cast-row:last-child input")?.focus();
    } }, icon("plus"), "Add cast member") : null;
    const save = h("button", { class: "btn primary", onclick: () => {
      const clean = cast.filter((c) => c.character.trim()).map((c) => ({ ...c, character: c.character.trim() }));
      m.close();
      mutate((d) => { d.cast = clean; });
      setTimeout(() => { if (typeof after === "function") after(); }, 50);
    } }, "Save");
    const m = modal({ title: "Cast list", body: h("div", { class: "stack" }, h("p", { class: "dim small" }, "Cast ID numbers show on each strip. Numbers stay the same if you remove someone."), rows, add),
      actions: canEdit() ? [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save] : [h("button", { class: "btn ghost", onclick: () => m.close() }, "Close")] });
  }

  async function doodModal() {
    const { doodTable } = await import("../dood.js");
    const { printNode } = await import("./tool-kit.js");
    const title = server()?.name || "";
    const m = modal({ title: "Day out of Days", cls: "wide dood-modal", body: h("div", { class: "stack" },
      h("p", { class: "dim small" }, "Worked out from the stripboard: which shoot days each cast member works. Link cast to their PROJECT accounts (Cast button) and it shows up in their My shoot days."),
      doodTable(data)),
      actions: [
        h("a", { class: "btn ghost", href: "#/shoots", onclick: () => m.close() }, "My shoot days"),
        h("button", { class: "btn", onclick: () => printNode(h("div", { class: "pp dood-paper" }, doodTable(data, { title })), { landscape: true }) }, icon("file"), "Print"),
        h("button", { class: "btn primary", onclick: () => m.close() }, "Done")] });
  }

  function settingsModal() {
    const start = h("input", { type: "date", value: data.startDate || "" });
    const skip = h("input", { type: "checkbox", checked: data.skipWeekends !== false });
    const save = h("button", { class: "btn primary", onclick: () => { m.close(); mutate((d) => { d.startDate = start.value; d.skipWeekends = skip.checked; }); } }, "Save");
    const m = modal({ title: "Shoot dates", body: h("div", { class: "stack" },
      field("First shoot day", start),
      h("label", { class: "check" }, skip, h("span", {}, h("b", {}, "Skip weekends"), " — Saturdays and Sundays aren't counted as shoot days."))),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save] });
  }

  function printBoard() {
    // always print the clean schedule document
    const was = preview;
    preview = true; render();
    document.body.classList.add("printing-sb");
    setTimeout(() => {
      window.print();
      document.body.classList.remove("printing-sb");
      preview = was; render();
    }, 80);
  }
}
