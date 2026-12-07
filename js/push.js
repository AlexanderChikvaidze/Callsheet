// Phone / desktop push notifications (free: Firebase Cloud Messaging + a Cloudflare Worker).
// The Worker URL and the Web Push key live in config.js → PUSH. Until they're filled in, everything here quietly does nothing.
import * as CFG from "./config.js";
import { app, auth, db, doc, setDoc, deleteDoc, updateDoc } from "./fb.js";
import { h, icon, modal, toast, fail, busy } from "./ui.js";
import { state } from "./state.js";

const V = "10.14.1";
const PUSH = CFG.PUSH || {};
const LS = "pushTokenId";
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };

export const pushConfigured = () => !!(PUSH.workerUrl && PUSH.vapidKey && !/PASTE/.test(PUSH.workerUrl + PUSH.vapidKey));
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// "ok" | "setup" (owner hasn't connected the Worker yet) | "ios-install" | "blocked" | "unsupported"
export function pushSupport() {
  if (!pushConfigured()) return "setup";
  const has = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!has) return isIOS() && !isInstalled() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "ok";
}
export const pushOn = () => pushSupport() === "ok" && Notification.permission === "granted" && !!ls.get(LS);

async function messaging() {
  const M = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-messaging.js`);
  if (!(await M.isSupported())) throw new Error("This browser can't receive notifications.");
  return { M, m: M.getMessaging(app) };
}
async function swReg() {
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  return reg;
}
async function tokenId(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].slice(0, 20).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function saveToken() {
  const { M, m } = await messaging();
  const token = await M.getToken(m, { vapidKey: PUSH.vapidKey, serviceWorkerRegistration: await swReg() });
  if (!token) throw new Error("Couldn't register this device.");
  const id = await tokenId(token);
  const old = ls.get(LS);
  if (old && old !== id) await deleteDoc(doc(db, "users", state.user.uid, "pushTokens", old)).catch(() => {});
  await setDoc(doc(db, "users", state.user.uid, "pushTokens", id), {
    token, device: deviceName(), updatedAt: new Date().toISOString(),
  });
  ls.set(LS, id); ls.set("pushUid", state.user.uid);
  return id;
}
function deviceName() {
  const u = navigator.userAgent;
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) || isIOS() ? "iPad" : /Android/.test(u) ? "Android" : /Mac/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : "Computer";
  const br = /Edg\//.test(u) ? "Edge" : /Firefox\//.test(u) ? "Firefox" : /Chrome\//.test(u) ? "Chrome" : /Safari\//.test(u) ? "Safari" : "Browser";
  return isInstalled() ? `${os} app` : `${os} · ${br}`;
}

// Ask permission (must be called from a tap/click) and register this device
export async function enablePush() {
  const s = pushSupport();
  if (s !== "ok") throw new Error(s === "blocked" ? "Notifications are blocked for this site — turn them on in your browser or phone settings." : s === "ios-install" ? "On iPhone, add PROJECT. to your Home Screen first." : "This browser can't receive notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(perm === "denied" ? "Notifications are blocked for this site — turn them on in your browser or phone settings." : "No permission given.");
  await saveToken();
}
export async function disablePush() {
  const id = ls.get(LS);
  try { const { M, m } = await messaging(); await M.deleteToken(m); } catch {}
  if (id && state.user) await deleteDoc(doc(db, "users", state.user.uid, "pushTokens", id)).catch(() => {});
  ls.set(LS, null);
}
// On sign-out: stop sending this person's notifications to this device
export async function pushSignOut() {
  if (ls.get(LS)) await disablePush();
}
// After login: keep this device's token fresh (tokens rotate), silently
export async function initPush() {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return;
  if (ls.get("pushUid") && ls.get("pushUid") !== state.user?.uid) { ls.set(LS, null); return; }  // someone else's device registration
  if (!ls.get(LS)) return;
  try { await saveToken(); } catch (e) { console.warn("push refresh failed", e); }
}

// Tell the Worker to push something that was just written (it checks everything itself)
export async function pushPing(body) {
  if (!pushConfigured() || !auth.currentUser) return;
  try {
    const t = await auth.currentUser.getIdToken();
    await fetch(PUSH.workerUrl, { method: "POST", keepalive: true, headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (e) { console.warn("push ping failed", e); }
}

// ── settings ──────────────────────────────────────────────────
const CATS = [
  ["dm", "Messages", "When someone sends you a DM"],
  ["callsheet", "Call sheets", "When a call sheet is sent to you"],
  ["applications", "Applications", "Applications to your projects, and answers to yours"],
  ["social", "Comments, spotlight & credits", "Comments, spotlights, credits and server invites"],
];
export function pushSettingsModal() {
  const me = state.profile || {};
  const prefs = { dm: true, callsheet: true, applications: true, social: true, ...(me.push || {}) };
  const status = h("div", { class: "push-status" });
  const toggles = h("div", { class: "push-toggles" }, CATS.map(([k, label, sub]) => {
    const inp = h("input", { type: "checkbox", checked: prefs[k] !== false, onchange: async () => {
      prefs[k] = inp.checked;
      try { await updateDoc(doc(db, "users", me.id), { push: { ...prefs } }); state.profile.push = { ...prefs }; } catch (e) { fail(e); inp.checked = !inp.checked; }
    } });
    return h("label", { class: "toggle-row" }, h("span", {}, h("b", {}, label), h("small", {}, sub)), inp, h("i", { class: "switch" }));
  }));
  const m = modal({ title: "Notifications", body: h("div", { class: "stack" }, status, toggles), actions: [h("button", { class: "btn", onclick: () => m.close() }, "Done")] });
  draw();
  function draw() {
    const s = pushSupport();
    const on = pushOn();
    let line, btn = null;
    if (s === "setup") line = "Phone notifications aren't switched on for the site yet.";
    else if (s === "ios-install") line = h("span", {}, "On iPhone, notifications work when PROJECT. is on your Home Screen: tap ", h("b", {}, "Share"), " → ", h("b", {}, "Add to Home Screen"), ", open it from there, and come back here.");
    else if (s === "unsupported") line = "This browser can't receive notifications. Try Chrome, Edge, Firefox or Safari.";
    else if (s === "blocked") line = "Notifications are blocked for this site. Allow them in your browser or phone settings, then reload.";
    else if (on) {
      line = h("span", {}, icon("check"), " This device gets notifications.");
      btn = h("button", { class: "btn sm ghost", onclick: async () => { busy(btn, true, "Turning off…"); await disablePush(); draw(); } }, "Turn off on this device");
    } else {
      line = "Get messages, call sheets and applications on this device, even when the site is closed.";
      btn = h("button", { class: "btn sm primary", onclick: async () => {
        busy(btn, true, "Turning on…");
        try { await enablePush(); toast("Notifications on"); } catch (e) { fail(e); }
        draw();
      } }, icon("bell"), "Turn on for this device");
    }
    status.replaceChildren(h("div", { class: "push-line" }, line), ...[btn].filter(Boolean));
    toggles.hidden = s === "setup";
  }
}

// Small card for the notifications panel: shown only when this device could get pushes but doesn't yet
export function pushPromo(onDone) {
  const s = pushSupport();
  if (pushOn() || s === "setup" || s === "unsupported" || ls.get("pushPromoHidden")) return null;
  const card = h("div", { class: "push-promo" },
    h("div", { class: "push-promo-ic" }, icon("bell")),
    h("div", { class: "grow" }, h("b", {}, "Get these on your phone"), h("div", { class: "dim small" },
      s === "ios-install" ? "Add PROJECT. to your Home Screen, then turn notifications on." : s === "blocked" ? "Notifications are blocked — allow them in your settings." : "Messages, call sheets and applications, even when the site is closed.")),
    s === "ok" ? h("button", { class: "btn sm primary", onclick: async (e) => {
      const b = e.currentTarget; busy(b, true, "…");
      try { await enablePush(); toast("Notifications on"); card.remove(); onDone?.(); } catch (er) { fail(er); busy(b, false); }
    } }, "Turn on") : h("button", { class: "btn sm", onclick: () => pushSettingsModal() }, "How"),
    h("button", { class: "icon-btn", title: "Hide", onclick: () => { ls.set("pushPromoHidden", "1"); card.remove(); } }, icon("x")));
  return card;
}

// ── Gentle reminder a few seconds after opening the app ──────
// Shows only on devices that can get notifications but haven't been asked yet,
// never during the welcome tour, and backs off after "Not now" (3 days, then 10, then stops).
const ASK_AT = "pushAskAt", ASK_N = "pushAskCount";
export function maybeAskPush() {
  let tries = 0;
  const check = () => {
    if (pushSupport() !== "ok" || Notification.permission !== "default" || pushOn()) return;
    const n = +ls.get(ASK_N) || 0, last = +ls.get(ASK_AT) || 0;
    if (n >= 3 || Date.now() - last < (n === 1 ? 3 : 10) * 864e5 * (n ? 1 : 0)) return;
    // wait until the tour is finished and nothing else is open
    const busy = !state.profile?.tourDone || document.querySelector(".tour-hole, .tour-card, .modal-wrap, .modal, .push-ask");
    if (busy) { if (++tries < 60) setTimeout(check, 5000); return; }
    showAsk();
  };
  setTimeout(check, 4000);
}
function showAsk() {
  const close = (snooze) => {
    if (snooze) { ls.set(ASK_AT, String(Date.now())); ls.set(ASK_N, String((+ls.get(ASK_N) || 0) + 1)); }
    el.classList.remove("on"); setTimeout(() => el.remove(), 350);
  };
  const go = h("button", { class: "btn primary", onclick: async () => {
    busy(go, true, "Turning on…");
    try { await enablePush(); toast("Notifications on"); close(false); }
    catch (e) { fail(e); close(true); }
  } }, "Turn on notifications");
  const el = h("div", { class: "push-ask", role: "dialog", "aria-label": "Turn on notifications" },
    h("div", { class: "push-ask-ic" }, icon("bell")),
    h("div", { class: "push-ask-text" },
      h("b", {}, "Don't miss a call time"),
      h("span", {}, "Get a notification when someone messages you, sends a call sheet, or answers your application.")),
    h("div", { class: "push-ask-btns" }, go, h("button", { class: "btn ghost", onclick: () => close(true) }, "Not now")));
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("on")));
}
