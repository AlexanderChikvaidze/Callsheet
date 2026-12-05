// Users: cache, profile form, profile card, notifications.
import {
  db, auth, doc, getDoc, getDocs, runTransaction, serverTimestamp, collection, addDoc, uploadFile, query, where, writeBatch, arrayRemove,
  GoogleAuthProvider, reauthenticateWithPopup, reauthenticateWithCredential, EmailAuthProvider, deleteUser, signOut,
} from "./fb.js";
import { h, icon, avatar, modal, field, select, chips, compressImage, pickFile, safeUrl, busy, fail, toast } from "./ui.js";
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

  const el = h("div", { class: "pf" },
    h("div", { class: "pf-top" }, avWrap, h("div", { class: "grid2 grow" }, field("Name", name), field("Handle", h("div", { class: "prefix" }, h("span", {}, "@"), handle), "3–20 letters, numbers, _ or ."))),
    h("div", { class: "grid2" }, field("City", campus), field("School", program)), cityList,
    field("What you do (up to 6)", crafts.el),
    field("Bio", bio),
    h("div", { class: "grid2" }, field("Reel", reel), field("Instagram", insta), field("IMDb", imdb), field("Website", site)),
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
    };
    if (!v.name) throw new Error("Add your name.");
    if (!HANDLE_RE.test(v.handle)) throw new Error("Handle must be 3–20 characters: a–z, 0–9, _ or .");
    if (!v.campus) throw new Error("Add your city.");
    return v;
  }
  return { el, values, photo: () => ({ file: photoFile, url: photoUrl }) };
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
    try { await saveProfile(me.id, form, me); m.close(); toast("Profile saved"); }
    catch (e) { fail(e); busy(save, false); }
  } }, "Save");
  const m = modal({
    title: "Edit profile", cls: "wide",
    body: h("div", {}, form.el,
      h("button", { class: "linkish danger-t delete-acc", onclick: () => { m.close(); deleteAccountModal(me); } }, "Delete account")),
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
  const [posts, projects, ownedServers, memberServers, notifs] = await Promise.all([
    q("posts", "authorId"),
    q("projects", "ownerId"),
    q("servers", "ownerId"),
    getDocs(query(collection(db, "servers"), where("members", "array-contains", uid))),
    getDocs(collection(db, "users", uid, "notifications")),
  ]);

  posts.forEach((d) => del(d.ref));
  projects.forEach((d) => del(d.ref));
  for (const s of ownedServers.docs) {
    (await getDocs(collection(s.ref, "channels"))).forEach((c) => del(c.ref));
    if (s.data().inviteCode) del(doc(db, "invites", s.data().inviteCode));
    del(s.ref);
  }
  const owned = new Set(ownedServers.docs.map((s) => s.id));
  memberServers.forEach((s) => { if (!owned.has(s.id)) ops.push((b) => b.update(s.ref, { members: arrayRemove(uid) })); });
  (me.applied || []).forEach((pid) => del(doc(db, "projects", pid, "applications", uid)));
  notifs.forEach((d) => del(d.ref));
  if (me.handle) del(doc(db, "handles", me.handle));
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
      h("div", { class: "pcard-top" }, avatar(p, 72), h("div", {},
        h("div", { class: "dim" }, `@${p.handle}`),
        h("div", { class: "small" }, metaLine(p)),
      )),
      p.crafts?.length ? h("div", { class: "chips static" }, p.crafts.map((c) => h("span", { class: "chip on" }, c))) : null,
      p.bio ? h("p", { class: "pcard-bio" }, p.bio) : null,
      linkRow(p.links),
    ),
    actions: [
      h("a", { class: "btn ghost", href: `#/u/${p.handle}`, onclick: () => m.close() }, "Full profile"),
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
  }).catch((e) => console.warn("notify failed", e));
}
