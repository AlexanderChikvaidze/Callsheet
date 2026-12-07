// App shell: auth gate, navigation rail, router, global listeners.
import {
  auth, db, onAuthStateChanged, signOut, doc, onSnapshot, collection, query, where, orderBy, limit,
  updateDoc, writeBatch,
} from "./fb.js";
import { h, icon, avatar, initials, colorFor, modal, ago, empty, toDate } from "./ui.js";
import { FOUNDERS } from "./config.js";
import { state, navigate } from "./state.js";
import { renderAuth, renderVerify, renderOnboarding, domainAllowed } from "./auth.js";
import { primeUser } from "./people.js";
import { SITE } from "./config.js";

let root, shell, stage, railServers, notifBadge, dmBadge;
let globalUnsubs = [];
let routeToken = 0;
let routeUnsubs = [];

/** Passed to every view. `track` registers listeners that are removed on navigation. */
function makeCtx(token) {
  return {
    get me() { return state.profile; },
    get uid() { return state.user?.uid; },
    alive: () => token === routeToken,
    track(unsub) {
      if (typeof unsub !== "function") return;
      if (token !== routeToken) unsub(); else routeUnsubs.push(unsub);
    },
  };
}

export function start(el) {
  root = el;
  let profileUnsub = null;
  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    profileUnsub?.(); profileUnsub = null;
    if (!user) { teardownShell(); state.profile = null; renderAuth(root); return; }
    if (!domainAllowed(user.email)) { signOut(auth); return; }
    const needsVerify = !user.emailVerified && user.providerData.some((p) => p.providerId === "password");
    if (needsVerify) { teardownShell(); renderVerify(root, user); return; }
    // Just verified? The cached login token may still say "unverified" — refresh it so the rules let you in.
    try {
      const t = await user.getIdTokenResult();
      if (user.emailVerified && !t.claims.email_verified) await user.getIdToken(true);
    } catch (e) { console.warn(e); }
    // banned accounts get a suspended screen (the rules also block everything they'd create)
    const admin = await import("./admin.js");
    if (await admin.isBanned(user.uid)) { teardownShell(); admin.renderSuspended(root, () => signOut(auth)); return; }
    profileUnsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
      if (state.deleting) return; // account is being deleted — don't flash the sign-up screen
      if (!snap.exists()) { teardownShell(); state.profile = null; renderOnboarding(root, user); return; }
      state.profile = { id: snap.id, ...snap.data() };
      primeUser(state.profile);
      if (!shell) { mountShell(); import("./push.js").then((p) => { p.initPush(); p.maybeAskPush(); }).catch(() => {}); } else refreshMe();
    }, (e) => {
      console.error(e);
      root.replaceChildren(h("div", { class: "center-screen" }, h("div", { class: "card narrow" }, h("div", { class: "card-pad" },
        h("h2", { class: "big" }, "Can't reach the database"),
        h("p", { class: "muted" }, e.message),
        e.code === "permission-denied" ? h("p", { class: "muted" }, "Usually this means the Firestore rules aren't published yet. In the Firebase console go to Firestore Database → Rules, paste in firestore.rules from this project and click Publish.") : null,
        h("div", { class: "row gap" },
          h("button", { class: "btn primary", onclick: async () => { try { await user.getIdToken(true); } catch {} location.reload(); } }, "Try again"),
          h("button", { class: "btn ghost", onclick: () => signOut(auth) }, icon("logout"), "Sign out"))))));
    });
  });
}

// ── Shell ─────────────────────────────────────────────────────
const NAV = [
  ["feed", "Feed", "feed"],
  ["board", "Projects", "slate"],
  ["people", "People", "users"],
  ["dm", "Messages", "chat"],
  ["servers", "Servers", "servers"],
  ["tools", "Tools", "tools"],
];

function railBtn(key, label, ic, extra) {
  return h("a", { class: "rail-btn", href: `#/${key}`, "data-nav": key, title: label, "aria-label": label }, h("span", { class: "rail-ic" }, icon(ic), extra || null), h("span", { class: "rail-label" }, label));
}

function mountShell() {
  notifBadge = h("span", { class: "badge nb", hidden: true });
  dmBadge = h("span", { class: "badge dot", hidden: true });
  railServers = h("div", { class: "rail-servers" });
  const meBtn = h("a", { class: "rail-me", "data-nav": "u", title: "Your profile" });

  const rail = h("nav", { class: "rail" },
    h("span", { class: "rail-hl" }),
    h("a", { class: "rail-logo", href: "#/feed", title: SITE.name }, logoMark(), h("span", { class: "rail-label brand" }, SITE.name.toUpperCase(), h("i", { class: "logo-dot" }, "."))),
    railBtn("feed", "Feed", "feed"),
    railBtn("board", "Projects", "slate"),
    railBtn("screening", "Screening", "film"),
    railBtn("people", "People", "users"),
    railBtn("dm", "Messages", "chat", dmBadge),
    h("button", { class: "rail-btn", title: "Notifications", "aria-label": "Notifications", onclick: openNotifications }, h("span", { class: "rail-ic" }, icon("bell"), notifBadge), h("span", { class: "rail-label" }, "Notifications")),
    railBtn("servers", "Servers", "servers"),
    railBtn("tools", "Tools", "tools"),
    FOUNDERS.includes(state.profile?.id) ? railBtn("admin", "Admin", "lock") : null,
    h("div", { class: "rail-rule" }),
    h("div", { class: "rail-section rail-label" }, "Your servers"),
    railServers,
    h("a", { class: "rail-btn add", href: "#/servers", title: "Create or join a server" }, h("span", { class: "rail-ic" }, icon("plus")), h("span", { class: "rail-label" }, "New server")),
    h("div", { class: "grow" }),
    meBtn,
    h("a", { class: "powered rail-label rail-powered", href: "https://treliazori.com", target: "_blank", rel: "noopener" }, "powered by ", h("b", {}, "TRELIAZORI")),
  );
  const mob = h("nav", { class: "mobnav" },
    NAV.map(([k, l, ic]) => h("a", { href: `#/${k}`, "data-nav": k }, icon(ic), h("span", {}, l), k === "dm" ? dmBadge.cloneNode() : null)),
    h("a", { class: "mob-me", "data-nav": "u" }),
  );
  stage = h("main", { class: "stage" });
  // iOS-style large titles collapse into a frosted bar on scroll
  stage.addEventListener("scroll", () => stage.classList.toggle("scrolled", stage.scrollTop > 24), { passive: true });
  shell = h("div", { class: "shell" }, rail, stage, mob);
  root.replaceChildren(shell);
  refreshMe();

  const uid = state.user.uid;
  globalUnsubs.push(onSnapshot(query(collection(db, "servers"), where("members", "array-contains", uid)), (snap) => {
    const servers = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toDate(a.createdAt) - toDate(b.createdAt));
    railServers.replaceChildren(...servers.map(serverTile));
    markActive();
  }, (e) => console.warn("servers", e)));

  globalUnsubs.push(onSnapshot(query(collection(db, "users", uid, "notifications"), orderBy("createdAt", "desc"), limit(40)), (snap) => {
    state.notifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const n = state.notifs.filter((x) => !x.read).length;
    document.querySelectorAll(".badge.nb").forEach((b) => { b.hidden = !n; b.textContent = n > 9 ? "9+" : n; });
  }, (e) => console.warn("notifs", e)));

  globalUnsubs.push(onSnapshot(query(collection(db, "dms"), where("members", "array-contains", uid), limit(200)), (snap) => {
    state.dms = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).sort((a, b) => toDate(b.updatedAt) - toDate(a.updatedAt));
    const unread = state.dms.some((d) => isUnread(d, uid));
    document.querySelectorAll(".badge.dot").forEach((b) => (b.hidden = !unread));
    document.dispatchEvent(new CustomEvent("dms-changed"));
  }, (e) => console.warn("dms", e)));

  window.addEventListener("hashchange", route);
  route();
  import("./tour.js").then((t) => t.maybeStartTour());
}

export function isUnread(dm, uid) {
  if (!dm.lastSender || dm.lastSender === uid) return false;
  const r = dm.read?.[uid];
  return !r || toDate(r) < toDate(dm.updatedAt);
}

function teardownShell() {
  if (!shell) return;
  globalUnsubs.forEach((u) => u()); globalUnsubs = [];
  routeUnsubs.forEach((u) => u()); routeUnsubs = [];
  window.removeEventListener("hashchange", route);
  shell = null;
}

function refreshMe() {
  const me = state.profile;
  document.querySelectorAll(".rail-me, .mob-me").forEach((a) => {
    a.href = `#/u/${me.handle}`;
    const rail = a.classList.contains("rail-me");
    a.replaceChildren(avatar(me, rail ? 34 : 26), rail ? h("span", { class: "rail-label" }, h("b", {}, me.name), h("small", {}, "View profile")) : h("span", {}, "Me"));
  });
}

function logoMark() {
  const s = h("span", { class: "logo" });
  s.innerHTML = `<svg viewBox="0 0 32 32" width="32" height="32"><rect width="32" height="32" rx="8" fill="var(--accent)"/><path d="M8 14h16v10H8z M8 14l-.5-3.5L23 8l.6 3.6" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`;
  return s;
}

function serverTile(s) {
  const tile = s.icon
    ? h("img", { src: s.icon, alt: "" })
    : h("span", { class: "tile-init", style: { background: colorFor(s.id) } }, initials(s.name));
  return h("a", { class: "rail-btn server", href: `#/s/${s.id}`, "data-nav": `s/${s.id}`, title: s.name }, h("span", { class: "rail-ic" }, tile), h("span", { class: "rail-label" }, s.name));
}

function markActive() {
  const p = (location.hash.slice(2) || "feed").split("/");
  const key = p[0] === "s" ? `s/${p[1]}` : (p[0] === "join" || p[0] === "cs") ? "servers" : p[0] === "shoots" ? "board" : p[0];
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === key));
  // slide the sidebar highlight to the active item
  const hl = document.querySelector(".rail-hl");
  const on = document.querySelector(".rail [data-nav].active");
  if (hl) {
    if (on) { hl.style.transform = `translateY(${on.offsetTop}px)`; hl.style.height = on.offsetHeight + "px"; hl.style.opacity = 1; }
    else hl.style.opacity = 0;
  }
}

// ── Router ────────────────────────────────────────────────────
async function route() {
  routeUnsubs.forEach((u) => u()); routeUnsubs = [];
  const token = ++routeToken;
  const ctx = makeCtx(token);
  const parts = (location.hash.slice(2) || "feed").split("/").map(decodeURIComponent);
  markActive();
  const view = h("div", { class: "view" });
  const swap = async () => {
    stage.replaceChildren(view);
    stage.scrollTop = 0;
    stage.classList.remove("scrolled");
    await render();
    await new Promise((r) => setTimeout(r, 140)); // let cached data paint before the transition finishes
  };
  // Smooth page morph where the browser supports it (Chrome, Edge, Safari 18+)
  // (skipped while the loading slate is up: page transitions are drawn above everything, which made the menu flash over it)
  if (document.startViewTransition && !document.getElementById("boot") && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.documentElement.classList.add("vt");
    const vt = document.startViewTransition(swap);
    vt.ready.catch(() => {}); vt.finished.catch(() => {});   // fast navigation can interrupt a transition; that's fine
  } else swap();

  async function render() {
  try {
    switch (parts[0]) {
      case "feed": (await import("./views/feed.js")).renderFeed(view, ctx); break;
      case "board":
        if (parts[1]) (await import("./views/project.js")).renderProject(view, ctx, parts[1]);
        else (await import("./views/board.js")).renderBoard(view, ctx);
        break;
      case "s": (await import("./views/server.js")).renderServer(view, ctx, parts[1], parts[2]); break;
      case "servers": (await import("./views/servers.js")).renderServers(view, ctx); break;
      case "join": (await import("./views/servers.js")).joinByCode(parts[1]); break;
      case "dm": (await import("./views/dms.js")).renderDMs(view, ctx, parts[1]); break;
      case "u": (await import("./views/profile.js")).renderProfile(view, ctx, parts[1]); break;
      case "people": (await import("./views/directory.js")).renderDirectory(view, ctx); break;
      case "tools": (await import("./views/tools.js")).renderTools(view, ctx, parts.slice(1)); break;
      case "screening": (await import("./views/screening.js")).renderScreening(view, ctx, parts.slice(1)); break;
      case "admin": (await import("./admin.js")).renderAdmin(view, ctx); break;
      case "shoots": (await import("./views/shoots.js")).renderShoots(view, ctx); break;
      case "cs": (await import("./views/tool-callsheet.js")).renderSharedCallsheet(view, ctx, parts[1], parts[2]); break;
      default: navigate("/feed");
    }
  } catch (e) {
    console.error(e);
    if (token === routeToken) view.replaceChildren(empty("This view crashed", e.message));
  }
  }
}

// ── Notifications panel ───────────────────────────────────────
function notifText(n) {
  switch (n.kind) {
    case "application": return [h("b", {}, n.fromName), ` applied for ${n.role || "a role"} on `, h("b", {}, n.projectTitle)];
    case "accepted": return [h("b", {}, n.fromName), " accepted you onto ", h("b", {}, n.projectTitle), n.serverId ? ". You've been added to the project server." : "."];
    case "declined": return [h("b", {}, n.fromName), " passed on your application for ", h("b", {}, n.projectTitle)];
    case "comment": return [h("b", {}, n.fromName), " commented: ", h("span", { class: "dim" }, `“${n.text}”`)];
    case "server": return [h("b", {}, n.fromName), " added you to ", h("b", {}, n.serverName)];
    case "spotlight": return [h("b", {}, n.fromName), " put you in their spotlight"];
    case "credit": return [h("b", {}, n.fromName), " credited you as ", h("b", {}, n.role || "crew"), " on ", h("b", {}, n.projectTitle || "a project")];
    case "callsheet": return [h("b", {}, n.fromName), " sent the call sheet for ", h("b", {}, n.serverName || "your project"), n.dayLabel ? ` — ${n.dayLabel}` : ""];
    default: return [h("b", {}, n.fromName), " ", n.text || ""];
  }
}
function notifHref(n) {
  if (n.kind === "spotlight" && n.fromHandle) return `#/u/${n.fromHandle}`;
  if (n.kind === "callsheet" && n.serverId && n.csId) return `#/cs/${n.serverId}/${n.csId}`;
  if (n.kind === "accepted" && n.serverId) return `#/s/${n.serverId}`;
  if (n.projectId) return `#/board/${n.projectId}`;
  if (n.serverId) return `#/s/${n.serverId}`;
  if (n.postAuthorHandle) return `#/u/${n.postAuthorHandle}`;
  return "#/feed";
}
export function openNotifications() {
  const list = state.notifs || [];
  const promo = h("div", {});
  import("./push.js").then((p) => { const c = p.pushPromo(); if (c) promo.replaceChildren(c); }).catch(() => {});
  const m = modal({
    title: "Notifications",
    body: h("div", {}, promo, list.length
      ? h("div", { class: "notifs" }, list.map((n) => h("a", { class: `notif ${n.read ? "" : "unread"}`, href: notifHref(n), onclick: () => m.close() },
          avatar({ name: n.fromName, photo: n.fromPhoto, id: n.fromId }, 34),
          h("div", { class: "notif-text" }, notifText(n)),
          h("span", { class: "mono dim" }, ago(n.createdAt)),
        )))
      : empty("No notifications yet", "Applications, acceptances and comments will show up here.")),
    actions: [
      h("button", { class: "btn ghost", onclick: async () => { m.close(); (await import("./push.js")).pushSettingsModal(); } }, icon("bell"), "Settings"),
      ...(list.some((n) => !n.read) ? [h("button", { class: "btn ghost", onclick: markAllRead }, icon("check"), "Mark all read")] : []),
    ],
  });
  async function markAllRead() {
    const b = writeBatch(db);
    list.filter((n) => !n.read).forEach((n) => b.update(doc(db, "users", state.user.uid, "notifications", n.id), { read: true }));
    await b.commit();
    m.close();
  }
}
