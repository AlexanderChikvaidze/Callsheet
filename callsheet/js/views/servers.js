// Servers hub: your servers, public servers, create, join by invite code.
import {
  db, collection, doc, getDoc, query, where, limit, onSnapshot, writeBatch, updateDoc, arrayUnion, serverTimestamp,
} from "../fb.js";
import { h, icon, colorFor, initials, modal, field, rid, busy, fail, toast, empty, errorBox, plural, toDate } from "../ui.js";
import { state, navigate } from "../state.js";
import { DEFAULT_CHANNELS, PROJECT_CHANNELS } from "../config.js";

export async function createServer({ name, description = "", isPublic = false, projectId = null }) {
  const me = state.profile;
  const sRef = doc(collection(db, "servers"));
  const code = rid(8);
  const b = writeBatch(db);
  b.set(sRef, {
    name: name.slice(0, 60), description: description.slice(0, 300), public: !!isPublic,
    ownerId: me.id, members: [me.id], inviteCode: code, projectId, createdAt: serverTimestamp(),
  });
  b.set(doc(db, "invites", code), { serverId: sRef.id, createdBy: me.id, createdAt: serverTimestamp() });
  (projectId ? PROJECT_CHANNELS : DEFAULT_CHANNELS).forEach((c, i) =>
    b.set(doc(collection(sRef, "channels")), { name: c, order: i, createdAt: serverTimestamp() }));
  await b.commit();
  return sRef.id;
}

export async function joinServer(serverId, code = null) {
  const uid = state.user.uid;
  const data = { members: arrayUnion(uid) };
  // Security rules check this matches the server's invite code (needed for private servers).
  if (code) data.joinCode = `${code}:${uid}`;
  await updateDoc(doc(db, "servers", serverId), data);
}

export async function joinByCode(raw) {
  const code = String(raw || "").trim().toLowerCase().replace(/.*\/join\//, "");
  if (!code) return navigate("/servers");
  try {
    const inv = await getDoc(doc(db, "invites", code));
    if (!inv.exists()) { toast("That invite code doesn't exist", "err"); return navigate("/servers"); }
    const sid = inv.data().serverId;
    await joinServer(sid, code);
    toast("You're in");
    navigate(`/s/${sid}`);
  } catch (e) { fail(e); navigate("/servers"); }
}

export function createServerModal() {
  const name = h("input", { maxlength: 60, placeholder: "Thesis crew, Gear swap, Sound nerds…" });
  const desc = h("textarea", { rows: 2, maxlength: 300, placeholder: "What's this server for?" });
  const pub = h("input", { type: "checkbox" });
  const go = h("button", { class: "btn primary", onclick: async () => {
    if (!name.value.trim()) return name.focus();
    busy(go, true, "Creating…");
    try {
      const id = await createServer({ name: name.value.trim(), description: desc.value.trim(), isPublic: pub.checked });
      m.close(); navigate(`/s/${id}`);
    } catch (e) { fail(e); busy(go, false); }
  } }, "Create server");
  const m = modal({
    title: "New server",
    body: h("div", { class: "stack" }, field("Name", name), field("Description", desc),
      h("label", { class: "check" }, pub, h("span", {}, h("b", {}, "Public"), " — anyone at school can find it in Discover and read along. Private servers are invite-only."))),
    actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go],
  });
}

export function joinModal() {
  const inp = h("input", { placeholder: "Invite code or link", autocapitalize: "off" });
  const go = h("button", { class: "btn primary", onclick: () => { m.close(); joinByCode(inp.value); } }, "Join");
  inp.addEventListener("keydown", (e) => e.key === "Enter" && go.click());
  const m = modal({ title: "Join a server", body: field("Invite", inp, "Ask a member for the invite from the server menu."), actions: [go] });
}

function serverCard(s, joined) {
  const n = s.members?.length || 0;
  return h("a", { class: "srv-card", href: `#/s/${s.id}` },
    h("div", { class: "srv-card-tile", style: { background: colorFor(s.id) } }, initials(s.name)),
    h("div", { class: "grow" },
      h("div", { class: "srv-card-name" }, s.name, s.projectId ? h("span", { class: "tag" }, "Project") : null),
      s.description ? h("p", { class: "dim small clamp2" }, s.description) : null,
      h("div", { class: "mono dim small" }, s.public ? icon("globe") : icon("lock"), plural(n, "member"))),
    !joined ? h("button", { class: "btn sm", onclick: async (e) => {
      e.preventDefault();
      try { await joinServer(s.id); navigate(`/s/${s.id}`); } catch (er) { fail(er); }
    } }, "Join") : null,
  );
}

export function renderServers(view, ctx) {
  view.classList.add("pad-view");
  const mine = h("div", { class: "srv-grid" });
  const pub = h("div", { class: "srv-grid" });
  view.append(
    h("header", { class: "view-head" },
      h("div", {}, h("h1", {}, "Servers"), h("p", { class: "sub" }, "Group chats with channels — for your crew, your class, or anything.")),
      h("div", { class: "row gap" },
        h("button", { class: "btn ghost", onclick: joinModal }, icon("ticket"), "Join with code"),
        h("button", { class: "btn primary", onclick: createServerModal }, icon("plus"), "New server"))),
    h("h2", { class: "sec-h" }, "Your servers"), mine,
    h("h2", { class: "sec-h" }, icon("compass"), "Discover"), pub,
  );
  let myIds = new Set();
  ctx.track(onSnapshot(query(collection(db, "servers"), where("members", "array-contains", ctx.uid)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => toDate(b.createdAt) - toDate(a.createdAt));
    myIds = new Set(list.map((s) => s.id));
    mine.replaceChildren(...(list.length ? list.map((s) => serverCard(s, true)) : [empty("No servers yet", "Create one for your crew, or post a project on the Call Board and it gets a server automatically.")]));
  }, (e) => mine.replaceChildren(errorBox(e))));
  ctx.track(onSnapshot(query(collection(db, "servers"), where("public", "==", true), limit(60)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.members?.length || 0) - (a.members?.length || 0));
    pub.replaceChildren(...(list.length ? list.map((s) => serverCard(s, s.members?.includes(ctx.uid))) : [empty("No public servers", "Make the first one: a lounge, gear swap, or study group.")]));
  }, (e) => pub.replaceChildren(errorBox(e))));
}
