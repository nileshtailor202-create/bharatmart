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
- Seller product listings, stock management and order fulfilment status
- Delivery partner applications, assignment, customer calling, directions, delivery updates and failure reasons

## Secure checkout backend

The callable `createCheckoutOrder` in `functions/index.js` creates orders through a Firestore transaction. It re-reads approved products, validates current prices and stock, checks seller approval and coupon eligibility, reserves each UTR using a private transaction lock, decrements stock and creates the order in the same transaction.

The callable `cancelOrderAndRestoreStock` cancels eligible orders, restores their stock exactly once, and creates a Refund Pending record when a previously Verified UPI/QR order is cancelled. Rejected online payments also use this flow so reserved stock is returned.

The storefront intentionally does not create order documents directly. The Firestore client rule for order creation is denied; the trusted Firebase Admin SDK function creates the order. Do not re-enable direct client order creation or allow customers to update product stock.

### Deploy the callable function

This repository is configured for Firebase project `bharatmart-26a2f`. From the repository root, in a local terminal with Node.js 22 and Firebase CLI installed:

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only functions --project bharatmart-26a2f
```

The function is deployed in `asia-south1`. The Firebase Cloud Functions deployment requires the project to use the Blaze billing plan. Configure budget alerts before enabling production traffic.

### Firestore rules

The complete policy is in `firestore.rules`. It protects products, sellers, customers, orders, payment verification, delivery updates, support tickets and returns/refunds. Publish the complete file in **Firebase Console → Firestore Database → Rules** only after reviewing the final version. Never replace rules with test mode or public read/write access.

## Important limitations

- UPI ID and QR are payment instructions, not a payment gateway. Admin must verify the actual bank/UPI transaction before marking an online order Verified.
- Refund status and Transaction ID are records only. The actual money transfer must be completed in the bank/UPI app by the admin.
- No courier provider API, automatic shipping labels, automatic bank verification, direct photo upload, or automated SMS/email/push provider has been connected.
- Product images use public HTTPS image URLs with an emoji fallback. Direct device photo uploads need Firebase Storage and separate Storage Rules.
- The admin account is tied to the Firebase Auth UID configured as `ADMIN_UID` in `index.html` and mirrored in `firestore.rules`. Keep both values synchronized.
- Never place Firebase Admin service-account credentials in this public repository or in client-side files.
