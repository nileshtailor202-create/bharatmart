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
  const options = {
    body: payload.notification?.body || payload.data?.body || "आपके BharatMart अकाउंट में नया अपडेट है।",
    icon: "./icons/bharatmart-icon.svg",
    badge: "./icons/bharatmart-icon.svg",
    data: { url: payload.data?.url || "./" }
  };
  self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => client.url.startsWith(self.location.origin));
    if (existing) return existing.focus().then(() => existing.navigate(target));
    return self.clients.openWindow(target);
  }));
});
