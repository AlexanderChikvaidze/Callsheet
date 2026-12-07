// Screening room: finished films from the community. Films play from YouTube / Vimeo / Drive (free to host).
import { db, collection, doc, query, orderBy, limit, onSnapshot, addDoc, updateDoc, deleteDoc, getDocs, where, serverTimestamp, uploadFile } from "../fb.js";
import { h, icon, avatar, modal, field, select, busy, fail, toast, confirmBox, empty, errorBox, authorOf, pickFile, compressToBudget, chips, founderMark, skeleton } from "../ui.js";
import { parseVideo, thumbFor, cinema, videoThumb, providerName, VIDEO_HINT } from "../media.js";
import { navigate, state } from "../state.js";
import { refreshAvatars } from "../people.js";
import { CRAFTS } from "../config.js";
import { adminDelete } from "../admin.js";
import { projectCredits } from "../credits.js";

const GENRES = ["Drama", "Comedy", "Thriller", "Horror", "Sci-Fi", "Action", "Romance", "Documentary", "Experimental", "Animation", "Music Video"];
const fmtRuntime = (m) => m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + "m" : ""}`.trim() : `${m} min`) : "";
const metaOf = (f) => [f.year, fmtRuntime(+f.runtime), f.genre].filter(Boolean).join(" · ");
const posterSrc = (f) => f.poster || f.thumb || null;

export function renderScreening(view, ctx, args = []) {
  view.classList.add("screening-view");
  if (args[0] && args[0] !== "new") return filmPage(view, ctx, args[0]);
  listPage(view, ctx);
  if (args[0] === "new") { history.replaceState(null, "", "#/screening"); filmModal(ctx); }
}

// ── grid of posters (also used on profiles) ──────────────────
export function filmGrid(films) {
  return h("div", { class: "film-grid" }, films.map((f, i) => h("a", { class: "film-card", href: `#/screening/${f.id}`, style: { "--i": Math.min(i, 20) } },
    h("div", { class: "poster" }, posterSrc(f) ? h("img", { src: posterSrc(f), alt: "", loading: "lazy", class: f.poster ? "" : "from-video" }) : h("span", { class: "poster-fallback" }, f.title),
      h("span", { class: "poster-play" }, icon("play"))),
    h("b", { class: "clamp1" }, f.title),
    h("small", { class: "dim" }, metaOf(f)))));
}

function listPage(view, ctx) {
  let films = [], genre = "All";
  const hero = h("div", { class: "sc-hero-wrap" });
  const filters = chips(["All", ...GENRES], ["All"], { single: true });
  filters.el.classList.add("sc-genres");
  filters.el.addEventListener("change", () => { genre = filters.value()[0]; drawGrid(); });
  const grid = h("div", { class: "sc-grid" }, skeleton("card", 3));
  view.append(
    h("header", { class: "view-head pad-x" }, h("div", { class: "row between", style: { width: "100%" } },
      h("h1", {}, "Screening"),
      h("button", { class: "btn primary", onclick: () => filmModal(ctx) }, icon("plus"), h("span", {}, "Submit a film")))),
    hero, h("div", { class: "pad-x" }, filters.el, grid));

  ctx.track(onSnapshot(query(collection(db, "films"), orderBy("createdAt", "desc"), limit(200)), (snap) => {
    films = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    drawHero(); drawGrid();
  }, (e) => grid.replaceChildren(errorBox(e))));

  function drawHero() {
    const f = films[0];
    if (!f) { hero.replaceChildren(); return; }
    hero.replaceChildren(h("section", { class: "sc-hero" },
      posterSrc(f) ? h("div", { class: "sc-hero-bg", style: { backgroundImage: `url("${posterSrc(f)}")` } }) : null,
      h("div", { class: "sc-hero-in pad-x" },
        h("span", { class: "sc-now" }, h("i"), "Now screening"),
        h("h2", {}, f.title),
        h("div", { class: "sc-meta" }, metaOf(f), f.owner?.name ? ` · by ${f.owner.name}` : ""),
        f.logline ? h("p", { class: "clamp2" }, f.logline) : null,
        h("div", { class: "row gap-s" },
          h("button", { class: "btn white", onclick: () => watch(f) }, icon("play"), "Watch"),
          h("a", { class: "btn glass", href: `#/screening/${f.id}` }, "Details")))));
  }
  function drawGrid() {
    const list = films.filter((f) => genre === "All" || f.genre === genre);
    grid.replaceChildren(list.length ? filmGrid(list)
      : empty(films.length ? `No ${genre.toLowerCase()} films yet` : "The screening room is empty", films.length ? "" : "Be the first to screen your film. Paste a YouTube or Vimeo link.",
        films.length ? null : h("button", { class: "btn primary", onclick: () => filmModal(ctx) }, "Submit a film")));
  }
}

export function watch(f) {
  const v = parseVideo(f.video?.url);
  if (!v) return toast("This film's link doesn't work anymore", "err");
  cinema(v, { title: f.title, sub: [metaOf(f), f.owner?.name ? `by ${f.owner.name}` : ""].filter(Boolean).join(" · ") });
}

function filmPage(view, ctx, id) {
  view.classList.add("film-view");
  const host = h("div", {}, h("div", { class: "pad-x dim" }, "Loading…"));
  view.append(host);
  ctx.track(onSnapshot(doc(db, "films", id), (s) => {
    if (!s.exists()) { host.replaceChildren(h("div", { class: "pad-x" }, empty("Film not found", "It may have been removed.", h("a", { class: "btn", href: "#/screening" }, "Back to Screening")))); return; }
    const f = { id: s.id, ...s.data() };
    const mine = f.ownerId === ctx.uid;
    const v = parseVideo(f.video?.url);
    host.replaceChildren(
      h("section", { class: "fp-hero" },
        posterSrc(f) ? h("div", { class: "fp-bg", style: { backgroundImage: `url("${posterSrc(f)}")` } }) : null,
        h("div", { class: "fp-in pad-x" },
          h("a", { class: "back", href: "#/screening" }, icon("back"), "Screening"),
          h("div", { class: "fp-top" },
            h("div", { class: "poster fp-poster" }, posterSrc(f) ? h("img", { src: posterSrc(f), alt: "", class: f.poster ? "" : "from-video" }) : h("span", { class: "poster-fallback" }, f.title)),
            h("div", { class: "fp-info" },
              h("h1", {}, f.title),
              h("div", { class: "sc-meta" }, metaOf(f)),
              f.laurels?.length ? h("div", { class: "laurels" }, f.laurels.map((l) => h("span", { class: "laurel" }, h("i", { class: "lw l" }), h("span", {}, l), h("i", { class: "lw r" })))) : null,
              f.logline ? h("p", { class: "fp-log" }, f.logline) : null,
              h("div", { class: "row gap-s wrap" },
                v ? h("button", { class: "btn white lg", onclick: () => watch(f) }, icon("play"), "Watch film") : null,
                mine ? h("button", { class: "btn glass", onclick: () => filmModal(ctx, f) }, icon("edit"), "Edit") : null,
                mine ? h("button", { class: "icon-btn glass", title: "Delete", onclick: async () => {
                  if (!(await confirmBox(`Remove “${f.title}” from the Screening room?`, "Remove"))) return;
                  await deleteDoc(doc(db, "films", f.id)).catch(fail); navigate("/screening");
                } }, icon("trash")) : adminDelete("film", doc(db, "films", f.id), { after: () => navigate("/screening") })),
              h("div", { class: "fp-by" }, "Screened by ", h("a", { href: f.owner?.handle ? `#/u/${f.owner.handle}` : "#/screening" }, avatar({ ...f.owner, id: f.ownerId }, 22), h("b", {}, f.owner?.name || "Someone")), founderMark(f.ownerId)),
              v ? h("div", { class: "dim small" }, `Plays from ${providerName(v)}`) : null)))),
      f.projectId ? h("div", { class: "pad-x fp-credits" }, projectCredits(f.projectId, ctx, { title: "Cast & crew" })) : null,
      f.credits?.length ? h("section", { class: "pad-x fp-credits" }, h("h2", { class: "sec-h" }, "Credits"),
        h("div", { class: "credit-grid" }, f.credits.map((c) => {
          const handle = (c.handle || "").replace(/^@/, "").trim();
          const inner = [h("small", {}, c.role), h("b", {}, c.name || (handle ? "@" + handle : ""))];
          return handle ? h("a", { class: "credit", href: `#/u/${handle.toLowerCase()}` }, ...inner, icon("back", "chev")) : h("div", { class: "credit" }, ...inner);
        }))) : null);
    refreshAvatars(host);
  }, (e) => host.replaceChildren(errorBox(e))));
}

// ── submit / edit ─────────────────────────────────────────────
export function filmModal(ctx, f = null) {
  const me = ctx.me || state.profile;
  const link = h("input", { value: f?.video?.url || "", placeholder: "https://youtu.be/… or https://vimeo.com/…" });
  const prev = h("div", { class: "film-prev" });
  const title = h("input", { value: f?.title || "", maxlength: 100, placeholder: "Title" });
  const logline = h("textarea", { rows: 3, maxlength: 300, placeholder: "One or two sentences about the film" });
  logline.value = f?.logline || "";
  const year = h("input", { type: "number", min: 1900, max: 2100, value: f?.year || new Date().getFullYear(), inputmode: "numeric" });
  const runtime = h("input", { type: "number", min: 1, max: 600, value: f?.runtime || "", placeholder: "12", inputmode: "numeric" });
  const genre = select(GENRES, f?.genre || "Drama");
  let poster = f?.poster || null, posterBusy = false;
  const posterBox = h("div", { class: "poster-pick" });
  const drawPoster = () => posterBox.replaceChildren(
    h("div", { class: "poster sm" }, poster ? h("img", { src: poster, alt: "" }) : posterBusy ? h("span", { class: "spin" }) : h("span", { class: "poster-fallback" }, "2 : 3")),
    h("div", { class: "stack-s" },
      h("button", { class: "btn sm", type: "button", onclick: pickPoster }, icon("image"), poster ? "Change poster" : "Upload poster"),
      poster ? h("button", { class: "linkish", type: "button", onclick: () => { poster = null; drawPoster(); } }, "Use a frame from the video instead") : h("small", { class: "dim" }, "Optional. Without one we use a frame from the video.")));
  async function pickPoster() {
    const file = await pickFile("image/*");
    if (!file) return;
    posterBusy = true; drawPoster();
    try { const c = await compressToBudget(file, 260000, 900); poster = await uploadFile(`films/${me.id}/${Date.now()}.jpg`, c.blob); }
    catch (e) { fail(e); }
    posterBusy = false; drawPoster();
  }
  drawPoster();

  const credits = (f?.credits || [{ role: "Director", name: me.name, handle: me.handle }]).map((c) => ({ ...c }));
  const crEl = h("div", { class: "cr-rows" });
  const drawCredits = () => crEl.replaceChildren(
    ...credits.map((c, i) => h("div", { class: "cr-row film" },
      inp(c, "role", "Role (DP, Editor…)", 40, "crafts-list"), inp(c, "name", "Name", 60), inp(c, "handle", "@handle (optional)", 21),
      h("button", { class: "icon-btn sm", type: "button", title: "Remove", onclick: () => { credits.splice(i, 1); drawCredits(); } }, icon("x")))),
    credits.length < 40 ? h("button", { class: "btn ghost sm", type: "button", onclick: () => { credits.push({ role: "", name: "", handle: "" }); drawCredits(); crEl.querySelector(".cr-row:last-of-type input")?.focus(); } }, icon("plus"), "Add credit") : null);
  function inp(obj, key, ph, max, list) {
    const el = h("input", { value: obj[key] || "", placeholder: ph, maxlength: max, list });
    el.addEventListener("input", () => { obj[key] = el.value; });
    return el;
  }
  drawCredits();
  if (!document.getElementById("crafts-list")) document.body.append(h("datalist", { id: "crafts-list" }, CRAFTS.map((c) => h("option", { value: c }))));
  const projSel = h("select", {}, h("option", { value: "" }, "Not linked"));
  getDocs(query(collection(db, "projects"), where("ownerId", "==", me.id))).then((s) => {
    s.docs.forEach((d) => projSel.append(h("option", { value: d.id }, d.data().title)));
    projSel.value = f?.projectId || "";
  }).catch(() => {});
  const laurels = h("textarea", { rows: 2, maxlength: 600, placeholder: "One per line, e.g. Official Selection — Brooklyn Film Festival 2026" });
  laurels.value = (f?.laurels || []).join("\n");

  const syncPrev = () => {
    const v = parseVideo(link.value);
    prev.replaceChildren(...(v ? [videoThumb(v, { onPlay: () => cinema(v, { title: title.value || "Preview" }), label: providerName(v) })]
      : link.value.trim() ? [h("span", { class: "small danger-t" }, "That link won't play here. Use YouTube, Vimeo or Google Drive.")] : []));
  };
  link.addEventListener("input", syncPrev);
  syncPrev();

  const save = h("button", { class: "btn primary", onclick: async () => {
    const v = parseVideo(link.value);
    if (!v) return toast("Paste a YouTube, Vimeo or Google Drive link", "err");
    if (!title.value.trim()) return title.focus();
    if (posterBusy) return toast("Wait for the poster to finish");
    busy(save, true, f ? "Saving…" : "Submitting…");
    try {
      const data = {
        title: title.value.trim().slice(0, 100), logline: logline.value.trim(), year: +year.value || null, runtime: +runtime.value || null, genre: genre.value,
        video: { provider: v.provider, id: v.id, hash: v.hash || "", url: v.url }, poster: poster || null, thumb: (await thumbFor(v)) || null,
        credits: credits.map((c) => ({ role: (c.role || "").trim(), name: (c.name || "").trim(), handle: (c.handle || "").replace(/^@/, "").trim().toLowerCase() })).filter((c) => c.role || c.name),
        laurels: laurels.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 12),
        projectId: projSel.value || null,
        updatedAt: serverTimestamp(),
      };
      if (f) { await updateDoc(doc(db, "films", f.id), data); m.close(); toast("Saved"); }
      else {
        const ref = await addDoc(collection(db, "films"), { ...data, ownerId: me.id, owner: authorOf(me), createdAt: serverTimestamp() });
        m.close(); toast("Your film is in the Screening room"); navigate(`/screening/${ref.id}`);
      }
    } catch (e) { fail(e); busy(save, false); }
  } }, f ? "Save" : "Submit film");

  const m = modal({
    title: f ? "Edit film" : "Submit a film", cls: "wide",
    body: h("div", { class: "stack" },
      field("Film link", h("div", { class: "stack-s" }, link, prev), VIDEO_HINT),
      field("Title", title),
      field("Logline", logline),
      h("div", { class: "grid3" }, field("Year", year), field("Runtime (minutes)", runtime), field("Genre", genre)),
      field("Poster", posterBox),
      field("Credits", crEl, "Add an @handle to link someone's PROJECT profile."),
      field("Festivals & awards", laurels),
      field("Made on PROJECT?", projSel, "Link the project and everyone credited on it shows up on the film page.")),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save],
  });
  setTimeout(() => (f ? title : link).focus(), 60);
}

/** For account deletion. */
export async function myFilmRefs(uid) {
  const s = await getDocs(query(collection(db, "films"), where("ownerId", "==", uid)));
  return s.docs.map((d) => d.ref);
}
