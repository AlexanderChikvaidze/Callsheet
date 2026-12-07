// Feed: Instagram-style posts with photos, likes and comments.
import {
  db, collection, doc, query, orderBy, limit, onSnapshot, addDoc, deleteDoc, updateDoc, where,
  serverTimestamp, arrayUnion, arrayRemove, increment, writeBatch, uploadFile,
} from "../fb.js";
import { h, icon, avatar, linkify, ago, compressImage, pickFile, pickFiles, compressToBudget, toast, fail, confirmBox, authorOf, empty, errorBox, busy, plural, skeleton, founderMark, chips, toDate } from "../ui.js";
import { mySpotlight } from "../spotlight.js";
import { USE_STORAGE } from "../config.js";
import { openProfileCard, notify, metaLine, isBlocked, refreshAvatars } from "../people.js";
import { state } from "../state.js";

export function renderFeed(view, ctx) {
  const installSlot = h("div", { class: "install-slot" });
  import("../install.js").then((m) => { const b = m.installBanner(); if (b) installSlot.append(b); });
  view.classList.add("feed-view");
  const list = h("div", { class: "posts" }, skeleton("post", 2));
  view.append(
    h("header", { class: "view-head" }, h("div", { class: "row between" }, h("h1", {}, "Feed"),
      h("button", { class: "icon-btn only-mobile feed-bell", title: "Notifications", onclick: async () => (await import("../app.js")).openNotifications() },
        icon("bell"), h("span", { class: "badge nb", hidden: !(state.notifs || []).some((n) => !n.read) }, (state.notifs || []).filter((n) => !n.read).length)))),
    h("div", { class: "feed-grid" }, h("div", { class: "feed-col" }, installSlot, composer(ctx), list)),
  );

  // Everyone / Spotlight (posts from people in your spotlight)
  let mode = localStorage.getItem("feed-mode") === "Spotlight" ? "Spotlight" : "Everyone";
  const tabs = chips(["Everyone", "Spotlight"], [mode], { single: true, segmented: true });
  tabs.el.classList.add("feed-tabs");
  list.before(tabs.el);
  tabs.el.addEventListener("change", () => {
    mode = tabs.value()[0];
    try { localStorage.setItem("feed-mode", mode); } catch {}
    subscribe();
  });

  const cards = new Map();
  let unsubs = [];
  ctx.track(() => unsubs.forEach((f) => f()));

  function render(docs) {
    if (!docs.length) {
      cards.forEach((c) => c.destroy()); cards.clear();
      list.replaceChildren(mode === "Spotlight"
        ? empty("Nothing in your spotlight yet", mySpotlight().length ? "The people in your spotlight haven't posted yet." : "Open someone's profile and tap Spotlight to see their posts here.",
            mySpotlight().length ? null : h("a", { class: "btn", href: "#/people" }, icon("users"), "Find people"))
        : empty("No posts yet", "Share a still, a behind-the-scenes shot, or what you're working on."));
      return;
    }
    if (!cards.size) list.replaceChildren();
    const seen = new Set();
    docs.forEach((p, i) => {
      seen.add(p.id);
      let c = cards.get(p.id);
      if (!c) { c = postCard(p, ctx); cards.set(p.id, c); }
      else c.update(p);
      // only move a post if it's out of place (moving restarts its entrance animation)
      if (list.children[i] !== c.el) list.insertBefore(c.el, list.children[i] || null);
    });
    for (const [id, c] of cards) if (!seen.has(id)) { c.destroy(); cards.delete(id); }
    refreshAvatars(list);
  }
  const toPost = (d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) });

  function subscribe() {
    unsubs.forEach((f) => f()); unsubs = [];
    cards.forEach((c) => c.destroy()); cards.clear();
    list.replaceChildren(...skeleton("post", 2));
    if (mode === "Everyone") {
      unsubs.push(onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(50)), (snap) => {
        render(snap.docs.filter((d) => !isBlocked(d.data().authorId)).map(toPost));
      }, (e) => list.replaceChildren(errorBox(e))));
      return;
    }
    const ids = mySpotlight().filter((u) => !isBlocked(u));
    if (!ids.length) { render([]); return; }
    // Firestore "in" takes up to 30 values, so listen in groups and merge
    const groups = [];
    for (let i = 0; i < ids.length; i += 30) groups.push(ids.slice(i, i + 30));
    const parts = groups.map(() => null);
    groups.forEach((g, gi) => unsubs.push(onSnapshot(query(collection(db, "posts"), where("authorId", "in", g)), (snap) => {
      parts[gi] = snap.docs.map(toPost);
      if (parts.some((x) => x === null)) return;
      render(parts.flat().sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt)).slice(0, 100));
    }, (e) => list.replaceChildren(errorBox(e)))));
  }
  subscribe();
  // someone added/removed while you're on the Spotlight tab
  const onSpot = () => { if (mode === "Spotlight" && list.isConnected) subscribe(); };
  document.addEventListener("spotlight-change", onSpot);
  ctx.track(() => document.removeEventListener("spotlight-change", onSpot));
  ctx.track(() => cards.forEach((c) => c.destroy()));
}

const MAX_PHOTOS = 10;
function composer(ctx) {
  let files = [];
  const me = ctx.me;
  const ta = h("textarea", { rows: 2, maxlength: 2200, placeholder: "Share something…" });
  const preview = h("div", { class: "post-thumbs", hidden: true });
  const post = h("button", { class: "btn primary sm post-btn", onclick: submit }, "Post");
  const refresh = () => el.classList.toggle("ready", !!(ta.value.trim() || files.length));
  ta.addEventListener("input", refresh);
  const draw = () => {
    preview.hidden = !files.length;
    preview.replaceChildren(...files.map((f, i) => h("div", { class: "thumb" },
      h("img", { src: f.url, alt: "" }),
      i === 0 && files.length > 1 ? h("span", { class: "thumb-first" }, "Cover") : null,
      h("button", { class: "icon-btn sm", title: "Remove", onclick: () => { URL.revokeObjectURL(f.url); files.splice(i, 1); draw(); } }, icon("x")))),
      files.length && files.length < MAX_PHOTOS ? h("button", { class: "thumb add", title: "Add more", onclick: addPhotos }, icon("plus")) : null);
    setTimeout(refresh);
  };
  const addFiles = (list) => {
    const imgs = [...list].filter((f) => f.type.startsWith("image/"));
    if (files.length + imgs.length > MAX_PHOTOS) toast(`Up to ${MAX_PHOTOS} photos per post`, "err");
    imgs.slice(0, MAX_PHOTOS - files.length).forEach((file) => files.push({ file, url: URL.createObjectURL(file) }));
    draw();
  };
  async function addPhotos() { addFiles(await pickFiles("image/*")); }
  ta.addEventListener("paste", (e) => { if (e.clipboardData?.files?.length) { e.preventDefault(); addFiles(e.clipboardData.files); } });

  async function submit() {
    const text = ta.value.trim();
    if (!text && !files.length) return;
    busy(post, true, files.length > 1 ? "Uploading photos…" : "Posting…");
    try {
      const images = [];
      // Without Storage, all photos live inside the post (max ~1 MB), so each gets a share of that.
      const budget = Math.floor(880000 / Math.max(1, files.length));
      for (const [i, f] of files.entries()) {
        post.textContent = files.length > 1 ? `Uploading ${i + 1}/${files.length}…` : "Posting…";
        const c = USE_STORAGE ? await compressImage(f.file, 1800, 0.86) : await compressToBudget(f.file, budget, 1600);
        images.push({ url: await uploadFile(`posts/${me.id}/${Date.now()}-${i}.jpg`, c.blob), w: c.w, h: c.h });
      }
      await addDoc(collection(db, "posts"), {
        authorId: me.id, author: authorOf(me), text,
        image: null, images,             // "image" kept for older posts; new posts use "images"
        likedBy: [], commentCount: 0, createdAt: serverTimestamp(),
      });
      ta.value = ""; files.forEach((f) => URL.revokeObjectURL(f.url)); files = []; draw();
    } catch (e) { fail(e); }
    busy(post, false);
  }
  // drag photos onto the composer
  const el = h("div", { class: "composer",
    ondragover: (e) => { e.preventDefault(); el.classList.add("drop-on"); },
    ondragleave: () => el.classList.remove("drop-on"),
    ondrop: (e) => { e.preventDefault(); el.classList.remove("drop-on"); addFiles(e.dataTransfer.files); } },
    avatar(me, 36),
    h("div", { class: "grow" }, ta, preview,
      h("div", { class: "comp-actions" },
        h("button", { class: "icon-btn", title: "Add photos", onclick: addPhotos }, icon("image")),
        post)));
  return el;
}

/** Instagram-style swipeable photo carousel. */
function carousel(imgs, onDouble) {
  const first = imgs[0];
  const ratio = Math.min(1.91, Math.max(0.8, (first.w || 4) / (first.h || 5)));
  const track = h("div", { class: "car-track" }, imgs.map((im) => h("div", { class: "car-slide" }, h("img", { src: im.url, alt: "", loading: "lazy", draggable: "false" }))));
  const fig = h("figure", { class: "post-media car", style: { aspectRatio: String(ratio) }, ondblclick: (e) => onDouble(e.currentTarget) }, track);
  if (imgs.length === 1) {
    fig.style.aspectRatio = ""; fig.classList.remove("car");
    track.replaceWith(h("img", { src: first.url, width: first.w, height: first.h, loading: "lazy", alt: "" }));
    return fig;
  }
  const counter = h("span", { class: "car-count" }, `1/${imgs.length}`);
  const dots = h("div", { class: "car-dots" }, imgs.map((_, i) => h("i", { class: i ? "" : "on" })));
  const go = (d) => track.scrollBy({ left: d * track.clientWidth, behavior: "smooth" });
  const prev = h("button", { class: "car-nav prev", title: "Previous", onclick: (e) => { e.stopPropagation(); go(-1); } }, icon("back"));
  const next = h("button", { class: "car-nav next", title: "Next", onclick: (e) => { e.stopPropagation(); go(1); } }, icon("back"));
  const update = () => {
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    counter.textContent = `${i + 1}/${imgs.length}`;
    [...dots.children].forEach((d, j) => d.classList.toggle("on", j === i));
    prev.hidden = i === 0; next.hidden = i === imgs.length - 1;
  };
  track.addEventListener("scroll", () => requestAnimationFrame(update), { passive: true });
  fig.append(counter, prev, next);
  update();
  return h("div", { class: "car-wrap" }, fig, dots);
}

function postCard(p, ctx) {
  const uid = ctx.uid;
  const likeBtn = h("button", { class: "act", onclick: toggleLike });
  const cmtBtn = h("button", { class: "act", onclick: toggleComments });
  const comments = h("section", { class: "comments", hidden: true });
  let unsubComments = null;
  let likeLock = false;

  const head = h("header", { class: "post-head" },
    h("button", { class: "plain", onclick: () => openProfileCard(p.authorId) }, avatar({ ...p.author, id: p.authorId }, 40)),
    h("div", { class: "grow" },
      h("a", { class: "post-name", href: `#/u/${p.author?.handle}` }, p.author?.name, founderMark(p.authorId))),
    h("span", { class: "mono dim small" }, ago(p.createdAt)),
    p.authorId === uid ? h("button", { class: "icon-btn sm", title: "Delete post", onclick: async () => {
      if (await confirmBox("Delete this post?")) deleteDoc(doc(db, "posts", p.id)).catch(fail);
    } }, icon("trash")) : null,
  );
  const photos = p.images?.length ? p.images : p.image ? [p.image] : [];
  const media = photos.length ? carousel(photos, (fig) => { burst(fig); if (!isLiked()) toggleLike(); }) : null;
  const text = p.text ? h("div", { class: `post-text ${!photos.length && p.text.length < 140 ? "big" : ""}` }, linkify(p.text)) : null;
  const el = h("article", { class: "post" }, head, media, text,
    h("footer", { class: "post-actions" }, likeBtn, cmtBtn), comments);

  const isLiked = () => (p.likedBy || []).includes(uid);
  function paint() {
    const n = (p.likedBy || []).length;
    likeBtn.replaceChildren(icon("heart"), h("span", {}, n || ""));
    likeBtn.classList.toggle("on", isLiked());
    cmtBtn.replaceChildren(icon("comment"), h("span", {}, p.commentCount || ""));
  }
  function burst(fig) {
    const heart = h("span", { class: "heart-burst" }, icon("heart"));
    fig.append(heart);
    setTimeout(() => heart.remove(), 900);
  }
  async function toggleLike() {
    if (likeLock) return;
    likeLock = true;
    const liked = isLiked();
    if (!liked) { likeBtn.classList.remove("pop"); void likeBtn.offsetWidth; likeBtn.classList.add("pop"); }
    p.likedBy = liked ? p.likedBy.filter((x) => x !== uid) : [...(p.likedBy || []), uid];
    paint();
    try { await updateDoc(doc(db, "posts", p.id), { likedBy: liked ? arrayRemove(uid) : arrayUnion(uid) }); }
    catch (e) { fail(e); }
    likeLock = false;
  }
  function toggleComments() {
    if (!comments.hidden) { comments.hidden = true; unsubComments?.(); unsubComments = null; return; }
    comments.hidden = false;
    const list = h("div", { class: "cmt-list" });
    const inp = h("input", { placeholder: "Add a comment…", maxlength: 500 });
    const send = async () => {
      const t = inp.value.trim();
      if (!t) return;
      inp.value = "";
      const me = ctx.me;
      try {
        const b = writeBatch(db);
        b.set(doc(collection(db, "posts", p.id, "comments")), { authorId: me.id, author: authorOf(me), text: t, createdAt: serverTimestamp() });
        b.update(doc(db, "posts", p.id), { commentCount: increment(1) });
        await b.commit();
        notify(p.authorId, { kind: "comment", text: t.slice(0, 80), postId: p.id, postAuthorHandle: p.author?.handle });
      } catch (e) { fail(e); }
    };
    inp.addEventListener("keydown", (e) => e.key === "Enter" && send());
    comments.replaceChildren(list, h("div", { class: "cmt-add" }, avatar(ctx.me, 28), inp, h("button", { class: "btn ghost sm", onclick: send }, "Send")));
    unsubComments = onSnapshot(query(collection(db, "posts", p.id, "comments"), orderBy("createdAt"), limit(100)), (snap) => {
      list.replaceChildren(...snap.docs.map((d) => {
        const c = { id: d.id, ...d.data({ serverTimestamps: "estimate" }) };
        const canDel = c.authorId === uid || p.authorId === uid;
        return h("div", { class: "cmt" },
          h("button", { class: "plain", onclick: () => openProfileCard(c.authorId) }, avatar({ ...c.author, id: c.authorId }, 28)),
          h("div", { class: "grow" }, h("b", {}, c.author?.name, founderMark(c.authorId)), " ", linkify(c.text), h("span", { class: "mono dim small" }, "  " + ago(c.createdAt))),
          canDel ? h("button", { class: "icon-btn sm", onclick: async () => {
            const b = writeBatch(db);
            b.delete(doc(db, "posts", p.id, "comments", c.id));
            b.update(doc(db, "posts", p.id), { commentCount: increment(-1) });
            b.commit().catch(fail);
          } }, icon("x")) : null);
      }));
      refreshAvatars(list);
    }, (e) => list.replaceChildren(errorBox(e)));
    inp.focus();
  }
  paint();
  return {
    el,
    update(next) { p = { ...p, ...next }; if (!likeLock) paint(); },
    destroy() { unsubComments?.(); el.remove(); },
  };
}
