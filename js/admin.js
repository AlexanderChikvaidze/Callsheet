// Admin powers for the founder account (FOUNDERS in config.js). The database rules enforce all of this —
// the founder's UID is also written into firestore.rules (isAdmin), so nobody else can do these things.
import { db, collection, doc, query, where, orderBy, limit, getDoc, getDocs, setDoc, deleteDoc, onSnapshot, writeBatch, serverTimestamp } from "./fb.js";
import { h, icon, modal, toast, fail, busy, confirmBox, empty, errorBox, ago, avatar, chips } from "./ui.js";
import { FOUNDERS } from "./config.js";
import { state } from "./state.js";

export const isAdmin = (uid = state.profile?.id || state.user?.uid) => !!uid && FOUNDERS.includes(uid);

// ── bans ──────────────────────────────────────────────────────
export async function isBanned(uid) {
  try { return (await getDoc(doc(db, "bans", uid))).exists(); } catch { return false; }
}
export async function banUser(p) {
  const reason = h("input", { placeholder: "Reason (only you see this)", maxlength: 200 });
  const wipe = h("input", { type: "checkbox", checked: true });
  const go = h("button", { class: "btn danger", onclick: async () => {
    busy(go, true, "Banning…");
    try {
      await setDoc(doc(db, "bans", p.id), { name: p.name || "", handle: p.handle || "", reason: reason.value.trim(), by: state.profile.id, at: serverTimestamp() });
      let n = 0;
      if (wipe.checked) n = await removeContentBy(p.id);
      m.close(); toast(`${p.name} is banned${wipe.checked ? ` · ${n} post${n === 1 ? "" : "s"} and films removed` : ""}`);
    } catch (e) { fail(e); busy(go, false); }
  } }, "Ban");
  const m = modal({ title: `Ban ${p.name}?`, body: h("div", { class: "stack" },
    h("p", { class: "muted" }, "They can still sign in, but they can't post, comment, message, apply or create anything. You can unban them any time from the Admin page."),
    reason,
    h("label", { class: "check" }, wipe, h("span", {}, h("b", {}, "Also remove their posts, films and project listings")))),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
}
export async function unbanUser(uid, name = "them") {
  if (!(await confirmBox(`Unban ${name}?`, "Unban", false))) return;
  try { await deleteDoc(doc(db, "bans", uid)); toast("Unbanned"); } catch (e) { fail(e); }
}
async function removeContentBy(uid) {
  const [posts, films, projects] = await Promise.all([
    getDocs(query(collection(db, "posts"), where("authorId", "==", uid))),
    getDocs(query(collection(db, "films"), where("ownerId", "==", uid))),
    getDocs(query(collection(db, "projects"), where("ownerId", "==", uid))),
  ]);
  const refs = [...posts.docs, ...films.docs, ...projects.docs].map((d) => d.ref);
  for (let i = 0; i < refs.length; i += 400) { const b = writeBatch(db); refs.slice(i, i + 400).forEach((r) => b.delete(r)); await b.commit(); }
  return posts.size;
}

/** Extra items for a user's ⋯ menu when you're the admin. */
export function adminUserItems(p, close) {
  if (!isAdmin() || p.id === state.profile?.id) return [];
  const item = h("button", { class: "menu-item danger-t", onclick: async () => {
    close();
    if (await isBanned(p.id)) unbanUser(p.id, p.name); else banUser(p);
  } }, icon("lock"), "Ban / unban (admin)");
  return [h("div", { class: "menu-sep" }), item];
}

/** Admin delete button for any piece of content. */
export function adminDelete(label, ref, { after } = {}) {
  if (!isAdmin()) return null;
  return h("button", { class: "icon-btn sm admin-del", title: `Delete ${label} (admin)`, onclick: async (e) => {
    e.stopPropagation();
    if (!(await confirmBox(`Delete this ${label}? (admin)`))) return;
    try { await deleteDoc(ref); toast("Deleted"); after?.(); } catch (err) { fail(err); }
  } }, icon("trash"));
}

// ── suspended screen ──────────────────────────────────────────
export function renderSuspended(root, signOutFn) {
  root.replaceChildren(h("div", { class: "center-screen" }, h("div", { class: "card narrow" }, h("div", { class: "card-pad stack" },
    h("h2", { class: "big" }, "Your account is suspended"),
    h("p", { class: "muted" }, "Your account was suspended for breaking PROJECT's community rules. If you think this is a mistake, contact alexander@treliazori.com."),
    h("div", { class: "row gap" }, h("button", { class: "btn ghost", onclick: signOutFn }, icon("logout"), "Sign out"))))));
}

// ── admin page (#/admin) ──────────────────────────────────────
export function renderAdmin(view, ctx) {
  view.classList.add("pad-view", "admin-view");
  if (!isAdmin()) { view.append(empty("Not available", "")); return; }
  const tabs = chips(["Reports", "Bans", "Stats"], ["Reports"], { single: true, segmented: true });
  const body = h("div", { class: "admin-body" });
  view.append(h("header", { class: "view-head" }, h("div", {}, h("h1", {}, "Admin"), h("p", { class: "dim small" }, "Only you can see this page."))), tabs.el, body);
  let unsub = null;
  const show = () => {
    unsub?.(); unsub = null;
    const t = tabs.value()[0];
    if (t === "Reports") unsub = reports(body);
    else if (t === "Bans") unsub = bans(body);
    else stats(body);
  };
  tabs.el.addEventListener("change", show);
  ctx.track(() => unsub?.());
  show();
}

function reports(body) {
  body.replaceChildren(h("div", { class: "dim" }, "Loading…"));
  return onSnapshot(query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(200)), async (snap) => {
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (!items.length) { body.replaceChildren(empty("No reports", "When someone reports a user, it shows up here.")); return; }
    body.replaceChildren(h("div", { class: "admin-list" }, items.map((r) => h("div", { class: "admin-row" },
      h("div", { class: "grow" },
        h("div", {}, h("b", {}, r.targetName || "Someone"), r.targetHandle ? h("a", { class: "dim", href: `#/u/${r.targetHandle}` }, ` @${r.targetHandle}`) : null),
        h("div", { class: "admin-reason" }, h("span", { class: "tag" }, r.reason || "Report"), r.details ? ` ${r.details}` : ""),
        h("div", { class: "dim small" }, `${ago(r.createdAt)} · reported by `, h("span", { class: "reporter", "data-uid": r.reporterId }, "…"))),
      h("div", { class: "row gap-s" },
        r.targetHandle ? h("a", { class: "btn sm", href: `#/u/${r.targetHandle}` }, "Open") : null,
        h("button", { class: "btn sm danger", onclick: () => banUser({ id: r.targetId, name: r.targetName, handle: r.targetHandle }) }, "Ban"),
        h("button", { class: "btn ghost sm", title: "Dismiss", onclick: () => deleteDoc(doc(db, "reports", r.id)).catch(fail) }, "Dismiss"))))));
    const { getUser } = await import("./people.js");
    body.querySelectorAll(".reporter").forEach(async (el) => { const u = await getUser(el.dataset.uid); el.textContent = u ? u.name : "deleted user"; });
  }, (e) => body.replaceChildren(errorBox(e)));
}

function bans(body) {
  body.replaceChildren(h("div", { class: "dim" }, "Loading…"));
  return onSnapshot(collection(db, "bans"), (snap) => {
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    if (!items.length) { body.replaceChildren(empty("Nobody is banned", "")); return; }
    body.replaceChildren(h("div", { class: "admin-list" }, items.map((b) => h("div", { class: "admin-row" },
      h("div", { class: "grow" }, h("b", {}, b.name || b.id), b.handle ? h("span", { class: "dim" }, ` @${b.handle}`) : null,
        h("div", { class: "dim small" }, [b.reason, b.at ? ago(b.at) : ""].filter(Boolean).join(" · "))),
      h("button", { class: "btn sm", onclick: () => unbanUser(b.id, b.name) }, "Unban")))));
  }, (e) => body.replaceChildren(errorBox(e)));
}

async function stats(body) {
  body.replaceChildren(h("div", { class: "dim" }, "Counting…"));
  const count = async (q) => { try { return (await getDocs(q)).size; } catch { return "—"; } };
  const all = (c) => query(collection(db, c), limit(5000));
  const [users, posts, projects, films, servers] = await Promise.all([all("users"), all("posts"), all("projects"), all("films"),
    query(collection(db, "servers"), where("public", "==", true), limit(5000))].map(count));
  const tile = (n, l) => h("div", { class: "admin-stat" }, h("b", {}, typeof n === "number" ? n.toLocaleString() : n), h("small", {}, l));
  body.replaceChildren(h("div", { class: "admin-stats" }, tile(users, "Filmmakers"), tile(posts, "Posts"), tile(projects, "Projects"), tile(films, "Films"), tile(servers, "Public servers")),
    h("p", { class: "dim small" }, "Counts up to 5,000 each. Private servers you're not in aren't counted."));
}
