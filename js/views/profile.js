// Profile page: header, crafts, links, post grid, projects.
import { auth, signOut, db, collection, doc, getDoc, query, where, orderBy, limit, onSnapshot } from "../fb.js";
import { h, icon, avatar, empty, errorBox, linkify, ago, plural, toDate, lightbox, founderMark } from "../ui.js";
// Sorting here instead of in the query means Firestore needs no extra index.
const newest = (a, b) => toDate(b.createdAt) - toDate(a.createdAt);
import { editProfileModal, linkRow, metaLine, userMenu } from "../people.js";
import { openDM } from "./dms.js";
import { spotlightButton, spotlightStats } from "../spotlight.js";

export async function renderProfile(view, ctx, handle) {
  view.classList.add("pad-view", "profile-view");
  let uid;
  try {
    const hs = await getDoc(doc(db, "handles", String(handle || "").toLowerCase()));
    if (!hs.exists()) throw new Error(`No one goes by @${handle}`);
    uid = hs.data().uid;
  } catch (e) { view.replaceChildren(empty("Profile not found", e.message)); return; }
  if (!ctx.alive()) return;

  const head = h("section", { class: "prof-head" });
  const tabs = h("div", { class: "tabs line" });
  const body = h("div", { class: "prof-body" });
  view.append(head, tabs, body);
  let posts = [], projects = [], tab = "posts";

  ctx.track(onSnapshot(doc(db, "users", uid), (s) => {
    if (!s.exists()) return;
    const u = { id: s.id, ...s.data() };
    const me = u.id === ctx.uid;
    head.replaceChildren(
      h("div", { class: "prof-frame" }, avatar(u, 120)),
      h("div", { class: "prof-info" },
        h("h1", { class: "prof-name" }, u.name, founderMark(u.id, true)),
        h("div", { class: "dim" }, `@${u.handle}`),
        u.available ? h("div", { class: "avail-tag" }, h("i", { class: "dot" }), "Available for work") : null,
        h("div", { class: "mono dim" }, [u.campus, u.program].filter(Boolean).join(" · ")),
        u.crafts?.length ? h("div", { class: "chips static" }, u.crafts.map((c) => h("span", { class: "chip on" }, c))) : null,
        u.bio ? h("p", { class: "prof-bio" }, linkify(u.bio)) : null,
        linkRow(u.links),
        spotlightStats(u),
        h("div", { class: "row gap prof-actions" },
          me ? [
            h("button", { class: "btn", onclick: () => editProfileModal(ctx.me) }, icon("edit"), "Edit profile"),
            h("button", { class: "btn ghost", onclick: () => signOut(auth) }, icon("logout"), "Sign out"),
          ] : [
            h("button", { class: "btn primary", onclick: () => openDM(u) }, icon("chat"), "Message"),
            spotlightButton(u),
            h("button", { class: "icon-btn", title: "More", onclick: () => userMenu(u) }, icon("dots")),
          ]),
      ),
    );
  }));

  const drawTabs = () => tabs.replaceChildren(
    h("button", { class: `tab ${tab === "posts" ? "on" : ""}`, onclick: () => { tab = "posts"; drawTabs(); draw(); } }, "Posts ", h("span", { class: "mono dim" }, posts.length)),
    h("button", { class: `tab ${tab === "projects" ? "on" : ""}`, onclick: () => { tab = "projects"; drawTabs(); draw(); } }, "Projects ", h("span", { class: "mono dim" }, projects.length)),
  );
  drawTabs();

  function draw() {
    if (tab === "posts") {
      body.replaceChildren(posts.length
        ? h("div", { class: "contact-sheet" }, posts.map((p, i) => h("div", { class: `cs-cell ${(p.images?.[0] || p.image) ? "" : "txt"}`, title: p.text || "" },
            p.images?.length > 1 ? h("span", { class: "cs-multi", title: `${p.images.length} photos` }, icon("servers")) : null,
            (p.images?.[0] || p.image) ? h("img", { src: (p.images?.[0] || p.image).url, alt: "", loading: "lazy", onclick: (e) => lightbox(e.currentTarget) }) : h("p", {}, p.text),
            h("span", { class: "cs-likes mono" }, icon("heart"), (p.likedBy || []).length))))
        : empty("No posts yet", ""));
    } else {
      body.replaceChildren(projects.length
        ? h("div", { class: "mini-calls" }, projects.map((p) => h("a", { class: "mini-call", href: `#/board/${p.id}` },
            h("div", { class: "mono dim small" }, [p.type, p.status === "closed" ? "Closed" : "Open", ago(p.createdAt)].join(" · ")),
            h("b", {}, p.title), p.logline ? h("p", { class: "dim small clamp2" }, p.logline) : null,
            h("div", { class: "mono small" }, plural((p.roles || []).filter((r) => !r.filled).length, "open role")))))
        : empty("No projects posted", ""));
    }
  }

  ctx.track(onSnapshot(query(collection(db, "posts"), where("authorId", "==", uid), limit(200)), (s) => {
    posts = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).sort(newest);
    drawTabs(); draw();
  }, (e) => body.replaceChildren(errorBox(e))));
  ctx.track(onSnapshot(query(collection(db, "projects"), where("ownerId", "==", uid), limit(100)), (s) => {
    projects = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newest);
    drawTabs(); if (tab === "projects") draw();
  }, (e) => console.warn(e)));
}
