// "Get the app" banner for phones. iPhone: shows how to Add to Home Screen. Android: one-tap install.
import { h, icon, modal } from "./ui.js";

const KEY = "install-dismissed";
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isPhone = () => document.documentElement.classList.contains("force-phone") || matchMedia("(max-width: 760px)").matches;

export function installBanner() {
  try { if (localStorage.getItem(KEY)) return null; } catch {}
  if (isStandalone() || !isPhone()) return null;

  const el = h("div", { class: "install-banner" });
  const dismiss = () => { try { localStorage.setItem(KEY, "1"); } catch {} el.classList.add("out"); setTimeout(() => el.remove(), 300); };
  const draw = () => {
    const canPrompt = !!window.__installPrompt;
    if (!isIOS() && !canPrompt) { el.hidden = true; return; }   // Android browser hasn't offered install yet
    el.hidden = false;
    el.replaceChildren(
      h("img", { class: "ib-icon", src: "assets/icon-192.png", alt: "" }),
      h("div", { class: "grow" }, h("b", {}, "Get the app"), h("span", {}, "Add PROJECT. to your home screen")),
      h("button", { class: "btn primary sm", onclick: async () => {
        if (window.__installPrompt) {
          window.__installPrompt.prompt();
          const { outcome } = await window.__installPrompt.userChoice;
          window.__installPrompt = null;
          if (outcome === "accepted") dismiss();
        } else iosHowTo();
      } }, canPrompt ? "Install" : "How"),
      h("button", { class: "icon-btn sm", title: "Not now", onclick: dismiss }, icon("x")));
  };
  document.addEventListener("installable", draw);
  draw();
  return el;
}

function iosHowTo() {
  const share = h("span", { class: "ios-share" });
  share.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7.5 7.5L12 3l4.5 4.5"/><path d="M8 11H6v10h12V11h-2"/></svg>`;
  const plus = h("span", { class: "ios-share" });
  plus.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
  modal({
    title: "Add to Home Screen",
    body: h("ol", { class: "ios-steps" },
      h("li", {}, h("span", { class: "n" }, "1"), h("span", {}, "Tap the ", h("b", {}, "Share"), " button ", share, " in Safari. On newer iPhones it's inside the ", h("b", {}, "···"), " menu.")),
      h("li", {}, h("span", { class: "n" }, "2"), h("span", {}, "Scroll down and tap ", h("b", {}, "Add to Home Screen"), " ", plus)),
      h("li", {}, h("span", { class: "n" }, "3"), h("span", {}, "Tap ", h("b", {}, "Add"), ". PROJECT. opens full-screen like an app."))),
  });
}
