// Small UI kit: element builder, icons, modals, toasts, formatting, images.
import { USE_STORAGE, FOUNDERS, SITE } from "./config.js";

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else if (k === "dataset") Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false || k === "") continue;
    el.append(k instanceof Node ? k : String(k));
  }
}

// ── Icons (hand-drawn 24px stroke set) ───────────────────────
const C = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
const ICONS = {
  feed: "M3 4h18v16H3z M3 8h18 M3 16h18 M7 4v4 M12 4v4 M17 4v4 M7 16v4 M12 16v4 M17 16v4",
  slate: "M3 10h18v10H3z M3 10L2.2 6.2 19.6 2.6l.8 3.9z M7.4 5.2l2.6 3.7 M12.6 4.1l2.6 3.7 M3 14h18",
  chat: "M4 4h16v12h-9l-5 4v-4H4z",
  servers: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  plus: "M12 5v14 M5 12h14",
  compass: `${C(12, 12, 9)} M15.5 8.5l-2 5-5 2 2-5z`,
  heart: "M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z",
  comment: "M20 11.5a8 7.5 0 0 1-11.8 6.6L4 19.5l1.3-3.8A7.2 7.2 0 0 1 4 11.5a8 7.5 0 0 1 16 0z",
  image: `M3 5h18v14H3z M3 16l5-5 4 4 2.5-2.5L21 19 ${C(16, 9, 1.5)}`,
  send: "M4 12L20 4l-5 16-3-7z M12 13l8-9",
  hash: "M5 9h14 M5 15h14 M10 4L8 20 M16 4l-2 16",
  sliders: `M4 7h9 M17 7h3 M4 17h3 M11 17h9 ${C(15, 7, 2)} ${C(9, 17, 2)}`,
  bell: "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0",
  x: "M6 6l12 12 M18 6L6 18",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  file: "M6 3h8l4 4v14H6z M14 3v4h4 M9 13h6 M9 17h6",
  user: `${C(12, 8, 4)} M4 21a8 8 0 0 1 16 0`,
  users: `${C(9, 8, 3.5)} M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 7 M18 13.5a6.5 6.5 0 0 1 3.5 6.5`,
  logout: "M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10",
  crown: "M4 18h16l-1.5-10-4.5 4-2-6-2 6-4.5-4z",
  search: `${C(11, 11, 6.5)} M16 16l4.5 4.5`,
  dots: `${C(5, 12, 1)} ${C(12, 12, 1)} ${C(19, 12, 1)}`,
  check: "M5 12.5l4.5 4.5L19 7",
  edit: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  back: "M15 5l-7 7 7 7",
  upload: "M12 16V4 M7 9l5-5 5 5 M4 20h16",
  door: "M5 21V4h10v17 M15 7h4v14 M3 21h18 M11 12v1",
  globe: `${C(12, 12, 9)} M3 12h18 M12 3c3 3.5 3 14.5 0 18 M12 3c-3 3.5-3 14.5 0 18`,
  lock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  menu: "M4 7h16 M4 12h16 M4 17h16",
  rec: C(12, 12, 4),
  pin: `M12 21s-6.5-6.4-6.5-11a6.5 6.5 0 0 1 13 0c0 4.6-6.5 11-6.5 11z ${C(12, 10, 2.2)}`,
  calendar: "M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5",
  ticket: "M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z M14 7v10",
  sun: `${C(12, 12, 4)} M12 2.5v2 M12 19.5v2 M5.3 5.3l1.4 1.4 M17.3 17.3l1.4 1.4 M2.5 12h2 M19.5 12h2 M5.3 18.7l1.4-1.4 M17.3 6.7l1.4-1.4`,
  cloud: "M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z",
  rain: "M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z M8.5 17.5l-1 2.5 M12.5 17.5l-1 2.5 M16.5 17.5l-1 2.5",
  snow: "M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z M8 18.5h.01 M12 20h.01 M16 18.5h.01",
  storm: "M7 14h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 14z M12.5 15l-2 3.2h3.5l-2 3.3",
  fog: "M4 8h16 M4 12h16 M6 16h12 M8 20h8",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  bolt: "M13 2.5L4.5 13.5h6.5l-1 8 8.5-11h-6.5z",
  dollar: "M12 3v18 M16.5 7.5c-.8-1.4-2.5-2-4.5-2-2.5 0-4 1.2-4 3s1.6 2.6 4 3.2 4.5 1.4 4.5 3.3-1.8 3.2-4.5 3.2c-2.2 0-3.9-.8-4.7-2.3",
  script: "M6 3h9l3 3v15H6z M15 3v3h3 M9 10h6 M10.5 13.5h3 M9 17h6",
  tools: "M14.7 4.3a4 4 0 0 0-4.5 5.2L3.8 15.9a1.9 1.9 0 0 0 2.7 2.7l6.4-6.4a4 4 0 0 0 5.2-4.5l-2.5 2.5-2.4-.4-.4-2.4z",
  wind: "M3 9h11a3 3 0 1 0-3-3 M3 13h15a3 3 0 1 1-3 3 M3 17h6",
  drop: "M12 3.5s6 6.3 6 10.5a6 6 0 0 1-12 0c0-4.2 6-10.5 6-10.5z",
  clock: `${C(12, 12, 9)} M12 7v5l3.2 2`,
  printer: "M7 9V3.5h10V9 M6.5 17.5H4V10h16v7.5h-2.5 M7 14h10v6.5H7z",
  download: "M12 4v11 M7 10.5l5 5 5-5 M4 20h16",
  locate: `${C(12, 12, 3)} ${C(12, 12, 7.5)} M12 2v2.5 M12 19.5V22 M2 12h2.5 M19.5 12H22`,
  hospital: "M4 4h16v16H4z M12 8v8 M8 12h8",
  copy: "M8 8h12v12H8z M16 8V4H4v12h4",
  play: "M8 5.5v13l11-6.5z",
  film: "M4 4h16v16H4z M8 4v16 M16 4v16 M4 8h4 M4 12h4 M4 16h4 M16 8h4 M16 12h4 M16 16h4",
  spot: "M10.5 2.5h3 M10.8 2.5L3.5 21 M13.2 2.5L20.5 21 M12 11a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4 M7.8 21c.7-2.8 2.3-4.3 4.2-4.3s3.5 1.5 4.2 4.3",
};
export function icon(name, cls = "") {
  const s = document.createElement("span");
  s.className = "ic " + cls;
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ""}"/></svg>`;
  return s;
}

// ── Toasts ────────────────────────────────────────────────────
let toastHost;
export function toast(msg, kind = "") {
  toastHost ??= document.body.appendChild(h("div", { class: "toasts" }));
  const t = h("div", { class: `toast ${kind}` }, msg);
  toastHost.append(t);
  setTimeout(() => t.classList.add("out"), 3600);
  setTimeout(() => t.remove(), 4000);
}
export function fail(err) {
  console.error(err);
  toast(friendlyError(err), "err");
}
export function friendlyError(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "Wrong email or password.",
    "auth/wrong-password": "Wrong email or password.",
    "auth/user-not-found": "No account with that email.",
    "auth/email-already-in-use": "That email already has an account. Sign in instead.",
    "auth/weak-password": "Password needs at least 6 characters.",
    "auth/invalid-email": "That email doesn't look right.",
    "auth/popup-closed-by-user": "Google sign-in was closed.",
    "auth/too-many-requests": "Too many tries. Wait a minute and try again.",
    "auth/unauthorized-domain": "This domain isn't authorized in Firebase Auth settings.",
    "permission-denied": "You don't have permission to do that.",
    "storage/unauthorized": "Upload blocked by storage rules.",
    "failed-precondition": "Firestore needs an index for this. Check the console for a link.",
  };
  return map[code] || err?.message || "Something went wrong.";
}

// ── Modal ─────────────────────────────────────────────────────
export function modal({ title, body, actions = [], cls = "" }) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    overlay.classList.add("closing");
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (e) => e.key === "Escape" && close();
  const box = h(
    "div",
    { class: `modal ${cls}`, role: "dialog", "aria-modal": "true" },
    h("header", { class: "modal-head" }, h("h2", {}, title), h("button", { class: "icon-btn", onclick: close, "aria-label": "Close" }, icon("x"))),
    h("div", { class: "modal-body" }, body),
    actions.length ? h("footer", { class: "modal-foot" }, actions) : null,
  );
  const overlay = h("div", { class: "overlay", onmousedown: (e) => e.target === overlay && close() }, box);
  document.body.append(overlay);
  document.addEventListener("keydown", onKey);
  setTimeout(() => box.querySelector("input:not([type=file]),textarea,select")?.focus(), 30);
  return { el: box, close };
}

export function confirmBox(text, ok = "Delete", danger = true) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: "Are you sure?",
      body: h("p", { class: "muted" }, text),
      actions: [
        h("button", { class: "btn ghost", onclick: () => { done = true; m.close(); resolve(false); } }, "Cancel"),
        h("button", { class: `btn ${danger ? "danger" : "primary"}`, onclick: () => { done = true; m.close(); resolve(true); } }, ok),
      ],
    });
    const obs = new MutationObserver(() => { if (!m.el.isConnected) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.disabled = true; btn.textContent = label || "Working…"; }
  else { btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
}

// ── Time ──────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAY = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export function toDate(ts) {
  if (!ts) return new Date();
  if (typeof ts.toDate === "function") return ts.toDate();
  if (ts.seconds != null) return new Date(ts.seconds * 1000);
  return new Date(ts);
}
export const timecode = (ts) => { const d = toDate(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const dayKey = (ts) => toDate(ts).toDateString();
export const dayLabel = (ts) => {
  const d = toDate(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return "TODAY";
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "YESTERDAY";
  return `${DAY[d.getDay()]} · ${MON[d.getMonth()]} ${pad(d.getDate())}${d.getFullYear() !== now.getFullYear() ? " " + d.getFullYear() : ""}`;
};
export function ago(ts) {
  const d = toDate(ts), s = (Date.now() - d) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return `${MON[d.getMonth()]} ${pad(d.getDate())}`;
}

// ── People ────────────────────────────────────────────────────
const STOCK = ["#b4532a", "#3f6f62", "#8a6d1f", "#4b5d86", "#7b3f57", "#5c6b2e", "#2f6b84", "#8a4b2a"];
export function colorFor(id = "") {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return STOCK[n % STOCK.length];
}
export function initials(name = "?") {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}
export function avatar(p, size = 36, cls = "") {
  const name = p?.name || p?.displayName || "?";
  const style = { width: size + "px", height: size + "px", fontSize: Math.round(size * 0.4) + "px" };
  const url = p?.photo || p?.photoURL;
  const uid = p?.id || p?.uid || null;
  const fallback = () => h("span", { class: `av av-init ${cls}`, style: { ...style, background: colorFor(uid || name) }, dataset: uid ? { uid, size } : undefined }, initials(name));
  if (url) {
    const img = h("img", { class: `av ${cls}`, src: url, alt: "", style, loading: "lazy", referrerpolicy: "no-referrer", dataset: uid ? { uid, size } : undefined });
    img.addEventListener("error", () => img.replaceWith(fallback()), { once: true }); // broken photo → initials, never a blank circle
    return img;
  }
  return fallback();
}
/** Snapshot of a profile stored next to things a user creates (posts, messages…). */
export const authorOf = (me) => ({ name: me.name, handle: me.handle, photo: me.photo || null, program: me.program || "", campus: me.campus || "" });

// ── Text ──────────────────────────────────────────────────────
export function safeUrl(u) {
  if (!u) return null;
  u = String(u).trim();
  if (!/^https?:\/\//i.test(u)) u = "https://" + u;
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
}
export function linkify(text = "") {
  const frag = document.createDocumentFragment();
  const re = /\b((?:https?:\/\/|www\.)[^\s<]+[^\s<.,:;"')\]!?])/gi;
  let last = 0, m;
  while ((m = re.exec(text))) {
    frag.append(text.slice(last, m.index));
    const href = safeUrl(m[1]);
    frag.append(href ? h("a", { href, target: "_blank", rel: "noopener noreferrer" }, m[1]) : m[1]);
    last = m.index + m[1].length;
  }
  frag.append(text.slice(last));
  return frag;
}
export function rid(n = 8) {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const a = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(a, (x) => abc[x % abc.length]).join("");
}
export function plural(n, w) { return `${n} ${w}${n === 1 ? "" : "s"}`; }

// ── Images ────────────────────────────────────────────────────
/** Shrinks an image client-side so uploads stay small (and storage stays free). */
export async function compressImage(file, max = 1600, quality = 0.84) {
  if (!USE_STORAGE) { max = Math.min(max, 1080); quality = Math.min(quality, 0.72); }
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), hgt = Math.round(bmp.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = hgt;
  c.getContext("2d").drawImage(bmp, 0, 0, w, hgt);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
  return { blob, w, h: hgt };
}
export function pickFiles(accept) {
  return new Promise((resolve) => {
    const inp = h("input", { type: "file", accept, multiple: true, style: { display: "none" } });
    inp.addEventListener("change", () => { resolve([...inp.files]); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}
/** Compresses an image until its data URL is under `maxChars` (keeps multi-photo posts under Firestore's 1 MB limit). */
export async function compressToBudget(file, maxChars, max = 1600) {
  let q = 0.84, size = max, out;
  for (let i = 0; i < 9; i++) {
    out = await compressImage(file, size, q);
    const chars = Math.ceil(out.blob.size / 3) * 4 + 23;
    if (chars <= maxChars) return out;
    if (q > 0.55) q -= 0.08; else size = Math.round(size * 0.82);
  }
  return out;
}
export function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = h("input", { type: "file", accept, style: { display: "none" } });
    inp.addEventListener("change", () => { resolve(inp.files[0] || null); inp.remove(); });
    document.body.append(inp);
    inp.click();
  });
}

// ── Form bits ─────────────────────────────────────────────────
export function field(label, control, hint) {
  // A <label> forwards clicks to its first button, so only wrap single inputs in one
  const single = control instanceof Element && /^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName);
  return h(single ? "label" : "div", { class: "field" }, h("span", { class: "field-label" }, label), control, hint ? h("span", { class: "field-hint" }, hint) : null);
}
export function select(options, value, attrs = {}) {
  return h("select", attrs, options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return h("option", { value: v, selected: v === value }, l);
  }));
}
/** Toggleable chip group. Returns { el, value() } */
export function chips(options, selected = [], { single = false, max = 99, segmented = false } = {}) {
  const set = new Set(selected);
  const el = h("div", { class: `chips ${segmented ? "seg" : ""}` });
  const thumb = segmented ? h("span", { class: "seg-thumb" }) : null;
  const moveThumb = () => {
    const on = el.querySelector(".chip.on");
    if (!thumb || !on || !on.offsetWidth) return;
    thumb.style.width = on.offsetWidth + "px";
    thumb.style.transform = `translateX(${on.offsetLeft - 2}px)`;
  };
  if (segmented) new ResizeObserver(moveThumb).observe(el);
  const draw = () => {
    el.replaceChildren(...options.map((o) => h("button", {
      type: "button",
      class: `chip ${set.has(o) ? "on" : ""}`,
      onclick: () => {
        if (single) { set.clear(); set.add(o); }
        else if (set.has(o)) set.delete(o);
        else if (set.size < max) set.add(o);
        draw();
        el.dispatchEvent(new Event("change"));
      },
    }, o)));
    if (thumb) { el.prepend(thumb); requestAnimationFrame(moveThumb); }
  };
  draw();
  return { el, value: () => [...set] };
}
export function empty(title, text, action) {
  return h("div", { class: "empty" }, h("h3", {}, title), text ? h("p", {}, text) : null, action || null);
}
export function errorBox(err) {
  return empty("Couldn't load this", friendlyError(err));
}

/** Gray placeholder blocks shown while data loads. */
export function skeleton(kind = "post", n = 3) {
  const one = () => kind === "post"
    ? h("div", { class: "sk sk-post" }, h("div", { class: "sk-row" }, h("i", { class: "sk-av" }), h("div", { class: "grow" }, h("i", { class: "sk-line w40" }), h("i", { class: "sk-line w25" }))), h("i", { class: "sk-media" }), h("i", { class: "sk-line w70" }))
    : h("div", { class: "sk sk-card" }, h("i", { class: "sk-line w25" }), h("i", { class: "sk-line w40 tall" }), h("i", { class: "sk-line w70" }), h("i", { class: "sk-line w55" }));
  return Array.from({ length: n }, one);
}

/** Opens an image fullscreen, zooming from where it sits on the page. */
export function lightbox(img) {
  const r = img.getBoundingClientRect();
  const big = h("img", { src: img.currentSrc || img.src, class: "lb-img", alt: "" });
  const ov = h("div", { class: "lb" }, big);
  document.body.append(ov);
  const W = innerWidth, H = innerHeight;
  const ratio = (img.naturalWidth || r.width) / (img.naturalHeight || r.height);
  let w = Math.min(W * 0.92, 1400), hh = w / ratio;
  if (hh > H * 0.88) { hh = H * 0.88; w = hh * ratio; }
  const x = (W - w) / 2, y = (H - hh) / 2;
  Object.assign(big.style, { width: w + "px", height: hh + "px", left: x + "px", top: y + "px" });
  const from = `translate(${r.left - x}px, ${r.top - y}px) scale(${r.width / w}, ${r.height / hh})`;
  big.animate([{ transform: from, borderRadius: "14px" }, { transform: "none", borderRadius: "6px" }], { duration: 420, easing: "cubic-bezier(.32,.72,0,1)" });
  requestAnimationFrame(() => ov.classList.add("on"));
  const close = () => {
    ov.classList.remove("on");
    const r2 = img.getBoundingClientRect();
    const to = `translate(${r2.left - x}px, ${r2.top - y}px) scale(${r2.width / w}, ${r2.height / hh})`;
    big.animate([{ transform: "none" }, { transform: to, borderRadius: "14px" }], { duration: 320, easing: "cubic-bezier(.32,.72,0,1)", fill: "forwards" }).onfinish = () => ov.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e) => e.key === "Escape" && close();
  ov.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
}

/** "Holy Father" tag next to a name (only for accounts in FOUNDERS). `label` = the larger version for profiles. */
export function founderMark(uid, label = false) {
  if (!uid || !FOUNDERS.includes(uid)) return null;
  return h("span", { class: `founder-pill ${label ? "" : "sm"}`, title: `Creator of ${SITE.name}` }, "Holy Father");
}

// ── Server positions (Director, DP, Gaffer…) — colored by department ──
const DEPTS = [
  ["#ff453a", /direct|\bad\b|1st ad|2nd ad|assistant director|script sup|showrunner/],
  ["#ff9f0a", /produc|\bpa\b|\bupm\b|line prod|coordinator|location/],
  ["#0a84ff", /\bdp\b|cinematograph|camera|\bac\b|1st ac|2nd ac|focus|\bdit\b|photograph|steadicam|drone/],
  ["#ffd60a", /gaffer|grip|electric|best boy|lighting|\bkey grip/],
  ["#64d2ff", /sound|boom|mixer|audio|composer|music/],
  ["#bf5af2", /design|\bart\b|costume|wardrobe|makeup|hair|\bmua\b|props|set dec/],
  ["#30d158", /edit|color|vfx|post|\bcg|anim|motion/],
  ["#ff375f", /actor|actress|cast|lead|supporting|extra|stunt|talent/],
  ["#5e5ce6", /writ|screenwrit/],
];
export function posColor(role = "") {
  const r = role.toLowerCase();
  for (const [c, re] of DEPTS) if (re.test(r)) return c;
  return "#8e8e93";
}
export function posTag(role, sm = true) {
  return role ? h("span", { class: `pos-tag ${sm ? "sm" : ""}`, style: { "--pos": posColor(role) } }, role) : null;
}
