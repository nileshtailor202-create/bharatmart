# BharatMart

BharatMart is a Hindi-first shopping PWA built with HTML, CSS, JavaScript, Firebase Authentication, Cloud Firestore and Firebase Cloud Functions.

## Customer features

- Responsive storefront, category browsing, search, product detail pages, wishlist and cart
- Firebase email/password authentication and account profile
- Delivery address, UPI, QR and Cash on Delivery checkout options
- Coupon validation against Firestore, including expiry, minimum order and global usage caps
- Order history, delivery tracking, cancellation of new orders, return requests and refund status history
- UPI/QR payments remain pending until an admin checks the actual bank/UPI transaction and marks the order Verified

## Admin, seller and delivery features

- Admin product and seller approvals, inventory controls, order status management, courier tracking ID and homepage banner management
- Admin New Payments queue for manual UTR review
- Support tickets, return requests and refund record management
- Seller product listings, stock management, order fulfilment status, commission rates and a manual settlement ledger (actual bank/UPI transfers remain admin-operated)
- Delivery partner applications, assignment, customer calling, directions, delivery updates and failure reasons

## Spark-plan secure backend (recommended)

A Cloudflare Worker implementation is provided in `cloudflare-worker/` for Firebase Spark projects. It verifies Firebase ID tokens, validates the live product/seller/coupon/UTR data, and commits Order + stock + coupon + UTR claim writes atomically through the Firestore REST API using a Google service-account identity.

The storefront and Admin Dashboard call this Worker when `backend-config.js` contains its `workers.dev` base URL. If the URL is blank, the client retains the legacy Firebase Cloud Functions fallback (which requires Blaze). **Do not open direct customer Order creation or product stock writes in Firestore Rules.**

Deployment and secure-secret instructions are in [SPARK-BACKEND-SETUP-HI.md](./SPARK-BACKEND-SETUP-HI.md). The service-account JSON belongs only in Cloudflare Worker Secrets as `GOOGLE_SERVICE_ACCOUNT_JSON`; never commit or share that key.

## Secure checkout backend

The callable `createCheckoutOrder` in `functions/index.js` creates orders through a Firestore transaction. It re-reads approved products, validates current prices and stock, checks seller approval and coupon eligibility, reserves each UTR using a private transaction lock, decrements stock and creates the order in the same transaction.

The callable `cancelOrderAndRestoreStock` cancels eligible orders, restores their stock exactly once, and creates a Refund Pending record when a previously Verified UPI/QR order is cancelled. Rejected online payments also use this flow so reserved stock is returned.

The storefront intentionally does not create order documents directly. The Firestore client rule for order creation is denied; the trusted Firebase Admin SDK function creates the order. Do not re-enable direct client order creation or allow customers to update product stock.

### Optional legacy Cloud Functions deployment (Blaze only)

This repository is configured for Firebase project `bharatmart-26a2f`. From the repository root, in a local terminal with Node.js 22 and Firebase CLI installed:

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only functions --project bharatmart-26a2f
```

The function is deployed in `asia-south1`. This is an alternative for projects that have already enabled Blaze billing. Spark-plan projects should use the Cloudflare Worker path above instead. Configure budget alerts before enabling production traffic.

### Firestore rules

The complete policy is in `firestore.rules`. It protects products, sellers, customers, orders, payment verification, delivery updates, support tickets and returns/refunds. Publish the complete file in **Firebase Console → Firestore Database → Rules** only after reviewing the final version. Never replace rules with test mode or public read/write access.

## Important limitations

- UPI ID and QR are payment instructions, not a payment gateway. Admin must verify the actual bank/UPI transaction before marking an online order Verified.
- Refund status and Transaction ID are records only. The actual money transfer must be completed in the bank/UPI app by the admin.
- Seller commission and settlement ledger are implemented; the Admin records a payout only after the real bank/UPI transfer and enters its reference. The app does not transfer money automatically.
- No automatic UPI/card gateway verification or refund transfer, courier provider API, shipping labels/live tracking, direct photo upload, or automated SMS/email/push provider has been connected.
- Reviews require a delivered, fully paid order; each customer can review a product once. Client-side review creation is denied by Firestore Rules and routed through the authenticated Worker.
- Product images use public HTTPS image URLs with an emoji fallback. Direct device photo uploads need Firebase Storage and separate Storage Rules.
- The admin account is tied to the Firebase Auth UID configured as `ADMIN_UID` in `index.html` and mirrored in `firestore.rules`. Keep both values synchronized.
- Never place Firebase Admin service-account credentials in this public repository or in client-side files.
