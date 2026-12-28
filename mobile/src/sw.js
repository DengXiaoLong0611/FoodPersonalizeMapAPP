const cache = "fanfan-shell-5";
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) =>
        c.addAll([
          "./",
          "./app.js",
          "./base-map.js",
          "./style.css",
          "./lib/leaflet.css",
          "./lib/leaflet.js",
          "./lib/images/marker-icon.png",
          "./lib/images/marker-icon-2x.png",
          "./lib/images/marker-shadow.png",
          "./domain.js",
          "./pin.png",
          "./app.webmanifest",
        ]),
      ),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.method === "GET" &&
    e.request.url.startsWith(self.registration.scope)
  )
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
