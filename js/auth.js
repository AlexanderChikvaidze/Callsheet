// Sign in / sign up / verify email / onboarding screens.
import {
  auth, GoogleAuthProvider, signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, updateProfile, signOut,
} from "./fb.js";
import { h, icon, busy, friendlyError, toast } from "./ui.js";
import { SITE, ALLOWED_EMAIL_DOMAINS } from "./config.js";
import { profileForm, saveProfile } from "./people.js";

export function domainAllowed(email = "") {
  if (!ALLOWED_EMAIL_DOMAINS.length) return true;
  const d = email.split("@")[1]?.toLowerCase() || "";
  return ALLOWED_EMAIL_DOMAINS.some((x) => d === x || d.endsWith("." + x));
}

export function poweredBy(cls = "") {
  return h("a", { class: `powered ${cls}`, href: "https://treliazori.com", target: "_blank", rel: "noopener" }, "powered by ", h("b", {}, "TRELIAZORI"));
}

function poster() {
  return h("section", { class: "poster auth-poster" },
    h("div", { class: "poster-inner" },
      h("div", { class: "poster-brand" }, h("span", { class: "poster-logo" }, icon("slate")), h("span", {}, SITE.name.toUpperCase(), h("i", { class: "logo-dot" }, "."))),
      h("h1", { class: "wordmark" }, SITE.tagline),
      h("ul", { class: "poster-list" },
        h("li", {}, icon("slate"), h("span", {}, h("b", {}, "Find cast & crew. "), "Post your project, people apply for roles.")),
        h("li", {}, icon("servers"), h("span", {}, h("b", {}, "Chat with your team. "), "Every project gets its own group chat with channels.")),
        h("li", {}, icon("feed"), h("span", {}, h("b", {}, "Share your work. "), "Post stills, behind-the-scenes and finished pieces.")),
      ),
      poweredBy(),
    ),
  );
}

export function renderAuth(root) {
  let mode = "in";
  const err = h("div", { class: "form-err", role: "alert" });
  const name = h("input", { placeholder: "Full name", autocomplete: "name" });
  const email = h("input", { type: "email", placeholder: "you@email.com", autocomplete: "email" });
  const pass = h("input", { type: "password", placeholder: "Password", autocomplete: "current-password", minlength: 6 });
  const submit = h("button", { class: "btn primary block", type: "submit" }, "Sign in");
  const nameRow = h("label", { class: "field" }, h("span", { class: "field-label" }, "Name"), name);
  const tabIn = h("button", { type: "button", class: "tab on", onclick: () => setMode("in") }, "Sign in");
  const tabUp = h("button", { type: "button", class: "tab", onclick: () => setMode("up") }, "Create account");
  const forgot = h("button", { type: "button", class: "linkish", onclick: reset }, "Forgot password?");

  function setMode(m) {
    mode = m; err.textContent = "";
    tabIn.classList.toggle("on", m === "in"); tabUp.classList.toggle("on", m === "up");
    nameRow.hidden = m === "in"; forgot.hidden = m === "up";
    submit.textContent = m === "in" ? "Sign in" : "Create account";
    pass.autocomplete = m === "in" ? "current-password" : "new-password";
  }

  async function google() {
    err.textContent = "";
    try {
      const res = await signInWithPopup(auth, new GoogleAuthProvider());
      if (!domainAllowed(res.user.email)) {
        await res.user.delete().catch(() => signOut(auth));
        err.textContent = `Use your ${ALLOWED_EMAIL_DOMAINS.join(" / ")} email.`;
      }
    } catch (e) { err.textContent = friendlyError(e); }
  }

  async function onSubmit(e) {
    e.preventDefault();
    err.textContent = "";
    const em = email.value.trim();
    if (!domainAllowed(em)) { err.textContent = `Sign up with your ${ALLOWED_EMAIL_DOMAINS.join(" / ")} email.`; return; }
    busy(submit, true);
    try {
      if (mode === "in") await signInWithEmailAndPassword(auth, em, pass.value);
      else {
        if (!name.value.trim()) throw new Error("Add your name.");
        const { user } = await createUserWithEmailAndPassword(auth, em, pass.value);
        await updateProfile(user, { displayName: name.value.trim() });
        await sendEmailVerification(user);
      }
    } catch (e2) { err.textContent = friendlyError(e2); busy(submit, false); }
  }

  async function reset() {
    const em = email.value.trim();
    if (!em) { err.textContent = "Type your email above first."; return; }
    try { await sendPasswordResetEmail(auth, em); toast("Reset link sent. Check your inbox."); }
    catch (e) { err.textContent = friendlyError(e); }
  }

  const form = h("form", { class: "auth-form", onsubmit: onSubmit },
    h("div", { class: "tabs" }, tabIn, tabUp),
    h("button", { type: "button", class: "btn google block", onclick: google }, googleMark(), "Continue with Google"),
    h("div", { class: "or mono" }, h("span", {}, "or with email")),
    nameRow,
    h("label", { class: "field" }, h("span", { class: "field-label" }, "Email"), email),
    h("label", { class: "field" }, h("span", { class: "field-label" }, "Password"), pass),
    err, submit, forgot,
  );
  setMode("in");
  root.replaceChildren(h("div", { class: "auth" }, poster(), h("section", { class: "auth-side" }, form)));
}

function googleMark() {
  const s = h("span", { class: "g-mark", "aria-hidden": "true" });
  s.innerHTML = `<svg viewBox="0 0 48 48" width="18" height="18"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.9-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6C6.6 42.6 14.6 48 24 48z"/></svg>`;
  return s;
}

export function renderVerify(root, user) {
  const msg = h("p", { class: "muted" }, `We sent a link to ${user.email}. Click it, then come back here.`);
  const again = h("button", { class: "btn ghost", onclick: async () => {
    busy(again, true, "Sending…");
    try { await sendEmailVerification(user); toast("Sent again"); } catch (e) { toast(friendlyError(e), "err"); }
    busy(again, false);
  } }, "Resend email");
  root.replaceChildren(h("div", { class: "center-screen" }, h("div", { class: "card narrow" },
    h("div", { class: "card-pad" },
      h("h2", { class: "big" }, "Check your email"),
      msg,
      h("div", { class: "row gap" },
        h("button", { class: "btn primary", onclick: async () => { await user.reload(); if (auth.currentUser?.emailVerified) { await auth.currentUser.getIdToken(true); location.reload(); } else toast("Not verified yet", "err"); } }, "I verified it"),
        again,
        h("button", { class: "btn ghost", onclick: () => signOut(auth) }, icon("logout"), "Sign out"),
      ),
    ),
  )));
}

export function renderOnboarding(root, user) {
  const suggested = (user.email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20);
  const form = profileForm({ name: user.displayName || "", photo: user.photoURL || null, handle: suggested.length >= 3 ? suggested : "" });
  let actorForm = null;
  const card = h("div", { class: "card wide onboard" });
  root.replaceChildren(h("div", { class: "center-screen scroll" }, card));

  // saving the profile is what lets you into the app, so it happens last
  const finish = async (btn, err, withActor) => {
    err.textContent = "";
    busy(btn, true, "Saving…");
    try {
      if (withActor && actorForm && !actorForm.isEmpty()) await actorForm.save();
      await saveProfile(user.uid, form, null);   /* app.js picks up the new profile */
    } catch (e) { err.textContent = friendlyError(e); busy(btn, false); }
  };

  function stepProfile() {
    const err = h("div", { class: "form-err" });
    const go = h("button", { class: "btn primary", onclick: async () => {
      err.textContent = "";
      try { form.values(); } catch (e) { err.textContent = e.message; return; }
      if (form.isActor()) stepActor(); else finish(go, err, false);
    } });
    const label = () => go.replaceChildren(form.isActor() ? "Next: actor profile" : "Continue");
    form.onCraftsChange(label); label();
    card.replaceChildren(h("div", { class: "card-pad step-in" },
      h("div", { class: "steps", hidden: !form.isActor() }, h("i", { class: "on" }), h("i")),
      h("h2", { class: "big" }, "Set up your profile"),
      h("p", { class: "muted" }, "This is how other filmmakers find you for their projects."),
      form.el, err,
      h("div", { class: "row gap end" }, h("button", { class: "btn ghost", onclick: () => signOut(auth) }, "Sign out"), go)));
    form.onCraftsChange(() => { const st = card.querySelector(".steps"); if (st) st.hidden = !form.isActor(); });
  }

  async function stepActor() {
    if (!actorForm) {
      const { actorForm: make } = await import("./actor.js");
      actorForm = make(user.uid, {});
    }
    const err = h("div", { class: "form-err" });
    const done = h("button", { class: "btn primary", onclick: () => finish(done, err, true) }, "Finish");
    const skip = h("button", { class: "btn ghost", onclick: () => finish(skip, err, false) }, "Skip for now");
    card.replaceChildren(h("div", { class: "card-pad step-in" },
      h("div", { class: "steps" }, h("i", { class: "done" }), h("i", { class: "on" })),
      h("button", { class: "linkish back-step", onclick: stepProfile }, icon("back"), "Back"),
      h("h2", { class: "big" }, "Your actor profile"),
      h("p", { class: "muted" }, "Headshots and casting details. Directors see them on your profile and next to your self-tapes. You can change all of this later."),
      actorForm.el, err,
      h("div", { class: "row gap end" }, skip, done)));
    requestAnimationFrame(() => { card.scrollIntoView({ block: "start" }); card.closest(".scroll")?.scrollTo({ top: 0 }); window.scrollTo(0, 0); });
  }

  stepProfile();
}
