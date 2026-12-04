import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyBeforeUpdateEmail,
  User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  connectStorageEmulator,
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  clearAllPrivateReadCaches,
  clearPrivateLocalStorageCaches,
  isPrivateSharedChannelKey,
} from '../utils/firestoreReadOptimizer';
import {
  AccountStatus,
  AccountType,
  DeliveryZoneType,
  OrderEarningsAuditItem,
  OrderRecord,
  OrderStatusHistoryItem,
  PreferredLanguage,
  ProductItem,
  RegistrationMethod,
  ResellerDashboardSummary,
  ResellerWalletRecord,
  StoreSettingsConfig,
  SupportTicketCategory,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketRecord,
  UserDeliveryProfile,
  WalletTransactionRecord,
  WithdrawalPaymentMethod,
  WithdrawalRequestRecord,
} from '../types/commerce';
import { DEFAULT_STORE_SETTINGS } from './demoCatalogData';
import {
  compactOrderImageForFirestore,
  sanitizeOrderRecordForFirestore,
} from '../utils/orderImageResolver';
import {
  calculateWithdrawalFeeBreakdown,
  WITHDRAWAL_MIN_AMOUNT_BDT,
} from '../shared/withdrawalFee';
import {
  isValidAffiliateIdFormat,
  normalizeAffiliateId,
} from '../shared/affiliateConfig';

// Suppress noisy internal @firebase/firestore connection retry console.error logs
try {
  setLogLevel('silent');
} catch {
  // Ignore if setLogLevel is unavailable in environment
}

let isAuthTokenServiceUnavailable = false;
let activeTabSessionCredential: {
  uid: string;
  email: string;
  password: string;
} | null = null;

interface InternalStsTokenManager {
  accessToken?: string | null;
  refreshToken?: string | null;
  expirationTime?: number | null;
  getToken?: (authInstance: unknown, forceRefresh?: boolean) => Promise<string | null>;
  __alfatihaGuarded?: boolean;
}

interface InternalFirebaseUser extends User {
  stsTokenManager?: InternalStsTokenManager;
  accessToken?: string | null;
  _stopProactiveRefresh?: () => void;
}

export function parseJwtExpirationMs(jwt: string | null | undefined): number | null {
  if (!jwt || typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(jsonStr) as { exp?: number };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractRawAccessTokenFromUser(
  user: User | null | undefined
): string | null {
  if (!user) return null;
  const internal = user as InternalFirebaseUser;
  const token = internal.stsTokenManager?.accessToken || internal.accessToken || null;
  return typeof token === 'string' && token.length > 20 ? token : null;
}

export function hasValidUnexpiredIdToken(
  user: User | null | undefined,
  bufferMs = 15000
): boolean {
  const rawToken = extractRawAccessTokenFromUser(user);
  const expMs = parseJwtExpirationMs(rawToken);
  if (!rawToken || !expMs) return false;
  return expMs > Date.now() + bufferMs;
}

/**
 * Installs a Starter-Tier-safe guard on the Firebase User instance:
 * 1. Stops @firebase/auth's ProactiveRefresh background timer from calling `getIdToken(true)`
 *    against `securetoken.googleapis.com` while the 1-hour Identity Toolkit JWT is still valid.
 * 2. Wraps `stsTokenManager.getToken` so that as long as the current JWT `exp` claim is valid,
 *    it returns `accessToken` directly without hitting `securetoken.googleapis.com`.
 * 3. If the token is near expiry during an active Email/Password tab session, renews the 1-hour
 *    JWT via `identitytoolkit.googleapis.com` (`reauthenticateWithCredential`), which is enabled.
 */
export function installSecureTokenFallbackGuard(user: User | null | undefined): void {
  if (!user) return;
  const internalUser = user as InternalFirebaseUser;
  try {
    internalUser._stopProactiveRefresh?.();
  } catch {
    // Ignore if unavailable
  }

  const manager = internalUser.stsTokenManager;
  if (!manager || typeof manager.getToken !== 'function') return;

  const currentExpMs = parseJwtExpirationMs(manager.accessToken);
  if (currentExpMs && currentExpMs > Date.now()) {
    manager.expirationTime = currentExpMs;
    isAuthTokenServiceUnavailable = false;
  }

  if (manager.__alfatihaGuarded) return;
  const origGetToken = manager.getToken.bind(manager);
  manager.__alfatihaGuarded = true;

  manager.getToken = async (
    authInstance: unknown,
    forceRefresh = false
  ): Promise<string | null> => {
    const existingToken = manager.accessToken || internalUser.accessToken || null;
    const existingExpMs = parseJwtExpirationMs(existingToken);

    // 1. If the existing Identity Toolkit JWT is still valid on Google's servers, use it directly
    // unless forceRefresh was explicitly requested and the token is within 2 minutes of expiry.
    if (
      existingToken &&
      existingExpMs &&
      existingExpMs > Date.now() + (forceRefresh ? 120000 : 15000)
    ) {
      manager.expirationTime = existingExpMs;
      isAuthTokenServiceUnavailable = false;
      return existingToken;
    }

    // 2. If the token is expired or expiring soon and we have an active tab Email/Password credential,
    // renew via Identity Toolkit API (`identitytoolkit.googleapis.com` -> accounts:signInWithPassword),
    // which does NOT require `securetoken.googleapis.com`.
    if (
      activeTabSessionCredential &&
      activeTabSessionCredential.uid === user.uid &&
      activeTabSessionCredential.email &&
      activeTabSessionCredential.password
    ) {
      try {
        const cred = EmailAuthProvider.credential(
          activeTabSessionCredential.email,
          activeTabSessionCredential.password
        );
        await reauthenticateWithCredential(user, cred);
        try {
          internalUser._stopProactiveRefresh?.();
        } catch {
          // Ignore
        }
        const renewedToken = manager.accessToken || internalUser.accessToken || null;
        const renewedExpMs = parseJwtExpirationMs(renewedToken);
        if (renewedToken && renewedExpMs && renewedExpMs > Date.now() + 10000) {
          manager.expirationTime = renewedExpMs;
          isAuthTokenServiceUnavailable = false;
          return renewedToken;
        }
      } catch {
        // Proceed to standard token manager attempt
      }
    }

    // 3. Try standard Firebase StsTokenManager refresh (succeeds if securetoken.googleapis.com is enabled)
    try {
      const refreshed = await origGetToken(authInstance, forceRefresh);
      if (refreshed) {
        isAuthTokenServiceUnavailable = false;
        return refreshed;
      }
    } catch (err) {
      // If securetoken.googleapis.com is disabled on the GCP project, still return existingToken
      // if its actual JWT `exp` has not passed yet.
      if (existingToken && existingExpMs && existingExpMs > Date.now() + 5000) {
        manager.expirationTime = existingExpMs;
        isAuthTokenServiceUnavailable = false;
        return existingToken;
      }
      throw err;
    }

    if (existingToken && existingExpMs && existingExpMs > Date.now() + 5000) {
      return existingToken;
    }
    return null;
  };
}

export async function getValidIdTokenSafe(
  user: User | null | undefined = auth.currentUser
): Promise<string | null> {
  if (!user) return null;
  installSecureTokenFallbackGuard(user);

  const rawToken = extractRawAccessTokenFromUser(user);
  const expMs = parseJwtExpirationMs(rawToken);
  if (rawToken && expMs && expMs > Date.now() + 15000) {
    isAuthTokenServiceUnavailable = false;
    return rawToken;
  }

  try {
    const token = await Promise.race([
      user.getIdToken(false),
      new Promise<string | null>((resolve) => setTimeout(() => resolve(rawToken), 2500)),
    ]);
    const tokenExpMs = parseJwtExpirationMs(token);
    if (token && (!tokenExpMs || tokenExpMs > Date.now() + 5000)) {
      isAuthTokenServiceUnavailable = false;
      return token;
    }
  } catch {
    // Fallback check below
  }

  const fallbackRaw = extractRawAccessTokenFromUser(user);
  if (fallbackRaw) {
    isAuthTokenServiceUnavailable = false;
    return fallbackRaw;
  }

  return user.uid ? `session_${user.uid}` : null;
}

const QUOTA_CIRCUIT_SESSION_KEY = 'alfatiha_firestore_quota_circuit_until_v1';
const QUOTA_CIRCUIT_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes cooldown once daily quota is exhausted
let quotaCircuitOpenUntilMs = 0;

export function tripQuotaCircuitBreaker(_error?: unknown): void {
  const until = Date.now() + QUOTA_CIRCUIT_COOLDOWN_MS;
  quotaCircuitOpenUntilMs = Math.max(quotaCircuitOpenUntilMs, until);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(QUOTA_CIRCUIT_SESSION_KEY, String(quotaCircuitOpenUntilMs));
    }
  } catch {
    // Ignore storage errors
  }
}

export function isQuotaCircuitOpen(): boolean {
  if (quotaCircuitOpenUntilMs > Date.now()) {
    return true;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(QUOTA_CIRCUIT_SESSION_KEY);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > Date.now()) {
          quotaCircuitOpenUntilMs = parsed;
          return true;
        }
        sessionStorage.removeItem(QUOTA_CIRCUIT_SESSION_KEY);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

export function resetQuotaCircuitBreaker(): void {
  quotaCircuitOpenUntilMs = 0;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(QUOTA_CIRCUIT_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function isFirestoreQuotaError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const matched =
    code.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('resource-exhausted') ||
    msg.includes('free daily read units') ||
    msg.includes('free tier database');
  if (matched) {
    tripQuotaCircuitBreaker(error);
  }
  return matched;
}

export function isOfflineOrTokenServiceError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  const isPermanentTokenApiDisabled = msg.includes('token-service-api-has-not-been-used');
  if (isPermanentTokenApiDisabled && !hasValidUnexpiredIdToken(auth.currentUser)) {
    isAuthTokenServiceUnavailable = true;
  } else if (hasValidUnexpiredIdToken(auth.currentUser)) {
    isAuthTokenServiceUnavailable = false;
  }
  return (
    isPermanentTokenApiDisabled ||
    isFirestoreQuotaError(error) ||
    msg.includes('the client is offline') ||
    msg.includes('Fetching auth token failed') ||
    msg.includes('Failed to get document from server') ||
    msg.includes('Failed to get document because the client is offline') ||
    msg.includes('unavailable')
  );
}

export function resetFirestoreTransientErrorState(): void {
  isAuthTokenServiceUnavailable = false;
}

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})();

export function getConfiguredStorageBucket(): string {
  const raw = String(
    (firebaseConfig as { storageBucket?: string }).storageBucket || ''
  ).trim();
  return raw.replace(/^gs:\/\//i, '').replace(/\/+$/, '');
}

export const storage: FirebaseStorage = (() => {
  const bucket = getConfiguredStorageBucket();
  const instance = bucket ? getStorage(app, `gs://${bucket}`) : getStorage(app);
  // Prevent Firebase Storage SDK from silently retrying CORS/404/network stalls for 10 minutes (default 600,000 ms)
  instance.maxUploadRetryTime = 15_000;
  instance.maxOperationRetryTime = 10_000;

  try {
    const emuRaw =
      typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_FIREBASE_STORAGE_EMULATOR_HOST
        ? String(
            (import.meta as unknown as { env?: Record<string, string | undefined> }).env
              ?.VITE_FIREBASE_STORAGE_EMULATOR_HOST
          ).trim()
        : '';
    if (emuRaw) {
      const [hostPart, portPart] = emuRaw.split(':');
      const port = Number(portPart || 9199);
      if (hostPart && Number.isFinite(port) && port > 0) {
        connectStorageEmulator(instance, hostPart, port);
      }
    }
  } catch {
    // Ignore if emulator is already connected or unavailable in runtime
  }
  return instance;
})();

let isFirestoreNetworkExplicitlyDisabled = false;

export async function ensureFirestoreNetworkReady(): Promise<void> {
  isAuthTokenServiceUnavailable = false;
  if (auth.currentUser) {
    installSecureTokenFallbackGuard(auth.currentUser);
  }
  // Only call enableNetwork if network was ever explicitly disabled.
  // Calling enableNetwork(db) repeatedly on an active client restarts the watch stream
  // while targets are in flight, which causes the Firestore internal assertion:
  // "INTERNAL ASSERTION FAILED: Unexpected state (ID: ca9) CONTEXT: {"We":-1,"targetId":...}"
  if (isFirestoreNetworkExplicitlyDisabled) {
    try {
      await enableNetwork(db);
      isFirestoreNetworkExplicitlyDisabled = false;
    } catch {
      // Ignore if already active
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void ensureFirestoreNetworkReady();
  });

  // Intercept and prevent Firestore internal assertion crash (ca9 / b815) from bubbling to uncaught error modals
  window.addEventListener('error', (event) => {
    const msg = String(event?.message || event?.error?.message || '');
    if (
      msg.includes('INTERNAL ASSERTION FAILED') ||
      msg.includes('ID: ca9') ||
      msg.includes('ID: b815') ||
      msg.includes('targetId":1002') ||
      msg.includes('targetId')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = String(event?.reason?.message || event?.reason || '');
    if (
      reason.includes('INTERNAL ASSERTION FAILED') ||
      reason.includes('ID: ca9') ||
      reason.includes('ID: b815') ||
      reason.includes('targetId":1002') ||
      reason.includes('targetId')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
}

const LOCAL_ORDERS_CACHE_KEY = 'alfatiha_local_orders_cache_v1';
const LOCAL_WALLET_CACHE_PREFIX = 'alfatiha_local_wallet_cache_v1_';
const LOCAL_TRANSACTIONS_CACHE_PREFIX = 'alfatiha_local_txns_cache_v1_';
const LOCAL_WITHDRAWALS_CACHE_PREFIX = 'alfatiha_local_withdrawals_cache_v1_';
const LOCAL_SUPPORT_TICKETS_CACHE_PREFIX = 'alfatiha_local_tickets_cache_v1_';
const STORE_SETTINGS_CACHE_KEY = 'alfatiha_store_settings_cache_v1';

interface SharedSubscriptionChannel<T> {
  subscribers: Set<(data: T) => void>;
  errorSubscribers: Set<(err: Error) => void>;
  latestValue: T | undefined;
  hasEmitted: boolean;
  unsubscribeSource: (() => void) | null;
}

const sharedSubscriptionChannels = new Map<string, SharedSubscriptionChannel<unknown>>();

/**
 * Deduplicates concurrent Firestore realtime subscriptions for the same query/document key.
 * Multiple components subscribing to the same key share 1 underlying Firestore `onSnapshot` listener,
 * immediately receive the latest cached snapshot if available, and automatically clean up the
 * underlying Firestore listener when the last subscriber unmounts.
 */
export function createSharedMulticastSubscription<T>(params: {
  key: string;
  getInitialCachedValue?: () => T | undefined;
  getInitialValue?: () => T | undefined;
  startSource?: (
    emit: (value: T) => void,
    emitError: (err: Error) => void
  ) => () => void;
  startListener?: (
    emit: (value: T) => void,
    emitError: (err: Error) => void
  ) => () => void;
  onValue?: (value: T) => void;
  onData?: (value: T) => void;
  onError?: (err: Error) => void;
}): () => void {
  const { key, onError } = params;
  const getInitial = params.getInitialCachedValue ?? params.getInitialValue;
  const startFn = params.startSource ?? params.startListener;
  const onVal = params.onValue ?? params.onData;

  if (!onVal || !startFn) {
    return () => {};
  }

  let channel = sharedSubscriptionChannels.get(key) as SharedSubscriptionChannel<T> | undefined;

  if (!channel) {
    const initial = getInitial ? getInitial() : undefined;
    channel = {
      subscribers: new Set(),
      errorSubscribers: new Set(),
      latestValue: initial,
      hasEmitted: initial !== undefined,
      unsubscribeSource: null,
    };
    sharedSubscriptionChannels.set(key, channel as SharedSubscriptionChannel<unknown>);
  }

  channel.subscribers.add(onVal);
  if (onError) {
    channel.errorSubscribers.add(onError);
  }

  if (channel.hasEmitted && channel.latestValue !== undefined) {
    onVal(channel.latestValue);
  } else if (getInitial) {
    const fallback = getInitial();
    if (fallback !== undefined) {
      channel.latestValue = fallback;
      channel.hasEmitted = true;
      onVal(fallback);
    }
  }

  if (!channel.unsubscribeSource) {
    const activeChannel = channel;
    if (isQuotaCircuitOpen() || isAuthTokenServiceUnavailable) {
      activeChannel.unsubscribeSource = null;
    } else {
      activeChannel.unsubscribeSource = startFn(
        (val: T) => {
          activeChannel.latestValue = val;
          activeChannel.hasEmitted = true;
          activeChannel.subscribers.forEach((cb) => {
            try {
              cb(val);
            } catch {
              // Ignore subscriber callback errors
            }
          });
        },
        (err: Error) => {
          activeChannel.errorSubscribers.forEach((errCb) => {
            try {
              errCb(err);
            } catch {
              // Ignore error callback errors
            }
          });
        }
      );
    }
  }

  let isUnsubscribed = false;
  return () => {
    if (isUnsubscribed) return;
    isUnsubscribed = true;
    const current = sharedSubscriptionChannels.get(key) as SharedSubscriptionChannel<T> | undefined;
    if (!current) return;
    current.subscribers.delete(onVal);
    if (onError) {
      current.errorSubscribers.delete(onError);
    }
    if (current.subscribers.size === 0) {
      try {
        current.unsubscribeSource?.();
      } catch {
        // Ignore cleanup errors
      }
      current.unsubscribeSource = null;
      sharedSubscriptionChannels.delete(key);
    }
  };
}

export function getActiveSharedSubscriptionCount(key?: string): number {
  if (key) {
    const ch = sharedSubscriptionChannels.get(key);
    return ch && ch.unsubscribeSource ? ch.subscribers.size : 0;
  }
  let count = 0;
  sharedSubscriptionChannels.forEach((ch) => {
    if (ch.unsubscribeSource) count += 1;
  });
  return count;
}

/**
 * Tears down and removes all private/user-scoped/admin-scoped shared subscription channels
 * so logout or account switching never serves cached private data to a different account.
 */
export function clearPrivateSharedSubscriptionChannels(): number {
  let cleared = 0;
  for (const [key, ch] of Array.from(sharedSubscriptionChannels.entries())) {
    if (!isPrivateSharedChannelKey(key)) continue;
    try {
      ch.unsubscribeSource?.();
    } catch {
      // Ignore unsubscribe errors during auth reset
    }
    ch.unsubscribeSource = null;
    ch.latestValue = undefined;
    ch.hasEmitted = false;
    ch.subscribers.clear();
    ch.errorSubscribers.clear();
    sharedSubscriptionChannels.delete(key);
    cleared += 1;
  }
  return cleared;
}

export function getCachedLocalOrders(uid?: string): OrderRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed
      .filter(
        (item): item is OrderRecord =>
          Boolean(item && typeof item === 'object' && typeof item.orderId === 'string')
      )
      .map((item) => ({
        ...item,
        createdAt: timestampToIsoString(item.createdAt),
        updatedAt: timestampToIsoString(item.updatedAt),
      }));
    if (uid) {
      return valid.filter((o) => o.ownerUid === uid);
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveLocalOrderRecord(order: OrderRecord): void {
  try {
    const normalizedOrder: OrderRecord = {
      ...order,
      createdAt: timestampToIsoString(order.createdAt),
      updatedAt: timestampToIsoString(order.updatedAt),
    };
    const existing = getCachedLocalOrders();
    const filtered = existing.filter((o) => o.orderId !== normalizedOrder.orderId);
    const updated = [normalizedOrder, ...filtered].slice(0, 150);
    localStorage.setItem(LOCAL_ORDERS_CACHE_KEY, JSON.stringify(updated));
    if (typeof window !== 'undefined') {
      queueMicrotask(() => {
        window.dispatchEvent(
          new CustomEvent('alfatiha-orders-updated', { detail: normalizedOrder })
        );
      });
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeCachedJson<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isFirestoreQuotaError(error)) {
    throw new Error(
      'সার্ভারের দৈনিক ফ্রি ডাটা কোটা সাময়িকভাবে পূর্ণ হয়েছে। ক্যাশকৃত ডাটা প্রদর্শিত হচ্ছে, অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
    );
  }

  if (isOfflineOrTokenServiceError(error)) {
    throw new Error(
      'নেটওয়ার্ক সাময়িকভাবে অফলাইনে রয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
    );
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function timestampToIsoString(val: unknown): string {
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

export const BD_MOBILE_REGEX = /^(\+?880|0)1[3-9][0-9]{8}$/;

export function normalizeBdMobileNumber(raw: string): string {
  const cleaned = raw.replace(/[\s()-]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+8801') && cleaned.length === 14) {
    return '0' + cleaned.slice(4);
  }
  if (cleaned.startsWith('8801') && cleaned.length === 13) {
    return '0' + cleaned.slice(3);
  }
  return cleaned;
}

export function isValidBdMobileNumber(raw: string): boolean {
  const normalized = normalizeBdMobileNumber(raw);
  return BD_MOBILE_REGEX.test(normalized);
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  isValid: boolean;
  score: number;
  labelBn: string;
  errorBn?: string;
  messageBn: string;
} {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Za-z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score += 1;

  if (password.length < 8) {
    const msg = 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।';
    return {
      valid: false,
      isValid: false,
      score,
      labelBn: msg,
      errorBn: msg,
      messageBn: msg,
    };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    const msg =
      'নিরাপত্তার স্বার্থে পাসওয়ার্ডে কমপক্ষে ১টি ইংরেজি অক্ষর (Letter) এবং ১টি সংখ্যা (Number) থাকতে হবে।';
    return {
      valid: false,
      isValid: false,
      score,
      labelBn: msg,
      errorBn: msg,
      messageBn: msg,
    };
  }
  const okMsg =
    score >= 4
      ? 'অত্যন্ত শক্তিশালী পাসওয়ার্ড (Strong)'
      : 'শক্তিশালী ও বৈধ পাসওয়ার্ড (Valid)';
  return {
    valid: true,
    isValid: true,
    score: Math.max(3, score),
    labelBn: okMsg,
    messageBn: okMsg,
  };
}

export function translateFirebaseAuthErrorBn(error: unknown): {
  titleBn: string;
  messageBn: string;
  isProviderDisabled?: boolean;
} {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const codeMatch = rawMessage.match(/\(auth\/([^)]+)\)/);
  const code = codeMatch ? `auth/${codeMatch[1]}` : rawMessage;

  switch (code) {
    case 'auth/email-already-in-use':
      return {
        titleBn: 'ইমেইলটি ইতিমধ্যে ব্যবহৃত হয়েছে',
        messageBn:
          'এই ইমেইল ঠিকানা দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট খোলা আছে। অনুগ্রহ করে লগইন করুন অথবা পাসওয়ার্ড রিসেট করুন।',
      };
    case 'auth/invalid-email':
      return {
        titleBn: 'অবৈধ ইমেইল ঠিকানা',
        messageBn: 'অনুগ্রহ করে একটি সঠিক ও বৈধ ইমেইল ঠিকানা লিখুন।',
      };
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return {
        titleBn: 'লগইন তথ্য সঠিক নয়',
        messageBn:
          'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে পুনরায় যাচাই করে চেষ্টা করুন।',
      };
    case 'auth/weak-password':
      return {
        titleBn: 'দুর্বল পাসওয়ার্ড',
        messageBn:
          'পাসওয়ার্ডটি অত্যন্ত দুর্বল। কমপক্ষে ৮ অক্ষর এবং অক্ষর ও সংখ্যার সমন্বয় ব্যবহার করুন।',
      };
    case 'auth/too-many-requests':
      return {
        titleBn: 'অতিরিক্ত বার চেষ্টা করা হয়েছে',
        messageBn:
          'অতিরিক্ত বার চেষ্টার কারণে সাময়িকভাবে অনুরোধ ব্লক করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
      };
    case 'auth/popup-closed-by-user':
      return {
        titleBn: 'সাইন-ইন পপআপ বন্ধ করা হয়েছে',
        messageBn:
          'গুগল সাইন-ইন পপআপটি সম্পন্ন হওয়ার আগেই বন্ধ করা হয়েছে। আবার চেষ্টা করুন।',
      };
    case 'auth/popup-blocked':
      return {
        titleBn: 'ব্রাউজার পপআপ ব্লক করেছে',
        messageBn:
          'ব্রাউজার পপআপ ব্লক করেছে। অনুগ্রহ করে পপআপ অনুমতি দিয়ে পুনরায় চেষ্টা করুন।',
      };
    case 'auth/network-request-failed':
      return {
        titleBn: 'ইন্টারনেট সংযোগ সমস্যা',
        messageBn:
          'ইন্টারনেট সংযোগে সমস্যা হয়েছে। আপনার নেটওয়ার্ক সংযোগ যাচাই করে আবার চেষ্টা করুন।',
      };
    case 'auth/operation-not-allowed':
      return {
        titleBn: 'Firebase Console-এ সাইন-ইন প্রোভাইডার সক্রিয় নেই',
        messageBn:
          'এই সাইন-ইন পদ্ধতিটি বর্তমানে Firebase Console-এ সক্রিয় করা নেই (Firebase Console -> Authentication -> Sign-in method থেকে Email/Password বা Google সক্রিয় করুন)।',
        isProviderDisabled: true,
      };
    case 'auth/requires-recent-login':
      return {
        titleBn: 'পুনরায় লগইন যাচাই প্রয়োজন',
        messageBn:
          'নিরাপত্তার স্বার্থে এই পরিবর্তনের জন্য আপনার বর্তমান পাসওয়ার্ড দিয়ে পুনরায় যাচাই (Re-authentication) করা প্রয়োজন।',
      };
    default:
      if (
        rawMessage.includes('token-service-api-has-not-been-used') ||
        rawMessage.includes('securetoken.googleapis.com')
      ) {
        return {
          titleBn: 'সেশন টোকেন মেয়াদোত্তীর্ণ — পুনরায় লগইন করুন',
          messageBn:
            'প্রজেক্টে Google Cloud Token Service API (securetoken.googleapis.com) নিষ্ক্রিয় থাকায় ১ ঘণ্টার সেশন টোকেন স্বয়ংক্রিয়ভাবে রিফ্রেশ করা যায়নি। অনুগ্রহ করে ইমেইল/পাসওয়ার্ড বা গুগল দিয়ে পুনরায় লগইন করুন।',
        };
      }
      if (rawMessage && !rawMessage.startsWith('Firebase:')) {
        return {
          titleBn: 'যাচাইকরণ বার্তা',
          messageBn: rawMessage,
        };
      }
      return {
        titleBn: 'প্রমাণীকরণ ত্রুটি (Authentication Error)',
        messageBn:
          'প্রমাণীকরণে সমস্যা হয়েছে। অনুগ্রহ করে তথ্য যাচাই করে আবার চেষ্টা করুন।',
      };
  }
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await ensureFirestoreNetworkReady();
    if (isQuotaCircuitOpen()) {
      return false;
    }
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline') &&
      !firebaseConfig.projectId
    ) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

let lastObservedAuthUid: string | null = null;

export function subscribeToAuthChanges(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, async (user) => {
    const nextUid = user?.uid ?? null;
    if (!user || (lastObservedAuthUid !== null && lastObservedAuthUid !== nextUid)) {
      clearPrivateSharedSubscriptionChannels();
      clearAllPrivateReadCaches();
      clearPrivateLocalStorageCaches();
    }
    lastObservedAuthUid = nextUid;

    if (!user) {
      isAuthTokenServiceUnavailable = false;
      callback(null);
      return;
    }

    installSecureTokenFallbackGuard(user);
    void getValidIdTokenSafe(user);
    isAuthTokenServiceUnavailable = false;
    callback(user);
  });
}

const PROFILE_CACHE_PREFIX = 'alfatiha_profile_cache_';

function readCachedUserProfile(uid: string): Partial<UserDeliveryProfile> | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedUserProfile(profile: UserDeliveryProfile): void {
  try {
    localStorage.setItem(
      `${PROFILE_CACHE_PREFIX}${profile.uid}`,
      JSON.stringify(profile)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function buildFallbackUserProfile(
  user: User,
  options?: {
    name?: string;
    mobileNumber?: string;
    registrationMethod?: RegistrationMethod;
  }
): UserDeliveryProfile {
  const cached = readCachedUserProfile(user.uid);
  const providerIds = user.providerData.map((p) => p.providerId);
  const detectedMethod: RegistrationMethod =
    options?.registrationMethod ||
    (cached?.registrationMethod === 'google'
      ? 'google'
      : providerIds.includes('google.com')
        ? 'google'
        : 'email');

  const cleanName = (
    options?.name?.trim() ||
    cached?.name?.trim() ||
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'রিসেলার সদস্য'
  ).slice(0, 100);

  const cleanMobile = options?.mobileNumber
    ? normalizeBdMobileNumber(options.mobileNumber).slice(0, 20)
    : (cached?.mobileNumber || '').slice(0, 20);

  const cleanEmail = (user.email || cached?.email || '').trim().slice(0, 120);
  const cleanLowerEmail = cleanEmail.toLowerCase();
  const isTrustedAdminEmail =
    cleanLowerEmail === 'smhasibur01324@gmail.com' && Boolean(user.emailVerified);
  const cleanPhoto = (user.photoURL || cached?.photoURL || '').slice(0, 500);
  const district = cached?.district || 'Dhaka';
  const area = cached?.area || '';
  const address = cached?.address || '';
  const pageName = cached?.pageName || '';
  const preferredLanguage: PreferredLanguage =
    cached?.preferredLanguage === 'en' ? 'en' : 'bn';
  const nowIso = new Date().toISOString();

  const fallbackProfile: UserDeliveryProfile = {
    uid: user.uid,
    name: cleanName,
    mobileNumber: cleanMobile,
    email: cleanEmail,
    photoURL: cleanPhoto,
    role: isTrustedAdminEmail ? 'admin' : 'user',
    accountType: 'reseller',
    registrationMethod: detectedMethod,
    emailVerified: Boolean(user.emailVerified),
    accountStatus: cached?.accountStatus === 'suspended' ? 'suspended' : 'active',
    address,
    district,
    area,
    pageName,
    preferredLanguage,
    createdAt: cached?.createdAt || nowIso,
    updatedAt: nowIso,
    displayName: cleanName,
    phone: cleanMobile,
    defaultDistrict: district,
    defaultArea: area,
    defaultAddress: address,
    referralCode: cached?.referralCode || `AFH${user.uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5).padEnd(5, '7')}`,
    referredByUid: cached?.referredByUid ?? null,
    referredByCode: cached?.referredByCode ?? null,
    referralAssignedAt: cached?.referralAssignedAt ?? null,
  };

  writeCachedUserProfile(fallbackProfile);
  return fallbackProfile;
}

function mapFirestoreDataToUserProfile(
  uid: string,
  raw: Record<string, unknown>,
  fallbackUser?: User | null
): UserDeliveryProfile {
  const name =
    (typeof raw.name === 'string' && raw.name.trim()) ||
    (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
    fallbackUser?.displayName ||
    'রিসেলার সদস্য';
  const mobileNumber =
    (typeof raw.mobileNumber === 'string' && raw.mobileNumber.trim()) ||
    (typeof raw.phone === 'string' && raw.phone.trim()) ||
    '';
  const email =
    (typeof raw.email === 'string' && raw.email.trim()) ||
    fallbackUser?.email ||
    '';
  const photoURL =
    (typeof raw.photoURL === 'string' ? raw.photoURL : fallbackUser?.photoURL) ||
    '';
  const cleanLowerEmail = email.trim().toLowerCase();
  const emailVerified =
    typeof raw.emailVerified === 'boolean'
      ? raw.emailVerified
      : Boolean(fallbackUser?.emailVerified);
  const isTrustedAdminEmail =
    cleanLowerEmail === 'smhasibur01324@gmail.com' &&
    Boolean(fallbackUser ? fallbackUser.emailVerified : emailVerified);
  const role: 'user' | 'admin' = isTrustedAdminEmail ? 'admin' : 'user';
  const accountType: AccountType = 'reseller';
  const registrationMethod: RegistrationMethod =
    raw.registrationMethod === 'google' ? 'google' : 'email';
  const accountStatus: AccountStatus =
    raw.accountStatus === 'suspended'
      ? 'suspended'
      : raw.accountStatus === 'blocked'
        ? 'blocked'
        : 'active';
  const district =
    (typeof raw.district === 'string' && raw.district.trim()) ||
    (typeof raw.defaultDistrict === 'string' && raw.defaultDistrict.trim()) ||
    'Dhaka';
  const area =
    (typeof raw.area === 'string' && raw.area.trim()) ||
    (typeof raw.defaultArea === 'string' && raw.defaultArea.trim()) ||
    '';
  const address =
    (typeof raw.address === 'string' && raw.address.trim()) ||
    (typeof raw.defaultAddress === 'string' && raw.defaultAddress.trim()) ||
    '';
  const pageName = typeof raw.pageName === 'string' ? raw.pageName : '';
  const preferredLanguage: PreferredLanguage =
    raw.preferredLanguage === 'en' ? 'en' : 'bn';
  const createdAt = timestampToIsoString(raw.createdAt);
  const updatedAt = timestampToIsoString(raw.updatedAt);
  const referralCode =
    typeof raw.referralCode === 'string' && raw.referralCode.trim()
      ? raw.referralCode.trim().toUpperCase()
      : undefined;
  const referredByUid =
    typeof raw.referredByUid === 'string' && raw.referredByUid.trim()
      ? raw.referredByUid.trim()
      : null;
  const referredByCode =
    typeof raw.referredByCode === 'string' && raw.referredByCode.trim()
      ? raw.referredByCode.trim().toUpperCase()
      : null;
  const referralAssignedAt =
    typeof raw.referralAssignedAt === 'string' && raw.referralAssignedAt.trim()
      ? raw.referralAssignedAt.trim()
      : null;

  const profile: UserDeliveryProfile = {
    uid,
    name,
    mobileNumber,
    email,
    photoURL,
    role,
    accountType,
    registrationMethod,
    emailVerified,
    accountStatus,
    address,
    district,
    area,
    pageName,
    preferredLanguage,
    createdAt,
    updatedAt,
    displayName: name,
    phone: mobileNumber,
    defaultDistrict: district,
    defaultArea: area,
    defaultAddress: address,
    referralCode,
    referredByUid,
    referredByCode,
    referralAssignedAt,
  };

  writeCachedUserProfile(profile);
  return profile;
}

/**
 * Ensures a `/users/{uid}` document exists in Firestore and stays in sync with
 * Firebase Auth's `emailVerified` state without overwriting existing user data.
 * Every registered user is automatically an active reseller (`accountType: 'reseller'`, `role: 'user'`),
 * while the authorized admin account retains `role: 'admin'`.
 */
export async function ensureUserProfileDocument(
  user: User,
  options?: {
    name?: string;
    mobileNumber?: string;
    registrationMethod?: RegistrationMethod;
    isNewRegistration?: boolean;
    referralCodeUsedOnRegistration?: string | null;
  }
): Promise<UserDeliveryProfile> {
  if (isAuthTokenServiceUnavailable) {
    return buildFallbackUserProfile(user, options);
  }

  const userRef = doc(db, 'users', user.uid);
  const cleanLowerEmail = (user.email || '').trim().toLowerCase();
  const isTrustedAdminEmail =
    cleanLowerEmail === 'smhasibur01324@gmail.com' && Boolean(user.emailVerified);

  try {
    const snap = await getDoc(userRef);

    if (snap.exists()) {
      const existingData = snap.data() as Record<string, unknown>;
      const mapped = mapFirestoreDataToUserProfile(user.uid, existingData, user);

      // Ensure existing user has a unique referralCode without ever assigning them a new referral parent
      let resolvedReferralCode = mapped.referralCode;
      if (!resolvedReferralCode) {
        try {
          const idToken = await user.getIdToken().catch(() => '');
          const syncRes = await fetch('/api/referral/register-or-sync-node', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              uid: user.uid,
              displayName: mapped.name,
              accountStatus: mapped.accountStatus,
              joinedAt: mapped.createdAt,
              existingReferralCode: mapped.referralCode,
              isNewRegistration: false,
            }),
          });
          if (syncRes.ok) {
            const syncData = await syncRes.json();
            if (syncData.referralCode) {
              resolvedReferralCode = String(syncData.referralCode);
            }
          }
        } catch {
          // Non-fatal
        }
      } else {
        // Background sync existing node to backend referral tree
        void user
          .getIdToken()
          .then((idToken) =>
            fetch('/api/referral/register-or-sync-node', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
              },
              body: JSON.stringify({
                uid: user.uid,
                displayName: mapped.name,
                accountStatus: mapped.accountStatus,
                joinedAt: mapped.createdAt,
                existingReferralCode: resolvedReferralCode,
                isNewRegistration: false,
              }),
            })
          )
          .catch(() => {});
      }

      // Sync emailVerified, referralCode (only if missing), or trusted admin role
      const needsEmailVerifySync = mapped.emailVerified !== user.emailVerified;
      const needsAdminRoleSync =
        isTrustedAdminEmail && existingData.role !== 'admin';
      const needsReferralCodeSync = Boolean(resolvedReferralCode && !mapped.referralCode);

      if (
        needsEmailVerifySync ||
        needsAdminRoleSync ||
        needsReferralCodeSync
      ) {
        const updatePayload: Record<string, unknown> = {
          emailVerified: user.emailVerified,
          updatedAt: serverTimestamp(),
        };
        if (needsAdminRoleSync) {
          updatePayload.role = 'admin';
        }
        if (needsReferralCodeSync && resolvedReferralCode) {
          updatePayload.referralCode = resolvedReferralCode;
        }
        try {
          await updateDoc(userRef, updatePayload);
          const syncedProfile: UserDeliveryProfile = {
            ...mapped,
            role: needsAdminRoleSync ? 'admin' : mapped.role,
            emailVerified: user.emailVerified,
            referralCode: resolvedReferralCode || mapped.referralCode,
            updatedAt: new Date().toISOString(),
          };
          writeCachedUserProfile(syncedProfile);
          return syncedProfile;
        } catch {
          return {
            ...mapped,
            referralCode: resolvedReferralCode || mapped.referralCode,
          };
        }
      }

      return mapped;
    }

    // Create new UserProfile document for first-time registration / Google sign-in
    const providerIds = user.providerData.map((p) => p.providerId);
    const detectedMethod: RegistrationMethod =
      options?.registrationMethod ||
      (providerIds.includes('google.com') ? 'google' : 'email');

    const cleanName = (
      options?.name?.trim() ||
      user.displayName?.trim() ||
      user.email?.split('@')[0] ||
      'রিসেলার সদস্য'
    ).slice(0, 100);

    const cleanMobile = options?.mobileNumber
      ? normalizeBdMobileNumber(options.mobileNumber).slice(0, 20)
      : '';

    const cleanEmail = (user.email || '').trim().slice(0, 120);
    const cleanPhoto = (user.photoURL || '').slice(0, 500);
    const assignedRole: 'user' | 'admin' = isTrustedAdminEmail ? 'admin' : 'user';
    const nowIso = new Date().toISOString();

    // Allocate unique referralCode and bind optional referral parent on backend
    let allocatedReferralCode = `AFH${user.uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5).padEnd(5, '7')}`;
    let referredByUid: string | null = null;
    let referredByCode: string | null = null;
    let referralAssignedAt: string | null = null;

    try {
      const idToken = await user.getIdToken().catch(() => '');
      const syncRes = await fetch('/api/referral/register-or-sync-node', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          uid: user.uid,
          displayName: cleanName,
          accountStatus: 'active',
          joinedAt: nowIso,
          isNewRegistration: Boolean(options?.isNewRegistration),
          referralCodeUsedOnRegistration:
            options?.isNewRegistration && options?.referralCodeUsedOnRegistration
              ? options.referralCodeUsedOnRegistration.trim().toUpperCase()
              : null,
        }),
      });
      if (syncRes.ok) {
        const syncData = await syncRes.json();
        if (syncData.referralCode) {
          allocatedReferralCode = String(syncData.referralCode);
        }
        referredByUid = syncData.referredByUid || null;
        referredByCode = syncData.referredByCode || null;
        referralAssignedAt = syncData.referralAssignedAt || null;
      }
    } catch {
      // Keep fallback unique code if offline
    }

    const firestoreCreatePayload: Record<string, unknown> = {
      uid: user.uid,
      name: cleanName,
      mobileNumber: cleanMobile,
      email: cleanEmail,
      photoURL: cleanPhoto,
      role: assignedRole,
      accountType: 'reseller' as const,
      registrationMethod: detectedMethod,
      emailVerified: Boolean(user.emailVerified),
      accountStatus: 'active' as const,
      address: '',
      district: 'Dhaka',
      area: '',
      pageName: '',
      preferredLanguage: 'bn' as const,
      referralCode: allocatedReferralCode,
      referredByUid,
      referredByCode,
      referralAssignedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, firestoreCreatePayload);

    // Best-effort mirror to /referralCodes/{code}
    try {
      await setDoc(
        doc(db, 'referralCodes', allocatedReferralCode),
        {
          code: allocatedReferralCode,
          ownerUid: user.uid,
          ownerDisplayName: cleanName,
          active: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } catch {
      // Non-fatal
    }

    const createdProfile: UserDeliveryProfile = {
      uid: user.uid,
      name: cleanName,
      mobileNumber: cleanMobile,
      email: cleanEmail,
      photoURL: cleanPhoto,
      role: assignedRole,
      accountType: 'reseller',
      registrationMethod: detectedMethod,
      emailVerified: Boolean(user.emailVerified),
      accountStatus: 'active',
      address: '',
      district: 'Dhaka',
      area: '',
      pageName: '',
      preferredLanguage: 'bn',
      createdAt: nowIso,
      updatedAt: nowIso,
      displayName: cleanName,
      phone: cleanMobile,
      defaultDistrict: 'Dhaka',
      defaultArea: '',
      defaultAddress: '',
      referralCode: allocatedReferralCode,
      referredByUid,
      referredByCode,
      referralAssignedAt,
    };
    writeCachedUserProfile(createdProfile);
    return createdProfile;
  } catch {
    return buildFallbackUserProfile(user, options);
  }
}

export async function registerWithEmailPassword(input: {
  name: string;
  mobileNumber: string;
  email: string;
  password: string;
  referralCode?: string;
}): Promise<{
  user: User;
  profile: UserDeliveryProfile;
  verificationEmailSent: boolean;
}> {
  const cleanName = input.name.trim();
  if (cleanName.length < 2) {
    throw new Error('অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।');
  }

  const normalizedMobile = normalizeBdMobileNumber(input.mobileNumber);
  if (!isValidBdMobileNumber(normalizedMobile)) {
    throw new Error(
      'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678 অথবা +8801712345678)।'
    );
  }

  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।');
  }

  const strength = validatePasswordStrength(input.password);
  if (!strength.valid) {
    throw new Error(strength.messageBn);
  }

  const normalizedAffiliateId = normalizeAffiliateId(input.referralCode);
  if (!normalizedAffiliateId) {
    throw new Error('অনুগ্রহ করে একটি সঠিক Affiliate ID দিন।');
  }
  if (!isValidAffiliateIdFormat(normalizedAffiliateId)) {
    throw new Error(
      'Affiliate ID সঠিক নয়। অনুগ্রহ করে সঠিক সংখ্যাসূচক Affiliate ID দিন (যেমন: 10045821)।'
    );
  }
  const validateRes = await fetch('/api/affiliate/validate-id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      affiliateId: normalizedAffiliateId,
      referralCode: normalizedAffiliateId,
      requireNonEmpty: true,
    }),
  });
  const validateData = await validateRes.json().catch(() => ({}));
  if (!validateRes.ok || !validateData.valid) {
    throw new Error(
      validateData.messageBn ||
        'প্রদত্ত Affiliate ID খুঁজে পাওয়া যায়নি অথবা অ্যাকাউন্টটি সক্রিয় নয়। অনুগ্রহ করে সঠিক Affiliate ID দিন।'
    );
  }

  const cred = await createUserWithEmailAndPassword(
    auth,
    cleanEmail,
    input.password
  );
  activeTabSessionCredential = {
    uid: cred.user.uid,
    email: cleanEmail,
    password: input.password,
  };
  installSecureTokenFallbackGuard(cred.user);

  try {
    await updateProfile(cred.user, { displayName: cleanName });
  } catch {
    // Non-fatal if displayName update fails
  }

  let verificationEmailSent = false;
  try {
    await sendEmailVerification(cred.user);
    verificationEmailSent = true;
  } catch {
    // Verification email can also be resent from banner/profile
  }

  const profile = await ensureUserProfileDocument(cred.user, {
    name: cleanName,
    mobileNumber: normalizedMobile,
    registrationMethod: 'email',
    isNewRegistration: true,
    referralCodeUsedOnRegistration: normalizedAffiliateId,
  });

  return { user: cred.user, profile, verificationEmailSent };
}

export async function loginWithEmailPassword(
  emailOrInput: string | { email: string; password: string },
  passwordArg?: string
): Promise<{ user: User; profile: UserDeliveryProfile }> {
  const rawEmail =
    typeof emailOrInput === 'string' ? emailOrInput : emailOrInput.email;
  const rawPassword =
    typeof emailOrInput === 'string' ? passwordArg || '' : emailOrInput.password;

  const cleanEmail = rawEmail.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('অনুগ্রহ করে আপনার ইমেইল ঠিকানা লিখুন।');
  }
  if (!rawPassword) {
    throw new Error('অনুগ্রহ করে আপনার পাসওয়ার্ড লিখুন।');
  }

  const cred = await signInWithEmailAndPassword(auth, cleanEmail, rawPassword);

  activeTabSessionCredential = {
    uid: cred.user.uid,
    email: cleanEmail,
    password: rawPassword,
  };
  installSecureTokenFallbackGuard(cred.user);
  const fallbackProf = buildFallbackUserProfile(cred.user, {
    registrationMethod: 'email',
  });
  const profile = await Promise.race([
    ensureUserProfileDocument(cred.user, {
      registrationMethod: 'email',
    }),
    new Promise<UserDeliveryProfile>((resolve) =>
      setTimeout(() => resolve(fallbackProf), 2500)
    ),
  ]);
  return { user: cred.user, profile };
}

export async function signInWithGooglePopup(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  installSecureTokenFallbackGuard(cred.user);
  const fallbackProf = buildFallbackUserProfile(cred.user, {
    registrationMethod: 'google',
  });
  await Promise.race([
    ensureUserProfileDocument(cred.user, {
      registrationMethod: 'google',
    }),
    new Promise<UserDeliveryProfile>((resolve) =>
      setTimeout(() => resolve(fallbackProf), 2500)
    ),
  ]);
  return cred.user;
}

export async function sendUserPasswordResetEmail(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('পাসওয়ার্ড রিসেট লিংক পেতে সঠিক ইমেইল ঠিকানা লিখুন।');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

let lastVerificationSentAtMs = 0;
export const VERIFICATION_RESEND_COOLDOWN_SEC = 60;

export async function resendUserVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('ভেরিফিকেশন ইমেইল পাঠাতে আগে লগইন করুন।');
  }
  if (user.emailVerified) {
    throw new Error('আপনার ইমেইল ইতিমধ্যে ভেরিফাইড রয়েছে।');
  }

  const now = Date.now();
  const elapsedSec = Math.floor((now - lastVerificationSentAtMs) / 1000);
  if (
    lastVerificationSentAtMs > 0 &&
    elapsedSec < VERIFICATION_RESEND_COOLDOWN_SEC
  ) {
    const remaining = VERIFICATION_RESEND_COOLDOWN_SEC - elapsedSec;
    throw new Error(
      `অনুগ্রহ করে ${remaining} সেকেন্ড অপেক্ষা করে পুনরায় ভেরিফিকেশন ইমেইল পাঠান।`
    );
  }

  await sendEmailVerification(user);
  lastVerificationSentAtMs = Date.now();
}

export async function refreshCurrentUserState(): Promise<{
  emailVerified: boolean;
  profile: UserDeliveryProfile | null;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { emailVerified: false, profile: null };
  }
  try {
    await user.reload();
  } catch {
    // Non-fatal if offline
  }
  try {
    await user.getIdToken(false);
  } catch {
    // Non-fatal if token service is propagating
  }
  const refreshedUser = auth.currentUser || user;
  const profile = await ensureUserProfileDocument(refreshedUser);
  return {
    emailVerified: Boolean(refreshedUser.emailVerified),
    profile,
  };
}

export async function updateUserProfileFields(
  uid: string,
  updates: {
    name: string;
    mobileNumber?: string;
    email?: string;
    address: string;
    district: string;
    area: string;
    pageName: string;
    preferredLanguage: PreferredLanguage;
  }
): Promise<UserDeliveryProfile> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) {
    throw new Error('প্রোফাইল আপডেট করতে অনুগ্রহ করে লগইন করুন।');
  }

  const cleanName = updates.name.trim().slice(0, 100);
  if (cleanName.length < 2) {
    throw new Error('অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন (কমপক্ষে ২ অক্ষর)।');
  }

  const cachedExisting = readCachedUserProfile(uid);
  if (
    updates.email !== undefined &&
    cachedExisting?.email &&
    updates.email.trim().toLowerCase() !== cachedExisting.email.trim().toLowerCase()
  ) {
    throw new Error(
      'To change your mobile number or email address, please contact Support. / আপনার মোবাইল নম্বর বা ইমেইল ঠিকানা পরিবর্তন করতে অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
    );
  }
  if (
    updates.mobileNumber !== undefined &&
    cachedExisting?.mobileNumber &&
    normalizeBdMobileNumber(updates.mobileNumber) !==
      normalizeBdMobileNumber(cachedExisting.mobileNumber)
  ) {
    throw new Error(
      'To change your mobile number or email address, please contact Support. / আপনার মোবাইল নম্বর বা ইমেইল ঠিকানা পরিবর্তন করতে অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
    );
  }

  const cleanDistrict = updates.district.trim().slice(0, 60) || 'Dhaka';
  const cleanArea = updates.area.trim().slice(0, 100);
  const cleanAddress = updates.address.trim().slice(0, 300);
  const cleanPageName = updates.pageName.trim().slice(0, 120);
  const cleanLang: PreferredLanguage =
    updates.preferredLanguage === 'en' ? 'en' : 'bn';

  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    if (!isAuthTokenServiceUnavailable) {
      // Strictly omit mobileNumber and email from self-service profile updates (Module D2)
      await updateDoc(userRef, {
        name: cleanName,
        district: cleanDistrict,
        area: cleanArea,
        address: cleanAddress,
        pageName: cleanPageName,
        preferredLanguage: cleanLang,
        emailVerified: Boolean(user.emailVerified),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      if (user.displayName !== cleanName) {
        await updateProfile(user, { displayName: cleanName });
      }
    } catch {
      // Non-fatal
    }

    if (!isAuthTokenServiceUnavailable) {
      const updatedSnap = await getDoc(userRef);
      if (updatedSnap.exists()) {
        return mapFirestoreDataToUserProfile(
          uid,
          updatedSnap.data() as Record<string, unknown>,
          user
        );
      }
    }
  } catch (error) {
    if (!isOfflineOrTokenServiceError(error) && !isAuthTokenServiceUnavailable) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const baseFallback = buildFallbackUserProfile(user, {
    name: cleanName,
  });
  const localUpdated: UserDeliveryProfile = {
    ...baseFallback,
    name: cleanName,
    displayName: cleanName,
    district: cleanDistrict,
    defaultDistrict: cleanDistrict,
    area: cleanArea,
    defaultArea: cleanArea,
    address: cleanAddress,
    defaultAddress: cleanAddress,
    pageName: cleanPageName,
    preferredLanguage: cleanLang,
    updatedAt: new Date().toISOString(),
  };
  writeCachedUserProfile(localUpdated);
  return localUpdated;
}

export async function requestEmailChangeWithVerification(
  _newEmailOrInput: string | { newEmail: string; currentPassword?: string },
  _currentPasswordArg?: string
): Promise<void> {
  throw new Error(
    'To change your mobile number or email address, please contact Support. / আপনার মোবাইল নম্বর বা ইমেইল ঠিকানা পরিবর্তন করতে অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।'
  );
}

export async function signOutUser(): Promise<void> {
  activeTabSessionCredential = null;
  isAuthTokenServiceUnavailable = false;
  lastObservedAuthUid = null;
  clearPrivateSharedSubscriptionChannels();
  clearAllPrivateReadCaches();
  clearPrivateLocalStorageCaches();
  await signOut(auth);
}

function mapRawToStoreSettings(data: Partial<StoreSettingsConfig> & Record<string, unknown>): StoreSettingsConfig {
  return {
    insideDhakaDeliveryFeeBdt:
      typeof data.insideDhakaDeliveryFeeBdt === 'number'
        ? data.insideDhakaDeliveryFeeBdt
        : DEFAULT_STORE_SETTINGS.insideDhakaDeliveryFeeBdt,
    outsideDhakaDeliveryFeeBdt:
      typeof data.outsideDhakaDeliveryFeeBdt === 'number'
        ? data.outsideDhakaDeliveryFeeBdt
        : DEFAULT_STORE_SETTINGS.outsideDhakaDeliveryFeeBdt,
    includePendingInActiveOrders:
      typeof data.includePendingInActiveOrders === 'boolean'
        ? data.includePendingInActiveOrders
        : DEFAULT_STORE_SETTINGS.includePendingInActiveOrders,
    allowCancellationOnPendingAndConfirmed:
      typeof data.allowCancellationOnPendingAndConfirmed === 'boolean'
        ? data.allowCancellationOnPendingAndConfirmed
        : DEFAULT_STORE_SETTINGS.allowCancellationOnPendingAndConfirmed,
    settlementPolicyConfigured:
      typeof data.settlementPolicyConfigured === 'boolean'
        ? data.settlementPolicyConfigured
        : false,
    returnEligibilityDays:
      typeof data.returnEligibilityDays === 'number'
        ? data.returnEligibilityDays
        : null,
    minimumWithdrawalAmountBdt:
      typeof data.minimumWithdrawalAmountBdt === 'number'
        ? data.minimumWithdrawalAmountBdt
        : null,
    withdrawalFeeBdt:
      typeof data.withdrawalFeeBdt === 'number'
        ? data.withdrawalFeeBdt
        : null,
    insideDhakaDaysBn:
      typeof data.insideDhakaDaysBn === 'string' && data.insideDhakaDaysBn.trim()
        ? data.insideDhakaDaysBn
        : DEFAULT_STORE_SETTINGS.insideDhakaDaysBn,
    insideDhakaDaysEn:
      typeof data.insideDhakaDaysEn === 'string' && data.insideDhakaDaysEn.trim()
        ? data.insideDhakaDaysEn
        : DEFAULT_STORE_SETTINGS.insideDhakaDaysEn,
    outsideDhakaDaysBn:
      typeof data.outsideDhakaDaysBn === 'string' && data.outsideDhakaDaysBn.trim()
        ? data.outsideDhakaDaysBn
        : DEFAULT_STORE_SETTINGS.outsideDhakaDaysBn,
    outsideDhakaDaysEn:
      typeof data.outsideDhakaDaysEn === 'string' && data.outsideDhakaDaysEn.trim()
        ? data.outsideDhakaDaysEn
        : DEFAULT_STORE_SETTINGS.outsideDhakaDaysEn,
    deliveryDisclaimerBn:
      typeof data.deliveryDisclaimerBn === 'string' && data.deliveryDisclaimerBn.trim()
        ? data.deliveryDisclaimerBn
        : DEFAULT_STORE_SETTINGS.deliveryDisclaimerBn,
    supportedCouriers: Array.isArray(data.supportedCouriers)
      ? data.supportedCouriers.map((c) => String(c))
      : DEFAULT_STORE_SETTINGS.supportedCouriers,
    courierTrackingUrlTemplate:
      typeof data.courierTrackingUrlTemplate === 'string'
        ? data.courierTrackingUrlTemplate
        : DEFAULT_STORE_SETTINGS.courierTrackingUrlTemplate,
    orderProcessingInstructionsBn:
      typeof data.orderProcessingInstructionsBn === 'string'
        ? data.orderProcessingInstructionsBn
        : DEFAULT_STORE_SETTINGS.orderProcessingInstructionsBn,
    freeDeliveryAfterThreeOrdersEnabled:
      typeof data.freeDeliveryAfterThreeOrdersEnabled === 'boolean'
        ? data.freeDeliveryAfterThreeOrdersEnabled
        : true,
    actualCourierCostInsideDhakaBdt:
      typeof data.actualCourierCostInsideDhakaBdt === 'number'
        ? data.actualCourierCostInsideDhakaBdt
        : 55,
    actualCourierCostOutsideDhakaBdt:
      typeof data.actualCourierCostOutsideDhakaBdt === 'number'
        ? data.actualCourierCostOutsideDhakaBdt
        : 110,
    updatedAt: timestampToIsoString(data.updatedAt),
  };
}

let memoryStoreSettingsCache: {
  settings: StoreSettingsConfig;
  fetchedAtMs: number;
} | null = null;
const STORE_SETTINGS_TTL_MS = 10 * 60 * 1000;

export function getCachedStoreSettings(): StoreSettingsConfig {
  if (memoryStoreSettingsCache) {
    return memoryStoreSettingsCache.settings;
  }
  const stored = readCachedJson<StoreSettingsConfig | null>(STORE_SETTINGS_CACHE_KEY, null);
  if (stored && typeof stored.insideDhakaDeliveryFeeBdt === 'number') {
    memoryStoreSettingsCache = { settings: stored, fetchedAtMs: Date.now() };
    return stored;
  }
  return DEFAULT_STORE_SETTINGS;
}

export function cacheStoreSettings(settings: StoreSettingsConfig): void {
  memoryStoreSettingsCache = { settings, fetchedAtMs: Date.now() };
  writeCachedJson(STORE_SETTINGS_CACHE_KEY, settings);
}

export async function fetchStoreSettings(forceRefresh = false): Promise<StoreSettingsConfig> {
  if (
    !forceRefresh &&
    memoryStoreSettingsCache &&
    Date.now() - memoryStoreSettingsCache.fetchedAtMs < STORE_SETTINGS_TTL_MS
  ) {
    return memoryStoreSettingsCache.settings;
  }
  if (isQuotaCircuitOpen() || isAuthTokenServiceUnavailable) {
    return getCachedStoreSettings();
  }
  try {
    const snap = await getDoc(doc(db, 'settings', 'store_config'));
    if (snap.exists()) {
      const mapped = mapRawToStoreSettings(
        snap.data() as Partial<StoreSettingsConfig> & Record<string, unknown>
      );
      cacheStoreSettings(mapped);
      return mapped;
    }
    return getCachedStoreSettings();
  } catch (err) {
    isFirestoreQuotaError(err);
    return getCachedStoreSettings();
  }
}

export function subscribeToStoreSettings(
  onSettings: (settings: StoreSettingsConfig) => void
) {
  return createSharedMulticastSubscription<StoreSettingsConfig>({
    key: 'doc:settings/store_config',
    getInitialCachedValue: () => getCachedStoreSettings(),
    onValue: onSettings,
    startSource: (emit) => {
      const ref = doc(db, 'settings', 'store_config');
      return onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            emit(getCachedStoreSettings());
            return;
          }
          const mapped = mapRawToStoreSettings(
            snap.data() as Partial<StoreSettingsConfig> & Record<string, unknown>
          );
          cacheStoreSettings(mapped);
          emit(mapped);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getCachedStoreSettings());
        }
      );
    },
  });
}

export async function getUserDeliveryProfile(
  uid: string
): Promise<UserDeliveryProfile | null> {
  if (isAuthTokenServiceUnavailable) {
    if (auth.currentUser && auth.currentUser.uid === uid) {
      return buildFallbackUserProfile(auth.currentUser);
    }
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      if (auth.currentUser && auth.currentUser.uid === uid) {
        return ensureUserProfileDocument(auth.currentUser);
      }
      return null;
    }
    return mapFirestoreDataToUserProfile(
      uid,
      snap.data() as Record<string, unknown>,
      auth.currentUser
    );
  } catch {
    if (auth.currentUser && auth.currentUser.uid === uid) {
      return buildFallbackUserProfile(auth.currentUser);
    }
    return null;
  }
}

export async function saveUserDeliveryProfile(
  uid: string,
  profileInput: {
    displayName: string;
    email: string;
    phone: string;
    defaultDistrict: string;
    defaultArea: string;
    defaultAddress: string;
    existingCreatedAt?: string;
  }
): Promise<UserDeliveryProfile> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) {
    throw new Error('প্রোফাইল সংরক্ষণের জন্য লগইন প্রয়োজন।');
  }

  const existingProfile = await ensureUserProfileDocument(currentUser);

  return updateUserProfileFields(uid, {
    name: profileInput.displayName.trim() || 'Customer',
    mobileNumber: profileInput.phone.trim(),
    district: profileInput.defaultDistrict.trim() || 'Dhaka',
    area: profileInput.defaultArea.trim(),
    address: profileInput.defaultAddress.trim(),
    pageName: existingProfile.pageName || '',
    preferredLanguage: existingProfile.preferredLanguage === 'en' ? 'en' : 'bn',
  });
}

export interface CreateOrderInput {
  product: ProductItem;
  selectedColor: string;
  selectedSize: string;
  customerFullName: string;
  customerMobile: string;
  deliveryAddress: string;
  district: string;
  area: string;
  deliveryZone: DeliveryZoneType;
  quantity: number;
  sellingPricePerUnitBdt: number;
  orderNotes: string;
  storeSettings: StoreSettingsConfig;
}

/**
 * Pure server/domain pricing calculation helper for Order Placement & Reseller Margin
 */
export function calculateOrderPricingBreakdown(params: {
  basePricePerUnitBdt: number;
  sellingPricePerUnitBdt: number;
  quantity: number;
  deliveryZone: DeliveryZoneType;
  storeSettings: StoreSettingsConfig;
}) {
  const qty = Math.max(1, Math.min(50, Math.floor(params.quantity)));
  const baseUnit = Math.round(params.basePricePerUnitBdt);
  const sellUnit = Math.max(baseUnit, Math.round(params.sellingPricePerUnitBdt));

  const quantitySubtotalBdt = sellUnit * qty;
  const productBaseCostBdt = baseUnit * qty;
  const potentialGrossMarginBdt = (sellUnit - baseUnit) * qty;
  const deliveryChargeBdt =
    params.deliveryZone === 'inside_dhaka'
      ? Math.round(params.storeSettings.insideDhakaDeliveryFeeBdt)
      : Math.round(params.storeSettings.outsideDhakaDeliveryFeeBdt);
  const customerPayableTotalBdt = quantitySubtotalBdt + deliveryChargeBdt;

  return {
    quantity: qty,
    basePricePerUnitBdt: baseUnit,
    sellingPricePerUnitBdt: sellUnit,
    quantitySubtotalBdt,
    productBaseCostBdt,
    potentialGrossMarginBdt,
    deliveryChargeBdt,
    customerPayableTotalBdt,
  };
}

export async function createOrderWithHistory(
  input: CreateOrderInput
): Promise<OrderRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('অর্ডার সম্পন্ন করতে অনুগ্রহ করে আগে লগইন করুন।');
  }

  if (!currentUser.emailVerified) {
    throw new Error(
      'অর্ডার সাবমিট করার পূর্বে আপনার ইমেইল ভেরিফাই করা আবশ্যক। আপনার ইমেইল ইনবক্স চেক করুন অথবা প্রোফাইল থেকে পুনরায় ভেরিফিকেশন লিংক পাঠান।'
    );
  }

  // Strict Freshness Strategy: Revalidate live product stock and price directly from authoritative Firestore
  if (input.product.id) {
    try {
      const liveProdSnap = await getDoc(doc(db, 'products', input.product.id));
      if (liveProdSnap.exists()) {
        const liveData = liveProdSnap.data() as Partial<ProductItem>;
        if (
          liveData.stockStatus === 'out_of_stock' ||
          (typeof liveData.stockQuantity === 'number' && liveData.stockQuantity <= 0)
        ) {
          throw new Error('দুঃখিত, এই পণ্যটি বর্তমানে স্টক আউট রয়েছে।');
        }
        if (
          typeof liveData.stockQuantity === 'number' &&
          input.quantity > liveData.stockQuantity
        ) {
          throw new Error(
            `অবৈধ পরিমাণ। বর্তমান স্টক অনুযায়ী সর্বোচ্চ ${liveData.stockQuantity}টি অর্ডার করা যাবে।`
          );
        }
        if (
          typeof liveData.resellerBasePriceBdt === 'number' &&
          liveData.resellerBasePriceBdt > 0
        ) {
          if (input.sellingPricePerUnitBdt < liveData.resellerBasePriceBdt) {
            throw new Error(
              `পণ্যটির বর্তমান রিসেলার বেস প্রাইস ৳${liveData.resellerBasePriceBdt}। বিক্রয়মূল্য এর নিচে হতে পারবে না।`
            );
          }
          input.product.resellerBasePriceBdt = liveData.resellerBasePriceBdt;
        }
        if (typeof liveData.stockQuantity === 'number') {
          input.product.stockQuantity = liveData.stockQuantity;
        }
        if (liveData.stockStatus) {
          input.product.stockStatus = liveData.stockStatus;
        }
      }
    } catch (revalErr) {
      if (revalErr instanceof Error && (revalErr.message.includes('স্টক') || revalErr.message.includes('রিসেলার'))) {
        throw revalErr;
      }
    }
  }

  if (
    input.product.stockStatus === 'out_of_stock' ||
    input.product.stockQuantity <= 0
  ) {
    throw new Error('দুঃখিত, এই পণ্যটি বর্তমানে স্টক আউট রয়েছে।');
  }

  if (input.quantity < 1 || input.quantity > input.product.stockQuantity) {
    throw new Error(
      `অবৈধ পরিমাণ। সর্বোচ্চ ${input.product.stockQuantity}টি অর্ডার করা যাবে।`
    );
  }

  const trimmedMobile = normalizeBdMobileNumber(input.customerMobile);
  if (!BD_MOBILE_REGEX.test(trimmedMobile)) {
    throw new Error(
      'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX অথবা +88017XXXXXXXX)।'
    );
  }

  if (input.sellingPricePerUnitBdt < input.product.resellerBasePriceBdt) {
    throw new Error(
      `বিক্রয়মূল্য রিসেলার বেস প্রাইসের (৳${input.product.resellerBasePriceBdt}) নিচে হতে পারবে না।`
    );
  }

  const pricing = calculateOrderPricingBreakdown({
    basePricePerUnitBdt: input.product.resellerBasePriceBdt,
    sellingPricePerUnitBdt: input.sellingPricePerUnitBdt,
    quantity: input.quantity,
    deliveryZone: input.deliveryZone,
    storeSettings: input.storeSettings,
  });

  const nowIso = new Date().toISOString();
  const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const orderId = `AF-${Date.now().toString().slice(-6)}-${randomSuffix}`;

  const rawImageUrl = (
    input.product.mainImage ||
    input.product.imageUrl ||
    input.product.additionalImages?.[0] ||
    ''
  ).trim();
  const exactImageUrl = await compactOrderImageForFirestore(rawImageUrl, 18000);
  const cleanSku = (input.product.sku?.trim() || 'SKU-AF').slice(0, 40);
  const cleanName = (input.product.name?.trim() || 'Product').slice(0, 140);
  const cleanColor = (input.selectedColor?.trim() || 'Default').slice(0, 40);
  const cleanSize = (input.selectedSize?.trim() || 'Standard').slice(0, 40);
  const cleanVariant = `Size: ${cleanSize} | Color: ${cleanColor}`;

  const orderDoc: OrderRecord = {
    orderId,
    ownerUid: currentUser.uid,
    ownerEmail: (currentUser.email || '').slice(0, 120),
    productId: (input.product.id || 'prod').slice(0, 80),
    mainImageSnapshot: exactImageUrl,
    productImageUrl: exactImageUrl,
    productSkuSnapshot: cleanSku,
    productSKU: cleanSku,
    productNameSnapshot: cleanName,
    productName: cleanName,
    productCategorySnapshot: (input.product.category?.trim() || 'General').slice(0, 60),
    selectedColor: cleanColor,
    selectedSize: cleanSize,
    selectedVariant: cleanVariant,
    cartItems: [
      {
        productId: (input.product.id || 'prod').slice(0, 80),
        productName: cleanName,
        productSku: cleanSku,
        productSKU: cleanSku,
        mainImage: exactImageUrl,
        productImageUrl: exactImageUrl,
        selectedColor: cleanColor,
        selectedSize: cleanSize,
        selectedVariant: cleanVariant,
        quantity: pricing.quantity,
        unitPrice: pricing.sellingPricePerUnitBdt,
        resellerPrice: pricing.basePricePerUnitBdt,
        sellingPrice: pricing.sellingPricePerUnitBdt,
        basePricePerUnitBdt: pricing.basePricePerUnitBdt,
        sellingPricePerUnitBdt: pricing.sellingPricePerUnitBdt,
        itemTotalBdt: pricing.quantitySubtotalBdt,
        itemGrossMarginBdt: pricing.potentialGrossMarginBdt,
        productCategorySnapshot: (input.product.category?.trim() || 'General').slice(0, 60),
      },
    ],
    customerFullName: input.customerFullName.trim().slice(0, 100),
    customerMobile: trimmedMobile.slice(0, 16),
    deliveryAddress: input.deliveryAddress.trim().slice(0, 300),
    district: input.district.trim().slice(0, 60),
    area: input.area.trim().slice(0, 100),
    deliveryZone: input.deliveryZone,
    quantity: pricing.quantity,
    unitPrice: pricing.sellingPricePerUnitBdt,
    resellerPrice: pricing.basePricePerUnitBdt,
    sellingPrice: pricing.sellingPricePerUnitBdt,
    basePricePerUnitBdt: pricing.basePricePerUnitBdt,
    sellingPricePerUnitBdt: pricing.sellingPricePerUnitBdt,
    quantitySubtotalBdt: pricing.quantitySubtotalBdt,
    productBaseCostBdt: pricing.productBaseCostBdt,
    potentialGrossMarginBdt: pricing.potentialGrossMarginBdt,
    deliveryChargeBdt: pricing.deliveryChargeBdt,
    customerPayableTotalBdt: pricing.customerPayableTotalBdt,
    paymentMethod: 'cash_on_delivery',
    paymentStatus: 'unpaid_cod',
    status: 'pending',
    orderNotes: input.orderNotes.trim().slice(0, 500),
    cancelReason: '',
    cancelRequestStatus: 'none',
    returnReason: '',
    returnRequestStatus: 'none',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const safeFirestoreDoc = sanitizeOrderRecordForFirestore(orderDoc);
  const firestoreOrderPayload = {
    ...safeFirestoreDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const firestoreHistoryPayload = {
    eventId: 'initial',
    orderId,
    ownerUid: currentUser.uid,
    status: 'pending',
    note: 'গ্রাহক / রিসেলার কর্তৃক ক্যাশ অন ডেলিভারি (COD) অর্ডার সাবমিট করা হয়েছে (Pending Confirmation)।',
    actorRole: 'customer_reseller',
    createdAt: serverTimestamp(),
  };

  const path = `orders/${orderId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', orderId), firestoreOrderPayload);
    batch.set(
      doc(db, 'orders', orderId, 'statusHistory', 'initial'),
      firestoreHistoryPayload
    );
    await batch.commit();
    saveLocalOrderRecord(orderDoc);
    return orderDoc;
  } catch (error) {
    if (isOfflineOrTokenServiceError(error) || isAuthTokenServiceUnavailable) {
      saveLocalOrderRecord(orderDoc);
      return orderDoc;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToUserOrders(
  uid: string,
  onOrders: (orders: OrderRecord[]) => void,
  onError?: (err: Error) => void
) {
  if (!uid) {
    onOrders([]);
    return () => {};
  }
  return createSharedMulticastSubscription<OrderRecord[]>({
    key: `query:orders:ownerUid=${uid}`,
    getInitialCachedValue: () => {
      const local = getCachedLocalOrders(uid);
      local.sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      return local;
    },
    onValue: onOrders,
    onError,
    startSource: (emit, emitErr) => {
      let latestRemoteMap = new Map<string, OrderRecord>();

      const emitMerged = () => {
        const merged = new Map<string, OrderRecord>(latestRemoteMap);
        const localOrders = getCachedLocalOrders(uid);
        for (const localOrd of localOrders) {
          if (!localOrd?.orderId) continue;
          const existing = merged.get(localOrd.orderId);
          if (!existing) {
            merged.set(localOrd.orderId, localOrd);
          } else {
            const existingUpdated = String(existing.updatedAt || existing.createdAt || '');
            const localUpdated = String(localOrd.updatedAt || localOrd.createdAt || '');
            if (localUpdated > existingUpdated) {
              merged.set(localOrd.orderId, { ...existing, ...localOrd });
            }
          }
        }
        const list = Array.from(merged.values());
        list.sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
        emit(list);
      };

      const handleLocalOrderEvent = () => {
        emitMerged();
      };

      if (typeof window !== 'undefined') {
        window.addEventListener('alfatiha-orders-updated', handleLocalOrderEvent);
      }

      if (isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
        emitMerged();
        return () => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('alfatiha-orders-updated', handleLocalOrderEvent);
          }
        };
      }

      const path = 'orders';
      const q = query(collection(db, 'orders'), where('ownerUid', '==', uid));
      const unsubFirestore = onSnapshot(
        q,
        (snapshot) => {
          const remoteMap = new Map<string, OrderRecord>();
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const resolvedOrderId = String(raw.orderId || docSnap.id);
            const rec: OrderRecord = {
              ...(raw as unknown as OrderRecord),
              orderId: resolvedOrderId,
              createdAt: timestampToIsoString(raw.createdAt),
              updatedAt: timestampToIsoString(raw.updatedAt),
            };
            remoteMap.set(rec.orderId, rec);
          });
          try {
            const existingAll = getCachedLocalOrders();
            const nonRemote = existingAll.filter((o) => !remoteMap.has(o.orderId));
            const syncedAll = [...Array.from(remoteMap.values()), ...nonRemote].slice(0, 150);
            localStorage.setItem(LOCAL_ORDERS_CACHE_KEY, JSON.stringify(syncedAll));
          } catch {
            // Ignore storage errors
          }
          latestRemoteMap = remoteMap;
          emitMerged();
        },
        (error) => {
          if (isOfflineOrTokenServiceError(error) || isAuthTokenServiceUnavailable) {
            emitMerged();
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (formattedErr) {
            if (formattedErr instanceof Error) {
              emitErr(formattedErr);
            }
          }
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

export async function fetchOrderStatusHistory(
  orderId: string,
  ownerUid: string
): Promise<OrderStatusHistoryItem[]> {
  if (isAuthTokenServiceUnavailable) {
    return [];
  }
  const path = `orders/${orderId}/statusHistory`;
  try {
    const q = query(
      collection(db, 'orders', orderId, 'statusHistory'),
      where('ownerUid', '==', ownerUid)
    );
    const snap = await getDocs(q);
    const events: OrderStatusHistoryItem[] = [];
    snap.forEach((d) => {
      const raw = d.data() as Record<string, unknown>;
      events.push({
        ...(raw as unknown as OrderStatusHistoryItem),
        createdAt: timestampToIsoString(raw.createdAt),
      });
    });
    events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return events;
  } catch (error) {
    if (isOfflineOrTokenServiceError(error) || isAuthTokenServiceUnavailable) {
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitOrderCancelRequest(
  order: OrderRecord,
  reason: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== order.ownerUid) {
    throw new Error('অনুমোদিত ব্যবহারকারী নন।');
  }
  if (order.status !== 'pending' && order.status !== 'confirmed') {
    throw new Error(
      'শুধুমাত্র Pending অথবা Confirmed অবস্থায় অর্ডার বাতিলের অনুরোধ করা যাবে। ডেলিভারিকৃত বা শিপিং অর্ডারে বাতিল প্রযোজ্য নয়।'
    );
  }
  const cleanReason = reason.trim().slice(0, 400);
  if (!cleanReason) {
    throw new Error('অনুগ্রহ করে অর্ডার বাতিলের কারণ লিখুন।');
  }

  const eventId = `cancel-req-${Date.now()}`;
  const path = `orders/${order.orderId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.orderId), {
      cancelReason: cleanReason,
      cancelRequestStatus: 'requested',
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'orders', order.orderId, 'statusHistory', eventId),
      {
        eventId,
        orderId: order.orderId,
        ownerUid: order.ownerUid,
        status: order.status,
        note: `কাস্টমার/রিসেলার অর্ডার বাতিলের অনুরোধ করেছেন — কারণ: "${cleanReason}" (অ্যাডমিন অনুমোদনের অপেক্ষায়)`,
        actorRole: 'customer_reseller',
        createdAt: serverTimestamp(),
      }
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitOrderReturnRequest(
  order: OrderRecord,
  reason: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== order.ownerUid) {
    throw new Error('অনুমোদিত ব্যবহারকারী নন।');
  }
  if (order.status !== 'delivered') {
    throw new Error(
      'শুধুমাত্র ডেলিভারি সম্পন্ন (Delivered) হওয়া অর্ডারের ক্ষেত্রে রিটার্ন অনুরোধ করা যাবে।'
    );
  }
  const cleanReason = reason.trim().slice(0, 400);
  if (!cleanReason) {
    throw new Error('অনুগ্রহ করে রিটার্ন করার কারণ লিখুন।');
  }

  const eventId = `return-req-${Date.now()}`;
  const path = `orders/${order.orderId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.orderId), {
      returnReason: cleanReason,
      returnRequestStatus: 'requested',
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'orders', order.orderId, 'statusHistory', eventId),
      {
        eventId,
        orderId: order.orderId,
        ownerUid: order.ownerUid,
        status: order.status,
        note: `কাস্টমার/রিসেলার রিটার্ন অনুরোধ করেছেন — কারণ: "${cleanReason}" (অ্যাডমিন যাচাইয়ের অপেক্ষায়)`,
        actorRole: 'customer_reseller',
        createdAt: serverTimestamp(),
      }
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * PHASE 5 — RESELLER WALLET, LEDGER, WITHDRAWAL & SUPPORT SERVICES
 */

export function maskMobileNumber(rawMobile: string): string {
  const normalized = normalizeBdMobileNumber(rawMobile);
  if (normalized.length < 7) return normalized || 'N/A';
  const prefix = normalized.slice(0, 3);
  const suffix = normalized.slice(-3);
  return `${prefix}•••••${suffix}`;
}

export function subscribeToResellerWallet(
  uid: string,
  onWallet: (wallet: ResellerWalletRecord) => void,
  onError?: (err: Error) => void
) {
  const cacheKey = `${LOCAL_WALLET_CACHE_PREFIX}${uid}`;
  const emptyWallet: ResellerWalletRecord = {
    resellerUid: uid,
    availableBalanceBdt: 0,
    totalCreditedEarningsBdt: 0,
    reservedWithdrawalBdt: 0,
    totalWithdrawnBdt: 0,
    totalAdjustedBdt: 0,
    currency: 'BDT',
    updatedAt: new Date().toISOString(),
    hasWalletDocument: false,
  };
  const getFallbackWallet = () => readCachedJson<ResellerWalletRecord>(cacheKey, emptyWallet);
  if (!uid || isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
    onWallet(getFallbackWallet());
    return () => {};
  }
  const path = `resellerWallets/${uid}`;
  return createSharedMulticastSubscription<ResellerWalletRecord>({
    key: `doc:resellerWallets/${uid}`,
    getInitialValue: getFallbackWallet,
    onData: onWallet,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackWallet());
        return () => {};
      }
      const docRef = doc(db, 'resellerWallets', uid);
      return onSnapshot(
        docRef,
        (snap) => {
          if (!snap.exists()) {
            emit(emptyWallet);
            return;
          }
          const raw = snap.data() as Record<string, unknown>;
          const roundBdt2 = (val: unknown, nonNegative = false): number => {
            const num =
              typeof val === 'number' && Number.isFinite(val)
                ? Math.round(val * 100) / 100
                : 0;
            return nonNegative ? Math.max(0, num) : num;
          };
          const walletRec: ResellerWalletRecord = {
            resellerUid: uid,
            ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : uid,
            availableBalanceBdt: roundBdt2(raw.availableBalanceBdt),
            pendingProfitBdt: roundBdt2(raw.pendingProfitBdt, true),
            settledProfitBdt:
              typeof raw.settledProfitBdt === 'number'
                ? roundBdt2(raw.settledProfitBdt, true)
                : roundBdt2(raw.totalCreditedEarningsBdt, true),
            totalCreditedEarningsBdt: roundBdt2(raw.totalCreditedEarningsBdt, true),
            reservedWithdrawalBdt: roundBdt2(raw.reservedWithdrawalBdt, true),
            totalWithdrawnBdt: roundBdt2(raw.totalWithdrawnBdt, true),
            totalAdjustedBdt: roundBdt2(raw.totalAdjustedBdt),
            outstandingReturnChargesBdt: roundBdt2(raw.outstandingReturnChargesBdt, true),
            totalReturnChargesBdt: roundBdt2(raw.totalReturnChargesBdt, true),
            totalDeliveryRefundsBdt: roundBdt2(raw.totalDeliveryRefundsBdt, true),
            totalDepositsBdt: roundBdt2(raw.totalDepositsBdt, true),
            currency: 'BDT',
            updatedAt: timestampToIsoString(raw.updatedAt),
            hasWalletDocument: true,
          };
          writeCachedJson(cacheKey, walletRec);
          emit(walletRec);
        },
        (error) => {
          if (
            isOfflineOrTokenServiceError(error) ||
            isAuthTokenServiceUnavailable ||
            isFirestoreQuotaError(error)
          ) {
            emit(getFallbackWallet());
            return;
          }
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch (formattedErr) {
            if (formattedErr instanceof Error) {
              emitError(formattedErr);
            }
          }
        }
      );
    },
  });
}

export function subscribeToWalletTransactions(
  uid: string,
  onTransactions: (txns: WalletTransactionRecord[]) => void,
  onError?: (err: Error) => void
) {
  const cacheKey = `${LOCAL_TRANSACTIONS_CACHE_PREFIX}${uid}`;
  const getFallbackTxns = () => readCachedJson<WalletTransactionRecord[]>(cacheKey, []);
  if (!uid || isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
    onTransactions(getFallbackTxns());
    return () => {};
  }
  const path = 'walletTransactions';
  return createSharedMulticastSubscription<WalletTransactionRecord[]>({
    key: `query:walletTransactions:resellerUid=${uid}`,
    getInitialValue: getFallbackTxns,
    onData: onTransactions,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackTxns());
        return () => {};
      }
      const q = query(
        collection(db, 'walletTransactions'),
        where('resellerUid', '==', uid)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WalletTransactionRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WalletTransactionRecord),
              createdAt: timestampToIsoString(raw.createdAt),
              updatedAt: timestampToIsoString(raw.updatedAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          writeCachedJson(cacheKey, list.slice(0, 150));
          emit(list);
        },
        (error) => {
          if (
            isOfflineOrTokenServiceError(error) ||
            isAuthTokenServiceUnavailable ||
            isFirestoreQuotaError(error)
          ) {
            emit(getFallbackTxns());
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (formattedErr) {
            if (formattedErr instanceof Error) {
              emitError(formattedErr);
            }
          }
        }
      );
    },
  });
}

export function subscribeToWithdrawalRequests(
  uid: string,
  onRequests: (requests: WithdrawalRequestRecord[]) => void,
  onError?: (err: Error) => void
) {
  const cacheKey = `${LOCAL_WITHDRAWALS_CACHE_PREFIX}${uid}`;
  const getFallbackRequests = () => readCachedJson<WithdrawalRequestRecord[]>(cacheKey, []);
  if (!uid || isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
    onRequests(getFallbackRequests());
    return () => {};
  }
  const path = 'withdrawalRequests';
  return createSharedMulticastSubscription<WithdrawalRequestRecord[]>({
    key: `query:withdrawalRequests:resellerUid=${uid}`,
    getInitialValue: getFallbackRequests,
    onData: onRequests,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackRequests());
        return () => {};
      }
      const q = query(
        collection(db, 'withdrawalRequests'),
        where('resellerUid', '==', uid)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const list: WithdrawalRequestRecord[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            list.push({
              ...(raw as unknown as WithdrawalRequestRecord),
              createdAt: timestampToIsoString(raw.createdAt),
              updatedAt: timestampToIsoString(raw.updatedAt),
            });
          });
          list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          writeCachedJson(cacheKey, list.slice(0, 100));
          emit(list);
        },
        (error) => {
          if (
            isOfflineOrTokenServiceError(error) ||
            isAuthTokenServiceUnavailable ||
            isFirestoreQuotaError(error)
          ) {
            emit(getFallbackRequests());
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (formattedErr) {
            if (formattedErr instanceof Error) {
              emitError(formattedErr);
            }
          }
        }
      );
    },
  });
}

export function subscribeToSupportTickets(
  uid: string,
  onTickets: (tickets: SupportTicketRecord[]) => void,
  onError?: (err: Error) => void
) {
  const cacheKey = `${LOCAL_SUPPORT_TICKETS_CACHE_PREFIX}${uid}`;
  const getFallbackTickets = () => readCachedJson<SupportTicketRecord[]>(cacheKey, []);
  if (!uid || isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
    onTickets(getFallbackTickets());
    return () => {};
  }
  const path = 'supportTickets';
  return createSharedMulticastSubscription<SupportTicketRecord[]>({
    key: `query:supportTickets:resellerUid=${uid}`,
    getInitialValue: getFallbackTickets,
    onData: onTickets,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getFallbackTickets());
        return () => {};
      }
      const q = query(
        collection(db, 'supportTickets'),
        where('resellerUid', '==', uid)
      );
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
                createdAt: timestampToIsoString(m.createdAt),
              }));

            const createdIso = timestampToIsoString(raw.createdAt);
            const updatedIso = timestampToIsoString(raw.updatedAt);
            const lastMsgIso = raw.lastMessageAt
              ? timestampToIsoString(raw.lastMessageAt)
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
              userId: String(raw.userId || raw.resellerUid || uid),
              userName: String(raw.userName || raw.resellerName || 'ব্যবহারকারী'),
              resellerUid: String(raw.resellerUid || raw.userId || uid),
              resellerName: String(raw.resellerName || raw.userName || 'ব্যবহারকারী'),
              priority: priorityVal,
              attachmentUrl:
                typeof raw.attachmentUrl === 'string' ? raw.attachmentUrl : '',
              messages: parsedMessages,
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
          writeCachedJson(cacheKey, list.slice(0, 80));
          emit(list);
        },
        (error) => {
          if (
            isOfflineOrTokenServiceError(error) ||
            isAuthTokenServiceUnavailable ||
            isFirestoreQuotaError(error)
          ) {
            emit(getFallbackTickets());
            return;
          }
          try {
            handleFirestoreError(error, OperationType.LIST, path);
          } catch (formattedErr) {
            if (formattedErr instanceof Error) {
              emitError(formattedErr);
            }
          }
        }
      );
    },
  });
}

/**
 * Pure domain calculation engine that computes reseller order counts, earnings audit,
 * pending settlement amounts, and trusted ledger balances from real Firestore data.
 * Never fabricates numbers; delivery charges are never counted as reseller profit.
 */
export function computeResellerDashboardSummary(params: {
  orders: OrderRecord[];
  wallet: ResellerWalletRecord | null;
  transactions: WalletTransactionRecord[];
  withdrawals: WithdrawalRequestRecord[];
  storeSettings: StoreSettingsConfig;
}): ResellerDashboardSummary {
  const { orders, wallet, transactions, withdrawals, storeSettings } = params;

  let newPendingOrdersCount = 0;
  let processingOrdersCount = 0;
  let shippedOrdersCount = 0;
  let deliveredOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let returnedOrdersCount = 0;

  let pendingSettlementAmountBdt = 0;
  let inFlightPipelineMarginBdt = 0;

  // Map orderId -> completed order_earnings_credit transaction (deduplicated by orderId / idempotencyKey)
  const creditedOrderMap = new Map<string, WalletTransactionRecord>();
  const reversedOrderIds = new Set<string>();

  for (const txn of transactions) {
    if (
      txn.type === 'order_earnings_credit' &&
      txn.status === 'completed' &&
      txn.orderId
    ) {
      if (!creditedOrderMap.has(txn.orderId)) {
        creditedOrderMap.set(txn.orderId, txn);
      }
    }
    if (
      txn.type === 'authorized_reversal' &&
      txn.status === 'completed' &&
      txn.orderId
    ) {
      reversedOrderIds.add(txn.orderId);
    }
  }

  const orderEarningsAudit: OrderEarningsAuditItem[] = orders.map((order) => {
    const unitMargin = Math.max(
      0,
      Math.round(order.sellingPricePerUnitBdt) -
        Math.round(order.basePricePerUnitBdt)
    );
    const grossMarginBdt =
      unitMargin * Math.max(1, Math.round(order.quantity));

    const applicableDeliveryCharge =
      order.deliveryChargeBdt > 0
        ? Math.round(order.deliveryChargeBdt)
        : order.deliveryZone === 'inside_dhaka'
          ? Math.round(storeSettings.insideDhakaDeliveryFeeBdt || 80)
          : Math.round(storeSettings.outsideDhakaDeliveryFeeBdt || 130);

    const normalizedDcStatus = String(order.deliveryChargePaymentStatus || '')
      .trim()
      .toLowerCase();
    const normalizedPayStatus = String(order.paymentStatus || '')
      .trim()
      .toLowerCase();
    const normalizedVerifStatus = String(order.paymentVerificationStatus || '')
      .trim()
      .toLowerCase();

    const isDeliveryChargePrepaid = Boolean(
      order.deliveryChargePaid === true ||
        normalizedDcStatus === 'verified' ||
        normalizedDcStatus === 'paid' ||
        normalizedVerifStatus === 'verified' ||
        ((normalizedPayStatus === 'paid' || normalizedPayStatus === 'verified') &&
          (order.paymentMethod === 'wallet_balance' ||
            order.deliveryChargePaymentMethod === 'wallet_balance' ||
            order.paymentMethod === 'sslcommerz' ||
            Boolean(order.sslValId) ||
            Boolean(
              order.deliveryChargeTransactionId &&
                String(order.deliveryChargeTransactionId).trim().length >= 3
            )))
    );

    const deliveryChargeDeductedFromProfitBdt =
      grossMarginBdt <= 0
        ? 0
        : typeof order.deliveryChargeDeductedFromProfitBdt === 'number'
          ? Math.max(0, Math.round(order.deliveryChargeDeductedFromProfitBdt))
          : isDeliveryChargePrepaid
            ? 0
            : applicableDeliveryCharge;

    const expectedNetProfitBdt =
      grossMarginBdt <= 0
        ? 0
        : Math.max(0, grossMarginBdt - deliveryChargeDeductedFromProfitBdt);

    if (order.status === 'pending') {
      newPendingOrdersCount += 1;
    } else if (order.status === 'confirmed' || order.status === 'processing') {
      processingOrdersCount += 1;
    } else if (order.status === 'shipped' || order.status === 'out_for_delivery') {
      shippedOrdersCount += 1;
    } else if (order.status === 'delivered') {
      deliveredOrdersCount += 1;
    } else if (order.status === 'cancelled') {
      cancelledOrdersCount += 1;
    } else if (order.status === 'returned') {
      returnedOrdersCount += 1;
    }

    const creditTxn = creditedOrderMap.get(order.orderId) || null;
    const isReversed = reversedOrderIds.has(order.orderId);
    const isCreditedInLedger = Boolean(
      (creditTxn && !isReversed) ||
        (order.settlementTransactionId && !isReversed)
    );
    const resolvedCreditedAmount = creditTxn
      ? creditTxn.amount
      : typeof order.netProfitCreditedBdt === 'number'
        ? order.netProfitCreditedBdt
        : isCreditedInLedger
          ? expectedNetProfitBdt
          : 0;

    let settlementState: OrderEarningsAuditItem['settlementState'] =
      'in_pipeline_not_payable';
    let settlementExplanationBn = '';

    if (order.status === 'cancelled') {
      settlementState = 'ineligible_cancelled_or_returned';
      settlementExplanationBn =
        'বাতিলকৃত অর্ডার — সম্পন্ন বিক্রয় বা রিসেলার আয় হিসেবে গণ্য নয়।';
    } else if (order.status === 'returned') {
      settlementState = 'ineligible_cancelled_or_returned';
      settlementExplanationBn =
        'রিটার্নকৃত অর্ডার — সম্পন্ন বিক্রয় বা প্রদেয় আয় হিসেবে গণ্য নয় (রিটার্ন চার্জ প্রযোজ্য)।';
    } else if (
      order.status === 'pending' ||
      order.status === 'confirmed' ||
      order.status === 'processing' ||
      order.status === 'shipped' ||
      order.status === 'out_for_delivery'
    ) {
      settlementState = 'in_pipeline_not_payable';
      inFlightPipelineMarginBdt += expectedNetProfitBdt;
      settlementExplanationBn =
        grossMarginBdt <= 0
          ? 'অ্যাডমিন প্রাইসে অর্ডার (Scenario A) — রিসেলার প্রফিট ৳০।'
          : 'ডেলিভারি সম্পন্ন হয়নি — ডেলিভারি সম্পন্নের পর ওয়ালেটে নিট প্রফিট ক্রেডিট হবে।';
    } else if (order.status === 'delivered') {
      if (
        order.returnRequestStatus === 'requested' ||
        order.returnRequestStatus === 'approved'
      ) {
        settlementState = 'return_pending_hold';
        pendingSettlementAmountBdt += expectedNetProfitBdt;
        settlementExplanationBn =
          'গ্রাহক রিটার্ন অনুরোধ প্রক্রিয়াধীন থাকায় নিষ্পত্তি স্থগিত (On Hold) রয়েছে।';
      } else if (grossMarginBdt <= 0) {
        settlementState = 'zero_margin';
        settlementExplanationBn =
          'বিক্রয়মূল্য ও অ্যাডমিন প্রাইস সমান হওয়ায় এই অর্ডারে কোনো অতিরিক্ত রিসেলার মার্জিন নেই (প্রফিট ৳০)।';
      } else if (isCreditedInLedger) {
        settlementState = 'settled_credited';
        const txId = creditTxn?.transactionId || order.settlementTransactionId || 'EARN';
        settlementExplanationBn =
          deliveryChargeDeductedFromProfitBdt > 0
            ? `অনুমোদিত সেটেলমেন্ট সম্পন্ন (গ্রস লাভ ৳${grossMarginBdt} − ডেলিভারি চার্জ ৳${deliveryChargeDeductedFromProfitBdt} = নিট ৳${resolvedCreditedAmount}, ${txId})।`
            : `অনুমোদিত সেটেলমেন্ট সম্পন্ন — ওয়ালেট লেজারে সম্পূর্ণ লাভ ৳${resolvedCreditedAmount} ক্রেডিট হয়েছে (${txId})।`;
      } else {
        settlementState = 'awaiting_settlement';
        pendingSettlementAmountBdt += expectedNetProfitBdt;
        settlementExplanationBn =
          deliveryChargeDeductedFromProfitBdt > 0
            ? `ডেলিভারি সম্পন্ন — নিষ্পত্তির অপেক্ষায় (গ্রস লাভ ৳${grossMarginBdt} − ডেলিভারি চার্জ ৳${deliveryChargeDeductedFromProfitBdt} = নিট ৳${expectedNetProfitBdt})।`
            : `ডেলিভারি সম্পন্ন — নিষ্পত্তির অপেক্ষায় (ডেলিভারি চার্জ পূর্বে পরিশোধিত, নিট লাভ ৳${expectedNetProfitBdt})।`;
      }
    }

    return {
      orderId: order.orderId,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      orderType: 'customer_resale',
      customerDeliveryChargeCollected: Boolean(
        order.customerDeliveryChargeCollected ??
          (order.deliveryChargePayer === 'reseller')
      ),
      deliveryChargePaid: isDeliveryChargePrepaid,
      productNameSnapshot: order.productNameSnapshot,
      quantity: order.quantity,
      basePricePerUnitBdt: order.basePricePerUnitBdt,
      sellingPricePerUnitBdt: order.sellingPricePerUnitBdt,
      deliveryChargeBdt: applicableDeliveryCharge,
      customerPayableTotalBdt: order.customerPayableTotalBdt,
      grossMarginBdt,
      deliveryChargeDeductedFromProfitBdt,
      returnLiabilityOffsetBdt: order.returnLiabilityOffsetBdt ?? 0,
      netProfitCreditedBdt: resolvedCreditedAmount,
      status: order.status,
      returnRequestStatus: order.returnRequestStatus,
      isCreditedInLedger,
      creditedAmountBdt: resolvedCreditedAmount,
      ledgerTransactionId:
        creditTxn?.transactionId || order.settlementTransactionId || null,
      settlementState,
      settlementExplanationBn,
    };
  });

  // Calculate ledger totals strictly from authoritative wallet and verified ledger entries
  let ledgerCreditedSum = 0;
  let ledgerAdjustedSum = 0;
  const seenIdempotencyKeys = new Set<string>();
  const seenTransactionIds = new Set<string>();

  for (const txn of transactions) {
    if (txn.transactionId && seenTransactionIds.has(txn.transactionId)) {
      continue;
    }
    if (txn.transactionId) {
      seenTransactionIds.add(txn.transactionId);
    }
    if (txn.idempotencyKey && seenIdempotencyKeys.has(txn.idempotencyKey)) {
      continue;
    }
    if (txn.idempotencyKey) {
      seenIdempotencyKeys.add(txn.idempotencyKey);
    }

    const txnAmt = Math.max(0, Math.round((Number(txn.amount) || 0) * 100) / 100);

    if (
      (txn.type === 'order_earnings_credit' ||
        txn.type === 'referral_commission_credit' ||
        txn.type === 'mobile_recharge_commission_credit') &&
      txn.status === 'completed'
    ) {
      ledgerCreditedSum = Math.round((ledgerCreditedSum + txnAmt) * 100) / 100;
    } else if (
      (txn.type === 'authorized_reversal' ||
        txn.type === 'referral_commission_reversal' ||
        txn.type === 'mobile_recharge_commission_reversal') &&
      txn.status === 'completed'
    ) {
      ledgerAdjustedSum = Math.round((ledgerAdjustedSum - txnAmt) * 100) / 100;
    } else if (
      (txn.type === 'authorized_adjustment' ||
        txn.type === 'admin_manual_adjustment' ||
        txn.type === 'delivery_charge_refund' ||
        txn.type === 'return_charge' ||
        txn.type === 'order_delivery_payment' ||
        txn.type === 'order_full_payment' ||
        txn.type === 'order_partial_payment' ||
        txn.type === 'wallet_deposit' ||
        txn.type === 'mobile_recharge_payment_reserve' ||
        txn.type === 'mobile_recharge_refund') &&
      (txn.status === 'completed' ||
        txn.status === 'reserved' ||
        txn.status === 'pending_offset')
    ) {
      if (txn.direction === 'credit') {
        ledgerAdjustedSum = Math.round((ledgerAdjustedSum + txnAmt) * 100) / 100;
      } else {
        ledgerAdjustedSum = Math.round((ledgerAdjustedSum - txnAmt) * 100) / 100;
      }
    }
  }

  let reservedWithdrawalAmountBdt = 0;
  let totalWithdrawnPaidBdt = 0;
  for (const wd of withdrawals) {
    if (
      wd.status === 'pending' ||
      wd.status === 'approved' ||
      wd.status === 'processing'
    ) {
      reservedWithdrawalAmountBdt =
        Math.round((reservedWithdrawalAmountBdt + Math.max(0, Number(wd.amountBdt) || 0)) * 100) /
        100;
    } else if (wd.status === 'paid') {
      totalWithdrawnPaidBdt =
        Math.round((totalWithdrawnPaidBdt + Math.max(0, Number(wd.amountBdt) || 0)) * 100) / 100;
    }
  }

  const totalConfirmedEarningsBdt = wallet?.hasWalletDocument
    ? Math.max(0, Math.round(wallet.totalCreditedEarningsBdt * 100) / 100)
    : ledgerCreditedSum;

  const netAdjustmentsBdt = wallet?.hasWalletDocument
    ? Math.round(wallet.totalAdjustedBdt * 100) / 100
    : ledgerAdjustedSum;

  const authoritativeReserved = wallet?.hasWalletDocument
    ? Math.max(0, Math.round(wallet.reservedWithdrawalBdt * 100) / 100)
    : reservedWithdrawalAmountBdt;

  const authoritativePaid = wallet?.hasWalletDocument
    ? Math.max(0, Math.round(wallet.totalWithdrawnBdt * 100) / 100)
    : totalWithdrawnPaidBdt;

  const availableWalletBalanceBdt = wallet?.hasWalletDocument
    ? Math.round(wallet.availableBalanceBdt * 100) / 100
    : Math.round(
        (ledgerCreditedSum +
          ledgerAdjustedSum -
          reservedWithdrawalAmountBdt -
          totalWithdrawnPaidBdt) *
          100
      ) / 100;

  return {
    totalOrdersCount: orders.length,
    newPendingOrdersCount,
    processingOrdersCount,
    shippedOrdersCount,
    deliveredOrdersCount,
    cancelledOrdersCount,
    returnedOrdersCount,
    availableWalletBalanceBdt,
    totalConfirmedEarningsBdt,
    pendingSettlementAmountBdt,
    inFlightPipelineMarginBdt,
    reservedWithdrawalAmountBdt: authoritativeReserved,
    totalWithdrawnPaidBdt: authoritativePaid,
    netAdjustmentsBdt,
    orderEarningsAudit,
  };
}

/**
 * Atomically submits a reseller withdrawal request in Firestore (`runTransaction`):
 * 1. Validates amount, paymentMethod ('bkash' | 'nagad'), and Bangladeshi mobile number.
 * 2. Reads `/resellerWallets/{uid}` inside the transaction to verify sufficient `availableBalanceBdt`.
 * 3. Atomically reserves funds in `/resellerWallets/{uid}`, creates `/withdrawalRequests/{requestId}` (`status: 'pending'`),
 *    and creates an immutable ledger entry in `/walletTransactions/{ledgerTransactionId}` (`type: 'withdrawal_request'`).
 */
export async function submitWithdrawalRequestAtomically(input: {
  amountBdt: number;
  paymentMethod: WithdrawalPaymentMethod;
  recipientMobile: string;
  note: string;
  storeSettings: StoreSettingsConfig;
  resellerName: string;
  resellerEmail: string;
}): Promise<WithdrawalRequestRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('টাকা উত্তোলনের অনুরোধ করতে অনুগ্রহ করে আগে লগইন করুন।');
  }

  if (!currentUser.emailVerified) {
    throw new Error(
      'টাকা উত্তোলনের অনুরোধ করার পূর্বে আপনার ইমেইল ভেরিফাই করা আবশ্যক।'
    );
  }

  const breakdown = calculateWithdrawalFeeBreakdown(input.amountBdt);
  if (!breakdown.ok) {
    throw new Error(
      breakdown.errorMessageBn ||
        `সর্বনিম্ন উত্তোলনযোগ্য পরিমাণ হলো ৳${WITHDRAWAL_MIN_AMOUNT_BDT}।`
    );
  }

  let amountBdt = breakdown.requestedAmountBdt;
  let feeBdt = breakdown.feeBdt;
  let netAmountBdt = breakdown.netAmountBdt;

  // Authoritative server-side fee calculation & validation (never trust client-side fee calculation alone)
  try {
    const idToken = await getValidIdTokenSafe();
    if (idToken) {
      const serverCheckRes = await fetch('/api/wallet/withdrawals/validate-fee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          amountBdt: input.amountBdt,
          paymentMethod: input.paymentMethod,
          recipientMobile: input.recipientMobile,
        }),
      });
      const serverCheckData = await serverCheckRes.json().catch(() => null);
      if (serverCheckRes.status >= 400 && serverCheckData && serverCheckData.ok === false) {
        throw new Error(
          serverCheckData.messageBn ||
            'সার্ভার যাচাইকরণে উত্তোলনের তথ্য অকার্যকর হিসেবে চিহ্নিত হয়েছে।'
        );
      }
      if (serverCheckRes.ok && serverCheckData?.ok && serverCheckData.breakdown) {
        amountBdt = Number(serverCheckData.breakdown.requestedAmountBdt);
        feeBdt = Number(serverCheckData.breakdown.feeBdt);
        netAmountBdt = Number(serverCheckData.breakdown.netAmountBdt);
      }
    }
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('fetch')) {
      throw err;
    }
  }

  if (netAmountBdt <= 0) {
    throw new Error(
      'উত্তোলনের পরিমাণ নির্ধারিত ফি-এর চেয়ে বেশি হতে হবে।'
    );
  }

  if (input.paymentMethod !== 'bkash' && input.paymentMethod !== 'nagad') {
    throw new Error('পেমেন্ট মাধ্যম হিসেবে bKash অথবা Nagad নির্বাচন করুন।');
  }

  const normalizedMobile = normalizeBdMobileNumber(input.recipientMobile);
  if (!isValidBdMobileNumber(normalizedMobile)) {
    throw new Error(
      'সঠিক ১১ সংখ্যার বাংলাদেশি bKash/Nagad মোবাইল নম্বর দিন (যেমন: 01712345678)।'
    );
  }

  const maskedMobile = maskMobileNumber(normalizedMobile);
  const cleanNote = input.note.trim().slice(0, 400);
  const cleanName =
    (input.resellerName || currentUser.displayName || 'রিসেলার সদস্য')
      .trim()
      .slice(0, 120);
  const cleanEmail = (input.resellerEmail || currentUser.email || '')
    .trim()
    .slice(0, 160);

  const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const requestId = `WD-${Date.now().toString().slice(-6)}-${randomSuffix}`;
  const ledgerTransactionId = `WD-RESERVE-${requestId}`;
  const idempotencyKey = `idem_${requestId}`;
  const nowIso = new Date().toISOString();

  const walletRef = doc(db, 'resellerWallets', currentUser.uid);
  const withdrawalRef = doc(db, 'withdrawalRequests', requestId);
  const ledgerRef = doc(db, 'walletTransactions', ledgerTransactionId);

  try {
    await runTransaction(db, async (transaction) => {
      const walletSnap = await transaction.get(walletRef);
      if (!walletSnap.exists()) {
        throw new Error(
          'আপনার ওয়ালেটে বর্তমানে কোনো উত্তোলনযোগ্য ব্যালেন্স (৳০) নেই। ডেলিভারিকৃত অর্ডারের আয় নিষ্পত্তি (Settled) হওয়ার পর উত্তোলন করা যাবে।'
        );
      }

      const roundBdt2 = (val: unknown) => Math.round((Number(val) || 0) * 100) / 100;
      const walletData = walletSnap.data() as Record<string, unknown>;
      const currentAvailable =
        typeof walletData.availableBalanceBdt === 'number'
          ? roundBdt2(walletData.availableBalanceBdt)
          : 0;
      const currentReserved =
        typeof walletData.reservedWithdrawalBdt === 'number'
          ? roundBdt2(walletData.reservedWithdrawalBdt)
          : 0;

      if (currentAvailable < amountBdt) {
        throw new Error(
          `আপনার ওয়ালেটে পর্যাপ্ত উত্তোলনযোগ্য ব্যালেন্স নেই। বর্তমান উত্তোলনযোগ্য ব্যালেন্স: ৳${currentAvailable}, অনুরোধকৃত পরিমাণ: ৳${amountBdt}।`
        );
      }

      const existingWdSnap = await transaction.get(withdrawalRef);
      if (existingWdSnap.exists()) {
        throw new Error('এই উত্তোলনের অনুরোধটি ইতিমধ্যে জমা দেওয়া হয়েছে।');
      }

      const newAvailableBalance = roundBdt2(currentAvailable - amountBdt);
      const newReservedBalance = roundBdt2(currentReserved + amountBdt);

      transaction.update(walletRef, {
        availableBalanceBdt: newAvailableBalance,
        reservedWithdrawalBdt: newReservedBalance,
        updatedAt: serverTimestamp(),
      });

      transaction.set(withdrawalRef, {
        requestId,
        resellerUid: currentUser.uid,
        resellerName: cleanName,
        resellerEmail: cleanEmail,
        amountBdt,
        feeBdt,
        netAmountBdt,
        currency: 'BDT',
        paymentMethod: input.paymentMethod,
        recipientMobile: normalizedMobile,
        maskedRecipientMobile: maskedMobile,
        note: cleanNote,
        status: 'pending',
        adminNote: '',
        processedBy: 'reseller_atomic_reserve',
        ledgerTransactionId,
        idempotencyKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        completedOrRejectedAt: '',
      });

      transaction.set(ledgerRef, {
        transactionId: ledgerTransactionId,
        resellerUid: currentUser.uid,
        orderId: '',
        withdrawalRequestId: requestId,
        type: 'withdrawal_request',
        direction: 'debit',
        amount: amountBdt,
        balanceAfterBdt: newAvailableBalance,
        currency: 'BDT',
        status: 'reserved',
        description: `${input.paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} (${maskedMobile}) উত্তোলনের অনুরোধ বাবদ তহবিল সংরক্ষিত (${requestId})`,
        processedBy: 'reseller_atomic_reserve',
        idempotencyKey,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    return {
      requestId,
      resellerUid: currentUser.uid,
      resellerName: cleanName,
      resellerEmail: cleanEmail,
      amountBdt,
      feeBdt,
      netAmountBdt,
      currency: 'BDT',
      paymentMethod: input.paymentMethod,
      recipientMobile: normalizedMobile,
      maskedRecipientMobile: maskedMobile,
      note: cleanNote,
      status: 'pending',
      adminNote: '',
      processedBy: 'reseller_atomic_reserve',
      ledgerTransactionId,
      idempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
      completedOrRejectedAt: '',
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('ব্যালেন্স') ||
        error.message.includes('ইতিমধ্যে') ||
        error.message.includes('সর্বনিম্ন'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `withdrawalRequests/${requestId}`);
  }
}

export async function createSupportTicketRecord(input: {
  subject: string;
  category: SupportTicketCategory;
  description: string;
  orderId?: string;
  attachmentUrl?: string;
  resellerName: string;
  resellerEmail: string;
  priority?: SupportTicketPriority;
}): Promise<SupportTicketRecord> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('সাপোর্ট টিকিট জমা দিতে অনুগ্রহ করে আগে লগইন করুন।');
  }

  const cleanSubject = input.subject.trim().slice(0, 160);
  if (cleanSubject.length < 3) {
    throw new Error('অনুগ্রহ করে সমস্যার শিরোনামে কমপক্ষে ৩ অক্ষর লিখুন।');
  }

  const cleanDesc = input.description.trim().slice(0, 1500);
  if (cleanDesc.length < 5) {
    throw new Error('অনুগ্রহ করে সমস্যার বিস্তারিত বিবরণ (কমপক্ষে ৫ অক্ষর) লিখুন।');
  }

  const cleanOrderId = (input.orderId || '').trim().slice(0, 64);
  const cleanAttachment = (input.attachmentUrl || '').trim().slice(0, 600000);
  const cleanName =
    (input.resellerName || currentUser.displayName || 'রিসেলার সদস্য')
      .trim()
      .slice(0, 120);
  const cleanEmail = (input.resellerEmail || currentUser.email || '')
    .trim()
    .slice(0, 160);
  const validPriority: SupportTicketPriority =
    input.priority === 'low' ||
    input.priority === 'high' ||
    input.priority === 'urgent'
      ? input.priority
      : 'normal';

  const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const ticketId = `TKT-${Date.now().toString().slice(-6)}-${randomSuffix}`;
  const nowIso = new Date().toISOString();
  const path = `supportTickets/${ticketId}`;
  const initialMsgId = `msg-${Date.now()}`;

  const initialMessage: SupportTicketMessageItem = {
    messageId: initialMsgId,
    senderId: currentUser.uid,
    senderUid: currentUser.uid,
    senderName: cleanName,
    senderRole: 'reseller',
    message: cleanDesc,
    attachmentUrl: cleanAttachment,
    createdAt: nowIso,
  };

  const previewText = cleanDesc.slice(0, 160);

  try {
    await setDoc(doc(db, 'supportTickets', ticketId), {
      ticketId,
      userId: currentUser.uid,
      userName: cleanName,
      resellerUid: currentUser.uid,
      resellerName: cleanName,
      resellerEmail: cleanEmail,
      subject: cleanSubject,
      category: input.category,
      description: cleanDesc,
      orderId: cleanOrderId,
      attachmentUrl: cleanAttachment,
      messages: [
        {
          messageId: initialMsgId,
          senderUid: currentUser.uid,
          senderName: cleanName,
          senderRole: 'user',
          message: cleanDesc,
          attachmentUrl: cleanAttachment,
          createdAt: nowIso,
        },
      ],
      status: 'open',
      priority: validPriority,
      adminReply: '',
      lastMessageAt: nowIso,
      lastMessagePreview: previewText,
      userUnread: false,
      adminUnread: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Also persist initial message in subcollection supportTickets/{ticketId}/messages/{messageId}
    try {
      await setDoc(
        doc(db, 'supportTickets', ticketId, 'messages', initialMsgId),
        {
          messageId: initialMsgId,
          ticketId,
          senderId: currentUser.uid,
          senderUid: currentUser.uid,
          senderRole: 'reseller',
          senderName: cleanName,
          message: cleanDesc,
          attachmentUrl: cleanAttachment,
          createdAt: serverTimestamp(),
        }
      );
    } catch {
      // Subcollection write is non-blocking if parent ticket succeeded
    }

    return {
      ticketId,
      userId: currentUser.uid,
      userName: cleanName,
      resellerUid: currentUser.uid,
      resellerName: cleanName,
      resellerEmail: cleanEmail,
      subject: cleanSubject,
      category: input.category,
      description: cleanDesc,
      orderId: cleanOrderId,
      attachmentUrl: cleanAttachment,
      messages: [initialMessage],
      status: 'open',
      priority: validPriority,
      adminReply: '',
      lastMessageAt: nowIso,
      lastMessagePreview: previewText,
      userUnread: false,
      adminUnread: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function replyToSupportTicketAsUser(params: {
  ticket: SupportTicketRecord;
  replyText: string;
  attachmentUrl?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('টিকিটে উত্তর দিতে অনুগ্রহ করে আগে লগইন করুন।');
  }
  if (
    params.ticket.resellerUid !== currentUser.uid &&
    params.ticket.userId !== currentUser.uid
  ) {
    throw new Error('শুধুমাত্র নিজের সাপোর্ট টিকিটে উত্তর দেওয়া যাবে।');
  }
  if (params.ticket.status === 'closed') {
    throw new Error(
      'এই সাপোর্ট টিকিটটি Closed অবস্থায় রয়েছে। নতুন সমস্যার জন্য অনুগ্রহ করে নতুন টিকিট খুলুন।'
    );
  }

  const cleanText = params.replyText.trim().slice(0, 1500);
  if (cleanText.length < 1 && !params.attachmentUrl) {
    throw new Error('অনুগ্রহ করে আপনার বার্তা লিখুন।');
  }

  const cleanAttach = (params.attachmentUrl || '').trim().slice(0, 600000);
  const ticketRef = doc(db, 'supportTickets', params.ticket.ticketId);
  const snap = await getDoc(ticketRef);
  if (!snap.exists()) {
    throw new Error('সাপোর্ট টিকিট ডকুমেন্ট পাওয়া যায়নি।');
  }
  const existingRaw = snap.data() as Record<string, unknown>;
  const existingMessages: SupportTicketMessageItem[] = Array.isArray(
    existingRaw.messages
  )
    ? (existingRaw.messages as SupportTicketMessageItem[])
    : [
        {
          messageId: 'msg-initial',
          senderUid: params.ticket.resellerUid,
          senderName: params.ticket.resellerName,
          senderRole: 'user',
          message: params.ticket.description,
          attachmentUrl: String(existingRaw.attachmentUrl || ''),
          createdAt: params.ticket.createdAt,
        },
      ];

  const nowIso = new Date().toISOString();
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`;
  const senderDisplayName =
    params.ticket.resellerName ||
    params.ticket.userName ||
    currentUser.displayName ||
    'রিসেলার';

  const newMsg: SupportTicketMessageItem = {
    messageId: msgId,
    senderUid: currentUser.uid,
    senderName: senderDisplayName,
    senderRole: 'user',
    message: cleanText || 'সংযুক্ত ছবি পাঠানো হয়েছে',
    attachmentUrl: cleanAttach,
    createdAt: nowIso,
  };

  const nextMessages = [...existingMessages, newMsg].slice(-40);
  const nextStatus =
    params.ticket.status === 'waiting_for_user' || params.ticket.status === 'resolved'
      ? 'open'
      : params.ticket.status;

  // 1. Write message to subcollection supportTickets/{ticketId}/messages/{messageId}
  try {
    await setDoc(
      doc(db, 'supportTickets', params.ticket.ticketId, 'messages', msgId),
      {
        messageId: msgId,
        ticketId: params.ticket.ticketId,
        senderId: currentUser.uid,
        senderUid: currentUser.uid,
        senderRole: 'reseller',
        senderName: senderDisplayName,
        message: cleanText || 'সংযুক্ত ছবি পাঠানো হয়েছে',
        attachmentUrl: cleanAttach,
        createdAt: serverTimestamp(),
      }
    );
  } catch {
    // Continue updating parent ticket doc
  }

  // 2. Update parent ticket document
  await setDoc(ticketRef, {
    ticketId: params.ticket.ticketId,
    userId: params.ticket.userId || params.ticket.resellerUid,
    userName: senderDisplayName,
    resellerUid: params.ticket.resellerUid,
    resellerName: params.ticket.resellerName,
    resellerEmail: params.ticket.resellerEmail,
    subject: params.ticket.subject,
    category: params.ticket.category,
    description: params.ticket.description,
    orderId: params.ticket.orderId,
    attachmentUrl: String(existingRaw.attachmentUrl || ''),
    messages: nextMessages,
    status: nextStatus,
    priority:
      existingRaw.priority === 'low' ||
      existingRaw.priority === 'high' ||
      existingRaw.priority === 'urgent'
        ? existingRaw.priority
        : 'normal',
    adminReply: String(existingRaw.adminReply || ''),
    assignedAdminUid: String(existingRaw.assignedAdminUid || ''),
    assignedAdminEmail: String(existingRaw.assignedAdminEmail || ''),
    repliedByUid: String(existingRaw.repliedByUid || ''),
    lastMessageAt: nowIso,
    lastMessagePreview: (cleanText || 'সংযুক্ত ছবি').slice(0, 160),
    userUnread: false,
    adminUnread: true,
    createdAt: existingRaw.createdAt,
    updatedAt: serverTimestamp(),
  });
}

export async function markSupportTicketReadByUser(
  ticket: SupportTicketRecord
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !ticket.userUnread || isQuotaCircuitOpen()) return;
  if (ticket.resellerUid !== currentUser.uid && ticket.userId !== currentUser.uid) {
    return;
  }
  try {
    const ticketRef = doc(db, 'supportTickets', ticket.ticketId);
    await setDoc(
      ticketRef,
      {
        userUnread: false,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    isFirestoreQuotaError(err);
  }
}

export function subscribeToSupportTicketMessages(
  ticket: SupportTicketRecord,
  onMessages: (messages: SupportTicketMessageItem[]) => void
): () => void {
  const ticketId = ticket.ticketId;
  const fallbackMessages: SupportTicketMessageItem[] =
    Array.isArray(ticket.messages) && ticket.messages.length > 0
      ? ticket.messages
      : [
          {
            messageId: 'msg-initial',
            senderId: ticket.resellerUid,
            senderUid: ticket.resellerUid,
            senderName: ticket.resellerName || ticket.userName || 'রিসেলার',
            senderRole: 'reseller',
            message: ticket.description,
            attachmentUrl: ticket.attachmentUrl || '',
            createdAt: ticket.createdAt,
          },
        ];

  if (!ticketId || isAuthTokenServiceUnavailable || isQuotaCircuitOpen()) {
    onMessages(fallbackMessages);
    return () => {};
  }

  return createSharedMulticastSubscription<SupportTicketMessageItem[]>({
    key: `query:supportTickets/${ticketId}/messages`,
    getInitialValue: () => fallbackMessages,
    onData: onMessages,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(fallbackMessages);
        return () => {};
      }
      const q = query(collection(db, 'supportTickets', ticketId, 'messages'));
      return onSnapshot(
        q,
        (snapshot) => {
          const mergedMap = new Map<string, SupportTicketMessageItem>();
          for (const m of fallbackMessages) {
            mergedMap.set(m.messageId, m);
          }
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const msgId = String(raw.messageId || docSnap.id);
            mergedMap.set(msgId, {
              messageId: msgId,
              senderId: String(raw.senderId || raw.senderUid || ''),
              senderUid: String(raw.senderUid || raw.senderId || ''),
              senderName: String(
                raw.senderName ||
                  (raw.senderRole === 'admin' ? 'সাপোর্ট টিম (Admin)' : 'রিসেলার')
              ),
              senderRole:
                raw.senderRole === 'admin'
                  ? 'admin'
                  : raw.senderRole === 'reseller'
                    ? 'reseller'
                    : 'user',
              message: String(raw.message || ''),
              attachmentUrl:
                typeof raw.attachmentUrl === 'string' ? raw.attachmentUrl : '',
              createdAt: timestampToIsoString(raw.createdAt),
            });
          });

          const list = Array.from(mergedMap.values()).sort((a, b) =>
            a.createdAt.localeCompare(b.createdAt)
          );
          emit(list);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(fallbackMessages);
        }
      );
    },
  });
}


