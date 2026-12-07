// Day out of Days: which shoot days each cast member works, worked out from the stripboard.
// Codes (industry standard): SW start work · W work · WF work finish · SWF start & finish same day · H hold (paid day between work days)
import { h } from "./ui.js";
import { dayDate, fmtPages } from "./views/schedule.js";

export const CODE_INFO = {
  SW: "Start work", W: "Work", WF: "Work finish", SWF: "Start & finish", H: "Hold",
};

/** Shoot days from the stripboard: scenes between day breaks. */
export function shootDays(sch) {
  if (!sch) return [];
  const out = []; let cur = { scenes: [], pages: 0 };
  for (const it of sch.board || []) {
    if (it.type === "day") { if (cur.scenes.length) out.push(cur); cur = { scenes: [], pages: 0 }; }
    else if (it.type === "scene") { cur.scenes.push(it); cur.pages += it.pages || 0; }
  }
  if (cur.scenes.length) out.push(cur);
  return out.map((d, i) => ({ ...d, n: i + 1, total: out.length, date: sch.startDate ? dayDate(sch.startDate, i + 1, sch.skipWeekends !== false) : null }));
}

export function computeDood(sch) {
  const days = shootDays(sch);
  const rows = (sch?.cast || []).slice().sort((a, b) => a.num - b.num).map((c) => {
    const on = days.map((d) => d.scenes.some((s) => (s.cast || []).includes(c.id)));
    const first = on.indexOf(true), last = on.lastIndexOf(true);
    const codes = on.map((w, i) => {
      if (w) return first === last ? "SWF" : i === first ? "SW" : i === last ? "WF" : "W";
      return first >= 0 && i > first && i < last ? "H" : "";
    });
    return { cast: c, codes, work: on.filter(Boolean).length, hold: codes.filter((x) => x === "H").length, first, last };
  });
  return { days, rows };
}

const shortDate = (d) => d ? d.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" }) : "";

/** The Day out of Days table. */
export function doodTable(sch, { title = "" } = {}) {
  const { days, rows } = computeDood(sch);
  if (!days.length || !rows.length) {
    return h("div", { class: "dood-empty" }, !days.length ? "Add scenes and day breaks to the stripboard first." : "Add a cast list (Cast button) and put cast numbers on your scenes.");
  }
  return h("div", { class: "dood" },
    title ? h("div", { class: "dood-title" }, h("b", {}, title), h("span", {}, "Day out of Days")) : null,
    h("div", { class: "dood-scroll" }, h("table", {},
      h("thead", {},
        h("tr", {}, h("th", { class: "dood-c", colspan: 2 }, "Cast"), days.map((d) => h("th", { class: "dood-d" }, h("b", {}, `Day ${d.n}`), d.date ? h("small", {}, shortDate(d.date)) : null)),
          h("th", { class: "dood-t" }, "Work"), h("th", { class: "dood-t" }, "Hold"), h("th", { class: "dood-t" }, "Total"), h("th", { class: "dood-t" }, "Start"), h("th", { class: "dood-t" }, "Finish"))),
      h("tbody", {}, rows.map((r) => h("tr", {},
        h("td", { class: "dood-num" }, r.cast.num),
        h("td", { class: "dood-name" }, h("b", {}, r.cast.character), r.cast.actor ? h("small", {}, r.cast.actor) : null),
        r.codes.map((c) => h("td", { class: `dood-cell ${c ? "k-" + c : ""}`, title: CODE_INFO[c] || "" }, c)),
        h("td", { class: "dood-t" }, r.work || "—"), h("td", { class: "dood-t" }, r.hold || "—"),
        h("td", { class: "dood-t b" }, r.first >= 0 ? r.work + r.hold : "—"),
        h("td", { class: "dood-t" }, r.first >= 0 ? (days[r.first].date ? shortDate(days[r.first].date) : `Day ${r.first + 1}`) : "—"),
        h("td", { class: "dood-t" }, r.last >= 0 ? (days[r.last].date ? shortDate(days[r.last].date) : `Day ${r.last + 1}`) : "—")))),
      h("tfoot", {}, h("tr", {}, h("td", { colspan: 2 }, "Pages"), days.map((d) => h("td", { class: "dood-t" }, fmtPages(d.pages))), h("td", { colspan: 5 }))))),
    h("div", { class: "dood-key" }, Object.entries(CODE_INFO).map(([k, v]) => h("span", {}, h("i", { class: `k-${k}` }, k), v))));
}
