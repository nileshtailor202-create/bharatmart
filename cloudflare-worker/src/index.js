const API_VERSION = "1.1.16";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
let cachedAccessToken = "";
let cachedAccessTokenExpiry = 0;
let cachedServiceAccount = null;
let cachedSigningKey = null;
let cachedFirebaseJwks = null;
let cachedFirebaseJwksExpiry = 0;
let cachedFirebaseVerifyKeys = new Map();

class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status || 400;
  }
}

function fail(message, status) {
  throw new HttpError(message, status);
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "https://nileshtailor202-create.github.io")
    .split(",").map(x => x.trim()).filter(Boolean);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = allowedOrigins(env);
  const headers = {
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }, headers || {})
  });
}

function base64UrlBytes(bytes) {
  let binary = "";
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlText(value) {
  return base64UrlBytes(new TextEncoder().encode(value));
}

function pemToBytes(pem) {
  const body = String(pem || "").replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "").replace(/\s/g, "");
  if (!body) fail("Service account private key secret missing.", 500);
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getServiceAccount(env) {
  if (cachedServiceAccount && cachedSigningKey) {
    return { account: cachedServiceAccount, key: cachedSigningKey };
  }
  let account;
  try {
    account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || "");
  } catch (_) {
    fail("Google service account secret is missing or invalid JSON.", 500);
  }
  if (!account || !account.client_email || !account.private_key || !account.token_uri) {
    fail("Google service account secret is incomplete.", 500);
  }
  if (account.project_id && account.project_id !== env.FIREBASE_PROJECT_ID) {
    fail("Service account belongs to a different Firebase project.", 500);
  }
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  cachedServiceAccount = account;
  cachedSigningKey = key;
  return { account, key };
}

async function googleAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessTokenExpiry > now + 90) return cachedAccessToken;
  const loaded = await getServiceAccount(env);
  const account = loaded.account;
  const header = base64UrlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64UrlText(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging",
    aud: account.token_uri || TOKEN_ENDPOINT,
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claims;
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    loaded.key,
    new TextEncoder().encode(unsigned)
  );
  const assertion = unsigned + "." + base64UrlBytes(signature);
  const response = await fetch(account.token_uri || TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + encodeURIComponent(assertion)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) {
    console.error("Google OAuth token error", response.status, payload.error || payload.error_description || "");
    fail("Trusted backend could not authenticate with Google Cloud.", 503);
  }
  cachedAccessToken = payload.access_token;
  cachedAccessTokenExpiry = now + Number(payload.expires_in || 3600);
  return cachedAccessToken;
}

function decodeBase64Url(text) {
  const normalized = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeJwtJson(part) {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(part)));
  } catch (_) {
    fail("Login session token is invalid.", 401);
  }
}

async function firebaseVerifyKey(kid, forceRefresh) {
  if (forceRefresh || !cachedFirebaseJwks || Date.now() >= cachedFirebaseJwksExpiry) {
    const response = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(payload.keys)) fail("Firebase signing keys could not be loaded.", 503);
    cachedFirebaseJwks = payload.keys;
    const cacheHeader = response.headers.get("Cache-Control") || "";
    const match = cacheHeader.match(/max-age=(\d+)/i);
    const maxAge = match ? Math.max(1, Math.min(86400, Number(match[1]))) : 3600;
    cachedFirebaseJwksExpiry = Date.now() + maxAge * 1000;
    cachedFirebaseVerifyKeys = new Map();
  }
  const jwk = (cachedFirebaseJwks || []).find(key => key.kid === kid && key.kty === "RSA" && key.alg === "RS256");
  if (!jwk) return null;
  if (!cachedFirebaseVerifyKeys.has(kid)) {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    cachedFirebaseVerifyKeys.set(kid, key);
  }
  return cachedFirebaseVerifyKeys.get(kid);
}

async function verifyFirebaseUser(request, env) {
  const authHeader = request.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) fail("Login session missing. Please sign in again.", 401);
  const parts = match[1].split(".");
  if (parts.length !== 3) fail("Login session token is invalid.", 401);
  const header = decodeJwtJson(parts[0]);
  const claims = decodeJwtJson(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") fail("Login session token is invalid.", 401);
  const projectId = String(env.FIREBASE_PROJECT_ID || "");
  const now = Math.floor(Date.now() / 1000);
  if (!projectId || claims.aud !== projectId ||
      claims.iss !== "https://securetoken.google.com/" + projectId ||
      typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      !Number.isFinite(claims.iat) || claims.iat > now + 60 ||
      !Number.isFinite(claims.auth_time) || claims.auth_time > now + 60) {
    fail("Login session expired or is not valid for BharatMart.", 401);
  }
  let key = await firebaseVerifyKey(header.kid, false);
  if (!key) key = await firebaseVerifyKey(header.kid, true);
  if (!key) fail("Login session signing key is not recognized.", 401);
  const valid = await crypto.subtle.verify(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    decodeBase64Url(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1])
  );
  if (!valid) fail("Login session signature is invalid.", 401);
  return {
    uid: claims.sub,
    email: String(claims.email || "").trim().toLowerCase()
  };
}

function decodeValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("timestampValue" in value) return new Date(value.timestampValue);
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields || {});
  if ("referenceValue" in value) return value.referenceValue;
  return null;
}

function decodeFields(fields) {
  const result = {};
  for (const key of Object.keys(fields || {})) result[key] = decodeValue(fields[key]);
  return result;
}

function encodeValue(value) {
  if (value && value.__firestoreTimestamp) return { timestampValue: value.__firestoreTimestamp };
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === "object") return { mapValue: { fields: encodeFields(value) } };
  return { nullValue: null };
}

function encodeFields(data) {
  const fields = {};
  for (const key of Object.keys(data || {})) fields[key] = encodeValue(data[key]);
  return fields;
}

function timestampNow() {
  return { __firestoreTimestamp: new Date().toISOString() };
}

function docName(env, collection, id) {
  return "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + collection + "/" + id;
}

function parseJsonSequence(text) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (_) {
    const parts = raw.split(/\r?\n/).filter(Boolean);
    const parsed = [];
    for (const part of parts) {
      try { parsed.push(JSON.parse(part)); } catch (_) {}
    }
    if (!parsed.length) fail("Firestore returned an unreadable response.", 503);
    return parsed;
  }
}

async function firestoreRequest(env, token, method, body) {
  const url = "https://firestore.googleapis.com/v1/projects/" +
    encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/databases/(default)/documents" + method;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body || {})
  });
  const text = await response.text();
  if (!response.ok) {
    let message = "";
    try {
      const parsed = JSON.parse(text);
      message = parsed.error && parsed.error.message ? parsed.error.message : "";
    } catch (_) {}
    console.error("Firestore API error", method, response.status, message);
    const safeMessage = response.status === 403
      ? "Firestore permission denied for the backend service account."
      : response.status === 404
        ? "Firestore document or database was not found."
        : "Firestore request failed. Please try again.";
    fail(safeMessage, response.status >= 500 ? 503 : response.status);
  }
  if (!text.trim()) return {};
  if (method.endsWith(":batchGet") || method.endsWith(":runQuery")) return parseJsonSequence(text);
  try { return JSON.parse(text); } catch (_) { return {}; }
}

async function beginTransaction(env, token) {
  const result = await firestoreRequest(env, token, ":beginTransaction", {
    options: { readWrite: {} }
  });
  if (!result.transaction) fail("Could not start a Firestore transaction.", 503);
  return result.transaction;
}

async function batchGet(env, token, transaction, names) {
  if (!names.length) return new Map();
  const rows = await firestoreRequest(env, token, ":batchGet", {
    documents: names,
    transaction: transaction
  });
  const docs = new Map();
  for (const row of rows) {
    if (row && row.found && row.found.name) docs.set(row.found.name, {
      name: row.found.name,
      fields: decodeFields(row.found.fields || {}),
      updateTime: row.found.updateTime || ""
    });
    else if (row && row.missing) docs.set(row.missing, null);
  }
  return docs;
}

async function runCouponQuery(env, token, transaction, code) {
  const result = await firestoreRequest(env, token, ":runQuery", {
    structuredQuery: {
      from: [{ collectionId: "coupons" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "code" },
          op: "EQUAL",
          value: { stringValue: code }
        }
      },
      limit: 1
    },
    transaction: transaction
  });
  const row = result.find(x => x && x.document);
  if (!row || !row.document) return null;
  return {
    name: row.document.name,
    fields: decodeFields(row.document.fields || {}),
    updateTime: row.document.updateTime || ""
  };
}

function updateWrite(name, data, fieldPaths, updateTime) {
  const write = {
    update: { name: name, fields: encodeFields(data) },
    updateMask: { fieldPaths: fieldPaths }
  };
  if (updateTime) write.currentDocument = { updateTime: updateTime };
  return write;
}

function createWrite(name, data) {
  return {
    update: { name: name, fields: encodeFields(data) },
    currentDocument: { exists: false }
  };
}

async function commitWrites(env, token, transaction, writes) {
  if (!writes.length) return {};
  return firestoreRequest(env, token, ":commit", {
    writes: writes,
    transaction: transaction
  });
}

function cleanString(value, max, field) {
  if (typeof value !== "string") fail(field + " सही भरें।", 400);
  const out = value.trim();
  if (!out || out.length > max) fail(field + " सही भरें।", 400);
  return out;
}

async function notificationTokenId(uid, token) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uid + ":" + token)));
  return Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join("");
}

async function sendPushToUser(env, uid, title, body, url) {
  if (!uid) return;
  try {
    const token = await googleAccessToken(env);
    const rows = await queryCollectionByField(env, token, "pushTokens", "uid", "EQUAL", uid);
    if (!rows.length) return;
    const endpoint = "https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/messages:send";
    await Promise.all(rows.map(async row => {
      const pushToken = String((row.fields || {}).token || "");
      if (!pushToken) return;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ message: {
          token: pushToken,
          notification: { title: String(title).slice(0, 80), body: String(body).slice(0, 180) },
          data: { title: String(title).slice(0, 80), body: String(body).slice(0, 180), url: String(url || "./").slice(0, 300) }
        } })
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        console.warn("FCM delivery failed", response.status, detail.slice(0, 300));
        if (response.status === 404 || response.status === 400) {
          await firestoreRequest(env, token, ":commit", { writes: [{ delete: docName(env, "pushTokens", row.id) }] }).catch(() => {});
        }
      }
    }));
  } catch (error) {
    console.warn("Push notification could not be sent", String(error && error.message || error).slice(0, 300));
  }
}

async function sendPushToUsers(env, uids, title, body, url) {
  const unique = Array.from(new Set((uids || []).filter(uid => typeof uid === "string" && uid)));
  await Promise.all(unique.map(uid => sendPushToUser(env, uid, title, body, url)));
}

async function notifyRefundCompleted(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const requestId = cleanString(body.requestId, 128, "Refund Request ID");
  const token = await googleAccessToken(env);
  const ref = docName(env, "returnRequests", requestId);
  const docs = await batchGet(env, token, undefined, [ref]);
  const snap = docs.get(ref);
  if (!snap) fail("Refund Request नहीं मिला।", 404);
  const request = snap.fields || {};
  if (request.refundStatus !== "refunded" && request.status !== "refunded") {
    fail("Refund पूरा होने के बाद ही notification भेज सकते हैं।", 409);
  }
  await sendPushToUser(env, request.userId, "Refund पूरा हुआ", "आपके BharatMart Return का Refund record अपडेट हो गया है।", "./");
  return { notified: true };
}

async function notifyPaymentVerified(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const orderId = cleanString(body.orderId, 128, "Order ID");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) fail("Order ID सही नहीं है।", 400);
  const token = await googleAccessToken(env);
  const ref = docName(env, "orders", orderId);
  const docs = await batchGet(env, token, undefined, [ref]);
  const snap = docs.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  if (order.paymentStatus !== "Verified" || !["UPI", "QR"].includes(order.paymentMethod)) {
    fail("Payment Verified होने के बाद ही notification भेज सकते हैं।", 409);
  }
  await sendPushToUsers(env, [order.userId, ...(Array.isArray(order.sellerIds) ? order.sellerIds : [])], "Payment Verified", "आपके Order की Payment Admin ने Verify कर दी है।", "./");
  return { notified: true };
}

async function registerNotificationToken(env, user, body) {
  const token = cleanString(body.token, 4096, "Notification token");
  if (token.length < 80 || !/^[A-Za-z0-9:_-]+$/.test(token)) fail("Notification token सही नहीं है।", 400);
  const platform = ["android-web", "web"].includes(body.platform) ? body.platform : "web";
  const id = await notificationTokenId(user.uid, token);
  const accessToken = await googleAccessToken(env);
  const now = timestampNow();
  await firestoreRequest(env, accessToken, ":commit", {
    writes: [updateWrite(docName(env, "pushTokens", id), {
      uid: user.uid, token: token, platform: platform, updatedAt: now, createdAt: now
    }, ["uid", "token", "platform", "updatedAt", "createdAt"])]
  });
  return { registered: true };
}

async function unregisterNotificationToken(env, user, body) {
  const token = cleanString(body.token, 4096, "Notification token");
  const id = await notificationTokenId(user.uid, token);
  const accessToken = await googleAccessToken(env);
  await firestoreRequest(env, accessToken, ":commit", {
    writes: [{ delete: docName(env, "pushTokens", id) }]
  });
  return { unregistered: true };
}

function adminUser(user) {
  return user.uid === "75DjndtGTyTvmX2zwMoHxVoHyn42" ||
    user.email === "nileshtailor202@gmail.com";
}

async function createCheckoutOrder(request, env, user, body) {
  const uid = user.uid;
  const customerName = cleanString(body.customerName, 80, "नाम");
  const phone = cleanString(body.phone, 10, "मोबाइल नंबर");
  const pincode = cleanString(body.pincode, 6, "पिनकोड");
  const addressLine = cleanString(body.addressLine, 500, "पता");
  const city = cleanString(body.city, 80, "शहर");
  const state = cleanString(body.state, 80, "राज्य");
  const landmark = typeof body.landmark === "string" ? body.landmark.trim().slice(0, 120) : "";
  const addressType = ["Home", "Work", "Other"].includes(body.addressType) ? body.addressType : "Home";
  if (!/^[0-9]{10}$/.test(phone)) fail("10 अंकों का सही मोबाइल नंबर डालें।", 400);
  if (!/^[0-9]{6}$/.test(pincode)) fail("6 अंकों का सही पिनकोड डालें।", 400);

  const paymentMethod = body.paymentMethod;
  if (!["UPI", "QR", "COD"].includes(paymentMethod)) fail("Payment method सही नहीं है।", 400);
  const utrId = paymentMethod === "COD" ? "" : cleanString(body.utrId, 40, "UTR / Transaction ID").toUpperCase();
  if (paymentMethod !== "COD" && !/^[A-Za-z0-9]{8,40}$/.test(utrId)) {
    fail("सही UTR / Transaction ID भरें।", 400);
  }

  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
    fail("Cart में 1 से 30 products होने चाहिए।", 400);
  }
  const quantities = new Map();
  for (const item of body.items) {
    const id = String((item && item.productId) || "");
    const quantity = Number(item && item.quantity);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 50) {
      fail("Cart में product या quantity सही नहीं है।", 400);
    }
    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }
  if (quantities.size > 30 || Array.from(quantities.values()).some(qty => qty > 50)) {
    fail("एक product की अधिकतम quantity 50 है।", 400);
  }

  const requestId = cleanString(body.requestId, 128, "Checkout reference");
  if (!/^[A-Za-z0-9_-]+$/.test(requestId)) fail("Checkout reference सही नहीं है।", 400);
  const expectedTotal = Number(body.expectedTotal);
  if (!Number.isFinite(expectedTotal) || expectedTotal <= 0) fail("Order total सही नहीं है।", 400);
  const couponCode = typeof body.couponCode === "string" ? body.couponCode.trim().toUpperCase().slice(0, 32) : "";

  const accessToken = await googleAccessToken(env);
  const transaction = await beginTransaction(env, accessToken);
  const orderRef = docName(env, "orders", requestId);
  const ids = Array.from(quantities.keys());
  const productNames = ids.map(id => docName(env, "products", id));
  let utrHex = "";
  if (paymentMethod !== "COD") {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(utrId)));
    utrHex = Array.from(digest).map(x => x.toString(16).padStart(2, "0")).join("");
  }

  const firstReadNames = [orderRef].concat(productNames);
  if (utrHex) firstReadNames.push(docName(env, "paymentUtrClaims", utrHex));
  const firstRead = await batchGet(env, accessToken, transaction, firstReadNames);
  const existingOrder = firstRead.get(orderRef);
  if (existingOrder) {
    if (existingOrder.fields.userId !== uid) fail("यह Checkout reference पहले उपयोग हो चुका है।", 409);
    return {
      orderId: requestId,
      total: Number(existingOrder.fields.total || 0),
      reused: true
    };
  }

  if (utrHex && firstRead.get(docName(env, "paymentUtrClaims", utrHex))) {
    fail("यह UTR पहले किसी order में इस्तेमाल हो चुका है।", 409);
  }

  const productData = [];
  const sellerIds = new Set();
  for (const id of ids) {
    const snap = firstRead.get(docName(env, "products", id));
    if (!snap) fail("Cart का एक product अब उपलब्ध नहीं है।", 409);
    const product = snap.fields || {};
    if (product.status !== "approved") fail((product.name || "Product") + " अभी खरीदने के लिए उपलब्ध नहीं है।", 409);
    const quantity = quantities.get(id);
    const stock = Number(product.stock);
    const price = Number(product.price);
    if (!Number.isSafeInteger(stock) || stock < quantity) {
      fail((product.name || "Product") + " का पर्याप्त stock उपलब्ध नहीं है।", 409);
    }
    if (!Number.isFinite(price) || price <= 0) fail((product.name || "Product") + " की कीमत सही नहीं है।", 409);
    const sellerId = typeof product.sellerId === "string" ? product.sellerId : "";
    if (sellerId) sellerIds.add(sellerId);
    productData.push({
      id: id,
      ref: docName(env, "products", id),
      updateTime: snap.updateTime,
      product: product,
      quantity: quantity,
      price: price,
      sellerId: sellerId
    });
  }

  const sellerNames = Array.from(sellerIds).map(id => docName(env, "sellers", id));
  const sellersRead = await batchGet(env, accessToken, transaction, sellerNames);
  const sellerCommissionRates = {};
  for (const id of sellerIds) {
    const seller = sellersRead.get(docName(env, "sellers", id));
    if (!seller || seller.fields.status !== "approved") {
      fail("इस product का Seller अभी approved नहीं है।", 409);
    }
    sellerCommissionRates[id] = validCommissionRate(seller.fields.commissionRate) ?? 2;
  }

  let couponSnap = null;
  if (couponCode) {
    couponSnap = await runCouponQuery(env, accessToken, transaction, couponCode);
    if (!couponSnap) fail("यह कूपन उपलब्ध नहीं है।", 409);
    const coupon = couponSnap.fields || {};
    if (coupon.active !== true) fail("यह कूपन active नहीं है।", 409);
    if (coupon.expiresAt instanceof Date && coupon.expiresAt.getTime() < Date.now()) {
      fail("इस कूपन की अवधि समाप्त हो गई है।", 409);
    }
    const subtotalForMin = productData.reduce((sum, item) => sum + item.price * item.quantity, 0);
    if (subtotalForMin < Number(coupon.minOrder || 0)) {
      fail("इस कूपन के लिए न्यूनतम ऑर्डर राशि पूरी नहीं हुई।", 409);
    }
  }

  const subtotal = productData.reduce((sum, item) => sum + item.price * item.quantity, 0);
  if (!Number.isFinite(subtotal) || subtotal <= 0) fail("Order subtotal सही नहीं है।", 409);
  let couponDiscount = 0;
  if (couponSnap) {
    const coupon = couponSnap.fields || {};
    const discountValue = Number(coupon.discountValue || 0);
    if (!Number.isFinite(discountValue) || discountValue <= 0) fail("Coupon discount गलत है।", 409);
    const rawDiscount = coupon.discountType === "percent"
      ? subtotal * Math.min(100, discountValue) / 100
      : coupon.discountType === "fixed" ? discountValue : NaN;
    if (!Number.isFinite(rawDiscount)) fail("Coupon type सही नहीं है।", 409);
    couponDiscount = Math.min(subtotal, Math.max(0, Math.round(rawDiscount)));
    const usageLimit = Number(coupon.usageLimit || 0);
    const usedCount = Number(coupon.usedCount || 0);
    if (!Number.isSafeInteger(usageLimit) || usageLimit < 0 || !Number.isSafeInteger(usedCount) || usedCount < 0) {
      fail("Coupon usage record सही नहीं है।", 409);
    }
    if (usageLimit > 0 && usedCount >= usageLimit) fail("इस Coupon की उपयोग सीमा पूरी हो गई है।", 409);
  }

  const total = subtotal - couponDiscount;
  if (total <= 0 || Math.abs(total - expectedTotal) > 0.01) {
    fail("Cart या coupon की कीमत बदल गई है। Checkout refresh करके दोबारा कोशिश करें।", 409);
  }

  const sellers = Array.from(sellerIds);
  const sellerStatuses = {};
  sellers.forEach(id => { sellerStatuses[id] = "नया"; });
  const items = productData.map(item => ({
    productId: item.id,
    name: String(item.product.name || "Product").slice(0, 100),
    price: item.price,
    quantity: item.quantity,
    ...(item.sellerId ? { sellerId: item.sellerId } : {})
  }));
  const fullAddress = [addressLine, landmark, city, state].filter(Boolean).join(", ");
  const now = timestampNow();
  const order = {
    userId: uid,
    email: String(user.email || "").slice(0, 200),
    customerName: customerName,
    phone: phone,
    pincode: pincode,
    address: fullAddress,
    addressLine: addressLine,
    city: city,
    state: state,
    landmark: landmark,
    addressType: addressType,
    items: items,
    sellerIds: sellers,
    sellerStatuses: sellerStatuses,
    sellerCommissionRates: sellerCommissionRates,
    subtotal: subtotal,
    total: total,
    paymentMethod: paymentMethod,
    paymentStatus: paymentMethod === "COD" ? "COD - Due" : "Verification Pending",
    ...(paymentMethod !== "COD" ? { utrId: utrId } : {}),
    ...(couponCode ? { couponCode: couponCode, couponDiscount: couponDiscount } : {}),
    status: "नया",
    createdAt: now
  };

  const writes = [];
  for (const item of productData) {
    writes.push(updateWrite(
      item.ref,
      { stock: Number(item.product.stock) - item.quantity, updatedAt: now },
      ["stock", "updatedAt"],
      item.updateTime
    ));
  }
  if (utrHex) {
    writes.push(createWrite(docName(env, "paymentUtrClaims", utrHex), {
      orderId: requestId, userId: uid, createdAt: now
    }));
  }
  if (couponSnap) {
    writes.push(updateWrite(
      couponSnap.name,
      { usedCount: Number(couponSnap.fields.usedCount || 0) + 1, updatedAt: now },
      ["usedCount", "updatedAt"],
      couponSnap.updateTime
    ));
  }
  writes.push(createWrite(orderRef, order));
  await commitWrites(env, accessToken, transaction, writes);
  if (paymentMethod === "COD") {
    await sendPushToUsers(env, sellers.concat(["75DjndtGTyTvmX2zwMoHxVoHyn42"]), "नया Order मिला", "BharatMart पर नया COD Order आया है।", "./");
  } else {
    await sendPushToUser(env, "75DjndtGTyTvmX2zwMoHxVoHyn42", "नई Payment Request", "एक नए Order की UPI/QR payment verification बाकी है।", "./");
  }
  await sendPushToUser(env, uid, "Order सफलतापूर्वक दर्ज", "आपका Order " + requestId.slice(0, 16) + " दर्ज हो गया है।", "./");
  return { orderId: requestId, total: total, subtotal: subtotal, couponDiscount: couponDiscount, reused: false };
}

async function cancelOrderAndRestoreStock(env, user, body) {
  const orderId = cleanString(body.orderId, 128, "Order ID");
  if (!/^[A-Za-z0-9_-]+$/.test(orderId)) fail("Order ID सही नहीं है।", 400);
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const orderRef = docName(env, "orders", orderId);
  const orderMap = await batchGet(env, token, transaction, [orderRef]);
  const orderSnap = orderMap.get(orderRef);
  if (!orderSnap) fail("Order नहीं मिला।", 404);
  const order = orderSnap.fields || {};
  const isAdmin = adminUser(user);
  if (!isAdmin && order.userId !== user.uid) fail("यह Order आपके अकाउंट का नहीं है।", 403);
  if (order.status === "रद्द") {
    return {
      orderId: orderId,
      cancelled: true,
      alreadyCancelled: true,
      refundPending: ["UPI", "QR"].includes(order.paymentMethod) && order.paymentStatus === "Verified"
    };
  }
  if (!isAdmin && order.status !== "नया") {
    fail("Customer केवल अपना नया Order ही cancel कर सकता है।", 403);
  }
  if (isAdmin && !["नया", "प्रोसेसिंग", "डिलीवरी असफल"].includes(order.status)) {
    fail("भेजे गए या डिलीवर Order को इस विकल्प से cancel नहीं किया जा सकता।", 409);
  }

  const itemRows = Array.isArray(order.items) ? order.items : [];
  const quantities = new Map();
  for (const item of itemRows) {
    const id = String((item && item.productId) || "");
    const quantity = Number(item && item.quantity);
    if (!/^[A-Za-z0-9_-]{1,150}$/.test(id) || !Number.isSafeInteger(quantity) || quantity < 1) continue;
    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }
  if (quantities.size > 30) fail("Order में product records की संख्या सही नहीं है।", 409);

  const refundPending = ["UPI", "QR"].includes(order.paymentMethod) && order.paymentStatus === "Verified";
  const refundId = "cancel_" + orderId;
  const names = Array.from(quantities.keys()).map(id => docName(env, "products", id));
  if (refundPending) names.push(docName(env, "returnRequests", refundId));
  const productMap = await batchGet(env, token, transaction, names);
  if (refundPending && productMap.get(docName(env, "returnRequests", refundId))) {
    fail("इस Order का cancellation refund record पहले से मौजूद है।", 409);
  }

  const now = timestampNow();
  const writes = [];
  let restockedItems = 0;
  for (const id of quantities.keys()) {
    const ref = docName(env, "products", id);
    const snap = productMap.get(ref);
    if (!snap) continue;
    const currentStock = Number(snap.fields.stock);
    const quantity = quantities.get(id);
    if (!Number.isSafeInteger(currentStock) || currentStock < 0) {
      fail("Stock record सही नहीं है; Admin को पहले inventory ठीक करनी होगी।", 409);
    }
    if (!Number.isSafeInteger(currentStock + quantity)) fail("Restored stock सीमा से बाहर है।", 409);
    writes.push(updateWrite(ref, {
      stock: currentStock + quantity,
      updatedAt: now
    }, ["stock", "updatedAt"], snap.updateTime));
    restockedItems++;
  }

  const cancellationPaymentStatus = order.paymentStatus === "Verified"
    ? "Verified"
    : order.paymentMethod === "COD"
      ? "COD - Cancelled"
      : ["UPI", "QR"].includes(order.paymentMethod)
        ? "Cancelled"
        : order.paymentStatus;
  const orderUpdate = {
    status: "रद्द",
    cancellationReason: reason || (isAdmin ? "Admin द्वारा रद्द" : "ग्राहक द्वारा रद्द"),
    cancelledBy: isAdmin ? "admin" : "customer",
    cancelledAt: now,
    updatedAt: now
  };
  const orderUpdateMask = ["status", "cancellationReason", "cancelledBy", "cancelledAt", "updatedAt"];
  if (cancellationPaymentStatus) {
    orderUpdate.paymentStatus = cancellationPaymentStatus;
    orderUpdateMask.push("paymentStatus");
  }
  writes.push(updateWrite(orderRef, orderUpdate, orderUpdateMask, orderSnap.updateTime));

  if (refundPending) {
    writes.push(createWrite(docName(env, "returnRequests", refundId), {
      userId: String(order.userId || ""),
      name: String(order.customerName || "Customer").slice(0, 80),
      email: String(order.email || "").slice(0, 200),
      orderId: orderId,
      reason: "ऑर्डर रद्द होने का Refund",
      message: "Online payment पहले Verified था। Order cancel हो गया है; वास्तविक refund Admin द्वारा UPI/बैंक में भेजकर Transaction ID दर्ज की जाएगी।",
      status: "approved",
      refundStatus: "pending",
      createdAt: now
    }));
  }

  await commitWrites(env, token, transaction, writes);
  return {
    orderId: orderId,
    cancelled: true,
    alreadyCancelled: false,
    restockedItems: restockedItems,
    refundPending: refundPending
  };
}


async function approvedRoleToken(env, user, collection, label) {
  const token = await googleAccessToken(env);
  const ref = docName(env, collection, user.uid);
  const snapshots = await batchGet(env, token, undefined, [ref]);
  const role = snapshots.get(ref);
  if (!role || role.fields.status !== "approved") {
    fail(label + " approval जरूरी है।", 403);
  }
  return token;
}

async function queryCollectionByField(env, token, collection, fieldPath, op, value) {
  const rows = await firestoreRequest(env, token, ":runQuery", {
    structuredQuery: {
      from: [{ collectionId: collection }],
      where: {
        fieldFilter: {
          field: { fieldPath: fieldPath },
          op: op,
          value: encodeValue(value)
        }
      },
      limit: 300
    }
  });
  return rows.filter(row => row && row.document).map(row => ({
    id: row.document.name.split("/").pop(),
    fields: decodeFields(row.document.fields || {})
  }));
}

async function queryCollection(env, token, collection) {
  const rows = await firestoreRequest(env, token, ":runQuery", {
    structuredQuery: { from: [{ collectionId: collection }], limit: 300 }
  });
  return rows.filter(row => row && row.document).map(row => ({
    id: row.document.name.split("/").pop(),
    fields: decodeFields(row.document.fields || {})
  }));
}

async function queryOrdersByField(env, token, fieldPath, op, value) {
  return queryCollectionByField(env, token, "orders", fieldPath, op, value);
}

export function canExposeFulfilmentDetails(order) {
  return !!order && order.status !== "रद्द" &&
    (order.paymentMethod === "COD" || order.paymentStatus === "Verified");
}

export function sellerStatusTransitionAllowed(current, next) {
  const stages = ["नया", "तैयारी में", "भेजने के लिए तैयार", "भेज दिया"];
  const from = stages.indexOf(current || "नया");
  const to = stages.indexOf(next);
  return from >= 0 && to >= 0 && to >= from;
}

export function isVerifiedDeliveredPurchase(order, userId, productId) {
  if (!order || order.userId !== userId || order.status !== "डिलीवर") return false;
  const paid = order.paymentStatus === "Verified" || order.paymentStatus === "COD - Paid";
  return paid && Array.isArray(order.items) &&
    order.items.some(item => item && item.productId === productId);
}

function validCommissionRate(value) {
  if (value === null || value === undefined || value === "") return null;
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= 0 && rate <= 50 ? rate : null;
}

function settlementDocumentId(orderId, sellerId) {
  return "settlement_" + orderId + "_" + sellerId;
}

function settlementGross(order, sellerId) {
  const items = Array.isArray(order.items) ? order.items : [];
  return Math.round(items.filter(item => item && item.sellerId === sellerId)
    .reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0) * 100) / 100;
}

function settlementRate(order, sellerId, seller, payout) {
  const stored = payout && validCommissionRate(payout.commissionRate);
  if (stored !== null) return stored;
  const orderRates = order && order.sellerCommissionRates;
  if (orderRates && Object.prototype.hasOwnProperty.call(orderRates, sellerId)) {
    const snapshotRate = validCommissionRate(orderRates[sellerId]);
    if (snapshotRate !== null) return snapshotRate;
  }
  return validCommissionRate(seller && seller.commissionRate) ?? 2;
}

function settlementView(orderId, order, sellerId, seller, payout) {
  const grossAmount = payout && payout.grossAmount !== undefined && payout.grossAmount !== null
    ? Number(payout.grossAmount) : NaN;
  const gross = Number.isFinite(grossAmount) && grossAmount >= 0
    ? grossAmount : settlementGross(order, sellerId);
  const rate = settlementRate(order, sellerId, seller, payout);
  const commissionAmount = rate === null ? null : Math.round(gross * rate) / 100;
  const netAmount = rate === null ? null : Math.round((gross - commissionAmount) * 100) / 100;
  return {
    id: settlementDocumentId(orderId, sellerId),
    orderId: orderId,
    sellerId: sellerId,
    sellerName: String((seller && (seller.shopName || seller.name)) || "Seller").slice(0, 100),
    grossAmount: gross,
    commissionRate: rate,
    commissionAmount: commissionAmount,
    netAmount: netAmount,
    status: payout && payout.status === "paid" ? "paid" : (rate === null ? "rate_required" : "pending"),
    transactionRef: String(payout && payout.transactionRef || ""),
    paidAt: clientDate(payout && payout.paidAt),
    createdAt: clientDate(order && order.createdAt)
  };
}

async function getSellerFinance(env, user) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const sellerRef = docName(env, "sellers", user.uid);
  const sellerDocs = await batchGet(env, token, undefined, [sellerRef]);
  const seller = (sellerDocs.get(sellerRef) || {}).fields || {};
  const orders = await queryOrdersByField(env, token, "sellerIds", "ARRAY_CONTAINS", user.uid);
  const eligible = orders.filter(({ fields: order }) =>
    order.status === "डिलीवर" && (order.paymentStatus === "Verified" || order.paymentStatus === "COD - Paid")
  );
  const payoutRefs = eligible.map(({ id }) => docName(env, "sellerPayouts", settlementDocumentId(id, user.uid)));
  const payoutDocs = await batchGet(env, token, undefined, payoutRefs);
  const rows = eligible.map(({ id, fields: order }) => {
    const ref = docName(env, "sellerPayouts", settlementDocumentId(id, user.uid));
    return settlementView(id, order, user.uid, seller, payoutDocs.get(ref)?.fields || null);
  }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return {
    commissionRate: validCommissionRate(seller.commissionRate) ?? 2,
    settlements: rows,
    totals: {
      eligible: rows.reduce((sum, row) => sum + (row.netAmount === null ? 0 : row.netAmount), 0),
      pending: rows.filter(row => row.status !== "paid").reduce((sum, row) => sum + (row.netAmount === null ? 0 : row.netAmount), 0),
      paid: rows.filter(row => row.status === "paid").reduce((sum, row) => sum + (row.netAmount === null ? 0 : row.netAmount), 0),
      rateRequired: rows.filter(row => row.status === "rate_required").length
    }
  };
}

async function getAdminFinance(env, user) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const token = await googleAccessToken(env);
  const [sellerRows, orderRows] = await Promise.all([
    queryCollection(env, token, "sellers"),
    queryOrdersByField(env, token, "status", "EQUAL", "डिलीवर")
  ]);
  const sellerMap = new Map(sellerRows.map(row => [row.id, row.fields || {}]));
  const pairs = [];
  for (const row of orderRows) {
    const order = row.fields || {};
    if (!(order.paymentStatus === "Verified" || order.paymentStatus === "COD - Paid")) continue;
    for (const sellerId of (Array.isArray(order.sellerIds) ? order.sellerIds : [])) {
      if (settlementGross(order, sellerId) > 0) pairs.push({ orderId: row.id, order, sellerId });
    }
  }
  // Keep the dashboard response and Firestore batchGet bounded on the free plan.
  const visiblePairs = pairs.slice(0, 300);
  const refs = visiblePairs.map(row => docName(env, "sellerPayouts", settlementDocumentId(row.orderId, row.sellerId)));
  const payoutDocs = await batchGet(env, token, undefined, refs);
  const settlements = visiblePairs.map(row => {
    const ref = docName(env, "sellerPayouts", settlementDocumentId(row.orderId, row.sellerId));
    return settlementView(row.orderId, row.order, row.sellerId, sellerMap.get(row.sellerId) || {}, payoutDocs.get(ref)?.fields || null);
  }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return {
    sellers: sellerRows.map(row => ({
      id: row.id,
      name: String((row.fields && (row.fields.shopName || row.fields.name)) || "Seller"),
      status: String((row.fields && row.fields.status) || "pending"),
      commissionRate: validCommissionRate(row.fields && row.fields.commissionRate) ?? 2
    })).sort((a, b) => a.name.localeCompare(b.name)),
    settlements: settlements
  };
}

async function setAdminCommission(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const sellerId = cleanString(body.sellerId, 128, "Seller ID");
  const rate = Number(body.commissionRate);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(sellerId) || !Number.isFinite(rate) || rate < 0 || rate > 50) {
    fail("Commission 0 से 50 प्रतिशत के बीच दर्ज करें।", 400);
  }
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "sellers", sellerId);
  const docs = await batchGet(env, token, transaction, [ref]);
  const snap = docs.get(ref);
  if (!snap || snap.fields.status !== "approved") fail("Approved Seller नहीं मिला।", 404);
  const now = timestampNow();
  const write = updateWrite(ref, {
    commissionRate: rate,
    commissionUpdatedAt: now,
    commissionUpdatedBy: user.uid
  }, ["commissionRate", "commissionUpdatedAt", "commissionUpdatedBy"], snap.updateTime);
  await commitWrites(env, token, transaction, [write]);
  return { sellerId, commissionRate: rate };
}

async function markAdminSettlementPaid(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const sellerId = cleanString(body.sellerId, 128, "Seller ID");
  const transactionRef = cleanString(body.transactionRef, 120, "Bank / UPI reference");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId) || !/^[A-Za-z0-9_-]{1,128}$/.test(sellerId)) {
    fail("Order या Seller ID सही नहीं है।", 400);
  }
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const orderRef = docName(env, "orders", orderId);
  const sellerRef = docName(env, "sellers", sellerId);
  const payoutRef = docName(env, "sellerPayouts", settlementDocumentId(orderId, sellerId));
  const docs = await batchGet(env, token, transaction, [orderRef, sellerRef, payoutRef]);
  const orderSnap = docs.get(orderRef), sellerSnap = docs.get(sellerRef), payoutSnap = docs.get(payoutRef);
  if (!orderSnap || !sellerSnap || sellerSnap.fields.status !== "approved") fail("Order या Approved Seller नहीं मिला।", 404);
  const order = orderSnap.fields || {};
  if (order.status !== "डिलीवर" || !(order.paymentStatus === "Verified" || order.paymentStatus === "COD - Paid")) {
    fail("केवल पूरी तरह डिलीवर और भुगतान प्राप्त Order का settlement हो सकता है।", 409);
  }
  if (!(Array.isArray(order.sellerIds) && order.sellerIds.includes(sellerId)) || settlementGross(order, sellerId) <= 0) {
    fail("यह Order इस Seller का नहीं है।", 403);
  }
  if (payoutSnap && payoutSnap.fields.status === "paid") fail("इस Order का Seller settlement पहले ही Paid है।", 409);
  const previous = payoutSnap && payoutSnap.fields || {};
  const rate = settlementRate(order, sellerId, sellerSnap.fields || {}, previous);
  if (rate === null) fail("पहले Seller के लिए Commission Rate सेट करें।", 409);
  const gross = settlementGross(order, sellerId);
  const commission = Math.round(gross * rate) / 100;
  const net = Math.round((gross - commission) * 100) / 100;
  const now = timestampNow();
  const record = {
    orderId, sellerId, grossAmount: gross, commissionRate: rate,
    commissionAmount: commission, netAmount: net, status: "paid",
    transactionRef: transactionRef, paidAt: now, paidBy: user.uid,
    updatedAt: now, currency: "INR"
  };
  const write = payoutSnap
    ? updateWrite(payoutRef, record, Object.keys(record), payoutSnap.updateTime)
    : createWrite(payoutRef, { ...record, createdAt: now });
  await commitWrites(env, token, transaction, [write]);
  return { orderId, sellerId, grossAmount: gross, commissionAmount: commission, netAmount: net, commissionRate: rate, status: "paid" };
}

function clientDate(value) {
  return value instanceof Date ? value.toISOString() :
    (typeof value === "string" ? value : "");
}

export function isEligibleReturnOrder(order, userId, productId) {
  if (!order || order.userId !== userId || order.status !== "डिलीवर") return false;
  if (!(order.paymentStatus === "Verified" || order.paymentStatus === "COD - Paid")) return false;
  return Array.isArray(order.items) && order.items.some(item =>
    item && String(item.productId || "") === productId &&
    /^[A-Za-z0-9_-]{1,128}$/.test(String(item.sellerId || "")) &&
    Number.isFinite(Number(item.price)) && Number(item.price) > 0 &&
    Number.isSafeInteger(Number(item.quantity || 1)) && Number(item.quantity || 1) > 0
  );
}

export function calculateReturnRefundCap(order, item) {
  const gross = Math.round(Number(item && item.price || 0) * Number(item && item.quantity || 1) * 100) / 100;
  if (!Number.isFinite(gross) || gross <= 0) return 0;
  const subtotalRaw = Number(order && order.subtotal);
  const subtotal = Number.isFinite(subtotalRaw) && subtotalRaw > 0 ? subtotalRaw : gross;
  const discountRaw = Number(order && order.couponDiscount || 0);
  const discount = Number.isFinite(discountRaw) ? Math.min(subtotal, Math.max(0, discountRaw)) : 0;
  const allocatedDiscount = Math.min(gross, discount * gross / subtotal);
  return Math.max(0, Math.round((gross - allocatedDiscount) * 100) / 100);
}

async function stableReturnRequestId(userId, orderId, productId) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(userId + ":" + orderId + ":" + productId)
  ));
  return "return_" + Array.from(digest).map(value => value.toString(16).padStart(2, "0")).join("");
}

async function createCustomerReturnRequest(env, user, body) {
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const productId = cleanString(body.productId, 128, "Product ID");
  const reason = cleanString(body.reason, 100, "रिटर्न का कारण");
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 600) : "";
  const upiId = cleanString(body.upiId, 120, "UPI ID").replace(/\s/g, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,90}@[A-Za-z0-9][A-Za-z0-9.-]{1,40}$/.test(upiId)) {
    fail("Refund के लिए सही UPI ID दर्ज करें।", 400);
  }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId) || !/^[A-Za-z0-9_-]{1,128}$/.test(productId)) {
    fail("Order या Product ID सही नहीं है।", 400);
  }
  const imageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl : "";
  if (imageDataUrl && (
    imageDataUrl.length > 400000 ||
    !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(imageDataUrl)
  )) {
    fail("फोटो JPEG होनी चाहिए और compress करने के बाद 300 KB के करीब या कम रखें।", 400);
  }

  const token = await googleAccessToken(env);
  const requestId = await stableReturnRequestId(user.uid, orderId, productId);
  const orderRef = docName(env, "orders", orderId);
  const returnRef = docName(env, "returnRequests", requestId);
  const transaction = await beginTransaction(env, token);
  const snapshots = await batchGet(env, token, transaction, [orderRef, returnRef]);
  const orderSnap = snapshots.get(orderRef);
  if (!orderSnap) fail("यह Order नहीं मिला।", 404);
  const order = orderSnap.fields || {};
  if (order.userId !== user.uid) fail("यह Order आपके अकाउंट का नहीं है।", 403);
  if (!isEligibleReturnOrder(order, user.uid, productId)) {
    fail("रिटर्न केवल डिलीवर और पूरा भुगतान हो चुके Order के Product पर भेज सकते हैं।", 409);
  }
  if (snapshots.get(returnRef)) fail("इस Product के लिए Return Request पहले से मौजूद है।", 409);

  const item = (order.items || []).find(row => row && String(row.productId || "") === productId);
  const quantity = Number(item.quantity || 1);
  const itemPrice = Math.round(Number(item.price) * 100) / 100;
  const itemSubtotal = Math.round(itemPrice * quantity * 100) / 100;
  const maxRefundAmount = calculateReturnRefundCap(order, item);
  if (maxRefundAmount <= 0) fail("Discount के बाद इस Product पर Refund की रकम शून्य है।", 409);
  const now = timestampNow();
  const request = {
    workflowVersion: 2,
    userId: user.uid,
    name: String(order.customerName || "Customer").slice(0, 80),
    orderId: orderId,
    sellerId: String(item.sellerId),
    productId: productId,
    productName: String(item.name || "Product").slice(0, 120),
    itemPrice: itemPrice,
    quantity: quantity,
    itemSubtotal: itemSubtotal,
    maxRefundAmount: maxRefundAmount,
    reason: reason,
    message: message,
    upiId: upiId,
    status: "requested",
    refundStatus: "pending",
    createdAt: now,
    updatedAt: now
  };
  if (imageDataUrl) request.imageDataUrl = imageDataUrl;
  await commitWrites(env, token, transaction, [createWrite(returnRef, request)]);
  await sendPushToUsers(env, [request.sellerId, "75DjndtGTyTvmX2zwMoHxVoHyn42"], "नई Return Request", "एक ग्राहक ने Return Request भेजी है।", "./");
  await sendPushToUser(env, user.uid, "Return Request दर्ज", "आपकी Return Request सफलतापूर्वक भेज दी गई है।", "./");
  return { requestId: requestId, status: "requested", orderId: orderId, productId: productId };
}

async function getCustomerReturns(env, user) {
  const token = await googleAccessToken(env);
  const rows = await queryCollectionByField(env, token, "returnRequests", "userId", "EQUAL", user.uid);
  const requests = rows.filter(row => Number(row.fields.workflowVersion) === 2).map(row => {
    const r = row.fields || {};
    return {
      id: row.id,
      orderId: String(r.orderId || ""),
      productId: String(r.productId || ""),
      productName: String(r.productName || "Product"),
      quantity: Number(r.quantity || 1),
      itemSubtotal: Number(r.itemSubtotal || 0),
      maxRefundAmount: Number(r.maxRefundAmount === undefined ? r.itemSubtotal || 0 : r.maxRefundAmount),
      reason: String(r.reason || ""),
      message: String(r.message || ""),
      status: String(r.status || "requested"),
      sellerNote: String(r.sellerNote || ""),
      refundStatus: String(r.refundStatus || "pending"),
      refundAmount: r.refundAmount === undefined ? null : Number(r.refundAmount),
      refundTransactionId: String(r.refundTransactionId || ""),
      createdAt: clientDate(r.createdAt),
      updatedAt: clientDate(r.updatedAt),
      refundCompletedAt: clientDate(r.refundCompletedAt)
    };
  }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { requests: requests };
}

async function getSellerReturns(env, user) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const rows = await queryCollectionByField(env, token, "returnRequests", "sellerId", "EQUAL", user.uid);
  const requests = rows.filter(row => Number(row.fields.workflowVersion) === 2).map(row => {
    const r = row.fields || {};
    return {
      id: row.id,
      orderId: String(r.orderId || ""),
      productId: String(r.productId || ""),
      productName: String(r.productName || "Product"),
      itemPrice: Number(r.itemPrice || 0),
      quantity: Number(r.quantity || 1),
      itemSubtotal: Number(r.itemSubtotal || 0),
      customerName: String(r.name || "Customer"),
      reason: String(r.reason || ""),
      message: String(r.message || ""),
      imageDataUrl: String(r.imageDataUrl || ""),
      status: String(r.status || "requested"),
      sellerNote: String(r.sellerNote || ""),
      createdAt: clientDate(r.createdAt),
      updatedAt: clientDate(r.updatedAt),
      returnReceivedAt: clientDate(r.returnReceivedAt),
      sellerApprovedAt: clientDate(r.sellerApprovedAt)
    };
  }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { requests: requests };
}

async function confirmSellerReturn(env, user, body) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const requestId = cleanString(body.requestId, 128, "Return Request ID");
  const action = cleanString(body.action, 20, "Action");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId) || !["received", "reject"].includes(action)) {
    fail("Return action सही नहीं है।", 400);
  }
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "returnRequests", requestId);
  const snapshot = await batchGet(env, token, transaction, [ref]);
  const snap = snapshot.get(ref);
  if (!snap) fail("Return Request नहीं मिला।", 404);
  const r = snap.fields || {};
  if (Number(r.workflowVersion) !== 2 || r.sellerId !== user.uid) fail("यह Return Request आपके Seller account का नहीं है।", 403);
  if (r.status !== "requested") fail("यह Return Request पहले ही process हो चुकी है।", 409);
  const now = timestampNow();
  const patch = action === "received"
    ? { status: "return_received", sellerDecision: "received", sellerNote: note, returnReceivedAt: now, updatedAt: now }
    : { status: "seller_rejected", sellerDecision: "rejected_before_receipt", sellerNote: note || "Seller ने Return स्वीकार नहीं किया।", sellerDecidedAt: now, updatedAt: now };
  await commitWrites(env, token, transaction, [updateWrite(ref, patch, Object.keys(patch), snap.updateTime)]);
  await sendPushToUser(env, r.userId, action === "received" ? "Return प्राप्त हुआ" : "Return Request अपडेट", action === "received" ? "Seller ने आपका Return प्राप्त होने की पुष्टि की है।" : "Seller ने Return Request पर निर्णय दिया है।", "./");
  return { requestId: requestId, status: patch.status };
}

async function decideSellerReturn(env, user, body) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const requestId = cleanString(body.requestId, 128, "Return Request ID");
  const action = cleanString(body.action, 20, "Action");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId) || !["approve", "reject"].includes(action)) {
    fail("Refund decision सही नहीं है।", 400);
  }
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "returnRequests", requestId);
  const snapshot = await batchGet(env, token, transaction, [ref]);
  const snap = snapshot.get(ref);
  if (!snap) fail("Return Request नहीं मिला।", 404);
  const r = snap.fields || {};
  if (Number(r.workflowVersion) !== 2 || r.sellerId !== user.uid) fail("यह Return Request आपके Seller account का नहीं है।", 403);
  if (r.status !== "return_received") fail("पहले Return Product मिलने की पुष्टि करें।", 409);
  const now = timestampNow();
  const patch = action === "approve"
    ? { status: "seller_approved", sellerDecision: "approved", sellerNote: note, sellerApprovedAt: now, updatedAt: now }
    : { status: "seller_rejected", sellerDecision: "rejected_after_inspection", sellerNote: note || "जाँच के बाद Seller ने Return अस्वीकार किया।", sellerDecidedAt: now, updatedAt: now };
  await commitWrites(env, token, transaction, [updateWrite(ref, patch, Object.keys(patch), snap.updateTime)]);
  await sendPushToUser(env, r.userId, action === "approve" ? "Refund मंजूर" : "Return Request अपडेट", action === "approve" ? "Seller ने आपका Refund मंजूर किया है।" : "Seller ने Return Request पर निर्णय दिया है।", "./");
  if (action === "approve") await sendPushToUser(env, "75DjndtGTyTvmX2zwMoHxVoHyn42", "Refund प्रक्रिया के लिए तैयार", "Seller ने Return मंजूर किया है। Admin Panel में Refund देखें।", "./");
  return { requestId: requestId, status: patch.status };
}

async function getAdminRefunds(env, user) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const token = await googleAccessToken(env);
  const rows = await queryCollectionByField(env, token, "returnRequests", "status", "IN", ["seller_approved", "refunded"]);
  const requests = rows.filter(row => Number(row.fields.workflowVersion) === 2).map(row => {
    const r = row.fields || {};
    return {
      id: row.id,
      orderId: String(r.orderId || ""),
      productId: String(r.productId || ""),
      productName: String(r.productName || "Product"),
      sellerId: String(r.sellerId || ""),
      customerName: String(r.name || "Customer"),
      upiId: String(r.upiId || ""),
      itemPrice: Number(r.itemPrice || 0),
      quantity: Number(r.quantity || 1),
      itemSubtotal: Number(r.itemSubtotal || 0),
      maxRefundAmount: Number(r.maxRefundAmount === undefined ? r.itemSubtotal || 0 : r.maxRefundAmount),
      reason: String(r.reason || ""),
      message: String(r.message || ""),
      imageDataUrl: r.status === "seller_approved" ? String(r.imageDataUrl || "") : "",
      status: String(r.status || "requested"),
      sellerNote: String(r.sellerNote || ""),
      refundAmount: r.refundAmount === undefined ? null : Number(r.refundAmount),
      refundTransactionId: String(r.refundTransactionId || ""),
      createdAt: clientDate(r.createdAt),
      updatedAt: clientDate(r.updatedAt),
      refundCompletedAt: clientDate(r.refundCompletedAt)
    };
  }).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { requests: requests };
}

async function completeAdminRefund(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const requestId = cleanString(body.requestId, 128, "Return Request ID");
  const amountRaw = Number(body.amount);
  const transactionRef = cleanString(body.transactionRef, 120, "Refund Transaction ID");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(requestId) || !Number.isFinite(amountRaw) || amountRaw <= 0) {
    fail("Refund Amount या Request ID सही नहीं है।", 400);
  }
  const amount = Math.round(amountRaw * 100) / 100;
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "returnRequests", requestId);
  const snapshot = await batchGet(env, token, transaction, [ref]);
  const snap = snapshot.get(ref);
  if (!snap) fail("Refund Request नहीं मिला।", 404);
  const r = snap.fields || {};
  if (Number(r.workflowVersion) !== 2 || r.status !== "seller_approved") {
    fail("Refund केवल Seller की मंजूरी के बाद पूरा किया जा सकता है।", 409);
  }
  const maxAmount = Math.round(Number(r.maxRefundAmount === undefined ? r.itemSubtotal || 0 : r.maxRefundAmount) * 100) / 100;
  if (!Number.isFinite(maxAmount) || maxAmount <= 0 || amount > maxAmount) {
    fail("Refund Amount discount के बाद स्वीकृत Product value से अधिक नहीं हो सकता।", 400);
  }
  const now = timestampNow();
  const patch = {
    status: "refunded",
    refundStatus: "refunded",
    refundAmount: amount,
    refundTransactionId: transactionRef,
    refundCompletedAt: now,
    refundCompletedBy: user.uid,
    updatedAt: now
  };
  await commitWrites(env, token, transaction, [updateWrite(ref, patch, Object.keys(patch), snap.updateTime)]);
  await sendPushToUser(env, r.userId, "Refund पूरा हुआ", "आपका Refund ₹" + amount.toFixed(2) + " प्रोसेस कर दिया गया है।", "./");
  return { requestId: requestId, status: "refunded", refundAmount: amount, refundTransactionId: transactionRef };
}

async function getSellerOrders(env, user) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const docs = await queryOrdersByField(env, token, "sellerIds", "ARRAY_CONTAINS", user.uid);
  const orders = docs.map(({ id, fields: order }) => {
    const items = (Array.isArray(order.items) ? order.items : [])
      .filter(item => item && item.sellerId === user.uid)
      .map(item => ({
        productId: String(item.productId || ""),
        sellerId: user.uid,
        name: String(item.name || "Product").slice(0, 100),
        price: Number(item.price || 0),
        quantity: Number(item.quantity || 1)
      }));
    if (!items.length) return null;
    const paymentReady = canExposeFulfilmentDetails(order);
    const shipment = (order.sellerShipments || {})[user.uid] || {};
    return {
      id: id,
      createdAt: clientDate(order.createdAt),
      status: String(order.status || "नया"),
      sellerStatus: String((order.sellerStatuses || {})[user.uid] || "नया"),
      customerName: paymentReady ? String(order.customerName || "") : "",
      phone: paymentReady ? String(order.phone || "") : "",
      address: paymentReady ? String(order.address || "") : "",
      pincode: paymentReady ? String(order.pincode || "") : "",
      paymentMethod: String(order.paymentMethod || "COD"),
      paymentStatus: String(order.paymentStatus || "Pending"),
      shippingProvider: String(shipment.shippingProvider || ""),
      trackingId: String(shipment.trackingId || ""),
      trackingUrl: String(shipment.trackingUrl || ""),
      shippedAt: clientDate(shipment.shippedAt),
      items: items
    };
  }).filter(Boolean);
  orders.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { orders: orders };
}

async function createCustomerReview(env, user, body) {
  const productId = cleanString(body.productId, 150, "Product ID");
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(productId)) fail("Product ID सही नहीं है।", 400);
  const rating = Number(body.rating);
  if (!Number.isSafeInteger(rating) || rating < 1 || rating > 5) {
    fail("Review rating 1 से 5 के बीच पूरी संख्या होनी चाहिए।", 400);
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length > 500) fail("Review 500 अक्षरों से अधिक नहीं हो सकता।", 400);

  const token = await googleAccessToken(env);
  const customerOrders = await queryOrdersByField(env, token, "userId", "EQUAL", user.uid);
  const eligible = customerOrders.some(({ fields: order }) =>
    isVerifiedDeliveredPurchase(order, user.uid, productId)
  );
  if (!eligible) {
    fail("Review केवल उसी Product पर दे सकते हैं जो आपको deliver हो चुका है और जिसका payment पूरा है।", 403);
  }

  // Prevent duplicates from legacy auto-ID reviews as well as concurrent new requests.
  const previousReviews = await queryCollectionByField(env, token, "reviews", "userId", "EQUAL", user.uid);
  if (previousReviews.some(({ fields: review }) => review.productId === productId)) {
    fail("आप इस Product पर पहले ही Review दे चुके हैं।", 409);
  }

  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(user.uid + ":" + productId)
  ));
  const reviewId = "verified_" + Array.from(digest).map(value => value.toString(16).padStart(2, "0")).join("");
  const transaction = await beginTransaction(env, token);
  const reviewRef = docName(env, "reviews", reviewId);
  const snapshots = await batchGet(env, token, transaction, [reviewRef]);
  if (snapshots.get(reviewRef)) fail("आप इस Product पर पहले ही Review दे चुके हैं।", 409);

  const createdAt = timestampNow();
  await commitWrites(env, token, transaction, [createWrite(reviewRef, {
    userId: user.uid,
    productId: productId,
    rating: rating,
    text: text,
    createdAt: createdAt
  })]);
  return { reviewId: reviewId, productId: productId, created: true };
}

async function adminMarkCodPaid(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const orderId = cleanString(body.orderId, 128, "Order ID");
  if (!/^[A-Za-z0-9_-]+$/.test(orderId)) fail("Order ID सही नहीं है।", 400);
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "orders", orderId);
  const snapshots = await batchGet(env, token, transaction, [ref]);
  const snap = snapshots.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  if (order.paymentMethod !== "COD" || order.paymentStatus !== "COD - Due") {
    fail("यह COD Payment अब Due नहीं है। Refresh करके दोबारा जाँचें।", 409);
  }
  if (order.status !== "डिलीवर") {
    fail("COD भुगतान की पुष्टि केवल Order डिलीवर होने के बाद करें।", 409);
  }
  const now = timestampNow();
  await commitWrites(env, token, transaction, [
    updateWrite(ref, {
      paymentStatus: "COD - Paid",
      codPaidAt: now,
      codPaidConfirmedBy: user.uid,
      updatedAt: now
    }, ["paymentStatus", "codPaidAt", "codPaidConfirmedBy", "updatedAt"], snap.updateTime)
  ]);
  await sendPushToUser(env, order.userId, "COD भुगतान प्राप्त", "आपके Order का COD भुगतान Admin ने प्राप्त होने की पुष्टि कर दी है।", "./");
  return { orderId, paymentStatus: "COD - Paid" };
}

async function updateAdminOrderStatus(env, user, body) {
  if (!adminUser(user)) fail("Admin अनुमति जरूरी है।", 403);
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const next = cleanString(body.status, 40, "Order status");
  if (!/^[A-Za-z0-9_-]+$/.test(orderId) ||
      !["प्रोसेसिंग", "भेज दिया", "डिलीवर", "डिलीवरी असफल", "रद्द"].includes(next)) {
    fail("Order ID या status सही नहीं है।", 400);
  }
  if (next === "रद्द") {
    return cancelOrderAndRestoreStock(env, user, {
      orderId: orderId,
      reason: "Admin द्वारा रद्द"
    });
  }
  const token = await googleAccessToken(env);
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "orders", orderId);
  const snapshots = await batchGet(env, token, transaction, [ref]);
  const snap = snapshots.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  const current = String(order.status || "नया");
  const transitions = {
    "नया": ["प्रोसेसिंग"],
    "प्रोसेसिंग": ["भेज दिया", "डिलीवरी असफल"],
    "भेज दिया": ["डिलीवर", "डिलीवरी असफल"],
    "डिलीवरी असफल": ["भेज दिया"],
    "डिलीवर": [],
    "रद्द": []
  };
  if (!(transitions[current] || []).includes(next)) {
    fail("यह Order Status बदलाव अनुमत नहीं है। पहले वाला status: " + current, 409);
  }
  if (["UPI", "QR"].includes(order.paymentMethod) && order.paymentStatus !== "Verified") {
    fail("Online Payment Verified होने के बाद ही Order आगे बढ़ेगा।", 409);
  }
  const patch = { status: next, updatedAt: timestampNow() };
  await commitWrites(env, token, transaction, [
    updateWrite(ref, patch, ["status", "updatedAt"], snap.updateTime)
  ]);
  await sendPushToUser(env, order.userId, "Order Status अपडेट", "आपके Order का नया Status: " + next, "./");
  return { orderId: orderId, status: next };
}

async function updateSellerOrderStatus(env, user, body) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const next = cleanString(body.status, 40, "Order status");
  const allowed = ["नया", "तैयारी में", "भेजने के लिए तैयार", "भेज दिया"];
  if (!/^[A-Za-z0-9_-]+$/.test(orderId) || !allowed.includes(next)) {
    fail("Order ID या status सही नहीं है।", 400);
  }
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "orders", orderId);
  const snapshots = await batchGet(env, token, transaction, [ref]);
  const snap = snapshots.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  const ownsItem = (Array.isArray(order.items) ? order.items : [])
    .some(item => item && item.sellerId === user.uid);
  if (!ownsItem || !(Array.isArray(order.sellerIds) && order.sellerIds.includes(user.uid))) {
    fail("यह Order आपके Seller account का नहीं है।", 403);
  }
  if (["रद्द", "डिलीवर"].includes(order.status)) fail("यह Order बंद हो चुका है।", 409);
  if (!(order.paymentMethod === "COD" || order.paymentStatus === "Verified")) {
    fail("Admin payment Verified होने के बाद ही status बदला जा सकता है।", 409);
  }
  const currentSellerStatus = (order.sellerStatuses || {})[user.uid] || "नया";
  if (!sellerStatusTransitionAllowed(currentSellerStatus, next)) {
    fail("Seller Order status पीछे नहीं किया जा सकता। केवल आगे का status चुनें।", 409);
  }
  if (next === "भेज दिया" && !((order.sellerShipments || {})[user.uid] || {}).trackingId) {
    fail("पहले India Post Tracking Number सेव करें, उसके बाद ही Order को भेज दिया करें।", 409);
  }
  if (currentSellerStatus === next) {
    return { orderId: orderId, sellerStatus: next, unchanged: true };
  }
  const sellerStatuses = Object.assign({}, order.sellerStatuses || {}, { [user.uid]: next });
  const write = updateWrite(ref, {
    sellerStatuses: sellerStatuses
  }, ["sellerStatuses"], snap.updateTime);
  await commitWrites(env, token, transaction, [write]);
  await sendPushToUser(env, order.userId, "Order की तैयारी अपडेट", "Seller ने आपके Order की स्थिति अपडेट की है: " + next, "./");
  return { orderId: orderId, sellerStatus: next };
}

async function saveSellerIndiaPostTracking(env, user, body) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const trackingId = cleanString(body.trackingId, 30, "India Post tracking number").toUpperCase();
  if (!/^[A-Za-z0-9_-]+$/.test(orderId)) fail("Order ID सही नहीं है।", 400);
  if (!/^[A-Z0-9]{8,20}$/.test(trackingId)) {
    fail("India Post Consignment Number 8 से 20 अक्षरों/अंकों का सही भरें।", 400);
  }
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "orders", orderId);
  const snapshots = await batchGet(env, token, transaction, [ref]);
  const snap = snapshots.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  const ownsItem = (Array.isArray(order.items) ? order.items : [])
    .some(item => item && item.sellerId === user.uid);
  if (!ownsItem || !(Array.isArray(order.sellerIds) && order.sellerIds.includes(user.uid))) {
    fail("यह Order आपके Seller account का नहीं है।", 403);
  }
  if (["रद्द", "डिलीवर"].includes(order.status)) fail("बंद हो चुके Order की tracking नहीं बदली जा सकती।", 409);
  if (!(order.paymentMethod === "COD" || order.paymentStatus === "Verified")) {
    fail("Admin payment Verified होने के बाद ही dispatch कर सकते हैं।", 409);
  }
  const currentSellerStatus = (order.sellerStatuses || {})[user.uid] || "नया";
  if (!["भेजने के लिए तैयार", "भेज दिया"].includes(currentSellerStatus)) {
    fail("पहले Order को 'भेजने के लिए तैयार' करें।", 409);
  }
  const now = timestampNow();
  const sellerStatuses = Object.assign({}, order.sellerStatuses || {}, { [user.uid]: "भेज दिया" });
  const sellerShipments = Object.assign({}, order.sellerShipments || {});
  const shipment = {
    shippingProvider: "India Post",
    trackingId: trackingId,
    trackingUrl: "https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx",
    shippedAt: now
  };
  sellerShipments[user.uid] = shipment;
  const patch = { sellerShipments: sellerShipments, sellerStatuses: sellerStatuses };
  await commitWrites(env, token, transaction, [
    updateWrite(ref, patch, ["sellerShipments", "sellerStatuses"], snap.updateTime)
  ]);
  await sendPushToUser(env, order.userId, "आपका Order India Post से भेज दिया गया", "India Post Tracking Number: " + trackingId, "./");
  return { orderId: orderId, shippingProvider: "India Post", trackingId: trackingId, trackingUrl: shipment.trackingUrl, sellerStatus: "भेज दिया" };
}

async function getDeliveryOrders(env, user) {
  const token = await approvedRoleToken(env, user, "deliveryAgents", "Delivery Partner");
  const docs = await queryOrdersByField(env, token, "deliveryAgentId", "EQUAL", user.uid);
  const orders = docs.filter(({ fields: order }) =>
    canExposeFulfilmentDetails(order)
  ).map(({ id, fields: order }) => ({
    id: id,
    createdAt: clientDate(order.createdAt),
    status: String(order.status || "नया"),
    customerName: String(order.customerName || ""),
    phone: String(order.phone || ""),
    address: String(order.address || ""),
    pincode: String(order.pincode || ""),
    paymentMethod: String(order.paymentMethod || "COD"),
    paymentStatus: String(order.paymentStatus || "Pending"),
    trackingId: String(order.trackingId || ""),
    deliveryNote: String(order.deliveryNote || ""),
    items: (Array.isArray(order.items) ? order.items : []).map(item => ({
      name: String(item && item.name || "Product").slice(0, 100),
      quantity: Number(item && item.quantity || 1)
    }))
  }));
  orders.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { orders: orders };
}

async function updateDeliveryStatus(env, user, body) {
  const token = await approvedRoleToken(env, user, "deliveryAgents", "Delivery Partner");
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const next = cleanString(body.status, 40, "Delivery status");
  const note = cleanString(body.note, 300, "Delivery note");
  if (!/^[A-Za-z0-9_-]+$/.test(orderId) || note.length < 5 ||
      !["भेज दिया", "डिलीवर", "डिलीवरी असफल"].includes(next)) {
    fail("Delivery status या note सही भरें।", 400);
  }
  const transaction = await beginTransaction(env, token);
  const ref = docName(env, "orders", orderId);
  const snapshots = await batchGet(env, token, transaction, [ref]);
  const snap = snapshots.get(ref);
  if (!snap) fail("Order नहीं मिला।", 404);
  const order = snap.fields || {};
  if (order.deliveryAgentId !== user.uid) fail("यह Order आपको assign नहीं है।", 403);
  if (!(order.paymentMethod === "COD" || order.paymentStatus === "Verified")) {
    fail("Payment verification के बाद ही delivery update हो सकती है।", 409);
  }
  const validTransition =
    (next === "भेज दिया" && ["प्रोसेसिंग", "डिलीवरी असफल"].includes(order.status)) ||
    (["डिलीवर", "डिलीवरी असफल"].includes(next) && order.status === "भेज दिया");
  if (!validTransition) fail("यह Delivery status transition अभी मान्य नहीं है।", 409);
  const now = timestampNow();
  const patch = {
    status: next,
    deliveryNote: note,
    deliveryUpdatedAt: now
  };
  const updateMask = ["status", "deliveryNote", "deliveryUpdatedAt"];
  if (next === "डिलीवर" && order.paymentMethod === "COD") {
    if (body.cashCollected !== true || order.paymentStatus !== "COD - Due") {
      fail("COD ऑर्डर पूरा करने से पहले ग्राहक से पूरी रकम मिलने की पुष्टि जरूरी है।", 409);
    }
    patch.paymentStatus = "COD - Paid";
    patch.codCollectedAt = now;
    patch.codCollectedBy = user.uid;
    updateMask.push("paymentStatus", "codCollectedAt", "codCollectedBy");
  }
  const writes = [updateWrite(ref, patch, updateMask, snap.updateTime)];
  if (next === "डिलीवर") {
    const sellerIds = Array.isArray(order.sellerIds) ? order.sellerIds.filter(id => /^[A-Za-z0-9_-]{1,128}$/.test(String(id))) : [];
    const sellerRefs = sellerIds.map(id => docName(env, "sellers", id));
    const payoutRefs = sellerIds.map(id => docName(env, "sellerPayouts", settlementDocumentId(orderId, id)));
    const related = await batchGet(env, token, transaction, sellerRefs.concat(payoutRefs));
    for (const sellerId of sellerIds) {
      const payoutRef = docName(env, "sellerPayouts", settlementDocumentId(orderId, sellerId));
      if (related.get(payoutRef)) continue;
      const gross = settlementGross(order, sellerId);
      if (gross <= 0) continue;
      const seller = related.get(docName(env, "sellers", sellerId))?.fields || {};
      const rate = settlementRate(order, sellerId, seller, null);
      const commission = rate === null ? null : Math.round(gross * rate) / 100;
      const net = rate === null ? null : Math.round((gross - commission) * 100) / 100;
      writes.push(createWrite(payoutRef, {
        orderId: orderId, sellerId: sellerId, grossAmount: gross,
        commissionRate: rate, commissionAmount: commission, netAmount: net,
        status: rate === null ? "rate_required" : "pending",
        createdAt: now, currency: "INR"
      }));
    }
  }
  await commitWrites(env, token, transaction, writes);
  await sendPushToUser(env, order.userId, next === "डिलीवर" ? "Order डिलीवर हो गया" : "Delivery Status अपडेट", "आपके Order का नया Status: " + next, "./");
  return {
    orderId: orderId,
    status: next,
    paymentStatus: patch.paymentStatus || order.paymentStatus || "Verified"
  };
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);
    const origin = request.headers.get("Origin") || "";
    if (origin && !allowedOrigins(env).includes(origin)) {
      return jsonResponse({ ok: false, error: "Origin not allowed." }, 403, headers);
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return jsonResponse({
        ok: true,
        service: "BharatMart Spark-compatible API",
        version: API_VERSION,
        project: env.FIREBASE_PROJECT_ID || "not-configured"
      }, 200, headers);
    }
    if (request.method === "GET" && url.pathname === "/diagnostics/firestore") {
      try {
        const token = await googleAccessToken(env);
        const response = await fetch(
          "https://firestore.googleapis.com/v1/projects/" +
          encodeURIComponent(env.FIREBASE_PROJECT_ID) + "/databases/(default)",
          { headers: { "Authorization": "Bearer " + token } }
        );
        if (!response.ok) {
          console.error("Firestore diagnostic failed", response.status);
          fail(response.status === 403
            ? "Firestore permission denied for the backend service account."
            : "Firestore database connection check failed.", response.status >= 500 ? 503 : response.status);
        }
        const database = await response.json().catch(() => ({}));
        return jsonResponse({
          ok: true,
          firestore: "connected",
          project: env.FIREBASE_PROJECT_ID,
          database: database.name || "(default)"
        }, 200, headers);
      } catch (error) {
        console.error("Firestore diagnostic error", error && error.stack ? error.stack : error);
        const status = error instanceof HttpError ? error.status : 500;
        const message = error instanceof HttpError ? error.message : "Firestore connection check failed.";
        return jsonResponse({ ok: false, error: message }, status, headers);
      }
    }
    if (request.method !== "POST" || !["/checkout", "/cancel", "/create-review", "/seller-orders", "/seller-order-status", "/seller-india-post-tracking", "/admin-order-status", "/admin-mark-cod-paid", "/seller-finance", "/admin-finance", "/admin-set-commission", "/admin-mark-settlement-paid", "/delivery-orders", "/delivery-status", "/create-return-request", "/customer-returns", "/seller-returns", "/seller-confirm-return", "/seller-decide-return", "/admin-refunds", "/admin-refund-complete", "/notification-register", "/notification-unregister", "/notify-payment-verified", "/notify-refund-completed"].includes(url.pathname)) {
      return jsonResponse({ ok: false, error: "Route not found." }, 404, headers);
    }
    try {
      const user = await verifyFirebaseUser(request, env);
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") fail("Invalid JSON request.", 400);
      const handlers = {
        "/checkout": () => createCheckoutOrder(request, env, user, body),
        "/cancel": () => cancelOrderAndRestoreStock(env, user, body),
        "/create-review": () => createCustomerReview(env, user, body),
        "/seller-orders": () => getSellerOrders(env, user),
        "/seller-order-status": () => updateSellerOrderStatus(env, user, body),
        "/seller-india-post-tracking": () => saveSellerIndiaPostTracking(env, user, body),
        "/admin-order-status": () => updateAdminOrderStatus(env, user, body),
        "/admin-mark-cod-paid": () => adminMarkCodPaid(env, user, body),
        "/seller-finance": () => getSellerFinance(env, user),
        "/admin-finance": () => getAdminFinance(env, user),
        "/admin-set-commission": () => setAdminCommission(env, user, body),
        "/admin-mark-settlement-paid": () => markAdminSettlementPaid(env, user, body),
        "/delivery-orders": () => getDeliveryOrders(env, user),
        "/delivery-status": () => updateDeliveryStatus(env, user, body),
        "/create-return-request": () => createCustomerReturnRequest(env, user, body),
        "/customer-returns": () => getCustomerReturns(env, user),
        "/seller-returns": () => getSellerReturns(env, user),
        "/seller-confirm-return": () => confirmSellerReturn(env, user, body),
        "/seller-decide-return": () => decideSellerReturn(env, user, body),
        "/admin-refunds": () => getAdminRefunds(env, user),
        "/admin-refund-complete": () => completeAdminRefund(env, user, body),
        "/notification-register": () => registerNotificationToken(env, user, body),
        "/notification-unregister": () => unregisterNotificationToken(env, user, body),
        "/notify-payment-verified": () => notifyPaymentVerified(env, user, body),
        "/notify-refund-completed": () => notifyRefundCompleted(env, user, body)
      };
      const result = await handlers[url.pathname]();
      return jsonResponse(Object.assign({ ok: true }, result), 200, headers);
    } catch (error) {
      console.error("BharatMart API error", error && error.stack ? error.stack : error);
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError
        ? error.message
        : "Server में समस्या आई है। थोड़ी देर बाद दोबारा कोशिश करें।";
      return jsonResponse({ ok: false, error: message }, status, headers);
    }
  }
};
