// Sun & Weather: golden/blue hour, sun path and direction, hourly forecast for a place + date.
import { h, icon, toast, chips } from "../ui.js";
import { toolHead, pref, usesFahrenheit, todayISO } from "./tool-kit.js";
import {
  sunTimes, sunPosition, localMidnight, fmtTime, fmtHour, fmtSpan, compass, deviceTZ, tzOffset,
  weatherFor, inForecastRange, weatherLabel, FORECAST_DAYS,
} from "./tool-sky.js";
import { placePicker } from "./tool-place.js";

const NYC = { name: "New York", detail: "New York, United States", address: "New York, NY", lat: 40.7128, lng: -74.006, tz: "America/New_York" };

export function renderSun(view, ctx) {
  let place = pref.get("sun:place", NYC);
  let iso = todayISO();
  let F = usesFahrenheit();
  let scrub = null;       // minutes after local midnight
  let times = null, mid = null, wx = null, wxFor = "";

  const picker = placePicker({ value: place, placeholder: "City, neighborhood or address", onPick: (p) => { place = p; pref.set("sun:place", p); compute(); } });
  const dateIn = h("input", { type: "date", value: iso, class: "tool-date" });
  dateIn.addEventListener("change", () => { if (dateIn.value) { iso = dateIn.value; scrub = null; compute(); } });
  const today = h("button", { class: "btn ghost sm", onclick: () => { iso = todayISO(); dateIn.value = iso; scrub = null; compute(); } }, "Today");
  const units = chips(["°F", "°C"], [F ? "°F" : "°C"], { single: true, segmented: true });
  units.el.addEventListener("change", () => { F = units.value()[0] === "°F"; pref.set("tempF", F); wxFor = ""; loadWeather(); });
  const share = h("button", { class: "btn sm", onclick: copySummary }, icon("copy"), h("span", {}, "Copy"));

  const hero = h("div", { class: "sun-hero" });
  const chart = h("div", { class: "sun-chart" });
  const readout = h("div", { class: "sun-readout" });
  const dial = h("div", { class: "sun-dial" });
  const slider = h("input", { type: "range", min: 0, max: 1439, step: 5, class: "sun-slider", "aria-label": "Time of day" });
  slider.addEventListener("input", () => { scrub = +slider.value; drawScrub(); });
  const wxEl = h("section", { class: "wx" });

  view.append(
    toolHead("Sun & Weather", null, share),
    h("div", { class: "tool-bar sun-bar" }, picker.el, h("div", { class: "row gap-s" }, dateIn, today, units.el)),
    hero,
    h("section", { class: "sun-card" },
      h("div", { class: "sun-card-head" }, h("h2", {}, "Sun path"), readout),
      chart, slider,
      h("div", { class: "sun-under" }, dial, h("div", { class: "sun-notes" }))),
    wxEl,
  );

  function tz() { return place.tz || wx?.tz || deviceTZ(); }

  function compute() {
    picker.set(place);
    mid = localMidnight(iso, tz());
    times = sunTimes(new Date(mid.getTime() + 12 * 36e5), place.lat, place.lng);
    if (scrub == null) {
      const now = new Date();
      scrub = iso === todayInTZ() ? Math.round((now - mid) / 6e4) : times.duskGold[0] ? Math.round((times.duskGold[0] - mid) / 6e4) : 720;
    }
    drawHero(); drawChart(); drawScrub(); drawNotes();
    loadWeather();
  }
  function todayInTZ() {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    return p;
  }

  const T = (d) => fmtTime(d, tz());
  const range = (a, b) => a && b ? `${T(a)} – ${T(b)}` : "—";

  function drawHero() {
    const t = times;
    const dayLen = t.sunrise && t.sunset ? t.sunset - t.sunrise : null;
    const polar = !t.sunrise ? (t.maxAltitude > 0 ? "Sun is up all day" : "Sun stays down all day") : null;
    const card = (cls, ic, label, big, small) => h("div", { class: `sun-stat ${cls}` }, h("span", { class: "sun-stat-l" }, icon(ic), label), h("b", {}, big), small ? h("span", { class: "sun-stat-s" }, small) : null);
    hero.replaceChildren(
      card("rise", "sun", "Sunrise", polar || T(t.sunrise), t.dawn ? `First light ${T(t.dawn)}` : ""),
      card("set", "moon", "Sunset", polar ? "—" : T(t.sunset), t.dusk ? `Last light ${T(t.dusk)}` : ""),
      card("gold", "sun", "Golden hour", range(...t.duskGold), `Morning ${range(...t.dawnGold)}`),
      card("blue", "moon", "Blue hour", range(...t.duskBlue), `Morning ${range(...t.dawnBlue)}`),
      card("", "clock", "Daylight", dayLen ? fmtSpan(dayLen) : "—", `Sun highest ${T(t.noon)} · ${Math.max(0, t.maxAltitude).toFixed(0)}°`),
    );
  }

  // altitude every 5 min across the local day
  let path = [];
  const W = 1000, Hh = 260, top = 18, bottom = 228;
  let aMax = 90, aMin = -30;
  const X = (min) => (min / 1440) * W;
  const Y = (alt) => top + ((aMax - Math.max(aMin, Math.min(aMax, alt))) / (aMax - aMin)) * (bottom - top);

  function drawChart() {
    path = [];
    for (let m = 0; m <= 1440; m += 5) path.push([m, sunPosition(new Date(mid.getTime() + m * 6e4), place.lat, place.lng).altitude]);
    const peak = Math.max(...path.map((p) => p[1]));
    aMax = Math.min(90, Math.max(30, Math.ceil((peak + 10) / 10) * 10));
    aMin = -Math.max(18, Math.round(aMax / 3));
    const NS = "http://www.w3.org/2000/svg";
    const el = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); kids.forEach((c) => n.append(c)); return n; };
    const d = path.map(([m, a], i) => `${i ? "L" : "M"}${X(m).toFixed(1)} ${Y(a).toFixed(1)}`).join(" ");
    const svg = el("svg", { viewBox: `0 0 ${W} ${Hh}`, class: "sun-svg", preserveAspectRatio: "none" });
    const defs = el("defs", {},
      el("linearGradient", { id: "sunfill", x1: 0, y1: 0, x2: 0, y2: 1 }, el("stop", { offset: 0, "stop-color": "#ffd60a", "stop-opacity": .35 }), el("stop", { offset: 1, "stop-color": "#ff9f0a", "stop-opacity": 0 })),
      el("clipPath", { id: "aboveH" }, el("rect", { x: 0, y: 0, width: W, height: Y(0) })));
    svg.append(defs,
      el("rect", { x: 0, y: Y(-6), width: W, height: bottom - Y(-6), class: "band-night" }),
      el("rect", { x: 0, y: Y(-4), width: W, height: Y(-6) - Y(-4), class: "band-blue" }),
      el("rect", { x: 0, y: Y(6), width: W, height: Y(-4) - Y(6), class: "band-gold" }),
      el("line", { x1: 0, x2: W, y1: Y(0), y2: Y(0), class: "horizon" }),
      el("path", { d: `${d} L${W} ${Y(0)} L0 ${Y(0)} Z`, fill: "url(#sunfill)", "clip-path": "url(#aboveH)" }),
      el("path", { d, class: "sun-curve" }),
    );
    for (let hr = 0; hr <= 24; hr += 3) {
      const x = X(hr * 60);
      svg.append(el("line", { x1: x, x2: x, y1: top, y2: bottom, class: "tick" }));
    }
    svg.append(el("line", { class: "scrub-line", x1: 0, x2: 0, y1: top, y2: bottom }), el("circle", { class: "scrub-sun", r: 9, cx: 0, cy: 0 }));
    const labels = h("div", { class: "sun-x" }, [0, 3, 6, 9, 12, 15, 18, 21].map((hr) => h("span", { style: { left: `${(hr / 24) * 100}%` } }, fmtHour(new Date(mid.getTime() + hr * 36e5), tz()))));
    const legend = h("div", { class: "sun-legend" }, h("span", { class: "lg-gold" }, "Golden hour"), h("span", { class: "lg-blue" }, "Blue hour"), h("span", { class: "lg-h" }, "Horizon"),
      h("span", { class: "dim" }, `Peak ${Math.max(peak, -90).toFixed(0)}°`));
    chart.replaceChildren(svg, labels, legend);
    const toMin = (ev) => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(1439, Math.round(((ev.clientX - r.left) / r.width) * 1440 / 5) * 5)); };
    let down = false;
    svg.addEventListener("pointerdown", (ev) => { down = true; svg.setPointerCapture(ev.pointerId); scrub = toMin(ev); drawScrub(); });
    svg.addEventListener("pointermove", (ev) => { if (down) { scrub = toMin(ev); drawScrub(); } });
    svg.addEventListener("pointerup", () => { down = false; });
  }

  function drawScrub() {
    const at = new Date(mid.getTime() + scrub * 6e4);
    const p = sunPosition(at, place.lat, place.lng);
    slider.value = scrub;
    const svg = chart.querySelector("svg");
    if (svg) {
      const x = X(scrub), y = Y(p.altitude);
      svg.querySelector(".scrub-line").setAttribute("x1", x); svg.querySelector(".scrub-line").setAttribute("x2", x);
      const c = svg.querySelector(".scrub-sun"); c.setAttribute("cx", x); c.setAttribute("cy", y);
      c.setAttribute("class", `scrub-sun ${p.altitude < -6 ? "night" : p.altitude < -4 ? "blue" : p.altitude < 6 ? "gold" : ""}`);
    }
    const phase = p.altitude < -18 ? "Night" : p.altitude < -6 ? "Twilight" : p.altitude < -4 ? "Blue hour" : p.altitude < 6 ? "Golden hour" : p.altitude < 30 ? "Low sun" : "High sun";
    const shadow = p.altitude > 0.5 ? `${(1 / Math.tan(p.altitude * Math.PI / 180)).toFixed(p.altitude < 10 ? 0 : 1)}×` : "—";
    readout.replaceChildren(
      h("span", { class: "ro-time" }, T(at)),
      h("span", { class: `ro-phase ph-${phase.split(" ")[0].toLowerCase()}` }, phase),
      h("span", {}, h("small", {}, "Height "), `${p.altitude.toFixed(0)}°`),
      h("span", {}, h("small", {}, "From "), `${compass(p.azimuth)} ${p.azimuth.toFixed(0)}°`),
      h("span", { title: "Shadow length compared to the object's height" }, h("small", {}, "Shadows "), shadow));
    drawDial(p);
    highlightHour(at);
  }

  function drawDial(p) {
    const t = times;
    const az = (d) => d ? sunPosition(d, place.lat, place.lng).azimuth : null;
    const mark = (deg, cls, label) => deg == null ? null : h("i", { class: `dial-mark ${cls}`, style: { "--a": `${deg}deg` }, title: label });
    dial.replaceChildren(h("div", { class: "dial" },
      ["N", "E", "S", "W"].map((n, i) => h("span", { class: `dial-n n${i}` }, n)),
      mark(az(t.sunrise), "rise", "Sunrise direction"), mark(az(t.sunset), "set", "Sunset direction"),
      h("i", { class: `dial-sun ${p.altitude < 0 ? "down" : ""}`, style: { "--a": `${p.azimuth}deg` } }),
      h("span", { class: "dial-c" }, h("b", {}, compass(p.azimuth)), h("small", {}, p.altitude < 0 ? "below horizon" : "sun direction"))));
  }

  function drawNotes() {
    const t = times;
    const az = (d) => d ? sunPosition(d, place.lat, place.lng).azimuth : null;
    const notes = view.querySelector(".sun-notes");
    const line = (ic, txt) => h("p", {}, icon(ic), h("span", {}, txt));
    notes.replaceChildren(
      t.sunrise ? line("sun", `Sun rises in the ${compass(az(t.sunrise))} (${az(t.sunrise).toFixed(0)}°) and sets in the ${compass(az(t.sunset))} (${az(t.sunset).toFixed(0)}°).`) : line("sun", "No sunrise or sunset on this date at this latitude."),
      line("clock", `Golden hour lasts about ${fmtSpan(t.duskGold[1] - t.duskGold[0])} in the evening; blue hour about ${fmtSpan(t.duskBlue[1] - t.duskBlue[0])}.`),
      line("pin", `${place.address || place.name} · ${place.lat.toFixed(3)}, ${place.lng.toFixed(3)} · times in ${tz().replace(/_/g, " ")}`),
    );
  }

  async function loadWeather() {
    const key = `${place.lat},${place.lng},${iso},${F}`;
    if (key === wxFor) return;
    wxFor = key;
    if (!inForecastRange(iso)) {
      wx = null;
      wxEl.replaceChildren(h("div", { class: "wx-empty" }, icon("cloud"), h("div", {}, h("b", {}, "No forecast yet"), h("p", {}, `Forecasts go ${FORECAST_DAYS} days ahead. Check back closer to the date.`))));
      return;
    }
    wxEl.replaceChildren(h("div", { class: "wx-empty" }, h("span", { class: "spin" }), "Loading forecast…"));
    try {
      const w = await weatherFor(place.lat, place.lng, iso, { fahrenheit: F });
      if (key !== wxFor || !ctx.alive()) return;
      const tzChanged = !place.tz && w.tz;
      wx = w;
      if (tzChanged) { place = { ...place, tz: w.tz }; pref.set("sun:place", place); wxFor = `${place.lat},${place.lng},${iso},${F}`; compute(); }
      drawWeather();
    } catch (e) {
      if (key !== wxFor) return;
      wxEl.replaceChildren(h("div", { class: "wx-empty" }, icon("cloud"), h("div", {}, h("b", {}, "Couldn't load the forecast"), h("p", {}, "Check your connection and try again."))));
      wxFor = "";
    }
  }

  function drawWeather() {
    const w = wx, u = w.units, d = w.day;
    const [label, ic] = weatherLabel(d?.code);
    const goldH = new Set(), blueH = new Set();
    const hourOf = (date) => date ? Math.floor((date - mid) / 36e5) : null;
    [times.dawnGold, times.duskGold].forEach(([a, b]) => { if (a && b) for (let x = hourOf(a); x <= hourOf(b); x++) goldH.add(x); });
    [times.dawnBlue, times.duskBlue].forEach(([a, b]) => { if (a && b) for (let x = hourOf(a); x <= hourOf(b); x++) blueH.add(x); });
    wxEl.replaceChildren(
      h("div", { class: "wx-head" },
        h("h2", {}, "Weather"),
        d ? h("div", { class: "wx-today" },
          h("span", { class: "wx-big-ic" }, icon(ic)),
          h("div", {}, h("b", { class: "wx-label" }, label), h("div", { class: "wx-hilo" }, `H ${Math.round(d.hi)}${u.temp}  L ${Math.round(d.lo)}${u.temp}`)),
          h("div", { class: "wx-facts" },
            h("span", {}, icon("drop"), `${d.rainChance ?? 0}% rain`, d.rain ? ` · ${d.rain} ${u.rain}` : ""),
            h("span", {}, icon("wind"), `${Math.round(d.wind)} ${u.wind}`, d.gust ? `, gusts ${Math.round(d.gust)}` : ""),
            d.uv != null ? h("span", {}, icon("sun"), `UV ${Math.round(d.uv)}`) : null)) : null),
      h("div", { class: "wx-hours" }, w.hours.map((x) => {
        const [l, i] = weatherLabel(x.code, x.day);
        return h("div", { class: `wx-h ${goldH.has(x.hour) ? "gold" : ""} ${blueH.has(x.hour) ? "blue" : ""}`, dataset: { hour: x.hour }, title: l },
          h("span", { class: "wx-t" }, fmtHour(new Date(mid.getTime() + x.hour * 36e5), tz())),
          icon(i),
          h("b", {}, `${Math.round(x.temp)}°`),
          h("span", { class: `wx-rain ${x.rainChance >= 40 ? "hi" : ""}` }, x.rainChance != null ? `${x.rainChance}%` : ""),
          h("span", { class: "wx-wind" }, `${Math.round(x.wind)}`),
          h("span", { class: "wx-cloud", style: { "--c": `${x.cloud}%` }, title: `${x.cloud}% cloud cover` }));
      })),
      h("div", { class: "wx-key" }, h("span", {}, "Rain chance"), h("span", {}, `Wind ${u.wind}`), h("span", {}, "Cloud cover bar"), h("span", { class: "lg-gold" }, "Golden"), h("span", { class: "lg-blue" }, "Blue")),
    );
    highlightHour(new Date(mid.getTime() + scrub * 6e4));
  }

  function highlightHour(at) {
    const hr = Math.floor((at - mid) / 36e5);
    wxEl.querySelectorAll(".wx-h").forEach((el) => el.classList.toggle("on", +el.dataset.hour === hr));
  }

  async function copySummary() {
    const t = times;
    const dateLabel = new Date(iso + "T12:00:00").toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
    const lines = [
      `${place.name} — ${dateLabel}`,
      `Sunrise ${T(t.sunrise)} · Sunset ${T(t.sunset)}`,
      `Golden hour ${range(...t.dawnGold)} and ${range(...t.duskGold)}`,
      `Blue hour ${range(...t.dawnBlue)} and ${range(...t.duskBlue)}`,
    ];
    if (wx?.day) {
      const [label] = weatherLabel(wx.day.code);
      lines.push(`${label}, ${Math.round(wx.day.hi)}${wx.units.temp}/${Math.round(wx.day.lo)}${wx.units.temp}, ${wx.day.rainChance ?? 0}% rain, wind ${Math.round(wx.day.wind)} ${wx.units.wind}`);
    }
    try { await navigator.clipboard.writeText(lines.join("\n")); toast("Copied — paste it in your crew chat"); }
    catch { toast("Couldn't copy"); }
  }
  compute();
}
