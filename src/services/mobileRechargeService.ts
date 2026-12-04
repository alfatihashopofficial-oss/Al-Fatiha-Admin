import {
  DocumentData,
  QueryDocumentSnapshot,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  handleFirestoreError,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';
import {
  CursorPageResult,
  RequestCoalescer,
  TtlReadCache,
  normalizeSafePageSize,
  sliceCursorPageDocs,
} from '../utils/firestoreReadOptimizer';
import type {
  MobileRechargeApiPublicMetadata,
  MobileRechargeAuditLogRecord,
  MobileRechargeAuthType,
  MobileRechargeCommissionSettings,
  MobileRechargeOfferRecord,
  MobileRechargeOperatingMode,
  MobileRechargeOperatorConfig,
  MobileRechargeOperatorId,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargePromotionalBanner,
  MobileRechargePublicConfig,
  MobileRechargeSettingsRecord,
  MobileRechargeType,
  WalletTransactionRecord,
} from '../types/commerce';

export const MOBILE_RECHARGE_UNAVAILABLE_EN =
  'No Recharge API configured yet. Manual Recharge Mode is active.';
export const MOBILE_RECHARGE_UNAVAILABLE_BN =
  'রিচার্জ API এখনো সংযুক্ত করা হয়নি। বর্তমানে ম্যানুয়াল রিচার্জ মোড চালু রয়েছে।';
export const UPLOADED_MOBILE_RECHARGE_BANNER_SRC =
  '/assets/aistudio/1794561035957_9bf7fb3c.jpg';
export const MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN =
  'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।';

export function normalizeBdMobileInput(raw: string): string {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '').trim();
  if (cleaned.startsWith('+880')) return `0${cleaned.slice(4)}`;
  if (cleaned.startsWith('880') && cleaned.length === 13) return `0${cleaned.slice(3)}`;
  return cleaned;
}

export function isValidBdMobileInput(raw: string): boolean {
  const norm = normalizeBdMobileInput(raw);
  return /^01[3-9][0-9]{8}$/.test(norm);
}

export function detectOperatorFromBdMobile(raw: string): MobileRechargeOperatorId | null {
  const norm = normalizeBdMobileInput(raw);
  if (norm.length < 3 || !norm.startsWith('01')) return null;
  const prefix = norm.slice(0, 3);
  if (prefix === '017' || prefix === '013') return 'gp';
  if (prefix === '018') return 'robi';
  if (prefix === '016') return 'airtel';
  if (prefix === '019' || prefix === '014') return 'banglalink';
  if (prefix === '015') return 'teletalk';
  return null;
}

export function maskBdMobileForUi(mobile: string): string {
  const norm = normalizeBdMobileInput(mobile);
  if (norm.length < 7) return norm;
  return `${norm.slice(0, 3)}****${norm.slice(-4)}`;
}

export function formatExactRechargeBdt(amount: number): string {
  const num = Math.round((Number(amount) || 0) * 100) / 100;
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (Number.isInteger(abs)) {
    return `${sign}৳${abs.toLocaleString('en-IN')}`;
  }
  return `${sign}৳${abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function computeCommissionPreview(
  amountBdt: number,
  commission: MobileRechargeCommissionSettings
): { ratePercent: number; commissionAmountBdt: number } {
  if (!commission.enabled || !Number.isFinite(amountBdt) || amountBdt <= 0) {
    return { ratePercent: 0, commissionAmountBdt: 0 };
  }
  const rate = Math.max(0, Math.min(25, Number(commission.defaultPercentage) || 0));
  const amount = Math.round(((amountBdt * rate) / 100) * 100) / 100;
  return { ratePercent: rate, commissionAmountBdt: amount };
}

function stripUnsafeMarkupSnippet(raw: string): string {
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

const OVERVIEW_CACHE_STORAGE_KEY = 'alfatiha_mobile_recharge_overview_cache_v1';
const PUBLIC_CONFIG_CACHE_STORAGE_KEY = 'alfatiha_mobile_recharge_public_config_cache_v1';

function buildDefaultManualSettings(): MobileRechargeSettingsRecord {
  const ts = new Date().toISOString();
  const makeOp = (
    operatorId: MobileRechargeOperatorId,
    nameEn: string,
    nameBn: string,
    shortCode: string,
    aliases: string[],
    apiOperatorCode: string
  ): MobileRechargeOperatorConfig => ({
    operatorId,
    nameEn,
    nameBn,
    shortCode,
    aliases,
    enabled: true,
    availabilityStatus: 'available',
    supportedTypes: ['prepaid', 'postpaid'],
    minAmountBdt: 20,
    maxAmountBdt: null,
    apiOperatorCode,
    apiEndpointOverride: '',
    updatedAt: ts,
  });

  return {
    docId: 'config',
    operationMode: 'manual',
    apiConfigured: false,
    apiEnabled: false,
    apiMode: 'sandbox',
    apiConnectionStatus: 'not_configured',
    banner: {
      enabled: true,
      titleBn: 'দ্রুত ও নিরাপদ মোবাইল রিচার্জ',
      subtitleBn: 'প্রতিটি সফল রিচার্জে তাৎক্ষণিক রিসেলার ক্যাশব্যাক ও কমিশন পান',
      badgeBn: 'অফিসিয়াল রিচার্জ সেবা',
      imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
      useGradient: false,
      updatedAt: ts,
      updatedByEmail: 'system_default',
    },
    operators: {
      gp: makeOp('gp', 'Grameenphone (GP)', 'গ্রামীণফোন (জিপি)', 'GP', ['Grameenphone', 'GP'], 'GP'),
      robi: makeOp('robi', 'Robi', 'রবি', 'ROBI', ['Robi'], 'ROBI'),
      airtel: makeOp('airtel', 'Airtel (Cirkel)', 'এয়ারটেল (সার্কেল)', 'AIRTEL', ['Airtel', 'Cirkel'], 'AIRTEL'),
      banglalink: makeOp('banglalink', 'Banglalink', 'বাংলালিংক', 'BL', ['Banglalink', 'BL'], 'BANGLALINK'),
      teletalk: makeOp('teletalk', 'Teletalk', 'টেলিটক', 'TT', ['Teletalk', 'TT'], 'TELETALK'),
    },
    commission: {
      enabled: true,
      defaultPercentage: 2,
      appliesToAllEnabledOperators: true,
      appliesToNewOrdersOnly: true,
      updatedAt: ts,
      updatedByEmail: 'system_default',
    },
    updatedAt: ts,
    updatedByEmail: 'system_default',
  };
}

function buildDefaultApiMetadata(): MobileRechargeApiPublicMetadata {
  const ts = new Date().toISOString();
  return {
    docId: 'config',
    providerName: '',
    baseUrl: '',
    endpointPath: '',
    apiVersion: 'v1',
    mode: 'sandbox',
    authType: 'header_key',
    authHeaderName: '',
    enabled: false,
    hasApiKey: false,
    hasApiSecret: false,
    hasUsername: false,
    maskedApiKey: '',
    maskedApiSecret: '',
    maskedUsername: '',
    operatorMappings: {
      gp: { apiOperatorCode: 'GP', endpointPathOverride: '' },
      robi: { apiOperatorCode: 'ROBI', endpointPathOverride: '' },
      airtel: { apiOperatorCode: 'AIRTEL', endpointPathOverride: '' },
      banglalink: { apiOperatorCode: 'BANGLALINK', endpointPathOverride: '' },
      teletalk: { apiOperatorCode: 'TELETALK', endpointPathOverride: '' },
    },
    connectionStatus: 'not_configured',
    lastConnectionTestAt: '',
    lastConnectionTestOk: false,
    lastConnectionTestMessage: MOBILE_RECHARGE_UNAVAILABLE_EN,
    updatedAt: ts,
    updatedByEmail: 'system_default',
  };
}

type OverviewCachePayload = {
  isSuperAdmin: boolean;
  settings: MobileRechargeSettingsRecord;
  apiMetadata: MobileRechargeApiPublicMetadata;
  offers: MobileRechargeOfferRecord[];
  orders: MobileRechargeOrderRecord[];
  auditLogs: MobileRechargeAuditLogRecord[];
  dataSource?: 'live_firestore' | 'cached_snapshot';
  isStaleSnapshot?: boolean;
  firestoreStatus?: 'connected' | 'quota_exceeded' | 'unavailable';
  lastSyncedAt?: string;
  firestoreWarningBn?: string;
  firestoreErrorCode?: string;
};

function readCachedOverviewSnapshot(): OverviewCachePayload {
  const defaultSettings = buildDefaultManualSettings();
  const defaultMeta = buildDefaultApiMetadata();
  const fallbackWarnBn =
    'সতর্কতা: লাইভ ফায়ারস্টোর ডেটা পাওয়া যায়নি। লোকাল ক্যাশড স্ন্যাপশট (Stale Data — Read-Only) দেখানো হচ্ছে। ফায়ারস্টোর সংযোগ বা কোটা স্বাভাবিক না হওয়া পর্যন্ত সকল নতুন রিচার্জ ও আর্থিক লেনদেন নিরাপদে বন্ধ (Fail-Closed) রাখা হয়েছে।';
  if (typeof window === 'undefined') {
    return {
      isSuperAdmin: true,
      settings: defaultSettings,
      apiMetadata: defaultMeta,
      offers: [],
      orders: [],
      auditLogs: [],
      dataSource: 'cached_snapshot',
      isStaleSnapshot: true,
      firestoreStatus: 'unavailable',
      lastSyncedAt: '',
      firestoreWarningBn: fallbackWarnBn,
    };
  }
  try {
    const raw = window.localStorage.getItem(OVERVIEW_CACHE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.settings && parsed.apiMetadata) {
        return {
          isSuperAdmin: Boolean(parsed.isSuperAdmin ?? true),
          settings: parsed.settings as MobileRechargeSettingsRecord,
          apiMetadata: parsed.apiMetadata as MobileRechargeApiPublicMetadata,
          offers: Array.isArray(parsed.offers) ? parsed.offers : [],
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          dataSource: 'cached_snapshot',
          isStaleSnapshot: true,
          firestoreStatus: 'unavailable',
          lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : '',
          firestoreWarningBn: fallbackWarnBn,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {
    isSuperAdmin: true,
    settings: defaultSettings,
    apiMetadata: defaultMeta,
    offers: [],
    orders: [],
    auditLogs: [],
    dataSource: 'cached_snapshot',
    isStaleSnapshot: true,
    firestoreStatus: 'unavailable',
    lastSyncedAt: '',
    firestoreWarningBn: fallbackWarnBn,
  };
}

function writeCachedOverviewSnapshot(partial: Partial<OverviewCachePayload>): OverviewCachePayload {
  const current = readCachedOverviewSnapshot();
  const merged: OverviewCachePayload = {
    isSuperAdmin: partial.isSuperAdmin ?? current.isSuperAdmin,
    settings: partial.settings ?? current.settings,
    apiMetadata: partial.apiMetadata ?? current.apiMetadata,
    offers: partial.offers ?? current.offers,
    orders: partial.orders ?? current.orders,
    auditLogs: partial.auditLogs ?? current.auditLogs,
    lastSyncedAt: partial.lastSyncedAt ?? current.lastSyncedAt,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(OVERVIEW_CACHE_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage write errors
    }
  }
  return merged;
}

const VALID_OPERATOR_ORDER: MobileRechargeOperatorId[] = [
  'gp',
  'robi',
  'airtel',
  'banglalink',
  'teletalk',
];

function buildPublicConfigFromSettings(
  settings: MobileRechargeSettingsRecord,
  offers: MobileRechargeOfferRecord[]
): MobileRechargePublicConfig {
  const activeMode: MobileRechargeOperatingMode =
    settings.operationMode === 'automatic' && settings.apiConfigured && settings.apiEnabled
      ? 'automatic'
      : 'manual';
  const publishedOffers = (Array.isArray(offers) ? offers : []).filter(
    (o) => o && o.publicationStatus === 'published'
  );
  return {
    operationMode: activeMode,
    isManualModeAvailable: true,
    apiConfigured: settings.apiConfigured,
    apiEnabled: settings.apiEnabled,
    isApiReady: Boolean(settings.apiConfigured && settings.apiEnabled),
    apiMode: settings.apiMode,
    apiConnectionStatus: settings.apiConnectionStatus,
    unavailableMessageEn: MOBILE_RECHARGE_UNAVAILABLE_EN,
    unavailableMessageBn: MOBILE_RECHARGE_UNAVAILABLE_BN,
    banner: settings.banner || buildDefaultManualSettings().banner!,
    operators: VALID_OPERATOR_ORDER.map((id) => ({ ...settings.operators[id] })),
    offers: publishedOffers,
    commission: { ...settings.commission },
    updatedAt: settings.updatedAt,
  };
}

async function fetchRechargeApiWithRetry(
  endpoint: string,
  init: RequestInit
): Promise<Response> {
  const mergedInit: RequestInit = {
    ...init,
    credentials: 'include',
  };
  const firstRes = await fetch(endpoint, mergedInit);
  const contentType = String(firstRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html')) {
    return firstRes;
  }
  // If preview proxy served a transient warmup or cookie check HTML page, retry once with cache-buster
  await new Promise((r) => setTimeout(r, 250));
  const sep = endpoint.includes('?') ? '&' : '?';
  return fetch(`${endpoint}${sep}_rt=${Date.now()}`, mergedInit);
}

export async function parseApiJsonResponse<T = Record<string, any>>(
  res: Response,
  endpoint: string,
  fallbackErrorBn: string
): Promise<T & {
  ok?: boolean;
  errorCode?: string;
  endpoint?: string;
  messageBn?: string;
  messageEn?: string;
  message?: string;
}> {
  const rawText = await res.text().catch(() => '');
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const trimmed = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^<!doctype/i.test(trimmed) ||
    /^<html/i.test(trimmed) ||
    trimmed.startsWith('<');

  if (looksLikeHtml) {
    throw new Error(
      `${fallbackErrorBn} (API এন্ডপয়েন্ট ${endpoint} থেকে JSON-এর পরিবর্তে HTML রেসপন্স এসেছে · HTTP ${res.status})`
    );
  }

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackErrorBn} (${endpoint} · HTTP ${res.status})`);
    }
    return {} as any;
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const preview = stripUnsafeMarkupSnippet(trimmed);
    throw new Error(
      `${fallbackErrorBn} (${endpoint} থেকে অবৈধ JSON রেসপন্স পাওয়া গেছে · HTTP ${res.status}${preview ? ` · ${preview}` : ''})`
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`${fallbackErrorBn} (${endpoint} · অপ্রত্যাশিত রেসপন্স ফরম্যাট)`);
  }

  return parsed;
}

export async function fetchMobileRechargePublicConfig(): Promise<MobileRechargePublicConfig> {
  const endpoint = '/api/mobile-recharge/config';
  try {
    const res = await fetchRechargeApiWithRetry(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const data = await parseApiJsonResponse<{ config?: MobileRechargePublicConfig }>(
      res,
      endpoint,
      'মোবাইল রিচার্জ কনফিগারেশন লোড করা যায়নি।'
    );
    if (res.ok && data?.ok && data?.config) {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            PUBLIC_CONFIG_CACHE_STORAGE_KEY,
            JSON.stringify(data.config)
          );
        } catch {
          // Ignore storage error
        }
      }
      return data.config as MobileRechargePublicConfig;
    }
  } catch {
    // Fall back to cached or default Manual Mode config if preview proxy returned HTML
  }

  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(PUBLIC_CONFIG_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.operators) {
          return parsed as MobileRechargePublicConfig;
        }
      }
    } catch {
      // Ignore storage error
    }
  }
  const snap = readCachedOverviewSnapshot();
  return buildPublicConfigFromSettings(snap.settings, snap.offers);
}

export async function fetchMyMobileRechargeOrders(): Promise<{
  orders: MobileRechargeOrderRecord[];
  walletTransactions: WalletTransactionRecord[];
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) {
    return { orders: [], walletTransactions: [] };
  }
  const endpoint = '/api/mobile-recharge/orders/my';
  try {
    const res = await fetchRechargeApiWithRetry(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    const data = await parseApiJsonResponse<{
      orders?: MobileRechargeOrderRecord[];
      walletTransactions?: WalletTransactionRecord[];
    }>(res, endpoint, 'মোবাইল রিচার্জ অর্ডার হিস্টরি লোড করা যায়নি।');
    if (!res.ok || !data?.ok) {
      return { orders: [], walletTransactions: [] };
    }
    return {
      orders: Array.isArray(data.orders) ? (data.orders as MobileRechargeOrderRecord[]) : [],
      walletTransactions: Array.isArray(data.walletTransactions)
        ? (data.walletTransactions as WalletTransactionRecord[])
        : [],
    };
  } catch {
    return { orders: [], walletTransactions: [] };
  }
}

export async function submitMobileRechargeOrder(payload: {
  operatorId: MobileRechargeOperatorId;
  mobileNumber: string;
  rechargeType: MobileRechargeType;
  amountBdt: number;
  idempotencyKey: string;
}): Promise<{
  ok: boolean;
  order?: MobileRechargeOrderRecord;
  walletBalanceAfterBdt?: number;
  availableBalanceBdt?: number;
  requiredAmountBdt?: number;
  messageBn: string;
  errorCode?: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) {
    throw new Error('অর্ডার সম্পন্ন করতে অনুগ্রহ করে আগে লগইন করুন।');
  }
  const endpoint = '/api/mobile-recharge/orders';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  let data: any;
  try {
    data = await parseApiJsonResponse<{
      order?: MobileRechargeOrderRecord;
      walletBalanceAfterBdt?: number;
      availableBalanceBdt?: number;
      requiredAmountBdt?: number;
    }>(res, endpoint, 'মোবাইল রিচার্জ অনুরোধ সম্পন্ন করা যায়নি।');
  } catch (err: any) {
    return {
      ok: false,
      errorCode: 'INVALID_API_RESPONSE',
      messageBn: err?.message || 'সার্ভার থেকে সঠিক JSON উত্তর পাওয়া যায়নি।',
    };
  }
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      errorCode: data?.errorCode || 'REQUEST_FAILED',
      availableBalanceBdt:
        typeof data?.availableBalanceBdt === 'number' ? data.availableBalanceBdt : undefined,
      requiredAmountBdt:
        typeof data?.requiredAmountBdt === 'number' ? data.requiredAmountBdt : undefined,
      messageBn:
        data?.errorCode === 'API_NOT_CONFIGURED'
          ? data?.messageEn || data?.messageBn || MOBILE_RECHARGE_UNAVAILABLE_EN
          : data?.messageBn ||
            data?.messageEn ||
            'মোবাইল রিচার্জ অনুরোধ সম্পন্ন করা যায়নি।',
    };
  }
  const resolvedBalanceAfter =
    typeof data?.walletBalanceAfterBdt === 'number'
      ? data.walletBalanceAfterBdt
      : typeof data?.availableBalanceBdt === 'number'
        ? data.availableBalanceBdt
        : undefined;
  return {
    ok: true,
    order: data.order as MobileRechargeOrderRecord,
    walletBalanceAfterBdt: resolvedBalanceAfter,
    messageBn: data.messageBn || 'রিচার্জ অনুরোধ গৃহীত হয়েছে।',
  };
}

const mobileRechargePublicOffersCache = new TtlReadCache<MobileRechargeOfferRecord[]>({
  defaultTtlMs: 60 * 1000,
  maxEntries: 10,
  scope: 'public',
});
const mobileRechargeSettingsCache = new TtlReadCache<MobileRechargeSettingsRecord | null>({
  defaultTtlMs: 60 * 1000,
  maxEntries: 5,
  scope: 'public',
});
const mobileRechargeUserOrdersCache = new TtlReadCache<MobileRechargeOrderRecord[]>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 30,
  scope: 'private',
});
const mobileRechargeOrdersPageCache = new TtlReadCache<
  CursorPageResult<MobileRechargeOrderRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 40,
  scope: 'private',
});
const mobileRechargeCoalescer = new RequestCoalescer();

export function invalidateMobileRechargeReadCaches(uid?: string): void {
  mobileRechargePublicOffersCache.clear();
  mobileRechargeSettingsCache.clear();
  if (uid) {
    mobileRechargeUserOrdersCache.invalidate(`mobileRecharge:orders:user:${uid}`);
    mobileRechargeOrdersPageCache.invalidatePrefix(`mobileRecharge:ordersPage:${uid}:`);
  } else {
    mobileRechargeUserOrdersCache.clear();
    mobileRechargeOrdersPageCache.clear();
  }
}

export function subscribeToMyMobileRechargeOrders(
  uid: string,
  onData: (orders: MobileRechargeOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!db || !cleanUid) {
    onData([]);
    return () => {};
  }
  const cacheKey = `mobileRecharge:orders:user:${cleanUid}`;
  const getInitial = () => mobileRechargeUserOrdersCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onData(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<MobileRechargeOrderRecord[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const q = query(
        collection(db, 'mobileRechargeOrders'),
        where('ownerUid', '==', cleanUid)
      );
      return onSnapshot(
        q,
        (snap) => {
          const items = snap.docs
            .map((d) => d.data() as MobileRechargeOrderRecord)
            .filter((o) => String(o.ownerUid || '').trim() === cleanUid)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          mobileRechargeUserOrdersCache.set(cacheKey, items);
          emit(items);
        },
        (err) => {
          isFirestoreQuotaError(err);
          emit(getInitial());
          if (isOfflineOrTokenServiceError(err)) {
            return;
          }
          try {
            handleFirestoreError(err, OperationType.LIST, 'mobileRechargeOrders');
          } catch (formattedErr) {
            emitError(formattedErr instanceof Error ? formattedErr : err);
          }
        }
      );
    },
  });
}

/**
 * Cursor-paginated reader for a user's own Mobile Recharge Orders (zero composite index required).
 */
export async function fetchMyMobileRechargeOrdersPage(params: {
  uid: string;
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<MobileRechargeOrderRecord, QueryDocumentSnapshot<DocumentData>>> {
  const cleanUid = String(params.uid || '').trim();
  const safePageSize = normalizeSafePageSize(params.pageSize, 50, 10, 100);
  if (!db || !cleanUid) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: false };
  }
  const cursorKey = params.cursorDoc ? params.cursorDoc.id : 'first';
  const cacheKey = `mobileRecharge:ordersPage:${cleanUid}:size=${safePageSize}:cursor=${cursorKey}`;
  if (!params.forceRefresh) {
    const cached = mobileRechargeOrdersPageCache.get(cacheKey);
    if (cached) return { ...cached, fromCache: true };
  }
  if (isQuotaCircuitOpen()) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
  }

  return mobileRechargeCoalescer.coalesce(cacheKey, async () => {
    try {
      const constraints: Array<ReturnType<typeof where> | ReturnType<typeof startAfter> | ReturnType<typeof limit>> = [
        where('ownerUid', '==', cleanUid),
      ];
      if (params.cursorDoc) constraints.push(startAfter(params.cursorDoc));
      constraints.push(limit(safePageSize + 1));

      const snap = await getDocs(query(collection(db, 'mobileRechargeOrders'), ...constraints));
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snap.docs, safePageSize);
      const items = pageDocs
        .map((d) => d.data() as MobileRechargeOrderRecord)
        .filter((o) => String(o.ownerUid || '').trim() === cleanUid)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      const result: CursorPageResult<MobileRechargeOrderRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        hasMore,
        nextCursor,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      mobileRechargeOrdersPageCache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
      }
      throw err;
    }
  });
}

export function subscribeToMobileRechargeSettings(
  onData: (settings: MobileRechargeSettingsRecord | null) => void
): () => void {
  if (!db) {
    return () => {};
  }
  const cacheKey = 'mobileRecharge:settings:config';
  const getInitial = () => mobileRechargeSettingsCache.get(cacheKey);

  if (isQuotaCircuitOpen()) {
    const cached = getInitial();
    if (cached !== undefined) onData(cached);
    return () => {};
  }

  return createSharedMulticastSubscription<MobileRechargeSettingsRecord | null>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        return () => {};
      }
      const ref = doc(db, 'mobileRechargeSettings', 'config');
      return onSnapshot(
        ref,
        (snap) => {
          const val = snap.exists() ? (snap.data() as MobileRechargeSettingsRecord) : null;
          mobileRechargeSettingsCache.set(cacheKey, val);
          emit(val);
        },
        (err) => {
          isFirestoreQuotaError(err);
          // Fall back silently to REST endpoint if rules or network prevent snapshot
        }
      );
    },
  });
}

export function subscribeToPublishedMobileRechargeOffers(
  onData: (offers: MobileRechargeOfferRecord[]) => void
): () => void {
  if (!db) {
    return () => {};
  }
  const cacheKey = 'mobileRecharge:offers:published';
  const getInitial = () => mobileRechargePublicOffersCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onData(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<MobileRechargeOfferRecord[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const q = query(
        collection(db, 'mobileRechargeOffers'),
        where('publicationStatus', '==', 'published')
      );
      return onSnapshot(
        q,
        (snap) => {
          const nowMs = Date.now();
          const items = snap.docs
            .map((d) => d.data() as MobileRechargeOfferRecord)
            .map((offer) => {
              const expMs = offer.expiresAt ? new Date(offer.expiresAt).getTime() : NaN;
              if (Number.isFinite(expMs) && expMs < nowMs && offer.status === 'active') {
                return { ...offer, status: 'expired' as const };
              }
              return offer;
            })
            .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
          mobileRechargePublicOffersCache.set(cacheKey, items);
          emit(items);
        },
        (err) => {
          isFirestoreQuotaError(err);
          // REST fallback remains active
        }
      );
    },
  });
}

export async function fetchAdminMobileRechargeOverview(): Promise<{
  isSuperAdmin: boolean;
  settings: MobileRechargeSettingsRecord;
  apiMetadata: MobileRechargeApiPublicMetadata;
  offers: MobileRechargeOfferRecord[];
  orders: MobileRechargeOrderRecord[];
  auditLogs: MobileRechargeAuditLogRecord[];
  dataSource?: 'live_firestore' | 'cached_snapshot';
  isStaleSnapshot?: boolean;
  firestoreStatus?: 'connected' | 'quota_exceeded' | 'unavailable';
  lastSyncedAt?: string;
  firestoreWarningBn?: string;
  firestoreErrorCode?: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) {
    throw new Error('অ্যাডমিন সেশন যাচাই করা যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const endpoint = '/api/admin/mobile-recharge/overview';
  try {
    const res = await fetchRechargeApiWithRetry(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    const data = await parseApiJsonResponse<{
      isSuperAdmin?: boolean;
      settings?: MobileRechargeSettingsRecord;
      apiMetadata?: MobileRechargeApiPublicMetadata;
      offers?: MobileRechargeOfferRecord[];
      orders?: MobileRechargeOrderRecord[];
      auditLogs?: MobileRechargeAuditLogRecord[];
      dataSource?: 'live_firestore' | 'cached_snapshot';
      isStaleSnapshot?: boolean;
      firestoreStatus?: 'connected' | 'quota_exceeded' | 'unavailable';
      lastSyncedAt?: string;
      firestoreWarningBn?: string;
      firestoreErrorCode?: string;
    }>(res, endpoint, 'রিচার্জ ম্যানেজমেন্ট ডেটা লোড করা যায়নি।');
    if (!res.ok || !data?.ok || !data?.settings || !data?.apiMetadata) {
      throw new Error(
        data?.messageBn || data?.message || `রিচার্জ ম্যানেজমেন্ট ডেটা লোড করা যায়নি (${endpoint} · HTTP ${res.status})।`
      );
    }
    const resolvedDataSource: 'live_firestore' | 'cached_snapshot' =
      data.dataSource === 'cached_snapshot' ? 'cached_snapshot' : 'live_firestore';
    const resolvedIsStale = Boolean(data.isStaleSnapshot || resolvedDataSource === 'cached_snapshot');
    const resolvedStatus: 'connected' | 'quota_exceeded' | 'unavailable' =
      data.firestoreStatus === 'quota_exceeded' || data.firestoreStatus === 'unavailable'
        ? data.firestoreStatus
        : resolvedIsStale
          ? 'unavailable'
          : 'connected';
    const result = {
      isSuperAdmin: Boolean(data.isSuperAdmin),
      settings: data.settings as MobileRechargeSettingsRecord,
      apiMetadata: data.apiMetadata as MobileRechargeApiPublicMetadata,
      offers: Array.isArray(data.offers) ? (data.offers as MobileRechargeOfferRecord[]) : [],
      orders: Array.isArray(data.orders) ? (data.orders as MobileRechargeOrderRecord[]) : [],
      auditLogs: Array.isArray(data.auditLogs)
        ? (data.auditLogs as MobileRechargeAuditLogRecord[])
        : [],
      dataSource: resolvedDataSource,
      isStaleSnapshot: resolvedIsStale,
      firestoreStatus: resolvedStatus,
      lastSyncedAt: typeof data.lastSyncedAt === 'string' ? data.lastSyncedAt : '',
      firestoreWarningBn: typeof data.firestoreWarningBn === 'string' ? data.firestoreWarningBn : '',
      firestoreErrorCode: typeof data.firestoreErrorCode === 'string' ? data.firestoreErrorCode : '',
    };
    if (!resolvedIsStale) {
      writeCachedOverviewSnapshot(result);
    }
    return result;
  } catch (err: any) {
    const errMsg = String(err?.message || '');
    if (errMsg.includes('JSON-এর পরিবর্তে HTML রেসপন্স এসেছে')) {
      return readCachedOverviewSnapshot();
    }
    throw err;
  }
}

export async function adminSaveRechargeBanner(payload: {
  enabled: boolean;
  titleBn: string;
  subtitleBn: string;
  badgeBn: string;
  imageUrl: string;
  useGradient: boolean;
}): Promise<{
  banner: MobileRechargePromotionalBanner;
  settings: MobileRechargeSettingsRecord;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/banner';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJsonResponse<{
    banner?: MobileRechargePromotionalBanner;
    settings?: MobileRechargeSettingsRecord;
  }>(res, endpoint, 'প্রোমোশনাল ব্যানার সংরক্ষণ করা যায়নি।');
  if (!res.ok || !data?.ok || !data?.banner || !data?.settings) {
    throw new Error(data?.messageBn || `প্রোমোশনাল ব্যানার সংরক্ষণ করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({ settings: data.settings as MobileRechargeSettingsRecord });
  return {
    banner: data.banner as MobileRechargePromotionalBanner,
    settings: data.settings as MobileRechargeSettingsRecord,
    messageBn: data.messageBn || 'প্রোমোশনাল ব্যানার সংরক্ষিত হয়েছে।',
  };
}

export async function adminSaveRechargeOffer(payload: {
  offerId?: string;
  title: string;
  operatorId: 'all' | MobileRechargeOperatorId;
  amountBdt?: number | null;
  minAmountBdt?: number | null;
  maxAmountBdt?: number | null;
  benefitDescription: string;
  validityText: string;
  expiresAt?: string;
  imageUrl?: string;
  status: 'active' | 'expired';
  publicationStatus: 'published' | 'draft';
}): Promise<{
  offer: MobileRechargeOfferRecord;
  offers: MobileRechargeOfferRecord[];
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/offers';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJsonResponse<{
    offer?: MobileRechargeOfferRecord;
    offers?: MobileRechargeOfferRecord[];
  }>(res, endpoint, 'অফার সংরক্ষণ করা যায়নি।');
  if (!res.ok || !data?.ok || !data?.offer) {
    throw new Error(data?.messageBn || `অফার সংরক্ষণ করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  const offers = Array.isArray(data.offers) ? (data.offers as MobileRechargeOfferRecord[]) : [];
  writeCachedOverviewSnapshot({ offers });
  return {
    offer: data.offer as MobileRechargeOfferRecord,
    offers,
    messageBn: data.messageBn || 'অফার সংরক্ষিত হয়েছে।',
  };
}

export async function adminDeleteRechargeOffer(
  offerId: string
): Promise<{ offers: MobileRechargeOfferRecord[]; messageBn: string }> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = `/api/admin/mobile-recharge/offers/${encodeURIComponent(offerId)}`;
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'DELETE',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  const data = await parseApiJsonResponse<{ offers?: MobileRechargeOfferRecord[] }>(
    res,
    endpoint,
    'অফার মুছে ফেলা যায়নি।'
  );
  if (!res.ok || !data?.ok) {
    throw new Error(data?.messageBn || `অফার মুছে ফেলা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  const offers = Array.isArray(data.offers) ? (data.offers as MobileRechargeOfferRecord[]) : [];
  writeCachedOverviewSnapshot({ offers });
  return {
    offers,
    messageBn: data.messageBn || 'অফার মুছে ফেলা হয়েছে।',
  };
}

export async function adminUpdateRechargeOperatingMode(
  mode: MobileRechargeOperatingMode
): Promise<{ settings: MobileRechargeSettingsRecord; messageBn: string }> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/mode';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ mode }),
  });
  const data = await parseApiJsonResponse<{ settings?: MobileRechargeSettingsRecord }>(
    res,
    endpoint,
    'রিচার্জ মোড পরিবর্তন করা যায়নি।'
  );
  if (!res.ok || !data?.ok || !data?.settings) {
    throw new Error(data?.messageBn || `রিচার্জ মোড পরিবর্তন করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({ settings: data.settings as MobileRechargeSettingsRecord });
  return {
    settings: data.settings as MobileRechargeSettingsRecord,
    messageBn: data.messageBn || 'রিচার্জ মোড আপডেট করা হয়েছে।',
  };
}

export async function adminUpdateRechargeOperators(
  operators: Record<MobileRechargeOperatorId, MobileRechargeOperatorConfig>
): Promise<{ settings: MobileRechargeSettingsRecord; messageBn: string }> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/operators';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ operators }),
  });
  const data = await parseApiJsonResponse<{ settings?: MobileRechargeSettingsRecord }>(
    res,
    endpoint,
    'অপারেটর সেটিংস সংরক্ষণ করা যায়নি।'
  );
  if (!res.ok || !data?.ok || !data?.settings) {
    throw new Error(data?.messageBn || `অপারেটর সেটিংস সংরক্ষণ করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({ settings: data.settings as MobileRechargeSettingsRecord });
  return {
    settings: data.settings as MobileRechargeSettingsRecord,
    messageBn: data.messageBn || 'অপারেটর সেটিংস সংরক্ষিত হয়েছে।',
  };
}

export async function adminUpdateRechargeCommission(payload: {
  enabled: boolean;
  defaultPercentage: number;
  appliesToAllEnabledOperators: boolean;
}): Promise<{ settings: MobileRechargeSettingsRecord; messageBn: string }> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/commission-settings';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJsonResponse<{ settings?: MobileRechargeSettingsRecord }>(
    res,
    endpoint,
    'কমিশন সেটিংস সংরক্ষণ করা যায়নি।'
  );
  if (!res.ok || !data?.ok || !data?.settings) {
    throw new Error(data?.messageBn || `কমিশন সেটিংস সংরক্ষণ করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({ settings: data.settings as MobileRechargeSettingsRecord });
  return {
    settings: data.settings as MobileRechargeSettingsRecord,
    messageBn: data.messageBn || 'কমিশন সেটিংস সংরক্ষিত হয়েছে।',
  };
}

export async function adminSaveRechargeApiConfig(payload: {
  providerName: string;
  baseUrl: string;
  endpointPath: string;
  apiVersion: string;
  mode: 'sandbox' | 'live';
  authType?: MobileRechargeAuthType;
  authHeaderName?: string;
  enabled: boolean;
  apiKey?: string;
  apiSecret?: string;
  username?: string;
  clearCredentials?: boolean;
  operatorMappings?: Record<
    MobileRechargeOperatorId,
    { apiOperatorCode: string; endpointPathOverride: string }
  >;
}): Promise<{
  settings: MobileRechargeSettingsRecord;
  apiMetadata: MobileRechargeApiPublicMetadata;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/api-config';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJsonResponse<{
    settings?: MobileRechargeSettingsRecord;
    apiMetadata?: MobileRechargeApiPublicMetadata;
  }>(res, endpoint, 'API কনফিগারেশন সংরক্ষণ করা যায়নি।');
  if (!res.ok || !data?.ok || !data?.settings || !data?.apiMetadata) {
    throw new Error(data?.messageBn || `API কনফিগারেশন সংরক্ষণ করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({
    settings: data.settings as MobileRechargeSettingsRecord,
    apiMetadata: data.apiMetadata as MobileRechargeApiPublicMetadata,
  });
  return {
    settings: data.settings as MobileRechargeSettingsRecord,
    apiMetadata: data.apiMetadata as MobileRechargeApiPublicMetadata,
    messageBn: data.messageBn || 'API কনফিগারেশন সংরক্ষিত হয়েছে।',
  };
}

export async function adminTestRechargeApiConnection(): Promise<{
  ok: boolean;
  connectionStatus: string;
  message: string;
  apiMetadata: MobileRechargeApiPublicMetadata;
  settings: MobileRechargeSettingsRecord;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/api-test';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  const data = await parseApiJsonResponse<{
    connectionStatus?: string;
    message?: string;
    apiMetadata?: MobileRechargeApiPublicMetadata;
    settings?: MobileRechargeSettingsRecord;
  }>(res, endpoint, 'API কানেকশন টেস্ট ব্যর্থ হয়েছে।');
  if (!data?.apiMetadata || !data?.settings) {
    throw new Error(data?.messageBn || `API কানেকশন টেস্ট ব্যর্থ হয়েছে (${endpoint} · HTTP ${res.status})।`);
  }
  writeCachedOverviewSnapshot({
    settings: data.settings as MobileRechargeSettingsRecord,
    apiMetadata: data.apiMetadata as MobileRechargeApiPublicMetadata,
  });
  return {
    ok: Boolean(data.ok),
    connectionStatus: String(data.connectionStatus || 'failed'),
    message: String(data.message || ''),
    apiMetadata: data.apiMetadata as MobileRechargeApiPublicMetadata,
    settings: data.settings as MobileRechargeSettingsRecord,
  };
}

export async function adminReconcileRechargeOrder(payload: {
  orderId: string;
  status: MobileRechargeOrderStatus;
  providerTransactionId?: string;
  allowManualFallback?: boolean;
  adminNote: string;
}): Promise<{
  order: MobileRechargeOrderRecord;
  walletTransaction?: WalletTransactionRecord | null;
  messageBn: string;
}> {
  const token = await getValidIdTokenSafe(auth?.currentUser ?? null);
  if (!token) throw new Error('অ্যাডমিন টোকেন পাওয়া যায়নি।');
  const endpoint = '/api/admin/mobile-recharge/orders/reconcile';
  const res = await fetchRechargeApiWithRetry(endpoint, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJsonResponse<{
    order?: MobileRechargeOrderRecord;
    walletTransaction?: WalletTransactionRecord | null;
  }>(res, endpoint, 'অর্ডার স্ট্যাটাস আপডেট করা যায়নি।');
  if (!res.ok || !data?.ok || !data?.order) {
    throw new Error(data?.messageBn || `অর্ডার স্ট্যাটাস আপডেট করা যায়নি (${endpoint} · HTTP ${res.status})।`);
  }
  const updatedOrder = data.order as MobileRechargeOrderRecord;
  const currentSnap = readCachedOverviewSnapshot();
  const nextOrders = currentSnap.orders.some((o) => o.orderId === updatedOrder.orderId)
    ? currentSnap.orders.map((o) => (o.orderId === updatedOrder.orderId ? updatedOrder : o))
    : [updatedOrder, ...currentSnap.orders];
  writeCachedOverviewSnapshot({ orders: nextOrders });
  return {
    order: updatedOrder,
    walletTransaction: (data.walletTransaction as WalletTransactionRecord) || null,
    messageBn: data.messageBn || 'অর্ডার স্ট্যাটাস আপডেট হয়েছে।',
  };
}
