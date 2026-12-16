# BharatMart

BharatMart is a Hindi-first shopping PWA built with HTML, CSS, JavaScript and Firebase Authentication / Cloud Firestore.

## Current app features

- Mobile-first storefront with refreshed shopping header, promotional hero, trust strip, category browsing and product cards
- Product browsing, categories, search, price sorting, wishlist and cart
- Optional public HTTPS product image URLs for admin and seller product submissions (emoji fallback remains available)
- Firebase email/password login and account creation
- Seller application and product submission for admin approval
- Admin product, seller and order management
- Cash on Delivery checkout
- Installable PWA shell

## Firestore security rules

The `firestore.rules` file is the security policy for the current app data model:

- Public visitors can read approved products.
- Signed-in sellers can read their own seller record and products.
- Only approved sellers can submit products, and submissions start as `pending`.
- Only the configured admin can approve/reject products and sellers, create admin products, and manage orders.
- Customers can create orders only for their own Firebase Auth UID and read only their own orders.
- Unlisted collections are denied by default.

### Publish the rules

1. Open the Firebase project used by the app: `bharatmart-26a2f`.
2. Open **Firestore Database → Rules** in the Firebase Console.
3. Copy the complete contents of `firestore.rules` into the Rules editor.
4. Confirm that the admin UID in the rules matches `ADMIN_UID` in `index.html`.
5. Click **Publish**.

Do not replace the rules with test mode or public read/write access. Test customer checkout, seller application, seller product submission, and admin approval after publishing.

## Important deployment notes

- The Firebase web config in `index.html` identifies the Firebase project; it is not a service-account credential. Never put Firebase Admin SDK private keys or service-account JSON in client-side files.
- The app currently supports Cash on Delivery only. Online payments, shipment integrations, direct device photo uploads, and production-grade order notifications need separate provider setup and testing.
- Product photos currently use an optional publicly reachable HTTPS image URL. This is not a file-upload feature; configure Firebase Storage and its security rules before enabling direct photo uploads.
- The app's admin identity is currently tied to the Firebase Auth UID configured as `ADMIN_UID` in `index.html` and mirrored in `firestore.rules`. Keep these values synchronized.
- This repository uses a static PWA structure. A Firebase CLI `firebase.json` deployment configuration is not currently present.
