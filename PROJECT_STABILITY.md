# Al Fatiha Online Shop — Permanent Project Stability & Regression Prevention Rule

## MANDATORY PERMANENT DEVELOPMENT RULE

> **"Do not modify unrelated files or working features. Before completing any task, verify that authentication, admin access, product publishing, image upload, product display, order creation, order status updates, reseller wallet logic, payment integrations, courier integrations, and mobile responsive layout still work."**

---

## 1. Non-Destructive Development Protocol

1. **Minimal-Scope Modification:**
   - Every code change must be restricted to the exact files and functions required by the user's request.
   - Do **not** rewrite entire service files or replace working components when adding a feature or fixing an isolated bug.
2. **Firebase Configuration Lock (Phase 6 Protection):**
   - Never alter `projectId` (`imagined-garden-1ggh3`), `firestoreDatabaseId` (`ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`), or `storageBucket` (`imagined-garden-1ggh3.firebasestorage.app`) in `/firebase-applet-config.json`.
   - Never remove or weaken `isAdmin()` in `/firestore.rules` or `isAuthorizedAdmin()` in `/storage.rules`.
   - Never add fields to Firestore `setDoc` / `updateDoc` calls without verifying that those exact field names are permitted by the corresponding `hasOnly([...])` validator in `/firestore.rules`.
3. **Mobile 3-Column Product Grid Lock:**
   - Never remove `.mobile-product-grid-3col` (`grid-template-columns: repeat(3, minmax(0, 1fr))`) from `/src/index.css` or `grid-cols-3` from `/src/components/products/ProductGrid.tsx` and `/src/components/views/FavoritesView.tsx`.

---

## 2. Dependency-Aware Feature Protection Matrix

Before modifying any file below, consult its dependent features and run `npm run verify:stability` after editing:

| Modified File / Module | Dependent Baseline Features to Re-Verify |
| :--- | :--- |
| `firebase-applet-config.json` | All 19 Features (Auth, Firestore, Storage, Admin, Orders, Wallet) |
| `firestore.rules` | Features #1–#19 (Schema & RBAC enforcement across all 20 collections) |
| `storage.rules` | Feature #4 (Product Image Uploads), Feature #15 (Banner Management), Feature #17 (Support/Payment Proofs) |
| `src/services/firebaseClient.ts` | Feature #1 (Auth), Feature #8 (Checkout), Feature #9 (Order Creation), Feature #12 (Reseller Dashboard), Feature #13 (Wallet & Withdrawal) |
| `src/services/adminService.ts` | Feature #2 (Admin Auth), Feature #3 (Product Publishing), Feature #4 (Image Upload), Feature #5 (Product Edit/Delete), Feature #10 (Admin Orders), Feature #11 (Order Status), Feature #13 (Profit Settlement & Withdrawals), Feature #14 (User Management), Feature #15 (Banners) |
| `src/services/orderSystemService.ts` | Feature #8 (Cart & Checkout), Feature #9 (Order Creation), Feature #18 (Payment Gateways), Feature #19 (Courier Integrations) |
| `src/components/products/ProductGrid.tsx` / `ProductCard.tsx` / `src/index.css` | Feature #6 (Product Listing & Search), Feature #7 (Categories & Inventory), Feature #16 (Mobile 3-Column Responsive Design) |
| `src/components/views/AdminPanelView.tsx` | Features #2, #3, #4, #5, #7, #10, #11, #13, #14, #15, #18, #19 |
| `server.ts` | Feature #2 (Backend Admin Auth), Feature #18 (Payment Gateways), Feature #19 (Courier Integrations) |

---

## 3. Mandatory Pre-Completion Verification Checklist

Run `npm run verify:stability` (and `npm run lint` + `npm run build`) before completing any task:

- [x] **1. Firebase Authentication:** Email/Password & Google Sign-In, session persistence, and profile initialization (`/users/{uid}`).
- [x] **2. Admin Authorization:** `smhasibur01324@gmail.com` & `/admins/{uid}` verified across Client SDK, Backend API (`server.ts`), `firestore.rules`, and `storage.rules`; non-admin users rejected.
- [x] **3. Product Creation & Publishing:** `adminSaveProduct` payload strictly matches `isValidProduct` in `firestore.rules`; SDK + REST fallback operational.
- [x] **4. Product Image Uploads:** `uploadAdminImageAsset` validates MIME/size, compresses to WebP/JPEG, uploads to `/products/{productId}` or falls back to optimized Data URL.
- [x] **5. Product Editing & Deletion:** Full edit (`adminSaveProduct`), quick inline update (`adminQuickUpdateProductFields`), and deletion (`adminDeleteProduct`) preserve schema compliance.
- [x] **6. Product Listing & Search:** Real-time published catalog subscription, Bengali/English/SKU search, and sorting work on `/` and `/products`.
- [x] **7. Categories & Inventory:** Category/subcategory filtering, stock quantity tracking, and `in_stock` / `low_stock` / `out_of_stock` status enforcement.
- [x] **8. Cart & Checkout:** Multi-item cart persistence (`cartService.ts`), district/area delivery fee calculation, and checkout modal validation.
- [x] **9. Order Creation:** Single-product & cart checkout create valid `/orders/{orderId}` + `/orders/{orderId}/statusHistory/{eventId}` with immutable price snapshots.
- [x] **10. Admin Order Management:** Real-time order listing, filtering, search, customer delivery risk report, and status history inspection.
- [x] **11. Order Status Updates:** Strict state-machine transitions (`pending` -> `confirmed` -> `processing` -> `shipped` -> `delivered` | `cancelled` | `returned`) via atomic batch write.
- [x] **12. Reseller Dashboard:** Real-time metrics, order margin breakdowns, and earnings audit logs.
- [x] **13. Wallet & Withdrawal:** Atomic profit settlement (`EARN-{orderId}`) strictly after `delivered` status; atomic withdrawal reservation (`WD-REQ-{id}`) and admin payout processing.
- [x] **14. User Management:** Admin user listing, active/suspended/blocked status control, and role protection.
- [x] **15. Banner Management:** Hero banner creation, image upload, ordering, activation, and storefront carousel sync.
- [x] **16. Mobile Responsive Design:** Exact 3-column mobile product grid (`grid-cols-3` / `.mobile-product-grid-3col`), mobile bottom navigation, hamburger drawer, and mobile checkout modals.
- [x] **17. Favorites & Reviews:** Authenticated user favorites (`/users/{uid}/favorites/{productId}`) and moderated product/store reviews (`/reviews/{reviewId}`).
- [x] **18. Payment Integration Framework:** Automated credential vault, SSLCOMMERZ / bKash / Nagad backend endpoints, and server-side payment verification.
- [x] **19. Courier Integration Framework:** Steadfast, Pathao, and REDX parcel booking, tracking sync, webhook handlers, and fraud history checks.
