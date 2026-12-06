// Shared bits for the Tools section: page header, saving to your account, printing, downloads.
import { db, collection, doc, query, where, getDocs, getDoc, setDoc, deleteDoc, serverTimestamp } from "../fb.js";
import { h, icon, toDate } from "../ui.js";
import { state } from "../state.js";

// Page header with a back arrow to the Tools hub
export function toolHead(title, sub, ...actions) {
  return h("header", { class: "view-head tool-head" },
    h("div", { class: "tool-title" },
      h("a", { class: "tool-back", href: "#/tools" }, icon("back"), h("span", {}, "Tools")),
      h("h1", {}, title),
      sub ? h("p", { class: "tool-sub" }, sub) : null),
    actions.flat().filter(Boolean).length ? h("div", { class: "tool-actions" }, ...actions.flat().filter(Boolean)) : null);
}

// ── Saved tool documents: users/{uid}/tools/{id}  (only you can read them) ──
const col = () => collection(db, "users", state.user.uid, "tools");
export async function listSaved(kind) {
  const snap = await getDocs(query(col(), where("kind", "==", kind)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toDate(b.updatedAt) - toDate(a.updatedAt));
}
export async function loadSaved(id) {
  const s = await getDoc(doc(col(), id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export function saveTool(id, kind, title, data) {
  return setDoc(doc(col(), id), { kind, title: (title || "Untitled").slice(0, 120), data, updatedAt: serverTimestamp() });
}
export function deleteSaved(id) { return deleteDoc(doc(col(), id)); }

// Debounced autosave with a small status label ("Saved" / "Saving…")
export function autosaver(fn, label) {
  let t = null;
  const set = (txt) => { if (label) label.textContent = txt; };
  return {
    poke() { set("Editing…"); clearTimeout(t); t = setTimeout(async () => { set("Saving…"); try { await fn(); set("Saved"); } catch (e) { console.warn(e); set("Not saved — check your connection"); } }, 900); },
    async now() { clearTimeout(t); set("Saving…"); await fn(); set("Saved"); },
  };
}

// Small per-device preferences (units etc.)
export const pref = {
  get(k, d) { try { const v = localStorage.getItem("pref:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("pref:" + k, JSON.stringify(v)); } catch {} },
};
export const usesFahrenheit = () => pref.get("tempF", /^en-US|^en-LR|^my/i.test(navigator.language || "en-US"));

// Print one element on clean white paper
export function printNode(node, { landscape = false } = {}) {
  const root = h("div", { id: "print-root", class: landscape ? "landscape" : "" }, node.cloneNode(true));
  const style = landscape ? h("style", {}, "@page { size: landscape; margin: 10mm; }") : h("style", {}, "@page { margin: 10mm; }");
  document.body.append(root, style);
  document.body.classList.add("printing-doc");
  const done = () => { root.remove(); style.remove(); document.body.classList.remove("printing-doc"); };
  setTimeout(() => { window.print(); setTimeout(done, 300); }, 60);
}

export function download(name, text, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const csv = (rows) => rows.map((r) => r.map((c) => {
  const s = c == null ? "" : String(c);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(",")).join("\n");

export const money = (n, cur = "USD") => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur, maximumFractionDigits: Math.abs(n) % 1 ? 2 : 0 }).format(n || 0); }
  catch { return "$" + Math.round(n || 0).toLocaleString(); }
};
export const todayISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
