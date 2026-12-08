// Schedule tool: the same stripboard as a project server's #scheduling channel, but on its own —
// no server needed. Saved to your account (users/{uid}/tools/{id}, only you can see it).
import { db, doc, setDoc, serverTimestamp } from "../fb.js";
import { h, icon, modal, busy, fail, toast, confirmBox, empty, errorBox } from "../ui.js";
import { navigate, state } from "../state.js";
import { toolHead, listSaved, loadSaved, deleteSaved, newId, todayISO } from "./tool-kit.js";
import { mountSchedule, EMPTY, fmtPages } from "./schedule.js";

const ref = (id) => doc(db, "users", state.user.uid, "tools", id);

function counts(d) {
  const board = d.board || [];
  const scenes = board.filter((x) => x.type !== "day" && x.type !== "banner");
  const days = board.filter((x) => x.type === "day").length + (scenes.length && board[board.length - 1]?.type !== "day" ? 1 : 0);
  const pages = scenes.reduce((a, s) => a + (+s.pages || 0), 0);
  return { scenes: scenes.length + (d.boneyard || []).length, days, pages };
}

export async function renderSchedule(view, ctx, args = []) {
  if (args[0]) return editor(view, ctx, args[0]);
  const list = h("div", { class: "cs-list" }, h("div", { class: "dim" }, "Loading…"));
  view.append(
    toolHead("Schedule", "A stripboard for your shoot: scenes, day breaks, cast and Day out of Days.",
      h("button", { class: "btn primary", onclick: newModal }, icon("plus"), h("span", {}, "New schedule"))),
    h("div", { class: "sched-tip" }, icon("users"),
      h("span", {}, "These schedules are private to you. Working with a crew? Every project server has a ", h("b", {}, "shared"), " stripboard the whole team sees live.")),
    list);
  try {
    const items = await listSaved("schedule");
    if (!ctx.alive()) return;
    list.replaceChildren(...(items.length ? items.map((x, i) => {
      const c = counts(x);
      return h("a", { class: "cs-item", href: `#/tools/schedule/${x.id}`, style: { "--i": i } },
        h("span", { class: "cs-item-ic sched" }, icon("calendar")),
        h("div", { class: "grow" }, h("b", {}, x.title || "Untitled schedule"),
          h("div", { class: "dim small" }, c.scenes ? `${c.scenes} scene${c.scenes === 1 ? "" : "s"} · ${c.days} day${c.days === 1 ? "" : "s"} · ${fmtPages(c.pages)} pgs` : "No scenes yet")),
        icon("back", "chev"));
    }) : [empty("No schedules yet", "Add your scenes, drag them into shooting order and drop day breaks between days.",
      h("button", { class: "btn primary", onclick: newModal }, "New schedule"))]));
  } catch (e) { list.replaceChildren(errorBox(e)); }

  function newModal() {
    const title = h("input", { placeholder: "Working Title", maxlength: 80 });
    const start = h("input", { type: "date", value: todayISO() });
    const go = h("button", { class: "btn primary", onclick: async () => {
      busy(go, true, "Creating…");
      const id = newId();
      try {
        await setDoc(ref(id), { ...EMPTY(), kind: "schedule", title: title.value.trim().slice(0, 120) || "Untitled schedule", startDate: start.value || "", updatedAt: serverTimestamp() });
        m.close(); navigate(`/tools/schedule/${id}`);
      } catch (e) { fail(e); busy(go, false); }
    } }, "Create");
    const m = modal({ title: "New schedule", body: h("div", { class: "stack" },
      h("label", { class: "field" }, h("span", { class: "field-label" }, "Project"), title),
      h("label", { class: "field" }, h("span", { class: "field-label" }, "First shoot day"), start),
      h("p", { class: "dim small" }, "You can import scenes straight from a script with the Script Analyzer.")),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go] });
    setTimeout(() => title.focus(), 50);
  }
}

async function editor(view, ctx, id) {
  view.classList.add("sched-tool");
  const saved = await loadSaved(id).catch(() => null);
  if (!ctx.alive()) return;
  if (!saved || saved.kind !== "schedule") { view.append(toolHead("Schedule"), empty("Schedule not found", "It may have been deleted.", h("a", { class: "btn", href: "#/tools/schedule" }, "All schedules"))); return; }
  let title = saved.title || "Untitled schedule";
  const more = h("button", { class: "icon-btn", title: "More", onclick: () => {
    const item = (ic, label, fn, cls = "") => h("button", { class: `menu-item ${cls}`, onclick: () => { m.close(); fn(); } }, icon(ic), label);
    const m = modal({ title, body: h("div", { class: "menu" },
      item("edit", "Rename", rename),
      item("clock", "Make a call sheet from it", () => navigate("/tools/callsheet")),
      h("a", { class: "menu-item", href: "#/tools/schedule", onclick: () => m.close() }, icon("calendar"), "All schedules"),
      item("trash", "Delete", remove, "danger-t")) });
  } }, icon("dots"));
  const head = toolHead(title, null, more);
  const host = h("div", { class: "pane-sb sched-host" });
  view.append(head, host);
  mountSchedule(host, ctx, { ref: ref(id), personal: true, server: () => ({ name: title, ownerId: ctx.uid, members: [] }) });

  function rename() {
    const inp = h("input", { value: title, maxlength: 80 });
    const save = h("button", { class: "btn primary", onclick: async () => {
      const t = inp.value.trim() || "Untitled schedule";
      busy(save, true, "Saving…");
      try { await setDoc(ref(id), { title: t }, { merge: true }); title = t; head.querySelector("h1").textContent = t; m.close(); }
      catch (e) { fail(e); busy(save, false); }
    } }, "Save");
    const m = modal({ title: "Rename schedule", body: h("label", { class: "field" }, h("span", { class: "field-label" }, "Project"), inp), actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), save] });
  }
  async function remove() {
    if (!(await confirmBox(`Delete “${title}”? This can't be undone.`))) return;
    try { await deleteSaved(id); toast("Schedule deleted"); navigate("/tools/schedule"); } catch (e) { fail(e); }
  }
}
