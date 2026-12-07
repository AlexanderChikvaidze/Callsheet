// Realtime chat pane shared by server channels and DMs.
import { onSnapshot, query, orderBy, limitToLast, addDoc, deleteDoc, doc, serverTimestamp, uploadFile } from "./fb.js";
import { h, icon, avatar, linkify, lightbox, timecode, dayKey, dayLabel, toDate, compressImage, pickFile, fail, confirmBox, authorOf, errorBox, empty, founderMark, posColor } from "./ui.js";
import { openProfileCard, isBlocked, refreshAvatars } from "./people.js";
import { uploadAttachment, deleteAttachment, fileCard, fmtSize, extOf, MAX_FILE } from "./files.js";

/**
 * @param host   element to fill
 * @param ctx    route ctx
 * @param opts   { col, head, placeholder, canPost, lockedBar, canModerate, onSent(msg), emptyTitle }
 */
export function mountChat(host, ctx, opts) {
  const { col, head, placeholder = "Message", canPost = true, lockedBar, canModerate = false, onSent, emptyTitle = "No messages yet",
    bubbles = false, seenAt = null, emptyEl = null, filesCol = null, roleOf = null } = opts;
  const removeMsg = (m) => deleteDoc(doc(col, m.id)).then(() => m.file && filesCol && deleteAttachment(m.file, filesCol)).catch(fail);
  const list = h("div", { class: `msgs ${bubbles ? "bubbles" : ""}` });
  let lastMsgs = [];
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
    const msgs = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })).filter((m) => !isBlocked(m.authorId));
    msgs.forEach((m) => { m.isNew = !first && !seenIds.has(m.id); seenIds.add(m.id); });
    lastMsgs = msgs;
    (bubbles ? drawBubbles : draw)(msgs);
    refreshAvatars(list);
    if (atBottom || first) requestAnimationFrame(toBottom);
    first = false;
  }, (e) => list.replaceChildren(errorBox(e))));

  // ── Instagram-style bubbles (DMs) ──
  const GROUP = 5 * 60 * 1000, GAP = 60 * 60 * 1000;
  const fmtTime = (ts) => {
    const d = toDate(ts), now = new Date();
    const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === now.toDateString()) return t;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday ${t}`;
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${t}`;
  };
  function drawBubbles(msgs) {
    if (!msgs.length) { list.replaceChildren(emptyEl || empty(emptyTitle, "")); return; }
    const out = [];
    msgs.forEach((m, i) => {
      const prev = msgs[i - 1], next = msgs[i + 1];
      const t = toDate(m.createdAt);
      if (!prev || t - toDate(prev.createdAt) > GAP) out.push(h("div", { class: "b-time" }, fmtTime(m.createdAt)));
      const firstOf = !prev || prev.authorId !== m.authorId || t - toDate(prev.createdAt) > GROUP;
      const lastOf = !next || next.authorId !== m.authorId || toDate(next.createdAt) - t > GROUP;
      out.push(bubble(m, firstOf, lastOf));
    });
    const lastMine = [...msgs].reverse().find((m) => m.authorId === ctx.uid);
    const seen = seenAt?.();
    if (lastMine && msgs.at(-1) === lastMine && seen && toDate(seen) >= toDate(lastMine.createdAt)) out.push(h("div", { class: "b-seen" }, "Seen"));
    list.replaceChildren(...out);
  }
  function bubble(m, firstOf, lastOf) {
    const mine = m.authorId === ctx.uid;
    const tap = (e) => { if (!e.target.closest("button,a")) e.currentTarget.classList.toggle("tools-on"); };
    const content = [];
    if (m.image) content.push(h("button", { class: "b-img plain", onclick: (e) => lightbox(e.currentTarget.querySelector("img")) },
      h("img", { src: m.image.url, width: m.image.w, height: m.image.h, alt: "", loading: "lazy", onload: () => atBottom && toBottom() })));
    if (m.file) content.push(fileCard(m.file, filesCol));
    if (m.text) content.push(h("div", { class: "bubble" }, linkify(m.text)));
    return h("div", { class: `b-row ${mine ? "mine" : "theirs"} ${firstOf ? "first" : ""} ${lastOf ? "last" : ""} ${m.isNew ? "msg-new" : ""}`, onclick: mine ? tap : null, title: fmtTime(m.createdAt) },
      !mine ? (lastOf ? h("button", { class: "b-av plain", onclick: () => openProfileCard(m.authorId) }, avatar({ ...m.author, id: m.authorId }, 28)) : h("span", { class: "b-av" })) : null,
      h("div", { class: "b-stack" }, content),
      mine ? h("button", { class: "b-unsend", onclick: async () => { if (await confirmBox("Unsend this message?", "Unsend")) removeMsg(m); } }, "Unsend") : null);
  }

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
      m.file ? fileCard(m.file, filesCol) : null,
    );
    const tools = (mine || canModerate)
      ? h("div", { class: "msg-tools" }, h("button", { class: "icon-btn sm", title: "Delete", onclick: async () => {
          if (await confirmBox("Delete this message?")) removeMsg(m);
        } }, icon("trash")))
      : null;
    const tap = (e) => { if (!e.target.closest("button,a")) e.currentTarget.classList.toggle("tools-on"); };
    if (cont) return h("div", { class: `msg cont ${m.isNew ? "msg-new" : ""}`, onclick: tools ? tap : null }, h("span", { class: "msg-gutter mono" }, timecode(m.createdAt)), body, tools);
    return h("div", { class: `msg ${m.isNew ? "msg-new" : ""}`, onclick: tools ? tap : null },
      h("button", { class: "msg-av", onclick: () => openProfileCard(m.authorId) }, avatar({ ...a, id: m.authorId }, 38)),
      h("div", { class: "msg-main" },
        h("div", { class: "msg-head" },
          h("button", { class: "msg-name", onclick: () => openProfileCard(m.authorId) }, a.name || "Someone", founderMark(m.authorId)),
          roleOf?.(m.authorId) ? h("span", { class: "pos-tag sm", style: { "--pos": posColor(roleOf(m.authorId)) } }, roleOf(m.authorId)) : null,
          h("span", { class: "msg-time mono" }, timecode(m.createdAt)),
        ),
        body,
      ),
      tools,
    );
  }

  // lets the DM view refresh "Seen" when the other person reads
  host.redrawChat = () => {
    lastMsgs.forEach((m) => { m.isNew = false; });
    (bubbles ? drawBubbles : draw)(lastMsgs);
    refreshAvatars(list);
  };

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
    const progress = h("div", { class: "comp-progress", hidden: true });
    const setFile = (f) => {
      if (f && !f.type.startsWith("image/") && f.size > MAX_FILE) { fail(new Error(`Files can be up to ${fmtSize(MAX_FILE)}. For bigger files, share a Google Drive or Dropbox link.`)); return; }
      file = f;
      prev.hidden = !f;
      const remove = h("button", { class: "icon-btn sm", onclick: () => setFile(null) }, icon("x"));
      prev.classList.toggle("is-file", !!f && !f.type.startsWith("image/"));
      prev.replaceChildren(...(!f ? [] : f.type.startsWith("image/")
        ? [h("img", { src: URL.createObjectURL(f) }), remove]
        : [h("span", { class: "fc-ext" }, extOf(f.name)), h("span", { class: "fc-text" }, h("b", {}, f.name), h("span", { class: "fc-sub" }, fmtSize(f.size))), remove]));
    };
    ta.addEventListener("paste", (e) => {
      const f = [...(e.clipboardData?.files || [])][0];
      if (f) { e.preventDefault(); setFile(f); }
    });
    let sending = false;
    async function send() {
      const text = ta.value.trim();
      if ((!text && !file) || sending) return;
      sending = true; sendBtn.disabled = true;
      const me = ctx.me;
      try {
        let image = null, att = null;
        if (file && file.type.startsWith("image/") && !/gif|svg/.test(file.type)) {
          const c = await compressImage(file, 1600);
          image = { url: await uploadFile(`chat/${me.id}/${Date.now()}.jpg`, c.blob), w: c.w, h: c.h };
        } else if (file) {
          progress.hidden = false; progress.textContent = `Uploading ${file.name}…`;
          att = await uploadAttachment(file, filesCol, me.id, (p) => { progress.textContent = `Uploading ${file.name}… ${Math.round(p * 100)}%`; });
          progress.hidden = true;
        }
        const msg = { authorId: me.id, author: authorOf(me), text, image, ...(att ? { file: att } : {}), createdAt: serverTimestamp() };
        ta.value = ""; grow(); setFile(null);
        atBottom = true;
        const sentRef = await addDoc(col, msg);
        onSent?.(msg, sentRef);
      } catch (e) { fail(e); progress.hidden = true; }
      sending = false; sendBtn.disabled = false; ta.focus();
    }
    // drag & drop a file onto the chat
    host.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); host.classList.add("drop-on"); } });
    host.addEventListener("dragleave", (e) => { if (!host.contains(e.relatedTarget)) host.classList.remove("drop-on"); });
    host.addEventListener("drop", (e) => { const f = e.dataTransfer?.files?.[0]; host.classList.remove("drop-on"); if (f) { e.preventDefault(); setFile(f); } });
    return h("div", { class: "composer-bar" }, progress, prev, h("div", { class: "comp-row" },
      h("button", { class: "icon-btn", title: filesCol ? "Attach a photo or file" : "Attach image", onclick: async () => { const f = await pickFile(filesCol ? "*/*" : "image/*"); if (f) setFile(f); } }, icon(filesCol ? "plus" : "image")),
      ta, sendBtn,
    ));
  }
}
