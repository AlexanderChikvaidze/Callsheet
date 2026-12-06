// People: everyone on the site, filterable by craft, city and name.
import { db, collection, query, orderBy, limit, startAfter, getDocs } from "../fb.js";
import { h, icon, avatar, chips, select, empty, errorBox, skeleton, toDate, founderMark } from "../ui.js";
import { CRAFTS } from "../config.js";
import { openProfileCard, primeUser, isBlocked } from "../people.js";

const PAGE = 120;

export function renderDirectory(view, ctx) {
  view.classList.add("pad-view", "people-view");
  let all = [], last = null, done = false, loading = false;
  const f = { craft: "", city: "", q: "", available: false };

  const grid = h("div", { class: "people-grid" }, skeleton("card", 6));
  const moreBtn = h("button", { class: "btn ghost load-more", hidden: true, onclick: load }, "Load more");

  const search = h("input", { placeholder: "Search people", class: "search" });
  search.addEventListener("input", () => { f.q = search.value.trim().toLowerCase(); draw(); });
  const craft = chips(["Everyone", ...CRAFTS], ["Everyone"], { single: true });
  craft.el.classList.add("craft-scroll");
  craft.el.addEventListener("change", () => { const v = craft.value()[0]; f.craft = v === "Everyone" ? "" : v; draw(); });
  const city = select([["", "All cities"]], "");
  city.addEventListener("change", () => { f.city = city.value; draw(); });
  const avail = h("button", { class: "chip avail-chip", onclick: () => { f.available = !f.available; avail.classList.toggle("on", f.available); draw(); } }, h("i", { class: "dot" }), "Available");

  view.append(
    h("header", { class: "view-head" }, h("div", {}, h("h1", {}, "People"))),
    h("div", { class: "filters" }, h("label", { class: "search-wrap grow" }, icon("search"), search), avail, city),
    craft.el,
    grid, moreBtn,
  );

  async function load() {
    if (loading || done) return;
    loading = true; moreBtn.disabled = true;
    try {
      const q = last
        ? query(collection(db, "users"), orderBy("createdAt", "desc"), startAfter(last), limit(PAGE))
        : query(collection(db, "users"), orderBy("createdAt", "desc"), limit(PAGE));
      const snap = await getDocs(q);
      if (!ctx.alive()) return;
      last = snap.docs.at(-1) || last;
      done = snap.docs.length < PAGE;
      snap.docs.forEach((d) => { const u = { id: d.id, ...d.data() }; primeUser(u); all.push(u); });
      const cities = [...new Set(all.map((u) => u.campus).filter(Boolean))].sort();
      city.replaceChildren(h("option", { value: "" }, "All cities"), ...cities.map((c) => h("option", { value: c, selected: c === f.city }, c)));
      draw();
    } catch (e) { grid.replaceChildren(errorBox(e)); }
    loading = false; moreBtn.disabled = false; moreBtn.hidden = done;
  }

  function draw() {
    const list = all.filter((u) => {
      if (u.hidden && u.id !== ctx.uid) return false;
      if (isBlocked(u.id)) return false;
      if (f.available && !u.available) return false;
      if (f.craft && !(u.crafts || []).includes(f.craft)) return false;
      if (f.city && u.campus !== f.city) return false;
      if (f.q && !`${u.name} ${u.handle} ${u.program || ""}`.toLowerCase().includes(f.q)) return false;
      return true;
    }).sort((a, b) => (b.available ? 1 : 0) - (a.available ? 1 : 0) || toDate(b.createdAt) - toDate(a.createdAt));
    grid.replaceChildren(...(list.length ? list.map(card) : [empty("No one found", done ? "Try a different filter." : "Try a different filter, or load more people.")]));
  }

  function card(u) {
    return h("button", { class: "person-card", onclick: () => openProfileCard(u.id) },
      h("div", { class: "pc-av" }, avatar(u, 72), u.available ? h("span", { class: "pc-dot", title: "Available for work" }) : null),
      h("div", { class: "pc-name" }, u.name, founderMark(u.id)),
      h("div", { class: "pc-meta" }, (u.crafts || []).slice(0, 2).join(" · ") || "Filmmaker"),
      u.campus ? h("div", { class: "pc-city" }, u.campus) : null);
  }

  load();
}
