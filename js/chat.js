// Realtime chat pane shared by server channels and DMs.
import { onSnapshot, query, orderBy, limitToLast, addDoc, deleteDoc, doc, serverTimestamp, uploadFile } from "./fb.js";
import { h, icon, avatar, linkify, lightbox, timecode, dayKey, dayLabel, toDate, compressImage, pickFile, fail, confirmBox, authorOf, errorBox, empty } from "./ui.js";
import { openProfileCard } from "./people.js";

/**
 * @param host   element to fill
 * @param ctx    route ctx
 * @param opts   { col, head, placeholder, canPost, lockedBar, canModerate, onSent(msg), emptyTitle }
 */
export function mountChat(host, ctx, opts) {
  const { col, head, placeholder = "Message", canPost = true, lockedBar, canModerate = false, onSent, emptyTitle = "No messages yet" } = opts;
  const list = h("div", { class: "msgs" });
  const scroller = h("div", { class: "msgs-scroll" }, list);
  let atBottom = true, first = true;
  const seenIds = new Set();
  scroller.addEventListener("scroll", () => {
    atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  });
  const toBottom = () => { scroller.scrollTop = scroller.scrollHeight; };

  host.classList.add("chat");
  host.replaceChildren(head || "", scroller, canPost ? composer() : lockedBar || "");

  ctx.track(onSnapshot(query(col, orderBy("createdAt"), limitToLast(200)), (snap) => {
    const msgs = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    msgs.forEach((m) => { m.isNew = !first && !seenIds.has(m.id); seenIds.add(m.id); });
    draw(msgs);
    if (atBottom || first) requestAnimationFrame(toBottom);
    first = false;
  }, (e) => list.replaceChildren(errorBox(e))));

  function draw(msgs) {
    if (!msgs.length) { list.replaceChildren(empty(emptyTitle, "Say something to get the take rolling.")); return; }
    const out = [];
    let prev = null;
    for (const m of msgs) {
      if (!prev || dayKey(prev.createdAt) !== dayKey(m.createdAt)) {
        out.push(h("div", { class: "day-rule mono" }, h("span", {}, dayLabel(m.createdAt))));
        prev = null;
      }
      const cont = prev && prev.authorId === m.authorId && toDate(m.createdAt) - toDate(prev.createdAt) < 5 * 60 * 1000;
      out.push(row(m, cont));
      prev = m;
    }
    list.replaceChildren(...out);
  }

  function row(m, cont) {
    const a = m.author || {};
    const mine = m.authorId === ctx.uid;
    const body = h("div", { class: "msg-body" },
      m.text ? h("div", { class: "msg-text" }, linkify(m.text)) : null,
      m.image ? h("button", { class: "msg-img plain", onclick: (e) => lightbox(e.currentTarget.querySelector("img")) },
        h("img", { src: m.image.url, width: m.image.w, height: m.image.h, loading: "lazy", alt: "", onload: () => atBottom && toBottom() })) : null,
    );
    const tools = (mine || canModerate)
      ? h("div", { class: "msg-tools" }, h("button", { class: "icon-btn sm", title: "Delete", onclick: async () => {
          if (await confirmBox("Delete this message?")) deleteDoc(doc(col, m.id)).catch(fail);
        } }, icon("trash")))
      : null;
    const tap = (e) => { if (!e.target.closest("button,a")) e.currentTarget.classList.toggle("tools-on"); };
    if (cont) return h("div", { class: `msg cont ${m.isNew ? "msg-new" : ""}`, onclick: tools ? tap : null }, h("span", { class: "msg-gutter mono" }, timecode(m.createdAt)), body, tools);
    return h("div", { class: `msg ${m.isNew ? "msg-new" : ""}`, onclick: tools ? tap : null },
      h("button", { class: "msg-av", onclick: () => openProfileCard(m.authorId) }, avatar({ ...a, id: m.authorId }, 38)),
      h("div", { class: "msg-main" },
        h("div", { class: "msg-head" },
          h("button", { class: "msg-name", onclick: () => openProfileCard(m.authorId) }, a.name || "Someone"),
          a.program ? h("span", { class: "msg-role mono" }, a.program) : null,
          h("span", { class: "msg-time mono" }, timecode(m.createdAt)),
        ),
        body,
      ),
      tools,
    );
  }

  function composer() {
    let file = null;
    const ta = h("textarea", { rows: 1, placeholder, maxlength: 4000 });
    const prev = h("div", { class: "comp-preview", hidden: true });
    const sendBtn = h("button", { class: "icon-btn send", title: "Send", onclick: send }, icon("send"));
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 180) + "px"; };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    const setFile = (f) => {
      file = f;
      prev.hidden = !f;
      prev.replaceChildren(...(f ? [h("img", { src: URL.createObjectURL(f) }), h("button", { class: "icon-btn sm", onclick: () => setFile(null) }, icon("x"))] : []));
    };
    ta.addEventListener("paste", (e) => {
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); setFile(f); }
    });
    let sending = false;
    async function send() {
      const text = ta.value.trim();
      if ((!text && !file) || sending) return;
      sending = true; sendBtn.disabled = true;
      const me = ctx.me;
      try {
        let image = null;
        if (file) {
          const c = await compressImage(file, 1600);
          image = { url: await uploadFile(`chat/${me.id}/${Date.now()}.jpg`, c.blob), w: c.w, h: c.h };
        }
        const msg = { authorId: me.id, author: authorOf(me), text, image, createdAt: serverTimestamp() };
        ta.value = ""; grow(); setFile(null);
        atBottom = true;
        await addDoc(col, msg);
        onSent?.(msg);
      } catch (e) { fail(e); }
      sending = false; sendBtn.disabled = false; ta.focus();
    }
    return h("div", { class: "composer-bar" }, prev, h("div", { class: "comp-row" },
      h("button", { class: "icon-btn", title: "Attach image", onclick: async () => { const f = await pickFile("image/*"); if (f) setFile(f); } }, icon("image")),
      ta, sendBtn,
    ));
  }
}
