const CACHE_NAME = "bharatmart-v101";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([
      "./",
      "./index.html",
      "./backend-config.js?v=1",
      "./backend-client.js?v=3",
      "./admin-dashboard.html",
      "./admin-operations.js?v=1",
      "./admin-delivery.js?v=3",
      "./admin-finance.js?v=1",
      "./admin-refunds.js?v=1",
      "./seller-dashboard.html",
      "./seller-orders.js?v=4",
      "./seller-returns.js?v=1",
      "./seller-finance.js?v=1",
      "./seller-operations.js?v=1",
      "./seller-bulk-import.js?v=1",
      "./delivery-dashboard.html",
      "./marketplace-enhancements.js?v=2",
      "./admin-delivery.js",
      "./seller-bulk-import.js",
      "./bharatmart-experience.js",
      "./bharatmart-dashboard-experience.js",
      "./bharatmart-dashboard.css?v=5",
      "./bharatmart-dashboard-mobile.js?v=1",
      "./manifest.json",
      "./flipkart.css",
      "./assets/bharatmart-logo.svg",
      "./icons/bharatmart-icon.svg",
      "./icons/bharatmart-upi-qr.png",
      "./icons/bharatmart-upi-qr.svg"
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
