// Call Board: project listings with scripts, cast & crew roles.
import {
  db, collection, doc, getDoc, query, orderBy, limit, onSnapshot, setDoc, updateDoc, serverTimestamp, uploadFile,
} from "../fb.js";
import { h, icon, avatar, modal, field, select, chips, busy, fail, toast, empty, errorBox, plural, ago, authorOf, compressImage, skeleton } from "../ui.js";
import { PROJECT_TYPES, CITIES, COMPENSATION, CRAFTS, USE_STORAGE } from "../config.js";
import { navigate } from "../state.js";
import { createServer } from "./servers.js";

export function renderBoard(view, ctx) {
  view.classList.add("pad-view", "board-view");
  let all = [], myApps = [];
  const f = { kind: "All", type: "", campus: "", q: "", closed: false };

  const list = h("div", { class: "calls" }, skeleton("card", 3));
  const kind = chips(["All", "Cast", "Crew", "Mine"], ["All"], { single: true, segmented: true });
  // "Mine" = projects you posted or applied to
  kind.el.addEventListener("change", () => { f.kind = kind.value()[0]; draw(); });
  const type = select([["", "All types"], ...PROJECT_TYPES.map((t) => [t, t])], "");
  type.addEventListener("change", () => { f.type = type.value; draw(); });
  const campus = select([["", "All cities"]], "");
  campus.addEventListener("change", () => { f.campus = campus.value; draw(); });
  const search = h("input", { placeholder: "Search titles, roles…", class: "search" });
  search.addEventListener("input", () => { f.q = search.value.toLowerCase(); draw(); });
  const more = h("div", { class: "filter-more" }, type, campus);
  const moreBtn = h("button", { class: "icon-btn", title: "Filters", onclick: () => { more.classList.toggle("open"); moreBtn.classList.toggle("on"); } }, icon("sliders"));

  view.append(
    h("header", { class: "view-head" },
      h("div", {}, h("h1", {}, "Projects")),
      h("div", { class: "row gap-s" },
        h("a", { class: "btn", href: "#/shoots" }, icon("calendar"), h("span", {}, "My shoot days")),
        h("button", { class: "btn primary", onclick: () => projectModal(ctx) }, icon("plus"), "New"))),
    h("div", { class: "filters" }, kind.el, h("div", { class: "filters-r" }, h("label", { class: "search-wrap" }, icon("search"), search), moreBtn)),
    more,
    list,
  );

  ctx.track(onSnapshot(query(collection(db, "projects"), orderBy("createdAt", "desc"), limit(150)), (snap) => {
    all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    // city filter lists the cities that actually have projects
    const cities = [...new Set(all.map((p) => p.campus).filter(Boolean))].sort();
    campus.replaceChildren(h("option", { value: "" }, "All cities"), ...cities.map((c) => h("option", { value: c, selected: c === f.campus }, c)));
    draw();
  }, (e) => list.replaceChildren(errorBox(e))));
  // Your applications (project ids are kept on your profile, so no special index is needed)
  Promise.all((ctx.me.applied || []).map((pid) => getDoc(doc(db, "projects", pid, "applications", ctx.uid)).catch(() => null)))
    .then((snaps) => { if (!ctx.alive()) return; myApps = snaps.filter((s) => s?.exists()).map((s) => s.data()); draw(); });

  function draw() {
    const appFor = new Map(myApps.map((a) => [a.projectId, a]));
    let items = all.filter((p) => {
      if (f.kind === "Mine") return p.ownerId === ctx.uid || appFor.has(p.id);
      if (p.status === "closed") return false;
      const open = (p.roles || []).filter((r) => !r.filled);
      if (f.kind === "Cast" && !open.some((r) => r.kind === "cast")) return false;
      if (f.kind === "Crew" && !open.some((r) => r.kind === "crew")) return false;
      if (f.type && p.type !== f.type) return false;
      if (f.campus && p.campus !== f.campus) return false;
      if (f.q) {
        const hay = [p.title, p.logline, p.type, p.location, ...(p.roles || []).map((r) => r.title + " " + r.notes)].join(" ").toLowerCase();
        if (!hay.includes(f.q)) return false;
      }
      return true;
    });
    list.replaceChildren(...(items.length
      ? items.map((p, i) => callRow(p, i, appFor.get(p.id), ctx))
      : [empty(f.kind === "Mine" ? "Nothing here yet" : "No calls match", f.kind === "Mine" ? "Projects you post and apply to show up here." : "Try clearing filters, or post the first one.")]));
  }
}

function callRow(p, i, app, ctx) {
  const open = (p.roles || []).filter((r) => !r.filled);
  return h("a", { class: `call ${p.status === "closed" ? "closed" : ""}`, href: `#/board/${p.id}`, onclick: (e) => {
    // the title morphs into the project page's title
    e.currentTarget.querySelector(".call-title").style.viewTransitionName = "proj-title";
  } },
    p.cover ? h("div", { class: "call-cover" }, h("img", { src: p.cover, alt: "", loading: "lazy" })) : null,
    h("div", { class: "call-main" },
      h("div", { class: "call-type" }, [p.type, p.campus].filter(Boolean).join(" · "),
        p.status === "closed" ? h("span", { class: "tag dim" }, "Closed") : null,
        p.ownerId === ctx.uid ? h("span", { class: "tag amber" }, "Your project") : null,
        app ? h("span", { class: `tag st-${app.status}` }, `Applied · ${app.status}`) : null),
      h("h3", { class: "call-title" }, p.title),
      p.logline ? h("p", { class: "call-log" }, p.logline) : null,
      open.length ? h("div", { class: "role-chips" }, open.slice(0, 3).map((r) => h("span", { class: `role-chip ${r.kind}` }, r.title)),
        open.length > 3 ? h("span", { class: "role-chip more" }, `+${open.length - 3}`) : null) : null,
    ),
    h("span", { class: "call-chev" }, icon("back")),
  );
}

/** Create or edit a project listing. */
export function projectModal(ctx, existing = null) {
  const e = existing || {};
  const title = h("input", { value: e.title || "", maxlength: 80, placeholder: "Working title" });
  const type = select(PROJECT_TYPES, e.type || "Short");
  const campus = h("input", { value: e.campus || ctx.me.campus || "", maxlength: 40, placeholder: "City", list: "proj-city-list" });
  const cityList = h("datalist", { id: "proj-city-list" }, CITIES.map((c) => h("option", { value: c })));
  const logline = h("textarea", { rows: 2, maxlength: 300, placeholder: "One sentence. Who wants what, and what's in the way?" }, e.logline || "");
  const synopsis = h("textarea", { rows: 4, maxlength: 3000, placeholder: "Tone, references, format, anything people should know." }, e.synopsis || "");
  const dates = h("input", { value: e.shootDates || "", maxlength: 60, placeholder: "e.g. Jan 18–19 (weekend)" });
  const loc = h("input", { value: e.location || "", maxlength: 80, placeholder: "e.g. Brooklyn, interior apartment" });
  const comp = select(COMPENSATION, e.comp || COMPENSATION[0]);
  let scriptFile = null, coverFile = null;
  const scriptLabel = h("span", { class: "dim small" }, e.scriptName || "No script attached");
  const coverLabel = h("span", { class: "dim small" }, e.cover ? "Cover attached" : "No cover image");
  const scriptInp = h("input", { type: "file", accept: "application/pdf", hidden: true, onchange: () => {
    const f = scriptInp.files[0]; if (!f) return;
    if (f.size > 15 * 1024 * 1024) { toast("Script must be under 15 MB", "err"); return; }
    scriptFile = f; scriptLabel.textContent = f.name;
  } });
  const scriptLink = h("input", { value: !USE_STORAGE ? e.scriptUrl || "" : "", placeholder: "Google Drive / Dropbox link (set to 'anyone with link')" });
  const coverInp = h("input", { type: "file", accept: "image/*", hidden: true, onchange: () => { coverFile = coverInp.files[0] || null; if (coverFile) coverLabel.textContent = coverFile.name; } });

  // Roles editor
  const roles = (e.roles || []).map((r) => ({ ...r }));
  if (!roles.length) roles.push({ kind: "cast", title: "", notes: "", filled: false });
  const rolesEl = h("div", { class: "roles-edit" });
  const drawRoles = () => rolesEl.replaceChildren(...roles.map((r, i) => {
    const k = select([["cast", "Cast"], ["crew", "Crew"]], r.kind, { onchange: (ev) => { r.kind = ev.target.value; } });
    const t = h("input", { value: r.title, maxlength: 60, placeholder: r.kind === "cast" ? "Lead — ELIZABETH (F, 20s)" : "Gaffer", list: "crafts-list", oninput: (ev) => { r.title = ev.target.value; } });
    const n = h("input", { value: r.notes || "", maxlength: 200, placeholder: "Details (optional)", oninput: (ev) => { r.notes = ev.target.value; } });
    return h("div", { class: "role-edit" }, k, t, n, h("button", { type: "button", class: "icon-btn sm", title: "Remove", onclick: () => { roles.splice(i, 1); drawRoles(); } }, icon("x")));
  }));
  drawRoles();
  const dl = h("datalist", { id: "crafts-list" }, CRAFTS.map((c) => h("option", { value: c })));
  const mkServer = h("input", { type: "checkbox", checked: true });

  const save = h("button", { class: "btn primary", onclick: submit }, existing ? "Save changes" : "Post project");
  const m = modal({
    title: existing ? "Edit project" : "Post a project",
    cls: "wide",
    body: h("div", { class: "stack" },
      field("Title", title),
      h("div", { class: "grid3" }, field("Type", type), field("City", campus), field("Pay", comp)), cityList,
      field("Logline", logline),
      field("Synopsis / notes", synopsis),
      h("div", { class: "grid2" }, field("Shoot dates", dates), field("Location", loc)),
      h("div", { class: "field" }, h("span", { class: "field-label" }, "Roles you need"), rolesEl, dl,
        h("button", { type: "button", class: "btn ghost sm", onclick: () => { roles.push({ kind: "crew", title: "", notes: "", filled: false }); drawRoles(); } }, icon("plus"), "Add role")),
      h("div", { class: "grid2" },
        USE_STORAGE
          ? h("div", { class: "field" }, h("span", { class: "field-label" }, "Script (PDF)"), h("div", { class: "file-pick" }, h("button", { type: "button", class: "btn ghost sm", onclick: () => scriptInp.click() }, icon("file"), "Choose PDF"), scriptLabel, scriptInp))
          : field("Script link", scriptLink),
        h("div", { class: "field" }, h("span", { class: "field-label" }, "Cover image"), h("div", { class: "file-pick" }, h("button", { type: "button", class: "btn ghost sm", onclick: () => coverInp.click() }, icon("image"), "Choose image"), coverLabel, coverInp))),
      !existing ? h("label", { class: "check" }, mkServer, h("span", {}, h("b", {}, "Create a group chat (server) for this project"), " — private channels for scheduling, shot list and locations. People you accept are added automatically.")) : null,
    ),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save],
  });

  async function submit() {
    if (!title.value.trim()) { toast("Give it a title", "err"); return title.focus(); }
    const cleanRoles = roles.filter((r) => r.title.trim()).map((r) => ({ kind: r.kind, title: r.title.trim(), notes: (r.notes || "").trim(), filled: !!r.filled }));
    busy(save, true, "Saving…");
    try {
      const me = ctx.me;
      const ref = existing ? doc(db, "projects", existing.id) : doc(collection(db, "projects"));
      const data = {
        title: title.value.trim(), type: type.value, campus: campus.value.trim(), comp: comp.value,
        logline: logline.value.trim(), synopsis: synopsis.value.trim(), shootDates: dates.value.trim(), location: loc.value.trim(),
        roles: cleanRoles, updatedAt: serverTimestamp(),
      };
      if (!USE_STORAGE) {
        const link = scriptLink.value.trim();
        data.scriptUrl = link || null;
        data.scriptName = link ? (link.includes("drive.google") ? "Script on Google Drive" : link.includes("dropbox") ? "Script on Dropbox" : "Script link") : null;
      } else if (scriptFile) {
        data.scriptUrl = await uploadFile(`scripts/${me.id}/${ref.id}-${Date.now()}.pdf`, scriptFile);
        data.scriptName = scriptFile.name;
      }
      if (coverFile) {
        const c = await compressImage(coverFile, 1600, 0.85);
        data.cover = await uploadFile(`covers/${me.id}/${ref.id}-${Date.now()}.jpg`, c.blob);
      }
      if (existing) await updateDoc(ref, data);
      else {
        let serverId = null;
        if (mkServer.checked) serverId = await createServer({ name: data.title, description: data.logline, projectId: ref.id });
        await setDoc(ref, { ...data, ownerId: me.id, owner: authorOf(me), status: "open", serverId, createdAt: serverTimestamp() });
      }
      m.close();
      toast(existing ? "Saved" : "Project posted");
      if (!existing) navigate(`/board/${ref.id}`);
    } catch (err) { fail(err); busy(save, false); }
  }
}
