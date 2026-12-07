// Spotlight: put people you want to keep an eye on in your spotlight.
// Stored as users/{me}.spotlight = [uid, …]. "In N spotlights" = people whose list contains you.
import { db, collection, doc, query, where, getDocs, updateDoc, arrayUnion, arrayRemove } from "./fb.js";
import { h, icon, modal, toast, fail, avatar, empty } from "./ui.js";
import { state } from "./state.js";
import { getUser, notify, openProfileCard, refreshAvatars } from "./people.js";

export const MAX_SPOTLIGHT = 1000;
export const mySpotlight = () => state.profile?.spotlight || [];
export const inMySpotlight = (uid) => mySpotlight().includes(uid);

export async function toggleSpotlight(u) {
  const me = state.profile;
  if (!me || u.id === me.id) return;
  const on = !inMySpotlight(u.id);
  if (on && mySpotlight().length >= MAX_SPOTLIGHT) return toast(`Your spotlight is full (${MAX_SPOTLIGHT} people)`, "err");
  // update right away so the button feels instant; the profile listener confirms it
  me.spotlight = on ? [...mySpotlight(), u.id] : mySpotlight().filter((x) => x !== u.id);
  document.dispatchEvent(new CustomEvent("spotlight-change", { detail: { uid: u.id, on } }));
  try {
    await updateDoc(doc(db, "users", me.id), { spotlight: on ? arrayUnion(u.id) : arrayRemove(u.id) });
    if (on) notify(u.id, { kind: "spotlight", fromHandle: me.handle });
  } catch (e) {
    me.spotlight = on ? mySpotlight().filter((x) => x !== u.id) : [...mySpotlight(), u.id];
    document.dispatchEvent(new CustomEvent("spotlight-change", { detail: { uid: u.id, on: !on } }));
    fail(e);
  }
}

/** The Spotlight button. Keeps itself in sync if you toggle somewhere else. */
export function spotlightButton(u, { compact = false } = {}) {
  const btn = h("button", { class: "btn spot-btn", onclick: () => { toggleSpotlight(u); } });
  const paint = (animate) => {
    const on = inMySpotlight(u.id);
    btn.classList.toggle("on", on);
    btn.title = on ? "Remove from your spotlight" : "Put in your spotlight";
    btn.replaceChildren(h("span", { class: "spot-ic" }, icon("spot")), h("span", {}, on ? (compact ? "Spotlighted" : "In your spotlight") : "Spotlight"));
    if (animate && on) { btn.classList.remove("spot-pop"); void btn.offsetWidth; btn.classList.add("spot-pop"); }
  };
  paint(false);
  const onChange = (e) => { if (!btn.isConnected) return document.removeEventListener("spotlight-change", onChange); if (e.detail.uid === u.id) paint(true); };
  document.addEventListener("spotlight-change", onChange);
  return btn;
}

/** Who has this person in their spotlight. */
export async function spotlightedBy(uid) {
  const snap = await getDocs(query(collection(db, "users"), where("spotlight", "array-contains", uid)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((u) => !u.hidden || u.id === state.profile?.id);
}

/** "In 12 spotlights · Spotlighting 30" — tap either to see the people. */
export function spotlightStats(u) {
  const el = h("div", { class: "spot-stats" }, h("span", { class: "dim small" }, " "));
  (async () => {
    let by = [];
    try { by = await spotlightedBy(u.id); } catch {}
    const mine = (u.spotlight || []).length;
    el.replaceChildren(
      h("button", { class: "spot-stat", onclick: () => listModal(u.id === state.profile?.id ? "People spotlighting you" : `People spotlighting ${u.name.split(" ")[0]}`, by.map((x) => x.id), by.length ? null : "No one has this person in their spotlight yet.") },
        h("b", {}, by.length), ` in ${by.length === 1 ? "spotlight" : "spotlights"}`),
      h("button", { class: "spot-stat", onclick: () => listModal(u.id === state.profile?.id ? "Your spotlight" : `${u.name.split(" ")[0]}'s spotlight`, u.spotlight || [], mine ? null : "Nobody in the spotlight yet.") },
        "Spotlighting ", h("b", {}, mine)));
  })();
  return el;
}

async function listModal(title, uids, emptyText) {
  const list = h("div", { class: "spot-list" }, h("div", { class: "dim small" }, "Loading…"));
  const m = modal({ title, body: list });
  if (!uids.length) { list.replaceChildren(empty(emptyText || "No one here yet")); return; }
  const users = (await Promise.all(uids.slice(0, 300).map((id) => getUser(id).catch(() => null)))).filter((u) => u && !(u.hidden && u.id !== state.profile?.id));
  list.replaceChildren(...(users.length ? users.map((u) => h("div", { class: "spot-row" },
    h("button", { class: "spot-who", onclick: () => { m.close(); openProfileCard(u.id); } }, avatar(u, 40),
      h("span", {}, h("b", {}, u.name), h("small", {}, (u.crafts || []).slice(0, 3).join(" · ") || `@${u.handle}`))),
    u.id !== state.profile?.id ? spotlightButton(u, { compact: true }) : null)) : [empty(emptyText || "No one here yet")]));
  refreshAvatars(list);
}
