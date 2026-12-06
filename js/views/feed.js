// Feed: Instagram-style posts with photos, likes and comments.
import {
  db, collection, doc, query, orderBy, limit, onSnapshot, addDoc, deleteDoc, updateDoc,
  serverTimestamp, arrayUnion, arrayRemove, increment, writeBatch, uploadFile,
} from "../fb.js";
import { h, icon, avatar, linkify, ago, compressImage, pickFile, fail, confirmBox, authorOf, empty, errorBox, busy, plural, skeleton } from "../ui.js";
import { openProfileCard, notify, metaLine, isBlocked, refreshAvatars } from "../people.js";
import { state } from "../state.js";

export function renderFeed(view, ctx) {
  view.classList.add("feed-view");
  const list = h("div", { class: "posts" }, skeleton("post", 2));
  view.append(
    h("header", { class: "view-head" }, h("div", { class: "row between" }, h("h1", {}, "Feed"),
      h("button", { class: "icon-btn only-mobile feed-bell", title: "Notifications", onclick: async () => (await import("../app.js")).openNotifications() },
        icon("bell"), h("span", { class: "badge nb", hidden: !(state.notifs || []).some((n) => !n.read) }, (state.notifs || []).filter((n) => !n.read).length)))),
    h("div", { class: "feed-grid" }, h("div", { class: "feed-col" }, composer(ctx), list)),
  );

  const cards = new Map();
  ctx.track(onSnapshot(query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(50)), (snap) => {
    if (snap.empty) { list.replaceChildren(empty("No posts yet", "Share a still, a behind-the-scenes shot, or what you're working on.")); cards.clear(); return; }
    if (!cards.size) list.replaceChildren();
    const seen = new Set();
    snap.docs.filter((d) => !isBlocked(d.data().authorId)).forEach((d, i) => {
      const p = { id: d.id, ...d.data({ serverTimestamps: "estimate" }) };
      seen.add(p.id);
      let c = cards.get(p.id);
      if (!c) { c = postCard(p, ctx); cards.set(p.id, c); }
      else c.update(p);
      // only move a post if it's out of place (moving restarts its entrance animation)
      if (list.children[i] !== c.el) list.insertBefore(c.el, list.children[i] || null);
    });
    for (const [id, c] of cards) if (!seen.has(id)) { c.destroy(); cards.delete(id); }
    refreshAvatars(list);
  }, (e) => list.replaceChildren(errorBox(e))));
  ctx.track(() => cards.forEach((c) => c.destroy()));
}

function composer(ctx) {
  let file = null;
  const me = ctx.me;
  const ta = h("textarea", { rows: 2, maxlength: 2200, placeholder: "Share something…" });
  const preview = h("div", { class: "post-preview", hidden: true });
  const post = h("button", { class: "btn primary sm post-btn", onclick: submit }, "Post");
  const refresh = () => el.classList.toggle("ready", !!(ta.value.trim() || file));
  ta.addEventListener("input", refresh);
  const setFile = (f) => {
    file = f; preview.hidden = !f; setTimeout(refresh);
    preview.replaceChildren(...(f ? [h("img", { src: URL.createObjectURL(f) }), h("button", { class: "icon-btn sm", onclick: () => setFile(null) }, icon("x"))] : []));
  };
  async function submit() {
    const text = ta.value.trim();
    if (!text && !file) return;
    busy(post, true, "Posting…");
    try {
      let image = null;
      if (file) {
        const c = await compressImage(file, 1800, 0.86);
        image = { url: await uploadFile(`posts/${me.id}/${Date.now()}.jpg`, c.blob), w: c.w, h: c.h };
      }
      await addDoc(collection(db, "posts"), { authorId: me.id, author: authorOf(me), text, image, likedBy: [], commentCount: 0, createdAt: serverTimestamp() });
      ta.value = ""; setFile(null);
    } catch (e) { fail(e); }
    busy(post, false);
  }
  const el = h("div", { class: "composer" },
    avatar(me, 36),
    h("div", { class: "grow" }, ta, preview,
      h("div", { class: "comp-actions" },
        h("button", { class: "icon-btn", title: "Add photo", onclick: async () => { const f = await pickFile("image/*"); if (f) setFile(f); } }, icon("image")),
        post)));
  return el;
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
      h("a", { class: "post-name", href: `#/u/${p.author?.handle}` }, p.author?.name)),
    h("span", { class: "mono dim small" }, ago(p.createdAt)),
    p.authorId === uid ? h("button", { class: "icon-btn sm", title: "Delete post", onclick: async () => {
      if (await confirmBox("Delete this post?")) deleteDoc(doc(db, "posts", p.id)).catch(fail);
    } }, icon("trash")) : null,
  );
  const media = p.image
    ? h("figure", { class: "post-media", ondblclick: (e) => { burst(e.currentTarget); if (!isLiked()) toggleLike(); } },
        h("img", { src: p.image.url, width: p.image.w, height: p.image.h, loading: "lazy", alt: "" }))
    : null;
  const text = p.text ? h("div", { class: `post-text ${!p.image && p.text.length < 140 ? "big" : ""}` }, linkify(p.text)) : null;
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
          h("div", { class: "grow" }, h("b", {}, c.author?.name), " ", linkify(c.text), h("span", { class: "mono dim small" }, "  " + ago(c.createdAt))),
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
