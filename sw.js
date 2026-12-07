// Service worker: makes the site installable as an app, and shows push notifications.
// "Network first": always loads the newest files when online (so updates show up right away),
// and only falls back to the saved copy when offline.
const CACHE = "project-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;   // leave Firebase, fonts etc. alone
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
  );
});

// ── Push notifications (sent by the Cloudflare Worker through Firebase Cloud Messaging) ──
self.addEventListener("push", (e) => {
  let d = {};
  try { const j = e.data ? e.data.json() : {}; d = j.data || j; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const link = sameSite(d.link) ? d.link : new URL("./", self.registration.scope).href;
  e.waitUntil((async () => {
    // If the site is open and on screen, the in-app badge already shows it — skip the banner
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (wins.some((w) => w.visibilityState === "visible" && w.focused)) return;
    await self.registration.showNotification(d.title || "PROJECT.", {
      body: d.body || "",
      icon: d.icon || "assets/icon-192.png",
      badge: "assets/icon-192.png",
      tag: d.tag || undefined,
      renotify: !!d.tag,
      data: { link },
    });
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = e.notification.data?.link || new URL("./", self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find((w) => w.url.startsWith(self.registration.scope));
    if (win) { await win.focus(); return win.navigate ? win.navigate(link).catch(() => win.postMessage({ open: link })) : win.postMessage({ open: link }); }
    return self.clients.openWindow(link);
  })());
});

function sameSite(u) { try { return new URL(u).origin === location.origin; } catch { return false; } }
