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
      { src: "/icon-192.png?v=4", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png?v=4", sizes: "512x512", type: "image/png", purpose: "any" }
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
