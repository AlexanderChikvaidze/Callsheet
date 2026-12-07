// My shoot days: every day you're working, across all your project servers.
// Cast: the days you're in scenes (from the stripboard, if the cast list links to your account).
// Crew: every shoot day of projects where you have a position.
import { db, collection, doc, query, where, getDoc, getDocs } from "../fb.js";
import { h, icon, empty, errorBox, toDate } from "../ui.js";
import { computeDood, CODE_INFO } from "../dood.js";
import { fmtPages } from "./schedule.js";

const fmt12 = (t) => {
  if (!t) return "";
  const [H, M] = t.split(":").map(Number);
  return isNaN(H) ? t : new Date(2000, 0, 1, H, M || 0).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};
const isoOf = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

export async function renderShoots(view, ctx) {
  view.classList.add("pad-view", "shoots-view");
  const body = h("div", { class: "shoots" }, h("div", { class: "dim" }, "Checking your projects…"));
  view.append(h("header", { class: "view-head" }, h("div", {},
    h("a", { class: "tool-back", href: "#/board" }, icon("back"), h("span", {}, "Projects")),
    h("h1", {}, "My shoot days"),
    h("p", { class: "dim small" }, "Every day you're working, from your projects' stripboards and call sheets."))), body);

  let days = [];
  try { days = await collect(ctx.uid); } catch (e) { body.replaceChildren(errorBox(e)); return; }
  if (!ctx.alive()) return;
  if (!days.length) {
    body.replaceChildren(empty("No shoot days yet",
      "When you're on a project — with a position on its server, or linked to a role in its cast list — your days show up here.",
      h("a", { class: "btn primary", href: "#/board" }, "Find a project")));
    return;
  }
  const today = isoOf(new Date());
  const upcoming = days.filter((d) => !d.iso || d.iso >= today);
  const past = days.filter((d) => d.iso && d.iso < today).reverse();
  const next = upcoming.find((d) => d.iso && d.code !== "H");
  body.replaceChildren(...[
    next ? hero(next, today) : null,
    upcoming.length ? section("Coming up", upcoming) : h("p", { class: "dim" }, "Nothing coming up."),
    past.length ? h("details", { class: "shoots-past" }, h("summary", {}, `Past days · ${past.length}`), section(null, past)) : null].filter(Boolean));
}

async function collect(uid) {
  const snap = await getDocs(query(collection(db, "servers"), where("members", "array-contains", uid)));
  const out = [];
  await Promise.all(snap.docs.map(async (sd) => {
    const server = { id: sd.id, ...sd.data() };
    let sch = null;
    try { const s = await getDoc(doc(db, "servers", server.id, "schedule", "main")); sch = s.exists() ? s.data() : null; } catch {}
    if (!sch) return;
    const { days, rows } = computeDood(sch);
    if (!days.length) return;
    const castRow = rows.find((r) => r.cast.uid === uid);
    const position = server.roles?.[uid] || (server.ownerId === uid ? "Producer" : "");
    if (!castRow && !position) return;
    let sheets = [];
    try { sheets = (await getDocs(collection(db, "servers", server.id, "callsheets"))).docs.map((d) => ({ id: d.id, ...d.data() })); } catch {}
    days.forEach((d, i) => {
      const iso = d.date ? isoOf(d.date) : null;
      const code = castRow ? castRow.codes[i] : "W";
      if (castRow && !code && !position) return;          // cast who aren't in this day's scenes
      const cs = sheets.find((x) => iso ? x.date === iso : x.dayNum === d.n);
      const myCrew = cs?.crew?.find((c) => c.uid === uid);
      const myCast = castRow && cs?.cast?.find((c) => String(c.num) === String(castRow.cast.num));
      const scenes = castRow && code && code !== "H" ? d.scenes.filter((s) => (s.cast || []).includes(castRow.cast.id)) : d.scenes;
      out.push({
        sid: server.id, server: server.name, n: d.n, total: d.total, date: d.date, iso,
        code: castRow && code ? code : "W",
        role: castRow && code ? `${castRow.cast.character} (#${castRow.cast.num})` : position,
        cast: !!(castRow && code), scenes, pages: scenes.reduce((a, s) => a + (s.pages || 0), 0),
        call: myCast?.onset ? `On set ${fmt12(myCast.onset)}` : myCast?.pickup ? `Pickup ${fmt12(myCast.pickup)}` : myCrew?.call ? `Call ${fmt12(myCrew.call)}` : cs?.crewCall ? `Crew call ${fmt12(cs.crewCall)}` : "",
        where: cs?.locationName || d.scenes.map((s) => s.location).find(Boolean) || "",
        csId: cs?.id || null,
      });
    });
  }));
  return out.sort((a, b) => (a.iso || "9999") .localeCompare(b.iso || "9999") || a.server.localeCompare(b.server) || a.n - b.n);
}

function hero(d, today) {
  const diff = Math.round((new Date(d.iso + "T12:00:00") - new Date(today + "T12:00:00")) / 864e5);
  const when = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : `In ${diff} days`;
  return h("a", { class: "shoot-hero", href: d.csId ? `#/cs/${d.sid}/${d.csId}` : `#/s/${d.sid}` },
    h("span", { class: "sh-when" }, h("i"), when),
    h("b", { class: "sh-date" }, d.date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })),
    h("div", { class: "sh-line" }, h("b", {}, d.server), ` · Day ${d.n} of ${d.total} · ${d.role}`),
    h("div", { class: "sh-meta" }, [d.call, d.where].filter(Boolean).join(" · ") || "No call sheet yet"));
}

function section(title, list) {
  const months = new Map();
  list.forEach((d) => {
    const k = d.date ? d.date.toLocaleDateString([], { month: "long", year: "numeric" }) : "Date not set yet";
    if (!months.has(k)) months.set(k, []);
    months.get(k).push(d);
  });
  return h("section", { class: "shoot-sec" }, title ? h("h2", { class: "sec-h" }, title) : null,
    [...months.entries()].map(([m, ds]) => h("div", { class: "shoot-month" }, h("div", { class: "shoot-m" }, m), ds.map((d, i) => card(d, i)))));
}

function card(d, i) {
  return h("a", { class: `shoot ${d.code === "H" ? "hold" : ""}`, style: { "--i": Math.min(i, 20) }, href: d.csId ? `#/cs/${d.sid}/${d.csId}` : `#/s/${d.sid}` },
    h("div", { class: "shoot-day" }, d.date ? [h("small", {}, d.date.toLocaleDateString([], { weekday: "short" })), h("b", {}, d.date.getDate())] : [h("small", {}, "DAY"), h("b", {}, d.n)]),
    h("div", { class: "grow" },
      h("div", { class: "shoot-top" }, h("b", {}, d.server), h("span", { class: `dood-pill k-${d.code}` }, d.code === "W" && !d.cast ? "Shoot" : CODE_INFO[d.code])),
      h("div", { class: "dim small" }, `Day ${d.n} of ${d.total} · ${d.role}${d.code !== "H" ? ` · ${d.scenes.length} scene${d.scenes.length === 1 ? "" : "s"}, ${fmtPages(d.pages)} pgs` : " · not shooting your scenes"}`),
      d.call || d.where ? h("div", { class: "small shoot-call" }, [d.call, d.where].filter(Boolean).join(" · ")) : null),
    d.csId ? h("span", { class: "shoot-cs", title: "Call sheet" }, icon("clock")) : null);
}
