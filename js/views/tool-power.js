// Power Calculator: add your lights, see amps, how many circuits you need (80% rule),
// whether it fits on a generator, and how long batteries last. Saved on this device.
import { h, icon, chips, select, toast, confirmBox } from "../ui.js";
import { toolHead, pref } from "./tool-kit.js";

// Approximate max draw in watts (check the label on your fixture — real draw varies by mode and firmware).
const PRESETS = [
  ["LED panels & COB", [
    ["ARRI SkyPanel S30-C", 220], ["ARRI SkyPanel S60-C", 450], ["ARRI SkyPanel S120-C", 800], ["ARRI SkyPanel S360-C", 1500], ["ARRI Orbiter", 500],
    ["Aputure LS 1200d Pro", 1440], ["Aputure LS 600d Pro", 720], ["Aputure LS 300d II", 350], ["Aputure Nova P300c", 360],
    ["Amaran 200d", 230], ["Amaran 100d", 130], ["Amaran 60x", 80], ["Nanlite Forza 500", 560], ["Nanlite Forza 60", 88], ["Litepanels Gemini 2x1", 350],
  ]],
  ["Tubes & small", [["Astera Titan Tube", 72], ["Aputure MC (charging)", 15], ["Small LED panel", 50], ["Practical bulb (LED)", 10], ["Practical bulb (60W)", 60]]],
  ["Tungsten", [["150W Dedo", 150], ["300W Fresnel", 300], ["650W Fresnel", 650], ["1K Fresnel", 1000], ["2K Blonde", 2000], ["5K", 5000]]],
  ["HMI (incl. ballast)", [["HMI 200W", 250], ["HMI 575W", 650], ["HMI 1200W", 1350], ["ARRI M18 (1.8K)", 2000]]],
  ["Set & video", [["Camera body", 60], ["Field monitor", 20], ["Director's monitor", 60], ["DIT / laptop cart", 300], ["Wireless video TX/RX", 25], ["Phone & radio chargers", 60], ["Coffee maker", 1000]]],
];
const GENERATORS = [["Honda EU2200i", 1800], ["Honda EU3000is", 2800], ["Honda EU7000is", 5500], ["Champion 4500 inverter", 3500], ["Yamaha EF2200iS", 1800]];
const BATTERIES = [["V-mount 98 Wh", 98], ["V-mount 150 Wh", 150], ["V-mount 200 Wh", 200], ["V-mount 290 Wh", 290], ["Power station 1000 Wh", 1000], ["Power station 2000 Wh", 2000]];
const REGIONS = {
  "US 120V": { V: 120, breakers: [15, 20, 30], def: 20 },
  "EU / UK 230V": { V: 230, breakers: [10, 13, 16, 32], def: 16 },
};

export function renderPower(view) {
  const s = Object.assign({ region: "US 120V", breaker: 20, circuits: 2, source: "Wall outlets", gen: 1800, genName: "Honda EU2200i", batt: 150, battCount: 4, items: [] }, pref.get("power:v1", {}));
  const save = () => pref.set("power:v1", s);

  const results = h("div", { class: "pw-results" });
  const list = h("div", { class: "pw-list" });
  const presetsEl = h("div", { class: "pw-presets" });
  const settings = h("div", { class: "pw-settings" });
  const search = h("input", { type: "search", placeholder: "Search lights — or add your own below" });
  search.addEventListener("input", drawPresets);
  const customName = h("input", { placeholder: "Custom fixture", maxlength: 40 });
  const customW = h("input", { type: "number", placeholder: "Watts", min: 1, max: 20000, inputmode: "numeric" });
  const addCustom = () => {
    const w = Math.round(+customW.value);
    if (!w) return customW.focus();
    add(customName.value.trim() || "Custom fixture", w); customName.value = ""; customW.value = "";
  };
  customW.addEventListener("keydown", (e) => e.key === "Enter" && addCustom());

  view.append(
    toolHead("Power Calculator", "Will it trip the breaker? How long will the batteries last?",
      h("button", { class: "btn", onclick: copyList }, icon("copy"), h("span", {}, "Copy list")),
      h("button", { class: "btn ghost", onclick: async () => { if (s.items.length && await confirmBox("Clear all fixtures?", "Clear")) { s.items = []; save(); drawList(); drawResults(); } } }, icon("trash"), h("span", {}, "Clear"))),
    settings,
    h("div", { class: "pw-layout" },
      h("div", { class: "pw-left" },
        h("section", { class: "pw-card" }, h("h3", {}, "Your lights & gear"), list),
        h("section", { class: "pw-card" }, h("h3", {}, "Add"),
          h("label", { class: "search-wrap" }, icon("search"), search), presetsEl,
          h("div", { class: "pw-custom" }, customName, customW, h("button", { class: "btn", onclick: addCustom }, icon("plus"), "Add")))),
      h("div", { class: "pw-right" }, results)),
    h("p", { class: "pw-foot dim small" }, "Wattages are approximate maximum draw. Check the label on your gear. Never overload a circuit, use cables rated for the load, and keep generators outside."),
  );

  drawSettings(); drawPresets(); drawList(); drawResults();

  function drawSettings() {
    const R = REGIONS[s.region];
    const region = chips(Object.keys(REGIONS), [s.region], { single: true, segmented: true });
    region.el.addEventListener("change", () => { s.region = region.value()[0]; s.breaker = REGIONS[s.region].def; save(); drawSettings(); drawResults(); });
    const source = chips(["Wall outlets", "Generator", "Batteries"], [s.source], { single: true, segmented: true });
    source.el.addEventListener("change", () => { s.source = source.value()[0]; save(); drawSettings(); drawResults(); });
    const extra = [];
    if (s.source === "Wall outlets") {
      const br = select(R.breakers.map((b) => [String(b), `${b} A breaker`]), String(s.breaker));
      br.addEventListener("change", () => { s.breaker = +br.value; save(); drawResults(); });
      const circ = stepper(s.circuits, 1, 20, (v) => { s.circuits = v; save(); drawResults(); });
      extra.push(h("label", { class: "pw-set" }, h("span", {}, "Breaker"), br), h("div", { class: "pw-set" }, h("span", {}, "Circuits you can use"), circ));
    } else if (s.source === "Generator") {
      const opts = [...GENERATORS.map(([n, w]) => [n, `${n} — ${w.toLocaleString()} W`]), ["custom", "Other…"]];
      const g = select(opts, GENERATORS.some(([n]) => n === s.genName) ? s.genName : "custom");
      const gw = h("input", { type: "number", value: s.gen, min: 100, max: 100000, class: "pw-num", hidden: g.value !== "custom" });
      g.addEventListener("change", () => {
        const found = GENERATORS.find(([n]) => n === g.value);
        if (found) { s.genName = found[0]; s.gen = found[1]; gw.hidden = true; } else { s.genName = "custom"; gw.hidden = false; gw.focus(); }
        save(); drawResults();
      });
      gw.addEventListener("input", () => { s.gen = Math.max(0, +gw.value || 0); save(); drawResults(); });
      extra.push(h("label", { class: "pw-set" }, h("span", {}, "Generator (running watts)"), h("div", { class: "row gap-s" }, g, gw)));
    } else {
      const b = select(BATTERIES.map(([n, w]) => [String(w), n]), String(s.batt));
      b.addEventListener("change", () => { s.batt = +b.value; save(); drawResults(); });
      const n = stepper(s.battCount, 1, 50, (v) => { s.battCount = v; save(); drawResults(); });
      extra.push(h("label", { class: "pw-set" }, h("span", {}, "Battery"), b), h("div", { class: "pw-set" }, h("span", {}, "How many"), n));
    }
    settings.replaceChildren(
      h("div", { class: "pw-set" }, h("span", {}, "Power"), source.el),
      s.source !== "Batteries" ? h("div", { class: "pw-set" }, h("span", {}, "Region"), region.el) : null,
      ...extra);
  }

  function drawPresets() {
    const q = search.value.trim().toLowerCase();
    presetsEl.replaceChildren(...PRESETS.map(([group, items]) => {
      const hits = items.filter(([n]) => !q || n.toLowerCase().includes(q) || group.toLowerCase().includes(q));
      if (!hits.length) return null;
      return h("div", { class: "pw-group" }, h("div", { class: "pw-group-h" }, group),
        h("div", { class: "pw-chips" }, hits.map(([n, w]) => h("button", { class: "pw-chip", onclick: (e) => { add(n, w); pulse(e.currentTarget); } }, h("span", {}, n), h("small", {}, `${w.toLocaleString()} W`)))));
    }).filter(Boolean));
    if (!presetsEl.children.length) presetsEl.append(h("p", { class: "dim small" }, "Nothing matches. Add it as a custom fixture with its wattage."));
  }
  function pulse(el) { el.classList.remove("pw-pop"); void el.offsetWidth; el.classList.add("pw-pop"); }

  function add(name, watts) {
    const ex = s.items.find((x) => x.name === name && x.watts === watts);
    if (ex) ex.qty++;
    else s.items.push({ id: Math.random().toString(36).slice(2, 8), name, watts, qty: 1, dim: 100 });
    save(); drawList(); drawResults();
    list.querySelector(`[data-id="${(ex || s.items[s.items.length - 1]).id}"]`)?.classList.add("pw-new");
  }

  function drawList() {
    list.replaceChildren(...(s.items.length ? s.items.map((it) => {
      const dimOut = h("span", { class: "pw-dim-v" }, `${it.dim}%`);
      const dim = h("input", { type: "range", min: 10, max: 100, step: 5, value: it.dim, class: "pw-range", "aria-label": "Dimmer" });
      const draw = h("span", { class: "pw-draw" }, `${Math.round(it.watts * it.qty * it.dim / 100).toLocaleString()} W`);
      dim.addEventListener("input", () => { it.dim = +dim.value; dimOut.textContent = `${it.dim}%`; draw.textContent = `${Math.round(it.watts * it.qty * it.dim / 100).toLocaleString()} W`; save(); drawResults(); });
      return h("div", { class: "pw-item", dataset: { id: it.id } },
        h("div", { class: "pw-item-top" },
          h("div", { class: "grow" }, h("b", {}, it.name), h("small", {}, `${it.watts.toLocaleString()} W each`)),
          stepper(it.qty, 0, 99, (v) => { if (!v) { s.items = s.items.filter((x) => x !== it); save(); drawList(); } else { it.qty = v; draw.textContent = `${Math.round(it.watts * it.qty * it.dim / 100).toLocaleString()} W`; save(); } drawResults(); }),
          draw),
        h("div", { class: "pw-item-dim" }, h("span", { class: "dim small" }, "Dimmer"), dim, dimOut));
    }) : [h("div", { class: "pw-empty" }, icon("bolt"), h("span", {}, "Add lights from the list below."))]));
  }

  // first-fit decreasing: spread fixtures across circuits so none goes over its safe load
  function packCircuits(cap, full) {
    const units = [];
    s.items.forEach((it) => { for (let i = 0; i < it.qty; i++) units.push({ name: it.name, w: it.watts * it.dim / 100 }); });
    units.sort((a, b) => b.w - a.w);
    const bins = [], tooBig = [];
    for (const u of units) {
      if (u.w > full) { tooBig.push(u); continue; }
      if (u.w > cap) { bins.push({ w: u.w, items: [u], alone: true }); continue; }   // over 80%: runs, but needs a circuit to itself
      const b = bins.find((x) => x.w + u.w <= cap);
      if (b) { b.w += u.w; b.items.push(u); } else bins.push({ w: u.w, items: [u] });
    }
    return { bins, tooBig };
  }

  function drawResults() {
    const total = s.items.reduce((a, it) => a + it.watts * it.qty * it.dim / 100, 0);
    const R = REGIONS[s.region];
    const amps = total / R.V;
    const big = (n, unit, label) => h("div", { class: "pw-big" }, h("b", {}, n), h("span", {}, unit), h("small", {}, label));
    const head = h("div", { class: "pw-bigs" }, big(Math.round(total).toLocaleString(), "W", "total draw"),
      s.source !== "Batteries" ? big(amps.toFixed(1), "A", `at ${R.V} V`) : big(s.items.reduce((a, it) => a + it.qty, 0), "", "things plugged in"));
    let body;
    if (!total) body = h("p", { class: "dim" }, "Add some lights to see if your power can handle them.");
    else if (s.source === "Wall outlets") {
      const cap = R.V * s.breaker * 0.8;
      const full = R.V * s.breaker;
      const { bins, tooBig } = packCircuits(cap, full);
      const need = bins.length;
      const alone = bins.filter((x) => x.alone);
      const ok = need <= s.circuits && !tooBig.length;
      body = h("div", { class: "pw-res" },
        verdict(ok && !alone.length, ok ? `Fits on ${need} of your ${s.circuits} circuit${s.circuits === 1 ? "" : "s"}` : tooBig.length ? `${tooBig[0].name} is too much for a ${s.breaker} A circuit` : `You need ${need} circuits — you have ${s.circuits}`,
          alone.length && ok ? `${alone.map((x) => x.items[0].name).join(", ")} use${alone.length === 1 ? "s" : ""} over 80% of a circuit — plug ${alone.length === 1 ? "it" : "each"} in alone and don't run it for hours at full.`
            : `Each ${s.breaker} A circuit can safely run ${Math.round(cap).toLocaleString()} W (80% of ${Math.round(full).toLocaleString()} W).`, ok ? "warn" : null),
        h("div", { class: "pw-circuits" }, bins.map((b, i) => meter(`Circuit ${i + 1}`, b.w, cap, summarize(b.items), i >= s.circuits))),
        tooBig.length ? h("p", { class: "pw-warn" }, icon("bolt"), `${tooBig.map((u) => u.name).join(", ")} draw${tooBig.length === 1 ? "s" : ""} more than a ${s.breaker} A breaker allows. Use a generator, or a higher-amp circuit set up by an electrician.`) : null,
        h("p", { class: "dim small pw-tip" }, "Outlets in the same room are often on the same circuit. Find out which outlets share a breaker before you plug in."));
    } else if (s.source === "Generator") {
      const cap = s.gen;
      const pct = total / cap;
      const ok = pct <= 0.8;
      body = h("div", { class: "pw-res" },
        verdict(pct <= 0.8, pct <= 0.8 ? `Runs fine on the ${s.genName === "custom" ? "generator" : s.genName}` : pct <= 1 ? "Too close to the limit" : "Too much for this generator",
          pct <= 0.8 ? `Using ${Math.round(pct * 100)}% — keep it under 80% for steady power.` : `Using ${Math.round(pct * 100)}% of ${cap.toLocaleString()} W. Dim lights, drop something, or get a bigger generator (${(Math.ceil(total / 0.8 / 100) * 100).toLocaleString()} W+).`, pct <= 1 && !ok ? "warn" : null),
        meter("Generator load", total, cap, `${Math.round(total).toLocaleString()} of ${cap.toLocaleString()} W`),
        h("p", { class: "dim small pw-tip" }, "Inverter generators give clean power that's safe for LEDs and cameras. Keep the generator far from set for sound, and never run it indoors."));
    } else {
      const wh = s.batt * s.battCount * 0.85;
      const hrs = wh / total;
      const per = s.items.map((it) => ({ it, h: (s.batt * 0.85) / (it.watts * it.dim / 100) }));
      body = h("div", { class: "pw-res" },
        verdict(hrs >= 2, `About ${fmtHrs(hrs)} with everything on`, `${s.battCount} × ${s.batt} Wh batteries, counting about 15% loss.`, hrs < 1 ? "warn" : null),
        h("div", { class: "pw-batt" }, per.map(({ it, h: hh }) => h("div", { class: "pw-batt-row" }, h("span", { class: "grow" }, it.name), h("b", {}, fmtHrs(hh)), h("small", {}, "per battery")))),
        h("p", { class: "dim small pw-tip" }, "Most V-mount batteries can't push much more than 150–200 W each. Big lights need a power station or two batteries on a dual plate."));
    }
    results.replaceChildren(h("section", { class: "pw-card pw-sum" }, head, body));
  }

  function verdict(ok, title, sub, cls) {
    return h("div", { class: `pw-verdict ${ok ? "ok" : cls || "bad"}` }, icon(ok ? "check" : "bolt"), h("div", {}, h("b", {}, title), h("small", {}, sub)));
  }
  function meter(label, w, cap, sub, extra) {
    const pct = Math.min(1.2, w / cap);
    return h("div", { class: `pw-meter ${extra ? "extra" : ""}` },
      h("div", { class: "pw-meter-h" }, h("b", {}, label), h("span", {}, `${Math.round(w).toLocaleString()} W · ${Math.round((w / cap) * 100)}%`)),
      h("div", { class: "pw-bar" }, h("i", { style: { width: `${Math.min(100, pct * 100)}%`, background: pct > 1 ? "var(--rec)" : pct > 0.8 ? "var(--amber)" : "var(--ok)" } })),
      sub ? h("small", { class: "dim" }, sub) : null,
      extra ? h("small", { class: "pw-extra" }, "You'll need another circuit for this") : null);
  }
  function summarize(units) {
    const m = new Map(); units.forEach((u) => m.set(u.name, (m.get(u.name) || 0) + 1));
    return [...m.entries()].map(([n, c]) => c > 1 ? `${c}× ${n}` : n).join(", ");
  }
  function fmtHrs(hh) {
    if (!isFinite(hh)) return "—";
    if (hh >= 10) return `${Math.round(hh)} h`;
    const H = Math.floor(hh), M = Math.round((hh - H) * 60);
    return H ? `${H} h ${M ? M + " min" : ""}`.trim() : `${M} min`;
  }
  async function copyList() {
    if (!s.items.length) return toast("Nothing to copy yet");
    const total = s.items.reduce((a, it) => a + it.watts * it.qty * it.dim / 100, 0);
    const txt = [...s.items.map((it) => `${it.qty}× ${it.name} — ${Math.round(it.watts * it.qty * it.dim / 100)} W${it.dim < 100 ? ` (at ${it.dim}%)` : ""}`), `Total: ${Math.round(total)} W`].join("\n");
    try { await navigator.clipboard.writeText(txt); toast("Copied"); } catch { toast("Couldn't copy"); }
  }
}

function stepper(value, min, max, onChange) {
  const out = h("span", { class: "pw-step-v" }, value);
  const set = (v) => { v = Math.max(min, Math.min(max, v)); value = v; out.textContent = v; onChange(v); };
  return h("div", { class: "pw-step" },
    h("button", { type: "button", "aria-label": "Less", onclick: () => set(value - 1) }, "−"), out,
    h("button", { type: "button", "aria-label": "More", onclick: () => set(value + 1) }, "+"));
}
