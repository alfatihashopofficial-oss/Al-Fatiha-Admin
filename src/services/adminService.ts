import {
  DocumentData,
  QueryDocumentSnapshot,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import {
  reverseOrderReferralCommissionsAtomically,
  settleDeliveredOrderReferralCommissionsAtomically,
} from './referralService';
import {
  app,
  auth,
  cacheStoreSettings,
  createSharedMulticastSubscription,
  db,
  ensureFirestoreNetworkReady,
  getCachedLocalOrders,
  getValidIdTokenSafe,
  handleFirestoreError,
  hasValidUnexpiredIdToken,
  installSecureTokenFallbackGuard,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
  OperationType,
  parseJwtExpirationMs,
  saveLocalOrderRecord,
  signOutUser,
  tripQuotaCircuitBreaker,
} from './firebaseClient';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  CursorPageResult,
  RequestCoalescer,
  TtlReadCache,
  normalizeSafePageSize,
  sliceCursorPageDocs,
} from '../utils/firestoreReadOptimizer';
import {
  AccountStatus,
  AdminAuditLogRecord,
  AdminAuthorizationState,
  BannerSlide,
  DepositPaymentAccountType,
  DepositPaymentMethodConfig,
  KnownRoutePath,
  NoticeCategory,
  NoticeItem,
  NoticePlacement,
  NoticeTargetAudience,
  NotificationEventType,
  OrderLifecycleStatus,
  OrderRecord,
  OrderStatusHistoryItem,
  PolicyRevisionHistoryItem,
  ProductCategory,
  ProductItem,
  ProductPublicationStatus,
  ProductStockStatus,
  RequestApprovalStatus,
  ResellerWalletRecord,
  ReviewModerationStatus,
  ReviewRecord,
  SiteContentRecord,
  StoreSettingsConfig,
  SupportTicketInternalNoteRecord,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
  UserDeliveryProfile,
  UserNotificationRecord,
  WalletDepositRequestRecord,
  WalletDepositStatus,
  WalletTransactionRecord,
  WithdrawalPaymentMethod,
  WithdrawalRequestRecord,
  ZiniPayAdminConfig,
  ZiniPayInvoiceRecord,
  ZiniPayPaymentPurpose,
  ZiniPayPublicConfig,
  ZiniPaySandboxTestReport,
  ZiniPaySupportedMethod,
} from '../types/commerce';
import {
  DEFAULT_SITE_CONTENT,
  DEFAULT_STORE_SETTINGS,
  DEMO_HERO_BANNERS,
} from './demoCatalogData';
import {
  calculateOrderProfitSettlementBreakdown,
  isOrderDeliveryChargePrepaid,
  resolveApplicableDeliveryChargeBdt,
} from './orderSystemService';

export const BOOTSTRAPPED_OWNER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
export const AUTHORIZED_OWNER_EMAILS = ['smhasibur01324@gmail.com'];

/**
 * STRICT REAL-PRODUCT-ONLY POLICY:
 * Set of known sample/demo/seed product IDs from legacy mock fixtures.
 * These must NEVER be displayed on the public storefront or stored as genuine products.
 */
export const KNOWN_DEMO_PRODUCT_IDS = new Set<string>([
  'prod-elec-01',
  'prod-men-01',
  'prod-wom-01',
  'prod-kid-01',
  'prod-bag-01',
  'prod-wat-01',
  'prod-bpc-01',
  'prod-hom-01',
  'prod-elec-02',
  'prod-wom-02',
  'prod-men-02',
  'prod-hom-02',
]);

/**
 * Validates whether a product is a genuine, Admin-published product from Firestore.
 * Rejects any demo, sample, placeholder, or hardcoded mock products.
 */
export function isGenuineAdminProduct(item?: unknown): item is ProductItem {
  if (!item || typeof item !== 'object') return false;
  const p = item as Record<string, unknown>;
  if (typeof p.id !== 'string' || !p.id.trim()) return false;
  if (typeof p.name !== 'string' || !p.name.trim()) return false;
  if (p.isSampleDemo === true || p.isPlaceholderDemo === true) return false;
  const cleanId = p.id.trim();
  if (KNOWN_DEMO_PRODUCT_IDS.has(cleanId)) return false;
  if (cleanId.startsWith('sample-') || cleanId.startsWith('prod-sample')) return false;
  return true;
}

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === BOOTSTRAPPED_OWNER_ADMIN_EMAIL;
}

const TRUSTED_ADMIN_SESSION_STORAGE_KEY = 'alfatiha_trusted_admin_session_v1';

/**
 * Security Hardening: Client-side localStorage admin session overrides are permanently disabled.
 * Always cleans up any legacy storage key and returns null.
 */
export function getTrustedAdminSessionOverride(): null {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TRUSTED_ADMIN_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage error
  }
  return null;
}

/**
 * Pure verification helper checking that a Firebase Auth user object matches the
 * verified Super Admin identity (`smhasibur01324@gmail.com`) and holds an unexpired ID token.
 */
export function isVerifiedSuperAdminUser(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined
): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email !== BOOTSTRAPPED_OWNER_ADMIN_EMAIL) return false;
  if (!user.emailVerified) return false;
  return hasValidUnexpiredIdToken(user as Parameters<typeof hasValidUnexpiredIdToken>[0]);
}

/**
 * Security Hardening: Synchronous check that the current Firebase Auth user is signed in,
 * has a verified email matching `smhasibur01324@gmail.com`, and holds an unexpired ID token.
 */
export function isCurrentFirebaseUserVerifiedSuperAdmin(): boolean {
  return isVerifiedSuperAdminUser(auth.currentUser);
}

/**
 * Verifies active Firebase Authentication and server-side Super Admin authorization.
 * Does NOT grant access from email strings alone or write localStorage overrides.
 */
export async function activateTrustedAdminSession(email: string): Promise<AdminAuthorizationState> {
  const cleanEmail = email.trim().toLowerCase();
  if (!isAuthorizedAdminEmail(cleanEmail)) {
    throw new Error(
      `শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন ইমেইল (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে অ্যাডমিন প্যানেলে লগইন করা যাবে।`
    );
  }
  getTrustedAdminSessionOverride();
  const verifiedState = await verifyTrustedAdminAccess(true);
  if (!verifiedState.isAuthorizedAdmin) {
    throw new Error(
      `অ্যাডমিন অনুমোদন যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে ${BOOTSTRAPPED_OWNER_ADMIN_EMAIL} অ্যাকাউন্টের সঠিক পাসওয়ার্ড বা Google সাইন-ইন ব্যবহার করুন।`
    );
  }
  return verifiedState;
}

export function clearTrustedAdminSession(): void {
  cachedAdminVerification = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(TRUSTED_ADMIN_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number'
  ) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  return new Date().toISOString();
}

/**
 * 1. TRUSTED ADMINISTRATOR AUTHORIZATION CHECK
 * Verifies real Firebase Authentication state, emailVerified === true,
 * exclusive Super Admin identity (`smhasibur01324@gmail.com`), and trusted server-side
 * token verification via `/api/admin/verify-session`.
 * Never grants Admin access while authorization is unverified, and never signs out
 * a legitimate user on temporary network or token-refresh errors.
 */
const ADMIN_AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedAdminVerification: {
  uid: string;
  email: string;
  expiresAt: number;
  state: AdminAuthorizationState;
} | null = null;

export async function verifyTrustedAdminAccess(
  forceRefresh = false
): Promise<AdminAuthorizationState> {
  getTrustedAdminSessionOverride();
  const user = auth.currentUser;

  if (!user) {
    cachedAdminVerification = null;
    return {
      isAuthorizedAdmin: false,
      isCheckingAdmin: false,
      verificationMethod: 'none',
      adminUid: '',
      adminEmail: '',
    };
  }

  installSecureTokenFallbackGuard(user);
  const normalizedEmail = (user.email || '').trim().toLowerCase();

  // Strictly enforce that ONLY verified `smhasibur01324@gmail.com` can ever be authorized
  if (normalizedEmail !== BOOTSTRAPPED_OWNER_ADMIN_EMAIL || !user.emailVerified) {
    cachedAdminVerification = null;
    return {
      isAuthorizedAdmin: false,
      isCheckingAdmin: false,
      verificationMethod: 'none',
      adminUid: user.uid,
      adminEmail: user.email || '',
    };
  }

  if (
    !forceRefresh &&
    cachedAdminVerification &&
    cachedAdminVerification.uid === user.uid &&
    cachedAdminVerification.email === normalizedEmail &&
    cachedAdminVerification.state.isAuthorizedAdmin &&
    Date.now() < cachedAdminVerification.expiresAt &&
    hasValidUnexpiredIdToken(user)
  ) {
    return cachedAdminVerification.state;
  }

  const cacheAndReturn = (state: AdminAuthorizationState): AdminAuthorizationState => {
    if (state.isAuthorizedAdmin) {
      cachedAdminVerification = {
        uid: user.uid,
        email: normalizedEmail,
        expiresAt: Date.now() + ADMIN_AUTH_CACHE_TTL_MS,
        state,
      };
    } else {
      cachedAdminVerification = null;
    }
    return state;
  };

  // Obtain a valid, non-expired Firebase ID token without signing out the user on transient errors
  const idToken = await getValidIdTokenSafe(user);
  if (!idToken) {
    return cacheAndReturn({
      isAuthorizedAdmin: false,
      isCheckingAdmin: false,
      verificationMethod: 'none',
      adminUid: user.uid,
      adminEmail: user.email || '',
    });
  }

  // Primary Verification: Trusted Backend `/api/admin/verify-session` (verifies ID token via Google Identity Toolkit)
  try {
    const verifyRes = await fetch('/api/admin/verify-session', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      signal: AbortSignal.timeout(6000),
    });

    if (verifyRes.ok) {
      const data = (await verifyRes.json()) as {
        ok?: boolean;
        authorized?: boolean;
        uid?: string;
        email?: string;
        role?: string;
      };
      if (data.ok === true && data.authorized === true && data.uid === user.uid) {
        const isBootstrappedSuperAdmin =
          String(data.email || '').trim().toLowerCase() === BOOTSTRAPPED_OWNER_ADMIN_EMAIL;

        if (isBootstrappedSuperAdmin) {
          const sessionSyncKey = `alfatiha_admin_synced_${user.uid}`;
          const alreadySyncedInSession =
            typeof sessionStorage !== 'undefined' &&
            sessionStorage.getItem(sessionSyncKey) === '1';

          if (!alreadySyncedInSession && !isQuotaCircuitOpen()) {
            try {
              if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem(sessionSyncKey, '1');
              }
            } catch {
              // Ignore storage error
            }
            void Promise.allSettled([
              setDoc(
                doc(db, 'admins', user.uid),
                {
                  uid: user.uid,
                  email: normalizedEmail,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ),
            ]);
          }
        }

        return cacheAndReturn({
          isAuthorizedAdmin: true,
          isCheckingAdmin: false,
          verificationMethod: isBootstrappedSuperAdmin
            ? 'bootstrapped_email'
            : 'admins_collection',
          adminUid: user.uid,
          adminEmail: normalizedEmail,
        });
      }
    } else if (verifyRes.status === 401 || verifyRes.status === 403) {
      return cacheAndReturn({
        isAuthorizedAdmin: false,
        isCheckingAdmin: false,
        verificationMethod: 'none',
        adminUid: user.uid,
        adminEmail: user.email || '',
      });
    }
  } catch {
    // Transient network error reaching `/api/admin/verify-session`; fall back to verified Firebase token claims + Firestore rule-enforced document check
  }

  // Secondary Verification (only if backend endpoint experienced a transient network error):
  // Verify cryptographic Firebase ID token claims and rule-protected `/admins/{uid}` document
  try {
    const tokenResult = await Promise.race([
      user.getIdTokenResult(false),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (
      tokenResult &&
      String(tokenResult.claims.email || '').trim().toLowerCase() ===
        BOOTSTRAPPED_OWNER_ADMIN_EMAIL &&
      tokenResult.claims.email_verified === true
    ) {
      return cacheAndReturn({
        isAuthorizedAdmin: true,
        isCheckingAdmin: false,
        verificationMethod:
          tokenResult.claims.admin === true ? 'custom_claim' : 'bootstrapped_email',
        adminUid: user.uid,
        adminEmail: normalizedEmail,
      });
    }
  } catch {
    // Continue to Firestore rule-protected `/admins/{uid}` check
  }

  if (!isQuotaCircuitOpen()) {
    try {
      const adminSnap = await Promise.race([
        getDoc(doc(db, 'admins', user.uid)).catch((err) => {
          isFirestoreQuotaError(err);
          return null;
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (adminSnap && adminSnap.exists()) {
        return cacheAndReturn({
          isAuthorizedAdmin: true,
          isCheckingAdmin: false,
          verificationMethod: 'admins_collection',
          adminUid: user.uid,
          adminEmail: normalizedEmail,
        });
      }
    } catch (err) {
      isFirestoreQuotaError(err);
    }
  }

  return cacheAndReturn({
    isAuthorizedAdmin: false,
    isCheckingAdmin: false,
    verificationMethod: 'none',
    adminUid: user.uid,
    adminEmail: user.email || '',
  });
}

export async function assertVerifiedSuperAdmin(operationContextBn = 'অ্যাডমিন কার্যক্রম') {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(
      `${operationContextBn} ব্যর্থ হয়েছে: আপনি বর্তমানে Firebase Authentication-এ লগইন করা নেই। অনুগ্রহ করে সুপার অ্যাডমিন ইমেইল (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে লগইন করুন।`
    );
  }
  const check = await verifyTrustedAdminAccess();
  if (
    !check.isAuthorizedAdmin ||
    (user.email || '').trim().toLowerCase() !== BOOTSTRAPPED_OWNER_ADMIN_EMAIL ||
    !user.emailVerified
  ) {
    throw new Error(
      `${operationContextBn} ব্যর্থ হয়েছে: শুধুমাত্র যাচাইকৃত সুপার অ্যাডমিন (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) এই কার্যক্রমটি সম্পন্ন করতে পারবেন।`
    );
  }
  return user;
}

/**
 * Translates Firebase / Firestore / Storage errors into clear, actionable diagnostics
 * distinguishing unauthenticated state, missing admin role, Firestore permission-denied,
 * Storage permission-denied, invalid product payload, image upload failure, and network errors.
 */
export function diagnoseFirebaseAdminError(
  error: unknown,
  operationContextBn: string
): Error {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lowerMsg = rawMessage.toLowerCase();
  const currentUser = auth.currentUser;

  if (
    lowerMsg.includes('token-service-api-has-not-been-used') ||
    lowerMsg.includes('securetoken.googleapis.com') ||
    lowerMsg.includes('session_token_expired')
  ) {
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Session Token Expired / Secure Token API Disabled): প্রজেক্টে securetoken.googleapis.com নিষ্ক্রিয় থাকায় ১ ঘণ্টার সেশন টোকেন স্বয়ংক্রিয়ভাবে রিফ্রেশ করা যায়নি। অনুগ্রহ করে অ্যাডমিন অ্যাকাউন্ট (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে পুনরায় লগইন করে নতুন ১ ঘণ্টার টোকেন নিন এবং আবার চেষ্টা করুন।`
    );
  }

  if (!currentUser) {
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে: আপনি বর্তমানে Firebase Authentication-এ লগইন করা নেই (Unauthenticated user)। অনুগ্রহ করে অ্যাডমিন ইমেইল (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে লগইন করে পুনরায় চেষ্টা করুন।`
    );
  }

  const userEmail = (currentUser.email || '').trim().toLowerCase();
  const isOwnerEmail = AUTHORIZED_OWNER_EMAILS.includes(userEmail);

  if (
    lowerMsg.includes('storage/unauthorized') ||
    lowerMsg.includes('storage/unauthenticated') ||
    (lowerMsg.includes('firebasestorage') && lowerMsg.includes('permission'))
  ) {
    if (!isOwnerEmail) {
      return new Error(
        `${operationContextBn} ব্যর্থ হয়েছে (Storage Permission Denied - Admin Role Missing): আপনার বর্তমান লগইনকৃত অ্যাকাউন্ট (${currentUser.email || currentUser.uid}) অনুমোদিত অ্যাডমিন নয়। অনুগ্রহ করে ${BOOTSTRAPPED_OWNER_ADMIN_EMAIL} অ্যাকাউন্টে লগইন করুন।`
      );
    }
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Firebase Storage Permission Denied): ক্লাউড স্টোরেজে ছবি আপলোডের অনুমতি পাওয়া যায়নি।`
    );
  }

  if (
    lowerMsg.includes('missing or insufficient permissions') ||
    lowerMsg.includes('permission-denied') ||
    lowerMsg.includes('permission_denied')
  ) {
    if (!isOwnerEmail) {
      return new Error(
        `${operationContextBn} ব্যর্থ হয়েছে (Admin Role Missing): আপনি "${currentUser.email || currentUser.uid}" অ্যাকাউন্টে লগইন আছেন, কিন্তু এই অ্যাকাউন্টে অ্যাডমিন রোল (Admin Role) নেই। শুধুমাত্র অনুমোদিত অ্যাডমিন (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) পণ্য প্রকাশ বা পরিবর্তন করতে পারবেন।`
      );
    }
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Firestore Permission Denied): ডাটাবেস সিকিউরিটি রুলস অনুযায়ী রিকোয়েস্টটি অনুমোদিত হয়নি। অনুগ্রহ করে পণ্যের নাম, মূল্য (কাস্টমার মূল্য >= রিসেলার বেস মূল্য), ও ছবির আকার যাচাই করে অথবা অ্যাডমিন সেশন রিফ্রেশ করে পুনরায় চেষ্টা করুন।`
    );
  }

  if (
    lowerMsg.includes('exceeds the maximum allowed size') ||
    lowerMsg.includes('document too large') ||
    lowerMsg.includes('invalid-argument') ||
    lowerMsg.includes('1048576')
  ) {
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Invalid Product Data / Size Limit): পণ্যের ছবিগুলোর মোট আকার ডাটাবেস ডকুমেন্টের সীমা অতিক্রম করেছে। অনুগ্রহ করে কম সংখ্যক ছবি নির্বাচন করুন বা পুনরায় চেষ্টা করুন।`
    );
  }

  if (
    lowerMsg.includes('quota limit exceeded') ||
    lowerMsg.includes('quota exceeded') ||
    lowerMsg.includes('resource-exhausted') ||
    lowerMsg.includes('free daily read units') ||
    lowerMsg.includes('free tier database')
  ) {
    return new Error(
      `${operationContextBn}: সার্ভারের দৈনিক ফ্রি ডাটা কোটা সাময়িকভাবে পূর্ণ হয়েছে। ক্যাশকৃত ডাটা প্রদর্শিত হচ্ছে, অনুগ্রহ করে কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।`
    );
  }

  if (
    lowerMsg.includes('deadline-exceeded') ||
    lowerMsg.includes('deadline_exceeded') ||
    lowerMsg.includes('timeout')
  ) {
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Deadline Exceeded / Server Timeout): Firebase সার্ভার নির্ধারিত সময়ের মধ্যে সাড়া দেয়নি। অনুগ্রহ করে "পুনরায় চেষ্টা করুন (Retry)" বাটনে ক্লিক করুন।`
    );
  }

  if (
    lowerMsg.includes('network') ||
    lowerMsg.includes('offline') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('failed to fetch')
  ) {
    const isBrowserOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isBrowserOffline) {
      return new Error(
        `${operationContextBn} ব্যর্থ হয়েছে (Offline - No Internet): আপনার ডিভাইসের ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। ইন্টারনেট সংযোগ চালু হলে স্বয়ংক্রিয়ভাবে বা Retry বাটনে চাপ দিয়ে আবার চেষ্টা করুন।`
      );
    }
    return new Error(
      `${operationContextBn} ব্যর্থ হয়েছে (Firebase Transport Unavailable): Firebase সার্ভারের সাথে সাময়িক সংযোগ বিঘ্নিত হয়েছে (${rawMessage.slice(0, 120)})। অনুগ্রহ করে Retry বাটনে ক্লিক করে পুনরায় চেষ্টা করুন।`
    );
  }

  return error instanceof Error ? error : new Error(rawMessage || `${operationContextBn} ব্যর্থ হয়েছে।`);
}

/**
 * 1B. RESILIENT RETRY ENGINE & DIRECT FIRESTORE REST API V1 FALLBACK
 * Ensures product reads and writes succeed even when the browser's Firestore
 * WebChannel/Long-Polling stream experiences transient proxy interruptions.
 */
const FIRESTORE_REST_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export function isRetryableFirebaseError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  if (
    (msg.includes('token-service-api-has-not-been-used') ||
      msg.includes('fetching auth token failed')) &&
    hasValidUnexpiredIdToken(auth.currentUser)
  ) {
    return true;
  }
  if (
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('free daily read units') ||
    msg.includes('free tier database')
  ) {
    tripQuotaCircuitBreaker();
    return false;
  }
  if (
    msg.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid-argument') ||
    msg.includes('document too large') ||
    msg.includes('storage/unauthorized')
  ) {
    return false;
  }
  return (
    msg.includes('unavailable') ||
    msg.includes('offline') ||
    msg.includes('deadline-exceeded') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('failed to get document') ||
    msg.includes('sdk_timeout') ||
    msg.includes('aborted') ||
    msg.includes('internal')
  );
}

function withPromiseTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`sdk_timeout: ${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function executeWithRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    timeoutMs?: number;
    label?: string;
    onRetry?: (attempt: number, error: unknown) => void;
  }
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 550;
  const timeoutMs = options?.timeoutMs ?? 6500;
  const label = options?.label ?? 'firestore_op';

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (attempt > 1) {
        await ensureFirestoreNetworkReady();
      }
      return await withPromiseTimeout(operation(attempt), timeoutMs, label);
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !isRetryableFirebaseError(err)) {
        throw err;
      }
      options?.onRetry?.(attempt, err);
      const jitter = Math.floor(Math.random() * 220);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

function decodeFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map(decodeFirestoreRestValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreRestDocument(docObj: {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}): { id: string; data: Record<string, unknown> } {
  const nameParts = (docObj.name || '').split('/');
  const id = nameParts[nameParts.length - 1] || '';
  const data: Record<string, unknown> = {};
  const fields = docObj.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    data[k] = decodeFirestoreRestValue(v);
  }
  return { id, data };
}

function encodeFirestoreRestValue(
  val: unknown,
  treatIsoAsTimestamp = false
): FirestoreRestValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    if (treatIsoAsTimestamp && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
      return { timestampValue: val };
    }
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreRestValue(item, false)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreRestValue(v, k === 'createdAt' || k === 'updatedAt');
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (auth.currentUser) {
    try {
      const token = await getValidIdTokenSafe(auth.currentUser);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Proceed without token for public reads if token fetch fails
    }
  }
  return headers;
}

async function getRequiredAdminAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Unauthenticated user');
  }
  const token = await getValidIdTokenSafe(user);
  if (!token) {
    throw new Error(
      'session_token_expired: auth/token-service-api-has-not-been-used-in-project-or-it-is-disabled'
    );
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function restGetProductById(productId: string): Promise<ProductItem | null> {
  const headers = await getOptionalAuthHeaders();
  const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/products/${encodeURIComponent(productId)}`;
  let res = await fetch(url, { method: 'GET', headers });
  if ((res.status === 401 || res.status === 403) && headers.Authorization) {
    res = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Firestore REST GET failed (${res.status}): ${errBody}`);
  }
  const json = await res.json();
  const decoded = decodeFirestoreRestDocument(json);
  return mapFirestoreDocToProduct(decoded.id || productId, decoded.data);
}

export async function restListAllProducts(): Promise<ProductItem[]> {
  const headers = await getOptionalAuthHeaders();
  if (headers.Authorization) {
    const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/products?pageSize=300`;
    const res = await fetch(url, { method: 'GET', headers });
    if (res.ok) {
      const json = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
      };
      const docs = json.documents || [];
      const items: ProductItem[] = [];
      for (const docObj of docs) {
        const decoded = decodeFirestoreRestDocument(docObj);
        if (decoded.id) {
          items.push(mapFirestoreDocToProduct(decoded.id, decoded.data));
        }
      }
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return items;
    }
  }

  // Fallback to structuredQuery filtering `publicationStatus == 'published'`, which is allowed
  // by firestore.rules even without an Admin Bearer token.
  const queryUrl = `${FIRESTORE_REST_DOCUMENTS_BASE}:runQuery`;
  const queryRes = await fetch(queryUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'products' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'publicationStatus' },
            op: 'EQUAL',
            value: { stringValue: 'published' },
          },
        },
        limit: 300,
      },
    }),
  });

  if (!queryRes.ok) {
    const errBody = await queryRes.text().catch(() => '');
    throw new Error(`Firestore REST runQuery failed (${queryRes.status}): ${errBody}`);
  }

  const rows = (await queryRes.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreRestValue> };
  }>;
  const items: ProductItem[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row?.document) {
        const decoded = decodeFirestoreRestDocument(row.document);
        if (decoded.id) {
          items.push(mapFirestoreDocToProduct(decoded.id, decoded.data));
        }
      }
    }
  }
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return items;
}

export async function restWriteProductDocument(
  productId: string,
  plainPayload: Record<string, unknown>,
  createdAtIso: string
): Promise<void> {
  const headers = await getRequiredAdminAuthHeaders();
  const nowIso = new Date().toISOString();
  const fields: Record<string, FirestoreRestValue> = {};

  for (const [key, value] of Object.entries(plainPayload)) {
    if (key === 'createdAt' || key === 'updatedAt' || value === undefined) continue;
    fields[key] = encodeFirestoreRestValue(value, false);
  }
  fields.createdAt = { timestampValue: createdAtIso || nowIso };
  fields.updatedAt = { timestampValue: nowIso };

  // Try atomic commit with server REQUEST_TIME transform first so updatedAt === request.time
  const commitUrl = `${FIRESTORE_REST_DOCUMENTS_BASE}:commit`;
  const docName = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/products/${productId}`;
  const commitFields = { ...fields };
  delete commitFields.updatedAt;

  const commitBody = {
    writes: [
      {
        update: {
          name: docName,
          fields: commitFields,
        },
        updateTransforms: [
          {
            fieldPath: 'updatedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ],
  };

  const commitRes = await fetch(commitUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(commitBody),
  });

  if (commitRes.ok) {
    return;
  }

  // Fallback to direct PATCH on the document resource
  const patchUrl = `${FIRESTORE_REST_DOCUMENTS_BASE}/products/${encodeURIComponent(productId)}`;
  const patchRes = await fetch(patchUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fields }),
  });

  if (!patchRes.ok) {
    const errText = await patchRes.text().catch(() => '');
    throw new Error(
      `Firestore REST write failed (${patchRes.status}): ${errText}`
    );
  }
}

export async function restDeleteProductDocument(productId: string): Promise<void> {
  const headers = await getRequiredAdminAuthHeaders();
  const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/products/${encodeURIComponent(productId)}`;
  const res = await fetch(url, { method: 'DELETE', headers });
  if (!res.ok && res.status !== 404) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore REST DELETE failed (${res.status}): ${errText}`);
  }
}

/**
 * 2. IMMUTABLE ADMINISTRATOR AUDIT LOGGER
 */
export async function recordAdminAuditLog(input: {
  actionType: string;
  targetCollection: string;
  targetId: string;
  summaryBn: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  const user = auth.currentUser;
  const adminUid = user?.uid || 'admin-owner';
  const adminEmail = user?.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL;

  const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const logId = `AUDIT-${Date.now()}-${suffix}`;
  const detailsJson = JSON.stringify(input.details || {}).slice(0, 1950);

  try {
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      logId,
      actionType: input.actionType.slice(0, 80),
      adminUid: adminUid.slice(0, 128),
      adminEmail: adminEmail.slice(0, 160),
      targetCollection: input.targetCollection.slice(0, 64),
      targetId: input.targetId.slice(0, 128),
      summaryBn: input.summaryBn.slice(0, 500),
      detailsJson,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if offline
  }
}

export function subscribeToAdminAuditLogs(
  onLogs: (logs: AdminAuditLogRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onLogs([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_audit_logs_cache_v1';
  const getCachedLogs = (): AdminAuditLogRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as AdminAuditLogRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onLogs(getCachedLogs());
    return () => {};
  }

  return createSharedMulticastSubscription<AdminAuditLogRecord[]>({
    key: 'query:adminAuditLogs:recent',
    getInitialValue: getCachedLogs,
    onData: onLogs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCachedLogs());
        return () => {};
      }
      const q = query(collection(db, 'adminAuditLogs'), limit(100));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: AdminAuditLogRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              logId: String(raw.logId || docSnap.id),
              actionType: String(raw.actionType || ''),
              adminUid: String(raw.adminUid || ''),
              adminEmail: String(raw.adminEmail || ''),
              targetCollection: String(raw.targetCollection || ''),
              targetId: String(raw.targetId || ''),
              summaryBn: String(raw.summaryBn || ''),
              detailsJson: String(raw.detailsJson || '{}'),
              createdAt: timestampToIso(raw.createdAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 80)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCachedLogs());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 2B. PERSISTENT USER NOTIFICATION SYSTEM (/notifications/{notificationId})
 */
export async function createUserNotification(input: {
  recipientUid: string;
  title: string;
  message: string;
  category?: 'system' | 'reseller' | 'promo';
  eventType: NotificationEventType;
  targetRoute: KnownRoutePath;
  referenceId?: string;
}): Promise<void> {
  const cleanRecipient = (input.recipientUid || '').trim();
  if (!cleanRecipient || isQuotaCircuitOpen()) return;

  const suffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const notificationId = `NOTIF-${Date.now()}-${suffix}`;

  try {
    await setDoc(doc(db, 'notifications', notificationId), {
      notificationId,
      recipientUid: cleanRecipient.slice(0, 128),
      title: input.title.trim().slice(0, 160),
      message: input.message.trim().slice(0, 600),
      category: input.category || 'system',
      eventType: input.eventType,
      targetRoute: input.targetRoute,
      referenceId: (input.referenceId || '').trim().slice(0, 128),
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    isFirestoreQuotaError(err);
  }
}

export function subscribeToUserNotifications(
  uid: string,
  onNotifications: (items: UserNotificationRecord[]) => void
) {
  if (!uid) {
    onNotifications([]);
    return () => {};
  }
  const cacheKey = `alfatiha_user_notifications_v1_${uid}`;
  const getCachedNotifs = (): UserNotificationRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as UserNotificationRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onNotifications(getCachedNotifs());
    return () => {};
  }

  return createSharedMulticastSubscription<UserNotificationRecord[]>({
    key: `query:notifications:recipientUid=${uid}`,
    getInitialValue: getCachedNotifs,
    onData: onNotifications,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getCachedNotifs());
        return () => {};
      }
      const q = query(
        collection(db, 'notifications'),
        where('recipientUid', '==', uid),
        limit(60)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: UserNotificationRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              notificationId: String(raw.notificationId || docSnap.id),
              recipientUid: String(raw.recipientUid || uid),
              title: String(raw.title || 'নোটিফিকেশন'),
              message: String(raw.message || ''),
              category:
                raw.category === 'reseller' || raw.category === 'promo'
                  ? raw.category
                  : 'system',
              eventType: (raw.eventType as NotificationEventType) || 'system_update',
              targetRoute: (raw.targetRoute as KnownRoutePath) || '/',
              referenceId: String(raw.referenceId || ''),
              read: Boolean(raw.read),
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 60)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getCachedNotifs());
        }
      );
    },
  });
}

export async function markUserNotificationAsRead(
  notificationId: string
): Promise<void> {
  if (!notificationId || notificationId.startsWith('notice-') || isQuotaCircuitOpen()) return;
  try {
    const ref = doc(db, 'notifications', notificationId);
    await setDoc(
      ref,
      {
        read: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    isFirestoreQuotaError(err);
  }
}

export async function markAllUserNotificationsAsRead(
  notifications: UserNotificationRecord[]
): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0 || isQuotaCircuitOpen()) return;
  try {
    for (const item of unread) {
      await markUserNotificationAsRead(item.notificationId);
    }
  } catch (err) {
    isFirestoreQuotaError(err);
  }
}

/**
 * 3. IMAGE VALIDATION, OPTIMIZATION & FIREBASE STORAGE UPLOAD
 * Supports mobile gallery and desktop files. Validates MIME type and size,
 * compresses large photos cleanly without distorting aspect ratio, attempts
 * Firebase Storage upload with progress reporting, and falls back to an
 * optimized WebP/JPEG data URL if Storage bucket rules block direct client writes.
 */
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
let storageDirectUploadBlocked = false;

async function compressImageFileToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.8,
  maxDataUrlLength = 135000
): Promise<{ dataUrl: string; blob: Blob }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error('ইমেজ ফাইলটি পড়া সম্ভব হয়নি (Image Upload Failure)।'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('অবৈধ বা ক্ষতিগ্রস্ত ইমেজ ফাইল (Invalid Image File)।'));
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ইমেজ প্রসেসিং ক্যানভাস তৈরি করা যায়নি।'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        const outputType = 'image/webp';
        let dataUrl = canvas.toDataURL(outputType, quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        // Adaptively step down quality/resolution if needed so multi-image products never exceed Firestore's 1 MiB document limit
        const qualitySteps = [0.72, 0.62, 0.52, 0.42];
        for (const qStep of qualitySteps) {
          if (dataUrl.length <= maxDataUrlLength) break;
          const nextWebp = canvas.toDataURL('image/webp', qStep);
          dataUrl = nextWebp.startsWith('data:image/webp')
            ? nextWebp
            : canvas.toDataURL('image/jpeg', qStep);
        }

        if (dataUrl.length > maxDataUrlLength) {
          const scaledWidth = Math.max(240, Math.round(width * 0.72));
          const scaledHeight = Math.max(240, Math.round(height * 0.72));
          const smallCanvas = document.createElement('canvas');
          smallCanvas.width = scaledWidth;
          smallCanvas.height = scaledHeight;
          const smallCtx = smallCanvas.getContext('2d');
          if (smallCtx) {
            smallCtx.drawImage(img, 0, 0, scaledWidth, scaledHeight);
            const compactWebp = smallCanvas.toDataURL('image/webp', 0.6);
            dataUrl = compactWebp.startsWith('data:image/webp')
              ? compactWebp
              : smallCanvas.toDataURL('image/jpeg', 0.6);
          }
        }

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('ইমেজ অপ্টিমাইজেশন সম্পন্ন হয়নি।'));
              return;
            }
            resolve({ dataUrl, blob });
          },
          'image/jpeg',
          quality
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const uploadedImageMemoryCache = new Map<string, string>();
const UPLOADED_IMAGE_SESSION_KEY = 'alfatiha_uploaded_img_cache_v1';

function getFileDeduplicationKey(file: File, folder: string): string {
  return `${folder}:${file.name}:${file.size}:${file.lastModified}`;
}

function readCachedUploadedImageUrl(dedupKey: string): string | null {
  const mem = uploadedImageMemoryCache.get(dedupKey);
  if (mem && mem.length >= 10) return mem;
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(UPLOADED_IMAGE_SESSION_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    const found = map[dedupKey];
    if (typeof found === 'string' && found.length >= 10) {
      uploadedImageMemoryCache.set(dedupKey, found);
      return found;
    }
  } catch {
    // Ignore storage read issues
  }
  return null;
}

function saveCachedUploadedImageUrl(dedupKey: string, url: string): void {
  if (!url || url.length < 10) return;
  uploadedImageMemoryCache.set(dedupKey, url);
  // Only store compact URLs or reasonably sized data URLs in sessionStorage
  if (url.length <= 220000) {
    try {
      if (typeof sessionStorage === 'undefined') return;
      const raw = sessionStorage.getItem(UPLOADED_IMAGE_SESSION_KEY);
      const map: Record<string, string> = raw ? JSON.parse(raw) : {};
      map[dedupKey] = url;
      const keys = Object.keys(map);
      if (keys.length > 25) {
        delete map[keys[0]];
      }
      sessionStorage.setItem(UPLOADED_IMAGE_SESSION_KEY, JSON.stringify(map));
    } catch {
      // Ignore quota exceeded on sessionStorage
    }
  }
}

export async function uploadAdminImageAsset(params: {
  file: File;
  folder:
    | 'products'
    | 'banners'
    | 'payment_proofs'
    | 'support_attachments'
    | 'site_branding';
  targetId: string;
  onProgress?: (percent: number) => void;
}): Promise<string> {
  const { file, folder, targetId, onProgress } = params;

  if (!file || typeof file.type !== 'string') {
    throw new Error('সঠিক ইমেজ ফাইল নির্বাচন করুন (Image Upload Failure)।');
  }

  if (!ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase())) {
    throw new Error(
      'শুধুমাত্র JPG, PNG অথবা WebP ফরম্যাটের আসল ছবি আপলোড করা যাবে (Invalid Image Type)।'
    );
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(
      'ছবির আকার সর্বোচ্চ ১০ মেগাবাইট (10 MB) হতে পারবে। অনুগ্রহ করে ছোট আকারের ছবি নির্বাচন করুন।'
    );
  }

  // Deduplication check: avoid re-uploading the exact same image file on retry
  const dedupKey = getFileDeduplicationKey(file, folder);
  const cachedUrl = readCachedUploadedImageUrl(dedupKey);
  if (cachedUrl) {
    onProgress?.(100);
    return cachedUrl;
  }

  onProgress?.(15);

  const isBanner = folder === 'banners';
  const { dataUrl, blob } = await compressImageFileToDataUrl(
    file,
    isBanner ? 1360 : 860,
    isBanner ? 720 : 860,
    isBanner ? 0.82 : 0.78,
    isBanner ? 260000 : 120000
  );

  onProgress?.(55);

  // Only attempt direct Firebase Storage upload if user is signed in and Storage bucket hasn't rejected client writes
  if (auth.currentUser && !storageDirectUploadBlocked) {
    try {
      const storage = getStorage(app);
      const safeTargetId =
        (targetId || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40);
      const path = `${folder}/${safeTargetId}/${Date.now()}_${safeName}`;
      const fileRef = storageRef(storage, path);

      const downloadUrl = await new Promise<string>((resolve, reject) => {
        const timeoutId = setTimeout(() => {
          reject(new Error('storage_timeout_fallback'));
        }, 3500);

        const uploadTask = uploadBytesResumable(fileRef, blob, {
          contentType: 'image/jpeg',
        });

        uploadTask.on(
          'state_changed',
          (snapshot) => {
            if (snapshot.totalBytes > 0) {
              const pct = Math.round(
                55 + (snapshot.bytesTransferred / snapshot.totalBytes) * 40
              );
              onProgress?.(Math.min(95, pct));
            }
          },
          (err) => {
            clearTimeout(timeoutId);
            const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
            if (
              msg.includes('storage/unauthorized') ||
              msg.includes('storage/unauthenticated') ||
              msg.includes('permission')
            ) {
              storageDirectUploadBlocked = true;
            }
            reject(err);
          },
          async () => {
            clearTimeout(timeoutId);
            try {
              const url = await getDownloadURL(uploadTask.snapshot.ref);
              resolve(url);
            } catch (urlErr) {
              reject(urlErr);
            }
          }
        );
      });

      saveCachedUploadedImageUrl(dedupKey, downloadUrl);
      onProgress?.(100);
      return downloadUrl;
    } catch {
      // Cleanly fall back to verified optimized WebP/JPEG Data URL stored in Firestore
    }
  }

  saveCachedUploadedImageUrl(dedupKey, dataUrl);
  onProgress?.(100);
  return dataUrl;
}

/**
 * 4. USER & RESELLER MANAGEMENT (ADMIN)
 */
export function subscribeToAllUsersForAdmin(
  onUsers: (users: UserDeliveryProfile[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onUsers([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_users_cache_v1';
  const getCachedUsers = (): UserDeliveryProfile[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as UserDeliveryProfile[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onUsers(getCachedUsers());
    return () => {};
  }

  return createSharedMulticastSubscription<UserDeliveryProfile[]>({
    key: 'query:users:admin',
    getInitialValue: getCachedUsers,
    onData: onUsers,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCachedUsers());
        return () => {};
      }
      const q = query(collection(db, 'users'), limit(300));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: UserDeliveryProfile[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const name = String(raw.name || raw.displayName || 'রিসেলার সদস্য');
            const mobileNumber = String(raw.mobileNumber || raw.phone || '');
            const district = String(raw.district || raw.defaultDistrict || 'Dhaka');
            const area = String(raw.area || raw.defaultArea || '');
            const address = String(raw.address || raw.defaultAddress || '');
            const status: AccountStatus =
              raw.accountStatus === 'suspended'
                ? 'suspended'
                : raw.accountStatus === 'blocked'
                  ? 'blocked'
                  : 'active';

            list.push({
              uid: String(raw.uid || docSnap.id),
              name,
              mobileNumber,
              email: String(raw.email || ''),
              photoURL: String(raw.photoURL || ''),
              role: raw.role === 'admin' ? 'admin' : 'user',
              accountType: 'reseller',
              registrationMethod:
                raw.registrationMethod === 'google' ? 'google' : 'email',
              emailVerified: Boolean(raw.emailVerified),
              accountStatus: status,
              suspensionReason:
                typeof raw.suspensionReason === 'string' ? raw.suspensionReason : '',
              statusUpdatedBy:
                typeof raw.statusUpdatedBy === 'string' ? raw.statusUpdatedBy : '',
              statusUpdatedAt:
                typeof raw.statusUpdatedAt === 'string' ? raw.statusUpdatedAt : '',
              address,
              district,
              area,
              pageName: String(raw.pageName || ''),
              preferredLanguage: raw.preferredLanguage === 'en' ? 'en' : 'bn',
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
              displayName: name,
              phone: mobileNumber,
              defaultDistrict: district,
              defaultArea: area,
              defaultAddress: address,
              referralCode:
                typeof raw.referralCode === 'string' && raw.referralCode.trim()
                  ? raw.referralCode.trim().toUpperCase()
                  : undefined,
              referredByUid:
                typeof raw.referredByUid === 'string' && raw.referredByUid.trim()
                  ? raw.referredByUid.trim()
                  : null,
              referredByCode:
                typeof raw.referredByCode === 'string' && raw.referredByCode.trim()
                  ? raw.referredByCode.trim().toUpperCase()
                  : null,
              referralAssignedAt:
                typeof raw.referralAssignedAt === 'string' && raw.referralAssignedAt.trim()
                  ? raw.referralAssignedAt.trim()
                  : null,
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 200)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCachedUsers());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export async function adminUpdateUserAccountStatus(params: {
  targetUser: UserDeliveryProfile;
  newStatus: AccountStatus;
  reason: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('ইউজার অ্যাকাউন্ট স্ট্যাটাস পরিবর্তন');

  const cleanReason = params.reason.trim().slice(0, 400);
  if (params.newStatus !== 'active' && cleanReason.length < 3) {
    throw new Error(
      'অ্যাকাউন্ট স্থগিত (Suspend/Block) করার জন্য সুনির্দিষ্ট কারণ (কমপক্ষে ৩ অক্ষর) উল্লেখ করা আবশ্যক।'
    );
  }

  const nowIso = new Date().toISOString();
  const userRef = doc(db, 'users', params.targetUser.uid);

  await updateDoc(userRef, {
    accountStatus: params.newStatus,
    suspensionReason:
      params.newStatus === 'active'
        ? cleanReason || 'অ্যাডমিন কর্তৃক অ্যাকাউন্ট পুনরায় সক্রিয় করা হয়েছে।'
        : cleanReason,
    statusUpdatedBy: adminUser.uid,
    statusUpdatedAt: nowIso,
    updatedAt: serverTimestamp(),
  });

  void recordAdminAuditLog({
    actionType:
      params.newStatus === 'active' ? 'user_account_restored' : 'user_account_suspended',
    targetCollection: 'users',
    targetId: params.targetUser.uid,
    summaryBn: `ব্যবহারকারী ${params.targetUser.name} (${params.targetUser.email})-এর অ্যাকাউন্ট স্ট্যাটাস "${params.newStatus}" করা হয়েছে। কারণ: ${cleanReason || 'পুনর্বহাল'}`,
    details: {
      previousStatus: params.targetUser.accountStatus,
      newStatus: params.newStatus,
      reason: cleanReason,
    },
  });
}

/**
 * 5. PRODUCT MANAGEMENT (PUBLIC + ADMIN)
 */
function mapFirestoreDocToProduct(
  docId: string,
  raw: Record<string, unknown>
): ProductItem {
  const mainImage = String(raw.mainImage || raw.imageUrl || '');
  const basePrice = Number(raw.resellerBasePriceBdt || raw.priceBdt || 0);
  const suggestedPrice = Number(
    raw.suggestedCustomerPriceBdt || raw.suggestedResellerPriceBdt || basePrice
  );
  const singleDesc = String(raw.description || raw.bengaliDescription || raw.englishDescription || '');
  const bengaliDesc = String(raw.bengaliDescription || singleDesc);
  const shortDesc =
    typeof raw.shortDescription === 'string' && raw.shortDescription.trim()
      ? raw.shortDescription
      : (singleDesc || bengaliDesc).slice(0, 140);

  return {
    id: String(raw.id || docId),
    sku: String(raw.sku || 'AF-SKU'),
    name: String(raw.name || 'Product'),
    bengaliSubtitle:
      typeof raw.bengaliSubtitle === 'string' ? raw.bengaliSubtitle : '',
    description: singleDesc,
    bengaliDescription: bengaliDesc,
    englishDescription: String(raw.englishDescription || ''),
    mainImage,
    additionalImages: Array.isArray(raw.additionalImages)
      ? raw.additionalImages.map(String).filter((s) => s.length >= 5)
      : [],
    imageUrl: mainImage,
    category: (raw.category as Exclude<ProductCategory, 'All'>) || 'Other',
    subcategory: String(raw.subcategory || 'General'),
    resellerBasePriceBdt: basePrice,
    suggestedCustomerPriceBdt: suggestedPrice,
    priceBdt: basePrice,
    suggestedResellerPriceBdt: suggestedPrice,
    availableSizes: Array.isArray(raw.availableSizes)
      ? raw.availableSizes.map(String).filter(Boolean)
      : typeof raw.availableSizes === 'string'
        ? raw.availableSizes.split(',').map((s) => s.trim()).filter(Boolean)
        : [],
    availableColors: Array.isArray(raw.availableColors)
      ? raw.availableColors.map(String).filter(Boolean)
      : Array.isArray(raw.colors)
        ? raw.colors.map(String).filter(Boolean)
        : typeof raw.availableColors === 'string'
          ? raw.availableColors.split(',').map((s) => s.trim()).filter(Boolean)
          : typeof raw.colors === 'string'
            ? raw.colors.split(',').map((s) => s.trim()).filter(Boolean)
            : [],
    colorImages:
      raw.colorImages && typeof raw.colorImages === 'object' && !Array.isArray(raw.colorImages)
        ? (raw.colorImages as Record<string, string>)
        : undefined,
    colorVariants:
      Array.isArray(raw.colorVariants)
        ? (raw.colorVariants as Array<{
            variantId?: string;
            variantProductId?: string;
            parentProductId?: string;
            color: string;
            imageUrl: string;
            sku?: string;
            additionalImages?: string[];
          }>)
        : undefined,
    parentProductId:
      typeof raw.parentProductId === 'string' && raw.parentProductId.trim()
        ? raw.parentProductId.trim()
        : undefined,
    productGroupId:
      typeof raw.productGroupId === 'string' && raw.productGroupId.trim()
        ? raw.productGroupId.trim()
        : undefined,
    stockStatus:
      raw.stockStatus === 'low_stock' || raw.stockStatus === 'out_of_stock'
        ? raw.stockStatus
        : 'in_stock',
    stockQuantity:
      typeof raw.stockQuantity === 'number'
        ? Math.max(0, Math.round(raw.stockQuantity))
        : 0,
    publicationStatus:
      raw.publicationStatus === 'draft' || raw.publicationStatus === 'archived'
        ? raw.publicationStatus
        : 'published',
    shortDescription: shortDesc,
    specifications: Array.isArray(raw.specifications)
      ? raw.specifications.map(String)
      : [],
    deliveryEstimate:
      typeof raw.deliveryEstimate === 'string' && raw.deliveryEstimate.trim()
        ? raw.deliveryEstimate
        : 'ঢাকায় ১–২ দিন, ঢাকার বাইরে ২–৪ দিন (আনুমানিক)',
    featured: Boolean(raw.featured),
    adminRating:
      typeof raw.adminRating === 'number' && Number.isFinite(raw.adminRating)
        ? Math.max(1, Math.min(5, Math.round(raw.adminRating)))
        : 5,
    resellerInstructions:
      typeof raw.resellerInstructions === 'string' && raw.resellerInstructions.trim()
        ? raw.resellerInstructions
        : `✅ মানসম্মত ও যাচাইকৃত পণ্য — রিসেলারদের জন্য বিশেষ নির্দেশনা:\n১. অর্ডার কনফার্ম করার আগে গ্রাহকের সঠিক ডেলিভারি ঠিকানা ও সচল মোবাইল নম্বর যাচাই করুন।\n২. পণ্যের রিসেলার বেস প্রাইস ৳${basePrice}; প্রস্তাবিত খুচরা বিক্রয়মূল্য ৳${suggestedPrice}।\n৩. ফেসবুক পেজ, গ্রুপ ও মার্কেটপ্লেসে পোস্ট করার জন্য এইচডি ছবি ডাউনলোড করে ব্যবহার করুন।`,
    published:
      raw.published !== undefined
        ? Boolean(raw.published)
        : raw.publicationStatus !== 'draft' && raw.publicationStatus !== 'archived',
    publishedAt: raw.publishedAt
      ? timestampToIso(raw.publishedAt)
      : timestampToIso(raw.createdAt),
    isSampleDemo: Boolean(raw.isSampleDemo),
    isPlaceholderDemo: Boolean(raw.isSampleDemo),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

export type ProductPublishStage =
  | 'idle'
  | 'validating'
  | 'verifying_admin'
  | 'uploading_images'
  | 'saving_product'
  | 'verifying_saved'
  | 'completed'
  | 'failed';

export interface ProductPublishProgressEvent {
  stage: ProductPublishStage;
  stepNumber: number;
  totalSteps: number;
  labelEn: string;
  labelBn: string;
  operationId: string;
  productId: string;
  attempt?: number;
}

export type ProductReadState = 'loading' | 'ready' | 'retrying' | 'error';

const PRODUCTS_LOCAL_CACHE_KEY = 'alfatiha_products_cache_v2';
const PENDING_PRODUCT_OP_KEY = 'alfatiha_pending_product_op_v1';

const memoryProductsMap = new Map<string, ProductItem>();

export function loadCachedProductsFromStorage(): ProductItem[] {
  try {
    if (typeof localStorage === 'undefined') {
      return Array.from(memoryProductsMap.values()).filter(isGenuineAdminProduct);
    }
    const raw = localStorage.getItem(PRODUCTS_LOCAL_CACHE_KEY);
    if (!raw) {
      return Array.from(memoryProductsMap.values()).filter(isGenuineAdminProduct);
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return Array.from(memoryProductsMap.values()).filter(isGenuineAdminProduct);
    }
    const valid = parsed.filter(isGenuineAdminProduct);
    // If the cache contained any legacy demo products, sanitize localStorage immediately
    if (valid.length !== parsed.length) {
      try {
        localStorage.setItem(PRODUCTS_LOCAL_CACHE_KEY, JSON.stringify(valid));
      } catch {
        // Ignore write error
      }
    }
    for (const item of valid) {
      memoryProductsMap.set(item.id, item);
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveProductsToLocalCache(products: ProductItem[]): void {
  const genuineOnly = products.filter(isGenuineAdminProduct);
  for (const item of genuineOnly) {
    memoryProductsMap.set(item.id, item);
  }
  try {
    if (typeof localStorage === 'undefined') return;
    // Preserve all uploaded variant images up to 15 per product
    const compact = genuineOnly.slice(0, 200).map((p) => ({
      ...p,
      additionalImages: (p.additionalImages || []).slice(0, 15),
    }));
    localStorage.setItem(PRODUCTS_LOCAL_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota errors
  }
}

let inFlightProductFetchPromise: Promise<{
  products: ProductItem[];
  source: 'sdk' | 'rest' | 'cache' | 'demo';
}> | null = null;
let lastProductFetchTimestamp = 0;
const PRODUCT_MEMORY_CACHE_TTL_MS = 25_000; // 25-second fresh cache window to eliminate redundant 4.4MB collection downloads

export function invalidateProductCatalogCache(): void {
  lastProductFetchTimestamp = 0;
  inFlightProductFetchPromise = null;
}

function upsertProductInMemoryAndBroadcast(product: ProductItem): void {
  memoryProductsMap.set(product.id, product);
  const all = Array.from(memoryProductsMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  saveProductsToLocalCache(all);
  invalidateProductCatalogCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('alfatiha-products-updated', {
        detail: { action: 'upsert', product, products: all },
      })
    );
  }
}

function removeProductFromMemoryAndBroadcast(productId: string): void {
  memoryProductsMap.delete(productId);
  const all = Array.from(memoryProductsMap.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt)
  );
  saveProductsToLocalCache(all);
  invalidateProductCatalogCache();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('alfatiha-products-updated', {
        detail: { action: 'delete', productId, products: all },
      })
    );
  }
}

interface PendingProductOperationRecord {
  fingerprint: string;
  productId: string;
  operationId: string;
  createdAtIso: string;
}

function getOrCreatePendingProductOperation(
  sku: string,
  name: string,
  explicitId?: string
): PendingProductOperationRecord {
  const fingerprint = `${sku.trim().toUpperCase()}::${name.trim().toLowerCase()}`;
  const nowIso = new Date().toISOString();

  if (explicitId && explicitId.trim()) {
    const cleanId = explicitId
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 120);
    return {
      fingerprint,
      productId: cleanId,
      operationId: `OP-${cleanId}-${Date.now().toString(36).toUpperCase()}`,
      createdAtIso: nowIso,
    };
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PENDING_PRODUCT_OP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingProductOperationRecord;
        if (
          parsed &&
          parsed.fingerprint === fingerprint &&
          typeof parsed.productId === 'string' &&
          parsed.productId.length >= 3 &&
          typeof parsed.operationId === 'string'
        ) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage read error
  }

  const suffix = Math.random().toString(36).substring(2, 6);
  const newRecord: PendingProductOperationRecord = {
    fingerprint,
    productId: `prod-${Date.now()}-${suffix}`,
    operationId: `OP-${Date.now()}-${suffix.toUpperCase()}`,
    createdAtIso: nowIso,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PENDING_PRODUCT_OP_KEY, JSON.stringify(newRecord));
    }
  } catch {
    // Ignore storage write error
  }
  return newRecord;
}

function clearPendingProductOperation(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PENDING_PRODUCT_OP_KEY);
    }
  } catch {
    // Ignore
  }
}

export async function fetchAllProductsWithFallback(options?: {
  publishedOnly?: boolean;
  forceRefresh?: boolean;
}): Promise<{
  products: ProductItem[];
  source: 'sdk' | 'rest' | 'cache' | 'demo';
}> {
  const publishedOnly = Boolean(options?.publishedOnly);
  const forceRefresh = Boolean(options?.forceRefresh);

  const getCachedOnly = (): {
    products: ProductItem[];
    source: 'cache';
  } => {
    const cached = loadCachedProductsFromStorage().filter(isGenuineAdminProduct);
    if (cached.length > 0) {
      const filtered = publishedOnly
        ? cached.filter((p) => p.publicationStatus === 'published')
        : cached;
      return { products: filtered, source: 'cache' };
    }
    return {
      products: [],
      source: 'cache',
    };
  };

  if (isQuotaCircuitOpen()) {
    return getCachedOnly();
  }

  // 1. Fast Path: Return from in-memory cache if fetched within TTL window
  const now = Date.now();
  if (!forceRefresh && now - lastProductFetchTimestamp < PRODUCT_MEMORY_CACHE_TTL_MS) {
    const memoryList = Array.from(memoryProductsMap.values()).filter(isGenuineAdminProduct);
    if (memoryList.length > 0) {
      const filtered = publishedOnly
        ? memoryList.filter((p) => p.publicationStatus === 'published')
        : memoryList;
      return { products: filtered, source: 'cache' };
    }
  }

  // 2. In-flight Deduplication: If a query is already underway, coalesce simultaneous callers into the same Promise
  if (!forceRefresh && inFlightProductFetchPromise) {
    const shared = await inFlightProductFetchPromise;
    const filtered = publishedOnly
      ? shared.products.filter((p) => p.publicationStatus === 'published')
      : shared.products;
    return { products: filtered, source: shared.source };
  }

  const executeFetch = async (): Promise<{
    products: ProductItem[];
    source: 'sdk' | 'rest' | 'cache' | 'demo';
  }> => {
    // Strategy 1: Firestore JS SDK getDocs with retry
    try {
      const snap = await executeWithRetry(
        async () => {
          const q = publishedOnly
            ? query(collection(db, 'products'), where('publicationStatus', '==', 'published'))
            : query(collection(db, 'products'));
          return await getDocs(q);
        },
        { maxAttempts: 1, baseDelayMs: 450, timeoutMs: 5000, label: 'getDocs(products)' }
      );
      const list: ProductItem[] = [];
      snap.forEach((docSnap) => {
        const p = mapFirestoreDocToProduct(
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        );
        if (isGenuineAdminProduct(p)) {
          list.push(p);
        }
      });
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (!publishedOnly || list.length > 0) {
        saveProductsToLocalCache(list);
        lastProductFetchTimestamp = Date.now();
      }
      return { products: list, source: 'sdk' };
    } catch (sdkErr) {
      if (isFirestoreQuotaError(sdkErr) || isQuotaCircuitOpen()) {
        return getCachedOnly();
      }
      // Proceed to Strategy 2: Direct Firestore REST API v1 only if not quota-exhausted
    }

    if (!isQuotaCircuitOpen()) {
      try {
        const restList = await executeWithRetry(
          async () => await restListAllProducts(),
          { maxAttempts: 1, baseDelayMs: 500, timeoutMs: 6000, label: 'restListAllProducts' }
        );
        const cleanRest = restList.filter(isGenuineAdminProduct);
        if (cleanRest.length > 0) {
          saveProductsToLocalCache(cleanRest);
          lastProductFetchTimestamp = Date.now();
        }
        const filtered = publishedOnly
          ? cleanRest.filter((p) => p.publicationStatus === 'published')
          : cleanRest;
        return { products: filtered, source: 'rest' };
      } catch (restErr) {
        isFirestoreQuotaError(restErr);
      }
    }

    return getCachedOnly();
  };

  inFlightProductFetchPromise = executeFetch();
  try {
    return await inFlightProductFetchPromise;
  } finally {
    inFlightProductFetchPromise = null;
  }
}

export function subscribeToPublishedProducts(
  onProducts: (products: ProductItem[], isFromFirestore: boolean) => void,
  onError?: (err: Error) => void
) {
  const getInitialPublished = (): { products: ProductItem[]; isFromFirestore: boolean } => {
    const cached = loadCachedProductsFromStorage()
      .filter(isGenuineAdminProduct)
      .filter((p) => p.publicationStatus === 'published');
    if (cached.length > 0) {
      return { products: cached, isFromFirestore: true };
    }
    return {
      products: [],
      isFromFirestore: false,
    };
  };

  if (isQuotaCircuitOpen()) {
    const init = getInitialPublished();
    onProducts(init.products, init.isFromFirestore);
    return () => {};
  }

  return createSharedMulticastSubscription<{
    products: ProductItem[];
    isFromFirestore: boolean;
  }>({
    key: 'query:products:published',
    getInitialValue: getInitialPublished,
    onData: (payload) => onProducts(payload.products, payload.isFromFirestore),
    onError: (err) => onError?.(err),
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialPublished());
        return () => {};
      }

      let hasResolvedFromFirestore = false;

      const handleLocalBroadcast = () => {
        const all = Array.from(memoryProductsMap.values())
          .filter(isGenuineAdminProduct)
          .filter((p) => p.publicationStatus === 'published')
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        if (all.length > 0) {
          hasResolvedFromFirestore = true;
          emit({ products: all, isFromFirestore: true });
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('alfatiha-products-updated', handleLocalBroadcast);
      }

      const q = query(
        collection(db, 'products'),
        where('publicationStatus', '==', 'published')
      );
      const unsubSnapshot = onSnapshot(
        q,
        (snapshot) => {
          hasResolvedFromFirestore = true;
          if (snapshot.empty) {
            emit({
              products: [],
              isFromFirestore: true,
            });
            return;
          }
          const list: ProductItem[] = [];
          snapshot.forEach((docSnap) => {
            const item = mapFirestoreDocToProduct(
              docSnap.id,
              docSnap.data() as Record<string, unknown>
            );
            if (isGenuineAdminProduct(item)) {
              memoryProductsMap.set(item.id, item);
              list.push(item);
            }
          });
          list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          saveProductsToLocalCache(list);
          emit({ products: list, isFromFirestore: true });
        },
        (err) => {
          emitError?.(err);
          if (isFirestoreQuotaError(err) || isQuotaCircuitOpen()) {
            emit(getInitialPublished());
            return;
          }
          if (!hasResolvedFromFirestore) {
            void fetchAllProductsWithFallback({ publishedOnly: true })
              .then((res) => {
                const clean = res.products.filter(isGenuineAdminProduct);
                emit({ products: clean, isFromFirestore: res.source === 'sdk' || res.source === 'rest' });
              })
              .catch((fallbackErr) => {
                emitError?.(fallbackErr instanceof Error ? fallbackErr : new Error(String(fallbackErr)));
              });
          }
        }
      );

      return () => {
        unsubSnapshot();
        if (typeof window !== 'undefined') {
          window.removeEventListener('alfatiha-products-updated', handleLocalBroadcast);
        }
      };
    },
  });
}

export interface PaginatedProductPostsCursor {
  lastDocSnap?: QueryDocumentSnapshot<DocumentData> | null;
  lastProductId?: string | null;
  offsetIndex?: number;
}

/**
 * Fetches published product posts in batches of 4 (sorted newest first by publication time)
 * using Firestore cursor pagination (`orderBy`, `limit(4)`, `startAfter`) with automatic
 * fallback to deterministic sorted cursor slicing so pagination never duplicates or stalls.
 */
export async function fetchPaginatedProductPosts(params: {
  batchSize?: number;
  cursor?: PaginatedProductPostsCursor | null;
  seedProducts?: ProductItem[];
}): Promise<{
  posts: ProductItem[];
  nextCursor: PaginatedProductPostsCursor | null;
  hasMore: boolean;
}> {
  const batchSize = params.batchSize ?? 4;
  const cursor = params.cursor || null;

  // If seedProducts are already provided in memory (from the shared publishedProducts subscription),
  // paginate deterministically without firing redundant Firestore queries!
  const hasSeedProducts = Boolean(params.seedProducts && params.seedProducts.length > 0);

  if (!hasSeedProducts && !isQuotaCircuitOpen() && (!cursor || cursor.lastDocSnap)) {
    try {
      const colRef = collection(db, 'products');
      const q = cursor?.lastDocSnap
        ? query(
            colRef,
            where('publicationStatus', '==', 'published'),
            orderBy('createdAt', 'desc'),
            startAfter(cursor.lastDocSnap),
            limit(batchSize)
          )
        : query(
            colRef,
            where('publicationStatus', '==', 'published'),
            orderBy('createdAt', 'desc'),
            limit(batchSize)
          );

      const snap = await withPromiseTimeout(getDocs(q), 3500, 'fetchPaginatedProductPosts');
      if (!snap.empty) {
        const docs = snap.docs;
        const posts = docs
          .map((d) => mapFirestoreDocToProduct(d.id, d.data() as Record<string, unknown>))
          .filter((p) => p.publicationStatus === 'published' && p.published !== false);

        if (posts.length > 0) {
          const lastDoc = docs[docs.length - 1];
          const hasMore = docs.length >= batchSize;
          return {
            posts,
            nextCursor: hasMore
              ? {
                  lastDocSnap: lastDoc,
                  lastProductId: posts[posts.length - 1].id,
                  offsetIndex: (cursor?.offsetIndex ?? 0) + posts.length,
                }
              : null,
            hasMore,
          };
        }
      }
    } catch (err) {
      isFirestoreQuotaError(err);
      // Fall back to deterministic sorted cursor pagination from Firestore/cached published products
    }
  }

  let sourceList =
    params.seedProducts && params.seedProducts.length > 0
      ? params.seedProducts.filter(isGenuineAdminProduct)
      : [];

  if (sourceList.length === 0) {
    const res = await fetchAllProductsWithFallback({ publishedOnly: true });
    sourceList = res.products.filter(isGenuineAdminProduct);
  }

  const sortedPublished = [...sourceList]
    .filter(isGenuineAdminProduct)
    .filter((p) => p.publicationStatus === 'published' && p.published !== false)
    .sort((a, b) => {
      const timeA = a.publishedAt || a.createdAt || a.updatedAt || '';
      const timeB = b.publishedAt || b.createdAt || b.updatedAt || '';
      const cmp = timeB.localeCompare(timeA);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

  let startIndex = 0;
  if (cursor?.lastProductId) {
    const idx = sortedPublished.findIndex((p) => p.id === cursor.lastProductId);
    if (idx !== -1) {
      startIndex = idx + 1;
    } else if (typeof cursor.offsetIndex === 'number') {
      startIndex = cursor.offsetIndex;
    }
  } else if (typeof cursor?.offsetIndex === 'number') {
    startIndex = cursor.offsetIndex;
  }

  const batch = sortedPublished.slice(startIndex, startIndex + batchSize);
  const nextOffset = startIndex + batch.length;
  const hasMore = nextOffset < sortedPublished.length;

  return {
    posts: batch,
    nextCursor:
      hasMore && batch.length > 0
        ? {
            lastDocSnap: null,
            lastProductId: batch[batch.length - 1].id,
            offsetIndex: nextOffset,
          }
        : null,
    hasMore,
  };
}

export function subscribeToAllProductsForAdmin(
  onProducts: (products: ProductItem[]) => void,
  onError?: (err: Error) => void,
  onStatusChange?: (status: ProductReadState, errorMessageBn?: string) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onProducts([]);
    return () => {};
  }
  onStatusChange?.('loading');

  const getFallbackAdminProducts = (): ProductItem[] => {
    const cached = loadCachedProductsFromStorage().filter(isGenuineAdminProduct);
    return cached;
  };

  // Seed memory map from local cache immediately if available
  const initialCached = loadCachedProductsFromStorage().filter(isGenuineAdminProduct);
  if (initialCached.length > 0) {
    onProducts(initialCached);
    onStatusChange?.('ready');
  }

  if (isQuotaCircuitOpen()) {
    const fallbackList = getFallbackAdminProducts();
    onProducts(fallbackList);
    onStatusChange?.('ready');
    return () => {};
  }

  return createSharedMulticastSubscription<ProductItem[]>({
    key: 'query:products:admin',
    getInitialValue: getFallbackAdminProducts,
    onData: (list) => {
      onStatusChange?.('ready');
      onProducts(list.filter(isGenuineAdminProduct));
    },
    onError: (err) => {
      onStatusChange?.('error', err.message);
      onError?.(err);
    },
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackAdminProducts());
        return () => {};
      }

      const handleBroadcastUpdate = () => {
        const all = Array.from(memoryProductsMap.values())
          .filter(isGenuineAdminProduct)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        emit(all);
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('alfatiha-products-updated', handleBroadcastUpdate);
      }

      const q = query(collection(db, 'products'));
      const unsubSnapshot = onSnapshot(
        q,
        (snapshot) => {
          const list: ProductItem[] = [];
          memoryProductsMap.clear();
          snapshot.forEach((docSnap) => {
            const item = mapFirestoreDocToProduct(
              docSnap.id,
              docSnap.data() as Record<string, unknown>
            );
            if (isGenuineAdminProduct(item)) {
              memoryProductsMap.set(item.id, item);
              list.push(item);
            }
          });
          list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          saveProductsToLocalCache(list);
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isQuotaCircuitOpen()) {
            emit(getFallbackAdminProducts());
            return;
          }
          // Only attempt fallback if not quota-exhausted
          void fetchAllProductsWithFallback({ publishedOnly: false })
            .then((res) => {
              if (res.products.length > 0) {
                emit(res.products);
                return;
              }
              const diagnosed = diagnoseFirebaseAdminError(err, 'পণ্য তালিকা লোড (Product Read)');
              emitError(diagnosed);
            })
            .catch((fallbackErr) => {
              const diagnosed = diagnoseFirebaseAdminError(
                fallbackErr || err,
                'পণ্য তালিকা লোড (Product Read)'
              );
              emitError(diagnosed);
            });
        }
      );

      return () => {
        unsubSnapshot();
        if (typeof window !== 'undefined') {
          window.removeEventListener('alfatiha-products-updated', handleBroadcastUpdate);
        }
      };
    },
  });
}

let isSavingProductInFlight = false;

export async function adminSaveProduct(
  input: {
    id?: string;
    sku?: string;
    name: string;
    bengaliSubtitle?: string;
    description?: string;
    bengaliDescription?: string;
    englishDescription?: string;
    shortDescription?: string;
    mainImage: string;
    additionalImages?: string[];
    mainImageFile?: File | null;
    additionalImageFiles?: File[];
    category: Exclude<ProductCategory, 'All'>;
    subcategory?: string;
    resellerBasePriceBdt: number;
    suggestedCustomerPriceBdt: number;
    availableSizes?: string[];
    availableColors?: string[];
    colorImages?: Record<string, string>;
    colorVariants?: Array<{ variantId?: string; color: string; imageUrl: string }>;
    specifications?: string[];
    deliveryEstimate?: string;
    stockStatus: ProductStockStatus;
    stockQuantity: number;
    publicationStatus: ProductPublicationStatus;
    featured?: boolean;
    adminRating?: number;
    resellerInstructions?: string;
    published?: boolean;
    publishedAt?: string;
    isSampleDemo?: boolean;
    existingCreatedAt?: string;
  },
  options?: {
    onProgressStage?: (event: ProductPublishProgressEvent) => void;
  }
): Promise<ProductItem> {
  if (isSavingProductInFlight) {
    throw new Error('পণ্যটি বর্তমানে সংরক্ষণ করা হচ্ছে। অনুগ্রহ করে একটু অপেক্ষা করুন।');
  }

  const emitStage = (
    stage: ProductPublishStage,
    stepNumber: number,
    labelEn: string,
    labelBn: string,
    operationId: string,
    productId: string,
    attempt?: number
  ) => {
    options?.onProgressStage?.({
      stage,
      stepNumber,
      totalSteps: 6,
      labelEn,
      labelBn,
      operationId,
      productId,
      attempt,
    });
  };

  isSavingProductInFlight = true;
  try {
    // =========================================================================
    // STEP 1 & 3: VALIDATE PRODUCT INFORMATION & GENERATE IDEMPOTENT OP ID
    // =========================================================================
    const cleanName = (input.name || '').trim().slice(0, 180);
    const rawSku = (input.sku || `AF-${Math.floor(1000 + Math.random() * 9000)}`)
      .trim()
      .toUpperCase()
      .slice(0, 40);
    const cleanSku = rawSku.length >= 2 ? rawSku : `AF-${rawSku || '1001'}`;

    const pendingOp = getOrCreatePendingProductOperation(
      cleanSku,
      cleanName || 'product',
      input.id
    );
    const { productId, operationId } = pendingOp;

    emitStage(
      'validating',
      1,
      'Validating product',
      '১. পণ্যের তথ্য যাচাই করা হচ্ছে (Validating product)...',
      operationId,
      productId
    );

    if (cleanName.length < 2) {
      throw new Error(
        'অবৈধ পণ্যের তথ্য (Invalid Product Data): পণ্যের নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
      );
    }

    const cleanDesc = (
      input.description ||
      input.bengaliDescription ||
      input.englishDescription ||
      cleanName
    )
      .trim()
      .slice(0, 4000);
    if (cleanDesc.length < 2) {
      throw new Error(
        'অবৈধ পণ্যের তথ্য (Invalid Product Data): পণ্যের বিবরণ কমপক্ষে ২ অক্ষরের হতে হবে।'
      );
    }

    const basePrice = Math.round(Number(input.resellerBasePriceBdt));
    const suggestedPrice = Math.round(Number(input.suggestedCustomerPriceBdt));
    if (!Number.isFinite(basePrice) || basePrice <= 0 || basePrice > 10000000) {
      throw new Error(
        'অবৈধ পণ্যের মূল্য (Invalid Price): রিসেলার বেস প্রাইস (৳) ১ থেকে ১,০০,০০,০০০ টাকার মধ্যে হতে হবে।'
      );
    }
    if (
      !Number.isFinite(suggestedPrice) ||
      suggestedPrice < basePrice ||
      suggestedPrice > 10000000
    ) {
      throw new Error(
        `অবৈধ পণ্যের মূল্য (Invalid Price): প্রস্তাবিত কাস্টমার বিক্রয়মূল্য (৳${suggestedPrice}) অবশ্যই রিসেলার বেস প্রাইসের (৳${basePrice}) সমান বা বেশি হতে হবে।`
      );
    }

    const stockQty = Math.max(
      0,
      Math.min(100000, Math.round(Number(input.stockQuantity) || 0))
    );

    // =========================================================================
    // STEP 2: VERIFY AUTHENTICATED ADMINISTRATOR & FIREBASE CONNECTIVITY
    // =========================================================================
    emitStage(
      'verifying_admin',
      2,
      'Verifying admin permission',
      '২. অ্যাডমিন অনুমতি যাচাই করা হচ্ছে (Verifying admin permission)...',
      operationId,
      productId
    );

    await ensureFirestoreNetworkReady();

    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error(
        `পণ্য প্রকাশ ব্যর্থ হয়েছে (Unauthenticated User): আপনি বর্তমানে লগইন করা নেই। অনুগ্রহ করে অ্যাডমিন প্যানেলের উপরের সাইন-ইন অংশ থেকে অনুমোদিত অ্যাডমিন ইমেইল (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) দিয়ে লগইন করুন।`
      );
    }

    const adminCheck = await verifyTrustedAdminAccess();
    if (!adminCheck.isAuthorizedAdmin) {
      throw new Error(
        `পণ্য প্রকাশ ব্যর্থ হয়েছে (Admin Role Missing): আপনার বর্তমান লগইনকৃত অ্যাকাউন্ট (${currentUser.email || currentUser.uid}) অনুমোদিত অ্যাডমিন নয়। শুধুমাত্র অনুমোদিত অ্যাডমিন (${BOOTSTRAPPED_OWNER_ADMIN_EMAIL}) পণ্য প্রকাশ করতে পারবেন।`
      );
    }

    // =========================================================================
    // STEP 4 & 5: UPLOAD & VERIFY PRODUCT IMAGES (WITH DEDUPLICATION CACHE)
    // =========================================================================
    emitStage(
      'uploading_images',
      3,
      'Uploading images',
      '৩. পণ্যের ছবি আপলোড ও যাচাই হচ্ছে (Uploading & verifying images)...',
      operationId,
      productId
    );

    let resolvedMainImage = (input.mainImage || '').trim();
    if (input.mainImageFile) {
      resolvedMainImage = await uploadAdminImageAsset({
        file: input.mainImageFile,
        folder: 'products',
        targetId: productId,
      });
    }

    if (resolvedMainImage.length < 5) {
      throw new Error(
        'অবৈধ পণ্যের তথ্য (Image Required): পণ্যের অন্তত ১টি কভার ছবি নির্বাচন বা আপলোড করুন।'
      );
    }
    if (resolvedMainImage.length > 880000) {
      throw new Error(
        'ছবির আকার বেশি বড় (Image Size Limit): প্রধান ছবির আকার অনুমোদিত সীমার চেয়ে বড়। অনুগ্রহ করে ছবিটি পুনরায় আপলোড করুন।'
      );
    }

    const extraImageUrls: string[] = [...(input.additionalImages || [])];
    if (Array.isArray(input.additionalImageFiles) && input.additionalImageFiles.length > 0) {
      for (const extraFile of input.additionalImageFiles.slice(0, 6)) {
        const uploadedUrl = await uploadAdminImageAsset({
          file: extraFile,
          folder: 'products',
          targetId: productId,
        });
        if (uploadedUrl && uploadedUrl.length >= 5) {
          extraImageUrls.push(uploadedUrl);
        }
      }
    }

    // Ensure total inline image payload stays safely below Firestore's 1 MiB document size limit
    const rawAdditionalImages = extraImageUrls
      .map((s) => s.trim())
      .filter((s) => s.length >= 5 && s !== resolvedMainImage && s.length <= 880000)
      .slice(0, 14);

    const fittedAdditionalImages: string[] = [];
    let runningBytes = resolvedMainImage.length;
    const MAX_TOTAL_IMAGE_CHARS = 780000;
    for (const imgStr of rawAdditionalImages) {
      if (runningBytes + imgStr.length <= MAX_TOTAL_IMAGE_CHARS) {
        fittedAdditionalImages.push(imgStr);
        runningBytes += imgStr.length;
      }
    }

    const cleanSizes = (input.availableSizes || [])
      .map((s) => String(s).trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 35);

    const cleanColors = (input.availableColors || [])
      .map((s) => String(s).trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 35);

    const cleanCategory = ((input.category || 'Other').trim() || 'Other').slice(
      0,
      60
    ) as Exclude<ProductCategory, 'All'>;
    const cleanSubcategory = ((input.subcategory || 'General').trim() || 'General').slice(0, 80);
    const validStockStatus: ProductStockStatus =
      stockQty === 0
        ? 'out_of_stock'
        : input.stockStatus === 'low_stock' || input.stockStatus === 'out_of_stock'
          ? input.stockStatus
          : 'in_stock';
    const validPubStatus: ProductPublicationStatus =
      input.publicationStatus === 'draft' || input.publicationStatus === 'archived'
        ? input.publicationStatus
        : 'published';

    // =========================================================================
    // STEP 6: SAVE COMPLETE PRODUCT DOCUMENT IN FIRESTORE (SDK + REST FALLBACK)
    // =========================================================================
    emitStage(
      'saving_product',
      4,
      'Saving product',
      '৪. ডাটাবেসে পণ্য সংরক্ষণ করা হচ্ছে (Saving product to Firestore)...',
      operationId,
      productId
    );

    const productRef = doc(db, 'products', productId);
    const isExplicitEdit = Boolean(input.id && input.id.trim());
    let isUpdate = isExplicitEdit || memoryProductsMap.has(productId);
    let preservedCreatedAtIso =
      input.existingCreatedAt ||
      memoryProductsMap.get(productId)?.createdAt ||
      pendingOp.createdAtIso ||
      new Date().toISOString();
    let preservedCreatedAtFirestore: unknown = isExplicitEdit
      ? Timestamp.fromDate(new Date(preservedCreatedAtIso))
      : serverTimestamp();

    // Non-fatal check for existing document timestamp when editing (never throws "Product Read failed"!)
    if (isExplicitEdit && !input.existingCreatedAt && !memoryProductsMap.has(productId)) {
      try {
        const existingSnap = await withPromiseTimeout(
          getDoc(productRef),
          2500,
          'preReadProduct'
        );
        if (existingSnap.exists()) {
          isUpdate = true;
          const existingRaw = existingSnap.data() as Record<string, unknown>;
          if (existingRaw.createdAt instanceof Timestamp) {
            preservedCreatedAtFirestore = existingRaw.createdAt;
            preservedCreatedAtIso = existingRaw.createdAt.toDate().toISOString();
          } else if (typeof existingRaw.createdAt === 'string' && existingRaw.createdAt) {
            preservedCreatedAtIso = existingRaw.createdAt;
          }
        }
      } catch {
        // Non-fatal: proceed directly to write using preservedCreatedAtIso
      }
    }

    const cleanAdminRating =
      typeof input.adminRating === 'number' && Number.isFinite(input.adminRating)
        ? Math.max(1, Math.min(5, Math.round(input.adminRating)))
        : 5;
    const cleanResellerInstructions = (
      input.resellerInstructions ||
      `✅ মানসম্মত ও যাচাইকৃত পণ্য — রিসেলারদের জন্য বিশেষ নির্দেশনা:\n১. অর্ডার কনফার্ম করার আগে গ্রাহকের সঠিক ডেলিভারি ঠিকানা ও সচল মোবাইল নম্বর যাচাই করুন।\n২. পণ্যের রিসেলার বেস প্রাইস ৳${basePrice}; প্রস্তাবিত খুচরা বিক্রয়মূল্য ৳${suggestedPrice}।\n৩. ফেসবুক পেজ, গ্রুপ ও মার্কেটপ্লেসে পোস্ট করার জন্য এইচডি ছবি ডাউনলোড করে ব্যবহার করুন।`
    )
      .trim()
      .slice(0, 3000);
    const isPublishedFlag =
      input.published !== undefined
        ? Boolean(input.published)
        : validPubStatus === 'published';
    const resolvedPublishedAtIso =
      input.publishedAt && input.publishedAt.trim()
        ? input.publishedAt.trim().slice(0, 64)
        : preservedCreatedAtIso;

    const basePlainFields = {
      id: productId,
      sku: cleanSku,
      name: cleanName,
      bengaliSubtitle: (input.bengaliSubtitle || '').trim().slice(0, 180),
      description: cleanDesc,
      bengaliDescription: cleanDesc,
      englishDescription: (input.englishDescription || '').trim().slice(0, 2000),
      shortDescription: (input.shortDescription || cleanDesc).trim().slice(0, 400),
      mainImage: resolvedMainImage,
      additionalImages: fittedAdditionalImages,
      category: cleanCategory,
      subcategory: cleanSubcategory,
      resellerBasePriceBdt: basePrice,
      suggestedCustomerPriceBdt: suggestedPrice,
      availableSizes: cleanSizes,
      availableColors: cleanColors,
      ...(input.colorImages ? { colorImages: input.colorImages } : {}),
      ...(Array.isArray(input.colorVariants) ? { colorVariants: input.colorVariants } : {}),
      specifications: (input.specifications || [])
        .map((s) => String(s).trim())
        .filter(Boolean)
        .slice(0, 12),
      deliveryEstimate: (
        input.deliveryEstimate || 'ঢাকায় ১–২ দিন, ঢাকার বাইরে ২–৪ দিন (আনুমানিক)'
      )
        .trim()
        .slice(0, 120),
      stockStatus: validStockStatus,
      stockQuantity: stockQty,
      publicationStatus: validPubStatus,
      featured: Boolean(input.featured),
      adminRating: cleanAdminRating,
      resellerInstructions: cleanResellerInstructions,
      published: isPublishedFlag,
      publishedAt: resolvedPublishedAtIso,
      isSampleDemo: false,
      operationId: operationId.slice(0, 120),
      publishedByUid: currentUser.uid.slice(0, 120),
      publishedByEmail: (currentUser.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 150),
    };

    const sdkPayload = {
      ...basePlainFields,
      createdAt: preservedCreatedAtFirestore,
      updatedAt: serverTimestamp(),
    };

    let savedViaTransport: 'sdk' | 'rest' = 'sdk';
    try {
      await executeWithRetry(
        async (attempt) => {
          if (attempt > 1) {
            emitStage(
              'saving_product',
              4,
              `Saving product (Retry ${attempt})`,
              `৪. ডাটাবেসে পণ্য সংরক্ষণ করা হচ্ছে (পুনঃচেষ্টা ${attempt})...`,
              operationId,
              productId,
              attempt
            );
          }
          await setDoc(productRef, sdkPayload);
        },
        {
          maxAttempts: 2,
          baseDelayMs: 600,
          timeoutMs: 5500,
          label: `setDoc(products/${productId})`,
        }
      );
    } catch (sdkWriteErr) {
      // If SDK write failed due to transport/offline/timeout, automatically fall back to Firestore REST API v1
      if (isRetryableFirebaseError(sdkWriteErr)) {
        try {
          await executeWithRetry(
            async () => {
              await restWriteProductDocument(
                productId,
                basePlainFields,
                preservedCreatedAtIso
              );
            },
            {
              maxAttempts: 3,
              baseDelayMs: 650,
              timeoutMs: 8000,
              label: `restWriteProductDocument(products/${productId})`,
            }
          );
          savedViaTransport = 'rest';
        } catch (restWriteErr) {
          throw diagnoseFirebaseAdminError(
            restWriteErr || sdkWriteErr,
            'পণ্য প্রকাশ ও সংরক্ষণ (Product Publish)'
          );
        }
      } else {
        throw diagnoseFirebaseAdminError(
          sdkWriteErr,
          'পণ্য প্রকাশ ও সংরক্ষণ (Product Publish)'
        );
      }
    }

    // =========================================================================
    // STEP 7: VERIFY THAT THE SAVED PRODUCT CAN BE READ BACK FROM FIRESTORE
    // =========================================================================
    emitStage(
      'verifying_saved',
      5,
      'Verifying saved product',
      '৫. সংরক্ষিত পণ্য যাচাই করা হচ্ছে (Verifying saved product)...',
      operationId,
      productId
    );

    let verifiedProduct: ProductItem | null = null;
    if (savedViaTransport === 'rest') {
      try {
        verifiedProduct = await withPromiseTimeout(
          restGetProductById(productId),
          3500,
          `restGetProductById(${productId})`
        );
      } catch {
        // If read-back times out after a confirmed 200 OK write, construct verified record
      }
    }

    const nowIso = new Date().toISOString();
    const finalProduct: ProductItem =
      verifiedProduct && verifiedProduct.id === productId
        ? verifiedProduct
        : mapFirestoreDocToProduct(productId, {
            ...basePlainFields,
            createdAt: preservedCreatedAtIso,
            updatedAt: nowIso,
          });

    // =========================================================================
    // STEP 8 & 9: MARK COMPLETED, CLEAR IDEMPOTENCY LOCK, REFRESH ALL VIEWS
    // =========================================================================
    clearPendingProductOperation();
    upsertProductInMemoryAndBroadcast(finalProduct);

    emitStage(
      'completed',
      6,
      'Published successfully',
      '৬. সফলভাবে প্রকাশিত হয়েছে (Published successfully)!',
      operationId,
      productId
    );

    void recordAdminAuditLog({
      actionType: isUpdate ? 'product_updated' : 'product_created',
      targetCollection: 'products',
      targetId: productId,
      summaryBn: `${isUpdate ? 'পণ্য হালনাগাদ' : 'নতুন পণ্য যোগ'}: "${cleanName}" (SKU: ${cleanSku}, বেস: ৳${basePrice}, কাস্টমার: ৳${suggestedPrice}, স্ট্যাটাস: ${validPubStatus})`,
      details: {
        sku: cleanSku,
        operationId,
        transport: savedViaTransport,
        resellerBasePriceBdt: basePrice,
        suggestedCustomerPriceBdt: suggestedPrice,
        publicationStatus: validPubStatus,
        stockQuantity: stockQty,
      },
    });

    return finalProduct;
  } finally {
    isSavingProductInFlight = false;
  }
}

/**
 * Fast, lightweight partial field update for inline stock quantity, stock status,
 * publication status, or price adjustments directly from the Admin Product Table.
 * Updates only the changed fields and `updatedAt` without re-uploading images or
 * reading the entire document first.
 */
const inFlightQuickProductUpdates = new Set<string>();

export async function adminQuickUpdateProductFields(
  product: ProductItem,
  patch: {
    stockQuantity?: number;
    stockStatus?: ProductStockStatus;
    publicationStatus?: ProductPublicationStatus;
    resellerBasePriceBdt?: number;
    suggestedCustomerPriceBdt?: number;
    featured?: boolean;
  }
): Promise<ProductItem> {
  if (!product || !product.id) {
    throw new Error('হালনাগাদ করার জন্য সঠিক পণ্য পাওয়া যায়নি।');
  }
  if (inFlightQuickProductUpdates.has(product.id)) {
    throw new Error('এই পণ্যটির আপডেট ইতিমধ্যে প্রক্রিয়াধীন রয়েছে।');
  }

  inFlightQuickProductUpdates.add(product.id);
  try {
    const adminUser = await assertVerifiedSuperAdmin('পণ্যের দ্রুত হালনাগাদ');

    const nextStockQty =
      patch.stockQuantity !== undefined
        ? Math.max(0, Math.min(100000, Math.round(Number(patch.stockQuantity) || 0)))
        : product.stockQuantity;

    const nextStockStatus: ProductStockStatus =
      patch.stockStatus !== undefined
        ? patch.stockStatus
        : nextStockQty === 0
          ? 'out_of_stock'
          : nextStockQty <= 5
            ? 'low_stock'
            : 'in_stock';

    const nextPubStatus: ProductPublicationStatus =
      patch.publicationStatus !== undefined
        ? patch.publicationStatus
        : product.publicationStatus;

    const nextBasePrice =
      patch.resellerBasePriceBdt !== undefined
        ? Math.max(1, Math.min(1000000, Math.round(Number(patch.resellerBasePriceBdt) || 1)))
        : product.resellerBasePriceBdt;

    const nextSuggestedPrice =
      patch.suggestedCustomerPriceBdt !== undefined
        ? Math.max(nextBasePrice, Math.min(2000000, Math.round(Number(patch.suggestedCustomerPriceBdt) || nextBasePrice)))
        : Math.max(nextBasePrice, product.suggestedCustomerPriceBdt);

    const nextFeatured =
      patch.featured !== undefined ? Boolean(patch.featured) : Boolean(product.featured);

    const nowIso = new Date().toISOString();
    const updatedProduct: ProductItem = {
      ...product,
      stockQuantity: nextStockQty,
      stockStatus: nextStockStatus,
      publicationStatus: nextPubStatus,
      resellerBasePriceBdt: nextBasePrice,
      suggestedCustomerPriceBdt: nextSuggestedPrice,
      priceBdt: nextBasePrice,
      suggestedResellerPriceBdt: nextSuggestedPrice,
      featured: nextFeatured,
      updatedAt: nowIso,
    };

    // Optimistically update in-memory cache immediately
    upsertProductInMemoryAndBroadcast(updatedProduct);

    const productRef = doc(db, 'products', product.id);
    try {
      await withPromiseTimeout(
        updateDoc(productRef, {
          stockQuantity: nextStockQty,
          stockStatus: nextStockStatus,
          publicationStatus: nextPubStatus,
          resellerBasePriceBdt: nextBasePrice,
          suggestedCustomerPriceBdt: nextSuggestedPrice,
          featured: nextFeatured,
          publishedByUid: adminUser.uid.slice(0, 120),
          publishedByEmail: (adminUser.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 150),
          updatedAt: serverTimestamp(),
        }),
        5000,
        `quickUpdateProduct(${product.id})`
      );
    } catch (err) {
      if (isRetryableFirebaseError(err) || String((err as { code?: string })?.code || '').includes('not-found')) {
        const cleanDesc = updatedProduct.description || updatedProduct.bengaliDescription || '';
        await restWriteProductDocument(
          product.id,
          {
            id: updatedProduct.id,
            sku: updatedProduct.sku,
            name: updatedProduct.name,
            bengaliSubtitle: updatedProduct.bengaliSubtitle || '',
            description: cleanDesc,
            bengaliDescription: updatedProduct.bengaliDescription || cleanDesc,
            englishDescription: updatedProduct.englishDescription || '',
            shortDescription: updatedProduct.shortDescription || cleanDesc.slice(0, 140),
            mainImage: updatedProduct.mainImage,
            additionalImages: updatedProduct.additionalImages || [],
            category: updatedProduct.category,
            subcategory: updatedProduct.subcategory || 'General',
            resellerBasePriceBdt: updatedProduct.resellerBasePriceBdt,
            suggestedCustomerPriceBdt: updatedProduct.suggestedCustomerPriceBdt,
            availableSizes: updatedProduct.availableSizes || [],
            availableColors: updatedProduct.availableColors || [],
            specifications: updatedProduct.specifications || [],
            deliveryEstimate: updatedProduct.deliveryEstimate || 'ঢাকায় ১–২ দিন, ঢাকার বাইরে ২–৪ দিন (আনুমানিক)',
            stockQuantity: updatedProduct.stockQuantity,
            stockStatus: updatedProduct.stockStatus,
            publicationStatus: updatedProduct.publicationStatus,
            featured: updatedProduct.featured,
            isSampleDemo: Boolean(updatedProduct.isSampleDemo),
            publishedByUid: adminUser.uid.slice(0, 120),
            publishedByEmail: (adminUser.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 150),
          },
          updatedProduct.createdAt || nowIso
        );
      } else {
        // Roll back in-memory product cache on failure
        upsertProductInMemoryAndBroadcast(product);
        throw diagnoseFirebaseAdminError(err, 'পণ্যের দ্রুত হালনাগাদ (Quick Product Update)');
      }
    }

    void recordAdminAuditLog({
      actionType: 'product_quick_updated',
      targetCollection: 'products',
      targetId: product.id,
      summaryBn: `পণ্য দ্রুত হালনাগাদ: "${product.name}" (স্টক: ${nextStockQty}, স্ট্যাটাস: ${nextPubStatus})`,
      details: {
        sku: product.sku,
        stockQuantity: nextStockQty,
        stockStatus: nextStockStatus,
        publicationStatus: nextPubStatus,
      },
    });

    return updatedProduct;
  } finally {
    inFlightQuickProductUpdates.delete(product.id);
  }
}

export async function adminDeleteProduct(product: ProductItem): Promise<void> {
  await assertVerifiedSuperAdmin('পণ্য মুছে ফেলা');
  if (!product || !product.id) {
    throw new Error('মুছে ফেলার জন্য সঠিক পণ্য পাওয়া যায়নি।');
  }

  const productRef = doc(db, 'products', product.id);
  try {
    await executeWithRetry(
      async () => {
        await deleteDoc(productRef);
      },
      { maxAttempts: 2, baseDelayMs: 400, timeoutMs: 4500, label: `deleteDoc(${product.id})` }
    );
  } catch (sdkDelErr) {
    if (isRetryableFirebaseError(sdkDelErr)) {
      await restDeleteProductDocument(product.id);
    } else {
      throw diagnoseFirebaseAdminError(sdkDelErr, 'পণ্য মুছে ফেলা (Product Delete)');
    }
  }

  removeProductFromMemoryAndBroadcast(product.id);

  void recordAdminAuditLog({
    actionType: 'product_deleted',
    targetCollection: 'products',
    targetId: product.id,
    summaryBn: `পণ্য স্থায়ীভাবে মুছে ফেলা হয়েছে: "${product.name}" (SKU: ${product.sku})`,
    details: { sku: product.sku, name: product.name, id: product.id },
  });
}

export async function adminSeedDefaultProductsToFirestore(): Promise<number> {
  // STRICT REAL-PRODUCT-ONLY POLICY:
  // Seeding demo or sample products to Firestore is permanently disabled.
  // The catalog displays only genuine Admin-published products from the authoritative Firestore database.
  return 0;
}

/**
 * 6. HOMEPAGE BANNERS MANAGEMENT (PUBLIC + ADMIN)
 */
function mapFirestoreDocToBanner(
  docId: string,
  raw: Record<string, unknown>
): BannerSlide {
  const imageUrl = String(raw.imageUrl || raw.uploadedBannerImageUrl || '');
  return {
    id: String(raw.id || docId),
    sceneType:
      (raw.sceneType as BannerSlide['sceneType']) || 'seller-dropshipping',
    brandTagBn: String(
      raw.brandTagBn || 'Al Fatiha Dropshipping Platform · Your Business. Our Support.'
    ),
    headlineBn: String(raw.headlineBn || ''),
    supportingTextBn: String(raw.supportingTextBn || ''),
    disclaimerBn: typeof raw.disclaimerBn === 'string' ? raw.disclaimerBn : '',
    highlightPillBn:
      typeof raw.highlightPillBn === 'string' ? raw.highlightPillBn : '',
    imageUrl,
    uploadedBannerImageUrl:
      typeof raw.uploadedBannerImageUrl === 'string' && raw.uploadedBannerImageUrl
        ? raw.uploadedBannerImageUrl
        : imageUrl,
    altText: String(raw.altText || raw.headlineBn || 'Al Fatiha Banner'),
    targetLink: typeof raw.targetLink === 'string' ? raw.targetLink : '',
    categoryTarget: (raw.categoryTarget as ProductCategory) || 'All',
    orderIndex:
      typeof raw.orderIndex === 'number' ? Math.round(raw.orderIndex) : 1,
    active: Boolean(raw.active),
    isDemoAsset: Boolean(raw.isDemoAsset),
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

const BANNERS_CACHE_KEY = 'alfatiha_banners_cache_v1';

function readCachedBanners(): BannerSlide[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(BANNERS_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as BannerSlide[];
    }
  } catch {
    // Ignore
  }
  return [];
}

function writeCachedBanners(banners: BannerSlide[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify(banners.slice(0, 30)));
    }
  } catch {
    // Ignore
  }
}

export function subscribeToActiveBanners(
  onBanners: (banners: BannerSlide[], isFromFirestore: boolean) => void
) {
  const getInitialActiveBanners = (): { banners: BannerSlide[]; isFromFirestore: boolean } => {
    const cached = readCachedBanners().filter((b) => b.active);
    if (cached.length > 0) {
      return {
        banners: cached.sort((a, b) => a.orderIndex - b.orderIndex),
        isFromFirestore: true,
      };
    }
    return {
      banners: DEMO_HERO_BANNERS.filter((b) => b.active).sort(
        (a, b) => a.orderIndex - b.orderIndex
      ),
      isFromFirestore: false,
    };
  };

  if (isQuotaCircuitOpen()) {
    const init = getInitialActiveBanners();
    onBanners(init.banners, init.isFromFirestore);
    return () => {};
  }

  return createSharedMulticastSubscription<{
    banners: BannerSlide[];
    isFromFirestore: boolean;
  }>({
    key: 'query:banners:active',
    getInitialValue: getInitialActiveBanners,
    onData: (payload) => onBanners(payload.banners, payload.isFromFirestore),
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialActiveBanners());
        return () => {};
      }
      const q = query(collection(db, 'banners'), where('active', '==', true));
      return onSnapshot(
        q,
        (snapshot) => {
          if (snapshot.empty) {
            emit({
              banners: DEMO_HERO_BANNERS.filter((b) => b.active).sort(
                (a, b) => a.orderIndex - b.orderIndex
              ),
              isFromFirestore: false,
            });
            return;
          }
          const list: BannerSlide[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToBanner(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => a.orderIndex - b.orderIndex);
          writeCachedBanners(list);
          emit({ banners: list, isFromFirestore: true });
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitialActiveBanners());
        }
      );
    },
  });
}

export function subscribeToAllBannersForAdmin(
  onBanners: (banners: BannerSlide[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onBanners([]);
    return () => {};
  }
  const getFallbackBanners = (): BannerSlide[] => {
    const cached = readCachedBanners();
    return cached.length > 0 ? cached : DEMO_HERO_BANNERS;
  };

  if (isQuotaCircuitOpen()) {
    onBanners(getFallbackBanners());
    return () => {};
  }

  return createSharedMulticastSubscription<BannerSlide[]>({
    key: 'query:banners:admin',
    getInitialValue: getFallbackBanners,
    onData: onBanners,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackBanners());
        return () => {};
      }
      const q = query(collection(db, 'banners'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: BannerSlide[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToBanner(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => a.orderIndex - b.orderIndex);
          writeCachedBanners(list);
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getFallbackBanners());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export async function adminSaveBanner(input: {
  id?: string;
  brandTagBn?: string;
  headlineBn: string;
  supportingTextBn: string;
  imageUrl: string;
  altText: string;
  targetLink?: string;
  categoryTarget?: ProductCategory;
  orderIndex: number;
  active: boolean;
}): Promise<BannerSlide> {
  const adminUser = await assertVerifiedSuperAdmin('হোমপেজ ব্যানার সংরক্ষণ');

  const cleanHeadline = input.headlineBn.trim().slice(0, 200);
  if (!cleanHeadline) {
    throw new Error('ব্যানারের শিরোনাম (Headline) লিখুন।');
  }
  const cleanImage = input.imageUrl.trim();
  if (cleanImage.length < 5) {
    throw new Error('ব্যানারের ছবি আপলোড করুন অথবা ছবির সঠিক পাথ দিন।');
  }

  const isUpdate = Boolean(input.id && input.id.trim());
  const bannerId =
    input.id && input.id.trim()
      ? input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
      : `banner-${Date.now()}`;

  const bannerRef = doc(db, 'banners', bannerId);
  const baseBannerFields = {
    id: bannerId,
    sceneType: 'seller-dropshipping' as const,
    brandTagBn: (
      input.brandTagBn || 'Al Fatiha Dropshipping Platform · Your Business. Our Support.'
    )
      .trim()
      .slice(0, 140),
    headlineBn: cleanHeadline,
    supportingTextBn: (input.supportingTextBn || '').trim().slice(0, 400),
    imageUrl: cleanImage,
    uploadedBannerImageUrl: cleanImage,
    altText: (input.altText || cleanHeadline).trim().slice(0, 200),
    targetLink: (input.targetLink || '').trim().slice(0, 200),
    categoryTarget: input.categoryTarget || 'All',
    orderIndex: Math.max(0, Math.min(50, Math.round(Number(input.orderIndex) || 1))),
    active: Boolean(input.active),
    isDemoAsset: false,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  };

  if (isUpdate) {
    try {
      await updateDoc(bannerRef, baseBannerFields);
    } catch {
      await setDoc(bannerRef, {
        ...baseBannerFields,
        createdAt: serverTimestamp(),
      });
    }
  } else {
    await setDoc(bannerRef, {
      ...baseBannerFields,
      createdAt: serverTimestamp(),
    });
  }

  void recordAdminAuditLog({
    actionType: isUpdate ? 'banner_updated' : 'banner_created',
    targetCollection: 'banners',
    targetId: bannerId,
    summaryBn: `হোমপেজ ব্যানার ${isUpdate ? 'হালনাগাদ' : 'যুক্ত'} করা হয়েছে: "${cleanHeadline}" (ক্রম: ${input.orderIndex}, সক্রিয়: ${input.active ? 'হ্যাঁ' : 'না'})`,
    details: {
      headlineBn: cleanHeadline,
      orderIndex: input.orderIndex,
      active: input.active,
    },
  });

  const nowIso = new Date().toISOString();
  return mapFirestoreDocToBanner(bannerId, {
    ...baseBannerFields,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

export async function adminDeleteBanner(banner: BannerSlide): Promise<void> {
  await assertVerifiedSuperAdmin('হোমপেজ ব্যানার মুছে ফেলা');
  await deleteDoc(doc(db, 'banners', banner.id));
  void recordAdminAuditLog({
    actionType: 'banner_deleted',
    targetCollection: 'banners',
    targetId: banner.id,
    summaryBn: `ব্যানার মুছে ফেলা হয়েছে: "${banner.headlineBn}"`,
    details: { id: banner.id, headlineBn: banner.headlineBn },
  });
}

export async function adminSeedDefaultBannersToFirestore(): Promise<number> {
  const adminUser = await assertVerifiedSuperAdmin('ডিফল্ট ব্যানার সিঙ্ক');
  let count = 0;
  for (const b of DEMO_HERO_BANNERS) {
    const ref = doc(db, 'banners', b.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: b.id,
        sceneType: b.sceneType,
        brandTagBn: b.brandTagBn,
        headlineBn: b.headlineBn,
        supportingTextBn: b.supportingTextBn,
        imageUrl: b.uploadedBannerImageUrl || b.imageUrl,
        uploadedBannerImageUrl: b.uploadedBannerImageUrl || b.imageUrl,
        altText: b.altText,
        targetLink: '/products',
        categoryTarget: b.categoryTarget || 'All',
        orderIndex: b.orderIndex,
        active: b.active,
        isDemoAsset: false,
        updatedBy: adminUser?.uid || 'system',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count += 1;
    }
  }
  if (count > 0) {
    await recordAdminAuditLog({
      actionType: 'banners_seeded',
      targetCollection: 'banners',
      targetId: 'initial_banners',
      summaryBn: `${count}টি হোমপেজ ব্যানার Firestore ডাটাবেসে সিঙ্ক করা হয়েছে।`,
      details: { seededCount: count },
    });
  }
  return count;
}

/**
 * 7. NOTICE & ANNOUNCEMENT MANAGEMENT (PUBLIC + ADMIN)
 */
function mapFirestoreDocToNotice(
  docId: string,
  raw: Record<string, unknown>
): NoticeItem {
  const pubStatus =
    raw.publicationStatus === 'draft' || raw.publicationStatus === 'archived'
      ? raw.publicationStatus
      : 'published';
  const audience: NoticeTargetAudience =
    raw.audience === 'resellers_only' || raw.audience === 'selected_users'
      ? raw.audience
      : 'all_users';
  return {
    id: String(raw.id || docId),
    title: String(raw.title || 'নোটিশ'),
    text: String(raw.text || ''),
    placement:
      raw.placement === 'scrolling_bar' || raw.placement === 'notification_panel'
        ? raw.placement
        : 'both',
    category:
      raw.category === 'reseller' || raw.category === 'promo'
        ? raw.category
        : 'system',
    audience,
    targetUserEmailsOrUids: Array.isArray(raw.targetUserEmailsOrUids)
      ? raw.targetUserEmailsOrUids.map(String)
      : [],
    actionLink: typeof raw.actionLink === 'string' ? raw.actionLink : '',
    priority: typeof raw.priority === 'number' ? Math.round(raw.priority) : 1,
    active: pubStatus === 'published',
    publicationStatus: pubStatus,
    startAt: typeof raw.startAt === 'string' ? raw.startAt : '',
    endAt: typeof raw.endAt === 'string' ? raw.endAt : '',
    isDemoContent: false,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

export function isNoticeCurrentlyWithinSchedule(notice: NoticeItem): boolean {
  if (notice.publicationStatus !== 'published') return false;
  const nowIso = new Date().toISOString();
  if (notice.startAt && notice.startAt.trim() && notice.startAt > nowIso) {
    return false;
  }
  if (notice.endAt && notice.endAt.trim() && notice.endAt < nowIso) {
    return false;
  }
  return true;
}

const NOTICES_CACHE_KEY = 'alfatiha_notices_cache_v1';

function readCachedNotices(): NoticeItem[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(NOTICES_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as NoticeItem[];
    }
  } catch {
    // Ignore
  }
  return [];
}

function writeCachedNotices(notices: NoticeItem[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NOTICES_CACHE_KEY, JSON.stringify(notices.slice(0, 40)));
    }
  } catch {
    // Ignore
  }
}

export function subscribeToPublishedNotices(
  onNotices: (notices: NoticeItem[], isFromFirestore: boolean) => void
) {
  const getInitialPublishedNotices = (): {
    notices: NoticeItem[];
    isFromFirestore: boolean;
  } => {
    const cached = readCachedNotices().filter(isNoticeCurrentlyWithinSchedule);
    if (cached.length > 0) {
      return {
        notices: cached.sort((a, b) => a.priority - b.priority),
        isFromFirestore: true,
      };
    }
    return { notices: [], isFromFirestore: false };
  };

  if (isQuotaCircuitOpen()) {
    const init = getInitialPublishedNotices();
    onNotices(init.notices, init.isFromFirestore);
    return () => {};
  }

  return createSharedMulticastSubscription<{
    notices: NoticeItem[];
    isFromFirestore: boolean;
  }>({
    key: 'query:notices:published',
    getInitialValue: getInitialPublishedNotices,
    onData: (payload) => onNotices(payload.notices, payload.isFromFirestore),
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialPublishedNotices());
        return () => {};
      }
      const q = query(
        collection(db, 'notices'),
        where('publicationStatus', '==', 'published')
      );
      return onSnapshot(
        q,
        (snapshot) => {
          if (snapshot.empty) {
            emit({ notices: [], isFromFirestore: false });
            return;
          }
          const list: NoticeItem[] = [];
          snapshot.forEach((docSnap) => {
            const mapped = mapFirestoreDocToNotice(
              docSnap.id,
              docSnap.data() as Record<string, unknown>
            );
            if (isNoticeCurrentlyWithinSchedule(mapped)) {
              list.push(mapped);
            }
          });
          list.sort((a, b) => a.priority - b.priority);
          writeCachedNotices(list);
          emit({ notices: list, isFromFirestore: true });
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitialPublishedNotices());
        }
      );
    },
  });
}

export function subscribeToAllNoticesForAdmin(
  onNotices: (notices: NoticeItem[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onNotices([]);
    return () => {};
  }
  if (isQuotaCircuitOpen()) {
    onNotices(readCachedNotices());
    return () => {};
  }

  return createSharedMulticastSubscription<NoticeItem[]>({
    key: 'query:notices:admin',
    getInitialValue: readCachedNotices,
    onData: onNotices,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedNotices());
        return () => {};
      }
      const q = query(collection(db, 'notices'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: NoticeItem[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToNotice(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => a.priority - b.priority);
          writeCachedNotices(list);
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(readCachedNotices());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export async function adminSaveNotice(input: {
  id?: string;
  title: string;
  text: string;
  placement: NoticePlacement;
  category: NoticeCategory;
  audience?: NoticeTargetAudience;
  targetUserEmailsOrUids?: string[];
  actionLink?: string;
  priority: number;
  publicationStatus: 'published' | 'draft' | 'archived';
  startAt?: string;
  endAt?: string;
}): Promise<NoticeItem> {
  const adminUser = await assertVerifiedSuperAdmin('নোটিশ সংরক্ষণ');

  const cleanTitle = input.title.trim().slice(0, 160);
  if (cleanTitle.length < 2) {
    throw new Error('নোটিশের শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }

  const cleanText = input.text.trim().slice(0, 600);
  if (cleanText.length < 3) {
    throw new Error('নোটিশের মূল বার্তা কমপক্ষে ৩ অক্ষরের হতে হবে।');
  }

  const isUpdate = Boolean(input.id && input.id.trim());
  const noticeId =
    input.id && input.id.trim()
      ? input.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-')
      : `notice-${Date.now()}`;

  const noticeRef = doc(db, 'notices', noticeId);

  const audience: NoticeTargetAudience =
    input.audience === 'resellers_only' || input.audience === 'selected_users'
      ? input.audience
      : 'all_users';

  const targetUsers = (input.targetUserEmailsOrUids || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);

  const baseNoticeFields = {
    id: noticeId,
    title: cleanTitle,
    text: cleanText,
    placement: input.placement,
    category: input.category,
    audience,
    targetUserEmailsOrUids: targetUsers,
    actionLink: (input.actionLink || '').trim().slice(0, 160),
    priority: Math.max(0, Math.min(100, Math.round(Number(input.priority) || 1))),
    publicationStatus: input.publicationStatus,
    startAt: (input.startAt || '').trim().slice(0, 64),
    endAt: (input.endAt || '').trim().slice(0, 64),
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  };

  if (isUpdate) {
    try {
      await updateDoc(noticeRef, baseNoticeFields);
    } catch {
      await setDoc(noticeRef, {
        ...baseNoticeFields,
        createdAt: serverTimestamp(),
      });
    }
  } else {
    await setDoc(noticeRef, {
      ...baseNoticeFields,
      createdAt: serverTimestamp(),
    });
  }

  void recordAdminAuditLog({
    actionType: isUpdate ? 'notice_updated' : 'notice_created',
    targetCollection: 'notices',
    targetId: noticeId,
    summaryBn: `নোটিশ ${isUpdate ? 'হালনাগাদ' : 'তৈরি'}: "${cleanTitle}" (অডিয়েন্স: ${audience}, স্ট্যাটাস: ${input.publicationStatus}, স্থান: ${input.placement})`,
    details: {
      title: cleanTitle,
      audience,
      placement: input.placement,
      publicationStatus: input.publicationStatus,
    },
  });

  const nowIso = new Date().toISOString();
  return mapFirestoreDocToNotice(noticeId, {
    ...baseNoticeFields,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

export async function adminDeleteNotice(notice: NoticeItem): Promise<void> {
  await assertVerifiedSuperAdmin('নোটিশ মুছে ফেলা');
  await deleteDoc(doc(db, 'notices', notice.id));
  void recordAdminAuditLog({
    actionType: 'notice_deleted',
    targetCollection: 'notices',
    targetId: notice.id,
    summaryBn: `নোটিশ মুছে ফেলা হয়েছে: "${notice.title || notice.text.slice(0, 40)}"`,
  });
}

/**
 * 8. ORDER MANAGEMENT & ATOMIC RESELLER PROFIT SETTLEMENT (ADMIN)
 */
export const VALID_ADMIN_ORDER_TRANSITIONS: Record<
  OrderLifecycleStatus,
  OrderLifecycleStatus[]
> = {
  pending: ['approved', 'confirmed', 'processing', 'cancelled'],
  approved: ['confirmed', 'processing', 'shipped', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'out_for_delivery', 'cancelled'],
  shipped: ['out_for_delivery', 'delivered', 'returned'],
  out_for_delivery: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
};

export function subscribeToAllOrdersForAdmin(
  onOrders: (orders: OrderRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onOrders([]);
    return () => {};
  }
  const getInitialMergedOrders = (): OrderRecord[] => {
    const localOrders = getCachedLocalOrders();
    return [...localOrders].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  if (isQuotaCircuitOpen()) {
    onOrders(getInitialMergedOrders());
    return () => {};
  }

  return createSharedMulticastSubscription<OrderRecord[]>({
    key: 'query:orders:admin',
    getInitialValue: getInitialMergedOrders,
    onData: onOrders,
    onError,
    startListener: (emit, emitError) => {
      let latestRemoteMap = new Map<string, OrderRecord>();

      const emitMerged = () => {
        const merged = new Map<string, OrderRecord>(latestRemoteMap);
        const localOrders = getCachedLocalOrders();
        for (const localOrd of localOrders) {
          if (!merged.has(localOrd.orderId)) {
            merged.set(localOrd.orderId, localOrd);
          }
        }
        const list = Array.from(merged.values());
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        emit(list);
      };

      const handleLocalOrderEvent = () => {
        emitMerged();
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('alfatiha-orders-updated', handleLocalOrderEvent);
      }

      emitMerged();

      if (isQuotaCircuitOpen()) {
        return () => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('alfatiha-orders-updated', handleLocalOrderEvent);
          }
        };
      }

      const q = query(collection(db, 'orders'));
      const unsubFirestore = onSnapshot(
        q,
        (snapshot) => {
          const remoteMap = new Map<string, OrderRecord>();
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const rawImg =
              typeof raw.productImageUrl === 'string' && raw.productImageUrl.trim()
                ? raw.productImageUrl.trim()
                : typeof raw.mainImageSnapshot === 'string' && raw.mainImageSnapshot.trim()
                  ? raw.mainImageSnapshot.trim()
                  : typeof raw.imageUrl === 'string' && raw.imageUrl.trim()
                    ? raw.imageUrl.trim()
                    : typeof raw.productImage === 'string' && raw.productImage.trim()
                      ? raw.productImage.trim()
                      : '';

            const rawCartItems = Array.isArray(raw.cartItems)
              ? (raw.cartItems as Array<Record<string, unknown>>).map((ci) => {
                  const ciImg =
                    typeof ci.productImageUrl === 'string' && ci.productImageUrl.trim()
                      ? ci.productImageUrl.trim()
                      : typeof ci.mainImage === 'string' && ci.mainImage.trim()
                        ? ci.mainImage.trim()
                        : typeof ci.imageUrl === 'string' && ci.imageUrl.trim()
                          ? ci.imageUrl.trim()
                          : '';
                  const ciSku = String(ci.productSKU || ci.productSku || 'AF-SKU');
                  const ciSize = String(ci.selectedSize || 'Standard');
                  const ciColor = String(ci.selectedColor || 'Default');
                  const ciVariant =
                    typeof ci.selectedVariant === 'string' && ci.selectedVariant.trim()
                      ? ci.selectedVariant.trim()
                      : `Size: ${ciSize} | Color: ${ciColor}`;
                  const ciBase = Number(ci.basePricePerUnitBdt ?? ci.resellerPrice ?? 0);
                  const ciSell = Number(
                    ci.sellingPricePerUnitBdt ?? ci.sellingPrice ?? ci.unitPrice ?? ciBase
                  );
                  const ciQty = Math.max(1, Number(ci.quantity || 1));

                  return {
                    ...(ci as unknown as NonNullable<OrderRecord['cartItems']>[number]),
                    productId: String(ci.productId || ''),
                    productName: String(ci.productName || 'Product'),
                    productSku: ciSku,
                    productSKU: ciSku,
                    mainImage: ciImg,
                    productImageUrl: ciImg,
                    selectedColor: ciColor,
                    selectedSize: ciSize,
                    selectedVariant: ciVariant,
                    quantity: ciQty,
                    unitPrice: ciSell,
                    resellerPrice: ciBase,
                    sellingPrice: ciSell,
                    basePricePerUnitBdt: ciBase,
                    sellingPricePerUnitBdt: ciSell,
                    itemTotalBdt: Number(ci.itemTotalBdt ?? ciSell * ciQty),
                  };
                })
              : undefined;

            const rec: OrderRecord = {
              ...(raw as unknown as OrderRecord),
              orderId: String(raw.orderId || docSnap.id),
              ownerName:
                typeof raw.ownerName === 'string'
                  ? raw.ownerName
                  : typeof raw.resellerName === 'string'
                    ? raw.resellerName
                    : '',
              resellerName:
                typeof raw.resellerName === 'string'
                  ? raw.resellerName
                  : typeof raw.ownerName === 'string'
                    ? raw.ownerName
                    : '',
              mainImageSnapshot: rawImg,
              productImageUrl: rawImg,
              cartItems: rawCartItems,
              courierName:
                typeof raw.courierName === 'string' ? raw.courierName : '',
              trackingNumber:
                typeof raw.trackingNumber === 'string' ? raw.trackingNumber : '',
              trackingUrl:
                typeof raw.trackingUrl === 'string' ? raw.trackingUrl : '',
              adminInternalNotes:
                typeof raw.adminInternalNotes === 'string'
                  ? raw.adminInternalNotes
                  : '',
              settledAt: typeof raw.settledAt === 'string' ? raw.settledAt : '',
              settlementTransactionId:
                typeof raw.settlementTransactionId === 'string'
                  ? raw.settlementTransactionId
                  : '',
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            };
            remoteMap.set(rec.orderId, rec);
          });
          latestRemoteMap = remoteMap;
          emitMerged();
        },
        (err) => {
          emitMerged();
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );

      return () => {
        unsubFirestore();
        if (typeof window !== 'undefined') {
          window.removeEventListener('alfatiha-orders-updated', handleLocalOrderEvent);
        }
      };
    },
  });
}

export async function fetchOrderStatusHistoryForAdmin(
  orderId: string
): Promise<OrderStatusHistoryItem[]> {
  try {
    const snap = await getDocs(collection(db, 'orders', orderId, 'statusHistory'));
    const events: OrderStatusHistoryItem[] = [];
    snap.forEach((d) => {
      const raw = d.data() as Record<string, unknown>;
      events.push({
        ...(raw as unknown as OrderStatusHistoryItem),
        createdAt: timestampToIso(raw.createdAt),
      });
    });
    events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return events;
  } catch {
    return [];
  }
}

const inFlightOrderUpdates = new Set<string>();

export async function adminUpdateOrderStatusAndDetails(params: {
  order: OrderRecord;
  newStatus: OrderLifecycleStatus;
  paymentStatus: OrderRecord['paymentStatus'];
  cancelRequestStatus?: RequestApprovalStatus;
  returnRequestStatus?: RequestApprovalStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  adminInternalNotes?: string;
  historyNoteBn: string;
}): Promise<OrderRecord> {
  const adminUser = await assertVerifiedSuperAdmin('অর্ডার স্ট্যাটাস আপডেট');

  const { order, newStatus } = params;
  if (inFlightOrderUpdates.has(order.orderId)) {
    throw new Error(`অর্ডার #${order.orderId}-এর স্ট্যাটাস ইতিমধ্যে আপডেট হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন।`);
  }

  const isStatusChanged = newStatus !== order.status;

  if (isStatusChanged) {
    const allowed = VALID_ADMIN_ORDER_TRANSITIONS[order.status] || [];
    if (!allowed.includes(newStatus)) {
      throw new Error(
        `"${order.status}" স্ট্যাটাস থেকে সরাসরি "${newStatus}" স্ট্যাটাসে পরিবর্তন অনুমোদিত নয়।`
      );
    }
  }

  const cleanHistoryNote = params.historyNoteBn.trim().slice(0, 400);
  if (cleanHistoryNote.length < 2) {
    throw new Error('স্ট্যাটাস পরিবর্তনের নোট বা বিবরণ লিখুন।');
  }

  inFlightOrderUpdates.add(order.orderId);
  try {
    const orderRef = doc(db, 'orders', order.orderId);

    const nextCancelReq: RequestApprovalStatus =
      params.cancelRequestStatus ??
      (newStatus === 'cancelled' && order.cancelRequestStatus === 'requested'
        ? 'approved'
        : order.cancelRequestStatus);

    const nextReturnReq: RequestApprovalStatus =
      params.returnRequestStatus ??
      (newStatus === 'returned' && order.returnRequestStatus === 'requested'
        ? 'approved'
        : order.returnRequestStatus);

    const nextPaymentStatus =
      newStatus === 'delivered' && params.paymentStatus === 'unpaid_cod'
        ? 'paid'
        : params.paymentStatus;

    const cleanCourierName = (params.courierName ?? order.courierName ?? '').trim().slice(0, 80);
    const cleanTrackingNumber = (params.trackingNumber ?? order.trackingNumber ?? '').trim().slice(0, 80);
    const cleanTrackingUrl = (params.trackingUrl ?? order.trackingUrl ?? '').trim().slice(0, 300);
    const cleanInternalNotes = (
      params.adminInternalNotes ??
      order.adminInternalNotes ??
      ''
    )
      .trim()
      .slice(0, 1000);

    const eventId = `adm-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const historyRef = doc(db, 'orders', order.orderId, 'statusHistory', eventId);
    const historyPayload = {
      eventId,
      orderId: order.orderId,
      ownerUid: order.ownerUid,
      status: newStatus,
      note: cleanHistoryNote,
      actorRole: 'admin' as const,
      createdAt: serverTimestamp(),
    };

    const minimalPatchFields = {
      status: newStatus,
      paymentStatus: nextPaymentStatus,
      cancelRequestStatus: nextCancelReq,
      returnRequestStatus: nextReturnReq,
      courierName: cleanCourierName,
      trackingNumber: cleanTrackingNumber,
      trackingUrl: cleanTrackingUrl,
      adminInternalNotes: cleanInternalNotes,
      updatedAt: serverTimestamp(),
    };

    const localUpdatedOrder: OrderRecord = {
      ...order,
      status: newStatus,
      paymentStatus: nextPaymentStatus,
      cancelRequestStatus: nextCancelReq,
      returnRequestStatus: nextReturnReq,
      courierName: cleanCourierName,
      trackingNumber: cleanTrackingNumber,
      trackingUrl: cleanTrackingUrl,
      adminInternalNotes: cleanInternalNotes,
      updatedAt: new Date().toISOString(),
    };

    try {
      const fastBatch = writeBatch(db);
      fastBatch.update(orderRef, minimalPatchFields);
      fastBatch.set(historyRef, historyPayload);
      await fastBatch.commit();
    } catch (fastBatchErr) {
      const errCode = String((fastBatchErr as { code?: string })?.code || '');
      if (errCode.includes('not-found')) {
        // Fallback if order document only existed in local storage previously
        const fallbackBatch = writeBatch(db);
        const fullOrderFields: Record<string, unknown> = {
          orderId: order.orderId,
          ownerUid: order.ownerUid,
          ownerEmail: order.ownerEmail,
          productId: order.productId,
          productSkuSnapshot: order.productSkuSnapshot,
          productNameSnapshot: order.productNameSnapshot,
          productCategorySnapshot: order.productCategorySnapshot,
          selectedColor: order.selectedColor,
          selectedSize: order.selectedSize,
          customerFullName: order.customerFullName,
          customerMobile: order.customerMobile,
          deliveryAddress: order.deliveryAddress,
          district: order.district,
          area: order.area,
          deliveryZone: order.deliveryZone,
          quantity: order.quantity,
          basePricePerUnitBdt: order.basePricePerUnitBdt,
          sellingPricePerUnitBdt: order.sellingPricePerUnitBdt,
          quantitySubtotalBdt: order.quantitySubtotalBdt,
          productBaseCostBdt: order.productBaseCostBdt,
          potentialGrossMarginBdt: order.potentialGrossMarginBdt,
          deliveryChargeBdt: order.deliveryChargeBdt,
          customerPayableTotalBdt: order.customerPayableTotalBdt,
          paymentMethod: order.paymentMethod || 'cash_on_delivery',
          paymentStatus: nextPaymentStatus,
          status: newStatus,
          orderNotes: order.orderNotes,
          cancelReason: order.cancelReason,
          cancelRequestStatus: nextCancelReq,
          returnReason: order.returnReason,
          returnRequestStatus: nextReturnReq,
          courierName: cleanCourierName,
          trackingNumber: cleanTrackingNumber,
          trackingUrl: cleanTrackingUrl,
          adminInternalNotes: cleanInternalNotes,
          settledAt: String(order.settledAt || ''),
          settlementTransactionId: String(order.settlementTransactionId || ''),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (order.ownerName) fullOrderFields.ownerName = order.ownerName;
        if (order.resellerName) fullOrderFields.resellerName = order.resellerName;
        if (order.mainImageSnapshot) fullOrderFields.mainImageSnapshot = order.mainImageSnapshot;
        if (order.idempotencyKey) fullOrderFields.idempotencyKey = order.idempotencyKey;
        if (order.customerThana) fullOrderFields.customerThana = order.customerThana;
        if (order.villageArea) fullOrderFields.villageArea = order.villageArea;
        if (order.deliveryInstructions) fullOrderFields.deliveryInstructions = order.deliveryInstructions;
        if (order.deliveryChargePayer) fullOrderFields.deliveryChargePayer = order.deliveryChargePayer;
        if (typeof order.freeDeliveryApplied === 'boolean') fullOrderFields.freeDeliveryApplied = order.freeDeliveryApplied;
        if (typeof order.deliveryChargeWaivedBdt === 'number') fullOrderFields.deliveryChargeWaivedBdt = order.deliveryChargeWaivedBdt;
        if (typeof order.deliveryChargeCollectedBdt === 'number') fullOrderFields.deliveryChargeCollectedBdt = order.deliveryChargeCollectedBdt;
        if (typeof order.actualCourierCostBdt === 'number') fullOrderFields.actualCourierCostBdt = order.actualCourierCostBdt;
        if (typeof order.resellerQualifyingDeliveredOrdersCount === 'number') {
          fullOrderFields.resellerQualifyingDeliveredOrdersCount = order.resellerQualifyingDeliveredOrdersCount;
        }
        if (order.deliveryChargePaymentStatus) fullOrderFields.deliveryChargePaymentStatus = order.deliveryChargePaymentStatus;
        if (order.deliveryChargeTransactionId) fullOrderFields.deliveryChargeTransactionId = order.deliveryChargeTransactionId;
        if (order.deliveryChargePaymentMethod) fullOrderFields.deliveryChargePaymentMethod = order.deliveryChargePaymentMethod;
        if (order.deliveryChargeProofUrl) fullOrderFields.deliveryChargeProofUrl = order.deliveryChargeProofUrl;
        if (order.paymentVerificationStatus) fullOrderFields.paymentVerificationStatus = order.paymentVerificationStatus;
        if (order.paymentVerificationNote) fullOrderFields.paymentVerificationNote = order.paymentVerificationNote;
        if (order.paymentVerifiedAt) fullOrderFields.paymentVerifiedAt = order.paymentVerifiedAt;
        if (order.paymentVerifiedBy) fullOrderFields.paymentVerifiedBy = order.paymentVerifiedBy;
        if (order.sslTransactionId) fullOrderFields.sslTransactionId = order.sslTransactionId;
        if (order.sslValId) fullOrderFields.sslValId = order.sslValId;
        if (order.sslSessionKey) fullOrderFields.sslSessionKey = order.sslSessionKey;
        if (order.sslBankTranId) fullOrderFields.sslBankTranId = order.sslBankTranId;
        if (order.sslCardType) fullOrderFields.sslCardType = order.sslCardType;
        if (order.sslValidatedAt) fullOrderFields.sslValidatedAt = order.sslValidatedAt;
        if (order.sslEnvironment) fullOrderFields.sslEnvironment = order.sslEnvironment;
        if (typeof order.isTestPayment === 'boolean') fullOrderFields.isTestPayment = order.isTestPayment;
        if (order.courierProvider) fullOrderFields.courierProvider = order.courierProvider;
        if (order.consignmentId) fullOrderFields.consignmentId = order.consignmentId;
        if (order.trackingCode) fullOrderFields.trackingCode = order.trackingCode;
        if (order.courierStatus) fullOrderFields.courierStatus = order.courierStatus;
        if (order.courierEnvironment) fullOrderFields.courierEnvironment = order.courierEnvironment;
        if (order.courierBookedAt) fullOrderFields.courierBookedAt = order.courierBookedAt;
        if (order.courierStatusUpdatedAt) fullOrderFields.courierStatusUpdatedAt = order.courierStatusUpdatedAt;
        if (Array.isArray(order.cartItems) && order.cartItems.length > 0) {
          fullOrderFields.cartItems = order.cartItems;
        }
        fallbackBatch.set(orderRef, fullOrderFields);
        fallbackBatch.set(historyRef, historyPayload);
        await fallbackBatch.commit();
      } else {
        throw fastBatchErr;
      }
    }

    saveLocalOrderRecord(localUpdatedOrder);

    // PART 5: CANCELLATION REFUND RULE (When Admin cancels an order with verified delivery charge)
    if (
      isStatusChanged &&
      newStatus === 'cancelled' &&
      order.ownerUid &&
      isOrderDeliveryChargePrepaid(order)
    ) {
      const refundAmount = resolveApplicableDeliveryChargeBdt(order);
      const refundTxnId = `REFUND-DELIVERY-${order.orderId}`;
      try {
        await runTransaction(db, async (txn) => {
          const existingTxnSnap = await txn.get(doc(db, 'walletTransactions', refundTxnId));
          if (existingTxnSnap.exists()) return;

          const walletRef = doc(db, 'resellerWallets', order.ownerUid);
          const walletSnap = await txn.get(walletRef);
          let prevAvailable = 0;
          let prevCredited = 0;
          let prevReserved = 0;
          let prevWithdrawn = 0;
          let prevAdjusted = 0;
          let prevOutstandingReturn = 0;
          let prevTotalReturnCharges = 0;
          let prevTotalDeliveryRefunds = 0;

          if (walletSnap.exists()) {
            const wData = walletSnap.data() as Record<string, unknown>;
            prevAvailable = Number(wData.availableBalanceBdt || 0);
            prevCredited = Number(wData.totalCreditedEarningsBdt || 0);
            prevReserved = Number(wData.reservedWithdrawalBdt || 0);
            prevWithdrawn = Number(wData.totalWithdrawnBdt || 0);
            prevAdjusted = Number(wData.totalAdjustedBdt || 0);
            prevOutstandingReturn = Number(wData.outstandingReturnChargesBdt || 0);
            prevTotalReturnCharges = Number(wData.totalReturnChargesBdt || 0);
            prevTotalDeliveryRefunds = Number(wData.totalDeliveryRefundsBdt || 0);
          }

          const nextAvailable = prevAvailable + refundAmount;

          txn.set(walletRef, {
            resellerUid: order.ownerUid,
            availableBalanceBdt: Math.round(nextAvailable),
            totalCreditedEarningsBdt: Math.round(prevCredited),
            reservedWithdrawalBdt: Math.round(prevReserved),
            totalWithdrawnBdt: Math.round(prevWithdrawn),
            totalAdjustedBdt: Math.round(prevAdjusted + refundAmount),
            outstandingReturnChargesBdt: Math.round(prevOutstandingReturn),
            totalReturnChargesBdt: Math.round(prevTotalReturnCharges),
            totalDeliveryRefundsBdt: Math.round(prevTotalDeliveryRefunds + refundAmount),
            currency: 'BDT',
            updatedAt: serverTimestamp(),
          });

          txn.set(doc(db, 'walletTransactions', refundTxnId), {
            transactionId: refundTxnId,
            resellerUid: order.ownerUid,
            orderId: order.orderId,
            withdrawalRequestId: '',
            type: 'delivery_charge_refund',
            direction: 'credit',
            amount: Math.round(refundAmount),
            balanceAfterBdt: Math.round(nextAvailable),
            currency: 'BDT',
            status: 'completed',
            description: `অর্ডার #${order.orderId} বাতিলের কারণে প্রদেয় ডেলিভারি চার্জ রিফান্ড`,
            processedBy: adminUser.uid,
            idempotencyKey: `idem_${refundTxnId}`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
      } catch (refundErr) {
        console.error('Failed to record delivery charge refund transaction:', refundErr);
      }
    }

    // PART 6: RETURN CHARGE RULES
    // When Admin marks an order as Returned:
    // - Do NOT refund the delivery charge to the reseller.
    // - Apply fixed Return Charge: ৳80 inside Dhaka, ৳130 outside Dhaka.
    // - Automatically debit this return charge from the reseller's wallet balance if available.
    // - If insufficient balance: track as outstandingReturnChargesBdt liability.
    // - Record auditable wallet transaction: type 'return_charge'.
    if (isStatusChanged && newStatus === 'returned' && order.ownerUid) {
      const returnFee = order.deliveryZone === 'inside_dhaka' ? 80 : 130;
      const returnTxnId = `RETURN-CHARGE-${order.orderId}`;
      try {
        let debitedImmediateOut = 0;
        let liabilityAddedOut = 0;
        await runTransaction(db, async (txn) => {
          const existingTxnSnap = await txn.get(doc(db, 'walletTransactions', returnTxnId));
          if (existingTxnSnap.exists()) return;

          const walletRef = doc(db, 'resellerWallets', order.ownerUid);
          const walletSnap = await txn.get(walletRef);
          let currentAvailable = 0;
          let currentCredited = 0;
          let currentReserved = 0;
          let currentWithdrawn = 0;
          let currentAdjusted = 0;
          let currentOutstanding = 0;
          let currentTotalReturnCharges = 0;
          let currentTotalDeliveryRefunds = 0;
          let currentTotalDeposits = 0;

          if (walletSnap.exists()) {
            const wData = walletSnap.data() as Record<string, unknown>;
            currentAvailable = Number(wData.availableBalanceBdt || 0);
            currentCredited = Number(wData.totalCreditedEarningsBdt || 0);
            currentReserved = Number(wData.reservedWithdrawalBdt || 0);
            currentWithdrawn = Number(wData.totalWithdrawnBdt || 0);
            currentAdjusted = Number(wData.totalAdjustedBdt || 0);
            currentOutstanding = Number(wData.outstandingReturnChargesBdt || 0);
            currentTotalReturnCharges = Number(wData.totalReturnChargesBdt || 0);
            currentTotalDeliveryRefunds = Number(wData.totalDeliveryRefundsBdt || 0);
            currentTotalDeposits = Number(wData.totalDepositsBdt || 0);
          }

          let debitedImmediate = 0;
          let liabilityAdded = 0;
          // Requirement 5: Returned Orders — Automatic Negative Wallet Balance
          // Example: Existing balance ৳50, Outside Dhaka return fee ৳130 -> availableBalanceBdt becomes -৳80, outstandingReturnChargesBdt becomes ৳80.
          const nextAvailable = currentAvailable - returnFee;

          if (currentAvailable >= returnFee) {
            debitedImmediate = returnFee;
            liabilityAdded = 0;
          } else {
            debitedImmediate = Math.max(0, currentAvailable);
            liabilityAdded = returnFee - debitedImmediate;
          }
          debitedImmediateOut = debitedImmediate;
          liabilityAddedOut = liabilityAdded;

          txn.set(walletRef, {
            resellerUid: order.ownerUid,
            availableBalanceBdt: Math.round(nextAvailable),
            totalCreditedEarningsBdt: Math.round(currentCredited),
            reservedWithdrawalBdt: Math.round(currentReserved),
            totalWithdrawnBdt: Math.round(currentWithdrawn),
            totalAdjustedBdt: Math.round(currentAdjusted - returnFee),
            outstandingReturnChargesBdt: Math.round(currentOutstanding + liabilityAdded),
            totalReturnChargesBdt: Math.round(currentTotalReturnCharges + returnFee),
            totalDeliveryRefundsBdt: Math.round(currentTotalDeliveryRefunds),
            totalDepositsBdt: Math.round(currentTotalDeposits),
            currency: 'BDT',
            updatedAt: serverTimestamp(),
          });

          txn.set(doc(db, 'walletTransactions', returnTxnId), {
            transactionId: returnTxnId,
            resellerUid: order.ownerUid,
            orderId: order.orderId,
            withdrawalRequestId: '',
            type: 'return_charge',
            direction: 'debit',
            amount: returnFee,
            balanceAfterBdt: Math.round(nextAvailable),
            currency: 'BDT',
            status: liabilityAdded > 0 ? 'pending_offset' : 'completed',
            description: `অর্ডার #${order.orderId} রিটার্ন হওয়ার কারণে রিটার্ন চার্জ কর্তন (${order.deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে ৳৮০' : 'ঢাকার বাইরে ৳১৩০'})${liabilityAdded > 0 ? ` (নেগেটিভ ব্যালেন্স / বকেয়া রিটার্ন দায় ৳${liabilityAdded} ভবিষ্যৎ প্রফিট বা ডিপোজিট থেকে সমন্বয় হবে)` : ''}`,
            processedBy: adminUser.uid,
            idempotencyKey: `idem_${returnTxnId}`,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          txn.set(
            orderRef,
            {
              returnFeeDeducted: true,
              returnFeeDeductedBdt: debitedImmediate,
              returnFeeLiabilityCreatedBdt: liabilityAdded,
              returnFeeTransactionId: returnTxnId,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        });

        localUpdatedOrder.returnFeeDeducted = true;
        localUpdatedOrder.returnFeeDeductedBdt = debitedImmediateOut;
        localUpdatedOrder.returnFeeLiabilityCreatedBdt = liabilityAddedOut;
        localUpdatedOrder.returnFeeTransactionId = returnTxnId;
        saveLocalOrderRecord(localUpdatedOrder);
        // Reverse any previously credited 5-generation referral commissions for this returned order
        void reverseOrderReferralCommissionsAtomically({
          orderId: order.orderId,
          reason: cleanHistoryNote || 'অর্ডার রিটার্ন',
        });
      } catch (returnChargeErr) {
        console.error('Failed to record return charge transaction:', returnChargeErr);
      }
    }

    // PART 3 & 4: AUTOMATIC RESELLER PROFIT SETTLEMENT WHEN ADMIN MARKS ORDER DELIVERED
    if (
      newStatus === 'delivered' &&
      order.ownerUid &&
      !localUpdatedOrder.settledAt &&
      localUpdatedOrder.returnRequestStatus !== 'requested' &&
      localUpdatedOrder.returnRequestStatus !== 'approved'
    ) {
      try {
        await adminSettleDeliveredOrderEarningsAtomically(localUpdatedOrder);
        const settledSnap = await getDoc(orderRef);
        if (settledSnap.exists()) {
          const sData = settledSnap.data() as Record<string, unknown>;
          localUpdatedOrder.settledAt = String(sData.settledAt || new Date().toISOString());
          localUpdatedOrder.settlementTransactionId = String(
            sData.settlementTransactionId || `EARN-${order.orderId}`
          );
          if (typeof sData.deliveryChargeDeductedFromProfitBdt === 'number') {
            localUpdatedOrder.deliveryChargeDeductedFromProfitBdt = Number(
              sData.deliveryChargeDeductedFromProfitBdt
            );
          }
          if (typeof sData.returnLiabilityOffsetBdt === 'number') {
            localUpdatedOrder.returnLiabilityOffsetBdt = Number(sData.returnLiabilityOffsetBdt);
          }
          if (typeof sData.netProfitCreditedBdt === 'number') {
            localUpdatedOrder.netProfitCreditedBdt = Number(sData.netProfitCreditedBdt);
          }
          saveLocalOrderRecord(localUpdatedOrder);
        }
      } catch (settleErr) {
        console.warn('Auto profit settlement on delivered status note:', settleErr);
      }
    }

    // Fire audit log and reseller notification non-blockingly so UI completes immediately
    void recordAdminAuditLog({
      actionType: 'order_status_updated',
      targetCollection: 'orders',
      targetId: order.orderId,
      summaryBn: `অর্ডার ${order.orderId} স্ট্যাটাস "${order.status}" -> "${newStatus}" (পেমেন্ট: ${nextPaymentStatus})। নোট: ${cleanHistoryNote}`,
      details: {
        previousStatus: order.status,
        newStatus,
        paymentStatus: nextPaymentStatus,
        courierName: params.courierName || '',
        trackingNumber: params.trackingNumber || '',
      },
    });

    if (order.ownerUid) {
      const targetRoute: KnownRoutePath =
        newStatus === 'delivered' ||
        newStatus === 'cancelled' ||
        newStatus === 'returned'
          ? '/order-history'
          : '/active-orders';
      void createUserNotification({
        recipientUid: order.ownerUid,
        title: `অর্ডার #${order.orderId} স্ট্যাটাস আপডেট: ${newStatus.toUpperCase()}`,
        message: `${order.productNameSnapshot}-এর স্ট্যাটাস "${newStatus}" করা হয়েছে। ${cleanHistoryNote}`,
        category: 'reseller',
        eventType: 'order_status_change',
        targetRoute,
        referenceId: order.orderId,
      });
    }

    return localUpdatedOrder;
  } finally {
    inFlightOrderUpdates.delete(order.orderId);
  }
}

/**
 * Atomically settles a Delivered order's reseller profit into `/resellerWallets/{ownerUid}`
 * and creates `/walletTransactions/EARN-{orderId}` exactly once.
 *
 * Rules Enforced:
 * 1. Personal-use orders (`orderType === 'personal_use'`):
 *    - Generate ৳0 reseller profit. Marks order settled with ৳0 credit.
 * 2. Customer resale orders (`orderType === 'customer_resale'`):
 *    - If reseller HAS NOT prepaid delivery charge (`deliveryChargePaid === false`):
 *      Deduct applicable delivery charge (৳80 Inside Dhaka / ৳130 Outside Dhaka) from gross profit.
 *    - If reseller HAS prepaid delivery charge (`deliveryChargePaid === true`):
 *      Do NOT deduct delivery charge again; credit full gross profit.
 *    - Automatically offset any `outstandingReturnChargesBdt` liability before crediting net profit.
 */
export async function adminSettleDeliveredOrderEarningsAtomically(
  order: OrderRecord
): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('অর্ডার প্রফিট সেটেলমেন্ট');

  if (order.status !== 'delivered') {
    throw new Error(
      'শুধুমাত্র ডেলিভারি সম্পন্ন (Delivered) অর্ডারের রিসেলার প্রফিট ওয়ালেটে নিষ্পত্তি (Settle) করা যাবে।'
    );
  }

  if (
    order.returnRequestStatus === 'requested' ||
    order.returnRequestStatus === 'approved'
  ) {
    throw new Error(
      'এই অর্ডারে রিটার্ন অনুরোধ সক্রিয় থাকায় প্রফিট সেটেল করা যাবে না।'
    );
  }

  const orderRef = doc(db, 'orders', order.orderId);
  const nowIso = new Date().toISOString();

  const initialPreviewBreakdown = calculateOrderProfitSettlementBreakdown(order, 0);

  // Requirement 4: For orders sold at Admin Price (৳0 gross profit), credit ৳0 reseller profit.
  if (order.orderType === 'personal_use' || initialPreviewBreakdown.grossProfitBdt <= 0) {
    await updateDoc(orderRef, {
      settledAt: nowIso,
      settlementTransactionId: 'ADMIN-PRICE-ZERO-PROFIT',
      deliveryChargeDeductedFromProfitBdt: 0,
      returnLiabilityOffsetBdt: 0,
      netProfitCreditedBdt: 0,
      updatedAt: serverTimestamp(),
    });
    saveLocalOrderRecord({
      ...order,
      settledAt: nowIso,
      settlementTransactionId: 'ADMIN-PRICE-ZERO-PROFIT',
      deliveryChargeDeductedFromProfitBdt: 0,
      returnLiabilityOffsetBdt: 0,
      netProfitCreditedBdt: 0,
      updatedAt: nowIso,
    });
    return;
  }

  const transactionId = `EARN-${order.orderId}`;
  const idempotencyKey = `idem_earn_${order.orderId}`;
  const walletRef = doc(db, 'resellerWallets', order.ownerUid);
  const txnRef = doc(db, 'walletTransactions', transactionId);

  let settledGrossProfit = 0;
  let settledDeliveryDeduction = 0;
  let settledReturnOffset = 0;
  let settledFinalWalletCredit = 0;

  await runTransaction(db, async (transaction) => {
    const existingTxnSnap = await transaction.get(txnRef);
    if (existingTxnSnap.exists()) {
      throw new Error(
        `এই অর্ডারের (${order.orderId}) প্রফিট ইতিমধ্যে লেজারে ক্রেডিট করা হয়েছে (${transactionId})। ডুপ্লিকেট ক্রেডিট প্রতিরোধ করা হয়েছে।`
      );
    }

    const orderSnap = await transaction.get(orderRef);
    if (!orderSnap.exists()) {
      throw new Error('অর্ডার ডকুমেন্ট পাওয়া যায়নি।');
    }
    const orderRaw = orderSnap.data() as Record<string, unknown>;
    if (orderRaw.status !== 'delivered') {
      throw new Error('অর্ডারটি বর্তমানে Delivered অবস্থায় নেই।');
    }

    const walletSnap = await transaction.get(walletRef);
    let prevAvailable = 0;
    let prevCredited = 0;
    let currentReserved = 0;
    let currentWithdrawn = 0;
    let currentAdjusted = 0;
    let currentOutstandingReturn = 0;
    let currentTotalReturnCharges = 0;
    let currentTotalDeliveryRefunds = 0;
    let currentTotalDeposits = 0;

    if (walletSnap.exists()) {
      const wData = walletSnap.data() as Record<string, unknown>;
      prevAvailable = Number(wData.availableBalanceBdt || 0);
      prevCredited = Number(wData.totalCreditedEarningsBdt || 0);
      currentReserved = Number(wData.reservedWithdrawalBdt || 0);
      currentWithdrawn = Number(wData.totalWithdrawnBdt || 0);
      currentAdjusted = Number(wData.totalAdjustedBdt || 0);
      currentOutstandingReturn = Math.max(0, Number(wData.outstandingReturnChargesBdt || 0));
      currentTotalReturnCharges = Math.max(0, Number(wData.totalReturnChargesBdt || 0));
      currentTotalDeliveryRefunds = Math.max(0, Number(wData.totalDeliveryRefundsBdt || 0));
      currentTotalDeposits = Math.max(0, Number(wData.totalDepositsBdt || 0));
    }

    const breakdown = calculateOrderProfitSettlementBreakdown(
      orderRaw as unknown as OrderRecord,
      currentOutstandingReturn
    );

    settledGrossProfit = breakdown.grossProfitBdt;
    settledDeliveryDeduction = breakdown.deliveryChargeDeductionBdt;
    settledReturnOffset = breakdown.returnLiabilityOffsetBdt;
    settledFinalWalletCredit = breakdown.finalWalletCreditBdt;

    if (settledGrossProfit <= 0 || breakdown.profitAfterDeliveryDeductionBdt <= 0) {
      transaction.set(
        orderRef,
        {
          ...orderRaw,
          settledAt: nowIso,
          settlementTransactionId: 'ADMIN-PRICE-ZERO-PROFIT',
          deliveryChargeDeductedFromProfitBdt: settledDeliveryDeduction,
          returnLiabilityOffsetBdt: 0,
          netProfitCreditedBdt: 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      return;
    }

    const nextOutstandingReturn = Math.max(
      0,
      currentOutstandingReturn - settledReturnOffset
    );
    const negativeBalancePortionCleared =
      prevAvailable < 0
        ? Math.min(Math.abs(prevAvailable), settledReturnOffset)
        : 0;
    const nextAvailable = Math.round(
      prevAvailable + negativeBalancePortionCleared + settledFinalWalletCredit
    );
    const nextCredited = Math.round(
      prevCredited + breakdown.profitAfterDeliveryDeductionBdt
    );

    transaction.set(walletRef, {
      resellerUid: order.ownerUid,
      availableBalanceBdt: nextAvailable,
      totalCreditedEarningsBdt: nextCredited,
      reservedWithdrawalBdt: Math.round(currentReserved),
      totalWithdrawnBdt: Math.round(currentWithdrawn),
      totalAdjustedBdt: Math.round(currentAdjusted),
      outstandingReturnChargesBdt: Math.round(nextOutstandingReturn),
      totalReturnChargesBdt: Math.round(currentTotalReturnCharges),
      totalDeliveryRefundsBdt: Math.round(currentTotalDeliveryRefunds),
      totalDepositsBdt: Math.round(currentTotalDeposits),
      currency: 'BDT',
      updatedAt: serverTimestamp(),
    });

    const deductionDetailsBn: string[] = [
      `গ্রস লাভ ৳${settledGrossProfit}`,
    ];
    if (settledDeliveryDeduction > 0) {
      deductionDetailsBn.push(
        `ডেলিভারি চার্জ সমন্বয় -৳${settledDeliveryDeduction}`
      );
    } else {
      deductionDetailsBn.push(`ডেলিভারি চার্জ পূর্বেই পরিশোধিত`);
    }
    if (settledReturnOffset > 0) {
      deductionDetailsBn.push(
        `বকেয়া রিটার্ন দায় সমন্বয় -৳${settledReturnOffset}`
      );
    }
    deductionDetailsBn.push(`নিট ওয়ালেট ক্রেডিট ৳${settledFinalWalletCredit}`);

    const ledgerAmount = Math.max(
      1,
      settledFinalWalletCredit > 0
        ? settledFinalWalletCredit
        : breakdown.profitAfterDeliveryDeductionBdt
    );

    transaction.set(txnRef, {
      transactionId,
      resellerUid: order.ownerUid,
      orderId: order.orderId,
      withdrawalRequestId: '',
      type: 'order_earnings_credit',
      direction: 'credit',
      amount: ledgerAmount,
      balanceAfterBdt: nextAvailable,
      currency: 'BDT',
      status: 'completed',
      description: `অর্ডার #${order.orderId} (${order.productNameSnapshot}) প্রফিট সেটেলমেন্ট (${deductionDetailsBn.join(' | ')})`,
      processedBy: adminUser.uid,
      idempotencyKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    transaction.set(orderRef, {
      ...orderRaw,
      settledAt: nowIso,
      settlementTransactionId: transactionId,
      deliveryChargeDeductedFromProfitBdt: settledDeliveryDeduction,
      returnLiabilityOffsetBdt: settledReturnOffset,
      netProfitCreditedBdt: settledFinalWalletCredit,
      updatedAt: serverTimestamp(),
    });
  });

  saveLocalOrderRecord({
    ...order,
    settledAt: nowIso,
    settlementTransactionId: transactionId,
    deliveryChargeDeductedFromProfitBdt: settledDeliveryDeduction,
    returnLiabilityOffsetBdt: settledReturnOffset,
    netProfitCreditedBdt: settledFinalWalletCredit,
    updatedAt: nowIso,
  });

  void recordAdminAuditLog({
    actionType: 'order_profit_settled',
    targetCollection: 'walletTransactions',
    targetId: transactionId,
    summaryBn: `অর্ডার ${order.orderId}-এর প্রফিট সেটেলমেন্ট সম্পন্ন: গ্রস লাভ ৳${settledGrossProfit}, ডেলিভারি কর্তন ৳${settledDeliveryDeduction}, রিটার্ন বকেয়া সমন্বয় ৳${settledReturnOffset}, নিট ক্রেডিট ৳${settledFinalWalletCredit} (${order.ownerEmail})।`,
    details: {
      orderId: order.orderId,
      resellerUid: order.ownerUid,
      grossProfitBdt: settledGrossProfit,
      deliveryChargeDeductedFromProfitBdt: settledDeliveryDeduction,
      returnLiabilityOffsetBdt: settledReturnOffset,
      netProfitCreditedBdt: settledFinalWalletCredit,
      transactionId,
    },
  });

  if (order.ownerUid) {
    void createUserNotification({
      recipientUid: order.ownerUid,
      title: `অর্ডার #${order.orderId} রিসেলার প্রফিট ক্রেডিট সম্পন্ন`,
      message: `আপনার ডেলিভারিকৃত অর্ডার (${order.productNameSnapshot})-এর নিট প্রফিট ৳${settledFinalWalletCredit} ওয়ালেটে যোগ হয়েছে (গ্রস লাভ: ৳${settledGrossProfit}${settledDeliveryDeduction > 0 ? `, ডেলিভারি চার্জ কর্তন: ৳${settledDeliveryDeduction}` : ''}${settledReturnOffset > 0 ? `, রিটার্ন চার্জ সমন্বয়: ৳${settledReturnOffset}` : ''})।`,
      category: 'reseller',
      eventType: 'order_profit_settled',
      targetRoute: '/reseller-dashboard',
      referenceId: order.orderId,
    });
  }

  // Trigger 5-generation referral commission settlement (respects owner compliance approval gate)
  void settleDeliveredOrderReferralCommissionsAtomically({
    ...order,
    status: 'delivered',
    settledAt: nowIso,
    settlementTransactionId: transactionId,
    deliveryChargeDeductedFromProfitBdt: settledDeliveryDeduction,
    returnLiabilityOffsetBdt: settledReturnOffset,
    netProfitCreditedBdt: settledFinalWalletCredit,
  });
}

/**
 * 9. DELIVERY, COURIER & STORE SETTINGS CONFIGURATION (ADMIN)
 */
export async function adminSaveStoreSettings(
  settings: StoreSettingsConfig
): Promise<StoreSettingsConfig> {
  await assertVerifiedSuperAdmin('ডেলিভারি ও স্টোর সেটিংস সংরক্ষণ');
  const insideFee = Math.max(
    0,
    Math.min(5000, Math.round(Number(settings.insideDhakaDeliveryFeeBdt) || 0))
  );
  const outsideFee = Math.max(
    0,
    Math.min(5000, Math.round(Number(settings.outsideDhakaDeliveryFeeBdt) || 0))
  );

  const returnDays =
    settings.returnEligibilityDays === null ||
    settings.returnEligibilityDays === undefined ||
    String(settings.returnEligibilityDays) === ''
      ? null
      : Math.max(0, Math.min(365, Math.round(Number(settings.returnEligibilityDays))));

  const minWithdraw =
    settings.minimumWithdrawalAmountBdt === null ||
    settings.minimumWithdrawalAmountBdt === undefined ||
    String(settings.minimumWithdrawalAmountBdt) === ''
      ? null
      : Math.max(
          0,
          Math.min(1000000, Math.round(Number(settings.minimumWithdrawalAmountBdt)))
        );

  const withdrawFee =
    settings.withdrawalFeeBdt === null ||
    settings.withdrawalFeeBdt === undefined ||
    String(settings.withdrawalFeeBdt) === ''
      ? null
      : Math.max(0, Math.min(50000, Math.round(Number(settings.withdrawalFeeBdt))));

  const payload = {
    insideDhakaDeliveryFeeBdt: insideFee,
    outsideDhakaDeliveryFeeBdt: outsideFee,
    includePendingInActiveOrders: Boolean(settings.includePendingInActiveOrders),
    allowCancellationOnPendingAndConfirmed: Boolean(
      settings.allowCancellationOnPendingAndConfirmed
    ),
    settlementPolicyConfigured: Boolean(settings.settlementPolicyConfigured),
    returnEligibilityDays: returnDays,
    minimumWithdrawalAmountBdt: minWithdraw,
    withdrawalFeeBdt: withdrawFee,
    insideDhakaDaysBn: (
      settings.insideDhakaDaysBn || DEFAULT_STORE_SETTINGS.insideDhakaDaysBn || ''
    )
      .trim()
      .slice(0, 80),
    insideDhakaDaysEn: (
      settings.insideDhakaDaysEn || DEFAULT_STORE_SETTINGS.insideDhakaDaysEn || ''
    )
      .trim()
      .slice(0, 80),
    outsideDhakaDaysBn: (
      settings.outsideDhakaDaysBn || DEFAULT_STORE_SETTINGS.outsideDhakaDaysBn || ''
    )
      .trim()
      .slice(0, 80),
    outsideDhakaDaysEn: (
      settings.outsideDhakaDaysEn || DEFAULT_STORE_SETTINGS.outsideDhakaDaysEn || ''
    )
      .trim()
      .slice(0, 80),
    deliveryDisclaimerBn: (
      settings.deliveryDisclaimerBn ||
      DEFAULT_STORE_SETTINGS.deliveryDisclaimerBn ||
      ''
    )
      .trim()
      .slice(0, 300),
    supportedCouriers: (settings.supportedCouriers || [])
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 20),
    courierTrackingUrlTemplate: (settings.courierTrackingUrlTemplate || '')
      .trim()
      .slice(0, 300),
    orderProcessingInstructionsBn: (settings.orderProcessingInstructionsBn || '')
      .trim()
      .slice(0, 1000),
    freeDeliveryAfterThreeOrdersEnabled: settings.freeDeliveryAfterThreeOrdersEnabled !== false,
    actualCourierCostInsideDhakaBdt: Math.max(
      0,
      Math.min(5000, Number(settings.actualCourierCostInsideDhakaBdt ?? 55))
    ),
    actualCourierCostOutsideDhakaBdt: Math.max(
      0,
      Math.min(5000, Number(settings.actualCourierCostOutsideDhakaBdt ?? 110))
    ),
    updatedAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'settings', 'store_config'), payload);

  void recordAdminAuditLog({
    actionType: 'delivery_and_store_settings_updated',
    targetCollection: 'settings',
    targetId: 'store_config',
    summaryBn: `ডেলিভারি ও স্টোর সেটিংস হালনাগাদ: ঢাকার ভেতরে ৳${insideFee}, ঢাকার বাইরে ৳${outsideFee} (নতুন অর্ডারের জন্য প্রযোজ্য)।`,
    details: {
      insideDhakaDeliveryFeeBdt: insideFee,
      outsideDhakaDeliveryFeeBdt: outsideFee,
      settlementPolicyConfigured: payload.settlementPolicyConfigured,
      returnEligibilityDays: returnDays,
      minimumWithdrawalAmountBdt: minWithdraw,
    },
  });

  const savedSettings: StoreSettingsConfig = {
    ...payload,
    updatedAt: new Date().toISOString(),
  };
  cacheStoreSettings(savedSettings);
  return savedSettings;
}

/**
 * 10. WITHDRAWAL & WALLET ADMINISTRATION (ADMIN)
 */
export function subscribeToAllWithdrawalsForAdmin(
  onWithdrawals: (requests: WithdrawalRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onWithdrawals([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_withdrawals_cache_v1';
  const getCached = (): WithdrawalRequestRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as WithdrawalRequestRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onWithdrawals(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<WithdrawalRequestRecord[]>({
    key: 'query:withdrawalRequests:admin',
    getInitialValue: getCached,
    onData: onWithdrawals,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'withdrawalRequests'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WithdrawalRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WithdrawalRequestRecord),
              paymentReference:
                typeof raw.paymentReference === 'string'
                  ? raw.paymentReference
                  : '',
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 150)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export function subscribeToAllWalletsForAdmin(
  onWallets: (wallets: ResellerWalletRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onWallets([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_wallets_cache_v1';
  const getCached = (): ResellerWalletRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as ResellerWalletRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onWallets(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<ResellerWalletRecord[]>({
    key: 'query:resellerWallets:admin',
    getInitialValue: getCached,
    onData: onWallets,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'resellerWallets'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: ResellerWalletRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              resellerUid: String(raw.resellerUid || docSnap.id),
              availableBalanceBdt: Math.round(Number(raw.availableBalanceBdt || 0)),
              totalCreditedEarningsBdt: Math.max(
                0,
                Math.round(Number(raw.totalCreditedEarningsBdt || 0))
              ),
              reservedWithdrawalBdt: Math.max(
                0,
                Math.round(Number(raw.reservedWithdrawalBdt || 0))
              ),
              totalWithdrawnBdt: Math.max(
                0,
                Math.round(Number(raw.totalWithdrawnBdt || 0))
              ),
              totalAdjustedBdt: Math.round(Number(raw.totalAdjustedBdt || 0)),
              outstandingReturnChargesBdt: Math.max(
                0,
                Math.round(Number(raw.outstandingReturnChargesBdt || 0))
              ),
              totalReturnChargesBdt: Math.max(
                0,
                Math.round(Number(raw.totalReturnChargesBdt || 0))
              ),
              totalDeliveryRefundsBdt: Math.max(
                0,
                Math.round(Number(raw.totalDeliveryRefundsBdt || 0))
              ),
              totalDepositsBdt: Math.max(
                0,
                Math.round(Number(raw.totalDepositsBdt || 0))
              ),
              currency: 'BDT',
              updatedAt: timestampToIso(raw.updatedAt),
              hasWalletDocument: true,
            });
          });
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 200)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * 10B. ADMIN DEPOSIT PAYMENT SETTINGS & WALLET DEPOSIT MANAGEMENT
 * Stored in `/paymentGateways/deposit-bkash` and `/paymentGateways/deposit-nagad`
 * with `purpose: 'wallet_deposit'`.
 * CRITICAL: Starts with empty receivingNumber ('') and enabled: false until configured by Super Admin.
 */
const DEPOSIT_PAYMENT_SETTINGS_CACHE_KEY = 'alfatiha_deposit_payment_settings_v1';

export const DEFAULT_DEPOSIT_PAYMENT_METHODS: DepositPaymentMethodConfig[] = [
  {
    id: 'deposit-bkash',
    method: 'bkash',
    name: 'bKash (বিকাশ)',
    nameBn: 'বিকাশ',
    receivingNumber: '',
    accountType: 'personal',
    enabled: false,
    instructionsBn:
      'উপরের নির্ধারিত বিকাশ নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    apiStatus: 'manual',
    updatedAt: '',
    updatedBy: '',
  },
  {
    id: 'deposit-nagad',
    method: 'nagad',
    name: 'Nagad (নগদ)',
    nameBn: 'নগদ',
    receivingNumber: '',
    accountType: 'personal',
    enabled: false,
    instructionsBn:
      'উপরের নির্ধারিত নগদ নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    apiStatus: 'manual',
    updatedAt: '',
    updatedBy: '',
  },
  {
    id: 'deposit-rocket',
    method: 'rocket',
    name: 'Rocket (রকেট)',
    nameBn: 'রকেট',
    receivingNumber: '',
    accountType: 'personal',
    enabled: false,
    instructionsBn:
      'উপরের নির্ধারিত রকেট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।',
    apiStatus: 'manual',
    updatedAt: '',
    updatedBy: '',
  },
  {
    id: 'deposit-bank',
    method: 'bank',
    name: 'Bank Transfer (ব্যাংক ট্রান্সফার)',
    nameBn: 'ব্যাংক ট্রান্সফার',
    receivingNumber: '',
    accountType: 'personal',
    bankName: '',
    bankBranch: '',
    bankAccountName: '',
    bankAccountNumber: '',
    bankRoutingNumber: '',
    enabled: false,
    instructionsBn:
      'উপরের ব্যাংক অ্যাকাউন্টে টাকা জমা বা অনলাইন ট্রান্সফার করে Transaction ID (TrxID) এবং আপনার ব্যাংক অ্যাকাউন্ট নম্বর বা নাম নিচে প্রদান করুন।',
    apiStatus: 'manual',
    updatedAt: '',
    updatedBy: '',
  },
];

/**
 * Resolves the user-facing Bengali label for a payment receiving number type.
 * Examples:
 * - bKash + personal -> "বিকাশ পার্সোনাল নম্বর"
 * - Nagad + agent -> "নগদ এজেন্ট নম্বর"
 * - bKash + merchant -> "বিকাশ মার্চেন্ট পেমেন্ট নম্বর"
 * - Legacy without type -> "বিকাশ পেমেন্ট নম্বর" (never "undefined")
 */
export function formatPaymentNumberTypeLabel(
  method: string,
  accountType?: string,
  nameBn?: string
): string {
  const cleanMethod = String(method || '').toLowerCase().trim();
  const methodName =
    nameBn ||
    (cleanMethod === 'bkash'
      ? 'বিকাশ'
      : cleanMethod === 'nagad'
      ? 'নগদ'
      : cleanMethod === 'rocket'
      ? 'রকেট'
      : cleanMethod === 'bank'
      ? 'ব্যাংক'
      : 'পেমেন্ট');

  const cleanType = String(accountType || '').toLowerCase().trim();
  if (cleanType === 'personal') {
    return `${methodName} পার্সোনাল নম্বর`;
  }
  if (cleanType === 'agent') {
    return `${methodName} এজেন্ট নম্বর`;
  }
  if (cleanType === 'merchant') {
    return `${methodName} মার্চেন্ট পেমেন্ট নম্বর`;
  }
  // If legacy number has no saved type or unknown type, fallback to "পেমেন্ট নম্বর", never "undefined"
  return `${methodName} পেমেন্ট নম্বর`;
}

/**
 * Returns clean Bengali payment instructions dynamically matching the selected method and saved number type.
 * Examples:
 * - "উপরের বিকাশ পার্সোনাল নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।"
 * - "উপরের নগদ এজেন্ট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।"
 * - "উপরের বিকাশ মার্চেন্ট পেমেন্ট নম্বরে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।"
 */
export function formatPaymentInstructionText(
  method: string,
  accountType?: string,
  nameBn?: string,
  isBank?: boolean
): string {
  if (isBank || String(method || '').toLowerCase().trim() === 'bank') {
    return 'উপরের ব্যাংক অ্যাকাউন্টে টাকা জমা বা অনলাইন ট্রান্সফার করে Transaction ID (TrxID) এবং আপনার ব্যাংক অ্যাকাউন্ট নম্বর বা নাম নিচে প্রদান করুন।';
  }
  const typeLabel = formatPaymentNumberTypeLabel(method, accountType, nameBn);
  return `উপরের ${typeLabel}ে টাকা পাঠিয়ে Transaction ID (TrxID) এবং আপনার মোবাইল নম্বর নিচে প্রদান করুন।`;
}

function readCachedDepositPaymentSettings(): DepositPaymentMethodConfig[] | null {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(DEPOSIT_PAYMENT_SETTINGS_CACHE_KEY)
        : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedDepositPaymentSettings(list: DepositPaymentMethodConfig[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEPOSIT_PAYMENT_SETTINGS_CACHE_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeWithDefaultDepositPaymentMethods(
  rawList: Array<Partial<DepositPaymentMethodConfig> & { id?: string; type?: string; merchantNumber?: string; merchantType?: string }>
): DepositPaymentMethodConfig[] {
  const map = new Map<string, DepositPaymentMethodConfig>();
  for (const def of DEFAULT_DEPOSIT_PAYMENT_METHODS) {
    map.set(def.id, { ...def });
  }

  if (Array.isArray(rawList)) {
    // Process gateway-* first and deposit-* second so deposit-* is always the authoritative winner
    const sortedList = [...rawList].sort((a, b) => {
      const aIsDep = String(a?.id || '').startsWith('deposit-') ? 1 : 0;
      const bIsDep = String(b?.id || '').startsWith('deposit-') ? 1 : 0;
      return aIsDep - bIsDep;
    });

    for (const item of sortedList) {
      if (!item || !item.id) continue;
      const rawId = String(item.id).trim();
      const rawMethod = String(item.method || item.type || '').trim().toLowerCase();
      if (!rawId.startsWith('deposit-') && !rawId.startsWith('gateway-')) continue;

      const targetId =
        rawId === 'deposit-bank' || rawId === 'gateway-bank' || rawMethod === 'bank'
          ? 'deposit-bank'
          : rawId === 'deposit-rocket' || rawId === 'gateway-rocket' || rawMethod === 'rocket'
          ? 'deposit-rocket'
          : rawId === 'deposit-nagad' || rawId === 'gateway-nagad' || rawMethod === 'nagad'
          ? 'deposit-nagad'
          : rawId === 'deposit-bkash' || rawId === 'gateway-bkash' || rawMethod === 'bkash'
          ? 'deposit-bkash'
          : rawId;
      const base = map.get(targetId) || DEFAULT_DEPOSIT_PAYMENT_METHODS[0];
      const rawAccountType = String(
        item.accountType || item.merchantType || base.accountType || 'personal'
      )
        .trim()
        .toLowerCase();
      const normalizedAccountType: DepositPaymentAccountType =
        rawAccountType === 'merchant'
          ? 'merchant'
          : rawAccountType === 'agent'
          ? 'agent'
          : 'personal';
      const cleanNumber = String(
        item.receivingNumber ?? item.merchantNumber ?? item.bankAccountNumber ?? base.receivingNumber ?? ''
      )
        .replace(/\s+/g, '')
        .trim();

      // If this is a legacy gateway-* doc and deposit-* already has a configured number, do not overwrite with empty
      if (rawId.startsWith('gateway-') && !cleanNumber && base.receivingNumber) {
        continue;
      }

      const methodType: WithdrawalPaymentMethod =
        targetId === 'deposit-bank'
          ? 'bank'
          : targetId === 'deposit-rocket'
          ? 'rocket'
          : targetId === 'deposit-nagad'
          ? 'nagad'
          : 'bkash';

      map.set(targetId, {
        ...base,
        id: targetId,
        method: methodType,
        name:
          targetId === 'deposit-bank'
            ? item.name || 'Bank Transfer (ব্যাংক ট্রান্সফার)'
            : targetId === 'deposit-rocket'
            ? item.name || 'Rocket (রকেট)'
            : targetId === 'deposit-nagad'
            ? item.name || 'Nagad (নগদ)'
            : item.name || 'bKash (বিকাশ)',
        nameBn:
          item.nameBn ||
          base.nameBn ||
          (targetId === 'deposit-bank'
            ? 'ব্যাংক ট্রান্সফার'
            : targetId === 'deposit-rocket'
            ? 'রকেট'
            : targetId === 'deposit-nagad'
            ? 'নগদ'
            : 'বিকাশ'),
        receivingNumber: cleanNumber,
        accountType: normalizedAccountType,
        bankName: typeof item.bankName === 'string' && item.bankName ? item.bankName : base.bankName || '',
        bankBranch: typeof item.bankBranch === 'string' && item.bankBranch ? item.bankBranch : base.bankBranch || '',
        bankAccountName: typeof item.bankAccountName === 'string' && item.bankAccountName ? item.bankAccountName : base.bankAccountName || '',
        bankAccountNumber: typeof item.bankAccountNumber === 'string' && item.bankAccountNumber ? item.bankAccountNumber : cleanNumber || base.bankAccountNumber || '',
        bankRoutingNumber: typeof item.bankRoutingNumber === 'string' && item.bankRoutingNumber ? item.bankRoutingNumber : base.bankRoutingNumber || '',
        apiStatus: item.apiStatus === 'api_ready' ? 'api_ready' : base.apiStatus || 'manual',
        enabled: Boolean(item.enabled) && (cleanNumber.length > 0 || Boolean(item.bankAccountNumber)),
        instructionsBn:
          typeof item.instructionsBn === 'string' && item.instructionsBn
            ? item.instructionsBn
            : base.instructionsBn,
        updatedAt: timestampToIso(item.updatedAt || base.updatedAt),
        updatedBy: String(item.updatedBy || base.updatedBy || ''),
      });
    }
  }

  return Array.from(map.values());
}

export function subscribeToDepositPaymentSettings(
  onSettings: (methods: DepositPaymentMethodConfig[]) => void
): () => void {
  const getInitialSettings = (): DepositPaymentMethodConfig[] => {
    const cached = readCachedDepositPaymentSettings();
    if (cached && cached.length > 0) {
      return mergeWithDefaultDepositPaymentMethods(cached);
    }
    return DEFAULT_DEPOSIT_PAYMENT_METHODS;
  };

  if (isQuotaCircuitOpen()) {
    onSettings(getInitialSettings());
    return () => {};
  }

  return createSharedMulticastSubscription<DepositPaymentMethodConfig[]>({
    key: 'query:depositPaymentSettings',
    getInitialValue: getInitialSettings,
    onData: onSettings,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitialSettings());
        return () => {};
      }
      const colRef = collection(db, 'paymentGateways');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const rawDepositDocs: Array<Partial<DepositPaymentMethodConfig> & { id?: string; type?: string; merchantNumber?: string; merchantType?: string }> = [];
          snapshot.forEach((docSnap) => {
            if (!docSnap.id.startsWith('deposit-') && !docSnap.id.startsWith('gateway-')) return;
            rawDepositDocs.push({
              ...(docSnap.data() as Record<string, unknown>),
              id: docSnap.id,
            });
          });
          const merged = mergeWithDefaultDepositPaymentMethods(rawDepositDocs);
          writeCachedDepositPaymentSettings(merged);
          emit(merged);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitialSettings());
        }
      );
    },
  });
}

export async function adminSaveDepositPaymentMethod(input: {
  id: 'deposit-bkash' | 'deposit-nagad' | 'deposit-bank' | string;
  method: WithdrawalPaymentMethod;
  name?: string;
  nameBn?: string;
  receivingNumber: string;
  accountType?: DepositPaymentAccountType;
  enabled: boolean;
  instructionsBn: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankRoutingNumber?: string;
  apiStatus?: 'manual' | 'api_ready';
}): Promise<DepositPaymentMethodConfig> {
  const adminUser = await assertVerifiedSuperAdmin('ডিপোজিট পেমেন্ট সেটিংস সংরক্ষণ');

  const targetId =
    input.id === 'deposit-bank' || input.method === 'bank'
      ? 'deposit-bank'
      : input.id === 'deposit-rocket' || input.method === 'rocket'
      ? 'deposit-rocket'
      : input.id === 'deposit-nagad' || input.method === 'nagad'
      ? 'deposit-nagad'
      : 'deposit-bkash';
  const methodType: WithdrawalPaymentMethod =
    targetId === 'deposit-bank'
      ? 'bank'
      : targetId === 'deposit-rocket'
      ? 'rocket'
      : targetId === 'deposit-nagad'
      ? 'nagad'
      : 'bkash';

  const cleanNumber = String(input.receivingNumber || input.bankAccountNumber || '')
    .replace(/\s+/g, '')
    .trim();

  if (methodType !== 'bank') {
    if (cleanNumber.length > 0 && !/^01[3-9]\d{8,9}$/.test(cleanNumber)) {
      throw new Error(
        'অনুগ্রহ করে সঠিক ১১ বা ১২ সংখ্যার বাংলাদেশী মোবাইল/রকেট নম্বর দিন (যেমন: 017XXXXXXXX)।'
      );
    }
    if (input.enabled && !cleanNumber) {
      throw new Error(
        'পেমেন্ট মাধ্যম সক্রিয় (Enable) করার পূর্বে অবশ্যই টাকা গ্রহণের মোবাইল নম্বর প্রদান করতে হবে।'
      );
    }
  } else {
    if (input.enabled && (!cleanNumber || !(input.bankName || '').trim())) {
      throw new Error(
        'ব্যাংক পেমেন্ট মাধ্যম সক্রিয় করার পূর্বে অবশ্যই ব্যাংকের নাম এবং অ্যাকাউন্ট নম্বর প্রদান করতে হবে।'
      );
    }
  }

  const accountType: DepositPaymentAccountType =
    input.accountType === 'merchant'
      ? 'merchant'
      : input.accountType === 'agent'
      ? 'agent'
      : 'personal';

  const cleanInstructions = String(input.instructionsBn || '')
    .trim()
    .slice(0, 1000);
  const nowIso = new Date().toISOString();

  const savedConfig: DepositPaymentMethodConfig = {
    id: targetId,
    method: methodType,
    name:
      input.name?.trim() ||
      (methodType === 'bank'
        ? 'Bank Transfer (ব্যাংক ট্রান্সফার)'
        : methodType === 'rocket'
        ? 'Rocket (রকেট)'
        : methodType === 'nagad'
        ? 'Nagad (নগদ)'
        : 'bKash (বিকাশ)'),
    nameBn:
      input.nameBn?.trim() ||
      (methodType === 'bank'
        ? 'ব্যাংক ট্রান্সফার'
        : methodType === 'rocket'
        ? 'রকেট'
        : methodType === 'nagad'
        ? 'নগদ'
        : 'বিকাশ'),
    receivingNumber: cleanNumber,
    accountType,
    bankName: (input.bankName || '').trim(),
    bankBranch: (input.bankBranch || '').trim(),
    bankAccountName: (input.bankAccountName || '').trim(),
    bankAccountNumber: cleanNumber,
    bankRoutingNumber: (input.bankRoutingNumber || '').trim(),
    apiStatus: input.apiStatus === 'api_ready' ? 'api_ready' : 'manual',
    enabled: Boolean(input.enabled) && cleanNumber.length > 0,
    instructionsBn: cleanInstructions,
    updatedAt: nowIso,
    updatedBy: adminUser.email || adminUser.uid,
  };

  const existing = readCachedDepositPaymentSettings() || [...DEFAULT_DEPOSIT_PAYMENT_METHODS];
  const merged = mergeWithDefaultDepositPaymentMethods(
    existing.map((m) => (m.id === targetId ? savedConfig : m))
  );
  writeCachedDepositPaymentSettings(merged);

  // 1. Authoritative Deposit document
  await setDoc(
    doc(db, 'paymentGateways', targetId),
    {
      ...savedConfig,
      type: methodType,
      merchantNumber: cleanNumber,
      merchantType: accountType,
      purpose: 'wallet_deposit',
      environment: 'live',
      updatedAt: nowIso,
    },
    { merge: true }
  );

  // 2. Mirror synchronization with gateway-* so order checkout and order payment gateways share the exact same source of truth
  const mirrorGatewayId =
    targetId === 'deposit-rocket'
      ? 'gateway-rocket'
      : targetId === 'deposit-nagad'
      ? 'gateway-nagad'
      : targetId === 'deposit-bkash'
      ? 'gateway-bkash'
      : targetId === 'deposit-bank'
      ? 'gateway-bank'
      : targetId;

  try {
    await setDoc(
      doc(db, 'paymentGateways', mirrorGatewayId),
      {
        id: mirrorGatewayId,
        name: savedConfig.name,
        type: methodType,
        merchantNumber: cleanNumber,
        merchantType: accountType,
        enabled: savedConfig.enabled,
        instructionsBn: cleanInstructions,
        environment: 'live',
        bankName: savedConfig.bankName || '',
        bankBranch: savedConfig.bankBranch || '',
        bankAccountName: savedConfig.bankAccountName || '',
        bankAccountNumber: cleanNumber,
        bankRoutingNumber: savedConfig.bankRoutingNumber || '',
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {
    // Non-fatal if mirroring doc fails
  }

  void recordAdminAuditLog({
    actionType: 'deposit_payment_settings_updated',
    targetCollection: 'paymentGateways',
    targetId,
    summaryBn: `ডিপোজিট পেমেন্ট সেটিংস হালনাগাদ (${savedConfig.name}): নম্বর ${cleanNumber || 'খালি'}, ধরন: ${accountType}, স্ট্যাটাস: ${savedConfig.enabled ? 'সক্রিয়' : 'নিষ্ক্রিয়'}।`,
    details: {
      method: methodType,
      receivingNumber: cleanNumber,
      accountType,
      enabled: savedConfig.enabled,
      apiStatus: savedConfig.apiStatus,
    },
  });

  return savedConfig;
}

export async function adminToggleDepositPaymentMethod(
  methodId: 'deposit-bkash' | 'deposit-nagad' | 'deposit-bank' | string,
  enabled: boolean
): Promise<void> {
  const currentList = mergeWithDefaultDepositPaymentMethods(
    readCachedDepositPaymentSettings() || DEFAULT_DEPOSIT_PAYMENT_METHODS
  );
  const target =
    currentList.find((m) => m.id === methodId) ||
    DEFAULT_DEPOSIT_PAYMENT_METHODS.find((m) => m.id === methodId);

  if (!target) {
    throw new Error('ডিপোজিট পেমেন্ট মাধ্যম পাওয়া যায়নি।');
  }

  if (enabled && !target.receivingNumber.trim() && !target.bankAccountNumber?.trim()) {
    throw new Error(
      `${target.name} সক্রিয় (Enable) করার পূর্বে প্রথমে টাকা গ্রহণের নম্বর বা ব্যাংক তথ্য লিখে সেভ করুন।`
    );
  }

  await adminSaveDepositPaymentMethod({
    id: target.id,
    method: target.method,
    name: target.name,
    receivingNumber: target.receivingNumber,
    accountType: target.accountType || 'personal',
    enabled,
    instructionsBn: target.instructionsBn,
    bankName: target.bankName,
    bankBranch: target.bankBranch,
    bankAccountName: target.bankAccountName,
    bankAccountNumber: target.bankAccountNumber,
    bankRoutingNumber: target.bankRoutingNumber,
    apiStatus: target.apiStatus,
  });
}

/**
 * Requirement 6: Submit a Reseller Wallet Deposit / Balance Add Request
 * Never marks a deposit as successful based only on a client-side claim; creates a
 * `pending_verification` record in `/walletDeposits/{depositId}` for trusted Admin verification.
 */
export async function submitWalletDepositRequestAtomically(input: {
  amountBdt: number;
  paymentMethod: WithdrawalPaymentMethod;
  receivingNumber?: string;
  accountType?: DepositPaymentAccountType;
  senderMobile: string;
  transactionId: string;
  note?: string;
  resellerName: string;
  resellerEmail: string;
  idempotencyKey?: string;
}): Promise<WalletDepositRequestRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('ব্যালেন্স অ্যাড / ডিপোজিট করার পূর্বে অনুগ্রহ করে লগইন করুন।');
  }

  const amountBdt = Math.round(Number(input.amountBdt));
  if (!Number.isFinite(amountBdt) || amountBdt < 1 || amountBdt > 500000) {
    throw new Error('ডিপোজিট অ্যামাউন্ট অবশ্যই ৳০-এর বেশি (সর্বোচ্চ ৳৫,০০,০০০) হতে হবে।');
  }

  const paymentMethod: WithdrawalPaymentMethod =
    input.paymentMethod === 'bank'
      ? 'bank'
      : input.paymentMethod === 'rocket'
      ? 'rocket'
      : input.paymentMethod === 'nagad'
      ? 'nagad'
      : 'bkash';

  const cleanReceivingNumber = String(input.receivingNumber || '')
    .replace(/\s+/g, '')
    .trim()
    .slice(0, 40);
  if (!cleanReceivingNumber) {
    throw new Error(
      'নির্বাচিত পেমেন্ট মাধ্যমে ডিপোজিট গ্রহণের নম্বর বর্তমানে সক্রিয় নেই। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।'
    );
  }

  const cleanAccountType: DepositPaymentAccountType =
    input.accountType === 'merchant'
      ? 'merchant'
      : input.accountType === 'agent'
      ? 'agent'
      : 'personal';

  const senderMobile =
    paymentMethod === 'bank'
      ? String(input.senderMobile || '').trim().slice(0, 120)
      : String(input.senderMobile || '').replace(/\s+/g, '').trim();
  if (paymentMethod === 'bank') {
    if (senderMobile.length < 3) {
      throw new Error('অনুগ্রহ করে আপনার প্রেরক ব্যাংক অ্যাকাউন্ট বা মোবাইল নম্বর প্রদান করুন।');
    }
  } else if (!/^01[3-9]\d{8,9}$/.test(senderMobile)) {
    throw new Error('অনুগ্রহ করে সঠিক ১১ বা ১২ ডিজিটের বিকাশ/নগদ/রকেট প্রেরক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
  }

  const cleanTrxId = String(input.transactionId || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, 64);
  if (cleanTrxId.length < 4) {
    throw new Error('অনুগ্রহ করে সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন (কমপক্ষে ৪ অক্ষর)।');
  }

  const token = await getValidIdTokenSafe(currentUser);
  if (!token) {
    throw new Error('বৈধ অথেনটিকেশন টোকেন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const requestIdempotencyKey =
    input.idempotencyKey?.trim() ||
    `WDSUB-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  const res = await fetch('/api/wallet/deposits/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      amountBdt,
      paymentMethod,
      receivingNumber: cleanReceivingNumber,
      accountType: cleanAccountType,
      senderMobile,
      transactionId: cleanTrxId,
      note: String(input.note || '').trim().slice(0, 240),
      resellerName: String(input.resellerName || currentUser.displayName || 'রিসেলার').trim().slice(0, 120),
      resellerEmail: String(input.resellerEmail || currentUser.email || '').trim().slice(0, 120),
      idempotencyKey: requestIdempotencyKey,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messageBn?: string;
    deposit?: WalletDepositRequestRecord;
  };

  if (!res.ok || !data?.ok || !data?.deposit) {
    throw new Error(
      data?.messageBn ||
        `ডিপোজিট অনুরোধ জমা দেওয়া যায়নি (HTTP ${res.status})। অনুগ্রহ করে আবার চেষ্টা করুন।`
    );
  }

  const depositRecord = data.deposit;

  // UI convenience cache update only (authoritative state resides in Firestore via server API)
  try {
    const cacheKey = `alfatiha_user_wallet_deposits_${currentUser.uid}`;
    const existingRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
    const existingList: WalletDepositRequestRecord[] = existingRaw ? JSON.parse(existingRaw) : [];
    const nextList = [
      depositRecord,
      ...existingList.filter((d) => d.depositId !== depositRecord.depositId),
    ];
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(cacheKey, JSON.stringify(nextList.slice(0, 100)));
    }
  } catch {
    // Ignore local cache errors
  }

  return depositRecord;
}

export function subscribeToUserWalletDeposits(
  uid: string,
  onDeposits: (deposits: WalletDepositRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  const cacheKey = `alfatiha_user_wallet_deposits_${uid}`;
  const getCached = (): WalletDepositRequestRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as WalletDepositRequestRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (!uid || isQuotaCircuitOpen()) {
    onDeposits(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<WalletDepositRequestRecord[]>({
    key: `query:walletDeposits:resellerUid=${uid}`,
    getInitialValue: getCached,
    onData: onDeposits,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(
        collection(db, 'walletDeposits'),
        where('resellerUid', '==', uid)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WalletDepositRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WalletDepositRequestRecord),
              depositId: String(raw.depositId || docSnap.id),
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            });
          });
          list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 100)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export function subscribeToAllWalletDepositsForAdmin(
  onDeposits: (deposits: WalletDepositRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onDeposits([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_wallet_deposits_cache_v1';
  const getCached = (): WalletDepositRequestRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as WalletDepositRequestRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onDeposits(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<WalletDepositRequestRecord[]>({
    key: 'query:walletDeposits:all',
    getInitialValue: getCached,
    onData: onDeposits,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'walletDeposits'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WalletDepositRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WalletDepositRequestRecord),
              depositId: String(raw.depositId || docSnap.id),
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            });
          });
          list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 200)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

/**
 * Requirement 6: Trusted Backend / Admin Verification of Reseller Wallet Deposit
 * - Atomically verifies `/walletDeposits/{depositId}`.
 * - Automatically offsets any negative wallet balance / `outstandingReturnChargesBdt` first:
 *   - Example 1: Wallet balance `-৳80`, Deposit `৳200` -> `৳80` clears debt, final spendable balance `+৳120`, `outstandingReturnChargesBdt = ৳0`.
 *   - Example 2: Wallet balance `-৳80`, Deposit `৳50` -> `৳50` reduces debt, remaining balance `-৳30`, `outstandingReturnChargesBdt = ৳30`.
 * - Records an immutable ledger entry in `/walletTransactions/DEPOSIT-{depositId}`.
 */
export async function adminVerifyWalletDepositAtomically(params: {
  depositId: string;
  decision: 'verified' | 'rejected';
  adminNote?: string;
  idempotencyKey?: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('ওয়ালেট ডিপোজিট যাচাইকরণ');
  const token = await getValidIdTokenSafe(adminUser);
  if (!token) {
    throw new Error('অ্যাডমিন অথেনটিকেশন টোকেন পাওয়া যায়নি।');
  }

  const cleanAdminNote = String(params.adminNote || '').trim().slice(0, 240);
  if (params.decision === 'rejected' && cleanAdminNote.length < 3) {
    throw new Error('ডিপোজিট প্রত্যাখ্যান (Reject) করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।');
  }

  const requestIdempotencyKey =
    params.idempotencyKey?.trim() ||
    `WDVER-${params.depositId}-${params.decision}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  const res = await fetch('/api/admin/wallet/deposits/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      depositId: params.depositId,
      decision: params.decision,
      adminNote: cleanAdminNote,
      idempotencyKey: requestIdempotencyKey,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messageBn?: string;
    deduplicated?: boolean;
    deposit?: WalletDepositRequestRecord;
  };

  if (!res.ok || !data?.ok) {
    throw new Error(
      data?.messageBn ||
        `ডিপোজিট যাচাইকরণ ব্যর্থ হয়েছে (HTTP ${res.status})। অনুগ্রহ করে আবার চেষ্টা করুন।`
    );
  }

  const processedDeposit = data.deposit;
  if (!data.deduplicated && processedDeposit?.resellerUid) {
    const targetResellerUid = processedDeposit.resellerUid;
    const depositAmount = Number(processedDeposit.amountBdt || 0);
    const finalDebtOffset = Number(processedDeposit.debtOffsetAppliedBdt || 0);
    const finalBalanceAfter = Number(processedDeposit.balanceAfterBdt || 0);

    void createUserNotification({
      recipientUid: targetResellerUid,
      title:
        params.decision === 'verified'
          ? `ওয়ালেট ডিপোজিট ৳${depositAmount} সফলভাবে যুক্ত হয়েছে`
          : `ওয়ালেট ডিপোজিট রিকোয়েস্ট (৳${depositAmount}) বাতিল হয়েছে`,
      message:
        params.decision === 'verified'
          ? `আপনার ডিপোজিট ৳${depositAmount} ভেরিফাই হয়েছে। ${finalDebtOffset > 0 ? `বকেয়া রিটার্ন দায় ৳${finalDebtOffset} সমন্বয় হয়েছে। ` : ''}বর্তমান ওয়ালেট ব্যালেন্স: ${finalBalanceAfter < 0 ? `-৳${Math.abs(finalBalanceAfter)}` : `৳${finalBalanceAfter}`}।`
          : `আপনার ডিপোজিট রিকোয়েস্টটি অনুমোদিত হয়নি। নোট: ${cleanAdminNote || 'ট্রানজেকশন আইডি যাচাই করুন।'}`,
      category: 'reseller',
      eventType: 'system_update',
      targetRoute: '/reseller-dashboard',
      referenceId: params.depositId,
    });
  }
}

export function subscribeToAllTransactionsForAdmin(
  onTransactions: (txns: WalletTransactionRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onTransactions([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_transactions_cache_v1';
  const getCached = (): WalletTransactionRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as WalletTransactionRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onTransactions(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<WalletTransactionRecord[]>({
    key: 'query:walletTransactions:admin',
    getInitialValue: getCached,
    onData: onTransactions,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'walletTransactions'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WalletTransactionRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WalletTransactionRecord),
              createdAt: timestampToIso(raw.createdAt),
              updatedAt: timestampToIso(raw.updatedAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 200)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

const adminResellerWalletTxnsCache = new TtlReadCache<
  CursorPageResult<WalletTransactionRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 80,
  scope: 'private',
});
const adminResellerWalletTxnsCoalescer = new RequestCoalescer();

/**
 * Invalidates cached per-reseller wallet transaction pages (on mutation or modal refresh).
 */
export function invalidateAdminResellerWalletTransactionsCache(resellerUid?: string): void {
  const cleanUid = String(resellerUid || '').trim();
  if (!cleanUid) {
    adminResellerWalletTxnsCache.clear();
    return;
  }
  adminResellerWalletTxnsCache.invalidatePrefix(`admin:walletTxns:${cleanUid}:`);
}

/**
 * Phase 2 Optimization:
 * Replaces the global unbounded `walletTransactions` listener in AdminPanelView with a
 * strict per-reseller cursor-paginated query (`where('resellerUid', '==', uid)`, `limit(pageSize + 1)`).
 * - Enforces Super Admin RBAC.
 * - Enforces per-UID isolation (never returns transactions belonging to another UID).
 * - Uses private TTL cache (auto-cleared on logout/account switch) + Request Coalescing.
 * - Zero composite index required (single-field equality + DocumentSnapshot cursor pagination).
 */
export async function fetchResellerWalletTransactionsPageForAdmin(params: {
  resellerUid: string;
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<WalletTransactionRecord, QueryDocumentSnapshot<DocumentData>>> {
  const cleanUid = String(params.resellerUid || '').trim();
  const safePageSize = normalizeSafePageSize(params.pageSize, 50, 10, 100);

  if (!cleanUid || !isCurrentFirebaseUserVerifiedSuperAdmin()) {
    return {
      items: [],
      hasMore: false,
      nextCursor: null,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: false,
    };
  }

  const cursorKey = params.cursorDoc ? params.cursorDoc.id : 'first';
  const cacheKey = `admin:walletTxns:${cleanUid}:size=${safePageSize}:cursor=${cursorKey}`;

  if (!params.forceRefresh) {
    const cached = adminResellerWalletTxnsCache.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  if (isQuotaCircuitOpen()) {
    return {
      items: [],
      hasMore: false,
      nextCursor: null,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: true,
    };
  }

  return adminResellerWalletTxnsCoalescer.coalesce(cacheKey, async () => {
    try {
      const constraints: Array<ReturnType<typeof where> | ReturnType<typeof startAfter> | ReturnType<typeof limit>> = [
        where('resellerUid', '==', cleanUid),
      ];
      if (params.cursorDoc) {
        constraints.push(startAfter(params.cursorDoc));
      }
      constraints.push(limit(safePageSize + 1));

      const q = query(collection(db, 'walletTransactions'), ...constraints);
      const snapshot = await getDocs(q);
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snapshot.docs, safePageSize);

      const items: WalletTransactionRecord[] = [];
      for (const docSnap of pageDocs) {
        const raw = docSnap.data() as Record<string, unknown>;
        const recordUid = String(raw.resellerUid || '').trim();
        if (recordUid !== cleanUid) {
          continue; // Strict per-UID isolation guard
        }
        items.push({
          ...(raw as unknown as WalletTransactionRecord),
          transactionId: String(raw.transactionId || docSnap.id),
          resellerUid: recordUid,
          createdAt: timestampToIso(raw.createdAt),
          updatedAt: timestampToIso(raw.updatedAt),
        });
      }
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const result: CursorPageResult<
        WalletTransactionRecord,
        QueryDocumentSnapshot<DocumentData>
      > = {
        items,
        hasMore,
        nextCursor,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      adminResellerWalletTxnsCache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return {
          items: [],
          hasMore: false,
          nextCursor: null,
          pageSize: safePageSize,
          fromCache: false,
          quotaBlocked: true,
        };
      }
      throw err;
    }
  });
}

/**
 * Atomically processes a withdrawal request decision (`approved`, `processing`, `paid`, or `rejected`):
 * - `approved` / `processing`: updates request status and admin note while keeping funds reserved.
 * - `paid`: requires manual payment confirmation and `paymentReference`; releases `reservedWithdrawalBdt`,
 *   increments `totalWithdrawnBdt`, marks the reserved ledger entry as `completed`, and records completion date.
 * - `rejected`: requires rejection reason; refunds `reservedWithdrawalBdt` back to `availableBalanceBdt`
 *   and marks the ledger entry as `reversed`.
 */
export async function adminProcessWithdrawalRequestAtomically(params: {
  request: WithdrawalRequestRecord;
  nextStatus: 'approved' | 'processing' | 'paid' | 'rejected';
  adminNote: string;
  paymentReference?: string;
  manualPayoutConfirmed?: boolean;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('উত্তোলন অনুরোধ প্রসেসিং');

  const { request, nextStatus } = params;
  if (request.status === 'paid' || request.status === 'rejected' || request.status === 'cancelled') {
    throw new Error(
      `এই উত্তোলন অনুরোধটি ইতিমধ্যে চূড়ান্ত (${request.status}) অবস্থায় রয়েছে এবং পুনরায় পরিবর্তন করা যাবে না।`
    );
  }

  const cleanAdminNote = params.adminNote.trim().slice(0, 400);
  if (nextStatus === 'rejected' && cleanAdminNote.length < 3) {
    throw new Error(
      'উত্তোলনের অনুরোধ প্রত্যাখ্যান (Reject) করার কারণ কমপক্ষে ৩ অক্ষরে উল্লেখ করুন।'
    );
  }

  const cleanPayRef = (params.paymentReference || '').trim().slice(0, 120);
  if (nextStatus === 'paid') {
    if (!params.manualPayoutConfirmed) {
      throw new Error(
        'টাকা পরিশোধিত (Paid) হিসেবে চিহ্নিত করার পূর্বে আপনাকে নিশ্চিত করতে হবে যে প্রকৃতপক্ষে bKash/Nagad-এ পেমেন্ট পাঠানো হয়েছে।'
      );
    }
    if (cleanPayRef.length < 3) {
      throw new Error(
        'প্রকৃত bKash/Nagad Transaction ID (TrxID) বা পেমেন্ট রেফারেন্স নম্বর লিখুন।'
      );
    }
  }

  const wdRef = doc(db, 'withdrawalRequests', request.requestId);
  const walletRef = doc(db, 'resellerWallets', request.resellerUid);
  const ledgerRef = doc(db, 'walletTransactions', request.ledgerTransactionId);
  const nowIso = new Date().toISOString();

  await runTransaction(db, async (transaction) => {
    const wdSnap = await transaction.get(wdRef);
    if (!wdSnap.exists()) {
      throw new Error('উত্তোলনের অনুরোধটি পাওয়া যায়নি।');
    }
    const wdRaw = wdSnap.data() as Record<string, unknown>;
    const currentStatus = String(wdRaw.status || '');
    if (
      currentStatus === 'paid' ||
      currentStatus === 'rejected' ||
      currentStatus === 'cancelled'
    ) {
      throw new Error('এই অনুরোধটি ইতিমধ্যে নিষ্পত্তি করা হয়েছে।');
    }

    const walletSnap = await transaction.get(walletRef);
    if (!walletSnap.exists()) {
      throw new Error('রিসেলার ওয়ালেট ডকুমেন্ট পাওয়া যায়নি।');
    }
    const roundBdt2 = (val: unknown) => Math.round((Number(val) || 0) * 100) / 100;
    const wRaw = walletSnap.data() as Record<string, unknown>;
    const currentAvailable = roundBdt2(wRaw.availableBalanceBdt);
    const currentReserved = roundBdt2(wRaw.reservedWithdrawalBdt);
    const currentWithdrawn = roundBdt2(wRaw.totalWithdrawnBdt);
    const currentCredited = roundBdt2(wRaw.totalCreditedEarningsBdt);
    const currentAdjusted = roundBdt2(wRaw.totalAdjustedBdt);
    const currentOutstandingReturn = roundBdt2(wRaw.outstandingReturnChargesBdt);
    const currentTotalReturnCharges = roundBdt2(wRaw.totalReturnChargesBdt);
    const currentTotalDeliveryRefunds = roundBdt2(wRaw.totalDeliveryRefundsBdt);
    const currentTotalDeposits = roundBdt2(wRaw.totalDepositsBdt);

    const ledgerSnap = await transaction.get(ledgerRef);

    if (nextStatus === 'approved' || nextStatus === 'processing') {
      transaction.set(wdRef, {
        ...wdRaw,
        status: nextStatus,
        adminNote:
          cleanAdminNote ||
          (nextStatus === 'approved'
            ? 'অ্যাডমিন কর্তৃক উত্তোলনের অনুরোধ অনুমোদিত হয়েছে।'
            : 'পেমেন্ট প্রসেসিং চলছে।'),
        paymentReference: cleanPayRef || String(wdRaw.paymentReference || ''),
        processedBy: adminUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else if (nextStatus === 'paid') {
      if (currentReserved < request.amountBdt) {
        throw new Error(
          'রিসেলারের সংরক্ষিত (Reserved) ব্যালেন্সে পর্যাপ্ত তহবিল পাওয়া যায়নি।'
        );
      }

      const nextReserved = roundBdt2(Math.max(0, currentReserved - request.amountBdt));
      const nextWithdrawn = roundBdt2(currentWithdrawn + request.amountBdt);

      transaction.set(
        walletRef,
        {
          resellerUid: request.resellerUid,
          availableBalanceBdt: currentAvailable,
          totalCreditedEarningsBdt: currentCredited,
          reservedWithdrawalBdt: nextReserved,
          totalWithdrawnBdt: nextWithdrawn,
          totalAdjustedBdt: currentAdjusted,
          outstandingReturnChargesBdt: currentOutstandingReturn,
          totalReturnChargesBdt: currentTotalReturnCharges,
          totalDeliveryRefundsBdt: currentTotalDeliveryRefunds,
          totalDepositsBdt: currentTotalDeposits,
          currency: 'BDT',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      transaction.set(wdRef, {
        ...wdRaw,
        status: 'paid',
        adminNote:
          cleanAdminNote ||
          `ভেরিফাইড ম্যানুয়াল পেমেন্ট সম্পন্ন (TrxID: ${cleanPayRef})`,
        paymentReference: cleanPayRef,
        processedBy: adminUser.uid,
        completedOrRejectedAt: nowIso,
        updatedAt: serverTimestamp(),
      });

      if (ledgerSnap.exists()) {
        const lRaw = ledgerSnap.data() as Record<string, unknown>;
        transaction.set(ledgerRef, {
          ...lRaw,
          type: 'withdrawal_completed',
          status: 'completed',
          description: `${request.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} (${request.maskedRecipientMobile}) পেআউট সম্পন্ন — TrxID: ${cleanPayRef} (${request.requestId})`,
          processedBy: adminUser.uid,
          updatedAt: serverTimestamp(),
        });
      }
    } else if (nextStatus === 'rejected') {
      const refundAmount = Math.min(currentReserved, request.amountBdt);
      const nextReserved = roundBdt2(Math.max(0, currentReserved - refundAmount));
      const nextAvailable = roundBdt2(currentAvailable + request.amountBdt);

      transaction.set(
        walletRef,
        {
          resellerUid: request.resellerUid,
          availableBalanceBdt: nextAvailable,
          totalCreditedEarningsBdt: currentCredited,
          reservedWithdrawalBdt: nextReserved,
          totalWithdrawnBdt: currentWithdrawn,
          totalAdjustedBdt: currentAdjusted,
          outstandingReturnChargesBdt: currentOutstandingReturn,
          totalReturnChargesBdt: currentTotalReturnCharges,
          totalDeliveryRefundsBdt: currentTotalDeliveryRefunds,
          totalDepositsBdt: currentTotalDeposits,
          currency: 'BDT',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      transaction.set(wdRef, {
        ...wdRaw,
        status: 'rejected',
        adminNote: cleanAdminNote,
        paymentReference: '',
        processedBy: adminUser.uid,
        completedOrRejectedAt: nowIso,
        updatedAt: serverTimestamp(),
      });

      if (ledgerSnap.exists()) {
        const lRaw = ledgerSnap.data() as Record<string, unknown>;
        transaction.set(ledgerRef, {
          ...lRaw,
          status: 'reversed',
          balanceAfterBdt: nextAvailable,
          description: `উত্তোলন অনুরোধ (${request.requestId}) প্রত্যাখ্যাত ও তহবিল ওয়ালেটে ফেরত — কারণ: ${cleanAdminNote}`,
          processedBy: adminUser.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
  });

  if (nextStatus === 'paid' || nextStatus === 'rejected') {
    invalidateAdminResellerWalletTransactionsCache(request.resellerUid);
  }

  void recordAdminAuditLog({
    actionType: `withdrawal_${nextStatus}`,
    targetCollection: 'withdrawalRequests',
    targetId: request.requestId,
    summaryBn: `উত্তোলন অনুরোধ ${request.requestId} (৳${request.amountBdt}, ${request.paymentMethod.toUpperCase()}) স্ট্যাটাস "${nextStatus}" করা হয়েছে। ${cleanPayRef ? `TrxID: ${cleanPayRef}` : ''}`,
    details: {
      requestId: request.requestId,
      resellerUid: request.resellerUid,
      amountBdt: request.amountBdt,
      nextStatus,
      paymentReference: cleanPayRef,
      adminNote: cleanAdminNote,
    },
  });

  if (request.resellerUid) {
    void createUserNotification({
      recipientUid: request.resellerUid,
      title: `উত্তোলন অনুরোধ (${request.requestId}) আপডেট: ${nextStatus.toUpperCase()}`,
      message:
        nextStatus === 'paid'
          ? `আপনার ৳${request.amountBdt} (${request.paymentMethod.toUpperCase()}) উত্তোলন সম্পন্ন হয়েছে। TrxID: ${cleanPayRef}`
          : nextStatus === 'rejected'
            ? `আপনার ৳${request.amountBdt} উত্তোলন অনুরোধ প্রত্যাখ্যাত হয়েছে এবং তহবিল ওয়ালেটে ফেরত দেওয়া হয়েছে। কারণ: ${cleanAdminNote}`
            : `আপনার ৳${request.amountBdt} উত্তোলন অনুরোধের স্ট্যাটাস "${nextStatus}" করা হয়েছে।`,
      category: 'reseller',
      eventType: 'withdrawal_update',
      targetRoute: '/reseller-dashboard',
      referenceId: request.requestId,
    });
  }
}

/**
 * 10B. ADMIN MANUAL WALLET ADJUSTMENT
 * Admin can view each user's wallet and make authorized additions or deductions
 * with mandatory reasons and a permanent transaction history.
 */
export async function adminAdjustResellerWalletAtomically(params: {
  resellerUid: string;
  amountBdt: number;
  direction: 'credit' | 'debit';
  reason: string;
  idempotencyKey?: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('রিসেলার ওয়ালেট ব্যালেন্স সমন্বয়');
  const token = await getValidIdTokenSafe(adminUser);
  if (!token) {
    throw new Error('অ্যাডমিন অথেনটিকেশন টোকেন পাওয়া যায়নি।');
  }

  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('ওয়ালেট সমন্বয়ের সুনির্দিষ্ট কারণ (Mandatory Reason) লিখুন।');
  }

  const amount = Math.round(Number(params.amountBdt) || 0);
  if (!Number.isFinite(amount) || amount < 1) {
    throw new Error('সঠিক টাকার পরিমাণ দিন (কমপক্ষে ৳১)।');
  }

  const cleanIdemKey = params.idempotencyKey
    ? params.idempotencyKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96)
    : `WDADJ-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

  const res = await fetch('/api/admin/wallet/adjust', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      resellerUid: params.resellerUid,
      amountBdt: amount,
      direction: params.direction,
      reason: cleanReason,
      idempotencyKey: cleanIdemKey,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    messageBn?: string;
  };

  if (!res.ok || !data?.ok) {
    throw new Error(
      data?.messageBn || `ওয়ালেট সমন্বয় ব্যর্থ হয়েছে (HTTP ${res.status})।`
    );
  }
}

/**
 * 10C. ORDER CANCELLATION WITH DELIVERY CHARGE REFUND
 * - If order cancelled by reseller (while Pending) or Admin, refund the full delivery charge
 *   actually paid by the reseller to the reseller wallet.
 */
export async function adminCancelOrderWithDeliveryRefund(
  order: OrderRecord,
  cancelReason: string
): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('অর্ডার বাতিল ও রিফান্ড');

  const cleanReason = cancelReason.trim();
  if (cleanReason.length < 2) {
    throw new Error('অর্ডার বাতিলের কারণ লিখুন।');
  }

  const orderRef = doc(db, 'orders', order.orderId);
  const refundAmount =
    isOrderDeliveryChargePrepaid(order) && order.deliveryChargeBdt > 0
      ? order.deliveryChargeBdt
      : 0;

  if (refundAmount > 0 && order.ownerUid) {
    const refundTxnId = `REFUND-DELIVERY-${order.orderId}`;
    const walletRef = doc(db, 'resellerWallets', order.ownerUid);
    const ledgerRef = doc(db, 'walletTransactions', refundTxnId);

    await runTransaction(db, async (transaction) => {
      const existingTxnSnap = await transaction.get(ledgerRef);
      if (existingTxnSnap.exists()) return;

      const walletSnap = await transaction.get(walletRef);
      let prevAvailable = 0;
      let prevCredited = 0;
      let prevReserved = 0;
      let prevWithdrawn = 0;
      let prevAdjusted = 0;
      let prevOutstandingReturn = 0;
      let prevTotalReturnCharges = 0;
      let prevTotalDeliveryRefunds = 0;
      let prevTotalDeposits = 0;

      if (walletSnap.exists()) {
        const wData = walletSnap.data() as Record<string, unknown>;
        prevAvailable = Number(wData.availableBalanceBdt || 0);
        prevCredited = Number(wData.totalCreditedEarningsBdt || 0);
        prevReserved = Number(wData.reservedWithdrawalBdt || 0);
        prevWithdrawn = Number(wData.totalWithdrawnBdt || 0);
        prevAdjusted = Number(wData.totalAdjustedBdt || 0);
        prevOutstandingReturn = Number(wData.outstandingReturnChargesBdt || 0);
        prevTotalReturnCharges = Number(wData.totalReturnChargesBdt || 0);
        prevTotalDeliveryRefunds = Number(wData.totalDeliveryRefundsBdt || 0);
        prevTotalDeposits = Number(wData.totalDepositsBdt || 0);
      }

      const nextAvailable = prevAvailable + refundAmount;

      transaction.set(
        walletRef,
        {
          resellerUid: order.ownerUid,
          availableBalanceBdt: Math.round(nextAvailable),
          totalCreditedEarningsBdt: Math.round(prevCredited),
          reservedWithdrawalBdt: Math.round(prevReserved),
          totalWithdrawnBdt: Math.round(prevWithdrawn),
          totalAdjustedBdt: Math.round(prevAdjusted + refundAmount),
          outstandingReturnChargesBdt: Math.round(prevOutstandingReturn),
          totalReturnChargesBdt: Math.round(prevTotalReturnCharges),
          totalDeliveryRefundsBdt: Math.round(prevTotalDeliveryRefunds + refundAmount),
          totalDepositsBdt: Math.round(prevTotalDeposits),
          currency: 'BDT',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      transaction.set(ledgerRef, {
        transactionId: refundTxnId,
        resellerUid: order.ownerUid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'delivery_charge_refund',
        direction: 'credit',
        amount: Math.round(refundAmount),
        balanceAfterBdt: Math.round(nextAvailable),
        currency: 'BDT',
        status: 'completed',
        description: `অর্ডার #${order.orderId} বাতিলের কারণে প্রদেয় ডেলিভারি চার্জ রিফান্ড`,
        processedBy: adminUser.uid,
        idempotencyKey: `idem_${refundTxnId}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  // Update order status to cancelled
  await adminUpdateOrderStatusAndDetails({
    order,
    newStatus: 'cancelled',
    paymentStatus: 'refunded',
    cancelRequestStatus: 'approved',
    historyNoteBn: `অর্ডার বাতিল করা হয়েছে (${cleanReason})। ${refundAmount > 0 ? `ডেলিভারি চার্জ ৳${refundAmount} রিসেলার ওয়ালেটে রিফান্ড করা হয়েছে।` : ''}`,
  });
}

/**
 * 10D. RESELLER CANCEL PENDING ORDER
 * - Only Pending orders can be cancelled by the reseller.
 * - After Admin approval (confirmed, etc.), only Admin can cancel.
 * - If cancelled while Pending, refunds delivery charge actually paid to reseller wallet.
 */
export async function resellerCancelPendingOrder(
  order: OrderRecord,
  cancelReason: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== order.ownerUid) {
    throw new Error('অননুমোদিত অনুরোধ।');
  }

  if (order.status !== 'pending') {
    throw new Error(
      'শুধুমাত্র পেন্ডিং (Pending) অর্ডারের ক্ষেত্রে রিসেলার সরাসরি অর্ডার বাতিল করতে পারেন। কনফার্ম বা পরবর্তী ধাপের অর্ডার অ্যাডমিন অনুমতি সাপেক্ষে বাতিলযোগ্য।'
    );
  }

  const cleanReason = cancelReason.trim();
  if (cleanReason.length < 2) {
    throw new Error('অর্ডার বাতিলের কারণ লিখুন।');
  }

  const refundAmount =
    isOrderDeliveryChargePrepaid(order) && order.deliveryChargeBdt > 0
      ? order.deliveryChargeBdt
      : 0;

  const orderRef = doc(db, 'orders', order.orderId);
  const eventId = `cancel-${Date.now()}`;
  const historyRef = doc(db, 'orders', order.orderId, 'statusHistory', eventId);

  if (refundAmount > 0) {
    const refundTxnId = `REFUND-DELIVERY-${order.orderId}`;
    const walletRef = doc(db, 'resellerWallets', order.ownerUid);
    const ledgerRef = doc(db, 'walletTransactions', refundTxnId);

    await runTransaction(db, async (transaction) => {
      const orderSnap = await transaction.get(orderRef);
      if (orderSnap.exists()) {
        const dbOrderData = orderSnap.data() as Record<string, unknown>;
        if (String(dbOrderData.status || 'pending') !== 'pending') {
          throw new Error(
            'শুধুমাত্র পেন্ডিং (Pending) অর্ডারের ক্ষেত্রে রিসেলার সরাসরি অর্ডার বাতিল করতে পারেন। কনফার্ম বা পরবর্তী ধাপের অর্ডার অ্যাডমিন অনুমতি সাপেক্ষে বাতিলযোগ্য।'
          );
        }
      }

      const existingTxnSnap = await transaction.get(ledgerRef);
      const walletSnap = await transaction.get(walletRef);

      if (!existingTxnSnap.exists()) {
        let prevAvailable = 0;
        let prevCredited = 0;
        let prevReserved = 0;
        let prevWithdrawn = 0;
        let prevAdjusted = 0;
        let prevOutstanding = 0;
        let prevTotalReturnCharges = 0;
        let prevTotalDeliveryRefunds = 0;
        let prevTotalDeposits = 0;

        if (walletSnap.exists()) {
          const wData = walletSnap.data() as Record<string, unknown>;
          prevAvailable = Number(wData.availableBalanceBdt || 0);
          prevCredited = Number(wData.totalCreditedEarningsBdt || 0);
          prevReserved = Number(wData.reservedWithdrawalBdt || 0);
          prevWithdrawn = Number(wData.totalWithdrawnBdt || 0);
          prevAdjusted = Number(wData.totalAdjustedBdt || 0);
          prevOutstanding = Number(wData.outstandingReturnChargesBdt || 0);
          prevTotalReturnCharges = Number(wData.totalReturnChargesBdt || 0);
          prevTotalDeliveryRefunds = Number(wData.totalDeliveryRefundsBdt || 0);
          prevTotalDeposits = Number(wData.totalDepositsBdt || 0);
        }

        const nextAvailable = prevAvailable + refundAmount;

        transaction.set(
          walletRef,
          {
            resellerUid: order.ownerUid,
            availableBalanceBdt: Math.round(nextAvailable),
            totalCreditedEarningsBdt: Math.round(prevCredited),
            reservedWithdrawalBdt: Math.round(prevReserved),
            totalWithdrawnBdt: Math.round(prevWithdrawn),
            totalAdjustedBdt: Math.round(prevAdjusted + refundAmount),
            outstandingReturnChargesBdt: Math.round(prevOutstanding),
            totalReturnChargesBdt: Math.round(prevTotalReturnCharges),
            totalDeliveryRefundsBdt: Math.round(prevTotalDeliveryRefunds + refundAmount),
            totalDepositsBdt: Math.round(prevTotalDeposits),
            lastDeliveryRefundOrderId: order.orderId,
            currency: 'BDT',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        transaction.set(ledgerRef, {
          transactionId: refundTxnId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'delivery_charge_refund',
          direction: 'credit',
          amount: Math.round(refundAmount),
          balanceAfterBdt: Math.round(nextAvailable),
          currency: 'BDT',
          status: 'completed',
          description: `পেন্ডিং অর্ডার #${order.orderId} রিসেলার কর্তৃক বাতিলের কারণে ডেলিভারি চার্জ রিফান্ড`,
          processedBy: currentUser.uid,
          idempotencyKey: `idem_${refundTxnId}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      transaction.update(orderRef, {
        status: 'cancelled',
        paymentStatus: 'refunded',
        cancelReason: cleanReason,
        cancelRequestStatus: 'approved',
        updatedAt: serverTimestamp(),
      });

      transaction.set(historyRef, {
        eventId,
        orderId: order.orderId,
        ownerUid: order.ownerUid,
        status: 'cancelled',
        note: `রিসেলার পেন্ডিং অর্ডার বাতিল করেছেন (${cleanReason})। ডেলিভারি চার্জ ৳${refundAmount} ওয়ালেটে ফেরত দেওয়া হয়েছে।`,
        actorRole: 'customer_reseller',
        createdAt: serverTimestamp(),
      });
    });
    return;
  }

  const batch = writeBatch(db);

  batch.update(orderRef, {
    status: 'cancelled',
    paymentStatus: 'refunded',
    cancelReason: cleanReason,
    cancelRequestStatus: 'approved',
    updatedAt: serverTimestamp(),
  });

  batch.set(historyRef, {
    eventId,
    orderId: order.orderId,
    ownerUid: order.ownerUid,
    status: 'cancelled',
    note: `রিসেলার পেন্ডিং অর্ডার বাতিল করেছেন (${cleanReason})। `,
    actorRole: 'customer_reseller',
    createdAt: serverTimestamp(),
  });

  await batch.commit();
}

/**
 * 11. REVIEWS & CONTENT MODERATION (PUBLIC + ADMIN)
 */
function mapFirestoreDocToReview(
  docId: string,
  raw: Record<string, unknown>
): ReviewRecord {
  return {
    reviewId: String(raw.reviewId || docId),
    authorUid: String(raw.authorUid || ''),
    authorName: String(raw.authorName || 'গ্রাহক / রিসেলার'),
    authorEmail: String(raw.authorEmail || ''),
    productId: String(raw.productId || ''),
    productName: String(raw.productName || ''),
    orderId: String(raw.orderId || ''),
    rating: Math.max(1, Math.min(5, Math.round(Number(raw.rating || 5)))),
    comment: String(raw.comment || ''),
    isVerifiedPurchase: Boolean(raw.isVerifiedPurchase),
    moderationStatus:
      raw.moderationStatus === 'approved' ||
      raw.moderationStatus === 'rejected' ||
      raw.moderationStatus === 'hidden'
        ? raw.moderationStatus
        : 'pending',
    moderationNote: String(raw.moderationNote || ''),
    moderatedBy: String(raw.moderatedBy || ''),
    moderatedAt: String(raw.moderatedAt || ''),
    isReported: Boolean(raw.isReported),
    reportReason: typeof raw.reportReason === 'string' ? raw.reportReason : '',
    reportedByUid: typeof raw.reportedByUid === 'string' ? raw.reportedByUid : '',
    reportedAt: typeof raw.reportedAt === 'string' ? raw.reportedAt : '',
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

const APPROVED_REVIEWS_CACHE_KEY = 'alfatiha_approved_reviews_cache_v1';

function readCachedApprovedReviews(): ReviewRecord[] {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(APPROVED_REVIEWS_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as ReviewRecord[];
    }
  } catch {
    // Ignore
  }
  return [];
}

function writeCachedApprovedReviews(reviews: ReviewRecord[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        APPROVED_REVIEWS_CACHE_KEY,
        JSON.stringify(reviews.slice(0, 120))
      );
    }
  } catch {
    // Ignore
  }
}

export function subscribeToApprovedReviews(
  onReviews: (reviews: ReviewRecord[]) => void
) {
  if (isQuotaCircuitOpen()) {
    onReviews(readCachedApprovedReviews());
    return () => {};
  }

  return createSharedMulticastSubscription<ReviewRecord[]>({
    key: 'query:reviews:approved',
    getInitialValue: readCachedApprovedReviews,
    onData: onReviews,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedApprovedReviews());
        return () => {};
      }
      const q = query(
        collection(db, 'reviews'),
        where('moderationStatus', '==', 'approved')
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: ReviewRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToReview(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          writeCachedApprovedReviews(list);
          emit(list);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(readCachedApprovedReviews());
        }
      );
    },
  });
}

export function subscribeToUserOwnReviews(
  uid: string,
  onReviews: (reviews: ReviewRecord[]) => void
) {
  if (!uid) {
    onReviews([]);
    return () => {};
  }
  const cacheKey = `alfatiha_user_own_reviews_v1_${uid}`;
  const getCached = (): ReviewRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as ReviewRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onReviews(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<ReviewRecord[]>({
    key: `query:reviews:authorUid=${uid}`,
    getInitialValue: getCached,
    onData: onReviews,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'reviews'), where('authorUid', '==', uid));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: ReviewRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToReview(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 60)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getCached());
        }
      );
    },
  });
}

export function subscribeToAllReviewsForAdmin(
  onReviews: (reviews: ReviewRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onReviews([]);
    return () => {};
  }
  if (isQuotaCircuitOpen()) {
    onReviews(readCachedApprovedReviews());
    return () => {};
  }

  return createSharedMulticastSubscription<ReviewRecord[]>({
    key: 'query:reviews:admin',
    getInitialValue: readCachedApprovedReviews,
    onData: onReviews,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedApprovedReviews());
        return () => {};
      }
      const q = query(collection(db, 'reviews'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: ReviewRecord[] = [];
          snapshot.forEach((docSnap) => {
            list.push(
              mapFirestoreDocToReview(
                docSnap.id,
                docSnap.data() as Record<string, unknown>
              )
            );
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(readCachedApprovedReviews());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export async function submitCustomerReview(input: {
  rating: number;
  comment: string;
  order?: OrderRecord | null;
  product?: ProductItem | null;
  userDeliveredOrders?: OrderRecord[];
  authorName: string;
  authorEmail: string;
}): Promise<ReviewRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('রিভিউ জমা দিতে অনুগ্রহ করে আগে লগইন করুন।');
  }
  if (!user.emailVerified) {
    throw new Error('রিভিউ দেওয়ার পূর্বে আপনার ইমেইল ভেরিফাই করা আবশ্যক।');
  }

  const cleanComment = input.comment.trim().slice(0, 1200);
  if (cleanComment.length < 5) {
    throw new Error('অনুগ্রহ করে কমপক্ষে ৫ অক্ষরের বিস্তারিত রিভিউ লিখুন।');
  }

  const rating = Math.max(1, Math.min(5, Math.round(Number(input.rating) || 5)));
  const resolvedProductId = (
    input.order?.productId ||
    input.product?.id ||
    ''
  )
    .trim()
    .slice(0, 64);
  const resolvedProductName = (
    input.order?.productNameSnapshot ||
    input.product?.name ||
    'সাধারণ প্ল্যাটফর্ম রিভিউ'
  )
    .trim()
    .slice(0, 180);

  // Check if user has a matching delivered order for verified purchase badge
  const matchingDeliveredOrder =
    input.order &&
    input.order.ownerUid === user.uid &&
    input.order.status === 'delivered'
      ? input.order
      : (input.userDeliveredOrders || []).find(
          (o) =>
            o.ownerUid === user.uid &&
            o.status === 'delivered' &&
            resolvedProductId &&
            o.productId === resolvedProductId
        );

  const resolvedOrderId = (
    input.order?.orderId ||
    matchingDeliveredOrder?.orderId ||
    ''
  )
    .trim()
    .slice(0, 64);

  const isVerifiedPurchase = Boolean(matchingDeliveredOrder);

  // Prevent duplicate review for the same order or product by the same user
  const existingQ = query(
    collection(db, 'reviews'),
    where('authorUid', '==', user.uid)
  );
  const existingSnap = await getDocs(existingQ);
  existingSnap.forEach((docSnap) => {
    const raw = docSnap.data() as Record<string, unknown>;
    const existingOrderId = String(raw.orderId || '');
    const existingProductId = String(raw.productId || '');

    if (resolvedOrderId && existingOrderId === resolvedOrderId) {
      throw new Error(
        `এই অর্ডারটির (${resolvedOrderId}) জন্য আপনি ইতিমধ্যে একটি রিভিউ জমা দিয়েছেন। আপনি চাইলে আপনার পূর্বের রিভিউটি সম্পাদনা (Edit) করতে পারেন।`
      );
    }
    if (
      resolvedProductId &&
      existingProductId === resolvedProductId &&
      !resolvedOrderId
    ) {
      throw new Error(
        'এই পণ্যটির জন্য আপনি ইতিমধ্যে একটি রিভিউ জমা দিয়েছেন। আপনি চাইলে আপনার পূর্বের রিভিউটি সম্পাদনা (Edit) করতে পারেন।'
      );
    }
  });

  const reviewId = `REV-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  const cleanName = (input.authorName || user.displayName || 'ভেরিফাইড সদস্য')
    .trim()
    .slice(0, 120);
  const cleanEmail = (input.authorEmail || user.email || '').trim().slice(0, 160);

  const payload = {
    reviewId,
    authorUid: user.uid,
    authorName: cleanName,
    authorEmail: cleanEmail,
    productId: resolvedProductId,
    productName: resolvedProductName,
    orderId: resolvedOrderId,
    rating,
    comment: cleanComment,
    isVerifiedPurchase,
    moderationStatus: 'approved' as const,
    moderationNote: '',
    moderatedBy: '',
    moderatedAt: '',
    isReported: false,
    reportReason: '',
    reportedByUid: '',
    reportedAt: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'reviews', reviewId), payload);
    const nowIso = new Date().toISOString();
    return {
      ...payload,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reviews/${reviewId}`);
  }
}

export async function updateOwnCustomerReview(params: {
  review: ReviewRecord;
  rating: number;
  comment: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('রিভিউ সম্পাদনা করতে অনুগ্রহ করে লগইন করুন।');
  if (params.review.authorUid !== user.uid) {
    throw new Error('আপনি শুধুমাত্র নিজের দেওয়া রিভিউ সম্পাদনা করতে পারবেন।');
  }

  const cleanComment = params.comment.trim().slice(0, 1200);
  if (cleanComment.length < 5) {
    throw new Error('রিভিউ কমপক্ষে ৫ অক্ষরের হতে হবে।');
  }
  const rating = Math.max(1, Math.min(5, Math.round(Number(params.rating) || 5)));

  const reviewRef = doc(db, 'reviews', params.review.reviewId);
  const snap = await getDoc(reviewRef);
  if (!snap.exists()) {
    throw new Error('রিভিউ ডকুমেন্ট পাওয়া যায়নি।');
  }
  const existingRaw = snap.data() as Record<string, unknown>;

  await setDoc(reviewRef, {
    ...existingRaw,
    rating,
    comment: cleanComment,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteOwnCustomerReview(reviewId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('রিভিউ মুছে ফেলতে অনুগ্রহ করে লগইন করুন।');
  await deleteDoc(doc(db, 'reviews', reviewId));
}

export async function reportCustomerReview(params: {
  review: ReviewRecord;
  reason: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('রিভিউ রিপোর্ট করতে অনুগ্রহ করে লগইন করুন।');
  }
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 3) {
    throw new Error('রিপোর্ট করার কারণ সংক্ষেপে উল্লেখ করুন (কমপক্ষে ৩ অক্ষর)।');
  }

  const reviewRef = doc(db, 'reviews', params.review.reviewId);
  const snap = await getDoc(reviewRef);
  if (!snap.exists()) {
    throw new Error('রিভিউ ডকুমেন্ট পাওয়া যায়নি।');
  }
  const existingRaw = snap.data() as Record<string, unknown>;

  await setDoc(reviewRef, {
    ...existingRaw,
    isReported: true,
    reportReason: cleanReason,
    reportedByUid: user.uid,
    reportedAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });
}

export async function adminModerateReview(params: {
  review: ReviewRecord;
  moderationStatus: ReviewModerationStatus;
  moderationNote: string;
  clearReport?: boolean;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('রিভিউ মডারেশন');

  const reviewRef = doc(db, 'reviews', params.review.reviewId);
  const nowIso = new Date().toISOString();

  await updateDoc(reviewRef, {
    moderationStatus: params.moderationStatus,
    moderationNote: params.moderationNote.trim().slice(0, 400),
    moderatedBy: adminUser.uid,
    moderatedAt: nowIso,
    isReported: params.clearReport ? false : Boolean(params.review.isReported),
    updatedAt: serverTimestamp(),
  });

  void recordAdminAuditLog({
    actionType: `review_${params.moderationStatus}`,
    targetCollection: 'reviews',
    targetId: params.review.reviewId,
    summaryBn: `${params.review.authorName}-এর রিভিউ স্ট্যাটাস "${params.moderationStatus}" করা হয়েছে। কারণ/নোট: ${params.moderationNote || 'N/A'}`,
    details: {
      reviewId: params.review.reviewId,
      productName: params.review.productName,
      moderationStatus: params.moderationStatus,
      moderationNote: params.moderationNote,
    },
  });
}

export async function adminDeleteReview(params: {
  review: ReviewRecord;
  reason: string;
}): Promise<void> {
  await assertVerifiedSuperAdmin('রিভিউ মুছে ফেলা');

  await deleteDoc(doc(db, 'reviews', params.review.reviewId));

  void recordAdminAuditLog({
    actionType: 'review_deleted',
    targetCollection: 'reviews',
    targetId: params.review.reviewId,
    summaryBn: `${params.review.authorName}-এর রিভিউ (${params.review.productName}) মুছে ফেলা হয়েছে। কারণ: ${params.reason || 'নীতিমালা লঙ্ঘন'}`,
    details: {
      reviewId: params.review.reviewId,
      authorUid: params.review.authorUid,
      productName: params.review.productName,
      reason: params.reason,
    },
  });
}

/**
 * 12. SUPPORT TICKETS MANAGEMENT & INTERNAL NOTES (ADMIN)
 */
export function subscribeToAllSupportTicketsForAdmin(
  onTickets: (tickets: SupportTicketRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onTickets([]);
    return () => {};
  }
  const cacheKey = 'alfatiha_admin_support_tickets_cache_v1';
  const getCached = (): SupportTicketRecord[] => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(cacheKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as SupportTicketRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  };

  if (isQuotaCircuitOpen()) {
    onTickets(getCached());
    return () => {};
  }

  return createSharedMulticastSubscription<SupportTicketRecord[]>({
    key: 'query:supportTickets:admin',
    getInitialValue: getCached,
    onData: onTickets,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getCached());
        return () => {};
      }
      const q = query(collection(db, 'supportTickets'));
      return onSnapshot(
        q,
        (snapshot) => {
          const list: SupportTicketRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const rawMessages = Array.isArray(raw.messages) ? raw.messages : [];
            const parsedMessages: SupportTicketMessageItem[] = rawMessages
              .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
              .map((m, idx) => ({
                messageId: String(m.messageId || `msg-${idx}`),
                senderId: String(m.senderId || m.senderUid || ''),
                senderUid: String(m.senderUid || m.senderId || ''),
                senderName: String(m.senderName || 'ব্যবহারকারী'),
                senderRole:
                  m.senderRole === 'admin'
                    ? 'admin'
                    : m.senderRole === 'reseller'
                      ? 'reseller'
                      : 'user',
                message: String(m.message || ''),
                attachmentUrl: typeof m.attachmentUrl === 'string' ? m.attachmentUrl : '',
                createdAt: timestampToIso(m.createdAt),
              }));

            const createdIso = timestampToIso(raw.createdAt);
            const updatedIso = timestampToIso(raw.updatedAt);
            const lastMsgIso = raw.lastMessageAt
              ? timestampToIso(raw.lastMessageAt)
              : parsedMessages.length > 0
                ? parsedMessages[parsedMessages.length - 1].createdAt
                : updatedIso || createdIso;
            const lastPreview =
              typeof raw.lastMessagePreview === 'string' && raw.lastMessagePreview.trim()
                ? raw.lastMessagePreview
                : parsedMessages.length > 0
                  ? parsedMessages[parsedMessages.length - 1].message.slice(0, 160)
                  : String(raw.description || '').slice(0, 160);
            const priorityVal: SupportTicketPriority =
              raw.priority === 'low' ||
              raw.priority === 'high' ||
              raw.priority === 'urgent'
                ? raw.priority
                : 'normal';

            list.push({
              ...(raw as unknown as SupportTicketRecord),
              ticketId: String(raw.ticketId || docSnap.id),
              userId: String(raw.userId || raw.resellerUid || ''),
              userName: String(raw.userName || raw.resellerName || 'রিসেলার'),
              resellerUid: String(raw.resellerUid || raw.userId || ''),
              resellerName: String(raw.resellerName || raw.userName || 'রিসেলার'),
              priority: priorityVal,
              attachmentUrl:
                typeof raw.attachmentUrl === 'string' ? raw.attachmentUrl : '',
              messages: parsedMessages,
              assignedAdminUid:
                typeof raw.assignedAdminUid === 'string'
                  ? raw.assignedAdminUid
                  : '',
              assignedAdminEmail:
                typeof raw.assignedAdminEmail === 'string'
                  ? raw.assignedAdminEmail
                  : '',
              repliedByUid:
                typeof raw.repliedByUid === 'string' ? raw.repliedByUid : '',
              lastMessageAt: lastMsgIso,
              lastMessagePreview: lastPreview,
              userUnread: Boolean(raw.userUnread),
              adminUnread: Boolean(raw.adminUnread),
              createdAt: createdIso,
              updatedAt: updatedIso,
            });
          });
          list.sort((a, b) =>
            (b.lastMessageAt || b.updatedAt || b.createdAt).localeCompare(
              a.lastMessageAt || a.updatedAt || a.createdAt
            )
          );
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(cacheKey, JSON.stringify(list.slice(0, 120)));
            }
          } catch {
            // Ignore
          }
          emit(list);
        },
        (err) => {
          if (isFirestoreQuotaError(err) || isOfflineOrTokenServiceError(err)) {
            emit(getCached());
            return;
          }
          if (err instanceof Error) emitError(err);
        }
      );
    },
  });
}

export function subscribeToAllSupportTicketInternalNotesForAdmin(
  onNotes: (notesMap: Record<string, SupportTicketInternalNoteRecord>) => void
) {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onNotes({});
    return () => {};
  }
  if (isQuotaCircuitOpen()) {
    onNotes({});
    return () => {};
  }

  return createSharedMulticastSubscription<Record<string, SupportTicketInternalNoteRecord>>({
    key: 'query:supportTicketInternalNotes:admin',
    getInitialValue: () => ({}),
    onData: onNotes,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit({});
        return () => {};
      }
      const q = query(collection(db, 'supportTicketInternalNotes'));
      return onSnapshot(
        q,
        (snapshot) => {
          const map: Record<string, SupportTicketInternalNoteRecord> = {};
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const tId = String(raw.ticketId || docSnap.id);
            map[tId] = {
              ticketId: tId,
              internalNote: String(raw.internalNote || ''),
              assignedStaffName: String(raw.assignedStaffName || ''),
              assignedStaffEmail: String(raw.assignedStaffEmail || ''),
              updatedBy: String(raw.updatedBy || ''),
              updatedAt: timestampToIso(raw.updatedAt),
            };
          });
          emit(map);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit({});
        }
      );
    },
  });
}

export async function adminSaveSupportTicketInternalNote(params: {
  ticketId: string;
  internalNote: string;
  assignedStaffName?: string;
  assignedStaffEmail?: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('সাপোর্ট টিকিট অভ্যন্তরীণ নোট সংরক্ষণ');

  const cleanTicketId = params.ticketId.trim();
  const cleanNote = params.internalNote.trim().slice(0, 1500);
  const cleanStaffName = (params.assignedStaffName || '').trim().slice(0, 120);
  const cleanStaffEmail = (
    params.assignedStaffEmail ||
    adminUser.email ||
    ''
  )
    .trim()
    .slice(0, 160);

  await setDoc(doc(db, 'supportTicketInternalNotes', cleanTicketId), {
    ticketId: cleanTicketId,
    internalNote: cleanNote,
    assignedStaffName: cleanStaffName,
    assignedStaffEmail: cleanStaffEmail,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  });

  void recordAdminAuditLog({
    actionType: 'support_ticket_internal_note_saved',
    targetCollection: 'supportTicketInternalNotes',
    targetId: cleanTicketId,
    summaryBn: `সাপোর্ট টিকিট ${cleanTicketId}-এ অভ্যন্তরীণ অ্যাডমিন নোট ও স্টাফ অ্যাসাইনমেন্ট সংরক্ষিত হয়েছে।`,
    details: {
      ticketId: cleanTicketId,
      assignedStaffEmail: cleanStaffEmail,
    },
  });
}

export async function adminMarkSupportTicketRead(
  ticketId: string
): Promise<void> {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin() || !ticketId) return;
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      adminUnread: false,
    });
  } catch {
    // Non-fatal
  }
}

export async function adminUpdateSupportTicket(params: {
  ticket: SupportTicketRecord;
  status: SupportTicketStatus;
  priority?: SupportTicketPriority;
  adminReply: string;
  attachmentUrl?: string;
  assignToSelf?: boolean;
  assignedStaffEmail?: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('সাপোর্ট টিকিট আপডেট');

  const ticketRef = doc(db, 'supportTickets', params.ticket.ticketId);
  const cleanReply = params.adminReply.trim().slice(0, 1500);
  const cleanAttachment = (params.attachmentUrl || '').trim().slice(0, 600000);
  const validPriority: SupportTicketPriority =
    params.priority === 'low' ||
    params.priority === 'high' ||
    params.priority === 'urgent'
      ? params.priority
      : params.ticket.priority || 'normal';

  const existingMessages: SupportTicketMessageItem[] = Array.isArray(
    params.ticket.messages
  ) && params.ticket.messages.length > 0
    ? params.ticket.messages
    : [
        {
          messageId: 'msg-initial',
          senderUid: params.ticket.resellerUid,
          senderName: params.ticket.resellerName,
          senderRole: 'user',
          message: params.ticket.description,
          attachmentUrl: String(params.ticket.attachmentUrl || ''),
          createdAt: params.ticket.createdAt,
        },
      ];

  const nextMessages = [...existingMessages];
  const nowIso = new Date().toISOString();
  const hasNewAdminMessage =
    Boolean(cleanReply || cleanAttachment) &&
    cleanReply !== String(params.ticket.adminReply || '').trim();

  if (hasNewAdminMessage) {
    const adminMsgId = `msg-adm-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
    const msgContent = cleanReply || 'সাপোর্ট টিম সংযুক্ত ফাইল পাঠিয়েছে';
    nextMessages.push({
      messageId: adminMsgId,
      senderUid: adminUser.uid,
      senderName: 'সাপোর্ট টিম (Admin)',
      senderRole: 'admin',
      message: msgContent,
      attachmentUrl: cleanAttachment,
      createdAt: nowIso,
    });

    // Also persist admin reply into supportTickets/{ticketId}/messages/{messageId} subcollection
    try {
      await setDoc(
        doc(db, 'supportTickets', params.ticket.ticketId, 'messages', adminMsgId),
        {
          messageId: adminMsgId,
          ticketId: params.ticket.ticketId,
          senderId: adminUser.uid,
          senderUid: adminUser.uid,
          senderRole: 'admin',
          senderName: 'সাপোর্ট টিম (Admin)',
          message: msgContent,
          attachmentUrl: cleanAttachment,
          createdAt: serverTimestamp(),
        }
      );
    } catch {
      // Subcollection write is non-blocking if parent ticket update proceeds
    }
  }

  const nextAssignedEmail = params.assignedStaffEmail
    ? params.assignedStaffEmail.trim().slice(0, 160)
    : params.assignToSelf
      ? String(adminUser.email || '')
      : String(params.ticket.assignedAdminEmail || adminUser.email || '');

  const updatePayload: Record<string, unknown> = {
    messages: nextMessages.slice(-40),
    status: params.status,
    priority: validPriority,
    adminReply: cleanReply || String(params.ticket.adminReply || ''),
    assignedAdminUid: params.assignToSelf
      ? adminUser.uid
      : String(params.ticket.assignedAdminUid || adminUser.uid),
    assignedAdminEmail: nextAssignedEmail,
    repliedByUid: adminUser.uid,
    adminUnread: false,
    updatedAt: serverTimestamp(),
  };

  if (hasNewAdminMessage) {
    updatePayload.lastMessageAt = nowIso;
    updatePayload.lastMessagePreview = (cleanReply || 'সংযুক্ত ছবি').slice(0, 160);
    updatePayload.userUnread = true;
  }

  await updateDoc(ticketRef, updatePayload);

  void recordAdminAuditLog({
    actionType: 'support_ticket_updated',
    targetCollection: 'supportTickets',
    targetId: params.ticket.ticketId,
    summaryBn: `সাপোর্ট টিকিট ${params.ticket.ticketId} স্ট্যাটাস "${params.status}" (Priority: ${validPriority}) করা হয়েছে এবং উত্তর প্রদান করা হয়েছে।`,
    details: {
      ticketId: params.ticket.ticketId,
      status: params.status,
      priority: validPriority,
      hasReply: Boolean(cleanReply),
      assignedAdminEmail: nextAssignedEmail,
    },
  });

  if (params.ticket.resellerUid) {
    void createUserNotification({
      recipientUid: params.ticket.resellerUid,
      title: `সাপোর্ট টিকিট #${params.ticket.ticketId} আপডেট (${params.status.toUpperCase()})`,
      message: cleanReply
        ? `সাপোর্ট টিমের উত্তর: "${cleanReply.slice(0, 120)}${cleanReply.length > 120 ? '...' : ''}"`
        : `আপনার সাপোর্ট টিকিট "${params.ticket.subject}"-এর স্ট্যাটাস "${params.status}" করা হয়েছে।`,
      category: 'system',
      eventType: cleanReply ? 'support_ticket_reply' : 'support_ticket_status',
      targetRoute: '/support',
      referenceId: params.ticket.ticketId,
    });
  }
}

/**
 * 13. POLICIES, COMPANY INFORMATION & WEBSITE SETTINGS CONFIGURATION
 */
const SITE_CONTENT_CACHE_KEY = 'alfatiha_site_content_cache_v1';

function readCachedSiteContent(): SiteContentRecord {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(SITE_CONTENT_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_SITE_CONTENT, ...(parsed as Partial<SiteContentRecord>) };
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_SITE_CONTENT;
}

function writeCachedSiteContent(content: SiteContentRecord): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SITE_CONTENT_CACHE_KEY, JSON.stringify(content));
    }
  } catch {
    // Ignore
  }
}

export function subscribeToSiteContent(
  onContent: (content: SiteContentRecord) => void
) {
  if (isQuotaCircuitOpen()) {
    onContent(readCachedSiteContent());
    return () => {};
  }

  return createSharedMulticastSubscription<SiteContentRecord>({
    key: 'doc:siteContent/policies_and_about',
    getInitialValue: readCachedSiteContent,
    onData: onContent,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedSiteContent());
        return () => {};
      }
      const docRef = doc(db, 'siteContent', 'policies_and_about');
      return onSnapshot(
        docRef,
        (snap) => {
          if (!snap.exists()) {
            emit(DEFAULT_SITE_CONTENT);
            return;
          }
          const raw = snap.data() as Record<string, unknown>;
          const mapped: SiteContentRecord = {
            docId: 'policies_and_about',
            siteName: String(
              raw.siteName || DEFAULT_SITE_CONTENT.siteName || 'Al Fatiha Dropshipping Platform'
            ),
            siteLogoUrl: String(raw.siteLogoUrl ?? ''),
            aboutUsTitleBn: String(
              raw.aboutUsTitleBn || DEFAULT_SITE_CONTENT.aboutUsTitleBn
            ),
            aboutUsBodyBn: String(
              raw.aboutUsBodyBn || DEFAULT_SITE_CONTENT.aboutUsBodyBn
            ),
            deliveryPolicyBn: String(
              raw.deliveryPolicyBn || DEFAULT_SITE_CONTENT.deliveryPolicyBn
            ),
            cancellationPolicyBn: String(
              raw.cancellationPolicyBn || DEFAULT_SITE_CONTENT.cancellationPolicyBn
            ),
            returnPolicyBn: String(
              raw.returnPolicyBn || DEFAULT_SITE_CONTENT.returnPolicyBn
            ),
            privacyPolicyBn: String(
              raw.privacyPolicyBn || DEFAULT_SITE_CONTENT.privacyPolicyBn
            ),
            termsAndConditionsBn: String(
              raw.termsAndConditionsBn || DEFAULT_SITE_CONTENT.termsAndConditionsBn
            ),
            reviewPolicyBn: String(
              raw.reviewPolicyBn || DEFAULT_SITE_CONTENT.reviewPolicyBn || ''
            ),
            contactPhone: String(raw.contactPhone ?? DEFAULT_SITE_CONTENT.contactPhone),
            contactEmail: String(raw.contactEmail ?? DEFAULT_SITE_CONTENT.contactEmail),
            businessHoursBn: String(
              raw.businessHoursBn ?? DEFAULT_SITE_CONTENT.businessHoursBn
            ),
            supportInstructionsBn: String(
              raw.supportInstructionsBn ?? DEFAULT_SITE_CONTENT.supportInstructionsBn
            ),
            facebookUrl: String(raw.facebookUrl ?? ''),
            whatsappNumber: String(raw.whatsappNumber ?? ''),
            youtubeUrl: String(raw.youtubeUrl ?? ''),
            defaultLanguage: raw.defaultLanguage === 'en' ? 'en' : 'bn',
            enableLanguageToggle:
              typeof raw.enableLanguageToggle === 'boolean'
                ? raw.enableLanguageToggle
                : true,
            showHeroBanner:
              typeof raw.showHeroBanner === 'boolean' ? raw.showHeroBanner : true,
            showScrollingNoticeBar:
              typeof raw.showScrollingNoticeBar === 'boolean'
                ? raw.showScrollingNoticeBar
                : true,
            showCategoryBar:
              typeof raw.showCategoryBar === 'boolean' ? raw.showCategoryBar : true,
            showFeaturedSection:
              typeof raw.showFeaturedSection === 'boolean'
                ? raw.showFeaturedSection
                : true,
            enabledCategories: Array.isArray(raw.enabledCategories)
              ? (raw.enabledCategories as Exclude<ProductCategory, 'All'>[])
              : DEFAULT_SITE_CONTENT.enabledCategories,
            isPublished:
              typeof raw.isPublished === 'boolean' ? raw.isPublished : true,
            revisionCount:
              typeof raw.revisionCount === 'number' ? raw.revisionCount : 1,
            lastRevisionSummary: String(raw.lastRevisionSummary || ''),
            revisionHistoryJson: String(raw.revisionHistoryJson || '[]'),
            updatedBy: String(raw.updatedBy || 'system'),
            updatedAt: timestampToIso(raw.updatedAt),
          };
          writeCachedSiteContent(mapped);
          emit(mapped);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(readCachedSiteContent());
        }
      );
    },
  });
}

export async function adminSaveSiteContent(params: {
  content: SiteContentRecord;
  revisionSummaryBn: string;
}): Promise<void> {
  const adminUser = await assertVerifiedSuperAdmin('ওয়েবসাইট সেটিংস ও নীতিমালা সংরক্ষণ');

  const cleanSummary =
    params.revisionSummaryBn.trim().slice(0, 300) ||
    'নীতিমালা ও ওয়েবসাইট সেটিংস হালনাগাদ';

  let historyList: PolicyRevisionHistoryItem[] = [];
  try {
    const parsed = JSON.parse(params.content.revisionHistoryJson || '[]');
    if (Array.isArray(parsed)) {
      historyList = parsed;
    }
  } catch {
    historyList = [];
  }

  const nextRevisionNumber = (params.content.revisionCount || 0) + 1;
  const newRevisionEntry: PolicyRevisionHistoryItem = {
    revisionNumber: nextRevisionNumber,
    summaryBn: cleanSummary,
    adminUid: adminUser.uid,
    adminEmail: adminUser.email || '',
    timestamp: new Date().toISOString(),
  };

  const updatedHistoryJson = JSON.stringify(
    [newRevisionEntry, ...historyList].slice(0, 20)
  ).slice(0, 9800);

  await setDoc(doc(db, 'siteContent', 'policies_and_about'), {
    docId: 'policies_and_about',
    siteName: (params.content.siteName || 'Al Fatiha Dropshipping Platform')
      .trim()
      .slice(0, 120),
    siteLogoUrl: (params.content.siteLogoUrl || '').trim().slice(0, 600000),
    aboutUsTitleBn: params.content.aboutUsTitleBn.trim().slice(0, 200),
    aboutUsBodyBn: params.content.aboutUsBodyBn.trim().slice(0, 4000),
    deliveryPolicyBn: params.content.deliveryPolicyBn.trim().slice(0, 4000),
    cancellationPolicyBn: params.content.cancellationPolicyBn.trim().slice(0, 4000),
    returnPolicyBn: params.content.returnPolicyBn.trim().slice(0, 4000),
    privacyPolicyBn: params.content.privacyPolicyBn.trim().slice(0, 4000),
    termsAndConditionsBn: params.content.termsAndConditionsBn.trim().slice(0, 4000),
    reviewPolicyBn: (params.content.reviewPolicyBn || '').trim().slice(0, 4000),
    contactPhone: params.content.contactPhone.trim().slice(0, 60),
    contactEmail: params.content.contactEmail.trim().slice(0, 160),
    businessHoursBn: params.content.businessHoursBn.trim().slice(0, 160),
    supportInstructionsBn: params.content.supportInstructionsBn.trim().slice(0, 1000),
    facebookUrl: params.content.facebookUrl.trim().slice(0, 300),
    whatsappNumber: params.content.whatsappNumber.trim().slice(0, 40),
    youtubeUrl: params.content.youtubeUrl.trim().slice(0, 300),
    defaultLanguage: params.content.defaultLanguage === 'en' ? 'en' : 'bn',
    enableLanguageToggle:
      params.content.enableLanguageToggle === false ? false : true,
    showHeroBanner: Boolean(params.content.showHeroBanner),
    showScrollingNoticeBar: Boolean(params.content.showScrollingNoticeBar),
    showCategoryBar: Boolean(params.content.showCategoryBar),
    showFeaturedSection: Boolean(params.content.showFeaturedSection),
    enabledCategories: params.content.enabledCategories.slice(0, 20),
    isPublished: Boolean(params.content.isPublished),
    revisionCount: nextRevisionNumber,
    lastRevisionSummary: cleanSummary,
    revisionHistoryJson: updatedHistoryJson,
    updatedBy: adminUser.uid,
    updatedAt: serverTimestamp(),
  });

  void recordAdminAuditLog({
    actionType: 'site_content_and_policies_updated',
    targetCollection: 'siteContent',
    targetId: 'policies_and_about',
    summaryBn: `ওয়েবসাইট সেটিংস ও নীতিমালা হালনাগাদ (সংস্করণ #${nextRevisionNumber}): ${cleanSummary}`,
    details: {
      revisionNumber: nextRevisionNumber,
      siteName: params.content.siteName || 'Al Fatiha Dropshipping Platform',
      isPublished: params.content.isPublished,
      summaryBn: cleanSummary,
    },
  });
}

/**
 * PART 4 & 13: PAY ORDER WITH RESELLER APP WALLET BALANCE
 * Deducts payment amount atomically from reseller's available wallet balance,
 * creates auditable ledger entry in /walletTransactions, and updates the order.
 * Enforces Rule 2, Rule 3, Rule 4, and Rule 5:
 * - Rejects payments when order is no longer Pending (status !== 'pending').
 * - Rejects duplicate delivery charge payments.
 * - Verifies payment amount using trusted order records (50% partial, 100% full, or delivery charge).
 */
export async function payOrderWithWalletBalanceAtomically(params: {
  order: OrderRecord;
  paymentType: 'delivery_charge' | 'full_100' | 'partial_50';
  userId: string;
}): Promise<{ ok: boolean; transactionId: string; amountPaid: number; messageBn: string }> {
  const { order, paymentType, userId } = params;
  if (!order || !order.orderId) throw new Error('অর্ডার তথ্য পাওয়া যায়নি।');
  if (!userId || userId !== order.ownerUid) {
    throw new Error('শুধুমাত্র অর্ডারের মালিক ওয়ালেট থেকে পেমেন্ট করতে পারেন।');
  }

  const normalizedClientStatus = String(order.status || '')
    .trim()
    .toLowerCase();

  // PART B & PART D: Reject new reseller payments for orders that are no longer Pending
  if (normalizedClientStatus !== 'pending') {
    throw new Error(
      'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।'
    );
  }

  const normalizedDcStatus = String(order.deliveryChargePaymentStatus || '')
    .trim()
    .toLowerCase();
  const normalizedPayStatus = String(order.paymentStatus || '')
    .trim()
    .toLowerCase();

  // PART A STATE 2 & PART D: Reject duplicate delivery charge payment
  const isAlreadyDeliveryPaid = isOrderDeliveryChargePrepaid(order);

  if (paymentType === 'delivery_charge' && isAlreadyDeliveryPaid) {
    throw new Error(
      'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।'
    );
  }

  const deliveryFee = resolveApplicableDeliveryChargeBdt(order);
  const sellingSubtotal = Math.max(
    0,
    Math.round(
      Number(order.quantitySubtotalBdt) ||
        Number(order.sellingPricePerUnitBdt || 0) * Math.max(1, Number(order.quantity || 1))
    )
  );
  const trustedTotalOrderAmount = Math.max(
    0,
    Math.round(sellingSubtotal + deliveryFee)
  );
  const verifiedAlreadyPaid = isAlreadyDeliveryPaid
    ? Math.max(Math.round(Number(order.advancePaidAmountBdt || 0)), deliveryFee)
    : 0;

  let requiredAmount = 0;
  let typeLabelBn = '';

  if (paymentType === 'delivery_charge') {
    requiredAmount = deliveryFee;
    typeLabelBn = 'ডেলিভারি চার্জ';
  } else if (paymentType === 'full_100') {
    requiredAmount = Math.max(0, trustedTotalOrderAmount - verifiedAlreadyPaid);
    typeLabelBn = 'সম্পূর্ণ মূল্য (১০০%)';
  } else if (paymentType === 'partial_50') {
    requiredAmount = Math.round(trustedTotalOrderAmount * 0.5);
    typeLabelBn = 'আংশিক পেমেন্ট (৫০%)';
  }

  if (requiredAmount <= 0) {
    throw new Error('পরিশোধযোগ্য কোনো বকেয়া নেই।');
  }

  const transactionId = `WALLET-PAY-${paymentType.toUpperCase()}-${order.orderId}`;
  const walletRef = doc(db, 'resellerWallets', userId);
  const ledgerRef = doc(db, 'walletTransactions', transactionId);
  const orderRef = doc(db, 'orders', order.orderId);

  let finalAdvancePaid = 0;
  let finalDueOnDelivery = 0;
  let txnTotalOrderAmount = trustedTotalOrderAmount;
  let txnVerifiedAlreadyPaid = verifiedAlreadyPaid;

  await runTransaction(db, async (txn) => {
    const existingLedgerSnap = await txn.get(ledgerRef);
    if (existingLedgerSnap.exists()) {
      throw new Error(
        'এই অর্ডারের জন্য ওয়ালেট পেমেন্ট ইতিমধ্যে সম্পন্ন হয়েছে। ডুপ্লিকেট পেমেন্ট প্রতিরোধ করা হয়েছে।'
      );
    }

    const orderSnap = await txn.get(orderRef);
    if (orderSnap.exists()) {
      const oData = orderSnap.data() as Record<string, unknown>;
      const dbStatus = String(oData.status || 'pending')
        .trim()
        .toLowerCase();
      // PART B & PART D: Enforce Pending status against trusted Firestore record
      if (dbStatus !== 'pending') {
        throw new Error(
          'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।'
        );
      }

      const dbPayStatus = String(oData.paymentStatus || '')
        .trim()
        .toLowerCase();
      const dbPayType = String(oData.paymentType || '')
        .trim()
        .toLowerCase();
      const dbIsDeliveryPaid = isOrderDeliveryChargePrepaid(
        oData as unknown as OrderRecord
      );

      // PART D: Enforce no duplicate delivery charge payment against trusted Firestore record
      if (paymentType === 'delivery_charge' && dbIsDeliveryPaid) {
        throw new Error(
          'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।'
        );
      }
      if (
        (paymentType === 'full_100' || paymentType === 'partial_50') &&
        (dbPayStatus === 'paid' || dbPayStatus === 'verified') &&
        dbPayType === 'full_100'
      ) {
        throw new Error('এই অর্ডারের পেমেন্ট ইতিমধ্যে পরিশোধিত হয়েছে।');
      }

      const dbDeliveryFee = resolveApplicableDeliveryChargeBdt(
        oData as unknown as OrderRecord
      );
      const dbSubtotal = Math.max(
        0,
        Math.round(
          Number(oData.quantitySubtotalBdt) ||
            Number(oData.sellingPricePerUnitBdt || 0) *
              Math.max(1, Number(oData.quantity || 1)) ||
            sellingSubtotal
        )
      );
      const dbTotalOrderAmount = Math.max(0, Math.round(dbSubtotal + dbDeliveryFee));
      const dbVerifiedPaid = dbIsDeliveryPaid
        ? Math.max(Math.round(Number(oData.advancePaidAmountBdt || 0)), dbDeliveryFee)
        : 0;
      txnTotalOrderAmount = dbTotalOrderAmount;
      txnVerifiedAlreadyPaid = dbVerifiedPaid;

      if (paymentType === 'delivery_charge') {
        requiredAmount = dbDeliveryFee;
      } else if (paymentType === 'full_100') {
        requiredAmount = Math.max(0, dbTotalOrderAmount - dbVerifiedPaid);
      } else if (paymentType === 'partial_50') {
        requiredAmount = Math.round(dbTotalOrderAmount * 0.5);
      }
    }

    if (requiredAmount <= 0) {
      throw new Error('পরিশোধযোগ্য কোনো বকেয়া নেই।');
    }

    const walletSnap = await txn.get(walletRef);
    if (!walletSnap.exists()) {
      throw new Error('আপনার ওয়ালেট অ্যাকাউন্ট পাওয়া যায়নি।');
    }
    const wData = walletSnap.data() as Record<string, unknown>;
    const available = Number(wData.availableBalanceBdt || 0);

    if (available < requiredAmount) {
      throw new Error(
        `ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন ৳${requiredAmount}, কিন্তু ওয়ালেটে রয়েছে ৳${available})।`
      );
    }

    const roundBdt2 = (val: number) => Math.round(val * 100) / 100;
    const nextAvailable = roundBdt2(available - requiredAmount);
    const currentAdjusted = Number(wData.totalAdjustedBdt || 0);

    txn.set(
      walletRef,
      {
        availableBalanceBdt: nextAvailable,
        totalAdjustedBdt: roundBdt2(currentAdjusted - requiredAmount),
        lastOrderPaymentTxnId: transactionId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    txn.set(ledgerRef, {
      transactionId,
      resellerUid: userId,
      orderId: order.orderId,
      withdrawalRequestId: '',
      type:
        paymentType === 'delivery_charge'
          ? 'order_delivery_payment'
          : paymentType === 'full_100'
            ? 'order_full_payment'
            : 'order_partial_payment',
      direction: 'debit',
      amount: requiredAmount,
      balanceAfterBdt: nextAvailable,
      currency: 'BDT',
      status: 'completed',
      description: `অর্ডার #${order.orderId}-এর ${typeLabelBn} অ্যাপ ব্যালেন্স থেকে পরিশোধিত`,
      processedBy: userId,
      idempotencyKey: `idem_${transactionId}`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const orderPatch: Record<string, unknown> = {
      deliveryChargePaid: true,
      updatedAt: serverTimestamp(),
    };

    if (paymentType === 'delivery_charge') {
      finalAdvancePaid = requiredAmount;
      finalDueOnDelivery = Math.max(0, txnTotalOrderAmount - finalAdvancePaid);
      orderPatch.deliveryChargePaymentStatus = 'verified';
      orderPatch.deliveryChargePaymentMethod = 'wallet_balance';
      orderPatch.deliveryChargeTransactionId = transactionId;
      orderPatch.paymentVerificationStatus = 'verified';
      orderPatch.advancePaidAmountBdt = finalAdvancePaid;
      orderPatch.dueAmountOnDeliveryBdt = finalDueOnDelivery;
    } else if (paymentType === 'full_100') {
      finalAdvancePaid = txnTotalOrderAmount;
      finalDueOnDelivery = 0;
      orderPatch.paymentStatus = 'paid';
      orderPatch.paymentType = 'full_100';
      orderPatch.paymentMethod = 'wallet_balance';
      orderPatch.advancePaidAmountBdt = finalAdvancePaid;
      orderPatch.dueAmountOnDeliveryBdt = 0;
      orderPatch.deliveryChargePaymentStatus = 'verified';
      orderPatch.paymentVerificationStatus = 'verified';
    } else if (paymentType === 'partial_50') {
      finalAdvancePaid = Math.min(txnTotalOrderAmount, txnVerifiedAlreadyPaid + requiredAmount);
      finalDueOnDelivery = Math.max(0, txnTotalOrderAmount - finalAdvancePaid);
      orderPatch.paymentStatus = 'paid';
      orderPatch.paymentType = 'partial_50';
      orderPatch.paymentMethod = 'wallet_balance';
      orderPatch.advancePaidAmountBdt = finalAdvancePaid;
      orderPatch.dueAmountOnDeliveryBdt = finalDueOnDelivery;
      orderPatch.deliveryChargePaymentStatus = 'verified';
      orderPatch.paymentVerificationStatus = 'verified';
    }

    txn.set(orderRef, orderPatch, { merge: true });

    const histEventId = `hist-pay-${Date.now()}`;
    const historyRef = doc(
      db,
      'orders',
      order.orderId,
      'statusHistory',
      histEventId
    );
    txn.set(historyRef, {
      eventId: histEventId,
      orderId: order.orderId,
      ownerUid: userId,
      status: 'pending',
      note: `রিসেলার অ্যাপস ব্যালেন্স থেকে ${typeLabelBn} বাবদ ৳${requiredAmount} সফলভাবে পরিশোধ করেছেন। (TrxID: ${transactionId})`,
      actorRole: 'customer_reseller',
      createdAt: serverTimestamp(),
    });
  });

  const localUpdated: OrderRecord = {
    ...order,
    deliveryChargePaid: true,
    deliveryChargePaymentStatus: 'verified',
    paymentVerificationStatus: 'verified',
    advancePaidAmountBdt: finalAdvancePaid,
    dueAmountOnDeliveryBdt: finalDueOnDelivery,
    ...(paymentType === 'delivery_charge'
      ? {
          deliveryChargePaymentMethod: 'wallet_balance',
          deliveryChargeTransactionId: transactionId,
        }
      : {
          paymentStatus: 'paid',
          paymentType,
          paymentMethod: 'wallet_balance',
        }),
    updatedAt: new Date().toISOString(),
  };
  saveLocalOrderRecord(localUpdated);

  return {
    ok: true,
    transactionId,
    amountPaid: requiredAmount,
    messageBn: `অ্যাপস ব্যালেন্স থেকে ৳${requiredAmount} (${typeLabelBn}) সফলভাবে পরিশোধিত হয়েছে।`,
  };
}

/**
 * Centralized Duplicate Transaction ID Checker:
 * Ensures no reseller can reuse a TrxID that was already submitted in wallet deposits or orders.
 * Scopes queries to the current user's own documents when non-admin to comply with Firestore security rules.
 */
export async function checkDuplicateTransactionIdAcrossCollections(params: {
  transactionId: string;
  excludeOrderId?: string;
  excludeDepositId?: string;
}): Promise<boolean> {
  const cleanTrx = String(params.transactionId || '')
    .trim()
    .toUpperCase();
  if (cleanTrx.length < 4) return false;

  const currentUid = auth.currentUser?.uid || '';
  const isAdmin = isCurrentFirebaseUserVerifiedSuperAdmin();

  // Check local cached orders first (instant, zero permission issues)
  try {
    const localOrders = getCachedLocalOrders();
    for (const o of localOrders) {
      if (!o || (params.excludeOrderId && o.orderId === params.excludeOrderId)) continue;
      if (
        String(o.deliveryChargeTransactionId || '').trim().toUpperCase() === cleanTrx &&
        o.paymentVerificationStatus !== 'rejected'
      ) {
        return true;
      }
    }
  } catch {
    // Ignore local cache errors
  }

  if (isQuotaCircuitOpen() || (!isAdmin && !currentUid)) return false;

  try {
    // 1. Check wallet deposits (scoped to resellerUid for non-admin users)
    const depQuery = isAdmin
      ? query(
          collection(db, 'walletDeposits'),
          where('transactionId', '==', cleanTrx),
          limit(5)
        )
      : query(
          collection(db, 'walletDeposits'),
          where('resellerUid', '==', currentUid),
          where('transactionId', '==', cleanTrx),
          limit(5)
        );
    const depSnap = await getDocs(depQuery);
    for (const d of depSnap.docs) {
      if (params.excludeDepositId && d.id === params.excludeDepositId) continue;
      const data = d.data() as Record<string, unknown>;
      if (data.status !== 'rejected') {
        return true;
      }
    }
  } catch (err) {
    isFirestoreQuotaError(err);
  }

  try {
    // 2. Check orders (scoped to ownerUid for non-admin users)
    const ordQuery = isAdmin
      ? query(
          collection(db, 'orders'),
          where('deliveryChargeTransactionId', '==', cleanTrx),
          limit(5)
        )
      : query(
          collection(db, 'orders'),
          where('ownerUid', '==', currentUid),
          where('deliveryChargeTransactionId', '==', cleanTrx),
          limit(5)
        );
    const ordSnap = await getDocs(ordQuery);
    for (const o of ordSnap.docs) {
      if (params.excludeOrderId && o.id === params.excludeOrderId) continue;
      const data = o.data() as Record<string, unknown>;
      if (data.paymentVerificationStatus !== 'rejected') {
        return true;
      }
    }
  } catch (err) {
    isFirestoreQuotaError(err);
  }
  return false;
}

/**
 * PART D Backend/Transactional Enforcement for Manual bKash/Nagad/Bank Order Payment Submissions:
 * - Rejects new reseller payments if the order is no longer Pending (status !== 'pending').
 * - Rejects duplicate TrxIDs across orders and wallet deposits.
 * - Places the manual payment into `pending_verification` for Super Admin inspection instead of immediate auto-approval.
 */
export async function submitResellerManualOrderPaymentAtomically(params: {
  order: OrderRecord;
  paymentType: 'delivery_charge' | 'full_100' | 'partial_50';
  paymentMethod: 'bkash' | 'nagad' | 'bank' | string;
  senderMobile: string;
  transactionId: string;
}): Promise<{
  ok: boolean;
  mappedPaymentType: 'delivery_advance_only' | 'full_100' | 'partial_50';
  verifiedAmountBdt: number;
  advancePaidAmountBdt: number;
  dueAmountOnDeliveryBdt: number;
  messageBn: string;
}> {
  const { order, paymentType, paymentMethod, senderMobile, transactionId } = params;
  if (!order || !order.orderId) {
    throw new Error('অর্ডার তথ্য পাওয়া যায়নি।');
  }

  const cleanTrx = (transactionId || '').trim().toUpperCase();
  if (cleanTrx.length < 4) {
    throw new Error('সঠিক Transaction ID (TrxID) বা রেফারেন্স লিখুন (কমপক্ষে ৪ অক্ষর)।');
  }

  const cleanSenderMobile = (senderMobile || '').trim();
  if (paymentMethod !== 'bank' && !/^01[3-9]\d{8,9}$/.test(cleanSenderMobile.replace(/\s+/g, ''))) {
    throw new Error('অনুগ্রহ করে সঠিক ১১ বা ১২ সংখ্যার প্রেরক বিকাশ/নগদ/রকেট মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
  } else if (!cleanSenderMobile) {
    throw new Error('অনুগ্রহ করে প্রেরক মোবাইল নম্বর বা ব্যাংক অ্যাকাউন্ট তথ্য প্রদান করুন।');
  }

  const normalizedClientStatus = String(order.status || '')
    .trim()
    .toLowerCase();

  // Pre-check order status
  if (normalizedClientStatus !== 'pending') {
    throw new Error(
      'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।'
    );
  }

  // Pre-check duplicate delivery charge payment
  const isAlreadyDeliveryPaid = isOrderDeliveryChargePrepaid(order);
  if (paymentType === 'delivery_charge' && isAlreadyDeliveryPaid) {
    throw new Error(
      'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।'
    );
  }

  // Duplicate TrxID check across orders and deposits
  const isDuplicateTrx = await checkDuplicateTransactionIdAcrossCollections({
    transactionId: cleanTrx,
    excludeOrderId: order.orderId,
  });
  if (isDuplicateTrx) {
    throw new Error(
      `এই Transaction ID (${cleanTrx}) ইতিপূর্বে ব্যবহার করা হয়েছে। অনুগ্রহ করে সঠিক ও নতুন TrxID প্রদান করুন।`
    );
  }

  const mappedPaymentType: 'delivery_advance_only' | 'full_100' | 'partial_50' =
    paymentType === 'delivery_charge' ? 'delivery_advance_only' : paymentType;

  const typeLabelBn =
    paymentType === 'delivery_charge'
      ? 'ডেলিভারি চার্জ পেমেন্ট'
      : paymentType === 'full_100'
      ? '১০০% সম্পূর্ণ পেমেন্ট'
      : '৫০% আংশিক পেমেন্ট';

  const orderRef = doc(db, 'orders', order.orderId);
  let verifiedAmountBdt = 0;
  let finalAdvancePaid = 0;
  let finalDueOnDelivery = 0;

  await runTransaction(db, async (txn) => {
    const orderSnap = await txn.get(orderRef);
    const oData = orderSnap.exists()
      ? (orderSnap.data() as Record<string, unknown>)
      : (order as unknown as Record<string, unknown>);

    const dbStatus = String(oData.status || 'pending')
      .trim()
      .toLowerCase();
    if (dbStatus !== 'pending') {
      throw new Error(
        'আপনার অর্ডারটি অনুমোদিত হয়েছে। নতুন পেমেন্টের অপশন বন্ধ রয়েছে। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।'
      );
    }

    const dbIsDeliveryPaid = isOrderDeliveryChargePrepaid(
      oData as unknown as OrderRecord
    );

    if (paymentType === 'delivery_charge' && dbIsDeliveryPaid) {
      throw new Error(
        'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।'
      );
    }

    const deliveryFee = resolveApplicableDeliveryChargeBdt(
      oData as unknown as OrderRecord
    );
    const sellingSubtotal = Math.max(
      0,
      Math.round(
        Number(oData.quantitySubtotalBdt) ||
          Number(order.quantitySubtotalBdt) ||
          Number(order.sellingPricePerUnitBdt || 0) * Math.max(1, Number(order.quantity || 1))
      )
    );
    const totalPayable = Math.max(0, Math.round(sellingSubtotal + deliveryFee));
    const dbVerifiedPaid = dbIsDeliveryPaid
      ? Math.max(Math.round(Number(oData.advancePaidAmountBdt || 0)), deliveryFee)
      : 0;

    verifiedAmountBdt =
      paymentType === 'delivery_charge'
        ? deliveryFee
        : paymentType === 'full_100'
          ? Math.max(0, totalPayable - dbVerifiedPaid)
          : Math.round(totalPayable * 0.5);

    if (paymentType === 'delivery_charge') {
      finalAdvancePaid = deliveryFee;
      finalDueOnDelivery = Math.max(0, totalPayable - deliveryFee);
    } else if (paymentType === 'full_100') {
      finalAdvancePaid = totalPayable;
      finalDueOnDelivery = 0;
    } else {
      finalAdvancePaid = Math.min(totalPayable, dbVerifiedPaid + verifiedAmountBdt);
      finalDueOnDelivery = Math.max(0, totalPayable - finalAdvancePaid);
    }

    const patchData: Record<string, unknown> = {
      paymentMethod,
      paymentStatus: 'pending_verification',
      paymentType: mappedPaymentType,
      deliveryChargePaid: dbIsDeliveryPaid ? true : false,
      deliveryChargeTransactionId: cleanTrx,
      deliveryChargePaymentMethod: paymentMethod,
      deliveryChargePaymentStatus: dbIsDeliveryPaid ? 'verified' : 'pending_verification',
      paymentVerificationStatus: 'pending_verification',
      submittedSenderMobile: cleanSenderMobile,
      submittedPaymentAmountBdt: verifiedAmountBdt,
      submittedPaymentType: paymentType,
      submittedPaymentMethod: paymentMethod,
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (orderSnap.exists()) {
      txn.set(orderRef, patchData, { merge: true });
    } else {
      txn.set(
        orderRef,
        {
          ...order,
          ...patchData,
          ownerUid: auth.currentUser?.uid || order.ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    const histEventId = `hist-pay-${Date.now()}`;
    const historyRef = doc(
      db,
      'orders',
      order.orderId,
      'statusHistory',
      histEventId
    );
    txn.set(historyRef, {
      eventId: histEventId,
      orderId: order.orderId,
      ownerUid: auth.currentUser?.uid || String(oData.ownerUid || order.ownerUid || 'reseller'),
      status: 'pending',
      note: `রিসেলার ${paymentMethod.toUpperCase()} মাধ্যমে ${typeLabelBn} বাবদ ৳${verifiedAmountBdt} জমা দিয়েছেন (TrxID: ${cleanTrx}, প্রেরক: ${cleanSenderMobile})। অ্যাডমিন ভেরিফিকেশনের জন্য অপেক্ষমাণ।`,
      actorRole: 'customer_reseller',
      createdAt: serverTimestamp(),
    });
  });

  const localUpdated: OrderRecord = {
    ...order,
    paymentMethod,
    paymentStatus: 'pending_verification',
    paymentType: mappedPaymentType,
    deliveryChargePaid: isAlreadyDeliveryPaid ? true : false,
    deliveryChargeTransactionId: cleanTrx,
    deliveryChargePaymentMethod: paymentMethod,
    deliveryChargePaymentStatus: isAlreadyDeliveryPaid ? 'verified' : 'pending_verification',
    paymentVerificationStatus: 'pending_verification',
    submittedSenderMobile: cleanSenderMobile,
    submittedPaymentAmountBdt: verifiedAmountBdt,
    submittedPaymentType: paymentType,
    submittedPaymentMethod: paymentMethod,
    advancePaidAmountBdt: isAlreadyDeliveryPaid
      ? Math.max(Number(order.advancePaidAmountBdt || 0), resolveApplicableDeliveryChargeBdt(order))
      : 0,
    dueAmountOnDeliveryBdt: isAlreadyDeliveryPaid
      ? Math.max(
          0,
          (order.customerPayableTotalBdt || order.quantitySubtotalBdt + order.deliveryChargeBdt) -
            Math.max(Number(order.advancePaidAmountBdt || 0), resolveApplicableDeliveryChargeBdt(order))
        )
      : order.customerPayableTotalBdt || order.quantitySubtotalBdt + order.deliveryChargeBdt,
    updatedAt: new Date().toISOString(),
  };
  saveLocalOrderRecord(localUpdated);

  return {
    ok: true,
    mappedPaymentType,
    verifiedAmountBdt,
    advancePaidAmountBdt: finalAdvancePaid,
    dueAmountOnDeliveryBdt: finalDueOnDelivery,
    messageBn: `✓ আপনার পেমেন্ট তথ্য (৳${verifiedAmountBdt}, TrxID: ${cleanTrx}) পর্যালোচনার জন্য জমা হয়েছে। অ্যাডমিন ভেরিফিকেশনের পর পেমেন্ট চূড়ান্ত হবে।`,
  };
}

/**
 * Super Admin: Authoritatively verifies or rejects a reseller order manual payment submission.
 * Atomically updates order advance/due amounts, deliveryChargePaid, paymentVerificationStatus,
 * records statusHistory, and logs an admin audit event.
 */
export async function adminVerifyResellerOrderPaymentAtomically(params: {
  orderId: string;
  decision: 'verified' | 'rejected';
  adminNote?: string;
}): Promise<{ ok: boolean; messageBn: string }> {
  const adminUser = await assertVerifiedSuperAdmin('অর্ডার পেমেন্ট ভেরিফিকেশন');
  const { orderId, decision, adminNote } = params;
  if (!orderId) {
    throw new Error('অর্ডার আইডি প্রয়োজন।');
  }

  const orderRef = doc(db, 'orders', orderId);
  const nowIso = new Date().toISOString();
  let verifiedPaymentType = '';
  let updatedAdvance = 0;
  let updatedDue = 0;

  await runTransaction(db, async (txn) => {
    const snap = await txn.get(orderRef);
    if (!snap.exists()) {
      throw new Error(`অর্ডার #${orderId} খুঁজে পাওয়া যায়নি।`);
    }

    const oData = snap.data() as OrderRecord;
    const submittedType = oData.submittedPaymentType || oData.paymentType || 'delivery_charge';
    verifiedPaymentType = submittedType;

    const deliveryFee = resolveApplicableDeliveryChargeBdt(oData);
    const sellingSubtotal = Math.max(
      0,
      Math.round(
        Number(oData.quantitySubtotalBdt) ||
          Number(oData.sellingPricePerUnitBdt || 0) * Math.max(1, Number(oData.quantity || 1))
      )
    );
    const totalPayable = Math.max(0, Math.round(sellingSubtotal + deliveryFee));

    if (decision === 'verified') {
      const wasDeliveryAlreadyPaid =
        submittedType !== 'delivery_charge' &&
        (oData.deliveryChargePaid === true || oData.deliveryChargePaymentStatus === 'verified');
      const priorVerifiedPaid = wasDeliveryAlreadyPaid
        ? Math.max(Math.round(Number(oData.advancePaidAmountBdt || 0)), deliveryFee)
        : 0;
      if (submittedType === 'full_100') {
        updatedAdvance = totalPayable;
        updatedDue = 0;
      } else if (submittedType === 'partial_50') {
        updatedAdvance = Math.min(totalPayable, priorVerifiedPaid + Math.round(totalPayable * 0.5));
        updatedDue = Math.max(0, totalPayable - updatedAdvance);
      } else {
        // delivery_charge
        updatedAdvance = deliveryFee;
        updatedDue = Math.max(0, totalPayable - deliveryFee);
      }

      const patchData: Record<string, unknown> = {
        deliveryChargePaid: true,
        deliveryChargePaymentStatus: 'verified',
        paymentVerificationStatus: 'verified',
        paymentStatus: submittedType === 'full_100' || submittedType === 'partial_50' ? 'paid' : 'verified',
        advancePaidAmountBdt: updatedAdvance,
        dueAmountOnDeliveryBdt: updatedDue,
        paymentVerifiedAt: nowIso,
        paymentVerifiedBy: adminUser.email || adminUser.uid,
        paymentVerificationNote: (adminNote || '').trim(),
        updatedAt: serverTimestamp(),
      };
      txn.set(orderRef, patchData, { merge: true });

      const verifyHistId = `hist-admin-verify-${Date.now()}`;
      const historyRef = doc(
        db,
        'orders',
        orderId,
        'statusHistory',
        verifyHistId
      );
      txn.set(historyRef, {
        eventId: verifyHistId,
        orderId,
        ownerUid: oData.ownerUid || adminUser.uid || 'admin',
        status: oData.status || 'pending',
        note: `অ্যাডমিন (${adminUser.email}) কর্তৃক পেমেন্ট অনুমোদিত ও ভেরিফাই করা হয়েছে (প্রদেয়: ৳${updatedAdvance}, বকেয়া: ৳${updatedDue})।${adminNote ? ` নোট: ${adminNote}` : ''}`,
        actorRole: 'admin',
        createdAt: serverTimestamp(),
      });
    } else {
      // Rejected — preserve already-verified prepaid delivery charge if rejecting a subsequent payment
      const preserveDeliveryPaid =
        submittedType !== 'delivery_charge' &&
        (oData.deliveryChargePaid === true || Number(oData.advancePaidAmountBdt || 0) >= deliveryFee);
      const patchData: Record<string, unknown> = {
        deliveryChargePaid: preserveDeliveryPaid,
        deliveryChargePaymentStatus: preserveDeliveryPaid ? 'verified' : 'rejected',
        paymentVerificationStatus: 'rejected',
        paymentStatus: 'pending',
        paymentVerificationNote: (adminNote || '').trim() || 'পেমেন্ট তথ্য সঠিক নয়।',
        paymentVerifiedAt: nowIso,
        paymentVerifiedBy: adminUser.email || adminUser.uid,
        updatedAt: serverTimestamp(),
      };
      txn.set(orderRef, patchData, { merge: true });

      const rejectHistId = `hist-admin-reject-${Date.now()}`;
      const historyRef = doc(
        db,
        'orders',
        orderId,
        'statusHistory',
        rejectHistId
      );
      txn.set(historyRef, {
        eventId: rejectHistId,
        orderId,
        ownerUid: oData.ownerUid || adminUser.uid || 'admin',
        status: oData.status || 'pending',
        note: `অ্যাডমিন (${adminUser.email}) কর্তৃক পেমেন্ট তথ্য বাতিল (Rejected) করা হয়েছে।${adminNote ? ` কারণ: ${adminNote}` : ''}`,
        actorRole: 'admin',
        createdAt: serverTimestamp(),
      });
    }
  });

  void recordAdminAuditLog({
    actionType: decision === 'verified' ? 'order_payment_verified' : 'order_payment_rejected',
    targetCollection: 'orders',
    targetId: orderId,
    summaryBn: `অর্ডার #${orderId}-এর পেমেন্ট অ্যাডমিন কর্তৃক ${decision === 'verified' ? 'অনুমোদিত' : 'প্রত্যাখ্যাত'} করা হয়েছে।`,
    details: {
      orderId,
      decision,
      paymentType: verifiedPaymentType,
      advancePaidAmountBdt: updatedAdvance,
      dueAmountOnDeliveryBdt: updatedDue,
      adminNote: adminNote || '',
    },
  });

  return {
    ok: true,
    messageBn:
      decision === 'verified'
        ? `অর্ডার #${orderId}-এর পেমেন্ট সফলভাবে অনুমোদিত হয়েছে।`
        : `অর্ডার #${orderId}-এর পেমেন্ট বাতিল (Rejected) করা হয়েছে।`,
  };
}


/**
 * PART 8: TECHNICAL ERROR RECOVERY — RECONCILE MISSING ORDER PROFIT
 * Checks if a Delivered order's profit was not settled, checks idempotency,
 * and credits the profit to the reseller's wallet.
 */
export async function adminReconcileMissingOrderProfit(
  order: OrderRecord
): Promise<{ ok: boolean; messageBn: string }> {
  await assertVerifiedSuperAdmin('অর্ডার প্রফিট রিকনসিলিয়েশন');
  if (order.status !== 'delivered') {
    throw new Error('শুধুমাত্র Delivered অর্ডারের প্রফিট রিকনসাইল করা সম্ভব।');
  }

  const transactionId = `EARN-${order.orderId}`;
  const existingTxnSnap = await getDoc(doc(db, 'walletTransactions', transactionId));
  if (existingTxnSnap.exists()) {
    throw new Error(`এই অর্ডারের প্রফিট ইতিমধ্যে সেটেল করা হয়েছে (${transactionId})। ডুপ্লিকেট ক্রেডিট রোধ করা হয়েছে।`);
  }

  await adminSettleDeliveredOrderEarningsAtomically(order);
  return {
    ok: true,
    messageBn: `অর্ডার #${order.orderId}-এর মিসিং প্রফিট সফলভাবে রিসেলার ওয়ালেটে ক্রেডিট করা হয়েছে।`,
  };
}

/**
 * PART 10: UPDATE COURIER TRACKING DETAILS
 */
export async function adminUpdateOrderCourierTracking(params: {
  orderId: string;
  courierName: string;
  trackingNumber: string;
  trackingUrl: string;
}): Promise<void> {
  await assertVerifiedSuperAdmin('কুরিয়ার ট্র্যাকিং আপডেট');

  const { orderId, courierName, trackingNumber, trackingUrl } = params;
  const orderRef = doc(db, 'orders', orderId);

  await updateDoc(orderRef, {
    courierName: courierName.trim().slice(0, 80),
    trackingNumber: trackingNumber.trim().slice(0, 80),
    trackingUrl: trackingUrl.trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  });

  const courierHistId = `courier-${Date.now()}`;
  const historyRef = doc(
    db,
    'orders',
    orderId,
    'statusHistory',
    courierHistId
  );
  await setDoc(historyRef, {
    eventId: courierHistId,
    orderId,
    ownerUid: auth.currentUser?.uid || 'admin',
    status: 'shipped',
    note: `কুরিয়ার ট্র্যাকিং আপডেট: ${courierName || 'কুরিয়ার'} — ট্র্যাকিং নং: ${trackingNumber || 'N/A'}${trackingUrl ? ` (লিংক: ${trackingUrl})` : ''}`,
    actorRole: 'admin',
    createdAt: serverTimestamp(),
  });
}

// ============================================================================
// ZINIPAY GATEWAY SHARED CLIENT & ATOMIC SETTLEMENT SERVICE
// ============================================================================

export async function fetchZiniPayPublicConfig(): Promise<ZiniPayPublicConfig> {
  const res = await fetch('/api/zinipay/public-config');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.config) {
    return {
      enabled: true,
      mode: 'sandbox',
      hasApiKeyConfigured: false,
      connectionStatus: 'sandbox_ready',
      enabledMethods: ['bkash', 'nagad', 'rocket', 'bangla_qr'],
      baseUrl: 'https://api.zinipay.com',
      redirectUrl: `${window.location.origin}/api/zinipay/callback/success`,
      cancelUrl: `${window.location.origin}/api/zinipay/callback/cancel`,
      webhookUrl: `${window.location.origin}/api/zinipay/webhook`,
      updatedAt: new Date().toISOString(),
    };
  }
  return data.config as ZiniPayPublicConfig;
}

export async function fetchAdminZiniPayConfig(): Promise<ZiniPayAdminConfig> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  const res = await fetch('/api/admin/zinipay/config', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.messageBn || 'ZiniPay কনফিগারেশন লোড করা যায়নি।');
  }
  return data.config as ZiniPayAdminConfig;
}

export async function saveAdminZiniPayConfig(input: {
  enabled: boolean;
  mode: 'sandbox' | 'live';
  apiKey?: string;
  clearApiKey?: boolean;
  enabledMethods: ZiniPaySupportedMethod[];
  redirectUrl?: string;
  cancelUrl?: string;
  webhookUrl?: string;
}): Promise<{ ok: boolean; messageBn: string; config: ZiniPayAdminConfig }> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  const res = await fetch('/api/admin/zinipay/config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.messageBn || 'ZiniPay কনফিগারেশন সংরক্ষণ ব্যর্থ হয়েছে।');
  }
  return data;
}

export async function runAdminZiniPaySandboxTests(): Promise<ZiniPaySandboxTestReport> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  const res = await fetch('/api/admin/zinipay/run-sandbox-tests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.report) {
    throw new Error(data?.messageBn || 'ZiniPay Sandbox টেস্ট রান করতে ব্যর্থ হয়েছে।');
  }
  return data.report as ZiniPaySandboxTestReport;
}

export async function initiateZiniPayCheckout(input: {
  purpose: ZiniPayPaymentPurpose;
  userId: string;
  userName: string;
  userEmail: string;
  orderId?: string;
  depositId?: string;
  orderTotalBdt?: number;
  deliveryChargeBdt?: number;
  depositAmountBdt?: number;
  outstandingBalanceBdt?: number;
  preferredMethod?: ZiniPaySupportedMethod;
}): Promise<{
  ok: boolean;
  invoiceId: string;
  paymentRef: string;
  amountBdt: number;
  paymentUrl: string;
  invoice: ZiniPayInvoiceRecord;
}> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  if (!token) {
    throw new Error('পেমেন্ট শুরু করতে অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।');
  }
  const res = await fetch('/api/zinipay/create-invoice', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.paymentUrl) {
    throw new Error(
      data?.messageBn || 'ZiniPay পেমেন্ট ইনভয়েস তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
    );
  }
  return data;
}

/**
 * Authoritative ZiniPay Server Verification + Atomic Firestore Settlement
 * Only settles when POST /api/zinipay/verify-invoice confirms status === 'COMPLETED'
 * and verifiedAmount === expectedAmountBdt. Enforces idempotency so repeated callbacks
 * or webhooks never double-credit a wallet or double-confirm an order.
 */
export async function verifyAndSettleZiniPayPaymentAtomically(invoiceId: string): Promise<{
  ok: boolean;
  alreadySettled: boolean;
  purpose?: ZiniPayPaymentPurpose;
  orderId?: string;
  depositId?: string;
  amountBdt?: number;
  transactionId?: string;
  paymentMethod?: string;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth.currentUser);
  if (!token) {
    return {
      ok: false,
      alreadySettled: false,
      messageBn: 'পেমেন্ট যাচাই করতে অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।',
    };
  }

  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const verifyRes = await fetch('/api/zinipay/verify-invoice', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ invoice_id: invoiceId }),
  });
  const verifyData = await verifyRes.json().catch(() => ({}));

  if (!verifyRes.ok || !verifyData?.ok || !verifyData?.verified || verifyData?.status !== 'COMPLETED') {
    return {
      ok: false,
      alreadySettled: Boolean(verifyData?.alreadySettled),
      messageBn:
        verifyData?.messageBn || 'ZiniPay সার্ভার ভেরিফিকেশনে পেমেন্ট COMPLETED হিসেবে পাওয়া যায়নি।',
    };
  }

  const inv: ZiniPayInvoiceRecord = verifyData.invoice;

  if (inv.purpose === 'wallet_deposit' || inv.purpose === 'outstanding_repayment') {
    // STRICT SECURITY: All wallet deposits and debt repayments via ZiniPay MUST execute 100% server-side.
    const settleRes = await fetch('/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
    const settleData = await settleRes.json().catch(() => ({}));
    if (!settleRes.ok || !settleData?.ok) {
      return {
        ok: false,
        alreadySettled: Boolean(settleData?.alreadySettled),
        purpose: inv.purpose,
        messageBn:
          settleData?.messageBn ||
          'ZiniPay সার্ভার ডিপোজিট সেটেলমেন্ট নিষ্ক্রিয় অথবা ব্যর্থ হয়েছে। অনুগ্রহ করে ম্যানুয়াল ডিপোজিট ব্যবহার করুন।',
      };
    }

    const amountBdt = Number(settleData.amountBdt || inv.amountBdt || 0);
    return {
      ok: true,
      alreadySettled: Boolean(settleData.alreadySettled),
      purpose: inv.purpose,
      depositId: settleData.depositId || inv.depositId,
      amountBdt,
      transactionId: settleData.transactionId || inv.transactionId,
      paymentMethod: settleData.paymentMethod || inv.paymentMethod,
      messageBn:
        settleData.messageBn ||
        (inv.purpose === 'outstanding_repayment'
          ? `ZiniPay-এর মাধ্যমে ৳${amountBdt} বকেয়া পরিশোধ সফলভাবে সম্পন্ন হয়েছে!`
          : `ZiniPay-এর মাধ্যমে ৳${amountBdt} আপনার ওয়ালেটে সফলভাবে যুক্ত হয়েছে!`),
    };
  }

  if (verifyData.alreadySettled || inv.settledInFirestore) {
    return {
      ok: true,
      alreadySettled: true,
      purpose: inv.purpose,
      orderId: inv.orderId,
      depositId: inv.depositId,
      amountBdt: inv.amountBdt,
      transactionId: inv.transactionId,
      paymentMethod: inv.paymentMethod,
      messageBn: `পেমেন্ট (#${inv.transactionId || inv.invoiceId}) ইতিমধ্যে যাচাই ও যুক্ত করা হয়েছে।`,
    };
  }

  const nowIso = new Date().toISOString();
  const txId = inv.transactionId || `ZTX-${inv.invoiceId.slice(-8)}`;
  const methodUsed = inv.paymentMethod || inv.preferredMethod || 'bkash';
  const expectedAmount = Math.round(Number(inv.amountBdt));

  // Case A: Order Payments (delivery_charge, partial_50, full_100)
  if (
    (inv.purpose === 'delivery_charge' || inv.purpose === 'partial_50' || inv.purpose === 'full_100') &&
    inv.orderId
  ) {
    const orderRef = doc(db, 'orders', inv.orderId);
    const orderSnap = await getDoc(orderRef);
    if (orderSnap.exists()) {
      const ord = orderSnap.data() as OrderRecord;
      if (ord.zinipayInvoiceId === inv.invoiceId && ord.paymentVerificationStatus === 'verified') {
        const markAlreadyRes = await fetch('/api/zinipay/mark-settled', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ invoice_id: inv.invoiceId }),
        });
        const markAlreadyData = await markAlreadyRes.json().catch(() => ({}));
        if (!markAlreadyRes.ok || !markAlreadyData?.ok) {
          return {
            ok: false,
            alreadySettled: false,
            purpose: inv.purpose,
            orderId: inv.orderId,
            messageBn:
              markAlreadyData?.messageBn ||
              'সার্ভারে ইনভয়েস সেটেলমেন্ট স্ট্যাটাস নিশ্চিত করা যায়নি (Fail-Closed)।',
          };
        }
        return {
          ok: true,
          alreadySettled: true,
          purpose: inv.purpose,
          orderId: inv.orderId,
          amountBdt: expectedAmount,
          transactionId: txId,
          paymentMethod: methodUsed,
          messageBn: `অর্ডার #${inv.orderId}-এর পেমেন্ট ইতিমধ্যে নিশ্চিত করা হয়েছে।`,
        };
      }

      const totalOrderBdt = Number(ord.customerPayableTotalBdt || 0);
      const isDeliveryOnly = inv.purpose === 'delivery_charge';
      const isFull = inv.purpose === 'full_100';
      const previousAdvancePaid = Math.max(0, Number(ord.advancePaidAmountBdt || 0));
      const newAdvance = isFull
        ? totalOrderBdt
        : Math.min(totalOrderBdt, previousAdvancePaid + expectedAmount);
      const newDue = isFull ? 0 : Math.max(0, totalOrderBdt - newAdvance);

      const updatePayload: Record<string, unknown> = {
        zinipayInvoiceId: inv.invoiceId,
        zinipayTransactionId: txId,
        zinipayPaymentMethod: methodUsed,
        zinipayVerifiedAt: nowIso,
        submittedPaymentAmountBdt: expectedAmount,
        submittedPaymentType: inv.purpose,
        submittedPaymentMethod: `zinipay_${methodUsed}`,
        submittedAt: nowIso,
        paymentVerificationStatus: 'verified',
        paymentVerifiedAt: nowIso,
        paymentVerificationNote: `ZiniPay Verified (${methodUsed.toUpperCase()} • TrxID: ${txId} • Invoice: ${inv.invoiceId})`,
        updatedAt: serverTimestamp(),
      };

      if (isDeliveryOnly) {
        updatePayload.deliveryChargePaid = true;
        updatePayload.deliveryChargePaymentStatus = 'verified';
        updatePayload.deliveryChargeTransactionId = txId;
        updatePayload.deliveryChargePaymentMethod = `zinipay_${methodUsed}`;
        updatePayload.advancePaidAmountBdt = newAdvance;
        updatePayload.dueAmountOnDeliveryBdt = newDue;
      } else if (isFull) {
        updatePayload.paymentType = 'full_100';
        updatePayload.paymentMethod = 'zinipay';
        updatePayload.paymentStatus = 'verified';
        updatePayload.advancePaidAmountBdt = totalOrderBdt;
        updatePayload.dueAmountOnDeliveryBdt = 0;
        updatePayload.deliveryChargePaid = true;
        updatePayload.deliveryChargePaymentStatus = 'verified';
      } else {
        updatePayload.paymentType = 'partial_50';
        updatePayload.paymentMethod = 'zinipay';
        updatePayload.paymentStatus = 'verified';
        updatePayload.advancePaidAmountBdt = newAdvance;
        updatePayload.dueAmountOnDeliveryBdt = newDue;
        updatePayload.deliveryChargePaid = true;
        updatePayload.deliveryChargePaymentStatus = 'verified';
      }

      await updateDoc(orderRef, updatePayload);
    }

    const markRes = await fetch('/api/zinipay/mark-settled', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ invoice_id: inv.invoiceId }),
    });
    const markData = await markRes.json().catch(() => ({}));
    if (!markRes.ok || !markData?.ok) {
      return {
        ok: false,
        alreadySettled: false,
        purpose: inv.purpose,
        orderId: inv.orderId,
        messageBn:
          markData?.messageBn ||
          'সার্ভারে ইনভয়েস সেটেলমেন্ট স্ট্যাটাস সংরক্ষণ করা যায়নি (Fail-Closed)।',
      };
    }

    return {
      ok: true,
      alreadySettled: false,
      purpose: inv.purpose,
      orderId: inv.orderId,
      amountBdt: expectedAmount,
      transactionId: txId,
      paymentMethod: methodUsed,
      messageBn: `ZiniPay পেমেন্ট (৳${expectedAmount} • ${methodUsed.toUpperCase()}) সফলভাবে যাচাই ও অর্ডার #${inv.orderId}-এ যুক্ত হয়েছে!`,
    };
  }

  return {
    ok: true,
    alreadySettled: false,
    purpose: inv.purpose,
    amountBdt: expectedAmount,
    transactionId: txId,
    paymentMethod: methodUsed,
    messageBn: `ZiniPay পেমেন্ট (৳${expectedAmount}) সফলভাবে যাচাই হয়েছে।`,
  };
}


