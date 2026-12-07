// Users: cache, profile form, profile card, notifications.
import {
  db, auth, doc, getDoc, getDocs, runTransaction, serverTimestamp, collection, addDoc, updateDoc, uploadFile, query, where, writeBatch, arrayRemove, arrayUnion,
  GoogleAuthProvider, reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider, deleteUser, signOut,
} from "./fb.js";
import { h, icon, avatar, modal, field, select, chips, compressImage, pickFile, safeUrl, busy, fail, toast, confirmBox, founderMark } from "./ui.js";
import { CITIES, CRAFTS } from "./config.js";
import { state } from "./state.js";

const cache = new Map();
export function getUser(uid, fresh = false) {
  if (!fresh && cache.has(uid)) return cache.get(uid);
  const p = getDoc(doc(db, "users", uid)).then((s) => (s.exists() ? { id: s.id, ...s.data() } : null)).catch(() => null);
  cache.set(uid, p);
  return p;
}
export const primeUser = (u) => u && cache.set(u.id, Promise.resolve(u));

/**
 * Posts and messages store a copy of the author's photo from when they were sent.
 * This swaps every avatar inside `root` for the person's current photo.
 */
export function refreshAvatars(root) {
  root?.querySelectorAll?.("[data-uid]").forEach((el) => {
    const uid = el.dataset.uid;
    getUser(uid).then((u) => {
      if (!u || !el.isConnected) return;
      const cur = el.tagName === "IMG" ? el.getAttribute("src") : null;
      if ((u.photo || null) === cur) return;
      el.replaceWith(avatar(u, +el.dataset.size || 36));
    });
  });
}

export const HANDLE_RE = /^[a-z0-9_.]{3,20}$/;

/** Profile edit form, used for onboarding and editing. */
export function profileForm(initial = {}) {
  let photoFile = null;
  let photoUrl = initial.photo || null;
  const avWrap = h("div", { class: "pf-avatar" });
  const drawAv = () => avWrap.replaceChildren(
    photoFile ? h("img", { class: "av", src: URL.createObjectURL(photoFile), style: { width: "84px", height: "84px" } }) : avatar({ ...initial, photo: photoUrl }, 84),
    h("button", { type: "button", class: "btn ghost sm", onclick: async () => { const f = await pickFile("image/*"); if (f) { photoFile = f; drawAv(); } } }, icon("upload"), "Photo"),
  );
  drawAv();

  const name = h("input", { value: initial.name || "", maxlength: 50, placeholder: "Alex Rivera", required: true });
  const handle = h("input", { value: initial.handle || "", maxlength: 20, placeholder: "alexshoots", autocapitalize: "off", spellcheck: "false" });
  handle.addEventListener("input", () => { handle.value = handle.value.toLowerCase().replace(/[^a-z0-9_.]/g, ""); });
  // "campus" and "program" keep their old field names so existing profiles still work
  const campus = h("input", { value: initial.campus || "", maxlength: 40, placeholder: "e.g. New York", list: "city-list" });
  const program = h("input", { value: initial.program || "", maxlength: 60, placeholder: "School or studio (optional)" });
  const cityList = h("datalist", { id: "city-list" }, CITIES.map((c) => h("option", { value: c })));
  const crafts = chips(CRAFTS, initial.crafts || [], { max: 6 });
  const bio = h("textarea", { rows: 3, maxlength: 300, placeholder: "What you make, what you want to make, what gear you have…" }, initial.bio || "");
  const L = initial.links || {};
  const reel = h("input", { value: L.reel || "", placeholder: "vimeo.com/… or youtube" });
  const insta = h("input", { value: L.instagram || "", placeholder: "@handle" });
  const imdb = h("input", { value: L.imdb || "", placeholder: "imdb.com/name/…" });
  const site = h("input", { value: L.website || "", placeholder: "yoursite.com" });
  const available = h("input", { type: "checkbox", checked: !!initial.available });
  const hidden = h("input", { type: "checkbox", checked: !!initial.hidden });

  const el = h("div", { class: "pf" },
    h("div", { class: "pf-top" }, avWrap, h("div", { class: "grid2 grow" }, field("Name", name), field("Handle", h("div", { class: "prefix" }, h("span", {}, "@"), handle), "3–20 letters, numbers, _ or ."))),
    h("div", { class: "grid2" }, field("City", campus), field("School", program)), cityList,
    field("What you do (up to 6)", crafts.el),
    field("Bio", bio),
    h("div", { class: "grid2" }, field("Reel", reel), field("Instagram", insta), field("IMDb", imdb), field("Website", site)),
    h("div", { class: "toggles" },
      h("label", { class: "toggle-row" }, h("span", {}, h("b", {}, "Available for work"), h("small", {}, "Shows a green dot and puts you at the top of People")), available, h("i", { class: "switch" })),
      h("label", { class: "toggle-row" }, h("span", {}, h("b", {}, "Hide me from People"), h("small", {}, "Your profile still works, you just won't be listed")), hidden, h("i", { class: "switch" }))),
  );

  function values() {
    const v = {
      name: name.value.trim(),
      handle: handle.value.trim().toLowerCase(),
      program: program.value,
      campus: campus.value,
      crafts: crafts.value(),
      bio: bio.value.trim(),
      links: { reel: reel.value.trim(), instagram: insta.value.trim().replace(/^@/, ""), imdb: imdb.value.trim(), website: site.value.trim() },
      available: available.checked,
      hidden: hidden.checked,
    };
    if (!v.name) throw new Error("Add your name.");
    if (!HANDLE_RE.test(v.handle)) throw new Error("Handle must be 3–20 characters: a–z, 0–9, _ or .");
    if (!v.campus) throw new Error("Add your city.");
    return v;
  }
  return { el, values, photo: () => ({ file: photoFile, url: photoUrl }),
    isActor: () => crafts.value().includes("Actor"),
    onCraftsChange: (fn) => crafts.el.addEventListener("change", fn) };
}

/** Creates or updates a profile, keeping @handles unique with a transaction. */
export async function saveProfile(uid, form, prev) {
  const v = form.values();
  const { file, url } = form.photo();
  v.photo = url || null;
  if (file) {
    const { blob } = await compressImage(file, 512, 0.86);
    v.photo = await uploadFile(`avatars/${uid}/avatar-${Date.now()}.jpg`, blob);
  }
  await runTransaction(db, async (tx) => {
    const hRef = doc(db, "handles", v.handle);
    const hSnap = await tx.get(hRef);
    if (hSnap.exists() && hSnap.data().uid !== uid) throw new Error(`@${v.handle} is taken. Try another.`);
    if (prev?.handle && prev.handle !== v.handle) tx.delete(doc(db, "handles", prev.handle));
    if (!hSnap.exists()) tx.set(hRef, { uid });
    const data = { ...v, nameLower: v.name.toLowerCase(), updatedAt: serverTimestamp() };
    if (!prev) data.createdAt = serverTimestamp();
    tx.set(doc(db, "users", uid), data, { merge: true });
  });
  cache.delete(uid);
}

export function editProfileModal(me) {
  const form = profileForm(me);
  const save = h("button", { class: "btn primary", onclick: async () => {
    busy(save, true, "Saving…");
    try {
      await saveProfile(me.id, form, me); m.close(); toast("Profile saved");
      const actor = await import("./actor.js");
      if (form.isActor() && !(me.crafts || []).includes("Actor") && !actor.hasActorProfile(await actor.loadActor(me.id, { fresh: true })))
        actor.actorEditor({ ...me, ...form.values() }, { intro: "You added Actor. Set up your headshots and casting details so directors can find you." });
    }
    catch (e) { fail(e); busy(save, false); }
  } }, "Save");
  const m = modal({
    title: "Edit profile", cls: "wide",
    body: h("div", {}, form.el,
      h("div", { class: "row between profile-extras" },
        h("button", { class: "btn sm", onclick: async () => { m.close(); (await import("./actor.js")).actorEditor(me); } }, icon("user"), "Actor profile"),
        h("button", { class: "btn sm", onclick: async () => { m.close(); (await import("./push.js")).pushSettingsModal(); } }, icon("bell"), "Notifications"),
        h("button", { class: "linkish", onclick: async () => { m.close(); (await import("./tour.js")).startTour({ replay: true }); } }, "Show tour again"),
        h("button", { class: "linkish danger-t delete-acc", onclick: () => { m.close(); deleteAccountModal(me); } }, "Delete account"))),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save],
  });
}

// ── Delete account ────────────────────────────────────────────
export function deleteAccountModal(me) {
  const user = auth.currentUser;
  // If Google is linked, confirm with Google (no password needed); only ask for a password when there's no Google
  const hasGoogle = user.providerData.some((p) => p.providerId === "google.com");
  const isPassword = !hasGoogle && user.providerData.some((p) => p.providerId === "password");
  const confirmInp = h("input", { placeholder: "Type DELETE", autocapitalize: "characters", autocomplete: "off" });
  const pass = isPassword ? h("input", { type: "password", placeholder: "Your password", autocomplete: "current-password" }) : null;
  const status = h("div", { class: "dim small" });
  const go = h("button", { class: "btn danger", disabled: true, onclick: run }, "Delete my account");
  confirmInp.addEventListener("input", () => { go.disabled = confirmInp.value.trim().toUpperCase() !== "DELETE"; });
  const m = modal({
    title: "Delete account",
    body: h("div", { class: "stack" },
      h("p", { class: "muted" }, "This permanently deletes your profile, posts, projects and the servers you own, and removes you from other servers. Messages you already sent to people stay in their chats. This can't be undone."),
      pass ? field("Password", pass) : h("p", { class: "dim small" }, "You'll be asked to confirm with Google."),
      field("To confirm, type DELETE", confirmInp),
      status),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go],
  });

  async function run() {
    busy(go, true, "Deleting…");
    try {
      // 1. prove it's really you (Firebase requires a fresh login to delete)
      status.textContent = "Confirming it's you…";
      if (isPassword) await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pass.value));
      else await reauthenticateWithPopup(user, new GoogleAuthProvider());
      // 2. remove your data
      status.textContent = "Removing your posts, projects and servers…";
      state.deleting = true;
      await wipeUserData(me);
      // 3. remove the login itself
      status.textContent = "Deleting your login…";
      await deleteUser(user);
      m.close();
      state.deleting = false;
      toast("Your account was deleted");
    } catch (e) {
      state.deleting = false;
      busy(go, false);
      status.textContent = "";
      if (e.code === "auth/wrong-password" || e.code === "auth/invalid-credential") fail(new Error("Wrong password."));
      else fail(e);
    }
  }
}

async function wipeUserData(me) {
  const uid = me.id;
  const ops = [];  // collected deletes/updates, committed in chunks (batch limit is 500)
  const del = (ref) => ops.push((b) => b.delete(ref));

  const q = (col, field) => getDocs(query(collection(db, col), where(field, "==", uid)));
  // Note: servers can only be searched by membership (that's what the security rules allow),
  // and you're always a member of servers you own — so find owned ones from your memberships.
  const [posts, projects, memberServers, notifs, tools] = await Promise.all([
    q("posts", "authorId"),
    q("projects", "ownerId"),
    getDocs(query(collection(db, "servers"), where("members", "array-contains", uid))),
    getDocs(collection(db, "users", uid, "notifications")),
    getDocs(collection(db, "users", uid, "tools")).catch(() => ({ forEach() {} })),
  ]);
  const ownedServers = { docs: memberServers.docs.filter((s) => s.data().ownerId === uid) };

  posts.forEach((d) => del(d.ref));
  projects.forEach((d) => del(d.ref));
  for (const s of ownedServers.docs) {
    (await getDocs(collection(s.ref, "channels"))).forEach((c) => del(c.ref));
    // only delete records that still exist (the rules refuse deletes of missing invites/handles)
    if (s.data().inviteCode && (await getDoc(doc(db, "invites", s.data().inviteCode))).exists()) del(doc(db, "invites", s.data().inviteCode));
    del(s.ref);
  }
  const owned = new Set(ownedServers.docs.map((s) => s.id));
  memberServers.forEach((s) => { if (!owned.has(s.id)) ops.push((b) => b.update(s.ref, { members: arrayRemove(uid) })); });
  (me.applied || []).forEach((pid) => del(doc(db, "projects", pid, "applications", uid)));
  notifs.forEach((d) => del(d.ref));
  tools.forEach((d) => del(d.ref));
  try { (await getDocs(collection(db, "users", uid, "pushTokens"))).forEach((d) => del(d.ref)); } catch {}
  try { (await (await import("./views/screening.js")).myFilmRefs(uid)).forEach((r) => del(r)); } catch {}
  del(doc(db, "actors", uid));
  
  if (me.handle && (await getDoc(doc(db, "handles", me.handle))).data()?.uid === uid) del(doc(db, "handles", me.handle));
  del(doc(db, "users", uid));   // last, so the rest can still check who you are

  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(b));
    await b.commit();
  }
}

export function linkRow(links = {}) {
  const items = [
    ["Reel", links.reel],
    ["Instagram", links.instagram && `instagram.com/${links.instagram}`],
    ["IMDb", links.imdb],
    ["Web", links.website],
  ].filter(([, u]) => safeUrl(u));
  if (!items.length) return null;
  return h("div", { class: "links" }, items.map(([l, u]) => h("a", { href: safeUrl(u), target: "_blank", rel: "noopener noreferrer", class: "tag-link" }, icon("link"), l)));
}

export function metaLine(p) {
  return [(p.crafts || []).slice(0, 2).join(" · "), p.campus].filter(Boolean).join(" · ");
}

// ── Block & report ───────────────────────────────────────────
export const isBlocked = (uid) => !!state.profile?.blocked?.includes(uid);

export async function toggleBlock(p) {
  const blocked = isBlocked(p.id);
  if (!blocked && !(await confirmBox(`Block ${p.name}? You won't see their posts or messages, and they can't message you. They won't be told.`, "Block"))) return;
  try {
    await updateDoc(doc(db, "users", state.profile.id), { blocked: blocked ? arrayRemove(p.id) : arrayUnion(p.id) });
    toast(blocked ? `Unblocked ${p.name}` : `Blocked ${p.name}`);
  } catch (e) { fail(e); }
}

export function reportModal(p) {
  const reasons = ["Spam or scam", "Harassment or hate", "Inappropriate content", "Fake profile", "Something else"];
  const reason = chips(reasons, [reasons[0]], { single: true });
  const details = h("textarea", { rows: 3, maxlength: 1000, placeholder: "Anything else we should know? (optional)" });
  const go = h("button", { class: "btn danger", onclick: async () => {
    busy(go, true, "Sending…");
    try {
      await addDoc(collection(db, "reports"), {
        reporterId: state.profile.id, targetId: p.id, targetName: p.name, targetHandle: p.handle || "",
        reason: reason.value()[0], details: details.value.trim(), createdAt: serverTimestamp(),
      });
      m.close(); toast("Thanks — report sent");
    } catch (e) { fail(e); busy(go, false); }
  } }, "Send report");
  const m = modal({ title: `Report ${p.name}`, body: h("div", { class: "stack" }, field("What's wrong?", reason.el), field("Details", details)),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
}

/** Block / Report menu for someone else's profile. */
export function userMenu(p) {
  const m = modal({ title: p.name, body: h("div", { class: "menu" },
    h("button", { class: "menu-item", onclick: () => { m.close(); toggleBlock(p); } }, icon("x"), isBlocked(p.id) ? "Unblock" : "Block"),
    h("button", { class: "menu-item danger-t", onclick: () => { m.close(); reportModal(p); } }, icon("bell"), "Report"),
    ...adminItems(p, () => m.close())) });
}
let adminItems = () => [];
import("./admin.js").then((a) => { adminItems = a.adminUserItems; });

/** Quick profile popup (click any avatar). */
export async function openProfileCard(uid) {
  const p = await getUser(uid);
  if (!p) return toast("That user no longer exists", "err");
  const me = state.profile;
  const { openDM } = await import("./views/dms.js");
  const m = modal({
    title: p.name,
    cls: "card-modal",
    body: h("div", { class: "pcard" },
      h("div", { class: "pcard-top" }, avatar(p, 72), h("div", { class: "grow" },
        founderMark(p.id, true),
        h("div", { class: "dim" }, `@${p.handle}`),
        h("div", { class: "small" }, [p.campus, p.program].filter(Boolean).join(" · ")),
        p.available ? h("div", { class: "avail-tag" }, h("i", { class: "dot" }), "Available for work") : null,
      ), p.id !== me?.id ? h("button", { class: "icon-btn", title: "More", onclick: () => { m.close(); userMenu(p); } }, icon("dots")) : null),
      p.crafts?.length ? h("div", { class: "chips static" }, p.crafts.map((c) => h("span", { class: "chip on" }, c))) : null,
      p.bio ? h("p", { class: "pcard-bio" }, p.bio) : null,
      linkRow(p.links),
    ),
    actions: [
      h("a", { class: "btn ghost", href: `#/u/${p.handle}`, onclick: () => m.close() }, "Full profile"),
      p.id !== me?.id ? (await import("./spotlight.js")).spotlightButton(p, { compact: true }) : null,
      p.id !== me?.id ? h("button", { class: "btn primary", onclick: () => { m.close(); openDM(p); } }, icon("chat"), "Message") : null,
    ],
  });
}

/** In-app notification to another user. */
export function notify(toUid, data) {
  const me = state.profile;
  if (!me || toUid === me.id) return;
  return addDoc(collection(db, "users", toUid, "notifications"), {
    ...data, fromId: me.id, fromName: me.name, fromPhoto: me.photo || null, read: false, createdAt: serverTimestamp(),
  }).then((r) => { import("./push.js").then((p) => p.pushPing({ type: "notif", uid: toUid, nid: r.id })).catch(() => {}); return r; })
    .catch((e) => console.warn("notify failed", e));
}
