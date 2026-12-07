// A single server: channel list, chat, member list, settings.
import {
  db, collection, doc, query, orderBy, onSnapshot, addDoc, updateDoc, deleteDoc, writeBatch, getDocs,
  arrayRemove, serverTimestamp, deleteField, getDoc,
} from "../fb.js";
import { h, icon, avatar, modal, field, busy, fail, toast, confirmBox, empty, colorFor, initials, rid, plural, chips, founderMark, posTag, posColor } from "../ui.js";
import { mountChat } from "../chat.js";
import { getUser, openProfileCard, refreshAvatars } from "../people.js";
import { joinServer } from "./servers.js";
import { navigate } from "../state.js";
import { SITE, CRAFTS, FOUNDERS } from "../config.js";

export function renderServer(view, ctx, sid, cid) {
  view.classList.add("server-view");
  const side = h("aside", { class: "chan-side" });
  const pane = h("section", { class: "chat-pane" });
  const members = h("aside", { class: "member-side" });
  view.append(side, pane, members, h("div", { class: "drawer-scrim", onclick: () => view.classList.remove("show-chans") }));

  let server = null, channels = [], chatMountedFor = null, chatHostEl = null, rolesKey = "";

  ctx.track(onSnapshot(doc(db, "servers", sid), (snap) => {
    if (!snap.exists()) { view.replaceChildren(empty("Server not found", "It may have been deleted.", h("a", { class: "btn", href: "#/servers" }, "Back to servers"))); return; }
    const prevMember = server ? isMember() : null;
    server = { id: snap.id, ...snap.data() };
    const rk = JSON.stringify(server.roles || {});
    if (rk !== rolesKey) { rolesKey = rk; chatHostEl?.redrawChat?.(); }
    drawSide(); drawMembers();
    if (prevMember !== null && prevMember !== isMember()) chatMountedFor = null;
    mountChannel();
  }, () => {
    view.replaceChildren(empty("You're not in this server", "It's private. Ask a member for an invite code.", h("a", { class: "btn", href: "#/servers" }, "Back to servers")));
  }));

  ctx.track(onSnapshot(query(collection(db, "servers", sid, "channels"), orderBy("order")), (snap) => {
    channels = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!channels.length) { drawSide(); pane.replaceChildren(empty("No channels", isOwner() ? "Add one from the server menu." : "")); return; }
    if (!cid || !channels.some((c) => c.id === cid)) {
      cid = channels[0].id;
      history.replaceState(null, "", `#/s/${sid}/${cid}`);
    }
    drawSide();
    mountChannel();
  }, () => {}));

  const isMember = () => server?.members?.includes(ctx.uid);
  const isOwner = () => server?.ownerId === ctx.uid;
  const roleOf = (uid) => server?.roles?.[uid] || "";

  function mountChannel() {
    if (!server || !cid || chatMountedFor === cid) return;
    const ch = channels.find((c) => c.id === cid);
    if (!ch) return; // wait until the channel list has loaded
    chatMountedFor = cid;
    const head = h("header", { class: "chat-head" },
      h("button", { class: "icon-btn only-mobile", onclick: () => view.classList.toggle("show-chans") }, icon("menu")),
      icon("hash", "dim"), h("h2", {}, ch?.name || ""),
      ch?.topic ? h("span", { class: "dim small clamp1" }, ch.topic) : null,
      h("div", { class: "grow" }),
      h("button", { class: "icon-btn hide-mobile", title: "Members", onclick: (e) => { view.classList.toggle("show-members"); e.currentTarget.classList.toggle("on"); } }, icon("users")),
      h("button", { class: "icon-btn only-mobile", title: "Server menu", onclick: serverMenu }, icon("dots")));
    const lockedBar = h("div", { class: "locked-bar" },
      h("span", {}, "You're reading along. Join to post."),
      h("button", { class: "btn primary sm", onclick: () => joinServer(sid).catch(fail) }, "Join server"));
    const chatOpts = {
      col: collection(db, "servers", sid, "channels", cid, "messages"),
      filesCol: collection(db, "servers", sid, "channels", cid, "files"),
      placeholder: `Message #${ch?.name || ""}`, canPost: isMember(), lockedBar, canModerate: isOwner() || FOUNDERS.includes(ctx.uid),
      emptyTitle: `Welcome to #${ch?.name || ""}`, roleOf,
    };
    if (ch?.name !== "scheduling") { chatHostEl = pane; mountChat(pane, ctx, { ...chatOpts, head }); return; }

    // #scheduling: a Movie Magic-style stripboard, with the channel chat in a second tab
    const body = h("div", { class: "pane-body" });
    const tabs = chips(["Schedule", "Call sheets", "Chat"], ["Schedule"], { single: true, segmented: true });
    tabs.el.classList.add("pane-tabs");
    head.insertBefore(tabs.el, head.querySelector(".grow"));
    pane.classList.remove("chat");
    pane.replaceChildren(head, body);
    let chatHost = null, sbHost = null, csHost = null;
    const show = async (which) => {
      [chatHost, sbHost, csHost].forEach((x) => { if (x) x.hidden = true; });
      if (which === "Chat") {
        if (!chatHost) { chatHost = h("div", { class: "pane-chat" }); body.append(chatHost); chatHostEl = chatHost; mountChat(chatHost, ctx, chatOpts); }
        chatHost.hidden = false;
      } else if (which === "Call sheets") {
        if (!csHost) {
          csHost = h("div", { class: "pane-cs" }); body.append(csHost);
          let editors = [];
          try { editors = (await getDoc(doc(db, "servers", sid, "schedule", "main"))).data()?.editors || []; } catch {}
          (await import("./tool-callsheet.js")).mountServerCallsheets(csHost, ctx, { sid, canSend: () => isOwner() || editors.includes(ctx.uid) });
        }
        csHost.hidden = false;
      } else {
        if (!sbHost) { sbHost = h("div", { class: "pane-sb" }); body.append(sbHost); (await import("./schedule.js")).mountSchedule(sbHost, ctx, { sid, server: () => server }); }
        sbHost.hidden = false;
      }
    };
    tabs.el.addEventListener("change", () => show(tabs.value()[0]));
    show("Schedule");
  }

  function drawSide() {
    if (!server) return;
    side.replaceChildren(
      h("header", { class: "chan-head" },
        h("div", { class: "grow" },
          h("div", { class: "chan-server" }, server.name),
          h("div", { class: "mono dim small" }, server.public ? "Public" : "Private", " · ", plural(server.members?.length || 0, "member"))),
        h("button", { class: "icon-btn", title: "Server menu", onclick: serverMenu }, icon("dots"))),
      server.projectId ? h("a", { class: "chan-project", href: `#/board/${server.projectId}` }, icon("slate"), "View project page") : null,
      h("div", { class: "chan-label" }, "Channels",
        isOwner() ? h("button", { class: "icon-btn sm", title: "Add channel", onclick: addChannel }, icon("plus")) : null),
      h("nav", { class: "chan-list" }, channels.map((c) => h("a", {
        class: `chan ${c.id === cid ? "on" : ""}`, href: `#/s/${sid}/${c.id}`, onclick: () => view.classList.remove("show-chans"),
      }, icon("hash"), h("span", {}, c.name)))),
      h("div", { class: "grow" }),
      isMember() ? h("button", { class: "chan-invite", onclick: inviteModal }, icon("users"), "Invite people") : null,
    );
  }

  // owner first, then people with a position (grouped by department), then everyone else
  async function sortedMembers() {
    const ids = server?.members || [];
    const users = (await Promise.all(ids.map((id) => getUser(id)))).filter(Boolean);
    const rank = (u) => (u.id === server.ownerId ? 0 : roleOf(u.id) ? 1 : 2);
    return users.sort((a, b) => rank(a) - rank(b)
      || posColor(roleOf(a.id)).localeCompare(posColor(roleOf(b.id)))
      || roleOf(a.id).localeCompare(roleOf(b.id))
      || (a.name || "").localeCompare(b.name || ""));
  }

  function memberRow(u, onOpen) {
    const role = roleOf(u.id);
    return h("div", { class: "member", role: "button", tabindex: 0, onclick: (e) => { if (!e.target.closest(".member-edit")) onOpen(u); } },
      avatar(u, 34),
      h("div", { class: "grow", style: { minWidth: 0 } },
        h("div", { class: "member-name" }, h("span", { class: "clamp1" }, u.name), founderMark(u.id), u.id === server.ownerId ? icon("crown", "amber") : null),
        h("div", { class: "member-sub" }, role ? posTag(role)
          : h("span", { class: "mono dim small clamp1" }, (u.crafts || []).slice(0, 2).join(" · ") || ""))),
      isOwner() ? h("button", { class: "icon-btn sm member-edit", title: role ? "Change position" : "Give position", onclick: () => positionModal(u) }, icon("sliders")) : null);
  }

  async function drawMembers() {
    const users = await sortedMembers();
    if (!ctx.alive() || !server) return;
    const crew = users.filter((u) => u.id === server.ownerId || roleOf(u.id));
    const rest = users.filter((u) => !(u.id === server.ownerId || roleOf(u.id)));
    const open = (u) => openProfileCard(u.id);
    members.replaceChildren(...[
      crew.length ? h("div", { class: "member-group" }, `Crew — ${crew.length}`) : null,
      ...crew.map((u) => memberRow(u, open)),
      rest.length ? h("div", { class: "member-group" }, `Members — ${rest.length}`) : null,
      ...rest.map((u) => memberRow(u, open)),
    ].filter(Boolean));
    refreshAvatars?.(members);
  }

  // everyone can see who is who; the owner can set positions from here (this is the phone way in)
  async function membersModal() {
    const list = h("div", { class: "member-modal-list" }, h("div", { class: "dim small" }, "Loading…"));
    const m = modal({ title: `Members — ${server.members?.length || 0}`, body: h("div", { class: "stack" },
      ...[isOwner() ? h("p", { class: "muted small" }, "Give people positions so everyone knows who is who.") : null, list].filter(Boolean)) });
    const draw = async () => {
      const users = await sortedMembers();
      list.replaceChildren(...users.map((u) => memberRow(u, (x) => { m.close(); openProfileCard(x.id); })));
      refreshAvatars?.(list);
    };
    list.redraw = draw;
    openMembersList = list;
    draw();
  }
  let openMembersList = null;

  function positionModal(u) {
    const current = roleOf(u.id);
    const input = h("input", { value: current, maxlength: 30, placeholder: "e.g. 1st AD, Lead Actor, Boom Op" });
    const preview = h("div", { class: "pos-preview" });
    const presets = h("div", { class: "pos-presets" });
    const drawPresets = () => presets.replaceChildren(...CRAFTS.map((c) => h("button", {
      type: "button", class: `pos-tag ${input.value.trim().toLowerCase() === c.toLowerCase() ? "on" : ""}`, style: { "--pos": posColor(c) },
      onclick: () => { input.value = c; sync(); },
    }, c)));
    const sync = () => { preview.replaceChildren(h("span", { class: "dim small" }, "Shows as"), posTag(input.value.trim(), false) || h("span", { class: "dim small" }, "no position")); drawPresets(); };
    input.addEventListener("input", sync);
    sync();
    const write = async (val) => {
      await updateDoc(doc(db, "servers", sid), { [`roles.${u.id}`]: val ? val : deleteField() });
      m.close(); toast(val ? `${u.name} is now ${val}` : "Position removed");
      setTimeout(() => openMembersList?.isConnected && openMembersList.redraw(), 50);
    };
    const save = h("button", { class: "btn primary", onclick: async () => {
      busy(save, true);
      try { await write(input.value.trim().replace(/\s+/g, " ")); } catch (e) { fail(e); busy(save, false); }
    } }, "Save");
    const m = modal({
      title: "Position", cls: "pos-modal",
      body: h("div", { class: "stack" },
        h("div", { class: "pos-who" }, avatar(u, 44), h("div", {}, h("b", {}, u.name), h("div", { class: "dim small" }, server.name))),
        field("Position", input), presets, preview),
      actions: [
        current ? h("button", { class: "btn ghost", onclick: () => write("").catch(fail) }, "Remove") : h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"),
        save],
    });
    setTimeout(() => input.focus(), 60);
  }

  function serverMenu() {
    const items = [
      ["users", "Members", membersModal],
      isMember() && ["link", "Invite people", inviteModal],
      isOwner() && ["sliders", "Server settings", settingsModal],
      isOwner() && ["hash", "Add channel", addChannel],
      isMember() && !isOwner() && ["door", "Leave server", leave],
      !isMember() && ["plus", "Join server", () => joinServer(sid).catch(fail)],
    ].filter(Boolean);
    const m = modal({ title: server.name, body: h("div", { class: "menu" }, items.map(([ic, l, fn]) => h("button", { class: "menu-item", onclick: () => { m.close(); fn(); } }, icon(ic), l))) });
  }

  function inviteModal() {
    const link = `${location.origin}${location.pathname}#/join/${server.inviteCode}`;
    modal({
      title: "Invite people",
      body: h("div", { class: "stack" },
        h("p", { class: "muted" }, `Send this link or code. Anyone signed in to ${SITE.name} can use it to join.`),
        h("div", { class: "invite-code mono" }, server.inviteCode),
        h("div", { class: "copy-row" }, h("input", { value: link, readonly: true }),
          h("button", { class: "btn primary", onclick: () => navigator.clipboard.writeText(link).then(() => toast("Link copied")) }, icon("link"), "Copy"))),
    });
  }

  function addChannel() {
    const name = h("input", { placeholder: "new-channel", maxlength: 30 });
    name.addEventListener("input", () => { name.value = name.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-_]/g, ""); });
    const topic = h("input", { placeholder: "Optional topic", maxlength: 120 });
    const go = h("button", { class: "btn primary", onclick: async () => {
      if (!name.value) return name.focus();
      busy(go, true);
      try {
        await addDoc(collection(db, "servers", sid, "channels"), { name: name.value, topic: topic.value.trim(), order: channels.length, createdAt: serverTimestamp() });
        m.close();
      } catch (e) { fail(e); busy(go, false); }
    } }, "Create");
    const m = modal({ title: "Add channel", body: h("div", { class: "stack" }, field("Name", h("div", { class: "prefix" }, h("span", {}, "#"), name)), field("Topic", topic)), actions: [go] });
  }

  function settingsModal() {
    const name = h("input", { value: server.name, maxlength: 60 });
    const desc = h("textarea", { rows: 2, maxlength: 300 }, server.description || "");
    const pub = h("input", { type: "checkbox", checked: !!server.public });
    const chanList = h("div", { class: "set-list" }, channels.map((c) => h("div", { class: "set-row" }, icon("hash", "dim"), h("span", { class: "grow" }, c.name),
      h("button", { class: "icon-btn sm", title: "Delete channel", onclick: async (e) => {
        if (!(await confirmBox(`Delete #${c.name}? Messages in it will be gone.`))) return;
        await deleteDoc(doc(db, "servers", sid, "channels", c.id)).catch(fail);
        e.target.closest(".set-row")?.remove();
      } }, icon("trash")))));
    const memberList = h("div", { class: "set-list" });
    Promise.all((server.members || []).map(getUser)).then((us) => memberList.replaceChildren(...us.filter(Boolean).map((u) =>
      h("div", { class: "set-row" }, avatar(u, 26), h("span", { class: "grow" }, u.name), posTag(roleOf(u.id)),
        h("button", { class: "btn ghost sm", onclick: () => { m.close(); positionModal(u); } }, roleOf(u.id) ? "Change" : "Position"),
        u.id !== server.ownerId ? h("button", { class: "btn ghost sm", onclick: async (e) => {
          if (!(await confirmBox(`Remove ${u.name} from the server?`, "Remove"))) return;
          await updateDoc(doc(db, "servers", sid), { members: arrayRemove(u.id), [`roles.${u.id}`]: deleteField() }).catch(fail);
          e.target.closest(".set-row")?.remove();
        } }, "Remove") : h("span", { class: "dim small" }, "Owner")))));
    const save = h("button", { class: "btn primary", onclick: async () => {
      busy(save, true);
      try { await updateDoc(doc(db, "servers", sid), { name: name.value.trim() || server.name, description: desc.value.trim(), public: pub.checked }); m.close(); toast("Saved"); }
      catch (e) { fail(e); busy(save, false); }
    } }, "Save");
    const m = modal({
      title: "Server settings", cls: "wide",
      body: h("div", { class: "stack" },
        field("Name", name), field("Description", desc),
        h("label", { class: "check" }, pub, h("span", {}, h("b", {}, "Public"), " — listed in Discover, readable by anyone signed in.")),
        h("button", { class: "btn ghost sm", onclick: newInvite }, icon("link"), "Reset invite code"),
        h("h3", { class: "sec-h sm" }, "Channels"), chanList,
        h("h3", { class: "sec-h sm" }, "Members"), memberList,
        h("h3", { class: "sec-h sm danger-t" }, "Danger zone"),
        h("button", { class: "btn danger", onclick: destroy }, icon("trash"), "Delete server")),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Close"), save],
    });
    async function newInvite() {
      const code = rid(8);
      const b = writeBatch(db);
      b.delete(doc(db, "invites", server.inviteCode));
      b.set(doc(db, "invites", code), { serverId: sid, createdBy: ctx.uid, createdAt: serverTimestamp() });
      b.update(doc(db, "servers", sid), { inviteCode: code });
      await b.commit().then(() => toast("New invite code: " + code)).catch(fail);
    }
    async function destroy() {
      if (!(await confirmBox(`Delete “${server.name}” for everyone? This can't be undone.`, "Delete server"))) return;
      try {
        const b = writeBatch(db);
        (await getDocs(collection(db, "servers", sid, "channels"))).forEach((d) => b.delete(d.ref));
        b.delete(doc(db, "invites", server.inviteCode));
        b.delete(doc(db, "servers", sid));
        await b.commit();
        m.close(); navigate("/servers"); toast("Server deleted");
      } catch (e) { fail(e); }
    }
  }

  async function leave() {
    if (!(await confirmBox(`Leave ${server.name}?`, "Leave"))) return;
    try { await updateDoc(doc(db, "servers", sid), { members: arrayRemove(ctx.uid) }); navigate("/servers"); }
    catch (e) { fail(e); }
  }
}
