BHARATMART — वर्तमान प्रोजेक्ट गाइड (Hindi)

यह repository BharatMart की responsive shopping website / PWA है।

मुख्य फाइलें:
- index.html — Customer storefront, product browsing, cart, checkout और order history
- admin-dashboard.html — Advanced Admin Panel और New Payments
- seller-dashboard.html — Seller Panel
- delivery-dashboard.html — Delivery Partner Panel
- firestore.rules — Firebase Firestore security rules
- cloudflare-worker/ — Firebase Spark Plan के लिए trusted checkout/cancel backend
- backend-config.js — Cloudflare Worker का URL यहाँ सेट होता है
- backend-client.js — Website और Admin को trusted backend से जोड़ता है

## Firebase setup
Firebase project: bharatmart-26a2f
Authentication में Email/Password enabled होना चाहिए। Website की Firebase config public web config है; इसे service-account key न समझें।

## Spark Free Plan पर Checkout चालू करना
1. `SPARK-BACKEND-SETUP-HI.md` को खोलें और उसके सभी steps पूरे करें।
2. Cloudflare Worker deploy करें।
3. Google Cloud service account को `Cloud Datastore User` role दें।
4. उसकी JSON key केवल Cloudflare Worker Secret `GOOGLE_SERVICE_ACCOUNT_JSON` में रखें। इसे GitHub या chat में कभी न डालें।
5. Worker URL को `backend-config.js` में सेट करें।
6. Worker के `/health` endpoint पर `ok: true` देखकर पुष्टि करें।

Cloud Functions वाला पुराना backend `functions/` folder में रखा है; उसे deploy करने के लिए Firebase Blaze billing चाहिए। Spark project में Cloudflare Worker वाला तरीका इस्तेमाल करें।

## Firestore Rules
Repository की मौजूदा `firestore.rules` में ग्राहक के लिए direct Order creation बंद है। इसे खुला न करें और customer को product stock लिखने की अनुमति न दें। GitHub पर Rules file बदलने से Firebase Console के live Rules अपने-आप update नहीं होते।

## Payment और Order की वास्तविक सीमाएँ
- UPI ID और QR payment instructions हैं; bank से automatic payment confirmation नहीं।
- UPI/QR के UTR को Admin को वास्तविक बैंक/UPI app में देखकर ही Verify करना है।
- COD में डिलीवरी पर भुगतान किया जाता है।
- Refund का status/transaction ID app में track होता है; वास्तविक refund Admin को बैंक/UPI ऐप से भेजना होगा।
- Seller Commission और Settlement Ledger उपलब्ध है: Admin commission rate सेट कर सकता है और वास्तविक Bank / UPI transfer के बाद transaction reference के साथ payout Paid दर्ज कर सकता है। App अपने-आप पैसा transfer नहीं करता।
- Automatic UPI/Card gateway confirmation, automatic refund transfer, courier-provider API, shipping labels/live tracking, OTP/SMS/WhatsApp/email/push provider अभी connected नहीं हैं.
- Review केवल Delivered और पूरा भुगतान हुए order के खरीदार दे सकते हैं; एक ग्राहक एक Product पर एक Review दे सकता है। नई Rules में direct client review creation बंद है।
- Product image URL इस्तेमाल किए जा सकते हैं; device से photo upload के लिए अलग secure Storage setup चाहिए।

## Publish के बाद जाँचें
- Customer login / logout
- Admin login और Products / Sellers approvals
- Seller login, product listing और stock update
- Customer cart और प्रत्येक payment method का Checkout test
- Same UTR दोबारा डालने पर rejection
- Insufficient stock पर checkout rejection
- Customer cancellation पर Stock restoration
- Admin payment rejection और verified-order cancellation
- Delivery assignment और payment verified होने के बाद ही dispatch
- Return / refund record और Admin status

Testing के लिए COD और test products इस्तेमाल करें। UPI/QR जाँचने के लिए वास्तविक पैसा न भेजें; असली ग्राहक का भुगतान आए तो बैंक/UPI ऐप में पुष्टि के बाद ही Admin Verify करे।
