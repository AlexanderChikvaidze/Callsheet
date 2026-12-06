// Budget: film budget by department with live totals, contingency, actual spending, CSV + print.
// Saved to your account (only you can see it).
import { h, icon, modal, select, chips, busy, fail, toast, confirmBox, empty, errorBox } from "../ui.js";
import { navigate } from "../state.js";
import { toolHead, listSaved, loadSaved, saveTool, deleteSaved, autosaver, printNode, download, csv, money, newId } from "./tool-kit.js";

const CURRENCIES = [["USD", "US Dollar $"], ["EUR", "Euro €"], ["GBP", "British Pound £"], ["GEL", "Georgian Lari ₾"], ["CAD", "Canadian Dollar"], ["AUD", "Australian Dollar"]];
const UNITS = ["flat", "day", "week", "hour", "each", "person"];
const GROUPS = [["atl", "Above the line"], ["prod", "Production"], ["post", "Post-production"], ["other", "Other"]];
const GROUP_COLORS = { atl: "#bf5af2", prod: "#0a84ff", post: "#30d158", other: "#ff9f0a" };

// Template: [group, category, [[description, amount, unit, x, rate]]] — amounts of "D" use the shoot days
const TEMPLATE = [
  ["atl", "Story & rights", [["Script / rights", 1, "flat", 1, 0]]],
  ["atl", "Producers & director", [["Producer", "D", "day", 1, 0], ["Director", "D", "day", 1, 0]]],
  ["atl", "Cast", [["Lead actors", "D", "day", 2, 0], ["Supporting actors", "D", "day", 2, 0], ["Background / extras", 1, "day", 4, 0], ["Casting", 1, "flat", 1, 0]]],
  ["prod", "Crew", [["Director of photography", "D", "day", 1, 0], ["1st AC", "D", "day", 1, 0], ["Gaffer", "D", "day", 1, 0], ["Grip", "D", "day", 1, 0], ["Sound mixer", "D", "day", 1, 0], ["1st AD", "D", "day", 1, 0], ["Production assistants", "D", "day", 2, 0]]],
  ["prod", "Camera", [["Camera package", "D", "day", 1, 0], ["Lenses", "D", "day", 1, 0], ["Media & drives", 1, "flat", 1, 0]]],
  ["prod", "Grip & electric", [["Lighting package", "D", "day", 1, 0], ["Grip package", "D", "day", 1, 0], ["Expendables (gels, tape, diffusion)", 1, "flat", 1, 0], ["Generator", "D", "day", 1, 0]]],
  ["prod", "Sound", [["Sound package", "D", "day", 1, 0], ["Lav mics & batteries", 1, "flat", 1, 0]]],
  ["prod", "Art, wardrobe & makeup", [["Set dressing", 1, "flat", 1, 0], ["Props", 1, "flat", 1, 0], ["Wardrobe", 1, "flat", 1, 0], ["Hair & makeup supplies", 1, "flat", 1, 0]]],
  ["prod", "Locations", [["Location fees", "D", "day", 1, 0], ["Permits", 1, "flat", 1, 0], ["Insurance", 1, "flat", 1, 0]]],
  ["prod", "Transportation", [["Van / truck rental", "D", "day", 1, 0], ["Gas & tolls", 1, "flat", 1, 0], ["Parking", "D", "day", 1, 0]]],
  ["prod", "Food", [["Meals (per person)", "D", "day", 12, 0], ["Craft services", "D", "day", 1, 0]]],
  ["post", "Editorial & finishing", [["Editor", 1, "week", 1, 0], ["Color grade", 1, "flat", 1, 0], ["VFX", 1, "flat", 1, 0]]],
  ["post", "Sound & music", [["Sound design & mix", 1, "flat", 1, 0], ["Music / composer", 1, "flat", 1, 0], ["Music licensing", 1, "flat", 1, 0]]],
  ["post", "Deliverables", [["DCP & masters", 1, "flat", 1, 0], ["Subtitles", 1, "flat", 1, 0]]],
  ["other", "Festivals & marketing", [["Festival submissions", 6, "each", 1, 0], ["Poster & key art", 1, "flat", 1, 0], ["Screening", 1, "flat", 1, 0]]],
];
function fromTemplate(days, blankBudget) {
  const cats = blankBudget ? GROUPS.map(([g, label]) => ({ id: newId(), group: g, name: label === "Above the line" ? "Cast" : label === "Production" ? "Crew" : label === "Post-production" ? "Editing" : "Miscellaneous", lines: [] }))
    : TEMPLATE.map(([g, name, lines]) => ({ id: newId(), group: g, name, lines: lines.map(([d, a, u, x, r]) => ({ id: newId(), desc: d, amount: a === "D" ? days : a, unit: u, x, rate: r, actual: null })) }));
  return { title: "", currency: "USD", days, contingency: 10, trackActual: false, cats, notes: "" };
}
const lineTotal = (l) => (+l.amount || 0) * (+l.x || 0) * (+l.rate || 0);
const catTotal = (c) => c.lines.reduce((a, l) => a + lineTotal(l), 0);
const catActual = (c) => c.lines.reduce((a, l) => a + (+l.actual || 0), 0);

export async function renderBudget(view, ctx, args = []) {
  if (args[0]) return editor(view, ctx, args[0]);
  const list = h("div", { class: "cs-list" }, h("div", { class: "dim" }, "Loading…"));
  view.append(toolHead("Budget", "Plan what your film costs, department by department.",
    h("button", { class: "btn primary", onclick: newModal }, icon("plus"), h("span", {}, "New budget"))), list);
  try {
    const items = await listSaved("budget");
    if (!ctx.alive()) return;
    list.replaceChildren(...(items.length ? items.map((x, i) => {
      const b = x.data || {};
      const sub = (b.cats || []).reduce((a, c) => a + catTotal(c), 0);
      const total = sub * (1 + (+b.contingency || 0) / 100);
      return h("a", { class: "cs-item", href: `#/tools/budget/${x.id}`, style: { "--i": i } },
        h("span", { class: "cs-item-ic bud" }, icon("dollar")),
        h("div", { class: "grow" }, h("b", {}, b.title || "Untitled budget"), h("div", { class: "dim small" }, `${b.days || 0} shoot days · ${(b.cats || []).length} departments`)),
        h("b", { class: "bud-total" }, money(total, b.currency)),
        icon("back", "chev"));
    }) : [empty("No budgets yet", "Start from a template with every department of a short film, or a blank page.", h("button", { class: "btn primary", onclick: newModal }, "New budget"))]));
  } catch (e) { list.replaceChildren(errorBox(e)); }

  function newModal() {
    const title = h("input", { placeholder: "Night Shift", maxlength: 80 });
    const days = h("input", { type: "number", value: 3, min: 1, max: 200 });
    const cur = select(CURRENCIES, (Intl.NumberFormat().resolvedOptions().locale || "").includes("GE") ? "GEL" : "USD");
    const kind = chips(["Short film template", "Blank"], ["Short film template"], { single: true, segmented: true });
    const go = h("button", { class: "btn primary", onclick: async () => {
      busy(go, true, "Creating…");
      const id = newId();
      const b = fromTemplate(Math.max(1, +days.value || 1), kind.value()[0] === "Blank");
      b.title = title.value.trim(); b.currency = cur.value;
      try { await saveTool(id, "budget", b.title || "Untitled budget", b); m.close(); navigate(`/tools/budget/${id}`); }
      catch (e) { fail(e); busy(go, false); }
    } }, "Create");
    const m = modal({ title: "New budget", body: h("div", { class: "stack" },
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Project"), title),
      h("div", { class: "cs-grid" }, h("label", { class: "field" }, h("span", { class: "field-label" }, "Shoot days"), days), h("label", { class: "field" }, h("span", { class: "field-label" }, "Currency"), cur)),
      h("div", { class: "field" }, h("span", { class: "field-label" }, "Start from"), kind.el)),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
  }
}

async function editor(view, ctx, id) {
  view.classList.add("bud-view");
  const saved = await loadSaved(id).catch(() => null);
  if (!ctx.alive()) return;
  if (!saved) { view.append(toolHead("Budget"), empty("Budget not found", "It may have been deleted.", h("a", { class: "btn", href: "#/tools/budget" }, "All budgets"))); return; }
  const b = Object.assign(fromTemplate(3, true), saved.data || {});
  const status = h("span", { class: "save-state" }, "Saved");
  const saver = autosaver(() => saveTool(id, "budget", b.title || "Untitled budget", b), status);
  const fmt = (n) => money(n, b.currency);

  const head = toolHead(b.title || "Budget", null, status,
    h("button", { class: "btn", onclick: exportCsv }, icon("download"), h("span", {}, "CSV")),
    h("button", { class: "btn", onclick: () => printNode(paper()) }, icon("printer"), h("span", {}, "Print / PDF")),
    h("button", { class: "icon-btn", title: "More", onclick: moreMenu }, icon("dots")));
  const titleEl = head.querySelector("h1");
  const summary = h("aside", { class: "bud-sum" });
  const cats = h("div", { class: "bud-cats" });
  const settings = h("div", { class: "bud-settings" });
  view.append(head, settings, h("div", { class: "bud-layout" }, h("div", { class: "bud-main" }, cats,
    h("button", { class: "btn ghost bud-addcat", onclick: addCategory }, icon("plus"), "Add department")), summary));

  const changed = (redrawCats = false) => { saver.poke(); drawSummary(); if (redrawCats) drawCats(); titleEl.textContent = b.title || "Budget"; };

  drawSettings(); drawCats(); drawSummary();

  function drawSettings() {
    const title = h("input", { value: b.title, placeholder: "Project title", maxlength: 80 });
    title.addEventListener("input", () => { b.title = title.value; changed(); });
    const cur = select(CURRENCIES, b.currency);
    cur.addEventListener("change", () => { b.currency = cur.value; changed(true); });
    const days = h("input", { type: "number", value: b.days, min: 1, max: 365 });
    days.addEventListener("change", async () => {
      const nd = Math.max(1, +days.value || 1);
      if (nd === b.days) return;
      const od = b.days; b.days = nd;
      const perDay = b.cats.flatMap((c) => c.lines).filter((l) => l.unit === "day" && +l.amount === od);
      if (perDay.length && await confirmBox(`Update ${perDay.length} daily line${perDay.length === 1 ? "" : "s"} from ${od} to ${nd} days?`, "Update", false)) perDay.forEach((l) => { l.amount = nd; });
      changed(true);
    });
    const cont = h("input", { type: "number", value: b.contingency, min: 0, max: 50 });
    cont.addEventListener("input", () => { b.contingency = Math.max(0, Math.min(50, +cont.value || 0)); changed(); });
    const track = h("input", { type: "checkbox", checked: b.trackActual });
    track.addEventListener("change", () => { b.trackActual = track.checked; view.classList.toggle("bud-actual", b.trackActual); changed(true); });
    view.classList.toggle("bud-actual", b.trackActual);
    settings.replaceChildren(
      h("label", { class: "field bud-title" }, h("span", { class: "field-label" }, "Project"), title),
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Shoot days"), days),
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Contingency %"), cont),
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Currency"), cur),
      h("label", { class: "toggle-row bud-track" }, h("span", {}, h("b", {}, "Track spending"), h("small", {}, "Add what you actually paid")), track, h("i", { class: "switch" })));
  }

  function drawCats() {
    cats.replaceChildren(...GROUPS.map(([g, label]) => {
      const inGroup = b.cats.filter((c) => c.group === g);
      if (!inGroup.length) return null;
      return h("section", { class: "bud-group", style: { "--g": GROUP_COLORS[g] } },
        h("h2", { class: "bud-group-h" }, h("i", {}), label, h("span", { class: "bud-group-t", dataset: { group: g } }, fmt(inGroup.reduce((a, c) => a + catTotal(c), 0)))),
        inGroup.map((c) => catEl(c)));
    }).filter(Boolean));
  }

  function catEl(c) {
    const totalEl = h("b", { class: "bud-cat-t" }, fmt(catTotal(c)));
    const name = h("input", { class: "bud-cat-name", value: c.name, maxlength: 60, "aria-label": "Department name" });
    name.addEventListener("input", () => { c.name = name.value; changed(); });
    const rows = h("div", { class: "bud-rows" });
    const refreshTotals = () => {
      totalEl.textContent = fmt(catTotal(c));
      const gt = cats.querySelector(`.bud-group-t[data-group="${c.group}"]`);
      if (gt) gt.textContent = fmt(b.cats.filter((x) => x.group === c.group).reduce((a, x) => a + catTotal(x), 0));
    };
    const drawRows = () => rows.replaceChildren(
      h("div", { class: "bud-tr bud-th" }, ["Item", "Amount", "Unit", "×", "Rate", "Total", b.trackActual ? "Actual" : null, ""].filter((x) => x !== null).map((x) => h("span", {}, x))),
      ...c.lines.map((l) => {
        const tot = h("span", { class: "bud-lt" }, fmt(lineTotal(l)));
        const num = (key, attrs = {}) => {
          const el = h("input", { type: "number", value: l[key] ?? "", min: 0, step: "any", inputmode: "decimal", ...attrs });
          el.addEventListener("input", () => { l[key] = el.value === "" ? (key === "actual" ? null : 0) : +el.value; tot.textContent = fmt(lineTotal(l)); refreshTotals(); changed(); });
          return el;
        };
        const desc = h("input", { value: l.desc, placeholder: "Item", maxlength: 80 });
        desc.addEventListener("input", () => { l.desc = desc.value; changed(); });
        const unit = select(UNITS, l.unit);
        unit.addEventListener("change", () => { l.unit = unit.value; changed(); });
        return h("div", { class: "bud-tr" }, desc, num("amount"), unit, num("x"), num("rate", { placeholder: "0" }), tot,
          b.trackActual ? num("actual", { placeholder: "—" }) : null,
          h("button", { class: "icon-btn sm", title: "Remove", onclick: () => { c.lines = c.lines.filter((x) => x !== l); drawRows(); refreshTotals(); changed(); } }, icon("x")));
      }),
      h("button", { class: "btn ghost sm cs-add", onclick: () => {
        c.lines.push({ id: newId(), desc: "", amount: 1, unit: "flat", x: 1, rate: 0, actual: null });
        drawRows(); changed(); rows.querySelector(".bud-tr:nth-last-child(2) input")?.focus();
      } }, icon("plus"), "Add line"));
    drawRows();
    const det = h("details", { class: "bud-cat", open: true },
      h("summary", {}, h("span", { class: "bud-chev" }, icon("back")), name, totalEl,
        h("button", { class: "icon-btn sm bud-cat-del", title: "Delete department", onclick: async (e) => {
          e.preventDefault();
          if (!(await confirmBox(`Delete “${c.name}” and its ${c.lines.length} lines?`))) return;
          b.cats = b.cats.filter((x) => x !== c); changed(true);
        } }, icon("trash"))),
      rows);
    name.addEventListener("click", (e) => e.preventDefault());
    name.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); });
    return det;
  }

  function addCategory() {
    const name = h("input", { placeholder: "e.g. Stunts", maxlength: 60 });
    const group = select(GROUPS, "prod");
    const go = h("button", { class: "btn primary", onclick: () => {
      b.cats.push({ id: newId(), group: group.value, name: name.value.trim() || "New department", lines: [{ id: newId(), desc: "", amount: 1, unit: "flat", x: 1, rate: 0, actual: null }] });
      m.close(); changed(true);
    } }, "Add");
    const m = modal({ title: "Add department", body: h("div", { class: "stack" },
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Name"), name),
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Section"), group)),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
  }

  function totals() {
    const byGroup = Object.fromEntries(GROUPS.map(([g]) => [g, b.cats.filter((c) => c.group === g).reduce((a, c) => a + catTotal(c), 0)]));
    const sub = Object.values(byGroup).reduce((a, x) => a + x, 0);
    const cont = sub * (+b.contingency || 0) / 100;
    const actual = b.cats.reduce((a, c) => a + catActual(c), 0);
    return { byGroup, sub, cont, total: sub + cont, actual };
  }

  function drawSummary() {
    const t = totals();
    const pct = (x) => t.sub ? (x / t.sub) * 100 : 0;
    const biggest = [...b.cats].map((c) => [c.name, catTotal(c)]).filter(([, v]) => v > 0).sort((a, c) => c[1] - a[1]).slice(0, 4);
    summary.replaceChildren(h("div", { class: "bud-sum-card" },
      h("small", { class: "bud-sum-l" }, "Total budget"),
      h("div", { class: "bud-grand" }, fmt(t.total)),
      h("div", { class: "bud-per" }, b.days ? `${fmt(t.total / b.days)} per shoot day` : ""),
      h("div", { class: "sa-bar bud-bar" }, GROUPS.map(([g]) => t.byGroup[g] ? h("i", { style: { width: `${pct(t.byGroup[g])}%`, background: GROUP_COLORS[g] } }) : null)),
      h("div", { class: "bud-lines" },
        GROUPS.map(([g, label]) => h("div", {}, h("span", {}, h("i", { style: { background: GROUP_COLORS[g] } }), label), h("b", {}, fmt(t.byGroup[g])))),
        h("div", { class: "bud-sub" }, h("span", {}, "Subtotal"), h("b", {}, fmt(t.sub))),
        h("div", {}, h("span", {}, `Contingency ${b.contingency || 0}%`), h("b", {}, fmt(t.cont))),
        h("div", { class: "bud-tot" }, h("span", {}, "Total"), h("b", {}, fmt(t.total)))),
      b.trackActual ? h("div", { class: `bud-actual-box ${t.actual > t.total ? "over" : ""}` },
        h("div", {}, h("span", {}, "Spent so far"), h("b", {}, fmt(t.actual))),
        h("div", { class: "sa-bar" }, h("i", { style: { width: `${Math.min(100, t.total ? (t.actual / t.total) * 100 : 0)}%`, background: t.actual > t.total ? "var(--rec)" : "var(--ok)" } })),
        h("small", {}, t.actual > t.total ? `${fmt(t.actual - t.total)} over budget` : `${fmt(t.total - t.actual)} left`)) : null,
      biggest.length ? h("div", { class: "bud-big" }, h("small", { class: "bud-sum-l" }, "Biggest costs"), biggest.map(([n, v]) => h("div", {}, h("span", {}, n), h("b", {}, `${Math.round(pct(v))}%`)))) : null));
  }

  function exportCsv() {
    const t = totals();
    const rows = [["Section", "Department", "Item", "Amount", "Unit", "X", "Rate", "Total", ...(b.trackActual ? ["Actual"] : [])]];
    GROUPS.forEach(([g, label]) => b.cats.filter((c) => c.group === g).forEach((c) => c.lines.forEach((l) =>
      rows.push([label, c.name, l.desc, l.amount, l.unit, l.x, l.rate, lineTotal(l), ...(b.trackActual ? [l.actual ?? ""] : [])]))));
    rows.push([], ["", "", "Subtotal", "", "", "", "", t.sub], ["", "", `Contingency ${b.contingency}%`, "", "", "", "", t.cont], ["", "", "TOTAL", "", "", "", "", t.total]);
    download(`${b.title || "Budget"}.csv`, csv(rows), "text/csv");
  }

  function paper() {
    const t = totals();
    return h("article", { class: "pp bud-paper" },
      h("header", { class: "pp-top sa-rep-top" },
        h("div", {}, h("div", { class: "pp-title" }, b.title || "Untitled"), h("div", { class: "pp-company" }, `Budget · ${b.days} shoot days`)),
        h("div", { class: "bud-paper-total" }, h("small", {}, "Total"), h("b", {}, fmt(t.total)))),
      h("section", { class: "pp-sec" }, h("h4", {}, "Top sheet"),
        h("table", { class: "pp-table" }, h("tbody", {},
          GROUPS.map(([g, label]) => b.cats.filter((c) => c.group === g).length ? [
            h("tr", { class: "bud-paper-g" }, h("td", { colspan: 2 }, label), h("td", { class: "num" }, fmt(t.byGroup[g]))),
            ...b.cats.filter((c) => c.group === g).map((c) => h("tr", {}, h("td", {}), h("td", {}, c.name), h("td", { class: "num" }, fmt(catTotal(c))))),
          ] : []),
          h("tr", { class: "bud-paper-g" }, h("td", { colspan: 2 }, "Subtotal"), h("td", { class: "num" }, fmt(t.sub))),
          h("tr", {}, h("td", { colspan: 2 }, `Contingency ${b.contingency}%`), h("td", { class: "num" }, fmt(t.cont))),
          h("tr", { class: "bud-paper-tot" }, h("td", { colspan: 2 }, "Total"), h("td", { class: "num" }, fmt(t.total)))))),
      h("section", { class: "pp-sec" }, h("h4", {}, "Detail"),
        h("table", { class: "pp-table" },
          h("thead", {}, h("tr", {}, ["Item", "Amount", "Unit", "×", "Rate", "Total"].map((x) => h("th", {}, x)))),
          h("tbody", {}, b.cats.map((c) => [
            h("tr", { class: "bud-paper-g" }, h("td", { colspan: 5 }, c.name), h("td", { class: "num" }, fmt(catTotal(c)))),
            ...c.lines.map((l) => h("tr", {}, h("td", {}, l.desc), h("td", { class: "num" }, l.amount), h("td", {}, l.unit), h("td", { class: "num" }, l.x), h("td", { class: "num" }, fmt(+l.rate || 0)), h("td", { class: "num b" }, fmt(lineTotal(l))))),
          ])))),
      h("footer", { class: "pp-foot" }, h("span", {}, new Date().toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })), h("span", { class: "pp-brand" }, "PROJECT", h("i", {}, "."))));
  }

  function moreMenu() {
    const m = modal({ title: b.title || "Budget", body: h("div", { class: "menu" },
      h("button", { class: "menu-item", onclick: async () => {
        m.close(); const nid = newId();
        await saveTool(nid, "budget", (b.title || "Budget") + " (copy)", { ...structuredClone(b), title: (b.title || "Budget") + " (copy)" }).catch(fail);
        navigate(`/tools/budget/${nid}`); toast("Duplicated");
      } }, icon("copy"), "Duplicate"),
      h("a", { class: "menu-item", href: "#/tools/budget", onclick: () => m.close() }, icon("dollar"), "All budgets"),
      h("button", { class: "menu-item danger-t", onclick: async () => {
        m.close();
        if (!(await confirmBox("Delete this budget? This can't be undone."))) return;
        await deleteSaved(id).catch(fail); navigate("/tools/budget");
      } }, icon("trash"), "Delete")) });
  }
}
