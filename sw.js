const CACHE_NAME = "bharatmart-v21";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([
      "./",
      "./index.html",
      "./admin-dashboard.html",
      "./seller-dashboard.html",\n      "./delivery-dashboard.html",\n      "./marketplace-enhancements.js",\n      "./admin-delivery.js",\n      "./seller-bulk-import.js",
      "./manifest.json",
      "./flipkart.css",
      "./assets/bharatmart-logo.svg",
      "./icons/bharatmart-icon.svg"
    ]))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
