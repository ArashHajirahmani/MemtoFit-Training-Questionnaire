self.addEventListener("install", function (event) {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

function slotId(value) {
  var id = String(value || "").trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : "";
}

function manifestFor(id) {
  return {
    name: "MemtoFit",
    short_name: "MemtoFit",
    id: "/?s=" + id,
    start_url: "/?s=" + id + "&app=1",
    scope: "/",
    display: "standalone",
    background_color: "#2C4A27",
    theme_color: "#2C4A27",
    icons: [
      { src: "/icon-192.png?v=7", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png?v=7", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ],
    related_applications: [{
      platform: "webapp",
      url: self.location.origin + "/manifest.webmanifest?s=" + id
    }]
  };
}

function manifestResponse(url) {
  var id = slotId(url.searchParams.get("s"));
  if (!id) return Promise.resolve(new Response("", { status: 404 }));
  return Promise.resolve(new Response(JSON.stringify(manifestFor(id)), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "no-store"
    }
  }));
}

self.addEventListener("fetch", function (event) {
  var url = new URL(event.request.url);
  if (url.pathname !== "/manifest.webmanifest") return;
  event.respondWith(manifestResponse(url));
});

// Push: a new trainer voice note or a program change (student-push edge function, docs/trainer-voice-plan.md §4).
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil(self.registration.showNotification(String(data.title || "MemtoFit"), {
    body: String(data.body || ""),
    icon: "/icon-192.png?v=7",
    tag: String(data.tag || "memtofit"),
    renotify: true,
    data: { url: String(data.url || "/") }
  }));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var raw = (event.notification.data && event.notification.data.url) || "/";
  var url = new URL(raw, self.location.origin);
  if (url.origin !== self.location.origin) url = new URL("/", self.location.origin);
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    var open = list.filter(function (c) { return new URL(c.url).origin === self.location.origin; })[0];
    if (open && typeof open.navigate === "function") {
      return open.navigate(url.href).then(function (c) { return (c || open).focus(); })
        .catch(function () { return self.clients.openWindow(url.href); });
    }
    return self.clients.openWindow(url.href);
  }));
});
