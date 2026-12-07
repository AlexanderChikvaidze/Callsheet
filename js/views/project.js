// One project listing: details, script, roles, applications.
import { parseVideo, videoThumb, cinema, providerName, VIDEO_HINT } from "../media.js";
import { loadActor, hasActorProfile, actorEditor, actorCard } from "../actor.js";
import { isAdmin, adminDelete } from "../admin.js";
import { projectCredits } from "../credits.js";
import {
  db, collection, doc, query, orderBy, onSnapshot, setDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove, serverTimestamp, getDoc,
} from "../fb.js";
import { h, icon, avatar, modal, field, select, busy, fail, toast, confirmBox, empty, errorBox, ago, authorOf, linkify, safeUrl, plural } from "../ui.js";
import { openProfileCard, notify, metaLine, refreshAvatars } from "../people.js";
import { openDM } from "./dms.js";
import { projectModal } from "./board.js";
import { navigate } from "../state.js";

export function renderProject(view, ctx, pid) {
  view.classList.add("pad-view", "project-view");
  const pRef = doc(db, "projects", pid);
  let p = null, myApp = null, apps = [];
  let appsUnsub = null;

  ctx.track(onSnapshot(pRef, (snap) => {
    if (!snap.exists()) { view.replaceChildren(empty("Listing not found", "It may have been taken down.", h("a", { class: "btn", href: "#/board" }, "Back to Call Board"))); return; }
    p = { id: snap.id, ...snap.data() };
    if (p.ownerId === ctx.uid && !appsUnsub) {
      appsUnsub = onSnapshot(query(collection(pRef, "applications"), orderBy("createdAt", "desc")), (s) => {
        apps = s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
        draw();
      }, (e) => console.warn(e));
      ctx.track(() => appsUnsub?.());
    }
    draw();
  }, (e) => view.replaceChildren(errorBox(e))));

  ctx.track(onSnapshot(doc(pRef, "applications", ctx.uid), (s) => {
    myApp = s.exists() ? { id: s.id, ...s.data() } : null;
    draw();
  }, () => {}));

  let creditsEl = null;
  function draw() {
    if (!p) return;
    if (!creditsEl) creditsEl = projectCredits(pid, ctx, { title: "Credits" });
    setTimeout(() => { if (creditsEl && !creditsEl.isConnected) view.append(creditsEl); });
    setTimeout(() => refreshAvatars(view));
    const owner = p.ownerId === ctx.uid;
    const openRoles = (p.roles || []).filter((r) => !r.filled);
    view.replaceChildren(
      h("a", { class: "back", href: "#/board" }, icon("back"), "All projects"),
      h("section", { class: `proj-hero ${p.cover ? "has-cover" : ""}` },
        p.cover ? h("img", { class: "proj-cover", src: p.cover, alt: "" }) : null,
        h("div", { class: "proj-hero-txt" },
          h("div", { class: "kicker" }, [p.type, p.campus, p.status === "closed" ? "Closed" : null].filter(Boolean).join(" · ")),
          h("h1", { class: "proj-title", style: "view-transition-name: proj-title" }, p.title),
          p.logline ? h("p", { class: "proj-log" }, p.logline) : null)),
      h("div", { class: "proj-meta" },
        p.shootDates ? h("span", {}, icon("calendar"), p.shootDates) : null,
        p.location ? h("span", {}, icon("pin"), p.location) : null,
        p.comp ? h("span", {}, icon("ticket"), p.comp) : null),
      h("div", { class: "proj-grid" },
        h("div", { class: "proj-main" },
          h("div", { class: "proj-owner" },
            h("button", { class: "plain row gap-s", onclick: () => openProfileCard(p.ownerId) }, avatar({ ...p.owner, id: p.ownerId }, 40),
              h("div", { class: "left" }, h("div", { class: "dim small" }, "Posted by"), h("b", {}, p.owner?.name))),
            h("div", { class: "grow" }),
            !owner ? h("button", { class: "btn ghost sm", onclick: async () => { const s = await getDoc(doc(db, "users", p.ownerId)); if (s.exists()) openDM({ id: s.id, ...s.data() }); } }, icon("chat"), "Message") : null,
            p.serverId && (owner || myApp?.status === "accepted") ? h("a", { class: "btn sm", href: `#/s/${p.serverId}` }, icon("servers"), "Project chat") : null),
          owner ? ownerBar() : isAdmin() ? h("div", { class: "owner-bar admin" }, h("span", { class: "small" }, "Admin"), h("div", { class: "grow" }),
            adminDelete("project", pRef, { after: () => navigate("/board") })) : null,
          myApp ? myAppBanner() : null,
          p.synopsis ? h("section", { class: "block" }, h("h2", { class: "sec-h" }, "Notes"), h("div", { class: "prose" }, linkify(p.synopsis))) : null,
          p.scriptUrl ? h("a", { class: "script-card", href: safeUrl(p.scriptUrl), target: "_blank", rel: "noopener" },
            h("div", { class: "script-page" }, h("b", {}, "FADE IN:"), h("i", {}), h("i", { class: "c" }), h("i", { class: "s" }), h("i", {})),
            h("div", { class: "grow" }, h("div", { class: "dim small" }, "Script"), h("b", { class: "b" }, p.scriptName || "script.pdf"), h("div", { class: "dim small" }, "Opens in a new tab")),
            icon("file")) : null,
          owner ? applicationsSection() : null,
        ),
        h("aside", { class: "proj-side" },
          h("h2", { class: "sec-h" }, "Roles", h("span", { class: "dim small" }, `${openRoles.length} open`)),
          (p.roles || []).length ? h("div", { class: "roles" }, p.roles.map((r, i) => roleRow(r, i, owner))) : h("p", { class: "dim small" }, "No roles listed."),
          !owner && p.status !== "closed" && openRoles.length && !myApp
            ? h("button", { class: "btn primary block", onclick: () => applyModal() }, "Apply to this project") : null),
      ),
    );
  }

  const cell = (k, v) => h("div", { class: "slate-cell" }, h("span", {}, k), h("b", {}, v));

  function roleRow(r, i, owner) {
    return h("div", { class: `role ${r.filled ? "filled" : ""}` },
      h("span", { class: `role-kind ${r.kind}` }, r.kind === "cast" ? "Cast" : "Crew"),
      h("div", { class: "grow" }, h("b", {}, r.title), r.notes ? h("div", { class: "dim small" }, r.notes) : null),
      owner
        ? h("button", { class: "btn ghost sm", onclick: () => {
            const roles = p.roles.map((x, j) => (j === i ? { ...x, filled: !x.filled } : x));
            updateDoc(pRef, { roles }).catch(fail);
          } }, r.filled ? "Reopen" : "Mark filled")
        : r.filled ? h("span", { class: "dim small" }, "Filled")
        : !myApp && p.status !== "closed" ? h("button", { class: "btn sm", onclick: () => applyModal(r.title) }, "Apply") : null);
  }

  function ownerBar() {
    return h("div", { class: "owner-bar" },
      h("span", { class: "small" }, "Your project"),
      h("div", { class: "grow" }),
      h("button", { class: "btn ghost sm", onclick: () => projectModal(ctx, p) }, icon("edit"), "Edit"),
      h("button", { class: "btn sm wrap-btn", onclick: async () => (await import("../credits.js")).wrapModal(ctx, p) }, icon("check"), p.wrapped ? "Edit credits" : "Wrap & credit"),
      h("button", { class: "btn ghost sm", onclick: () => updateDoc(pRef, { status: p.status === "closed" ? "open" : "closed" }).catch(fail) }, p.status === "closed" ? "Reopen" : "Close listing"),
      h("button", { class: "btn ghost sm danger-t", onclick: async () => {
        if (!(await confirmBox("Take this listing down? Applications go with it."))) return;
        try { await deleteDoc(pRef); toast("Listing removed"); navigate("/board"); } catch (e) { fail(e); }
      } }, icon("trash")));
  }

  function myAppBanner() {
    const s = myApp.status;
    const text = { pending: "Your application is in. The filmmaker will get back to you.", accepted: "You're on this project!", declined: "The filmmaker went another way on this one." }[s];
    return h("div", { class: `app-banner st-${s}` },
      h("div", { class: "grow" }, h("div", { class: "small b" }, `Applied for ${myApp.role || "a role"} · ${s}`), h("div", {}, text)),
      s === "pending" ? h("button", { class: "btn ghost sm", onclick: async () => {
        if (await confirmBox("Withdraw your application?", "Withdraw")) deleteDoc(doc(pRef, "applications", ctx.uid)).then(() => updateDoc(doc(db, "users", ctx.uid), { applied: arrayRemove(p.id) })).catch(fail);
      } }, "Withdraw") : null,
      s === "accepted" && p.serverId ? h("a", { class: "btn primary sm", href: `#/s/${p.serverId}` }, "Open project chat") : null);
  }

  function applicationsSection() {
    const counts = { pending: 0, accepted: 0, declined: 0 };
    apps.forEach((a) => counts[a.status]++);
    return h("section", { class: "block" },
      h("h2", { class: "sec-h" }, "Applications", h("span", { class: "dim small" }, `${counts.pending} new · ${counts.accepted} accepted`)),
      apps.length ? h("div", { class: "apps" }, apps.map(appRow)) : h("p", { class: "dim small" }, "No applications yet. Share the link to your listing."));
  }

  function appRow(a) {
    const link = safeUrl(a.link);
    return h("div", { class: `app st-${a.status}` },
      h("button", { class: "plain", onclick: () => openProfileCard(a.applicantId) }, avatar({ ...a.applicant, id: a.applicantId }, 44)),
      h("div", { class: "grow" },
        h("div", { class: "row gap-s wrap" }, h("b", {}, a.applicant?.name), h("span", { class: "tag" }, a.role), h("span", { class: "mono dim small" }, ago(a.createdAt))),
        h("div", { class: "mono dim small" }, metaLine(a.applicant || {})),
        a.message ? h("p", { class: "app-msg" }, a.message) : null,
        parseVideo(a.tape) ? h("div", { class: "app-tape" }, videoThumb(parseVideo(a.tape), { onPlay: () => watchTape(a), label: "Self-tape" })) : null,
        link ? h("a", { class: "tag-link", href: link, target: "_blank", rel: "noopener noreferrer" }, icon("link"), "Reel / portfolio") : null),
      h("div", { class: "app-actions" },
        a.status === "pending" ? [
          h("button", { class: "btn primary sm", onclick: () => decide(a, "accepted") }, icon("check"), "Accept"),
          h("button", { class: "btn ghost sm", onclick: () => decide(a, "declined") }, "Pass"),
        ] : h("span", { class: `small st-t-${a.status}` }, a.status[0].toUpperCase() + a.status.slice(1)),
        h("button", { class: "icon-btn sm", title: "Message", onclick: async () => { const s = await getDoc(doc(db, "users", a.applicantId)); if (s.exists()) openDM({ id: s.id, ...s.data() }); } }, icon("chat"))));
  }

  async function watchTape(a) {
    const v = parseVideo(a.tape);
    const [actor, us] = await Promise.all([loadActor(a.applicantId), getDoc(doc(db, "users", a.applicantId)).catch(() => null)]);
    const u = us?.exists() ? { id: us.id, ...us.data() } : { id: a.applicantId, ...(a.applicant || {}) };
    let c;
    const done = (status) => { c.close(); decide(a, status); };
    c = cinema(v, {
      title: `${u.name} — ${a.role}`, sub: a.message ? `“${a.message.slice(0, 140)}${a.message.length > 140 ? "…" : ""}”` : "",
      side: actorCard(u, actor),
      actions: a.status === "pending" ? [
        h("button", { class: "btn ghost", onclick: () => done("declined") }, "Pass"),
        h("button", { class: "btn primary", onclick: () => done("accepted") }, icon("check"), "Cast them"),
      ] : h("span", { class: `small st-t-${a.status}` }, a.status[0].toUpperCase() + a.status.slice(1)),
    });
  }

  async function decide(a, status) {
    try {
      await updateDoc(doc(pRef, "applications", a.id), { status, decidedAt: serverTimestamp() });
      if (status === "accepted" && p.serverId) await updateDoc(doc(db, "servers", p.serverId), { members: arrayUnion(a.applicantId), ...(a.role ? { [`roles.${a.applicantId}`]: String(a.role).slice(0, 30) } : {}) });
      notify(a.applicantId, { kind: status, projectId: p.id, projectTitle: p.title, serverId: status === "accepted" ? p.serverId || null : null });
      toast(status === "accepted" ? `${a.applicant?.name} is on the crew` : "Passed");
    } catch (e) { fail(e); }
  }

  function applyModal(roleTitle) {
    const open = (p.roles || []).filter((r) => !r.filled);
    const role = select(open.map((r) => [r.title, `${r.kind === "cast" ? "Cast" : "Crew"} — ${r.title}`]), roleTitle || open[0]?.title);
    const msg = h("textarea", { rows: 4, maxlength: 1000, placeholder: "Why you, relevant experience, availability for the dates…" });
    const link = h("input", { placeholder: "Reel, portfolio, headshot or IMDb link", value: ctx.me.links?.reel || "" });
    // self-tape (cast roles)
    const tape = h("input", { placeholder: "Paste your self-tape link" });
    const tapePrev = h("div", { class: "tape-prev" });
    const actorHint = h("div", { class: "tape-hint" });
    const isCast = () => (p.roles || []).find((r) => r.title === role.value)?.kind === "cast";
    const tapeField = field("Self-tape", h("div", { class: "stack-s" }, tape, tapePrev, actorHint), `${VIDEO_HINT} Directors watch it next to your headshots.`);
    const syncTape = () => {
      tapeField.hidden = !isCast();
      const v = parseVideo(tape.value);
      tapePrev.replaceChildren(...(v ? [videoThumb(v, { onPlay: () => cinema(v, { title: "Your self-tape" }), label: providerName(v) })]
        : tape.value.trim() ? [h("span", { class: "small danger-t" }, "That link won't play here. Use YouTube, Vimeo or Google Drive.")] : []));
    };
    tape.addEventListener("input", syncTape);
    role.addEventListener("change", syncTape);
    loadActor(ctx.uid).then((a) => {
      if (!hasActorProfile(a)) actorHint.replaceChildren(icon("user"), h("span", {}, "Add headshots to your actor profile so directors see them with your tape. "),
        h("button", { class: "linkish", onclick: () => actorEditor(ctx.me) }, "Set it up"));
    });
    const go = h("button", { class: "btn primary", onclick: async () => {
      if (isCast() && tape.value.trim() && !parseVideo(tape.value)) return toast("Use a YouTube, Vimeo or Google Drive link for your self-tape", "err");
      busy(go, true, "Sending…");
      try {
        const me = ctx.me;
        await setDoc(doc(pRef, "applications", me.id), {
          applicantId: me.id, applicant: authorOf(me), projectId: p.id, projectTitle: p.title, ownerId: p.ownerId,
          role: role.value, message: msg.value.trim(), link: link.value.trim(), status: "pending", createdAt: serverTimestamp(),
          ...(isCast() && parseVideo(tape.value) ? { tape: tape.value.trim() } : {}),
        });
        updateDoc(doc(db, "users", me.id), { applied: arrayUnion(p.id) }).catch(() => {});
        notify(p.ownerId, { kind: "application", projectId: p.id, projectTitle: p.title, role: role.value });
        m.close(); toast("Application sent");
      } catch (e) { fail(e); busy(go, false); }
    } }, "Send application");
    const m = modal({
      title: `Apply — ${p.title}`,
      body: h("div", { class: "stack" }, field("Role", role), tapeField, field("Message", msg), field("Link", link, "Your profile is attached automatically.")),
      actions: [h("button", { class: "btn ghost", onclick: () => m.close() }, "Cancel"), go],
    });
    syncTape();
  }
}
