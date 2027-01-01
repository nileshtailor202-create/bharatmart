(function (global) {
  "use strict";
  const routes = {
    checkout: { path: "/checkout", callable: "createCheckoutOrder" },
    notificationRegister: { path: "/notification-register" },
    notificationUnregister: { path: "/notification-unregister" },
    notifyPaymentVerified: { path: "/notify-payment-verified" },
    notifyRefundCompleted: { path: "/notify-refund-completed" },
    cancel: { path: "/cancel", callable: "cancelOrderAndRestoreStock" },
    createReview: { path: "/create-review" },
    sellerOrders: { path: "/seller-orders" },
    sellerOrderStatus: { path: "/seller-order-status" },
    sellerIndiaPostTracking: { path: "/seller-india-post-tracking" },
    adminOrderStatus: { path: "/admin-order-status" },
    adminMarkCodPaid: { path: "/admin-mark-cod-paid" },
    sellerFinance: { path: "/seller-finance" },
    adminFinance: { path: "/admin-finance" },
    adminSetCommission: { path: "/admin-set-commission" },
    adminMarkSettlementPaid: { path: "/admin-mark-settlement-paid" },
    deliveryOrders: { path: "/delivery-orders" },
    deliveryStatus: { path: "/delivery-status" },
    createReturnRequest: { path: "/create-return-request" },
    customerReturns: { path: "/customer-returns" },
    sellerReturns: { path: "/seller-returns" },
    sellerConfirmReturn: { path: "/seller-confirm-return" },
    sellerDecideReturn: { path: "/seller-decide-return" },
    adminRefunds: { path: "/admin-refunds" },
    adminRefundComplete: { path: "/admin-refund-complete" }
  };

  async function call(action, payload, functionsApi) {
    const route = routes[action];
    if (!route) throw new Error("यह सुरक्षित backend action उपलब्ध नहीं है।");

    let base = String(global.BHARATMART_API_BASE || "").trim();
    while (base.endsWith("/")) base = base.slice(0, -1);
    if (base) {
      const firebase = global.firebase;
      const user = firebase && typeof firebase.auth === "function"
        ? firebase.auth().currentUser
        : null;
      if (!user) throw new Error("पहले लॉगिन करें।");
      const token = await user.getIdToken();
      let response;
      try {
        response = await fetch(base + route.path, {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload || {})
        });
      } catch (error) {
        throw new Error("BharatMart सुरक्षित सर्वर से संपर्क नहीं हो पाया। इंटरनेट और backend URL जाँचें।");
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok === false) {
        throw new Error(result.error || "सुरक्षित server request पूरी नहीं हुई।");
      }
      return { data: result };
    }

    if (route.callable && functionsApi && typeof functionsApi.httpsCallable === "function") {
      return functionsApi.httpsCallable(route.callable)(payload || {});
    }
    throw new Error("Spark backend अभी configure नहीं हुआ है। Cloudflare Worker deploy करके backend-config.js में उसका URL डालें।");
  }

  global.bmTrustedCall = call;
})(window);
