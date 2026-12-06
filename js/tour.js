// First-visit tour: spotlights each part of the menu with a short explanation. Runs once per account.
import { db, doc, updateDoc } from "./fb.js";
import { h, icon } from "./ui.js";
import { SITE } from "./config.js";
import { state } from "./state.js";

const STEPS = [
  { title: "welcome", text: "Here's a quick tour of how everything works. It takes about 30 seconds." },
  { nav: "feed", icon: "feed", title: "Feed", text: "Share stills, behind-the-scenes and finished work. Post up to 10 photos at once, and double-tap a photo to like it." },
  { nav: "board", icon: "slate", title: "Projects", text: "Post your film with the roles you need and a link to the script. People apply, you accept or pass, and everyone you accept joins the project's server." },
  { nav: "people", icon: "users", title: "People", text: "Find cast and crew by craft and city. Turn on “Available for work” in your profile so people can find you." },
  { nav: "dm", icon: "chat", title: "Messages", text: "Message anyone directly. Send photos and files, and see when they've read it." },
  { nav: "servers", icon: "servers", title: "Servers", text: "Group chats with channels for your crew. Project servers come with a #scheduling channel: a full stripboard schedule for planning the shoot." },
  { nav: "tools", icon: "tools", title: "Tools", text: "Sun & weather for your shoot day, a call sheet maker, a script analyzer, a power calculator and a budget maker." },
  { nav: "notifs", icon: "bell", title: "Notifications", text: "Applications, acceptances and comments show up here." },
  { nav: "u", icon: "user", title: "Your profile", text: "Add your photo, what you do, your city and your reel. That's what people see before they hire you." },
  { title: "You're all set.", text: "Go make something.", last: true },
];

const key = (uid) => `tour-done:${uid}`;

export function shouldShowTour() {
  const me = state.profile;
  if (!me || me.tourDone) return false;
  try { if (localStorage.getItem(key(me.id))) return false; } catch {}
  return true;
}

function markDone() {
  const me = state.profile;
  if (!me) return;
  try { localStorage.setItem(key(me.id), "1"); } catch {}
  updateDoc(doc(db, "users", me.id), { tourDone: true }).catch(() => {});
}

function targetFor(step) {
  if (!step.nav) return null;
  const mobile = document.documentElement.classList.contains("force-phone") || matchMedia("(max-width: 760px)").matches;
  let el;
  if (step.nav === "notifs") el = mobile ? document.querySelector(".feed-bell") : document.querySelector('.rail button[title="Notifications"]');
  else if (step.nav === "u") el = document.querySelector(mobile ? ".mob-me" : ".rail-me");
  else el = document.querySelector(`${mobile ? ".mobnav" : ".rail"} [data-nav="${step.nav}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? r : null;   // hidden on this screen size → shown as a centered card
}

export function startTour({ replay = false } = {}) {
  if (document.querySelector(".tour")) return;
  let i = 0;
  const hole = h("div", { class: "tour-hole" });
  const card = h("div", { class: "tour-card", role: "dialog", "aria-live": "polite" });
  const root = h("div", { class: "tour" }, hole, card);
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add("on"));

  const close = (done = true) => {
    if (done && !replay) markDone();
    root.classList.remove("on");
    window.removeEventListener("resize", place);
    document.removeEventListener("keydown", onKey);
    setTimeout(() => root.remove(), 350);
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowRight" || e.key === "Enter") go(1);
    else if (e.key === "ArrowLeft") go(-1);
  };
  const go = (d) => {
    const n = i + d;
    if (n < 0) return;
    if (n >= STEPS.length) return close();
    i = n; draw();
  };

  function draw() {
    const s = STEPS[i];
    const dots = h("div", { class: "tour-dots" }, STEPS.map((_, j) => h("i", { class: j === i ? "on" : "" })));
    const title = s.title === "welcome"
      ? h("h3", {}, "Welcome to ", h("span", { class: "tour-logo" }, SITE.name.toUpperCase(), h("i", { class: "logo-dot" }, ".")))
      : h("h3", {}, s.title);
    card.replaceChildren(...[
      s.icon ? h("span", { class: "tour-ic" }, icon(s.icon)) : null,
      title,
      h("p", {}, s.text),
      h("div", { class: "tour-foot" },
        i === 0 || s.last ? h("span") : dots,
        h("div", { class: "tour-btns" },
          !s.last ? h("button", { class: "btn ghost sm", onclick: () => close() }, i === 0 ? "Skip tour" : "Skip") : null,
          i > 0 && !s.last ? h("button", { class: "btn ghost sm", onclick: () => go(-1) }, "Back") : null,
          h("button", { class: "btn primary sm", onclick: () => go(1) }, i === 0 ? "Start tour" : s.last ? "Done" : "Next"))),
    ].filter(Boolean));
    card.classList.remove("swap"); void card.offsetWidth; card.classList.add("swap");
    place();
    card.querySelector(".btn.primary")?.focus({ preventScroll: true });
  }

  function place() {
    const r = targetFor(STEPS[i]);
    const W = innerWidth, H = innerHeight, pad = 6;
    const cw = Math.min(340, W - 24);
    card.style.width = cw + "px";
    if (!r) {
      root.classList.add("center");
      Object.assign(hole.style, { left: W / 2 + "px", top: H / 2 + "px", width: "0px", height: "0px" });
      const ch = card.offsetHeight;
      card.style.left = (W - cw) / 2 + "px"; card.style.top = Math.max(12, (H - ch) / 2) + "px";
      return;
    }
    root.classList.remove("center");
    Object.assign(hole.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
    const ch = card.offsetHeight;
    let x, y;
    if (r.left < W * 0.35 && r.right + 16 + cw < W) {      // sidebar item → card to the right
      x = r.right + 18; y = Math.min(Math.max(12, r.top + r.height / 2 - ch / 2), H - ch - 12);
    } else if (r.top > H * 0.6) {                         // tab bar item → card above
      y = r.top - ch - 18; x = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), W - cw - 12);
    } else {                                              // anything else → card below
      y = r.bottom + 18; x = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), W - cw - 12);
    }
    card.style.left = x + "px"; card.style.top = y + "px";
  }

  window.addEventListener("resize", place);
  document.addEventListener("keydown", onKey);
  draw();
}

/** Called once the app has loaded: starts the tour for first-time users, after the loading slate is gone. */
export function maybeStartTour() {
  if (!shouldShowTour()) return;
  const wait = () => {
    if (document.getElementById("boot") || document.querySelector(".overlay")) return setTimeout(wait, 300);
    if (shouldShowTour()) startTour();
  };
  setTimeout(wait, 600);
}
