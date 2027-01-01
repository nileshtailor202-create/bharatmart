import assert from "node:assert/strict";
import worker, { canExposeFulfilmentDetails, sellerStatusTransitionAllowed, isVerifiedDeliveredPurchase, isEligibleReturnOrder, calculateReturnRefundCap } from "../src/index.js";
import fs from "node:fs";

const workerSource = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

assert.equal(canExposeFulfilmentDetails({ status: "रद्द", paymentMethod: "COD" }), false,
  "cancelled COD orders must not expose fulfilment PII");
assert.equal(canExposeFulfilmentDetails({ status: "नया", paymentMethod: "COD" }), true,
  "active COD orders may expose fulfilment PII");
assert.equal(canExposeFulfilmentDetails({ status: "नया", paymentMethod: "UPI", paymentStatus: "Verification Pending" }), false,
  "unverified online orders must not expose fulfilment PII");
assert.equal(canExposeFulfilmentDetails({ status: "नया", paymentMethod: "UPI", paymentStatus: "Verified" }), true,
  "verified online orders may expose fulfilment PII");
assert.equal(sellerStatusTransitionAllowed("नया", "तैयारी में"), true,
  "Seller status may move forward");
assert.equal(sellerStatusTransitionAllowed("भेज दिया", "तैयारी में"), false,
  "Seller status must not move backwards");
assert.equal(sellerStatusTransitionAllowed("तैयारी में", "डिलीवर"), false,
  "Seller may not self-confirm final delivery");
assert.equal(sellerStatusTransitionAllowed("तैयारी में", "तैयारी में"), true,
  "re-saving the current Seller stage is harmless");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-1" }]
}, "buyer-1", "prod-1"), true, "verified delivered UPI orders may review purchased products");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "COD - Paid",
  items: [{ productId: "prod-1" }]
}, "buyer-1", "prod-1"), true, "paid COD orders may review purchased products");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "COD - Due",
  items: [{ productId: "prod-1" }]
}, "buyer-1", "prod-1"), false, "unpaid COD orders may not review");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-1", status: "रद्द", paymentStatus: "Verified",
  items: [{ productId: "prod-1" }]
}, "buyer-1", "prod-1"), false, "cancelled orders may not review");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-2", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-1" }]
}, "buyer-1", "prod-1"), false, "a different buyer may not review this purchase");
assert.equal(isVerifiedDeliveredPurchase({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-2" }]
}, "buyer-1", "prod-1"), false, "buyers may review only products in their order");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-1", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), true, "verified delivered UPI items may request a return");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "COD - Paid",
  items: [{ productId: "prod-1", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), true, "paid COD items may request a return");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "COD - Due",
  items: [{ productId: "prod-1", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), false, "unpaid COD orders may not request a refund");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "भेज दिया", paymentStatus: "Verified",
  items: [{ productId: "prod-1", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), false, "returns require delivered orders");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-2", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-1", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), false, "customers may return only their own orders");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-2", sellerId: "seller-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), false, "customers may return only ordered products");
assert.equal(isEligibleReturnOrder({
  userId: "buyer-1", status: "डिलीवर", paymentStatus: "Verified",
  items: [{ productId: "prod-1", price: 120, quantity: 1 }]
}, "buyer-1", "prod-1"), false, "a returned item must be mapped to an approved seller");
assert.equal(calculateReturnRefundCap({ subtotal: 500 }, { price: 200, quantity: 1 }), 200,
  "without coupon discount the refund cap equals the item price");
assert.equal(calculateReturnRefundCap({ subtotal: 500, couponDiscount: 50 }, { price: 200, quantity: 1 }), 180,
  "coupon discount is allocated proportionally to the returned item");
assert.equal(calculateReturnRefundCap({ subtotal: 500, couponDiscount: 50 }, { price: 100, quantity: 2 }), 180,
  "multiple units receive the matching proportional discount");
assert.equal(calculateReturnRefundCap({ subtotal: 100, couponDiscount: 100 }, { price: 100, quantity: 1 }), 0,
  "a fully discounted item has no cash refund cap");
assert.equal(calculateReturnRefundCap({ subtotal: 0 }, { price: 100, quantity: 1 }), 100,
  "a missing legacy subtotal safely falls back to the item value");
assert.ok(workerSource.includes("sellerShipments[user.uid] = shipment"), "India Post tracking must be stored per seller after ownership validation");
assert.ok(workerSource.includes('if (next === "भेज दिया" && !((order.sellerShipments || {})[user.uid] || {}).trackingId)'), "seller cannot mark an order shipped without a saved tracking number");
assert.match(workerSource, /async function createCustomerReturnRequest[\s\S]*?async function getCustomerReturns/,
  "customer return requests should be written through the trusted Worker");
assert.match(workerSource, /async function completeAdminRefund[\s\S]*?async function getSellerOrders/,
  "admin refund completion should be a trusted server-side action");
assert.match(workerSource, /r\.sellerId !== user\.uid/,
  "seller return operations must verify ownership server-side");
assert.match(workerSource, /adminUser\(user\)/,
  "admin refund endpoints must verify admin identity server-side");

const sellerProjection = workerSource.match(/async function getSellerOrders[\s\S]*?async function updateSellerOrderStatus/);
assert.ok(sellerProjection, "seller order projection should exist");
assert.match(sellerProjection[0], /sellerId:\s*user\.uid/, "seller items must include the authenticated seller ID expected by seller-orders.js");
assert.doesNotMatch(sellerProjection[0], /utrId\s*:/, "seller projection must not expose customer UTR references");
assert.doesNotMatch(sellerProjection[0], /email\s*:/, "seller projection must not expose customer email");

const deliveryHandler = workerSource.match(/async function updateDeliveryStatus[\s\S]*?export default/);
assert.ok(deliveryHandler, "delivery status handler should exist");
assert.match(deliveryHandler[0], /body\.cashCollected !== true/, "COD delivery must require an explicit cash collection confirmation");
assert.match(deliveryHandler[0], /patch\.paymentStatus = "COD - Paid"/, "completed COD deliveries must record collected payment");
assert.match(workerSource, /async function getSellerFinance[\s\S]*?sellerPayouts/, "seller finance must read the private settlement ledger");
assert.match(workerSource, /async function setAdminCommission[\s\S]*?commissionRate: rate/, "admin commission endpoint must set seller commission rates");
assert.match(workerSource, /async function markAdminSettlementPaid[\s\S]*?transactionRef: transactionRef/, "admin payout records must require a bank/UPI reference");
assert.match(workerSource, /sellerCommissionRates: sellerCommissionRates/, "checkout must snapshot commission rates for each seller");
assert.match(workerSource, /payout && payout\.grossAmount !== undefined && payout\.grossAmount !== null/, "unpersisted historical settlements must calculate gross from order items");
assert.match(workerSource, /async function getSellerFinance[\s\S]*?sellerPayouts/, "seller finance must read the private settlement ledger");
assert.match(workerSource, /async function setAdminCommission[\s\S]*?commissionRate: rate/, "admin commission endpoint must set seller commission rates");
assert.match(workerSource, /async function markAdminSettlementPaid[\s\S]*?transactionRef: transactionRef/, "admin payout records must require a bank/UPI reference");
assert.match(workerSource, /sellerCommissionRates: sellerCommissionRates/, "checkout must snapshot commission rates for each seller");


const deliveryProjection = workerSource.match(/async function getDeliveryOrders[\s\S]*?async function updateDeliveryStatus/);
assert.ok(deliveryProjection, "delivery order projection should exist");
assert.match(deliveryProjection[0], /canExposeFulfilmentDetails\(order\)/,
  "cancelled or unverified assigned orders must not expose fulfilment PII");

const firestoreRules = fs.readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
const reviewStart = firestoreRules.indexOf("match /reviews/{reviewId}");
const supportStart = firestoreRules.indexOf("match /supportTickets/", reviewStart);
assert.ok(reviewStart >= 0 && supportStart > reviewStart, "review Firestore rules should exist");
const reviewRules = firestoreRules.slice(reviewStart, supportStart);
assert.match(reviewRules, /allow create: if false;/,
  "client-side review creation must be blocked in Firestore Rules");


const allowedOrigin = "https://nileshtailor202-create.github.io";
const env = {
  ALLOWED_ORIGINS: allowedOrigin,
  FIREBASE_PROJECT_ID: "bharatmart-26a2f"
};

async function call(path, options = {}) {
  const headers = {};
  if (options.origin) headers.Origin = options.origin;
  if (options.authorization) headers.Authorization = options.authorization;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  return worker.fetch(new Request("https://bharatmart-test.local" + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  }), env);
}

const health = await call("/health", { origin: allowedOrigin });
assert.equal(health.status, 200, "health endpoint should respond successfully");
assert.equal(health.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
assert.equal(health.headers.get("Cache-Control"), "no-store");
const healthData = await health.json();
assert.equal(healthData.ok, true);
assert.equal(healthData.project, env.FIREBASE_PROJECT_ID);
assert.equal(healthData.version, "1.1.15");

const preflight = await call("/checkout", { method: "OPTIONS", origin: allowedOrigin });
assert.equal(preflight.status, 204, "CORS preflight should return 204");
assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), allowedOrigin);
assert.match(preflight.headers.get("Access-Control-Allow-Methods") || "", /POST/);

const forbiddenOrigin = await call("/health", { origin: "https://unexpected.example" });
assert.equal(forbiddenOrigin.status, 403, "unapproved browser origins should be rejected");

const unknownRoute = await call("/not-a-bharatmart-route", { method: "POST", body: {} });
assert.equal(unknownRoute.status, 404, "unknown API routes should return 404");

for (const route of [
  "/checkout",
  "/cancel",
  "/create-review",
  "/seller-orders",
  "/seller-order-status",
  "/seller-india-post-tracking",
  "/admin-order-status",
  "/admin-mark-cod-paid",
  "/seller-finance",
  "/admin-finance",
  "/admin-set-commission",
  "/admin-mark-settlement-paid",
  "/delivery-orders",
  "/delivery-status",
  "/create-return-request",
  "/customer-returns",
  "/seller-returns",
  "/seller-confirm-return",
  "/seller-decide-return",
  "/admin-refunds",
  "/admin-refund-complete",
  "/notification-register",
  "/notification-unregister",
  "/notify-payment-verified",
  "/notify-refund-completed"
]) {
  const response = await call(route, { method: "POST", body: {} });
  assert.equal(response.status, 401, route + " should require a Firebase login token");
  const data = await response.json();
  assert.equal(data.ok, false);
}

console.log("Worker route smoke tests passed: health, CORS, origin guard, route guard and authentication gates.");
