// Direct messages.
import {
  db, collection, doc, getDoc, setDoc, updateDoc, query, where, orderBy, limit, getDocs, serverTimestamp,
} from "../fb.js";
import { h, icon, avatar, ago, modal, empty, fail, founderMark } from "../ui.js";
import { mountChat } from "../chat.js";
import { state, navigate } from "../state.js";
import { isUnread } from "../app.js";
import { openProfileCard, metaLine, isBlocked, refreshAvatars } from "../people.js";

export const dmId = (a, b) => [a, b].sort().join("_");

/** Opens (creating if needed) a DM with another user profile. */
export async function openDM(other) {
  const me = state.profile;
  const id = dmId(me.id, other.id);
  try {
    const ref = doc(db, "dms", id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const info = (p) => ({ name: p.name, handle: p.handle, photo: p.photo || null });
      await setDoc(ref, {
        members: [me.id, other.id].sort(),
        info: { [me.id]: info(me), [other.id]: info(other) },
        lastMessage: "", lastSender: null, read: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }
    navigate(`/dm/${id}`);
  } catch (e) { fail(e); }
}

export function renderDMs(view, ctx, id) {
  view.classList.add("dm-view");
  if (id) view.classList.add("has-convo");
  const list = h("div", { class: "dm-items" });
  const pane = h("section", { class: "chat-pane" });
  view.append(
    h("aside", { class: "dm-side" },
      h("header", { class: "chan-head" }, h("div", { class: "grow" }, h("div", { class: "chan-server" }, "Messages")),
        h("button", { class: "icon-btn", title: "New message", onclick: () => newDM(ctx) }, icon("edit"))),
      list),
    pane,
  );

  const other = (d) => {
    const oid = d.members.find((m) => m !== ctx.uid) || ctx.uid;
    return { id: oid, ...(d.info?.[oid] || { name: "Unknown" }) };
  };
  function drawList() {
    setTimeout(() => refreshAvatars(list));
    const dms = (state.dms || []).filter((d) => (d.lastSender || d.id === id) && !isBlocked(other(d).id));
    list.replaceChildren(...(dms.length ? dms.map((d) => {
      const o = other(d);
      return h("a", { class: `dm-item ${d.id === id ? "on" : ""} ${isUnread(d, ctx.uid) ? "unread" : ""}`, href: `#/dm/${d.id}` },
        avatar(o, 40),
        h("div", { class: "grow min0" },
          h("div", { class: "row between" }, h("b", { class: "clamp1" }, o.name), h("span", { class: "mono dim small" }, d.lastSender ? ago(d.updatedAt) : "")),
          h("div", { class: "dim small clamp1" }, d.lastSender === ctx.uid ? "You: " : "", d.lastMessage || "New conversation")));
    }) : [h("div", { class: "pad" }, empty("No messages", "Start one from someone's profile, or hit the pencil.", h("button", { class: "btn sm", onclick: () => newDM(ctx) }, "New message")))]));
  }
  drawList();
  const onDms = () => drawList();
  document.addEventListener("dms-changed", onDms);
  ctx.track(() => document.removeEventListener("dms-changed", onDms));

  if (!id) { pane.replaceChildren(empty("Pick a conversation", "Talk shop, trade gear, schedule a shoot.")); return; }

  (async () => {
    const ref = doc(db, "dms", id);
    let d;
    try { const s = await getDoc(ref); if (!s.exists()) throw new Error("Conversation not found"); d = { id: s.id, ...s.data() }; }
    catch (e) { pane.replaceChildren(empty("Can't open this conversation", e.message)); return; }
    if (!ctx.alive()) return;
    const o = other(d);
    const markRead = () => updateDoc(ref, { [`read.${ctx.uid}`]: serverTimestamp() }).catch(() => {});
    markRead();
    const head = h("header", { class: "chat-head" },
      h("a", { class: "icon-btn only-mobile", href: "#/dm" }, icon("back")),
      h("button", { class: "plain row gap-s dm-who", onclick: () => openProfileCard(o.id) }, avatar(o, 32), h("div", { class: "left" }, h("h2", {}, o.name, founderMark(o.id)), h("div", { class: "dim small" }, `@${o.handle || ""}`))));
    mountChat(pane, ctx, {
      col: collection(db, "dms", id, "messages"),
      filesCol: collection(db, "dms", id, "files"),
      head, placeholder: "Message…", bubbles: true,
      seenAt: () => (state.dms || []).find((x) => x.id === id)?.read?.[o.id],
      emptyEl: h("div", { class: "dm-hello" }, avatar(o, 88), h("h3", {}, o.name), h("div", { class: "dim" }, `@${o.handle || ""}`),
        h("a", { class: "btn sm", href: `#/u/${o.handle}` }, "View profile")),
      onSent: (m, sent) => {
        if (sent?.id) import("../push.js").then((p) => p.pushPing({ type: "dm", did: id, mid: sent.id })).catch(() => {});
        return updateDoc(ref, {
          lastMessage: (m.text || (m.file ? `Sent ${m.file.name}` : "Sent a photo")).slice(0, 120), lastSender: ctx.uid,
          updatedAt: serverTimestamp(), [`read.${ctx.uid}`]: serverTimestamp(),
        }).catch(fail);
      },
    });
    // Mark read whenever a new message arrives while open
    const onChange = () => { const cur = (state.dms || []).find((x) => x.id === id); if (cur && isUnread(cur, ctx.uid)) markRead(); pane.redrawChat?.(); };
    document.addEventListener("dms-changed", onChange);
    ctx.track(() => document.removeEventListener("dms-changed", onChange));
  })();
}

function newDM(ctx) {
  const inp = h("input", { placeholder: "Search by @handle or name", autocapitalize: "off" });
  const results = h("div", { class: "people-results" });
  let t;
  const search = async () => {
    const q = inp.value.trim().toLowerCase().replace(/^@/, "");
    let users = [];
    try {
      if (!q) {
        users = (await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(12)))).docs;
      } else {
        const [a, b] = await Promise.all([
          getDocs(query(collection(db, "users"), where("handle", ">=", q), where("handle", "<=", q + ""), limit(8))),
          getDocs(query(collection(db, "users"), where("nameLower", ">=", q), where("nameLower", "<=", q + ""), limit(8))),
        ]);
        const seen = new Set();
        users = [...a.docs, ...b.docs].filter((d) => !seen.has(d.id) && seen.add(d.id));
      }
    } catch (e) { fail(e); }
    users = users.map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.id !== ctx.uid);
    results.replaceChildren(...(users.length ? users.map((u) => h("button", { class: "person", onclick: () => { m.close(); openDM(u); } },
      avatar(u, 36), h("div", { class: "grow" }, h("b", {}, u.name), h("div", { class: "mono dim small" }, `@${u.handle} · ${metaLine(u)}`)))) : [h("p", { class: "dim small" }, "No one found.")]));
  };
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(search, 250); });
  const m = modal({ title: "New message", body: h("div", { class: "stack" }, inp, results) });
  search();
}
