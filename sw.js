importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
firebase.initializeApp({
  apiKey: "AIzaSyA4qAhS3ag3CpsPJrwnMxpCSuPtQ-5cBbk",
  authDomain: "bharatmart-26a2f.firebaseapp.com",
  projectId: "bharatmart-26a2f",
  storageBucket: "bharatmart-26a2f.firebasestorage.app",
  messagingSenderId: "858559088379",
  appId: "1:858559088379:web:66ee91a3b6a2f97659d25e"
});
const messaging = firebase.messaging();
messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || "BharatMart";
  self.registration.showNotification(title, {
    body: payload.notification?.body || payload.data?.body || "आपके BharatMart अकाउंट में नया अपडेट है।",
    icon: "./icons/bharatmart-icon.svg",
    badge: "./icons/bharatmart-icon.svg",
    data: { url: payload.data?.url || "./" }
  });
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) return existing.focus().then(() => existing.navigate(target));
    return self.clients.openWindow(target);
  }));
});

const CACHE_NAME = "bharatmart-v107";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([
      "./",
      "./index.html",
      "./backend-config.js?v=1",
      "./backend-client.js?v=4",
      "./admin-dashboard.html",
      "./admin-operations.js?v=1",
      "./admin-delivery.js?v=3",
      "./admin-finance.js?v=1",
      "./admin-refunds.js?v=2",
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
