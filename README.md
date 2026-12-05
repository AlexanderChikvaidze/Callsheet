# Callsheet

A chat + crew-up network for NYFA students. Plain HTML/CSS/JS (no build step), with Firebase for login, the database, realtime chat and uploads. Runs on GitHub Pages.

**What's in it**

- **Login:** Google, or email + password (email gets verified before you can get in)
- **Profiles:** unique @handle, program, campus, class year, crafts (DP, Gaffer, Actor…), bio, reel / IMDb / Instagram links. Posts show as a contact sheet.
- **Feed:** Instagram-style posts with photos, likes (or double-click the photo), comments
- **Call Board:** post a project with a script PDF, cover image, cast & crew roles, dates, location, pay. Students apply for a role with a message and reel link. You accept or pass, and anyone you accept gets added to the project server automatically.
- **Servers:** Discord-style servers with channels, image uploads, invite links/codes, public servers in Discover (anyone can read along, members can post), owner settings (channels, kick, reset invite, delete)
- **Messages:** 1-on-1 DMs with unread dots
- **Notifications:** applications, accept/pass, comments
- Works on phones (bottom nav, slide-out channel list)

---

## Setup (about 15 minutes)

### 1. Create the Firebase project
1. Go to <https://console.firebase.google.com>, then **Add project**. Name it `callsheet` or similar. Analytics is optional.
2. **Build → Authentication → Get started.** Enable **Google** and **Email/Password**.
3. **Build → Firestore Database → Create database.** Start in **production mode** and pick a location (`nam5` / us-east is fine for NYC).
4. **Storage is optional.** By default the app runs on the free Spark plan with no card: photos are compressed and saved in Firestore, and scripts are shared as Google Drive/Dropbox links. If you ever move to the Blaze plan, enable Storage and set `USE_STORAGE = true` in `js/config.js` to get full-size photos and PDF uploads.
5. **Project settings (gear) → General → Your apps → Web (`</>`).** Register an app (no hosting needed), then copy the `firebaseConfig` object.

### 2. Paste the config
Open `js/config.js` and replace the placeholder `firebaseConfig` with yours. That file is also where you set campuses, programs, crafts and project types. To restrict signups to school emails, set `ALLOWED_EMAIL_DOMAINS`.

The Firebase web config is safe to commit. It isn't a secret: the security rules are what protect your data.

### 3. Deploy the security rules + indexes
**Easiest (CLI):**
```bash
npm install -g firebase-tools
firebase login
firebase use --add            # pick your project
firebase deploy --only firestore
```
**Or by hand:** paste `firestore.rules` into Firestore → Rules, and (only if you use Storage) `storage.rules` into Storage → Rules. Then create the indexes from `firestore.indexes.json`. The simplest way is to use the app: when a query needs an index, the browser console prints a link that creates it in one click.

### 4. Put it on GitHub Pages
1. Create a repo and push this folder to it.
2. Repo **Settings → Pages → Source: Deploy from branch → `main` / root**.
3. In Firebase **Authentication → Settings → Authorized domains**, add `yourname.github.io` (and your custom domain, if you use one). Without this, Google sign-in fails with `auth/unauthorized-domain`.

To test locally, serve the folder over http (ES modules don't load from `file://`):
```bash
python3 -m http.server 8080      # then open http://localhost:8080
```

---

## How the data is laid out
```
users/{uid}                         profile
users/{uid}/notifications/{id}
handles/{handle}                    → { uid }   (keeps @handles unique)
posts/{id}                          likedBy[], commentCount
posts/{id}/comments/{id}
servers/{id}                        members[], ownerId, public, inviteCode, projectId
servers/{id}/channels/{id}/messages/{id}
invites/{code}                      → { serverId }
dms/{uidA_uidB}                     members, lastMessage, read{uid: time}
dms/{id}/messages/{id}
projects/{id}                       roles[], scriptUrl, cover, status, serverId
projects/{id}/applications/{uid}    status: pending | accepted | declined
```

## Files
```
index.html
css/style.css
js/config.js        ← your settings
js/fb.js            Firebase init (SDK version is set here)
js/app.js           shell, navigation rail, router, notifications
js/auth.js          sign in / verify / onboarding
js/people.js        profiles, profile card, notify()
js/chat.js          realtime chat pane (servers + DMs)
js/ui.js            element builder, icons, modals, helpers
js/views/*.js       feed, board, project, servers, server, dms, profile
```

## Ideas for next
- Report/block and an admin role for moderation
- Push notifications (Firebase Cloud Messaging)
- Voice channels or table reads (WebRTC)
- Reactions and replies in chat, typing indicators
- Gear-rental listings (a second board type)
