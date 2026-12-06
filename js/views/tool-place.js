// Location search box with suggestions + "use my location". Used by Sun & Weather and Call Sheet.
import { h, icon, toast } from "../ui.js";
import { searchPlaces, deviceTZ } from "./tool-sky.js";

export function placePicker({ value = null, placeholder = "Search a place", onPick, compact = false } = {}) {
  let current = value, timer = null, seq = 0, results = [], active = -1;
  const input = h("input", { type: "search", placeholder, autocomplete: "off", spellcheck: false, "aria-label": "Location" });
  const list = h("div", { class: "place-list", hidden: true, role: "listbox" });
  const locate = h("button", { type: "button", class: "icon-btn place-locate", title: "Use my location", onclick: useMine }, icon("locate"));
  const el = h("div", { class: `place ${compact ? "compact" : ""}` }, h("label", { class: "place-box" }, icon("pin", "dim"), input, locate), list);

  input.addEventListener("focus", () => input.select());
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value;
    if (q.trim().length < 2) { close(); return; }
    timer = setTimeout(() => run(q), 280);
  });
  input.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(results.length - 1, active + 1); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); if (results[active >= 0 ? active : 0]) pick(results[active >= 0 ? active : 0]); }
    else if (e.key === "Escape") close();
  });
  input.addEventListener("blur", () => setTimeout(() => { close(); if (current) input.value = label(current); }, 180));

  async function run(q) {
    const my = ++seq;
    list.hidden = false;
    list.replaceChildren(h("div", { class: "place-msg" }, h("span", { class: "spin" }), "Searching…"));
    try {
      const r = await searchPlaces(q);
      if (my !== seq) return;
      results = r; active = r.length ? 0 : -1;
      paint();
    } catch {
      if (my !== seq) return;
      list.replaceChildren(h("div", { class: "place-msg" }, "Couldn't search right now. Check your connection."));
    }
  }
  function paint() {
    list.hidden = false;
    list.replaceChildren(...(results.length ? results.map((r, i) => h("button", {
      type: "button", class: `place-item ${i === active ? "on" : ""}`, onmousedown: (e) => e.preventDefault(), onclick: () => pick(r),
    }, icon("pin"), h("span", {}, h("b", {}, r.name), r.detail ? h("small", {}, r.detail) : null))) : [h("div", { class: "place-msg" }, "No places found. Try a city or neighborhood.")]));
  }
  function close() { list.hidden = true; results = []; active = -1; }
  function pick(r) { current = r; input.value = label(r); close(); input.blur(); onPick?.(r); }
  function useMine() {
    if (!navigator.geolocation) return toast("Location isn't available on this device");
    locate.classList.add("busy");
    navigator.geolocation.getCurrentPosition((pos) => {
      locate.classList.remove("busy");
      pick({ name: "Current location", detail: "", address: "Current location", lat: pos.coords.latitude, lng: pos.coords.longitude, tz: deviceTZ() });
    }, () => { locate.classList.remove("busy"); toast("Allow location access to use this"); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 6e5 });
  }
  const label = (p) => p ? (p.detail && p.name !== "Current location" ? `${p.name}, ${p.detail.split(",")[0]}` : p.name) : "";
  if (current) input.value = label(current);
  return { el, input, set(p) { current = p; if (document.activeElement !== input) input.value = label(p); }, get: () => current };
}
