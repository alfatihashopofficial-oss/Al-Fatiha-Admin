# Al Fatiha Online Shop — Complete Project Architecture Audit

**Project ID:** `imagined-garden-1ggh3`  
**Applet ID:** `fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`  
**Firestore Database ID:** `ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`  
**Storage Bucket:** `imagined-garden-1ggh3.firebasestorage.app`  
**Primary Authorized Admin:** `smhasibur01324@gmail.com` (Secondary: `smhasibur0166544@gmail.com`)

---

## 1. Frontend Architecture

- **Framework & Runtime:** React 19 (`react@^19.0.1`, `react-dom@^19.0.1`) Single-Page Application (SPA) bundled with Vite 8 (`vite@^8.3.0`) and styled with Tailwind CSS v4 (`@tailwindcss/vite@^4.3.3`).
- **Entry Points:**
  - `/index.html`: HTML5 root container with mobile-first viewport meta tags and Bengali/English font definitions (`Plus Jakarta Sans`, `Hind Siliguri`, `Outfit`, `JetBrains Mono`).
  - `/src/main.tsx`: Mounts `<App />` inside React StrictMode.
  - `/src/index.css`: Global Tailwind v4 stylesheet defining `.mobile-product-grid-3col` (`grid-template-columns: repeat(3, minmax(0, 1fr))` on mobile, `repeat(4, ...)` on `md`, `repeat(5, ...)` on `lg`), `.no-scrollbar`, `.pb-safe`, and marquee animations.
  - `/src/App.tsx`: Root application state coordinator managing authentication state, live Firestore subscriptions (products, banners, notices, store settings, site content, orders, notifications, favorites, reviews), cart synchronization, SSLCOMMERZ callback handling, and view routing.

---

## 2. Backend Architecture

- **Server Entry Point:** `/server.ts` (Express 4 server running on port `3000` with Vite middleware mounted in development and static `dist/` serving in production).
- **Core BackendSubsystems in `/server.ts`:**
  1. **Admin Identity Verification (`verifyAdminRequest`):** Verifies Firebase ID tokens (`Bearer <idToken>`) via Google Identity Toolkit REST API (`accounts:lookup`) and checks `AUTHORIZED_ADMIN_EMAILS`, `/admins/{uid}`, and `/users/{uid}` in Firestore.
  2. **Encrypted Provider Credential Vault & Google Cloud Secret Manager Sync:** AES-256-GCM local encrypted vault (`.provider-secrets.enc.json`) paired with Google Cloud Secret Manager REST API (`projects/*/secrets`) and Firestore `/integrationSettings/{providerId}` metadata synchronization.
  3. **Automated Payment Gateway Integration Engine (`/api/admin/integrations/*`, `/api/payment/sslcommerz/*`, `/api/payment/bkash/*`, `/api/payment/nagad/*`):**
     - SSLCOMMERZ Session Initiation (`gwprocess/v4/api.php`), Server-Side Order Validation API (`validator/api/validationserverAPI.php`), and IPN/Callback handlers (`/api/payment/sslcommerz/success|fail|cancel|ipn`).
     - bKash Tokenized Checkout (`checkout/token/grant`, `create`, `execute`, `search`).
     - Nagad Merchant Checkout API signature & handshake verification.
  4. **Automated Courier Provider Integration Engine (`/api/courier/*`):**
     - **Steadfast Courier** (`portal.packzy.com/api/v1`): Balance check, parcel creation (`/create_order`), status lookup (`/status_by_cid/:id`, `/status_by_trackingcode/:code`), customer fraud/delivery history lookup, and webhook listener.
     - **Pathao Courier** (`api-hermes.pathao.com`): OAuth token issuance (`/aladdin/api/v1/issue-token`), stores/cities/zones/areas discovery, price calculation, order creation, and webhook signature verification.
     - **REDX Courier** (`openapi.redx.com.bd/v1.0.0-beta`): Area discovery, parcel creation, tracking lookup, and webhook listener.

---

## 3. Firebase Initialization & Configuration

- **Configuration File:** `/firebase-applet-config.json` (Immutable project binding).
- **Client SDK Initialization (`/src/services/firebaseClient.ts`):**
  - `app = initializeApp(firebaseConfig)`
  - `auth = getAuth(app)`
  - `db = initializeFirestore(app, { experimentalForceLongPolling: true, ignoreUndefinedProperties: true }, firebaseConfig.firestoreDatabaseId)`
  - Includes `ensureFirestoreNetworkReady()`, offline cache fallback (`alfatiha_local_orders_cache_v1`, `alfatiha_published_products_cache_v3`), and Firestore REST API v1 fallback in `/src/services/adminService.ts` for resilient writes under unstable mobile networks.

---

## 4. Firestore Collections & Document Structures

All 20 Firestore collections (and subcollections) enforced by `/firestore.rules` and `/firebase-blueprint.json`:

1. `/products/{productId}`: Product catalog items (`id`, `sku`, `name`, `bengaliSubtitle`, `bengaliDescription`, `englishDescription`, `description`, `shortDescription`, `mainImage`, `additionalImages`, `category`, `subcategory`, `resellerBasePriceBdt`, `suggestedCustomerPriceBdt`, `availableSizes`, `availableColors`, `specifications`, `deliveryEstimate`, `stockStatus`, `stockQuantity`, `publicationStatus`, `featured`, `isSampleDemo`, `operationId`, `publishedByUid`, `publishedByEmail`, `createdAt`, `updatedAt`).
2. `/settings/{settingId}`: Global store settings (`store_config`: Inside/Outside Dhaka delivery fees, order rules, return window, minimum withdrawal amount, withdrawal fee, courier cost baselines).
3. `/users/{userId}`: Reseller/Customer profile (`uid`, `name`, `mobileNumber`, `email`, `photoURL`, `role`, `accountType`, `registrationMethod`, `emailVerified`, `accountStatus`, `address`, `district`, `area`, `pageName`, `preferredLanguage`, `createdAt`, `updatedAt`).
   - Subcollection `/users/{userId}/favorites/{productId}`: User-saved favorite products.
4. `/admins/{adminUid}`: Authorized administrator registry (`uid`, `email`, `createdAt`).
5. `/orders/{orderId}`: Customer & reseller order records with immutable price snapshots (`basePricePerUnitBdt`, `sellingPricePerUnitBdt`, `quantitySubtotalBdt`, `productBaseCostBdt`, `potentialGrossMarginBdt`, `deliveryChargeBdt`, `customerPayableTotalBdt`), payment verification fields, courier consignment/tracking fields, and profit settlement markers (`settledAt`, `settlementTransactionId`).
   - Subcollection `/orders/{orderId}/statusHistory/{eventId}`: Immutable audit trail of order status transitions.
6. `/resellerWallets/{resellerUid}`: Reseller wallet balances (`availableBalanceBdt`, `totalCreditedEarningsBdt`, `reservedWithdrawalBdt`, `totalWithdrawnBdt`, `totalAdjustedBdt`, `currency`).
7. `/walletTransactions/{transactionId}`: Immutable financial ledger entries (`order_earnings_credit`, `withdrawal_request`, `withdrawal_completed`, `authorized_reversal`, `authorized_adjustment`) with deterministic IDs (`EARN-{orderId}`, `WD-REQ-{requestId}`).
8. `/withdrawalRequests/{requestId}`: Reseller payout requests (`bkash`, `nagad`) with atomic balance reservation and admin payout completion/rejection.
9. `/supportTickets/{ticketId}`: Reseller support tickets & threaded replies.
10. `/supportTicketInternalNotes/{ticketId}`: Admin-only internal notes on support tickets.
11. `/notifications/{notificationId}`: User-targeted in-app notifications.
12. `/banners/{bannerId}`: Homepage hero carousel slides.
13. `/notices/{noticeId}`: Scrolling top bar & announcement notices.
14. `/reviews/{reviewId}`: Customer/reseller product & service reviews with moderation status (`pending`, `approved`, `rejected`, `hidden`).
15. `/siteContent/{docId}`: Dynamic CMS policies, contact details, social links, and enabled categories (`main`).
16. `/adminAuditLogs/{logId}`: Immutable administrator action logs.
17. `/aiAgentPlans/{planId}`: Subscription plans (`lite`, `starter`, `professional`, `enterprise`).
18. `/aiAgentPaymentConfig/{configId}`: bKash/Nagad merchant numbers and instructions for AI Agent subscriptions.
19. `/aiAgentPaymentRequests/{paymentId}` & `/aiAgentSubscriptions/{userId}`: Subscription payment verification requests and active user entitlements.
20. `/customerReports/{phone}`, `/paymentGateways/{gatewayId}`, `/courierSettings/{courierId}`, `/integrationSettings/{providerId}`: Courier delivery risk cache and payment/courier configuration metadata.

---

## 5. Security Rules Architecture

- **Firestore Security Rules (`/firestore.rules`):**
  - Default-deny catch-all (`match /{document=**} { allow read, write: if false; }`).
  - `isAdmin()` checks custom claim `request.auth.token.admin == true`, allowlisted admin emails (`smhasibur01324@gmail.com`, `smhasibur0166544@gmail.com`), `exists(/admins/$(request.auth.uid))`, or `get(/users/$(request.auth.uid)).data.role == 'admin'`.
  - Strict schema validators (`isValidProduct`, `isValidOrder`, `isValidResellerWallet`, `isValidWalletTransaction`, `isValidWithdrawalRequest`, etc.) prevent field injection, privilege escalation, or historical price tampering.
- **Firebase Storage Security Rules (`/storage.rules`):**
  - `isAuthorizedAdmin()` mirrors Firestore admin verification.
  - `isValidImageUpload()` enforces `size <= 10MB` and `image/(jpeg|jpg|png|webp)`.
  - `/products/{productId}/{allPaths=**}`, `/banners/{targetId}/{allPaths=**}`, `/site_branding/{targetId}/{allPaths=**}`: Public read, Admin-only write/delete.
  - `/payment_proofs/{targetId}/{allPaths=**}`, `/support_attachments/{targetId}/{allPaths=**}`: Signed-in user read/create/update, Admin delete.

---

## 6. Core Workflows

- **Product Publishing & Image Upload Workflow (`adminSaveProduct`, `adminQuickUpdateProductFields`, `uploadAdminImageAsset`):**
  1. Validates required fields (`name`, `sku`, `category`, `resellerBasePriceBdt > 0`, `suggestedCustomerPriceBdt >= resellerBasePriceBdt`, `stockQuantity >= 0`).
  2. Verifies admin identity via `verifyTrustedAdminAccess()` (cached for 5 minutes per UID/email to eliminate redundant reads).
  3. Compresses images client-side to WebP/JPEG via HTML5 Canvas, checks session deduplication cache, attempts Firebase Storage upload (`/products/{productId}/...`), and falls back seamlessly to optimized inline Data URL (`<= 120KB`) if Storage direct upload is blocked or times out.
  4. Saves to `/products/{productId}` via Firestore SDK (`setDoc`) with automatic fallback to Firestore REST API v1 (`restWriteProductDocument`) on network interruption.
  5. Broadcasts immediately to in-memory and `localStorage` catalog caches so both Admin Panel and Storefront update without page reload.
- **Order Creation, Lifecycle & Atomic Profit Settlement Workflow:**
  1. Customer/Reseller places order via `OrderPlacementModal` or `CartView` -> writes to `/orders/{orderId}` and `/orders/{orderId}/statusHistory/{eventId}`.
  2. Admin transitions order through `VALID_ADMIN_ORDER_TRANSITIONS` (`pending` -> `confirmed` -> `processing` -> `shipped` -> `delivered` | `cancelled` | `returned`) using a single atomic `writeBatch`.
  3. Once an order reaches `delivered` (with no active return request), `adminSettleDeliveredOrderEarningsAtomically` executes a Firestore `runTransaction` that checks `/walletTransactions/EARN-{orderId}` for idempotency, credits `potentialGrossMarginBdt` to `/resellerWallets/{ownerUid}`, writes the ledger entry, and stamps `settledAt` + `settlementTransactionId` on the order.

---

## 7. Application Routes & Components

- **Routes (`/src/services/router.ts`):**
  - `/` (Home), `/products` (Catalog), `/cart` (Shopping Cart & Checkout), `/favorites` (Saved Items), `/active-orders` (Live Order Tracking), `/order-history` (Completed/Cancelled/Returned Orders), `/reseller-dashboard` (Earnings, Wallet & Withdrawals), `/ai-agents` (AI Agent Plans), `/reviews` (Customer Reviews), `/posts` (Updates), `/policies`, `/about`, `/support`, `/login`, `/register`, `/profile`, `/admin` (Restricted Admin Panel).
- **Responsive Design Invariants:**
  - Customer & Reseller product listings (`ProductGrid.tsx`, `FavoritesView.tsx`) strictly enforce **3 columns on mobile phones** (`mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5`) with compact mobile `ProductCard` layout (`compactMobile={true}`).
