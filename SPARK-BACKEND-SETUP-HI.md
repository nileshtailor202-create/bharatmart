# BharatMart Spark Backend — Hindi Setup

यह Worker Firebase Spark plan के साथ Checkout और Cancellation चलाने के लिए है। यह browser से सीधे Order या Stock लिखने की अनुमति नहीं देता। Worker Firebase ID token verify करता है, फिर service-account identity से Firestore transaction चलाता है।

## 1. Worker को Cloudflare पर deploy करें

1. Cloudflare Dashboard खोलें: https://dash.cloudflare.com/
2. **Workers & Pages → Create application → Connect to Git** चुनें।
3. GitHub से `nileshtailor202-create/bharatmart` repository जोड़ें।
4. Worker का नाम बिल्कुल `bharatmart-spark-api` रखें।
5. Root directory / project path `cloudflare-worker` चुनें।
6. Wrangler config `wrangler.toml` को इस्तेमाल करें और deploy करें।
7. Deploy के बाद Cloudflare जो `https://....workers.dev` URL दिखाएगा, उसे नोट करें।

Cloudflare Workers GitHub repository से push पर automatic deployment कर सकता है। विवरण: https://developers.cloudflare.com/workers/ci-cd/builds/

## 2. Google service account बनाएं

1. Google Cloud Console में उसी project `bharatmart-26a2f` को चुनें: https://console.cloud.google.com/
2. **IAM & Admin → Service Accounts → Create Service Account** खोलें।
3. नाम रखें `bharatmart-worker`।
4. इस service account को project पर **Cloud Datastore User** role दें।
5. Service account की **Keys → Add key → Create new key → JSON** से JSON key डाउनलोड करें।

यह JSON key बहुत संवेदनशील है। इसे GitHub, वेबसाइट, या ChatGPT chat में कभी paste न करें।

## 3. Secret Cloudflare में सेव करें

1. Cloudflare Dashboard → Workers & Pages → `bharatmart-spark-api` खोलें।
2. **Settings → Variables and Secrets** में जाएँ।
3. **Add → Secret** चुनें।
4. Name: `GOOGLE_SERVICE_ACCOUNT_JSON`
5. Value: डाउनलोड की गई JSON key की पूरी सामग्री paste करें।
6. Save करें और Worker को redeploy करें।

JSON key को साधारण Text variable नहीं, **Secret** के रूप में ही रखें।

## 4. Website को Worker URL से जोड़ें

1. Cloudflare Worker का पूरा URL खोलें और अंत में `/health` जोड़ें।
2. जवाब में `"ok": true` और `"service": "BharatMart Spark-compatible API"` आना चाहिए।
3. GitHub repository में `backend-config.js` खोलें।
4. खाली URL को अपने Worker URL से बदलें। उदाहरण:

```js
window.BHARATMART_API_BASE = "https://bharatmart-spark-api.YOUR-ACCOUNT.workers.dev";
```

URL के अंत में `/checkout` या `/cancel` न जोड़ें। Save/commit करें। GitHub Pages website नए code के साथ update होगी।

## 5. Firestore Rules

इस backend flow के लिए customer Order create permission खुली करने की जरूरत नहीं है। Existing `firestore.rules` में `orders` का `allow create: if false;` वैसा ही रखें। Customer को products stock या payment UTR claim सीधे लिखने की permission न दें।

## क्या Worker करता है?

- UPI, QR और COD checkout validation।
- Product की live price, approved status, stock और seller approval की server-side जाँच।
- Coupon expiry, minimum order और usage limit की जाँच।
- UPI/QR UTR की SHA-256 claim से duplicate रोकना।
- Stock decrement, coupon use increment और Order creation एक Firestore transaction में।
- Customer/Admin cancellation पर stock restore और verified online orders के लिए refund-pending record।
- Customer identity Firebase ID token के signature और project claims से verify होती है।

**Payment की सीमा:** UPI ID और QR payment अपने-आप bank से confirm नहीं होते। Admin को बैंक/UPI app में UTR देखकर ही New Payments में Verify करना है। Refund status भी record है; वास्तविक पैसा Admin को UPI/Bank से भेजना होगा।

## Free plan की सीमाएँ

Cloudflare Workers Free में वर्तमान documentation के अनुसार 100,000 requests/day और 10 ms CPU time/request की सीमा है। Quota पार होने पर Worker requests fail हो सकती हैं। मौजूदा सीमा: https://developers.cloudflare.com/workers/platform/limits/

Firebase ID token verification का आधार: https://firebase.google.com/docs/auth/admin/verify-id-tokens

## सुरक्षा जाँच

- Service-account JSON केवल Cloudflare Secret में रखें।
- जरूरत न होने पर service account का key rotate/revoke करें।
- Worker URL public हो सकता है; हर Checkout/Cancel request में valid Firebase ID token आवश्यक है।
- कोई वास्तविक UPI/card charge इस Worker से नहीं होता।
- Production में test order, duplicate UTR, insufficient stock, coupon limit, customer cancel, admin reject और verified-payment refund record सभी अलग-अलग जाँचें।
