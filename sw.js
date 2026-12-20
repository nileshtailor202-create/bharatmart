const CACHE_NAME = "bharatmart-v44";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([
      "./",
      "./index.html",
      "./admin-dashboard.html",
      "./seller-dashboard.html",
      "./delivery-dashboard.html",
      "./marketplace-enhancements.js",
      "./admin-delivery.js",
      "./seller-bulk-import.js",
      "./bharatmart-experience.js",
      "./bharatmart-dashboard-experience.js",
      "./bharatmart-dashboard.css",
      "./manifest.json",
      "./flipkart.css",
      "./assets/bharatmart-logo.svg",
      "./icons/bharatmart-icon.svg",
      "./assets/bharatmart-logo.svg",
      "./icons/bharatmart-upi-qr.png"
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
