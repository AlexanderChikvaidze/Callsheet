// Connected credits: when a project wraps, its owner credits the team. Credits live at credits/{projectId}_{uid},
// show on everyone's profile, and link to the finished film in the Screening room.
import { db, collection, doc, query, where, getDoc, getDocs, writeBatch, updateDoc, deleteDoc, onSnapshot, serverTimestamp } from "./fb.js";
import { h, icon, modal, busy, fail, toast, confirmBox, empty, avatar, select, authorOf } from "./ui.js";
import { getUser, notify, refreshAvatars } from "./people.js";
import { state } from "./state.js";

const creditId = (pid, uid) => `${pid}_${uid}`;

/** "Wrap & credit" — the project owner confirms who did what. */
export async function wrapModal(ctx, p) {
  const body = h("div", { class: "stack" }, h("div", { class: "dim" }, "Gathering your team…"));
  let people = [], films = [];
  const year = h("input", { type: "number", min: 1950, max: 2100, value: p.year || new Date().getFullYear(), inputmode: "numeric" });
  const go = h("button", { class: "btn primary", disabled: true, onclick: save }, "Credit everyone");
  const m = modal({ title: `Wrap “${p.title}”`, cls: "wide", body, actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });

  try { ({ people, films } = await gather(ctx, p)); }
  catch (e) { body.replaceChildren(h("p", { class: "danger-t" }, e.message)); return; }

  const list = h("div", { class: "wrap-list" });
  const drawList = () => list.replaceChildren(...people.map((x) => {
    const on = h("input", { type: "checkbox", checked: x.on });
    on.addEventListener("change", () => { x.on = on.checked; row.classList.toggle("off", !x.on); });
    const role = h("input", { value: x.role, placeholder: "Role (DP, Actor — Rami…)", maxlength: 60 });
    role.addEventListener("input", () => { x.role = role.value; });
    const row = h("div", { class: `wrap-row ${x.on ? "" : "off"}` },
      h("label", { class: "wrap-who" }, on, avatar(x.user, 34), h("span", {}, h("b", {}, x.user.name), x.source ? h("small", {}, x.source) : null)), role);
    return row;
  }));
  drawList();
  const filmSel = films.length ? select([["", "No film yet"], ...films.map((f) => [f.id, f.title])], films.find((f) => f.projectId === p.id)?.id || "") : null;

  body.replaceChildren(
    h("p", { class: "muted" }, "Everyone you tick gets this credit on their profile and a notification. You can come back and change it any time."),
    list,
    h("div", { class: "grid2" },
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Year"), year),
      filmSel ? h("label", { class: "field" }, h("span", { class: "field-label" }, "Finished film in Screening"), filmSel)
        : h("div", { class: "field" }, h("span", { class: "field-label" }, "Finished film"), h("a", { class: "linkish", href: "#/screening/new", onclick: () => m.close() }, "Submit it to Screening first"))));
  go.disabled = false;

  async function save() {
    const chosen = people.filter((x) => x.on && x.role.trim());
    if (!chosen.length) return toast("Tick at least one person with a role");
    busy(go, true, "Crediting…");
    try {
      const existing = await getDocs(query(collection(db, "credits"), where("projectId", "==", p.id)));
      const had = new Set(existing.docs.map((d) => d.data().uid));
      const b = writeBatch(db);
      const y = +year.value || new Date().getFullYear();
      chosen.forEach((x) => b.set(doc(db, "credits", creditId(p.id, x.user.id)), {
        uid: x.user.id, user: authorOf(x.user), role: x.role.trim().slice(0, 60), kind: x.kind || "crew",
        projectId: p.id, projectTitle: p.title, projectType: p.type || "", year: y,
        grantedBy: ctx.uid, createdAt: serverTimestamp(),
      }));
      // unticked people lose the credit
      existing.docs.filter((d) => !chosen.some((x) => x.user.id === d.data().uid)).forEach((d) => b.delete(d.ref));
      b.update(doc(db, "projects", p.id), { status: "closed", wrapped: true, year: y });
      await b.commit();
      if (filmSel?.value) await updateDoc(doc(db, "films", filmSel.value), { projectId: p.id }).catch(() => {});
      await Promise.all(chosen.filter((x) => x.user.id !== ctx.uid && !had.has(x.user.id))
        .map((x) => notify(x.user.id, { kind: "credit", projectId: p.id, projectTitle: p.title, role: x.role.trim() })));
      m.close(); toast(`That's a wrap — ${chosen.length} credit${chosen.length === 1 ? "" : "s"} added`);
    } catch (e) { fail(e); busy(go, false); }
  }
}

async function gather(ctx, p) {
  const byId = new Map();
  const add = (uid, role, source, kind = "crew", on = true) => {
    if (!uid) return;
    const cur = byId.get(uid);
    if (cur) { if (!cur.role && role) cur.role = role; return; }
    byId.set(uid, { uid, role: role || "", source, kind, on });
  };
  const prev = await getDocs(query(collection(db, "credits"), where("projectId", "==", p.id))).catch(() => null);
  prev?.docs.forEach((d) => add(d.data().uid, d.data().role, "Credited", d.data().kind));
  let server = null;
  if (p.serverId) { try { const s = await getDoc(doc(db, "servers", p.serverId)); server = s.exists() ? s.data() : null; } catch {} }
  add(ctx.uid, server?.roles?.[ctx.uid] || "Director", "You");
  // cast linked on the stripboard
  if (p.serverId) {
    try {
      const sch = (await getDoc(doc(db, "servers", p.serverId, "schedule", "main"))).data();
      (sch?.cast || []).filter((c) => c.uid).forEach((c) => add(c.uid, `Actor — ${titleCase(c.character)}`, "Cast list", "cast"));
    } catch {}
  }
  // positions on the server
  Object.entries(server?.roles || {}).forEach(([uid, role]) => add(uid, role, "Server position", /^(actor|actress|cast|lead)/i.test(role) ? "cast" : "crew"));
  // accepted applicants
  try {
    const apps = await getDocs(query(collection(db, "projects", p.id, "applications"), where("status", "==", "accepted")));
    apps.docs.forEach((d) => {
      const a = d.data();
      const isCast = (p.roles || []).find((r) => r.title === a.role)?.kind === "cast";
      const base = (a.role || "").replace(/\s*\(.*\)\s*$/, "").replace(/^Lead\s*—\s*/i, "").trim();
      add(a.applicantId, isCast ? `Actor — ${titleCase(base)}` : base, "Accepted application", isCast ? "cast" : "crew");
    });
  } catch {}
  // anyone else on the server, unticked
  (server?.members || []).forEach((uid) => add(uid, "", "Server member", "crew", false));
  const people = (await Promise.all([...byId.values()].map(async (x) => ({ ...x, user: await getUser(x.uid) })))).filter((x) => x.user);
  people.sort((a, b) => (b.on - a.on) || (a.uid === ctx.uid ? -1 : b.uid === ctx.uid ? 1 : 0));
  const films = (await getDocs(query(collection(db, "films"), where("ownerId", "==", ctx.uid))).catch(() => ({ docs: [] }))).docs.map((d) => ({ id: d.id, ...d.data() }));
  return { people, films };
}
const titleCase = (s = "") => s.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, a, b) => a + b.toUpperCase());

// ── profile ───────────────────────────────────────────────────
export function watchCredits(uid, cb) {
  return onSnapshot(query(collection(db, "credits"), where("uid", "==", uid)), async (s) => {
    const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    // find finished films for these projects
    const pids = [...new Set(list.map((c) => c.projectId))];
    const films = new Map();
    for (let i = 0; i < pids.length; i += 30) {
      try { (await getDocs(query(collection(db, "films"), where("projectId", "in", pids.slice(i, i + 30))))).docs.forEach((d) => films.set(d.data().projectId, { id: d.id, ...d.data() })); } catch {}
    }
    list.forEach((c) => { c.film = films.get(c.projectId) || null; });
    cb(list.sort((a, b) => (b.year || 0) - (a.year || 0) || (a.projectTitle || "").localeCompare(b.projectTitle || "")));
  }, () => cb([]));
}

export function creditsList(credits, { isMe } = {}) {
  if (!credits.length) return empty(isMe ? "No credits yet" : "No credits yet", isMe ? "When a project you worked on wraps, its owner can credit you and it shows up here." : "");
  const years = new Map();
  credits.forEach((c) => { const y = c.year || "—"; if (!years.has(y)) years.set(y, []); years.get(y).push(c); });
  return h("div", { class: "credits" }, [...years.entries()].map(([y, cs]) => h("div", { class: "credit-year" },
    h("div", { class: "cy" }, y),
    h("div", { class: "cy-list" }, cs.map((c) => h("div", { class: "pcredit" },
      h("a", { class: "pc-main", href: c.film ? `#/screening/${c.film.id}` : `#/board/${c.projectId}` },
        c.film?.poster || c.film?.thumb ? h("img", { class: "pc-poster", src: c.film.poster || c.film.thumb, alt: "" }) : h("span", { class: "pc-poster none" }, icon("film")),
        h("div", { class: "grow" }, h("b", {}, c.projectTitle), h("div", { class: "dim small" }, [c.role, c.projectType].filter(Boolean).join(" · "))),
        c.film ? h("span", { class: "pc-watch" }, icon("play"), "Watch") : null),
      isMe ? h("button", { class: "icon-btn sm", title: "Remove from my profile", onclick: async () => {
        if (!(await confirmBox(`Remove the ${c.projectTitle} credit from your profile?`, "Remove"))) return;
        deleteDoc(doc(db, "credits", c.id)).catch(fail);
      } }, icon("x")) : null))))));
}

/** People credited on a project — for its page and its film page. */
export function projectCredits(projectId, ctx, { title = "Credits" } = {}) {
  const el = h("section", { class: "proj-credits", hidden: true });
  const unsub = onSnapshot(query(collection(db, "credits"), where("projectId", "==", projectId)), (s) => {
    const cs = s.docs.map((d) => d.data()).sort((a, b) => (a.kind === "cast") - (b.kind === "cast") || a.role.localeCompare(b.role));
    el.hidden = !cs.length;
    el.replaceChildren(h("h2", { class: "sec-h" }, title, h("span", { class: "dim small" }, " on PROJECT")),
      h("div", { class: "credit-grid" }, cs.map((c) => h("a", { class: "credit linked", href: `#/u/${c.user?.handle || ""}` },
        avatar({ ...c.user, id: c.uid }, 36), h("span", {}, h("small", {}, c.role), h("b", {}, c.user?.name || ""))))));
    refreshAvatars(el);
  }, () => {});
  ctx?.track(unsub);
  return el;
}
