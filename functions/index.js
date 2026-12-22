"use strict";
const { createHash } = require("node:crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();

function fail(code, message) {
  throw new HttpsError(code, message);
}
function cleanString(value, max, field) {
  if (typeof value !== "string") fail("invalid-argument", field + " सही भरें।");
  const out = value.trim();
  if (!out || out.length > max) fail("invalid-argument", field + " सही भरें।");
  return out;
}

exports.createCheckoutOrder = onCall({ region: "asia-south1", maxInstances: 10 }, async (request) => {
  if (!request.auth) fail("unauthenticated", "ऑर्डर करने के लिए पहले लॉगिन करें।");

  const uid = request.auth.uid;
  const customerName = cleanString(request.data?.customerName, 80, "नाम");
  const phone = cleanString(request.data?.phone, 10, "मोबाइल नंबर");
  const pincode = cleanString(request.data?.pincode, 6, "पिनकोड");
  const addressLine = cleanString(request.data?.addressLine, 500, "पता");
  const city = cleanString(request.data?.city, 80, "शहर");
  const state = cleanString(request.data?.state, 80, "राज्य");
  const landmark = typeof request.data?.landmark === "string" ? request.data.landmark.trim().slice(0, 120) : "";
  const addressType = ["Home", "Work", "Other"].includes(request.data?.addressType) ? request.data.addressType : "Home";
  if (!/^[0-9]{10}$/.test(phone)) fail("invalid-argument", "10 अंकों का सही मोबाइल नंबर डालें।");
  if (!/^[0-9]{6}$/.test(pincode)) fail("invalid-argument", "6 अंकों का सही पिनकोड डालें।");

  const paymentMethod = request.data?.paymentMethod;
  if (!["UPI", "QR", "COD"].includes(paymentMethod)) fail("invalid-argument", "Payment method सही नहीं है।");
  const utrId = paymentMethod === "COD" ? "" : cleanString(request.data?.utrId, 40, "UTR / Transaction ID").toUpperCase();
  if (paymentMethod !== "COD" && !/^[A-Za-z0-9]{8,40}$/.test(utrId)) {
    fail("invalid-argument", "सही UTR / Transaction ID भरें।");
  }

  const rawItems = request.data?.items;
  if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 30) {
    fail("invalid-argument", "Cart में 1 से 30 products होने चाहिए।");
  }
  const quantities = new Map();
  for (const item of rawItems) {
    const id = String(item?.productId || "");
    const qty = Number(item?.quantity);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id) || !Number.isSafeInteger(qty) || qty < 1 || qty > 50) {
      fail("invalid-argument", "Cart में product या quantity सही नहीं है।");
    }
    quantities.set(id, (quantities.get(id) || 0) + qty);
  }
  if (quantities.size > 30 || [...quantities.values()].some(qty => qty > 50)) {
    fail("invalid-argument", "एक product की अधिकतम quantity 50 है।");
  }

  const requestId = cleanString(request.data?.requestId, 128, "Checkout reference");
  if (!/^[A-Za-z0-9_-]+$/.test(requestId)) fail("invalid-argument", "Checkout reference सही नहीं है।");
  const expectedTotal = Number(request.data?.expectedTotal);
  if (!Number.isFinite(expectedTotal) || expectedTotal <= 0) fail("invalid-argument", "Order total सही नहीं है।");

  const couponCode = typeof request.data?.couponCode === "string" ? request.data.couponCode.trim().toUpperCase().slice(0, 32) : "";
  const orderRef = db.collection("orders").doc(requestId);
  const productRefs = [...quantities.keys()].map(id => db.collection("products").doc(id));
  const utrClaimRef = paymentMethod === "COD" ? null : db.collection("paymentUtrClaims").doc(createHash("sha256").update(utrId).digest("hex"));

  const result = await db.runTransaction(async (tx) => {
    const existingOrder = await tx.get(orderRef);
    if (existingOrder.exists) {
      const existing = existingOrder.data() || {};
      if (existing.userId !== uid) fail("already-exists", "यह Checkout reference पहले उपयोग हो चुका है।");
      return { orderId: orderRef.id, total: Number(existing.total || 0), reused: true };
    }

    const productSnaps = [];
    for (const ref of productRefs) productSnaps.push(await tx.get(ref));

    let couponSnap = null;
    if (couponCode) {
      const couponQuery = db.collection("coupons").where("code", "==", couponCode).limit(1);
      const couponResults = await tx.get(couponQuery);
      if (couponResults.empty) fail("failed-precondition", "यह कूपन उपलब्ध नहीं है।");
      couponSnap = couponResults.docs[0];
    }

    const productData = [];
    const sellerIds = new Set();
    for (let index = 0; index < productSnaps.length; index++) {
      const snap = productSnaps[index];
      if (!snap.exists) fail("failed-precondition", "Cart का एक product अब उपलब्ध नहीं है।");
      const product = snap.data() || {};
      if (product.status !== "approved") fail("failed-precondition", (product.name || "Product") + " अभी खरीदने के लिए उपलब्ध नहीं है।");
      const quantity = quantities.get(snap.id);
      const stock = Number(product.stock);
      const price = Number(product.price);
      if (!Number.isSafeInteger(stock) || stock < quantity) {
        fail("failed-precondition", (product.name || "Product") + " का पर्याप्त stock उपलब्ध नहीं है।");
      }
      if (!Number.isFinite(price) || price <= 0) fail("failed-precondition", (product.name || "Product") + " की कीमत सही नहीं है।");
      const sellerId = typeof product.sellerId === "string" ? product.sellerId : "";
      if (sellerId) sellerIds.add(sellerId);
      productData.push({ ref: productRefs[index], id: snap.id, product, quantity, price, sellerId });
    }

    for (const sellerId of sellerIds) {
      const sellerSnap = await tx.get(db.collection("sellers").doc(sellerId));
      if (!sellerSnap.exists || sellerSnap.data()?.status !== "approved") {
        fail("failed-precondition", "इस product का Seller अभी approved नहीं है।");
      }
    }

    const subtotal = productData.reduce((sum, item) => sum + item.price * item.quantity, 0);
    if (!Number.isFinite(subtotal) || subtotal <= 0) fail("failed-precondition", "Order subtotal सही नहीं है।");

    let couponDiscount = 0;
    if (couponSnap) {
      const coupon = couponSnap.data() || {};
      if (coupon.active !== true) fail("failed-precondition", "यह कूपन active नहीं है।");
      if (coupon.expiresAt?.toDate && coupon.expiresAt.toDate().getTime() < Date.now()) {
        fail("failed-precondition", "इस कूपन की अवधि समाप्त हो गई है।");
      }
      if (subtotal < Number(coupon.minOrder || 0)) {
        fail("failed-precondition", "इस कूपन के लिए न्यूनतम ऑर्डर राशि पूरी नहीं हुई।");
      }
      const discountValue = Number(coupon.discountValue || 0);
      if (!Number.isFinite(discountValue) || discountValue <= 0) fail("failed-precondition", "Coupon discount गलत है।");
      const rawDiscount = coupon.discountType === "percent"
        ? subtotal * Math.min(100, discountValue) / 100
        : coupon.discountType === "fixed" ? discountValue : NaN;
      if (!Number.isFinite(rawDiscount)) fail("failed-precondition", "Coupon type सही नहीं है।");
      couponDiscount = Math.min(subtotal, Math.max(0, Math.round(rawDiscount)));
    }

    const total = subtotal - couponDiscount;
    if (total <= 0 || Math.abs(total - expectedTotal) > 0.01) {
      fail("failed-precondition", "Cart या coupon की कीमत बदल गई है। Checkout refresh करके दोबारा कोशिश करें।");
    }

    if (utrClaimRef) {
      const utrClaim = await tx.get(utrClaimRef);
      if (utrClaim.exists) fail("already-exists", "यह UTR पहले किसी order में इस्तेमाल हो चुका है।");
    }

    const items = productData.map(({ id, product, quantity, price, sellerId }) => ({
      productId: id,
      name: String(product.name || "Product").slice(0, 100),
      price,
      quantity,
      ...(sellerId ? { sellerId } : {})
    }));
    const sellers = [...sellerIds];
    const sellerStatuses = Object.fromEntries(sellers.map(id => [id, "नया"]));
    const fullAddress = [addressLine, landmark, city, state].filter(Boolean).join(", ");
    const order = {
      userId: uid,
      email: String(request.auth.token.email || "").slice(0, 200),
      customerName,
      phone,
      pincode,
      address: fullAddress,
      addressLine,
      city,
      state,
      landmark,
      addressType,
      items,
      sellerIds: sellers,
      sellerStatuses,
      subtotal,
      total,
      paymentMethod,
      paymentStatus: paymentMethod === "COD" ? "COD - Due" : "Verification Pending",
      ...(paymentMethod !== "COD" ? { utrId } : {}),
      ...(couponCode ? { couponCode, couponDiscount } : {}),
      status: "नया",
      createdAt: FieldValue.serverTimestamp()
    };

    for (const item of productData) {
      tx.update(item.ref, {
        stock: Number(item.product.stock) - item.quantity,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    if (utrClaimRef) tx.create(utrClaimRef, { orderId: orderRef.id, userId: uid, createdAt: FieldValue.serverTimestamp() });
    tx.create(orderRef, order);
    return { orderId: orderRef.id, total, subtotal, couponDiscount, reused: false };
  });

  return result;
});
