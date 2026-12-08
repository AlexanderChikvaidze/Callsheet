// Tools: a hub of production tools, each in its own module (loaded only when opened).
import { h, icon } from "../ui.js";

const TOOLS = [
  { key: "schedule", title: "Schedule", text: "A stripboard for your shoot: drag scenes into order, add day breaks, cast and Day out of Days. No server needed.", icon: "calendar", tint: "#ff375f", mod: "./tool-schedule.js", fn: "renderSchedule" },
  { key: "tracker", title: "Production Tracker", text: "Shots, assets, tasks, versions and notes, like ShotGrid. Runs on your computer and saves as a .treli file.", icon: "film", tint: "#64d2ff", mod: "./tool-tracker.js", fn: "renderTracker" },
  { key: "sun", title: "Sun & Weather", text: "Golden hour, blue hour, where the sun is and the hourly forecast for any location and date.", icon: "sun", tint: "#ff9f0a", mod: "./tool-sun.js", fn: "renderSun" },
  { key: "callsheet", title: "Call Sheet", text: "Build a real call sheet in minutes. Pull scenes and cast from a schedule, crew from your project server, and send it out.", icon: "clock", tint: "#0a84ff", mod: "./tool-callsheet.js", fn: "renderCallsheet" },
  { key: "script", title: "Script Analyzer", text: "Drop in a PDF, Final Draft or Fountain script. Get scenes, page eighths, characters, locations and runtime.", icon: "script", tint: "#bf5af2", mod: "./tool-script.js", fn: "renderScript" },
  { key: "power", title: "Power Calculator", text: "Add your lights and see if they'll trip a breaker, fit on a generator, or how long the batteries last.", icon: "bolt", tint: "#ffd60a", mod: "./tool-power.js", fn: "renderPower" },
  { key: "budget", title: "Budget", text: "A film budget with every department, live totals, contingency, and export to CSV or print.", icon: "dollar", tint: "#30d158", mod: "./tool-budget.js", fn: "renderBudget" },
];

export async function renderTools(view, ctx, args = []) {
  const t = TOOLS.find((x) => x.key === args[0]);
  if (t) {
    view.classList.add("pad-view", "tool-view", `tool-${t.key}`);
    return (await import(t.mod))[t.fn](view, ctx, args.slice(1));
  }
  view.classList.add("pad-view", "tools-view");
  view.append(
    h("header", { class: "view-head" }, h("div", {}, h("h1", {}, "Tools"))),
    h("div", { class: "tools-grid" }, TOOLS.map((x, i) => h("a", { class: "tool-card", href: `#/tools/${x.key}`, style: { "--tint": x.tint, "--i": i } },
      h("span", { class: "tool-ic" }, icon(x.icon)),
      h("h2", {}, x.title),
      h("p", {}, x.text),
      h("span", { class: "tool-go" }, "Open", icon("back"))))),
  );
}
