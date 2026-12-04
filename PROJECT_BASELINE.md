# Al Fatiha Online Shop — Permanent Verified Project Baseline

**Baseline Version:** `1.0.0-verified-baseline`  
**Firebase Project ID:** `imagined-garden-1ggh3`  
**Firestore Database ID:** `ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`  
**Verification Suite Command:** `npm run verify:stability` (`22/22 PASSED`, `npx eslint firestore.rules` `0 errors`)

---

## Feature 1: Firebase Authentication
- **Feature Name:** Firebase Authentication & Session Persistence
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/firebaseClient.ts`, `src/components/views/AuthAndProfileViews.tsx`, `src/App.tsx`, `firebase-applet-config.json`
- **Backend Dependencies:** Google Identity Toolkit REST API (`identitytoolkit.googleapis.com/v1/accounts:lookup`) in `server.ts`
- **Firebase Dependencies:** Firebase Auth (`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signInWithPopup`, `GoogleAuthProvider`, `sendEmailVerification`, `sendPasswordResetEmail`)
- **Database Collections:** `/users/{userId}`
- **Security Requirements:** `isSignedIn()` in `firestore.rules`; users can only read/write their own `/users/{userId}` profile and cannot self-assign `role: 'admin'`.
- **Existing Functionality:** Email/Password registration & login, Google OAuth popup sign-in, email verification enforcement, password reset, delivery profile persistence.
- **Verification Procedure:** Run `FB-01` and `AUTH-01` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [FB-01]` & `[PASS] [AUTH-01]` — Verified.

---

## Feature 2: Admin Authorization
- **Feature Name:** Multi-Layer Trusted Administrator Authorization
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`verifyTrustedAdminAccess`), `server.ts` (`verifyAdminRequest`), `firestore.rules` (`isAdmin()`), `storage.rules` (`isAuthorizedAdmin()`)
- **Backend Dependencies:** `verifyAdminRequest` middleware in `server.ts`
- **Firebase Dependencies:** Firebase Auth ID Token claims, Firestore `/admins/{adminUid}` & `/users/{userId}`, Firebase Storage rules
- **Database Collections:** `/admins/{adminUid}`, `/users/{userId}`, `/adminAuditLogs/{logId}`
- **Security Requirements:** 4-layer check: Custom claim `token.admin == true`, allowlisted owner emails (`smhasibur01324@gmail.com`, `smhasibur0166544@gmail.com`), `/admins/{uid}` document existence, or `/users/{uid}.role == 'admin'`. Unauthorized callers receive HTTP `401`/`403` and Firestore `permission-denied`.
- **Existing Functionality:** Instant 5-minute TTL cached admin verification on client, automatic `/admins/{uid}` bootstrap for owner email, backend Bearer token verification.
- **Verification Procedure:** Run `FB-02`, `AUTH-02`, and `AUTH-03` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [FB-02]`, `[PASS] [AUTH-02]`, `[PASS] [AUTH-03]` — Verified.

---

## Feature 3: Product Creation and Publishing
- **Feature Name:** Resilient Admin Product Creation & Publishing System
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`adminSaveProduct`, `restWriteProductDocument`), `src/components/views/AdminPanelView.tsx`
- **Backend Dependencies:** Direct Firestore SDK (`setDoc`) with automatic fallback to Firestore REST API v1 (`firestore.googleapis.com`)
- **Firebase Dependencies:** Firestore `/products/{productId}`, Firebase Auth token
- **Database Collections:** `/products/{productId}`, `/adminAuditLogs/{logId}`
- **Security Requirements:** `isAdmin()` && `isValidProduct(incoming())` in `firestore.rules` (strictly enforces 19 required keys and 28 allowed keys, `suggestedCustomerPriceBdt >= resellerBasePriceBdt > 0`).
- **Existing Functionality:** Step-by-step progress stages (`validating` -> `verifying_admin` -> `uploading_images` -> `saving_product` -> `verifying_saved` -> `completed`), idempotency protection, automatic REST fallback on network drop, immediate memory & `localStorage` broadcast.
- **Verification Procedure:** Run `PROD-01` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [PROD-01]` (26 written keys verified against 28 allowed schema keys in `isValidProduct`; 0 mismatches) — Verified.

---

## Feature 4: Product Image Uploads
- **Feature Name:** Product Image Validation, Compression & Storage Upload
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`uploadAdminImageAsset`, `compressImageFileToDataUrl`), `storage.rules`
- **Backend Dependencies:** Client-side HTML5 Canvas WebP/JPEG compression + Firebase Storage SDK
- **Firebase Dependencies:** Firebase Storage (`/products/{productId}/{allPaths=**}`) & Firestore inline Data URL fallback
- **Database Collections:** `/products/{productId}` (`mainImage`, `additionalImages`)
- **Security Requirements:** `isAuthorizedAdmin() && isValidImageUpload()` in `storage.rules` (`size <= 10MB`, `image/(jpeg|jpg|png|webp)`). Total inline image chars capped at `<= 780,000` to stay safely below Firestore's 1 MiB document limit.
- **Existing Functionality:** Supports main cover image + up to 14 additional images, session deduplication cache (`alfatiha_uploaded_img_cache_v1`), automatic fallback to compressed WebP/JPEG Data URL if Storage direct upload times out.
- **Verification Procedure:** Run `FB-03` and `PROD-02` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [FB-03]` & `[PASS] [PROD-02]` — Verified.

---

## Feature 5: Product Editing and Deletion
- **Feature Name:** Full Product Editing, Inline Quick Stock/Status Update & Deletion
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`adminSaveProduct`, `adminQuickUpdateProductFields`, `adminDeleteProduct`), `src/components/views/AdminPanelView.tsx`
- **Backend Dependencies:** Firestore SDK (`updateDoc`, `deleteDoc`) + REST API v1 fallback (`restWriteProductDocument`, `restDeleteProductDocument`)
- **Firebase Dependencies:** Firestore `/products/{productId}`
- **Database Collections:** `/products/{productId}`, `/adminAuditLogs/{logId}`
- **Security Requirements:** `isAdmin()` && `isValidProduct(incoming())` on `update`; `isAdmin()` on `delete`.
- **Existing Functionality:** Optimistic UI updates with automatic rollback on error, in-flight duplicate click locks, single-click stock/status/featured updates without re-uploading images.
- **Verification Procedure:** Run `PROD-03` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [PROD-03]` — Verified.

---

## Feature 6: Product Listing and Search
- **Feature Name:** Live Storefront Product Catalog, Search & Sorting
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/components/products/ProductGrid.tsx`, `src/components/products/ProductCard.tsx`, `src/components/products/ProductModals.tsx`, `src/services/adminService.ts` (`subscribeToPublishedProducts`)
- **Backend Dependencies:** None (Direct Firestore real-time `onSnapshot` + REST fallback)
- **Firebase Dependencies:** Firestore `/products/{productId}`
- **Database Collections:** `/products/{productId}`
- **Security Requirements:** Public `get` and `list` allowed only when `resource.data.publicationStatus == 'published'` (or `isAdmin()`).
- **Existing Functionality:** Real-time product updates, instant search across Bengali/English names, descriptions, and SKU, sorting by newest/price-asc/price-desc, featured product spotlight, image download modal.
- **Verification Procedure:** Run `PROD-04` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [PROD-04]` — Verified.

---

## Feature 7: Categories and Inventory
- **Feature Name:** Category/Subcategory Filtering & Inventory Stock Management
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/components/products/ProductGrid.tsx`, `src/services/demoCatalogData.ts`, `src/services/adminService.ts`
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/products/{productId}`, `/siteContent/main` (`enabledCategories`)
- **Database Collections:** `/products/{productId}`, `/siteContent/{docId}`
- **Security Requirements:** `stockStatus in ['in_stock', 'low_stock', 'out_of_stock']` and `stockQuantity >= 0 && stockQuantity <= 100000` enforced in `firestore.rules`.
- **Existing Functionality:** Dynamic category & subcategory filter bars, admin-togglable enabled categories, automatic `out_of_stock` transition when `stockQuantity === 0`.
- **Verification Procedure:** Run `PROD-05` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [PROD-05]` — Verified.

---

## Feature 8: Cart and Checkout
- **Feature Name:** Multi-Item Reseller Shopping Cart & Checkout Flow
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/cartService.ts`, `src/components/views/CartView.tsx`, `src/components/products/ProductModals.tsx`, `src/services/bangladeshLocations.ts`
- **Backend Dependencies:** `/api/integrations/payment/create-session` (when online payment selected)
- **Firebase Dependencies:** Firestore `/settings/store_config`, `/paymentGateways/{gatewayId}`
- **Database Collections:** `/settings/{settingId}`, `/paymentGateways/{gatewayId}`
- **Security Requirements:** Selling price per unit must be `>= basePricePerUnitBdt`; valid 11-digit Bangladeshi mobile number (`01[3-9]XXXXXXXX`) required.
- **Existing Functionality:** Persistent cart with custom reseller selling price per item, live gross margin preview, Inside/Outside Dhaka delivery zone detection, free delivery eligibility check after 3 delivered orders.
- **Verification Procedure:** Run `ORD-01` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [ORD-01]` — Verified.

---

## Feature 9: Order Creation
- **Feature Name:** Atomic Order Creation & Status History Initialization
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/firebaseClient.ts` (`createOrderWithHistory`), `src/services/orderSystemService.ts` (`submitUpgradedResellerOrder`)
- **Backend Dependencies:** None for COD/MFS; `/api/integrations/sslcommerz/init-session` for SSLCOMMERZ
- **Firebase Dependencies:** Firestore `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/customerReports/{phone}`
- **Database Collections:** `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/customerReports/{phone}`
- **Security Requirements:** `isValidOrder(incoming())` in `firestore.rules` enforces `ownerUid == request.auth.uid`, `sellingPricePerUnitBdt >= basePricePerUnitBdt`, and locks all price snapshot fields against future mutation.
- **Existing Functionality:** Creates order document and initial status history event in an atomic `writeBatch`, deduplicates via `idempotencyKey` and `inFlightOrderSubmissions`, updates local order cache and customer delivery report.
- **Verification Procedure:** Run `ORD-02` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [ORD-02]` — Verified.

---

## Feature 10: Admin Order Management
- **Feature Name:** Real-Time Admin Order Listing, Filtering & Risk Inspection
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`subscribeToAllOrdersForAdmin`, `fetchOrderStatusHistoryForAdmin`), `src/components/views/AdminPanelView.tsx`
- **Backend Dependencies:** `/api/couriers/customer-lookup`
- **Firebase Dependencies:** Firestore `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/customerReports/{phone}`
- **Database Collections:** `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/customerReports/{phone}`
- **Security Requirements:** Only `isAdmin()` can list all orders across users; non-admins can only query where `resource.data.ownerUid == request.auth.uid`.
- **Existing Functionality:** Live order table with status/payment filters, instant search by Order ID/phone/customer name, delivery charge verification, courier history lookup.
- **Verification Procedure:** Run `ORD-03` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [ORD-03]` — Verified.

---

## Feature 11: Order Status Updates
- **Feature Name:** State-Machine Order Lifecycle Transitions & Cancellation Handling
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`VALID_ADMIN_ORDER_TRANSITIONS`, `adminUpdateOrderStatusAndDetails`), `src/services/firebaseClient.ts` (`submitOrderCancelRequest`, `submitOrderReturnRequest`)
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/notifications/{notificationId}`
- **Database Collections:** `/orders/{orderId}`, `/orders/{orderId}/statusHistory/{eventId}`, `/notifications/{notificationId}`, `/adminAuditLogs/{logId}`
- **Security Requirements:** Historical price snapshots are immutable in `firestore.rules`; only valid state transitions in `VALID_ADMIN_ORDER_TRANSITIONS` (`pending` -> `confirmed` -> `processing` -> `shipped` -> `delivered` | `cancelled` | `returned`) are permitted.
- **Existing Functionality:** Single atomic `writeBatch` updates order status, payment status, courier tracking fields, and appends status history event; dispatches non-blocking reseller notification and audit log.
- **Verification Procedure:** Run `ORD-04` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [ORD-04]` — Verified.

---

## Feature 12: Reseller Dashboard
- **Feature Name:** Reseller Earnings Audit, Pipeline Metrics & Order Tracking Dashboard
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/components/views/ResellerDashboardView.tsx`, `src/services/firebaseClient.ts` (`computeResellerDashboardSummary`)
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/orders/{orderId}`, `/resellerWallets/{resellerUid}`, `/walletTransactions/{transactionId}`, `/withdrawalRequests/{requestId}`
- **Database Collections:** `/orders/{orderId}`, `/resellerWallets/{resellerUid}`, `/walletTransactions/{transactionId}`, `/withdrawalRequests/{requestId}`
- **Security Requirements:** Strict per-UID read isolation (`ownerUid == request.auth.uid` / `resellerUid == request.auth.uid`).
- **Existing Functionality:** Displays available balance, total confirmed earnings, pending settlement amount, in-flight pipeline margin, reserved withdrawals, and per-order earnings audit table.
- **Verification Procedure:** Run `BIZ-01` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-01]` — Verified.

---

## Feature 13: Wallet and Withdrawal
- **Feature Name:** Atomic Delivery-Only Profit Settlement & Reseller Withdrawal System
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`adminSettleDeliveredOrderEarningsAtomically`, `adminProcessWithdrawalRequestAtomically`), `src/services/firebaseClient.ts` (`submitWithdrawalRequestAtomically`)
- **Backend Dependencies:** None (Enforced via Firestore `runTransaction` and `firestore.rules` `getAfter`/`existsAfter`)
- **Firebase Dependencies:** Firestore `/resellerWallets/{resellerUid}`, `/walletTransactions/{transactionId}`, `/withdrawalRequests/{requestId}`, `/orders/{orderId}`
- **Database Collections:** `/resellerWallets/{resellerUid}`, `/walletTransactions/{transactionId}`, `/withdrawalRequests/{requestId}`, `/orders/{orderId}`
- **Security Requirements:**
  1. Profit settlement (`EARN-{orderId}`) only executes when `order.status === 'delivered'` and no return request is active.
  2. Reseller withdrawal creation uses `existsAfter` and `getAfter` in `firestore.rules` to guarantee `availableBalanceBdt` decreases and `reservedWithdrawalBdt` increases by the exact `amountBdt`.
- **Existing Functionality:** Idempotent profit credit on delivered orders, bKash/Nagad withdrawal request with atomic balance reservation, admin approval/payout completion or rejection with automatic balance refund.
- **Verification Procedure:** Run `BIZ-02` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-02]` — Verified.

---

## Feature 14: User Management
- **Feature Name:** Admin User & Reseller Account Management
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`subscribeToAllUsersForAdmin`, `adminUpdateUserAccountStatus`), `src/components/views/AdminPanelView.tsx`
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/users/{userId}`, `/adminAuditLogs/{logId}`
- **Database Collections:** `/users/{userId}`, `/adminAuditLogs/{logId}`
- **Security Requirements:** `isActiveAccount()` in `firestore.rules` blocks `suspended` or `blocked` accounts from creating orders or requesting withdrawals; only `isAdmin()` can list users or change `accountStatus`.
- **Existing Functionality:** Live user directory, search by name/email/phone, account suspension/blocking with mandatory reason, and instant reactivation.
- **Verification Procedure:** Run `AUTH-03` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [AUTH-03]` — Verified.

---

## Feature 15: Banner Management
- **Feature Name:** Homepage Hero Banner Carousel & Admin Banner Management
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/adminService.ts` (`adminSaveBanner`, `adminDeleteBanner`, `subscribeToActiveBanners`), `src/components/home/HeroBannerCarousel.tsx`
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/banners/{bannerId}`, Firebase Storage `/banners/{targetId}/{allPaths=**}`
- **Database Collections:** `/banners/{bannerId}`
- **Security Requirements:** `isAdmin() && isValidHomepageBanner(incoming())` in `firestore.rules`; public read restricted to `active == true` (or `isAdmin()`).
- **Existing Functionality:** Create, edit, upload banner image, set display order index, toggle active state, and delete banners with instant storefront carousel updates.
- **Verification Procedure:** Run `BIZ-03` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-03]` — Verified.

---

## Feature 16: Mobile Responsive Design
- **Feature Name:** Mobile-First Responsive Layout & Exact 3-Column Mobile Product Grid
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/index.css` (`.mobile-product-grid-3col`), `src/components/products/ProductGrid.tsx`, `src/components/products/ProductCard.tsx`, `src/components/views/FavoritesView.tsx`, `src/components/layout/BottomNav.tsx`, `src/components/layout/HamburgerDrawer.tsx`, `src/components/layout/Header.tsx`
- **Backend Dependencies:** None
- **Firebase Dependencies:** None
- **Database Collections:** N/A
- **Security Requirements:** N/A
- **Existing Functionality:**
  - Displays **exactly 3 product cards per row on mobile screens** (`grid-template-columns: repeat(3, minmax(0, 1fr))` / `grid-cols-3`), 4 on tablet (`md:grid-cols-4`), and 5 on desktop (`lg:grid-cols-5`).
  - Compact mobile product cards (`compactMobile={true}`), sticky mobile header, slide-out hamburger drawer, fixed bottom navigation bar with safe-area padding, and mobile-optimized modals/forms.
- **Verification Procedure:** Run `RESP-01` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [RESP-01]` — Verified.

---

## Feature 17: Favorites and Reviews
- **Feature Name:** User Product Favorites & Moderated Customer Reviews
- **Status:** `VERIFIED`
- **Relevant Source Files:** `src/services/favoritesService.ts`, `src/components/views/FavoritesView.tsx`, `src/components/views/ReviewsView.tsx`, `src/services/adminService.ts` (`submitCustomerReview`, `adminModerateReview`)
- **Backend Dependencies:** None
- **Firebase Dependencies:** Firestore `/users/{userId}/favorites/{productId}`, `/reviews/{reviewId}`
- **Database Collections:** `/users/{userId}/favorites/{productId}`, `/reviews/{reviewId}`
- **Security Requirements:** Users can only read/write their own `/favorites/{productId}`; reviews require `isValidReview(incoming())` and public readers only see `moderationStatus == 'approved'`.
- **Existing Functionality:** One-tap heart toggle on product cards, dedicated 3-column mobile Favorites page, verified-purchase review badge detection, admin review approval/rejection/hiding.
- **Verification Procedure:** Run `BIZ-04` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-04]` — Verified.

---

## Feature 18: Payment Integration Framework
- **Feature Name:** Automated Payment Gateway Connection & Server-Side Verification System
- **Status:** `VERIFIED`
- **Relevant Source Files:** `server.ts`, `src/components/admin/ApiIntegrationsAdminSection.tsx`, `src/components/admin/PaymentGatewayAdminSection.tsx`, `src/services/orderSystemService.ts`
- **Backend Dependencies:** `/api/admin/integrations/save-and-connect`, `/api/integrations/payment/create-session`, `/api/integrations/sslcommerz/init-session`, `/api/integrations/sslcommerz/validate`, `/api/integrations/sslcommerz/ipn`, `/api/integrations/bkash/callback`
- **Firebase Dependencies:** Firestore `/paymentGateways/{gatewayId}`, `/integrationSettings/{providerId}`, `/orders/{orderId}`
- **Database Collections:** `/paymentGateways/{gatewayId}`, `/integrationSettings/{providerId}`, `/orders/{orderId}`
- **Security Requirements:** Admin Firebase ID Token required to save/modify credentials; secrets stored in AES-256-GCM server vault + GCP Secret Manager; orders never marked `paid` without server-side validation API confirmation (`val_id` / `trxID`).
- **Existing Functionality:** Supports SSLCOMMERZ, bKash, Nagad, and Rocket; one-click "Save & Connect" automated handshake, callback URL generation, sandbox vs live separation (`test_paid` vs `paid`).
- **Verification Procedure:** Run `BIZ-05` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-05]` — Verified.

---

## Feature 19: Courier Integration Framework
- **Feature Name:** Automated Multi-Courier Connection, Parcel Booking, Live Tracking & Fraud Lookup
- **Status:** `VERIFIED`
- **Relevant Source Files:** `server.ts`, `src/components/admin/ApiIntegrationsAdminSection.tsx`, `src/components/admin/CourierApiAdminSection.tsx`, `src/services/orderSystemService.ts`
- **Backend Dependencies:** `/api/admin/integrations/save-and-connect`, `/api/integrations/courier/create-parcel`, `/api/integrations/courier/track-parcel`, `/api/integrations/steadfast/create-parcel`, `/api/couriers/customer-lookup`
- **Firebase Dependencies:** Firestore `/courierSettings/{courierId}`, `/integrationSettings/{providerId}`, `/orders/{orderId}`, `/customerReports/{phone}`
- **Database Collections:** `/courierSettings/{courierId}`, `/integrationSettings/{providerId}`, `/orders/{orderId}`, `/customerReports/{phone}`
- **Security Requirements:** Admin authentication required for credential management; duplicate parcel creation blocked via `bookedConsignmentsByOrderId` and `inFlightParcelCreations`.
- **Existing Functionality:** Supports Steadfast, Pathao Courier (with automatic OAuth token issuance & store discovery), and REDX; live parcel booking, consignment tracking sync, webhook listeners, and customer phone fraud/return history lookup.
- **Verification Procedure:** Run `BIZ-06` in `scripts/verify-stability.ts`.
- **Test Results:** `[PASS] [BIZ-06]` — Verified.
