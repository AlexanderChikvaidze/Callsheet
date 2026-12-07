// Actor profiles: headshots + casting details, stored at actors/{uid} (everyone can see, only you can edit).
import { db, doc, getDoc, setDoc, deleteDoc, serverTimestamp, uploadFile } from "./fb.js";
import { h, icon, modal, field, select, busy, fail, toast, confirmBox, pickFiles, compressToBudget, lightbox, safeUrl, empty } from "./ui.js";
import { parseVideo, videoThumb, cinema, VIDEO_HINT } from "./media.js";

export const MAX_HEADSHOTS = 6;
const UNIONS = ["", "Non-union", "SAG-AFTRA", "SAG-eligible", "Equity", "Other union"];
const GENDERS = ["", "Male", "Female", "Non-binary"];
const SKILLS = ["Singing", "Dancing", "Stage combat", "Stunts", "Martial arts", "Horse riding", "Swimming", "Driving (manual)", "Improv", "Instrument", "Skateboarding", "Sports"];
const LANGS = ["English", "Spanish", "French", "Russian", "Georgian", "Italian", "German", "Portuguese", "Mandarin", "Arabic", "Hindi", "Japanese"];
const ACCENTS = ["General American", "New York", "Southern US", "British (RP)", "London", "Irish", "Scottish", "Australian", "Russian", "Eastern European", "Spanish", "French"];

const cache = new Map();
export async function loadActor(uid, { fresh = false } = {}) {
  if (!fresh && cache.has(uid)) return cache.get(uid);
  let a = null;
  try { const s = await getDoc(doc(db, "actors", uid)); a = s.exists() ? s.data() : null; } catch {}
  cache.set(uid, a);
  return a;
}
export const hasActorProfile = (a) => !!(a && (a.headshots?.length || a.ageMin || a.height || a.reel));

// ── editor ────────────────────────────────────────────────────
/** The actor details form. Used in its own window and inside sign-up. */
export function actorForm(uid, initial = {}) {
  const a = Object.assign({ headshots: [], languages: [], accents: [], skills: [], credits: [] }, initial || {});
  let shots = [...(a.headshots || [])];
  let busyShots = false;

  const grid = h("div", { class: "hs-grid" });
  const drawShots = () => {
    grid.replaceChildren(
      ...shots.map((s, i) => h("div", { class: "hs-cell" },
        h("img", { src: s.url, alt: "" }),
        i === 0 ? h("span", { class: "hs-main" }, "Main") : h("button", { type: "button", class: "hs-star", title: "Make main headshot", onclick: () => { shots.unshift(shots.splice(i, 1)[0]); drawShots(); } }, "Make main"),
        h("button", { type: "button", class: "icon-btn sm hs-x", title: "Remove", onclick: () => { shots.splice(i, 1); drawShots(); } }, icon("x")))),
      shots.length < MAX_HEADSHOTS ? h("button", { type: "button", class: "hs-cell hs-add", onclick: addShots }, busyShots ? h("span", { class: "spin" }) : icon("plus"), h("span", {}, busyShots ? "Adding…" : "Add headshots")) : null);
  };
  async function addShots() {
    const files = [...(await pickFiles("image/*"))].filter((f) => f.type.startsWith("image/")).slice(0, MAX_HEADSHOTS - shots.length);
    if (!files.length) return;
    busyShots = true; drawShots();
    try {
      // the whole profile has to fit in one database document (~1 MB), so each photo gets a share of that
      const budget = Math.floor(780000 / MAX_HEADSHOTS);
      for (const f of files) {
        const c = await compressToBudget(f, budget, 1200);
        shots.push({ url: await uploadFile(`actors/${uid}/${Date.now()}.jpg`, c.blob), w: c.w, h: c.h });
      }
    } catch (e) { fail(e); }
    busyShots = false; drawShots();
  }
  drawShots();

  const ageMin = h("input", { type: "number", min: 1, max: 99, value: a.ageMin || "", placeholder: "20", inputmode: "numeric" });
  const ageMax = h("input", { type: "number", min: 1, max: 99, value: a.ageMax || "", placeholder: "30", inputmode: "numeric" });
  const height = h("input", { value: a.height || "", placeholder: `5'10" or 178 cm`, maxlength: 20 });
  const gender = select(GENDERS.map((g) => [g, g || "Prefer not to say"]), a.gender || "");
  const union = select(UNIONS.map((u) => [u, u || "—"]), a.union || "");
  const languages = tagPicker(LANGS, a.languages, "Add a language");
  const accents = tagPicker(ACCENTS, a.accents, "Add an accent");
  const skills = tagPicker(SKILLS, a.skills, "Add a skill");
  const reel = h("input", { value: a.reel || "", placeholder: "Acting reel link" });
  const rep = h("input", { value: a.rep || "", placeholder: "Agency / manager and contact", maxlength: 120 });
  const credits = h("div", { class: "cr-rows" });
  const creditRows = (a.credits || []).map((c) => ({ ...c }));
  const drawCredits = () => credits.replaceChildren(
    ...creditRows.map((c, i) => h("div", { class: "cr-row" },
      inp(c, "title", "Film / show"), inp(c, "role", "Role"), inp(c, "year", "Year", 4),
      h("button", { type: "button", class: "icon-btn sm", title: "Remove", onclick: () => { creditRows.splice(i, 1); drawCredits(); } }, icon("x")))),
    creditRows.length < 20 ? h("button", { type: "button", class: "btn ghost sm", onclick: () => { creditRows.push({ title: "", role: "", year: "" }); drawCredits(); credits.querySelector(".cr-row:last-of-type input")?.focus(); } }, icon("plus"), "Add credit") : null);
  function inp(obj, key, ph, max = 60) {
    const el = h("input", { value: obj[key] || "", placeholder: ph, maxlength: max });
    el.addEventListener("input", () => { obj[key] = el.value; });
    return el;
  }
  drawCredits();

  const el = h("div", { class: "stack actor-form" },
    field(`Headshots (up to ${MAX_HEADSHOTS})`, grid, "The first one is your main headshot."),
    h("div", { class: "grid3" },
      field("Playing age", h("div", { class: "age-range" }, ageMin, h("span", {}, "to"), ageMax)),
      field("Height", height), field("Gender", gender)),
    h("div", { class: "grid2" }, field("Union", union), field("Representation", rep)),
    field("Languages", languages.el), field("Accents", accents.el), field("Skills", skills.el),
    field("Acting reel", reel, VIDEO_HINT),
    field("Credits", credits));

  async function save() {
    if (busyShots) throw new Error("Wait for the photos to finish.");
    const lo = Math.round(+ageMin.value) || null, hi = Math.round(+ageMax.value) || null;
    const data = {
      headshots: shots, ageMin: lo && hi ? Math.min(lo, hi) : lo, ageMax: lo && hi ? Math.max(lo, hi) : hi,
      height: height.value.trim(), gender: gender.value, union: union.value,
      languages: languages.value(), accents: accents.value(), skills: skills.value(),
      reel: reel.value.trim(), rep: rep.value.trim(),
      credits: creditRows.map((c) => ({ title: (c.title || "").trim(), role: (c.role || "").trim(), year: (c.year || "").trim() })).filter((c) => c.title),
      updatedAt: serverTimestamp(),
    };
    try { await setDoc(doc(db, "actors", uid), data); }
    catch (e) { throw /longer than|exceeds|size/i.test(e.message || "") ? new Error("Too much photo data. Remove a headshot or two and try again.") : e; }
    cache.set(uid, data);
    return data;
  }
  return { el, save, isEmpty: () => !shots.length && !ageMin.value && !ageMax.value && !height.value.trim() && !reel.value.trim() };
}

export async function actorEditor(me, { onSaved, intro } = {}) {
  const a = await loadActor(me.id, { fresh: true });
  const form = actorForm(me.id, a);
  const save = h("button", { class: "btn primary", onclick: async () => {
    busy(save, true, "Saving…");
    try { const data = await form.save(); m.close(); toast("Actor profile saved"); onSaved?.(data); }
    catch (e) { busy(save, false); fail(e); }
  } }, "Save");
  const m = modal({
    title: "Actor profile", cls: "wide actor-edit",
    body: h("div", { class: "stack" },
      h("p", { class: "muted small" }, intro || "Shown on your profile under Casting, and next to your self-tape when you apply for a role."),
      form.el),
    actions: [
      hasActorProfile(a) ? h("button", { class: "btn ghost danger-t", onclick: async () => {
        if (!(await confirmBox("Remove your actor profile? Your headshots and details will be deleted."))) return;
        await deleteDoc(doc(db, "actors", me.id)).catch(fail); cache.set(me.id, null); m.close(); onSaved?.(null);
      } }, "Remove") : h("button", { class: "btn ghost", onclick: () => m.close() }, intro ? "Later" : "Cancel"),
      save],
  });
}

function tagPicker(presets, selected = [], placeholder) {
  const set = new Set(selected || []);
  const el = h("div", { class: "tagpick" });
  const add = h("input", { placeholder, maxlength: 30 });
  add.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== ",") return;
    e.preventDefault();
    const v = add.value.trim().replace(/,$/, "");
    if (v && set.size < 20) { set.add(v); add.value = ""; draw(); el.querySelector("input")?.focus(); }
  });
  const draw = () => el.replaceChildren(
    h("div", { class: "chips" }, [...new Set([...presets, ...set])].map((t) => h("button", {
      type: "button", class: `chip ${set.has(t) ? "on" : ""}`,
      onclick: () => { set.has(t) ? set.delete(t) : set.add(t); draw(); },
    }, t))), add);
  draw();
  return { el, value: () => [...set] };
}

// ── what everyone sees ────────────────────────────────────────
export function playingAge(a) {
  if (!a) return "";
  if (a.ageMin && a.ageMax) return a.ageMin === a.ageMax ? `${a.ageMin}` : `${a.ageMin}–${a.ageMax}`;
  return a.ageMin ? `${a.ageMin}+` : a.ageMax ? `up to ${a.ageMax}` : "";
}
function stats(a) {
  return [["Playing age", playingAge(a)], ["Height", a.height], ["Gender", a.gender], ["Union", a.union]].filter(([, v]) => v);
}

/** Casting tab on a profile. */
export function castingSection(u, a, { isMe, onEdit } = {}) {
  if (!hasActorProfile(a)) {
    return isMe
      ? empty("Add your actor profile", "Headshots, playing age, skills and your reel. Directors see it on your profile and with your self-tapes.", h("button", { class: "btn primary", onclick: onEdit }, icon("plus"), "Set up actor profile"))
      : empty("No actor profile", "");
  }
  const shots = a.headshots || [];
  const big = shots[0] ? h("img", { class: "hs-big", src: shots[0].url, alt: `${u.name} headshot`, onclick: (e) => lightbox(e.currentTarget) }) : null;
  const reel = parseVideo(a.reel);
  const tags = (label, list) => list?.length ? h("div", { class: "cast-tags" }, h("span", { class: "cast-l" }, label), h("div", { class: "chips static" }, list.map((x) => h("span", { class: "chip" }, x)))) : null;
  return h("div", { class: "casting" },
    h("div", { class: "cast-shots" },
      big,
      shots.length > 1 ? h("div", { class: "hs-thumbs" }, shots.map((s, i) => h("img", {
        src: s.url, alt: "", class: i === 0 ? "on" : "",
        onclick: (e) => { big.src = s.url; e.currentTarget.parentNode.querySelectorAll("img").forEach((x) => x.classList.toggle("on", x === e.currentTarget)); },
      }))) : null),
    h("div", { class: "cast-info" },
      isMe ? h("button", { class: "btn sm cast-edit", onclick: onEdit }, icon("edit"), "Edit") : null,
      h("div", { class: "cast-stats" }, stats(a).map(([k, v]) => h("div", {}, h("small", {}, k), h("b", {}, v)))),
      tags("Languages", a.languages), tags("Accents", a.accents), tags("Skills", a.skills),
      reel ? h("div", { class: "cast-reel" }, h("span", { class: "cast-l" }, "Reel"), videoThumb(reel, { onPlay: () => cinema(reel, { title: `${u.name} — reel` }) })) :
        safeUrl(a.reel) ? h("a", { class: "tag-link", href: safeUrl(a.reel), target: "_blank", rel: "noopener noreferrer" }, icon("link"), "Acting reel") : null,
      a.rep ? h("div", { class: "cast-rep" }, h("span", { class: "cast-l" }, "Representation"), h("div", {}, a.rep)) : null,
      a.credits?.length ? h("div", { class: "cast-credits" }, h("span", { class: "cast-l" }, "Credits"),
        h("table", {}, a.credits.map((c) => h("tr", {}, h("td", {}, h("b", {}, c.title)), h("td", { class: "dim" }, c.role), h("td", { class: "dim mono" }, c.year))))) : null));
}

/** Compact card shown next to a self-tape. */
export function actorCard(u, a) {
  const shots = a?.headshots || [];
  return h("div", { class: "actor-card" },
    shots[0] ? h("img", { class: "ac-shot", src: shots[0].url, alt: "", onclick: (e) => lightbox(e.currentTarget) }) : null,
    shots.length > 1 ? h("div", { class: "ac-more" }, shots.slice(1, 4).map((s) => h("img", { src: s.url, alt: "", onclick: (e) => lightbox(e.currentTarget) }))) : null,
    h("div", { class: "ac-name" }, h("b", {}, u.name), u.handle ? h("a", { href: `#/u/${u.handle}`, class: "dim small" }, `@${u.handle}`) : null),
    a ? h("div", { class: "cast-stats compact" }, stats(a).map(([k, v]) => h("div", {}, h("small", {}, k), h("b", {}, v)))) : h("p", { class: "dim small" }, "No actor profile yet."),
    a?.skills?.length ? h("div", { class: "dim small" }, a.skills.slice(0, 6).join(" · ")) : null);
}
