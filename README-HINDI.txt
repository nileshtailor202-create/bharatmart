BHARATMART STARTER PROJECT — SETUP GUIDE (Hindi)

Is ZIP mein ye files hain:
1. index.html — website ka structure
2. style.css — responsive design
3. app.js — search, category filters, cart, login, seller submission, pending approval UI
4. firebase-config.js — Firebase web configuration
5. firestore.rules — starter Firestore security rules

ZAROORI: Ye BharatMart ka starter project hai, Flipkart ka exact clone nahi. Ismein sample/demo products dikhte hain. Live orders, payments, shipping, returns, product images upload, OTP, coupons aur full order tracking ke liye alag secure backend/integrations chahiye.

STEP 1 — GitHub par files upload karein
- Apne BharatMart GitHub repository mein jayein.
- Purani index.html ko replace karein.
- Is ZIP se index.html, style.css, app.js, firebase-config.js upload karein.
- README-HINDI.txt aur firestore.rules ko website ke root mein rakhna zaroori nahi; rules ko Firebase Console mein paste karna hai.

STEP 2 — Firebase config set karein
- Firebase Console > Project settings (gear icon) > General > Your apps > Web app.
- Firebase config se apiKey aur appId ki asli values copy karein.
- firebase-config.js mein:
  apiKey: "PASTE_YOUR_FIREBASE_API_KEY_HERE"
  appId: "PASTE_YOUR_FIREBASE_APP_ID_HERE"
  in dono placeholder values ko asli values se replace karein.
- Project ID aur baaki values apne Firebase project se match karein. Andaza laga kar API key mat likhein.

STEP 3 — Email/Password login enable karein
- Firebase Console > Authentication > Sign-in method > Email/Password enable karein.

STEP 4 — Admin UID set karein
- Firebase Console > Authentication > Users mein admin account kholein aur UID copy karein.
- Firestore Console > Rules mein firestore.rules ka content paste karne se pehle
  'PASTE_ADMIN_UID_HERE' ko us admin account ke exact UID se replace karein.
- Publish karein.
- Kisi ka email/phone number UID ki jagah na dalein. UID Authentication > Users mein milta hai.

SECURITY NOTE
- Admin UID ko kabhi public chat ya public repo mein share na karein; Firestore rules mein rakhne par bhi rules ka kaam access control hai, lekin production marketplace ke liye custom claims + trusted server/admin SDK behtar hai.
- Rules mein public write access nahi hai. Isliye UID/config galat hua to permission error aa sakta hai.
- Firestore database pehle create hona chahiye.

STEP 5 — Test
- GitHub Pages site kholein; zaroorat ho to refresh karein.
- Demo products bina Firebase ke bhi dikh sakte hain, lekin login, seller submissions aur admin review ke liye config/rules sahi hone chahiye.
- Agar login API key error aaye, firebase-config.js mein apiKey/appId aur Firebase authorized domains check karein.
- Agar Missing or insufficient permissions aaye, admin UID, collection rules, login state aur Firestore database check karein.

LIMITATION
- Starter app ke demo products sirf sample hain; unhe real inventory na samjhein.
- Product approval, seller approval aur real user data ke liye Firebase setup required hai.


MARKETPLACE UPGRADE (December 2026)

New files:
- marketplace-enhancements.js — Product comparison (up to 3 products), supported-browser voice search, price filters, feature hub, Trending / New Arrivals / Festival collection pages.
- delivery-dashboard.html — Delivery Partner login/application and assigned-order status updates.
- admin-delivery.js — Admin approval of delivery partners and assignment of orders.
- seller-bulk-import.js — CSV bulk product listing for approved sellers.

IMPORTANT FIREBASE STEP:
1. Firebase Console खोलें: https://console.firebase.google.com/
2. BharatMart project > Firestore Database > Rules खोलें।
3. Repository की firestore.rules file का पूरा latest content Rules editor में paste करें और Publish दबाएँ।
4. Admin dashboard में Orders खोलें। Delivery Partner application approve करें, फिर order को approved partner से assign करें। Assign होने पर नया order Processing में चला जाएगा।
5. Seller Dashboard > Bulk Upload में दिए गए CSV template के format में products import करें। सभी imported products Admin approval के बाद ही live होंगे।

CURRENT INTEGRATION LIMITS:
- Store checkout अभी Cash on Delivery तक सीमित है। UPI/cards/EMI/BNPL के लिए payment gateway, server-side order verification और webhook configuration चाहिए।
- Courier API, automatic shipping labels, live GPS, SMS/WhatsApp/email notifications, wallet ledger, cashback, seller payout/commission settlement, return pickup और automated refunds अभी third-party provider तथा trusted backend setup के बिना active नहीं हैं।
- Voice Search केवल उन browsers में चलेगा जिनमें Web Speech API उपलब्ध है।
- Product comparison और price filters storefront catalog पर काम करते हैं। Demo products sample हैं; demo items से वास्तविक orders नहीं बनते।
- CSV bulk import केवल logged-in और Admin-approved Seller account से किया जा सकता है।
- Delivery Partner approval/assignment के लिए ऊपर दी गई नई Firestore Rules publish करना जरूरी है। Repository में rules file बदलने से Firebase Console के live rules अपने-आप publish नहीं होते।


EXPERIENCE UPGRADE (December 2026)
- Storefront में persistent Dark/Light Mode, branded splash screen और supported browser में PWA Install button जोड़ा गया।
- Help Centre में Customer Support Ticket और Returns page में delivered order आधारित Return Request जोड़ा गया।
- Admin Dashboard में Support & Returns tab जोड़ा गया जहाँ status बदला जा सकता है और customer reply सेव किया जा सकता है।
- इन दो workflows के लिए firestore.rules में supportTickets और returnRequests की owner/admin scoped security rules जोड़ी गई हैं।
- IMPORTANT: Firebase Console > Firestore Database > Rules में repository की नई firestore.rules file paste करके Publish करना जरूरी है। GitHub पर rules file बदलने से Firebase के live rules अपने-आप नहीं बदलते।
- Dark/Light Mode preference storefront, Admin Dashboard और Seller Dashboard में साझा रहती है।
- ऑनलाइन पेमेंट अभी भी चालू नहीं है; checkout Cash on Delivery तक सीमित है और payment gateway + trusted server setup आवश्यक है।
