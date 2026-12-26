const API_VERSION = "1.1.1";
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
    scope: "https://www.googleapis.com/auth/datastore",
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
  for (const id of sellerIds) {
    const seller = sellersRead.get(docName(env, "sellers", id));
    if (!seller || seller.fields.status !== "approved") {
      fail("इस product का Seller अभी approved नहीं है।", 409);
    }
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

async function queryOrdersByField(env, token, fieldPath, op, value) {
  const rows = await firestoreRequest(env, token, ":runQuery", {
    structuredQuery: {
      from: [{ collectionId: "orders" }],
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

function clientDate(value) {
  return value instanceof Date ? value.toISOString() :
    (typeof value === "string" ? value : "");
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
    const paymentReady = order.paymentMethod === "COD" || order.paymentStatus === "Verified";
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
      items: items
    };
  }).filter(Boolean);
  orders.sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
  return { orders: orders };
}

async function updateSellerOrderStatus(env, user, body) {
  const token = await approvedRoleToken(env, user, "sellers", "Seller");
  const orderId = cleanString(body.orderId, 128, "Order ID");
  const next = cleanString(body.status, 40, "Order status");
  const allowed = ["नया", "तैयारी में", "भेजने के लिए तैयार", "भेज दिया", "डिलीवर"];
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
  const write = updateWrite(ref, {
    sellerStatuses: { [user.uid]: next }
  }, ["sellerStatuses." + user.uid], snap.updateTime);
  await commitWrites(env, token, transaction, [write]);
  return { orderId: orderId, sellerStatus: next };
}

async function getDeliveryOrders(env, user) {
  const token = await approvedRoleToken(env, user, "deliveryAgents", "Delivery Partner");
  const docs = await queryOrdersByField(env, token, "deliveryAgentId", "EQUAL", user.uid);
  const orders = docs.filter(({ fields: order }) =>
    order.paymentMethod === "COD" || order.paymentStatus === "Verified"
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
  const write = updateWrite(ref, patch, updateMask, snap.updateTime);
  await commitWrites(env, token, transaction, [write]);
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
    if (request.method !== "POST" || !["/checkout", "/cancel", "/seller-orders", "/seller-order-status", "/delivery-orders", "/delivery-status"].includes(url.pathname)) {
      return jsonResponse({ ok: false, error: "Route not found." }, 404, headers);
    }
    try {
      const user = await verifyFirebaseUser(request, env);
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") fail("Invalid JSON request.", 400);
      const handlers = {
        "/checkout": () => createCheckoutOrder(request, env, user, body),
        "/cancel": () => cancelOrderAndRestoreStock(env, user, body),
        "/seller-orders": () => getSellerOrders(env, user),
        "/seller-order-status": () => updateSellerOrderStatus(env, user, body),
        "/delivery-orders": () => getDeliveryOrders(env, user),
        "/delivery-status": () => updateDeliveryStatus(env, user, body)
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
