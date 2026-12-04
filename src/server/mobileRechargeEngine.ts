import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  MobileRechargeApiConnectionStatus,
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
  MobileRechargeOrderStatusEvent,
  MobileRechargePromotionalBanner,
  MobileRechargePublicConfig,
  MobileRechargeSettingsRecord,
  MobileRechargeType,
  ResellerWalletRecord,
  WalletTransactionRecord,
} from '../types/commerce.ts';

export const UPLOADED_MOBILE_RECHARGE_BANNER_PATH =
  '/assets/aistudio/1794561035957_9bf7fb3c.jpg';

export const MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN =
  'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।';

export const MOBILE_RECHARGE_UNAVAILABLE_EN =
  'No Recharge API configured yet. Manual Recharge Mode is active.';
export const MOBILE_RECHARGE_UNAVAILABLE_BN =
  'কোনো Recharge API এখনো যুক্ত করা হয়নি। API Configuration খালি থাকায় সিস্টেম নিরাপদভাবে Manual Recharge Mode-এ চালু আছে।';

export const VALID_RECHARGE_OPERATOR_IDS: MobileRechargeOperatorId[] = [
  'gp',
  'robi',
  'airtel',
  'banglalink',
  'teletalk',
];

export const VALID_RECHARGE_STATUSES: MobileRechargeOrderStatus[] = [
  'pending',
  'processing',
  'completed',
  'successful',
  'failed',
  'cancelled',
  'refunded',
];

export function roundBdtExact(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function bdtToPoishaExact(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function poishaToBdtExact(poisha: number): number {
  const num = Number(poisha);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num) / 100;
}

export interface MobileRechargeApiSecrets {
  apiKey: string;
  apiSecret: string;
  username: string;
  authType?: MobileRechargeAuthType;
  authHeaderName?: string;
}

export interface MobileRechargePersistedState {
  settings: MobileRechargeSettingsRecord;
  apiMetadata: MobileRechargeApiPublicMetadata;
  offers: Record<string, MobileRechargeOfferRecord>;
  orders: Record<string, MobileRechargeOrderRecord>;
  wallets: Record<string, ResellerWalletRecord>;
  walletTransactions: Record<string, WalletTransactionRecord>;
  auditLogs: MobileRechargeAuditLogRecord[];
}

export interface RechargeWalletSnapshot extends ResellerWalletRecord {
  rawDoc?: Record<string, any>;
  updateTime?: string;
}

export interface RechargeReserveTransactionParams {
  uid: string;
  order: MobileRechargeOrderRecord;
  holdTxn: WalletTransactionRecord;
  requestFingerprint: string;
  isAutomaticMode: boolean;
}

export interface RechargeFinalizeTransactionParams {
  orderId: string;
  targetStatus: 'completed' | 'successful';
  actorRole: 'admin' | 'provider' | 'system';
  actorUid?: string;
  actorEmail?: string;
  providerTransactionId?: string;
  providerResponseStatus?: string;
  providerResponseMessage?: string;
  providerResponseVerified?: boolean;
  allowManualFallback?: boolean;
  adminNote?: string;
  finalizeTxnDescription: string;
  commissionTxnDescription: string;
  statusEvent: MobileRechargeOrderStatusEvent;
  isCallback?: boolean;
  callbackReplayKey?: boolean;
}

export interface RechargeRefundTransactionParams {
  orderId: string;
  targetStatus: 'failed' | 'cancelled' | 'refunded';
  actorRole: 'admin' | 'provider' | 'system';
  actorUid?: string;
  actorEmail?: string;
  reason: string;
  providerTransactionId?: string;
  providerResponseStatus?: string;
  providerResponseMessage?: string;
  providerResponseVerified?: boolean;
  adminNote?: string;
  statusEvent: MobileRechargeOrderStatusEvent;
  isCallback?: boolean;
  callbackReplayKey?: boolean;
}

export interface RechargeWalletBackend {
  readonly isAuthoritativeFirestore?: boolean;
  getUserAccountStatus?(
    uid: string
  ): Promise<{ exists: boolean; accountStatus: string; name?: string; email?: string }>;
  getWallet(uid: string): Promise<RechargeWalletSnapshot>;
  reserveForOrder(params: RechargeReserveTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    deduplicated?: boolean;
    existingOrder?: MobileRechargeOrderRecord;
    existingHoldTxn?: WalletTransactionRecord | null;
    balanceBeforeBdt?: number;
    balanceAfterBdt?: number;
  }>;
  updateAutomaticDispatchOutcome?(params: {
    orderId: string;
    status: MobileRechargeOrderStatus;
    providerTransactionId: string;
    providerResponseStatus: string;
    providerResponseMessage: string;
    providerResponseVerified: boolean;
    statusEvent: MobileRechargeOrderStatusEvent;
    updatedAt: string;
  }): Promise<{ ok: boolean; order?: MobileRechargeOrderRecord }>;
  finalizeAndCreditCommission(params: RechargeFinalizeTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    finalizeTxn?: WalletTransactionRecord | null;
    commissionTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }>;
  refundHeldOrder(params: RechargeRefundTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    refundTxn?: WalletTransactionRecord | null;
    commissionReversalTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }>;
  getOrderById(orderId: string): Promise<MobileRechargeOrderRecord | null>;
  listOrdersForReseller(uid: string): Promise<{
    orders: MobileRechargeOrderRecord[];
    walletTransactions: WalletTransactionRecord[];
  }>;
  listAllOrdersForAdmin(limitCount?: number): Promise<MobileRechargeOrderRecord[]>;
  getSettings?(): Promise<MobileRechargeSettingsRecord | null>;
  saveSettings?(settings: MobileRechargeSettingsRecord): Promise<void>;
  getApiMetadata?(): Promise<MobileRechargeApiPublicMetadata | null>;
  saveApiMetadata?(meta: MobileRechargeApiPublicMetadata): Promise<void>;
  listOffers?(): Promise<MobileRechargeOfferRecord[]>;
  saveOffer?(offer: MobileRechargeOfferRecord): Promise<void>;
  deleteOffer?(offerId: string): Promise<void>;
  listAuditLogs?(limitCount?: number): Promise<MobileRechargeAuditLogRecord[]>;
  appendAuditLog?(
    log: MobileRechargeAuditLogRecord,
    adminAuditLog?: Record<string, unknown>
  ): Promise<void>;
}

export interface RechargeProviderAdapter {
  readonly adapterId: string;
  testConnection(params: {
    apiMetadata: MobileRechargeApiPublicMetadata;
    secrets: MobileRechargeApiSecrets;
  }): Promise<{
    ok: boolean;
    connectionStatus: MobileRechargeApiConnectionStatus;
    message: string;
    httpStatus?: number;
  }>;
  submitRecharge(params: {
    order: MobileRechargeOrderRecord;
    operatorConfig: MobileRechargeOperatorConfig;
    apiMetadata: MobileRechargeApiPublicMetadata;
    secrets: MobileRechargeApiSecrets;
  }): Promise<{
    accepted: boolean;
    providerVerified: boolean;
    status: MobileRechargeOrderStatus;
    providerTransactionId: string;
    providerResponseStatus: string;
    providerResponseMessage: string;
  }>;
  queryTransactionStatus?(params: {
    order: MobileRechargeOrderRecord;
    apiMetadata: MobileRechargeApiPublicMetadata;
    secrets: MobileRechargeApiSecrets;
  }): Promise<{
    verified: boolean;
    status: MobileRechargeOrderStatus;
    providerTransactionId: string;
    providerResponseStatus: string;
    providerResponseMessage: string;
  }>;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeBangladeshMobileNumber(raw: string): string {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '').trim();
  if (cleaned.startsWith('+880')) {
    return `0${cleaned.slice(4)}`;
  }
  if (cleaned.startsWith('880') && cleaned.length === 13) {
    return `0${cleaned.slice(3)}`;
  }
  return cleaned;
}

export function isValidBangladeshMobileNumber(normalized: string): boolean {
  return /^01[3-9][0-9]{8}$/.test(normalized);
}

export function maskMobileNumber(mobile: string): string {
  const clean = normalizeBangladeshMobileNumber(mobile);
  if (clean.length < 7) return clean;
  return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
}

export function maskCredentialPreview(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function createDefaultBanner(timestamp = nowIso()): MobileRechargePromotionalBanner {
  return {
    enabled: true,
    titleBn: 'দ্রুত ও নিরাপদ মোবাইল রিচার্জ',
    subtitleBn: 'প্রতিটি সফল রিচার্জে তাৎক্ষণিক রিসেলার ক্যাশব্যাক ও কমিশন পান',
    badgeBn: 'অফিসিয়াল রিচার্জ সেবা',
    imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_PATH,
    useGradient: false,
    updatedAt: timestamp,
    updatedByEmail: 'system_default',
  };
}

export function createDefaultOperators(timestamp = nowIso()): Record<MobileRechargeOperatorId, MobileRechargeOperatorConfig> {
  return {
    gp: {
      operatorId: 'gp',
      nameEn: 'Grameenphone (GP)',
      nameBn: 'গ্রামীণফোন (জিপি)',
      shortCode: 'GP',
      aliases: ['Grameenphone', 'GP'],
      enabled: true,
      availabilityStatus: 'available',
      minAmountBdt: 20,
      maxAmountBdt: null,
      supportedTypes: ['prepaid', 'postpaid'],
      apiOperatorCode: 'GP',
      apiEndpointOverride: '',
      updatedAt: timestamp,
    },
    robi: {
      operatorId: 'robi',
      nameEn: 'Robi',
      nameBn: 'রবি',
      shortCode: 'ROBI',
      aliases: ['Robi'],
      enabled: true,
      availabilityStatus: 'available',
      minAmountBdt: 20,
      maxAmountBdt: null,
      supportedTypes: ['prepaid', 'postpaid'],
      apiOperatorCode: 'ROBI',
      apiEndpointOverride: '',
      updatedAt: timestamp,
    },
    airtel: {
      operatorId: 'airtel',
      nameEn: 'Airtel (Cirkel)',
      nameBn: 'এয়ারটেল (সার্কেল)',
      shortCode: 'AIRTEL',
      aliases: ['Airtel', 'Cirkel'],
      enabled: true,
      availabilityStatus: 'available',
      minAmountBdt: 20,
      maxAmountBdt: null,
      supportedTypes: ['prepaid', 'postpaid'],
      apiOperatorCode: 'AIRTEL',
      apiEndpointOverride: '',
      updatedAt: timestamp,
    },
    banglalink: {
      operatorId: 'banglalink',
      nameEn: 'Banglalink',
      nameBn: 'বাংলালিংক',
      shortCode: 'BL',
      aliases: ['Banglalink', 'BL'],
      enabled: true,
      availabilityStatus: 'available',
      minAmountBdt: 20,
      maxAmountBdt: null,
      supportedTypes: ['prepaid', 'postpaid'],
      apiOperatorCode: 'BANGLALINK',
      apiEndpointOverride: '',
      updatedAt: timestamp,
    },
    teletalk: {
      operatorId: 'teletalk',
      nameEn: 'Teletalk',
      nameBn: 'টেলিটক',
      shortCode: 'TT',
      aliases: ['Teletalk', 'TT'],
      enabled: true,
      availabilityStatus: 'available',
      minAmountBdt: 20,
      maxAmountBdt: null,
      supportedTypes: ['prepaid', 'postpaid'],
      apiOperatorCode: 'TELETALK',
      apiEndpointOverride: '',
      updatedAt: timestamp,
    },
  };
}

export function createDefaultState(): MobileRechargePersistedState {
  const ts = nowIso();
  const commission: MobileRechargeCommissionSettings = {
    enabled: true,
    defaultPercentage: 2,
    appliesToAllEnabledOperators: true,
    appliesToNewOrdersOnly: true,
    updatedAt: ts,
    updatedByEmail: 'system_default',
  };

  const operators = createDefaultOperators(ts);
  const banner = createDefaultBanner(ts);

  const settings: MobileRechargeSettingsRecord = {
    docId: 'config',
    operationMode: 'manual',
    commission,
    operators,
    banner,
    apiConfigured: false,
    apiEnabled: false,
    apiMode: 'sandbox',
    apiConnectionStatus: 'not_configured',
    updatedAt: ts,
    updatedByEmail: 'system_default',
  };

  const apiMetadata: MobileRechargeApiPublicMetadata = {
    docId: 'config',
    providerName: '',
    baseUrl: '',
    endpointPath: '',
    apiVersion: 'v1',
    mode: 'sandbox',
    authType: 'header_key',
    authHeaderName: '',
    enabled: false,
    connectionStatus: 'not_configured',
    lastConnectionTestAt: '',
    lastConnectionTestOk: false,
    lastConnectionTestMessage: MOBILE_RECHARGE_UNAVAILABLE_EN,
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
    updatedAt: ts,
    updatedByEmail: 'system_default',
  };

  return {
    settings,
    apiMetadata,
    offers: {},
    orders: {},
    wallets: {},
    walletTransactions: {},
    auditLogs: [],
  };
}

export function isApiConfiguredFromConfig(
  apiMetadata: MobileRechargeApiPublicMetadata,
  secrets: MobileRechargeApiSecrets
): boolean {
  const hasBaseUrl = Boolean(apiMetadata.baseUrl && /^https?:\/\/.+/i.test(apiMetadata.baseUrl.trim()));
  const hasCredential = Boolean(
    secrets.apiKey.trim() || (secrets.username.trim() && secrets.apiSecret.trim())
  );
  return hasBaseUrl && hasCredential;
}

export function computeRechargeCommission(
  amountBdt: number,
  commission: MobileRechargeCommissionSettings
): { ratePercent: number; commissionAmountBdt: number; commissionEligible: boolean } {
  if (!commission.enabled || !Number.isFinite(commission.defaultPercentage) || commission.defaultPercentage <= 0) {
    return {
      ratePercent: 0,
      commissionAmountBdt: 0,
      commissionEligible: false,
    };
  }
  const rate = Math.max(0, Math.min(25, Math.round(commission.defaultPercentage * 100) / 100));
  const rateBasisPoints = Math.round(rate * 100);
  const amountPoisha = bdtToPoishaExact(amountBdt);
  const commissionPoisha = Math.round((amountPoisha * rateBasisPoints) / 10000);
  const commissionAmountBdt = poishaToBdtExact(commissionPoisha);
  return {
    ratePercent: rate,
    commissionAmountBdt,
    commissionEligible: commissionPoisha > 0,
  };
}

export function computeCallbackHmacSignature(params: {
  secret: string;
  orderId: string;
  providerTransactionId: string;
  status: string;
  amountBdt: number;
  timestamp?: string;
}): string {
  const base = `${params.orderId}|${params.providerTransactionId}|${params.status.toLowerCase()}|${bdtToPoishaExact(params.amountBdt)}`;
  const canonical = params.timestamp ? `${base}|${params.timestamp}` : base;
  return crypto.createHmac('sha256', params.secret).update(canonical).digest('hex');
}

export function buildProviderAuthHeaders(params: {
  apiMetadata: MobileRechargeApiPublicMetadata;
  secrets: MobileRechargeApiSecrets;
  includeContentType?: boolean;
}): Record<string, string> {
  const { apiMetadata, secrets, includeContentType } = params;
  const authType = secrets.authType || apiMetadata.authType || 'header_key';
  const customHeader = String(secrets.authHeaderName || apiMetadata.authHeaderName || '').trim();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-API-Version': apiMetadata.apiVersion || 'v1',
    'X-Recharge-Mode': apiMetadata.mode,
  };
  if (includeContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (authType === 'bearer_token') {
    const token = secrets.apiKey.trim() || secrets.apiSecret.trim();
    if (token) headers.Authorization = `Bearer ${token}`;
  } else if (authType === 'basic_auth') {
    const rawCreds = `${secrets.username.trim()}:${secrets.apiSecret.trim() || secrets.apiKey.trim()}`;
    headers.Authorization = `Basic ${Buffer.from(rawCreds, 'utf8').toString('base64')}`;
  } else if (authType === 'header_key') {
    if (secrets.apiKey) headers[customHeader || 'X-API-Key'] = secrets.apiKey;
    if (secrets.apiSecret) headers['X-API-Secret'] = secrets.apiSecret;
    if (secrets.username) headers['X-Account-Username'] = secrets.username;
  } else if (authType === 'body_credentials') {
    if (secrets.apiKey) headers[customHeader || 'X-API-Key'] = secrets.apiKey;
  }
  return headers;
}

export class DefaultHttpRechargeProviderAdapter implements RechargeProviderAdapter {
  readonly adapterId = 'generic_http_recharge_adapter';

  async testConnection(params: {
    apiMetadata: MobileRechargeApiPublicMetadata;
    secrets: MobileRechargeApiSecrets;
  }) {
    const { apiMetadata, secrets } = params;
    if (!isApiConfiguredFromConfig(apiMetadata, secrets)) {
      return {
        ok: false,
        connectionStatus: 'not_configured' as const,
        message:
          'API Configuration এখনো খালি আছে। কোনো API সংযুক্ত না থাকায় সিস্টেম নিরাপদভাবে Manual Recharge Mode-এ সক্রিয় রয়েছে।',
      };
    }

    const base = apiMetadata.baseUrl.trim().replace(/\/+$/, '');
    const ep = (apiMetadata.endpointPath || '').trim();
    const targetUrl = ep ? `${base}/${ep.replace(/^\/+/, '')}` : base;

    try {
      const headers = buildProviderAuthHeaders({ apiMetadata, secrets });

      const res = await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(6000),
      });

      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text().catch(() => '');
      const looksLikeHtml =
        contentType.includes('text/html') || /^\s*(<!doctype|<html|<)/i.test(rawText);

      if (looksLikeHtml) {
        return {
          ok: false,
          connectionStatus: 'failed' as const,
          httpStatus: res.status,
          message: `Provider endpoint returned HTML instead of JSON (HTTP ${res.status}). Check Base URL and Endpoint Path.`,
        };
      }

      if (res.ok) {
        return {
          ok: true,
          connectionStatus: apiMetadata.enabled ? ('connected' as const) : ('disabled' as const),
          httpStatus: res.status,
          message: `Provider responded HTTP ${res.status} (${apiMetadata.mode} mode).`,
        };
      }

      return {
        ok: false,
        connectionStatus: 'failed' as const,
        httpStatus: res.status,
        message: `Provider endpoint returned HTTP ${res.status}. Verify endpoint path and credentials.`,
      };
    } catch (err: any) {
      return {
        ok: false,
        connectionStatus: 'failed' as const,
        message: `Connection check failed: ${err?.message || 'Network unreachable'}`,
      };
    }
  }

  async submitRecharge(params: {
    order: MobileRechargeOrderRecord;
    operatorConfig: MobileRechargeOperatorConfig;
    apiMetadata: MobileRechargeApiPublicMetadata;
    secrets: MobileRechargeApiSecrets;
  }) {
    const { order, operatorConfig, apiMetadata, secrets } = params;
    if (!apiMetadata.enabled || !isApiConfiguredFromConfig(apiMetadata, secrets)) {
      return {
        accepted: false,
        providerVerified: false,
        status: 'failed' as MobileRechargeOrderStatus,
        providerTransactionId: '',
        providerResponseStatus: 'API_NOT_CONFIGURED',
        providerResponseMessage: MOBILE_RECHARGE_UNAVAILABLE_EN,
      };
    }

    const base = apiMetadata.baseUrl.trim().replace(/\/+$/, '');
    const ep = (
      operatorConfig.apiEndpointOverride ||
      apiMetadata.operatorMappings[order.operatorId]?.endpointPathOverride ||
      apiMetadata.endpointPath ||
      '/recharge'
    ).trim();
    const targetUrl = `${base}/${ep.replace(/^\/+/, '')}`;

    try {
      const headers = buildProviderAuthHeaders({
        apiMetadata,
        secrets,
        includeContentType: true,
      });
      const authType = secrets.authType || apiMetadata.authType || 'header_key';
      const bodyPayload: Record<string, unknown> = {
        orderId: order.orderId,
        operatorCode:
          apiMetadata.operatorMappings[order.operatorId]?.apiOperatorCode ||
          operatorConfig.apiOperatorCode,
        mobileNumber: order.mobileNumber,
        rechargeType: order.rechargeType,
        amountBdt: order.amountBdt,
        mode: apiMetadata.mode,
      };
      if (authType === 'body_credentials') {
        if (secrets.username) bodyPayload.username = secrets.username;
        if (secrets.apiKey) bodyPayload.apiKey = secrets.apiKey;
        if (secrets.apiSecret) bodyPayload.apiSecret = secrets.apiSecret;
      }

      const res = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(12000),
      });

      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text().catch(() => '');
      const looksLikeHtml =
        contentType.includes('text/html') || /^\s*(<!doctype|<html|<)/i.test(rawText);
      let body: any = {};
      if (!looksLikeHtml && rawText.trim()) {
        try {
          body = JSON.parse(rawText);
        } catch {
          body = {};
        }
      }
      const rawStatus = String(body?.status || '').trim().toLowerCase();
      const providerTxnId = String(body?.transactionId || body?.providerTransactionId || body?.trxId || '').trim();
      const providerMessage = looksLikeHtml
        ? `Provider endpoint returned HTML instead of JSON (HTTP ${res.status})`
        : String(body?.message || body?.messageBn || `HTTP ${res.status}`).slice(0, 480);

      if (!res.ok || looksLikeHtml) {
        const isTransientOrUncertain = !looksLikeHtml && (res.status >= 500 || res.status === 429 || res.status === 408);
        return {
          accepted: isTransientOrUncertain,
          providerVerified: false,
          status: isTransientOrUncertain ? ('processing' as const) : ('failed' as const),
          providerTransactionId: providerTxnId,
          providerResponseStatus: looksLikeHtml ? `HTML_RESPONSE_HTTP_${res.status}` : (rawStatus || `HTTP_${res.status}`),
          providerResponseMessage: providerMessage,
        };
      }

      if (rawStatus === 'successful' || rawStatus === 'success' || rawStatus === 'completed') {
        const verifiedSuccess = Boolean(body?.verified === true && providerTxnId);
        return {
          accepted: true,
          providerVerified: verifiedSuccess,
          status: verifiedSuccess ? ('successful' as const) : ('processing' as const),
          providerTransactionId: providerTxnId,
          providerResponseStatus: rawStatus.toUpperCase(),
          providerResponseMessage: providerMessage,
        };
      }

      if (rawStatus === 'failed' || rawStatus === 'error') {
        return {
          accepted: false,
          providerVerified: false,
          status: 'failed' as const,
          providerTransactionId: providerTxnId,
          providerResponseStatus: 'FAILED',
          providerResponseMessage: providerMessage,
        };
      }

      if (rawStatus === 'cancelled' || rawStatus === 'canceled') {
        return {
          accepted: false,
          providerVerified: false,
          status: 'cancelled' as const,
          providerTransactionId: providerTxnId,
          providerResponseStatus: 'CANCELLED',
          providerResponseMessage: providerMessage,
        };
      }

      return {
        accepted: true,
        providerVerified: false,
        status: rawStatus === 'pending' ? ('pending' as const) : ('processing' as const),
        providerTransactionId: providerTxnId,
        providerResponseStatus: (rawStatus || 'PROCESSING').toUpperCase(),
        providerResponseMessage: providerMessage,
      };
    } catch (err: any) {
      // Keep order in 'processing' on uncertain network/timeout errors so Admin can review safely without losing or auto-completing
      return {
        accepted: true,
        providerVerified: false,
        status: 'processing' as const,
        providerTransactionId: '',
        providerResponseStatus: 'GATEWAY_UNCERTAIN_NETWORK',
        providerResponseMessage: String(err?.message || 'Gateway response uncertain; held for Admin review').slice(0, 480),
      };
    }
  }
}

export type RechargeFirestoreHealthStatus = 'connected' | 'quota_exceeded' | 'unavailable';

export function classifyFirestoreError(err: unknown): {
  status: 'quota_exceeded' | 'unavailable';
  errorCode: string;
  message: string;
} {
  const msg = String((err as any)?.message || err || 'Firestore unavailable');
  const upper = msg.toUpperCase();
  if (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('HTTP_429') ||
    upper.includes('429')
  ) {
    return {
      status: 'quota_exceeded',
      errorCode: 'FIRESTORE_QUOTA_EXCEEDED',
      message: msg,
    };
  }
  return {
    status: 'unavailable',
    errorCode: 'FIRESTORE_UNAVAILABLE',
    message: msg,
  };
}

export class MobileRechargeEngine {
  private readonly stateFilePath: string;
  private readonly secretsFilePath: string;
  private readonly getEncryptionKey: () => Buffer;
  private readonly providerAdapter: RechargeProviderAdapter;
  private readonly walletBackend?: RechargeWalletBackend;
  private readonly processLocalLocks = new Map<string, Promise<unknown>>();
  private state: MobileRechargePersistedState;
  private secrets: MobileRechargeApiSecrets;
  private lastFirestoreSyncAt: string = '';
  private lastFirestoreStatus: RechargeFirestoreHealthStatus = 'connected';
  private lastFirestoreErrorCode: string = '';
  private lastFirestoreErrorMessage: string = '';

  constructor(options: {
    stateFilePath: string;
    secretsFilePath: string;
    getEncryptionKey: () => Buffer;
    providerAdapter?: RechargeProviderAdapter;
    walletBackend?: RechargeWalletBackend;
  }) {
    this.stateFilePath = options.stateFilePath;
    this.secretsFilePath = options.secretsFilePath;
    this.getEncryptionKey = options.getEncryptionKey;
    this.providerAdapter = options.providerAdapter ?? new DefaultHttpRechargeProviderAdapter();
    this.walletBackend = options.walletBackend;
    this.secrets = this.loadSecrets();
    this.state = this.loadState();
    this.syncSettingsFlags();
  }

  private recordFirestoreSuccess(): void {
    this.lastFirestoreSyncAt = nowIso();
    this.lastFirestoreStatus = 'connected';
    this.lastFirestoreErrorCode = '';
    this.lastFirestoreErrorMessage = '';
  }

  private recordFirestoreFailure(err: unknown): {
    status: 'quota_exceeded' | 'unavailable';
    errorCode: string;
    message: string;
  } {
    const classified = classifyFirestoreError(err);
    this.lastFirestoreStatus = classified.status;
    this.lastFirestoreErrorCode = classified.errorCode;
    this.lastFirestoreErrorMessage = classified.message;
    return classified;
  }

  private atomicWriteFileSync(targetPath: string, content: string): void {
    this.ensureParentDir(targetPath);
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
  }

  private async withLocalConcurrencyQueue<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const k = key || '__global__';
    const prev = this.processLocalLocks.get(k) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate);
    this.processLocalLocks.set(k, chained);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (this.processLocalLocks.get(k) === chained) {
        this.processLocalLocks.delete(k);
      }
    }
  }

  private ensureParentDir(filePath: string) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  private loadSecrets(): MobileRechargeApiSecrets {
    try {
      if (fs.existsSync(this.secretsFilePath)) {
        const disk = JSON.parse(fs.readFileSync(this.secretsFilePath, 'utf8'));
        const iv = Buffer.from(String(disk.ivHex || ''), 'hex');
        const tag = Buffer.from(String(disk.authTagHex || ''), 'hex');
        const cipherBytes = Buffer.from(String(disk.ciphertextHex || ''), 'hex');
        if (iv.length === 12 && tag.length === 16 && cipherBytes.length > 0) {
          const decipher = crypto.createDecipheriv('aes-256-gcm', this.getEncryptionKey(), iv);
          decipher.setAuthTag(tag);
          const plain = Buffer.concat([decipher.update(cipherBytes), decipher.final()]).toString('utf8');
          const parsed = JSON.parse(plain);
          const authTypeRaw = String(parsed.authType || '').trim();
          const authType: MobileRechargeAuthType =
            authTypeRaw === 'bearer_token' ||
            authTypeRaw === 'basic_auth' ||
            authTypeRaw === 'body_credentials'
              ? authTypeRaw
              : 'header_key';
          return {
            apiKey: String(parsed.apiKey || ''),
            apiSecret: String(parsed.apiSecret || ''),
            username: String(parsed.username || ''),
            authType,
            authHeaderName: String(parsed.authHeaderName || ''),
          };
        }
      }
    } catch {
      // fallback to empty secrets
    }
    return {
      apiKey: '',
      apiSecret: '',
      username: '',
      authType: 'header_key',
      authHeaderName: '',
    };
  }

  private saveSecrets(): void {
    const key = this.getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(this.secrets), 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    this.atomicWriteFileSync(
      this.secretsFilePath,
      JSON.stringify(
        {
          version: 1,
          encryptionAlgorithm: 'aes-256-gcm',
          ivHex: iv.toString('hex'),
          authTagHex: authTag.toString('hex'),
          ciphertextHex: encrypted.toString('hex'),
          updatedAt: nowIso(),
        },
        null,
        2
      )
    );
  }

  private loadState(): MobileRechargePersistedState {
    const def = createDefaultState();
    try {
      if (fs.existsSync(this.stateFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf8'));
        const loadedOrders: Record<string, MobileRechargeOrderRecord> =
          raw.orders && typeof raw.orders === 'object' ? raw.orders : {};
        for (const ord of Object.values(loadedOrders)) {
          if (!ord) continue;
          if (!ord.fulfillmentMode) {
            ord.fulfillmentMode = ord.providerResponseStatus === 'MANUAL_PENDING' ? 'manual' : 'automatic';
          }
          if (!ord.commissionStatus) {
            ord.commissionStatus = ord.commissionReversed
              ? 'reversed'
              : ord.commissionCredited
                ? 'credited'
                : 'unpaid';
          }
          if (!ord.walletPaymentStatus) {
            ord.walletPaymentStatus = 'not_applicable';
          }
        }
        const rawBanner = raw.settings?.banner;
        const shouldUpgradeUntouchedDefaultBanner =
          !rawBanner ||
          (rawBanner.updatedByEmail === 'system_default' &&
            (!String(rawBanner.imageUrl || '').trim() || rawBanner.useGradient === true));
        const resolvedBanner: MobileRechargePromotionalBanner = shouldUpgradeUntouchedDefaultBanner
          ? {
              ...def.settings.banner!,
              ...(rawBanner || {}),
              imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_PATH,
              useGradient: false,
            }
          : {
              ...def.settings.banner!,
              ...rawBanner,
            };
        return {
          settings: {
            ...def.settings,
            ...(raw.settings || {}),
            operationMode:
              raw.settings?.operationMode === 'automatic' ? 'automatic' : 'manual',
            commission: {
              ...def.settings.commission,
              ...(raw.settings?.commission || {}),
            },
            operators: {
              ...def.settings.operators,
              ...(raw.settings?.operators || {}),
            },
            banner: resolvedBanner,
          },
          apiMetadata: {
            ...def.apiMetadata,
            ...(raw.apiMetadata || {}),
            operatorMappings: {
              ...def.apiMetadata.operatorMappings,
              ...(raw.apiMetadata?.operatorMappings || {}),
            },
          },
          offers:
            raw.offers && typeof raw.offers === 'object' ? raw.offers : {},
          orders: loadedOrders,
          // Financial safety rule: Local snapshot is NEVER authoritative for wallet balances or ledger transactions
          wallets: {},
          walletTransactions: {},
          auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
        };
      }
    } catch {
      // fallback to default state
    }
    return def;
  }

  private saveState(): void {
    // Strip any wallet balance or transaction records before persisting local UI display snapshot
    this.state.wallets = {};
    this.state.walletTransactions = {};
    const payload = {
      _snapshotPolicy: 'NON_AUTHORITATIVE_DISPLAY_CACHE_ONLY',
      _lastFirestoreSyncAt: this.lastFirestoreSyncAt || null,
      _snapshotSavedAt: nowIso(),
      settings: this.state.settings,
      apiMetadata: this.state.apiMetadata,
      offers: this.state.offers,
      orders: this.state.orders,
      wallets: {},
      walletTransactions: {},
      auditLogs: this.state.auditLogs,
    };
    this.atomicWriteFileSync(this.stateFilePath, JSON.stringify(payload, null, 2));
  }

  private syncSettingsFlags(): void {
    const configured = isApiConfiguredFromConfig(this.state.apiMetadata, this.secrets);
    this.state.apiMetadata.hasApiKey = Boolean(this.secrets.apiKey.trim());
    this.state.apiMetadata.hasApiSecret = Boolean(this.secrets.apiSecret.trim());
    this.state.apiMetadata.hasUsername = Boolean(this.secrets.username.trim());
    this.state.apiMetadata.maskedApiKey = maskCredentialPreview(this.secrets.apiKey);
    this.state.apiMetadata.maskedApiSecret = maskCredentialPreview(this.secrets.apiSecret);
    this.state.apiMetadata.maskedUsername = maskCredentialPreview(this.secrets.username);
    this.state.apiMetadata.authType =
      this.secrets.authType || this.state.apiMetadata.authType || 'header_key';
    this.state.apiMetadata.authHeaderName =
      this.secrets.authHeaderName ?? this.state.apiMetadata.authHeaderName ?? '';

    if (!configured) {
      this.state.apiMetadata.enabled = false;
      this.state.apiMetadata.connectionStatus = 'not_configured';
    } else if (!this.state.apiMetadata.enabled) {
      this.state.apiMetadata.connectionStatus = 'disabled';
    } else if (this.state.apiMetadata.connectionStatus === 'not_configured' || this.state.apiMetadata.connectionStatus === 'disabled') {
      this.state.apiMetadata.connectionStatus = 'credentials_saved';
    }

    const apiReady = Boolean(configured && this.state.apiMetadata.enabled);
    // Strict Manual-mode safety: if API config is empty OR disabled, always keep/revert to Manual Recharge Mode
    this.state.settings.operationMode =
      this.state.settings.operationMode === 'automatic' && apiReady ? 'automatic' : 'manual';
    this.state.settings.apiConfigured = configured;
    this.state.settings.apiEnabled = apiReady;
    this.state.settings.apiMode = this.state.apiMetadata.mode;
    this.state.settings.apiConnectionStatus = this.state.apiMetadata.connectionStatus;
  }

  private appendAuditLog(params: {
    actionType: string;
    actorUid: string;
    actorEmail: string;
    targetType: MobileRechargeAuditLogRecord['targetType'];
    targetId: string;
    summary: string;
    details: Record<string, unknown>;
  }): MobileRechargeAuditLogRecord {
    const entry: MobileRechargeAuditLogRecord = {
      logId: `RCH-AUDIT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      actionType: params.actionType,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: params.targetType,
      targetId: params.targetId,
      summary: params.summary.slice(0, 480),
      detailsJson: JSON.stringify(params.details).slice(0, 1950),
      createdAt: nowIso(),
    };
    this.state.auditLogs.unshift(entry);
    if (this.state.auditLogs.length > 300) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 300);
    }
    return entry;
  }

  public async syncAuthoritativeConfigFromBackend(
    runtimeBackend?: RechargeWalletBackend,
    options?: { strictForTransaction?: boolean }
  ): Promise<{ syncedFromFirestore: boolean; firestoreStatus: RechargeFirestoreHealthStatus }> {
    const backend = runtimeBackend ?? this.walletBackend;
    if (!backend) {
      return { syncedFromFirestore: false, firestoreStatus: this.lastFirestoreStatus };
    }

    let settingsSynced = false;
    if (backend.getSettings) {
      try {
        const remoteSettings = await backend.getSettings();
        settingsSynced = true;
        this.recordFirestoreSuccess();
        if (remoteSettings && remoteSettings.docId === 'config') {
          const def = createDefaultState();
          this.state.settings = {
            ...def.settings,
            ...remoteSettings,
            operationMode: remoteSettings.operationMode === 'automatic' ? 'automatic' : 'manual',
            commission: {
              ...def.settings.commission,
              ...(remoteSettings.commission || {}),
            },
            operators: {
              ...def.settings.operators,
              ...(remoteSettings.operators || {}),
            },
            banner: remoteSettings.banner
              ? { ...def.settings.banner!, ...remoteSettings.banner }
              : def.settings.banner,
          };
        }
      } catch (err: any) {
        this.recordFirestoreFailure(err);
        if (options?.strictForTransaction) {
          throw err;
        }
      }
    } else {
      settingsSynced = true;
    }

    if (backend.getApiMetadata) {
      try {
        const remoteMeta = await backend.getApiMetadata();
        if (remoteMeta && remoteMeta.docId === 'config') {
          this.state.apiMetadata = {
            ...this.state.apiMetadata,
            ...remoteMeta,
            operatorMappings: {
              ...this.state.apiMetadata.operatorMappings,
              ...(remoteMeta.operatorMappings || {}),
            },
          };
        }
      } catch {
        // Retain persisted local API metadata when Firestore quota (429) or rules prevent read
      }
    }

    if (backend.listOffers) {
      try {
        const remoteOffers = await backend.listOffers();
        if (Array.isArray(remoteOffers)) {
          const map: Record<string, MobileRechargeOfferRecord> = {};
          for (const o of remoteOffers) {
            if (o?.offerId) map[o.offerId] = o;
          }
          this.state.offers = map;
        }
      } catch {
        // Retain persisted local offers when Firestore quota (429) or rules prevent read
      }
    }

    this.syncSettingsFlags();
    return {
      syncedFromFirestore: settingsSynced,
      firestoreStatus: this.lastFirestoreStatus,
    };
  }

  public getPublicOffers(): MobileRechargeOfferRecord[] {
    const nowMs = Date.now();
    return Object.values(this.state.offers || {})
      .filter((offer) => offer.publicationStatus === 'published')
      .map((offer) => {
        const expMs = offer.expiresAt ? new Date(offer.expiresAt).getTime() : NaN;
        const runtimeExpired = Number.isFinite(expMs) && expMs < nowMs;
        return runtimeExpired && offer.status === 'active'
          ? { ...offer, status: 'expired' as const }
          : { ...offer };
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  public getPublicConfig(): MobileRechargePublicConfig & {
    dataSource?: 'live_firestore' | 'cached_snapshot';
    isStaleSnapshot?: boolean;
    firestoreStatus?: RechargeFirestoreHealthStatus;
    lastSyncedAt?: string;
    firestoreWarningBn?: string;
  } {
    this.syncSettingsFlags();
    const s = this.state.settings;
    const isStale = this.lastFirestoreStatus !== 'connected';
    return {
      operationMode: s.operationMode,
      isManualModeAvailable: true,
      apiConfigured: s.apiConfigured,
      apiEnabled: s.apiEnabled,
      isApiReady: Boolean(s.apiConfigured && s.apiEnabled),
      apiMode: s.apiMode,
      apiConnectionStatus: s.apiConnectionStatus,
      unavailableMessageEn: MOBILE_RECHARGE_UNAVAILABLE_EN,
      unavailableMessageBn: MOBILE_RECHARGE_UNAVAILABLE_BN,
      commission: { ...s.commission },
      operators: VALID_RECHARGE_OPERATOR_IDS.map((id) => ({ ...s.operators[id] })),
      banner: s.banner ? { ...s.banner } : createDefaultBanner(s.updatedAt),
      offers: this.getPublicOffers(),
      updatedAt: s.updatedAt,
      dataSource: isStale ? 'cached_snapshot' : 'live_firestore',
      isStaleSnapshot: isStale,
      firestoreStatus: this.lastFirestoreStatus,
      lastSyncedAt: this.lastFirestoreSyncAt || s.updatedAt,
      ...(isStale
        ? {
            firestoreWarningBn:
              this.lastFirestoreStatus === 'quota_exceeded'
                ? 'সতর্কবার্তা: Firestore Read/Write Quota সাময়িকভাবে শেষ হয়েছে। বর্তমানে সর্বশেষ সংরক্ষিত Cached Snapshot প্রদর্শিত হচ্ছে এবং নতুন রিচার্জ লেনদেন সাময়িকভাবে বন্ধ রয়েছে।'
                : 'সতর্কবার্তা: Firestore সংযোগ সাময়িকভাবে বিচ্ছিন্ন। নতুন রিচার্জ লেনদেন সাময়িকভাবে বন্ধ রয়েছে।',
          }
        : {}),
    };
  }

  public getSettingsDocument(): MobileRechargeSettingsRecord {
    this.syncSettingsFlags();
    return this.state.settings;
  }

  public getAdminOverview(): {
    settings: MobileRechargeSettingsRecord;
    apiMetadata: MobileRechargeApiPublicMetadata;
    offers: MobileRechargeOfferRecord[];
    orders: MobileRechargeOrderRecord[];
    auditLogs: MobileRechargeAuditLogRecord[];
    dataSource: 'live_firestore' | 'cached_snapshot';
    isStaleSnapshot: boolean;
    firestoreStatus: RechargeFirestoreHealthStatus;
    lastSyncedAt: string;
    firestoreWarningBn?: string;
    firestoreErrorCode?: string;
  } {
    this.syncSettingsFlags();
    const orders = Object.values(this.state.orders).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const offers = Object.values(this.state.offers || {}).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    return {
      settings: this.state.settings,
      apiMetadata: { ...this.state.apiMetadata },
      offers,
      orders,
      auditLogs: this.state.auditLogs.slice(0, 100),
      dataSource: 'cached_snapshot',
      isStaleSnapshot: true,
      firestoreStatus: this.lastFirestoreStatus,
      lastSyncedAt: this.lastFirestoreSyncAt || this.state.settings.updatedAt,
    };
  }

  public async getAdminOverviewAsync(runtimeBackend?: RechargeWalletBackend): Promise<{
    settings: MobileRechargeSettingsRecord;
    apiMetadata: MobileRechargeApiPublicMetadata;
    offers: MobileRechargeOfferRecord[];
    orders: MobileRechargeOrderRecord[];
    auditLogs: MobileRechargeAuditLogRecord[];
    dataSource: 'live_firestore' | 'cached_snapshot';
    isStaleSnapshot: boolean;
    firestoreStatus: RechargeFirestoreHealthStatus;
    lastSyncedAt: string;
    firestoreWarningBn?: string;
    firestoreErrorCode?: string;
  }> {
    const backend = runtimeBackend ?? this.walletBackend;
    if (!backend) {
      return this.getAdminOverview();
    }
    const syncInfo = await this.syncAuthoritativeConfigFromBackend(backend);

    let liveOrdersSucceeded = false;
    let ordersFromBackend: MobileRechargeOrderRecord[] = [];
    try {
      ordersFromBackend = await backend.listAllOrdersForAdmin(300);
      liveOrdersSucceeded = true;
      this.recordFirestoreSuccess();
    } catch (err: any) {
      this.recordFirestoreFailure(err);
    }

    const [offersFromBackend, auditLogsFromBackend] = await Promise.all([
      backend.listOffers
        ? backend.listOffers().catch(() => null)
        : Promise.resolve(null),
      backend.listAuditLogs
        ? backend.listAuditLogs(100).catch(() => null)
        : Promise.resolve(null),
    ]);

    const isLiveAuthoritative = Boolean(syncInfo.syncedFromFirestore && liveOrdersSucceeded);

    if (isLiveAuthoritative) {
      // Authoritative Live Firestore mode: replace local order cache with live Firestore state (never mix stale local orders)
      const freshOrdersMap: Record<string, MobileRechargeOrderRecord> = {};
      for (const o of ordersFromBackend || []) {
        if (o?.orderId) freshOrdersMap[o.orderId] = o;
      }
      this.state.orders = freshOrdersMap;
      if (Array.isArray(offersFromBackend)) {
        const freshOffersMap: Record<string, MobileRechargeOfferRecord> = {};
        for (const ofr of offersFromBackend) {
          if (ofr?.offerId) freshOffersMap[ofr.offerId] = ofr;
        }
        this.state.offers = freshOffersMap;
      }
      if (Array.isArray(auditLogsFromBackend)) {
        this.state.auditLogs = auditLogsFromBackend.slice(0, 100);
      }
      this.saveState();

      const sortedLiveOrders = Object.values(freshOrdersMap)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 300);
      const sortedLiveOffers = Object.values(this.state.offers || {}).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );

      return {
        settings: this.state.settings,
        apiMetadata: { ...this.state.apiMetadata },
        offers: sortedLiveOffers,
        orders: sortedLiveOrders,
        auditLogs: this.state.auditLogs.slice(0, 100),
        dataSource: 'live_firestore',
        isStaleSnapshot: false,
        firestoreStatus: 'connected',
        lastSyncedAt: this.lastFirestoreSyncAt || nowIso(),
      };
    }

    // Fallback: Cached Snapshot (Stale — Read-Only UI Display Only; NEVER authoritative for financial mutations)
    const cachedOrders = Object.values(this.state.orders || {})
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 300);
    const cachedOffers = Object.values(this.state.offers || {}).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
    const cachedAuditLogs = (this.state.auditLogs || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 100);

    const status =
      this.lastFirestoreStatus === 'connected' ? 'unavailable' : this.lastFirestoreStatus;
    const warningBn =
      status === 'quota_exceeded'
        ? 'সতর্কবার্তা: Firestore Read/Write Quota সাময়িকভাবে শেষ হয়েছে (HTTP 429 RESOURCE_EXHAUSTED)। নিচে প্রদর্শিত তথ্যগুলো সর্বশেষ সংরক্ষিত Cached Snapshot (Stale Data — শুধুমাত্র দেখার জন্য), Live Firestore ডেটা নয়। আর্থিক নিরাপত্তার স্বার্থে নতুন রিচার্জ, ওয়ালেট হোল্ড, ফাইনাল সেটেলমেন্ট, রিফান্ড এবং কমিশন ক্রেডিট সাময়িকভাবে বন্ধ রাখা হয়েছে। কোটা স্বাভাবিক হলেই সিস্টেম স্বয়ংক্রিয়ভাবে Live Firestore মোডে ফিরে যাবে।'
        : 'সতর্কবার্তা: Live Firestore ডাটাবেসের সাথে সংযোগ সাময়িকভাবে বিচ্ছিন্ন রয়েছে। নিচে প্রদর্শিত তথ্যগুলো সর্বশেষ সংরক্ষিত Cached Snapshot (Stale Data — শুধুমাত্র দেখার জন্য)। সংযোগ স্বাভাবিক না হওয়া পর্যন্ত সকল আর্থিক লেনদেন নিরাপদভাবে বন্ধ থাকবে।';

    return {
      settings: this.state.settings,
      apiMetadata: { ...this.state.apiMetadata },
      offers: cachedOffers,
      orders: cachedOrders,
      auditLogs: cachedAuditLogs,
      dataSource: 'cached_snapshot',
      isStaleSnapshot: true,
      firestoreStatus: status,
      lastSyncedAt: this.lastFirestoreSyncAt || this.state.settings.updatedAt,
      firestoreWarningBn: warningBn,
      firestoreErrorCode: this.lastFirestoreErrorCode || 'FIRESTORE_UNAVAILABLE',
    };
  }

  public async getOrdersForResellerAsync(
    uid: string,
    runtimeBackend?: RechargeWalletBackend
  ): Promise<{
    orders: MobileRechargeOrderRecord[];
    walletTransactions: WalletTransactionRecord[];
    dataSource?: 'live_firestore' | 'cached_snapshot';
    isStaleSnapshot?: boolean;
  }> {
    const backend = runtimeBackend ?? this.walletBackend;
    const localOrders = Object.values(this.state.orders || {})
      .filter((o) => o && o.ownerUid === uid)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (!backend) {
      return {
        orders: localOrders,
        walletTransactions: [],
        dataSource: 'cached_snapshot',
        isStaleSnapshot: true,
      };
    }
    try {
      const remote = await backend.listOrdersForReseller(uid);
      this.recordFirestoreSuccess();
      return {
        orders: (remote.orders || []).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
        walletTransactions: (remote.walletTransactions || []).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
        dataSource: 'live_firestore',
        isStaleSnapshot: false,
      };
    } catch (err: any) {
      this.recordFirestoreFailure(err);
      return {
        orders: localOrders,
        walletTransactions: [],
        dataSource: 'cached_snapshot',
        isStaleSnapshot: true,
      };
    }
  }

  public getRawSecretsForServerUse(): MobileRechargeApiSecrets {
    return { ...this.secrets };
  }

  public updateOperatingMode(params: {
    mode: MobileRechargeOperatingMode;
    actorUid: string;
    actorEmail: string;
  }): {
    ok: boolean;
    statusCode: number;
    errorCode?: string;
    messageBn: string;
    auditLog?: MobileRechargeAuditLogRecord;
  } {
    this.syncSettingsFlags();
    const nextMode = params.mode;
    if (nextMode !== 'manual' && nextMode !== 'automatic') {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_OPERATION_MODE',
        messageBn: 'অনুগ্রহ করে Manual অথবা Automatic রিচার্জ মোড নির্বাচন করুন।',
      };
    }

    if (nextMode === 'automatic' && (!this.state.settings.apiConfigured || !this.state.settings.apiEnabled)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'API_REQUIRED_FOR_AUTOMATIC_MODE',
        messageBn:
          'Automatic API Recharge মোড চালু করার আগে Super Admin কর্তৃক বৈধ API ক্রেডেনশিয়াল সংরক্ষণ, Test Connection এবং API Enable করতে হবে।',
      };
    }

    const prevMode = this.state.settings.operationMode;
    const ts = nowIso();
    this.state.settings.operationMode = nextMode;
    this.state.settings.updatedAt = ts;
    this.state.settings.updatedByEmail = params.actorEmail;

    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_mode_changed',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'mode',
      targetId: 'config',
      summary: `Admin switched Mobile Recharge operating mode from ${prevMode} to ${nextMode}.`,
      details: { previousMode: prevMode, newMode: nextMode },
    });
    this.saveState();

    return {
      ok: true,
      statusCode: 200,
      messageBn:
        nextMode === 'manual'
          ? 'মোবাইল রিচার্জ মোড এখন Manual Recharge-এ সেট করা হয়েছে (পূর্বের সকল অর্ডার সুরক্ষিত আছে)।'
          : 'মোবাইল রিচার্জ মোড এখন Automatic API Recharge-এ সেট করা হয়েছে (পূর্বের সকল ম্যানুয়াল অর্ডার সুরক্ষিত আছে)।',
      auditLog,
    };
  }

  public updateOperators(params: {
    operators: Partial<Record<MobileRechargeOperatorId, Partial<MobileRechargeOperatorConfig>>>;
    actorUid: string;
    actorEmail: string;
  }): { ok: boolean; statusCode: number; messageBn: string; auditLog?: MobileRechargeAuditLogRecord } {
    const ts = nowIso();
    for (const opId of VALID_RECHARGE_OPERATOR_IDS) {
      const incoming = params.operators[opId];
      if (!incoming) continue;
      const existing = this.state.settings.operators[opId];
      const nextMin =
        incoming.minAmountBdt !== undefined ? Number(incoming.minAmountBdt) : existing.minAmountBdt;

      let nextMax: number | null = existing.maxAmountBdt ?? null;
      if (incoming.maxAmountBdt !== undefined) {
        if (incoming.maxAmountBdt === null || (incoming.maxAmountBdt as unknown) === '' || Number(incoming.maxAmountBdt) === 0) {
          nextMax = null;
        } else {
          nextMax = Number(incoming.maxAmountBdt);
        }
      }

      if (!Number.isFinite(nextMin) || nextMin < 20) {
        return {
          ok: false,
          statusCode: 400,
          messageBn: `${existing.nameEn} এর ন্যূনতম রিচার্জ সীমা কমপক্ষে ৳২০ হতে হবে।`,
        };
      }
      if (nextMax !== null && (!Number.isFinite(nextMax) || nextMax < nextMin || nextMax > 1000000)) {
        return {
          ok: false,
          statusCode: 400,
          messageBn: `${existing.nameEn} এর সর্বোচ্চ রিচার্জ সীমা সঠিক নয় (খালি রাখলে কোনো ফিক্সড লিমিট থাকবে না, অথবা Max >= Min হতে হবে)।`,
        };
      }

      const rawTypes = Array.isArray(incoming.supportedTypes)
        ? incoming.supportedTypes.filter((t): t is MobileRechargeType => t === 'prepaid' || t === 'postpaid')
        : existing.supportedTypes;
      if (rawTypes.length === 0) {
        return {
          ok: false,
          statusCode: 400,
          messageBn: `${existing.nameEn} এর জন্য কমপক্ষে একটি রিচার্জ টাইপ (Prepaid/Postpaid) সক্রিয় রাখুন।`,
        };
      }

      const nextCode =
        incoming.apiOperatorCode !== undefined
          ? String(incoming.apiOperatorCode).trim().slice(0, 64)
          : existing.apiOperatorCode;
      const nextEndpointOverride =
        incoming.apiEndpointOverride !== undefined
          ? String(incoming.apiEndpointOverride).trim().slice(0, 200)
          : existing.apiEndpointOverride;

      this.state.settings.operators[opId] = {
        ...existing,
        nameEn: incoming.nameEn ? String(incoming.nameEn).trim().slice(0, 80) : existing.nameEn,
        nameBn: incoming.nameBn ? String(incoming.nameBn).trim().slice(0, 80) : existing.nameBn,
        enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : existing.enabled,
        availabilityStatus:
          incoming.availabilityStatus === 'unavailable' || incoming.availabilityStatus === 'available'
            ? incoming.availabilityStatus
            : existing.availabilityStatus,
        minAmountBdt: Math.round(nextMin),
        maxAmountBdt: nextMax !== null ? Math.round(nextMax) : null,
        supportedTypes: Array.from(new Set(rawTypes)),
        apiOperatorCode: nextCode || existing.shortCode,
        apiEndpointOverride: nextEndpointOverride,
        updatedAt: ts,
        updatedByEmail: params.actorEmail,
      };

      this.state.apiMetadata.operatorMappings[opId] = {
        apiOperatorCode: this.state.settings.operators[opId].apiOperatorCode,
        endpointPathOverride: this.state.settings.operators[opId].apiEndpointOverride,
      };
    }

    this.state.settings.updatedAt = ts;
    this.state.settings.updatedByEmail = params.actorEmail;
    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_operators_updated',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'operators',
      targetId: 'all_operators',
      summary: 'Admin updated Mobile Recharge operator availability, limits, and API mappings.',
      details: { operators: this.state.settings.operators },
    });
    this.saveState();
    return {
      ok: true,
      statusCode: 200,
      messageBn: 'অপারেটর সেটিংস ও সীমা সফলভাবে সংরক্ষিত হয়েছে।',
      auditLog,
    };
  }

  public updateBanner(params: {
    enabled?: boolean;
    titleBn?: string;
    subtitleBn?: string;
    badgeBn?: string;
    imageUrl?: string;
    useGradient?: boolean;
    actorUid: string;
    actorEmail: string;
  }): { ok: boolean; statusCode: number; messageBn: string; banner: MobileRechargePromotionalBanner; auditLog: MobileRechargeAuditLogRecord } {
    const existing = this.state.settings.banner || createDefaultBanner();
    const ts = nowIso();
    const nextBanner: MobileRechargePromotionalBanner = {
      enabled: typeof params.enabled === 'boolean' ? params.enabled : existing.enabled,
      titleBn:
        params.titleBn !== undefined
          ? String(params.titleBn).trim().slice(0, 160)
          : existing.titleBn,
      subtitleBn:
        params.subtitleBn !== undefined
          ? String(params.subtitleBn).trim().slice(0, 320)
          : existing.subtitleBn,
      badgeBn:
        params.badgeBn !== undefined
          ? String(params.badgeBn).trim().slice(0, 80)
          : existing.badgeBn,
      imageUrl:
        params.imageUrl !== undefined
          ? String(params.imageUrl).trim().slice(0, 900000)
          : existing.imageUrl,
      useGradient:
        typeof params.useGradient === 'boolean' ? params.useGradient : existing.useGradient,
      updatedAt: ts,
      updatedByEmail: params.actorEmail,
    };
    this.state.settings.banner = nextBanner;
    this.state.settings.updatedAt = ts;
    this.state.settings.updatedByEmail = params.actorEmail;

    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_banner_updated',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'banner',
      targetId: 'config',
      summary: `Admin updated Mobile Recharge promotional banner (enabled=${nextBanner.enabled}, useGradient=${nextBanner.useGradient}).`,
      details: {
        enabled: nextBanner.enabled,
        titleBn: nextBanner.titleBn,
        useGradient: nextBanner.useGradient,
        hasImage: Boolean(nextBanner.imageUrl),
      },
    });
    this.saveState();
    return {
      ok: true,
      statusCode: 200,
      messageBn: 'মোবাইল রিচার্জ প্রোমোশনাল ব্যানার সফলভাবে সংরক্ষিত হয়েছে।',
      banner: nextBanner,
      auditLog,
    };
  }

  public upsertOffer(params: {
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
    status?: 'active' | 'expired';
    publicationStatus?: 'published' | 'draft';
    actorUid: string;
    actorEmail: string;
  }): {
    ok: boolean;
    statusCode: number;
    messageBn: string;
    offer?: MobileRechargeOfferRecord;
    auditLog?: MobileRechargeAuditLogRecord;
  } {
    const title = String(params.title || '').trim().slice(0, 240);
    if (title.length < 2) {
      return {
        ok: false,
        statusCode: 400,
        messageBn: 'অফারের শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।',
      };
    }

    const opId = String(params.operatorId || 'all').trim().toLowerCase() as 'all' | MobileRechargeOperatorId;
    if (opId !== 'all' && !VALID_RECHARGE_OPERATOR_IDS.includes(opId)) {
      return {
        ok: false,
        statusCode: 400,
        messageBn: 'সঠিক অপারেটর নির্বাচন করুন (All বা নির্দিষ্ট অপারেটর)।',
      };
    }

    const benefitDescription = String(params.benefitDescription || '').trim().slice(0, 1000);
    if (!benefitDescription) {
      return {
        ok: false,
        statusCode: 400,
        messageBn: 'অফারের সুবিধা বা ক্যাশব্যাকের বিবরণ লিখুন।',
      };
    }

    const validityText = String(params.validityText || '').trim().slice(0, 240) || 'সীমিত সময়ের জন্য';

    const parseOptAmount = (val: unknown): number | null => {
      if (val === undefined || val === null || val === '') return null;
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return null;
      return Math.round(n * 100) / 100;
    };

    const amountBdt = parseOptAmount(params.amountBdt);
    const minAmountBdt = parseOptAmount(params.minAmountBdt);
    const maxAmountBdt = parseOptAmount(params.maxAmountBdt);

    if (amountBdt !== null && amountBdt < 20) {
      return { ok: false, statusCode: 400, messageBn: 'অফারের রিচার্জ পরিমাণ কমপক্ষে ৳২০ হতে হবে।' };
    }
    if (minAmountBdt !== null && minAmountBdt < 20) {
      return { ok: false, statusCode: 400, messageBn: 'অফারের ন্যূনতম পরিমাণ কমপক্ষে ৳২০ হতে হবে।' };
    }
    if (minAmountBdt !== null && maxAmountBdt !== null && maxAmountBdt < minAmountBdt) {
      return { ok: false, statusCode: 400, messageBn: 'সর্বোচ্চ পরিমাণ অবশ্যই ন্যূনতম পরিমাণের চেয়ে বড় বা সমান হতে হবে।' };
    }

    const ts = nowIso();
    const cleanOfferId = String(params.offerId || '').trim();
    const existing = cleanOfferId ? this.state.offers[cleanOfferId] : undefined;
    const offerId =
      existing?.offerId ||
      (cleanOfferId && /^[a-zA-Z0-9_-]{3,80}$/.test(cleanOfferId)
        ? cleanOfferId
        : `RCH-OFFER-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`);

    const offer: MobileRechargeOfferRecord = {
      offerId,
      title,
      operatorId: opId,
      amountBdt,
      minAmountBdt,
      maxAmountBdt,
      benefitDescription,
      validityText,
      expiresAt: String(params.expiresAt || '').trim().slice(0, 64),
      imageUrl: String(params.imageUrl || '').trim().slice(0, 900000),
      status: params.status === 'expired' ? 'expired' : 'active',
      publicationStatus: params.publicationStatus === 'draft' ? 'draft' : 'published',
      createdAt: existing?.createdAt || ts,
      updatedAt: ts,
      updatedByEmail: params.actorEmail,
    };

    this.state.offers[offerId] = offer;
    const auditLog = this.appendAuditLog({
      actionType: existing ? 'mobile_recharge_offer_updated' : 'mobile_recharge_offer_created',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'offer',
      targetId: offerId,
      summary: `Admin ${existing ? 'updated' : 'created'} regular offer "${offer.title}" (${offer.publicationStatus}, ${offer.status}).`,
      details: {
        offerId,
        operatorId: offer.operatorId,
        publicationStatus: offer.publicationStatus,
        status: offer.status,
      },
    });
    this.saveState();

    return {
      ok: true,
      statusCode: existing ? 200 : 201,
      messageBn: existing
        ? 'নিয়মিত অফার সফলভাবে আপডেট হয়েছে।'
        : 'নতুন নিয়মিত অফার সফলভাবে সংরক্ষিত হয়েছে।',
      offer,
      auditLog,
    };
  }

  public deleteOffer(params: {
    offerId: string;
    actorUid: string;
    actorEmail: string;
  }): {
    ok: boolean;
    statusCode: number;
    messageBn: string;
    auditLog?: MobileRechargeAuditLogRecord;
  } {
    const offerId = String(params.offerId || '').trim();
    const existing = this.state.offers[offerId];
    if (!existing) {
      return {
        ok: false,
        statusCode: 404,
        messageBn: 'অফারটি খুঁজে পাওয়া যায়নি।',
      };
    }
    delete this.state.offers[offerId];
    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_offer_deleted',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'offer',
      targetId: offerId,
      summary: `Admin deleted regular offer "${existing.title}".`,
      details: { offerId, title: existing.title },
    });
    this.saveState();
    return {
      ok: true,
      statusCode: 200,
      messageBn: 'নিয়মিত অফার সফলভাবে মুছে ফেলা হয়েছে।',
      auditLog,
    };
  }

  public updateCommissionSettings(params: {
    enabled?: boolean;
    defaultPercentage?: number;
    appliesToAllEnabledOperators?: boolean;
    actorUid: string;
    actorEmail: string;
  }): { ok: boolean; statusCode: number; messageBn: string; auditLog?: MobileRechargeAuditLogRecord } {
    const nextPct =
      params.defaultPercentage !== undefined
        ? Number(params.defaultPercentage)
        : this.state.settings.commission.defaultPercentage;

    if (!Number.isFinite(nextPct) || nextPct < 0 || nextPct > 25) {
      return {
        ok: false,
        statusCode: 400,
        messageBn: 'কমিশন হার ০% থেকে ২৫% এর মধ্যে হতে হবে।',
      };
    }

    const prevPct = this.state.settings.commission.defaultPercentage;
    const ts = nowIso();
    this.state.settings.commission = {
      enabled:
        typeof params.enabled === 'boolean'
          ? params.enabled
          : this.state.settings.commission.enabled,
      defaultPercentage: Math.round(nextPct * 100) / 100,
      appliesToAllEnabledOperators:
        typeof params.appliesToAllEnabledOperators === 'boolean'
          ? params.appliesToAllEnabledOperators
          : this.state.settings.commission.appliesToAllEnabledOperators,
      appliesToNewOrdersOnly: true,
      updatedAt: ts,
      updatedByEmail: params.actorEmail,
    };
    this.state.settings.updatedAt = ts;
    this.state.settings.updatedByEmail = params.actorEmail;

    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_commission_updated',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'commission',
      targetId: 'config',
      summary: `Commission rate updated from ${prevPct}% to ${this.state.settings.commission.defaultPercentage}% (new eligible orders only).`,
      details: {
        previousPercentage: prevPct,
        newCommission: this.state.settings.commission,
      },
    });
    this.saveState();

    return {
      ok: true,
      statusCode: 200,
      messageBn: 'রিচার্জ কমিশন সেটিংস সংরক্ষিত হয়েছে (শুধুমাত্র নতুন অর্ডারে প্রযোজ্য হবে)।',
      auditLog,
    };
  }

  public updateApiConfig(params: {
    isSuperAdmin: boolean;
    actorUid: string;
    actorEmail: string;
    providerName?: string;
    baseUrl?: string;
    endpointPath?: string;
    apiVersion?: string;
    mode?: 'sandbox' | 'live';
    authType?: MobileRechargeAuthType;
    authHeaderName?: string;
    enabled?: boolean;
    apiKey?: string;
    apiSecret?: string;
    username?: string;
    clearCredentials?: boolean;
    operatorMappings?: Partial<
      Record<MobileRechargeOperatorId, { apiOperatorCode?: string; endpointPathOverride?: string }>
    >;
  }): { ok: boolean; statusCode: number; errorCode?: string; messageBn: string; auditLog?: MobileRechargeAuditLogRecord } {
    const normalizedAuthType: MobileRechargeAuthType | undefined =
      params.authType === 'bearer_token' ||
      params.authType === 'basic_auth' ||
      params.authType === 'body_credentials' ||
      params.authType === 'header_key'
        ? params.authType
        : undefined;

    const touchesAuthScheme = Boolean(
      normalizedAuthType !== undefined || params.authHeaderName !== undefined
    );

    const touchesSecrets = Boolean(
      params.clearCredentials ||
        (typeof params.apiKey === 'string' && params.apiKey.trim() && !params.apiKey.includes('••••')) ||
        (typeof params.apiSecret === 'string' && params.apiSecret.trim() && !params.apiSecret.includes('••••')) ||
        (typeof params.username === 'string' && params.username.trim() && !params.username.includes('••••'))
    );

    if (touchesSecrets && !params.isSuperAdmin) {
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'SUPER_ADMIN_ONLY_CREDENTIALS',
        messageBn:
          'সতর্কতা: শুধুমাত্র অনুমোদিত Super Admin সংবেদনশীল API Key / Secret / Username পরিবর্তন বা সংরক্ষণ করতে পারবেন।',
      };
    }

    const baseUrl =
      params.baseUrl !== undefined ? String(params.baseUrl).trim().slice(0, 400) : this.state.apiMetadata.baseUrl;
    if (baseUrl && !/^https?:\/\/.+/i.test(baseUrl)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_BASE_URL',
        messageBn: 'API Base URL অবশ্যই http:// অথবা https:// দিয়ে শুরু হতে হবে।',
      };
    }

    // Preview prospective secrets before mutating if caller requests enabling API
    const nextSecrets: MobileRechargeApiSecrets = params.clearCredentials
      ? {
          apiKey: '',
          apiSecret: '',
          username: '',
          authType: normalizedAuthType ?? this.secrets.authType ?? 'header_key',
          authHeaderName:
            params.authHeaderName !== undefined
              ? String(params.authHeaderName).trim().slice(0, 80)
              : this.secrets.authHeaderName || '',
        }
      : {
          apiKey:
            typeof params.apiKey === 'string' && params.apiKey.trim() && !params.apiKey.includes('••••')
              ? params.apiKey.trim()
              : this.secrets.apiKey,
          apiSecret:
            typeof params.apiSecret === 'string' && params.apiSecret.trim() && !params.apiSecret.includes('••••')
              ? params.apiSecret.trim()
              : this.secrets.apiSecret,
          username:
            typeof params.username === 'string' && params.username.trim() && !params.username.includes('••••')
              ? params.username.trim()
              : this.secrets.username,
          authType: normalizedAuthType ?? this.secrets.authType ?? 'header_key',
          authHeaderName:
            params.authHeaderName !== undefined
              ? String(params.authHeaderName).trim().slice(0, 80)
              : this.secrets.authHeaderName || '',
        };

    const prospectiveMeta: MobileRechargeApiPublicMetadata = {
      ...this.state.apiMetadata,
      baseUrl,
    };

    if (params.enabled === true && !isApiConfiguredFromConfig(prospectiveMeta, nextSecrets)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'API_CREDENTIALS_REQUIRED',
        messageBn:
          'API Connect/Enable করার আগে বৈধ API Base URL এবং অন্তত একটি API Key অথবা Username/Secret সংরক্ষণ করুন। খালি তথ্য দিয়ে API সক্রিয় করা যাবে না।',
      };
    }

    this.secrets = nextSecrets;
    if (touchesSecrets || touchesAuthScheme) {
      this.saveSecrets();
    }

    const ts = nowIso();
    this.state.apiMetadata.providerName =
      params.providerName !== undefined
        ? String(params.providerName).trim().slice(0, 160)
        : this.state.apiMetadata.providerName;
    this.state.apiMetadata.baseUrl = baseUrl;
    this.state.apiMetadata.endpointPath =
      params.endpointPath !== undefined
        ? String(params.endpointPath).trim().slice(0, 240)
        : this.state.apiMetadata.endpointPath;
    this.state.apiMetadata.apiVersion =
      params.apiVersion !== undefined
        ? String(params.apiVersion).trim().slice(0, 64)
        : this.state.apiMetadata.apiVersion;
    this.state.apiMetadata.mode = params.mode === 'live' ? 'live' : params.mode === 'sandbox' ? 'sandbox' : this.state.apiMetadata.mode;
    this.state.apiMetadata.authType = nextSecrets.authType;
    this.state.apiMetadata.authHeaderName = nextSecrets.authHeaderName;
    this.state.apiMetadata.enabled =
      typeof params.enabled === 'boolean' ? params.enabled : this.state.apiMetadata.enabled;
    this.state.apiMetadata.updatedAt = ts;
    this.state.apiMetadata.updatedByEmail = params.actorEmail;

    if (params.operatorMappings) {
      for (const opId of VALID_RECHARGE_OPERATOR_IDS) {
        const m = params.operatorMappings[opId];
        if (!m) continue;
        const code =
          m.apiOperatorCode !== undefined
            ? String(m.apiOperatorCode).trim().slice(0, 64)
            : this.state.apiMetadata.operatorMappings[opId].apiOperatorCode;
        const override =
          m.endpointPathOverride !== undefined
            ? String(m.endpointPathOverride).trim().slice(0, 200)
            : this.state.apiMetadata.operatorMappings[opId].endpointPathOverride;
        this.state.apiMetadata.operatorMappings[opId] = {
          apiOperatorCode: code,
          endpointPathOverride: override,
        };
        this.state.settings.operators[opId].apiOperatorCode = code;
        this.state.settings.operators[opId].apiEndpointOverride = override;
        this.state.settings.operators[opId].updatedAt = ts;
      }
    }

    const prevMode = this.state.settings.operationMode;
    this.state.settings.updatedAt = ts;
    this.state.settings.updatedByEmail = params.actorEmail;
    this.syncSettingsFlags();
    const revertedToManual = prevMode === 'automatic' && this.state.settings.operationMode === 'manual';

    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_api_config_saved',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'api_config',
      targetId: 'config',
      summary: `API configuration updated (provider="${this.state.apiMetadata.providerName || 'unset'}", mode=${this.state.apiMetadata.mode}, enabled=${this.state.apiMetadata.enabled}${revertedToManual ? ', revertedToManual=true' : ''}).`,
      details: {
        providerName: this.state.apiMetadata.providerName,
        baseUrl: this.state.apiMetadata.baseUrl,
        endpointPath: this.state.apiMetadata.endpointPath,
        authType: this.state.apiMetadata.authType,
        mode: this.state.apiMetadata.mode,
        enabled: this.state.apiMetadata.enabled,
        operationMode: this.state.settings.operationMode,
        revertedToManual,
        credentialsUpdated: touchesSecrets,
      },
    });
    this.saveState();

    return {
      ok: true,
      statusCode: 200,
      messageBn: revertedToManual
        ? 'API কনফিগারেশন সংরক্ষিত হয়েছে। API নিষ্ক্রিয়/খালি থাকায় সিস্টেম স্বয়ংক্রিয়ভাবে Manual Recharge Mode-এ ফিরে এসেছে।'
        : 'মোবাইল রিচার্জ API কনফিগারেশন নিরাপদে সংরক্ষিত হয়েছে।',
      auditLog,
    };
  }

  public async testApiConnection(params: {
    actorUid: string;
    actorEmail: string;
  }): Promise<{
    ok: boolean;
    connectionStatus: MobileRechargeApiConnectionStatus;
    message: string;
    auditLog: MobileRechargeAuditLogRecord;
  }> {
    const result = await this.providerAdapter.testConnection({
      apiMetadata: this.state.apiMetadata,
      secrets: this.secrets,
    });
    const ts = nowIso();
    this.state.apiMetadata.connectionStatus = result.connectionStatus;
    this.state.apiMetadata.lastConnectionTestAt = ts;
    this.state.apiMetadata.lastConnectionTestOk = result.ok;
    this.state.apiMetadata.lastConnectionTestMessage = result.message.slice(0, 480);
    this.state.apiMetadata.updatedAt = ts;
    this.state.settings.updatedAt = ts;
    this.syncSettingsFlags();

    const auditLog = this.appendAuditLog({
      actionType: 'mobile_recharge_api_connection_tested',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetType: 'api_test',
      targetId: 'config',
      summary: `Connection test (${result.connectionStatus}): ${result.message}`,
      details: {
        ok: result.ok,
        connectionStatus: result.connectionStatus,
        httpStatus: result.httpStatus ?? null,
      },
    });
    this.saveState();

    return {
      ok: result.ok,
      connectionStatus: result.connectionStatus,
      message: result.message,
      auditLog,
    };
  }

  public async placeOrder(
    params: {
      ownerUid: string;
      ownerName: string;
      ownerEmail: string;
      operatorId: string;
      mobileNumber: string;
      rechargeType: string;
      amountBdt: number;
      idempotencyKey?: string;
    },
    runtimeBackend?: RechargeWalletBackend
  ): Promise<{
    ok: boolean;
    statusCode: number;
    errorCode?: string;
    messageEn?: string;
    messageBn: string;
    deduplicated?: boolean;
    availableBalanceBdt?: number;
    requiredAmountBdt?: number;
    order?: MobileRechargeOrderRecord;
    walletTransaction?: WalletTransactionRecord | null;
  }> {
    const backend = runtimeBackend ?? this.walletBackend;
    if (!backend) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'WALLET_BACKEND_UNAVAILABLE',
        messageBn: 'Main Reseller Wallet সার্ভারের সাথে সংযোগ কনফিগার করা নেই। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      };
    }

    // Require explicit valid client idempotency key — never silently invent one on missing key
    const rawIdem = String(params.idempotencyKey || '').trim();
    if (!rawIdem || !/^[a-zA-Z0-9_-]{8,128}$/.test(rawIdem)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_IDEMPOTENCY_KEY',
        messageBn:
          'বৈধ Idempotency Key অনুপস্থিত বা অবৈধ। ডুপ্লিকেট লেনদেন প্রতিরোধে অনুগ্রহ করে রিচার্জ পেজ থেকে পুনরায় সাবমিট করুন।',
      };
    }

    try {
      await this.syncAuthoritativeConfigFromBackend(backend, { strictForTransaction: true });
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'SETTINGS_BACKEND_UNAVAILABLE',
        messageBn: `রিচার্জ কনফিগারেশন যাচাই করা যাচ্ছে না: ${err?.message || 'Firestore unreachable'}`,
      };
    }

    const opId = String(params.operatorId || '').trim().toLowerCase() as MobileRechargeOperatorId;
    if (!VALID_RECHARGE_OPERATOR_IDS.includes(opId)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_OPERATOR',
        messageBn: 'সঠিক মোবাইল অপারেটর নির্বাচন করুন।',
      };
    }

    const opCfg = this.state.settings.operators[opId];
    if (!opCfg.enabled || opCfg.availabilityStatus === 'unavailable') {
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'OPERATOR_UNAVAILABLE',
        messageBn: `${opCfg.nameBn} অপারেটরটি বর্তমানে রিচার্জের জন্য বন্ধ (Unavailable) রয়েছে।`,
      };
    }

    const rechargeType = String(params.rechargeType || '').trim().toLowerCase() as MobileRechargeType;
    if (rechargeType !== 'prepaid' && rechargeType !== 'postpaid') {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_RECHARGE_TYPE',
        messageBn: 'অনুগ্রহ করে Prepaid অথবা Postpaid নির্বাচন করুন।',
      };
    }
    if (!opCfg.supportedTypes.includes(rechargeType)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'UNSUPPORTED_RECHARGE_TYPE',
        messageBn: `${opCfg.nameBn} অপারেটরে ${rechargeType} রিচার্জ সক্রিয় নেই।`,
      };
    }

    const normalizedMobile = normalizeBangladeshMobileNumber(params.mobileNumber);
    if (!isValidBangladeshMobileNumber(normalizedMobile)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_MOBILE_NUMBER',
        messageBn: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর (01XXXXXXXXX) দিন।',
      };
    }

    const amountNum = Number(params.amountBdt);
    const effectiveMin = Math.max(20, Number(opCfg.minAmountBdt) || 20);
    const configuredMax =
      opCfg.maxAmountBdt !== null &&
      opCfg.maxAmountBdt !== undefined &&
      Number.isFinite(Number(opCfg.maxAmountBdt)) &&
      Number(opCfg.maxAmountBdt) > 0
        ? Number(opCfg.maxAmountBdt)
        : null;

    if (
      !Number.isFinite(amountNum) ||
      amountNum < effectiveMin ||
      (configuredMax !== null && amountNum > configuredMax) ||
      amountNum > 1000000
    ) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'AMOUNT_OUT_OF_RANGE',
        messageBn:
          configuredMax !== null
            ? `${opCfg.nameBn} এর জন্য রিচার্জের পরিমাণ অবশ্যই ৳${effectiveMin} থেকে ৳${configuredMax} এর মধ্যে হতে হবে।`
            : `${opCfg.nameBn} এর জন্য ন্যূনতম রিচার্জের পরিমাণ ৳${effectiveMin} হতে হবে।`,
      };
    }

    const amountPoisha = bdtToPoishaExact(amountNum);
    const cleanAmount = poishaToBdtExact(amountPoisha);
    const activeMode: MobileRechargeOperatingMode = this.state.settings.operationMode || 'manual';

    if (
      activeMode === 'automatic' &&
      (!this.state.settings.apiConfigured || !this.state.settings.apiEnabled)
    ) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'API_NOT_CONFIGURED',
        messageEn: MOBILE_RECHARGE_UNAVAILABLE_EN,
        messageBn: `${MOBILE_RECHARGE_UNAVAILABLE_EN} (${MOBILE_RECHARGE_UNAVAILABLE_BN})`,
      };
    }

    const requestFingerprint = crypto
      .createHash('sha256')
      .update(`${params.ownerUid}|${opId}|${normalizedMobile}|${rechargeType}|${amountPoisha}`, 'utf8')
      .digest('hex');

    const ts = nowIso();
    const idemDigest = crypto
      .createHash('sha256')
      .update(`${params.ownerUid}:${rawIdem}`, 'utf8')
      .digest('hex')
      .slice(0, 12)
      .toUpperCase();
    const orderId = `RCH-${idemDigest}`;
    const commCalc = computeRechargeCommission(cleanAmount, this.state.settings.commission);
    const holdTxnId = `RCH-HOLD-${orderId}`;
    const isAutomatic = activeMode === 'automatic';

    const holdTxn: WalletTransactionRecord = {
      transactionId: holdTxnId,
      resellerUid: params.ownerUid,
      orderId,
      withdrawalRequestId: '',
      type: 'mobile_recharge_payment_reserve',
      direction: 'debit',
      amount: cleanAmount,
      balanceAfterBdt: 0,
      currency: 'BDT',
      status: 'reserved',
      description: `মোবাইল রিচার্জ পেমেন্ট রিজার্ভ (${opCfg.nameEn} ${maskMobileNumber(normalizedMobile)} · ৳${cleanAmount})`,
      processedBy: params.ownerUid,
      idempotencyKey: `idem_rch_hold_${orderId}`,
      commissionSource: `Mobile Recharge (${opCfg.nameEn})`,
      commissionPercentage: commCalc.ratePercent,
      createdAt: ts,
      updatedAt: ts,
    };

    const order: MobileRechargeOrderRecord = {
      orderId,
      ownerUid: params.ownerUid,
      ownerName: String(params.ownerName || 'রিসেলার').slice(0, 160),
      ownerEmail: String(params.ownerEmail || '').slice(0, 180),
      operatorId: opId,
      operatorNameEn: opCfg.nameEn,
      operatorNameBn: opCfg.nameBn,
      mobileNumber: normalizedMobile,
      maskedMobileNumber: maskMobileNumber(normalizedMobile),
      rechargeType,
      amountBdt: cleanAmount,
      fulfillmentMode: isAutomatic ? 'automatic' : 'manual',
      commissionRatePercentSnapshot: commCalc.ratePercent,
      commissionAmountBdt: commCalc.commissionAmountBdt,
      commissionEligible: commCalc.commissionEligible,
      commissionCredited: false,
      commissionWalletTxnId: '',
      commissionCreditedAt: '',
      commissionReversed: false,
      commissionReversalTxnId: '',
      commissionReversedAt: '',
      commissionStatus: 'unpaid',
      walletPaymentStatus: 'reserved',
      walletHoldTxnId: holdTxnId,
      walletFinalizeTxnId: '',
      walletRefundTxnId: '',
      walletBalanceBeforeBdt: 0,
      walletBalanceAfterHoldBdt: 0,
      walletSyncStatus: 'synced',
      status: isAutomatic ? 'processing' : 'pending',
      providerNameSnapshot: isAutomatic
        ? this.state.apiMetadata.providerName || 'Configured Provider'
        : 'Manual Admin Processing',
      providerTransactionId: '',
      providerResponseStatus: isAutomatic ? 'SUBMITTING' : 'MANUAL_PENDING',
      providerResponseMessage: isAutomatic
        ? 'Submitting request to configured Mobile Recharge provider API.'
        : 'Manual recharge request submitted. Wallet payment reserved; pending Admin execution.',
      providerResponseVerified: false,
      apiModeSnapshot: this.state.apiMetadata.mode,
      completedByAdminUid: '',
      completedByAdminEmail: '',
      completedAt: '',
      failureOrCancelReason: '',
      idempotencyKey: rawIdem,
      statusHistory: [
        {
          eventId: `EVT-${Date.now().toString(36).toUpperCase()}`,
          status: isAutomatic ? 'processing' : 'pending',
          note: isAutomatic
            ? 'Reseller submitted automatic API recharge request; Main Wallet payment reserved and forwarding to provider.'
            : 'Reseller submitted manual recharge request; Main Wallet payment reserved and awaiting Admin execution.',
          actorRole: 'reseller',
          actorUid: params.ownerUid,
          actorEmail: params.ownerEmail,
          createdAt: ts,
        },
      ],
      adminNote: '',
      createdAt: ts,
      updatedAt: ts,
    };

    // Execute genuine atomic Firestore transaction (wallet + hold txn + order + idempotency guard)
    let reserveRes: Awaited<ReturnType<RechargeWalletBackend['reserveForOrder']>>;
    try {
      reserveRes = await backend.reserveForOrder({
        uid: params.ownerUid,
        order,
        holdTxn,
        requestFingerprint,
        isAutomaticMode: isAutomatic,
      });
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'WALLET_TRANSACTION_FAILED',
        requiredAmountBdt: cleanAmount,
        messageBn: `Main Reseller Wallet লেনদেন সম্পন্ন না হওয়ায় অনুরোধটি নিরাপদে বাতিল হয়েছে: ${err?.message || 'Service unavailable'}`,
      };
    }

    if (!reserveRes.ok) {
      return {
        ok: false,
        statusCode: reserveRes.statusCode || 400,
        errorCode: reserveRes.errorCode || 'WALLET_RESERVE_FAILED',
        availableBalanceBdt: reserveRes.balanceBeforeBdt,
        requiredAmountBdt: cleanAmount,
        messageBn: reserveRes.messageBn || MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN,
      };
    }

    // Idempotent replay returned directly from Firestore idempotency guard (never double-debit or re-dispatch)
    if (reserveRes.deduplicated && reserveRes.existingOrder) {
      return {
        ok: true,
        statusCode: 200,
        deduplicated: true,
        order: reserveRes.existingOrder,
        walletTransaction: reserveRes.existingHoldTxn ?? null,
        availableBalanceBdt:
          typeof reserveRes.balanceAfterBdt === 'number'
            ? reserveRes.balanceAfterBdt
            : reserveRes.existingOrder.walletBalanceAfterHoldBdt,
        messageBn: reserveRes.messageBn || 'এই রিচার্জ অনুরোধটি ইতিমধ্যে গৃহীত হয়েছে।',
      };
    }

    order.walletBalanceBeforeBdt = roundBdtExact(reserveRes.balanceBeforeBdt ?? 0);
    order.walletBalanceAfterHoldBdt = roundBdtExact(reserveRes.balanceAfterBdt ?? 0);
    holdTxn.balanceAfterBdt = order.walletBalanceAfterHoldBdt;

    this.state.orders[order.orderId] = { ...order };
    this.saveState();

    // MODE A: MANUAL RECHARGE
    if (!isAutomatic) {
      return {
        ok: true,
        statusCode: 201,
        order,
        walletTransaction: holdTxn,
        availableBalanceBdt: order.walletBalanceAfterHoldBdt,
        messageBn:
          'রিচার্জ অনুরোধ সফলভাবে জমা হয়েছে এবং Main Reseller Wallet থেকে টাকা সংরক্ষিত (Hold) হয়েছে। অ্যাডমিন সম্পন্ন করার পর ২% কমিশন যুক্ত হবে।',
      };
    }

    // MODE B: AUTOMATIC API RECHARGE (After Firestore reserve succeeds)
    const gatewayResult = await this.providerAdapter.submitRecharge({
      order,
      operatorConfig: opCfg,
      apiMetadata: this.state.apiMetadata,
      secrets: this.secrets,
    });

    const afterTs = nowIso();
    const providerEvent: MobileRechargeOrderStatusEvent = {
      eventId: `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      status: gatewayResult.status,
      note: gatewayResult.providerResponseMessage || `Provider status: ${gatewayResult.providerResponseStatus}`,
      actorRole: 'provider',
      createdAt: afterTs,
    };

    if (
      (gatewayResult.status === 'successful' || gatewayResult.status === 'completed') &&
      gatewayResult.providerVerified &&
      gatewayResult.providerTransactionId
    ) {
      try {
        const settled = await backend.finalizeAndCreditCommission({
          orderId: order.orderId,
          targetStatus: 'successful',
          actorRole: 'provider',
          providerTransactionId: gatewayResult.providerTransactionId,
          providerResponseStatus: gatewayResult.providerResponseStatus,
          providerResponseMessage: gatewayResult.providerResponseMessage,
          providerResponseVerified: true,
          finalizeTxnDescription: `মোবাইল রিচার্জ পেমেন্ট চূড়ান্ত (${order.operatorNameEn} ${order.maskedMobileNumber} · অর্ডার #${order.orderId})`,
          commissionTxnDescription: `মোবাইল রিচার্জ কমিশন (${order.operatorNameEn} ${order.maskedMobileNumber} · ৳${order.amountBdt} এর ${order.commissionRatePercentSnapshot}% · API)`,
          statusEvent: providerEvent,
        });
        if (!settled.ok || !settled.order) {
          throw new Error(settled.messageBn || 'Commission settlement transaction declined');
        }
        return {
          ok: true,
          statusCode: 201,
          order: settled.order,
          walletTransaction: settled.commissionTxn || settled.finalizeTxn || holdTxn,
          availableBalanceBdt: settled.walletBalanceAfterBdt ?? order.walletBalanceAfterHoldBdt,
          messageBn: 'রিচার্জ সফল হয়েছে, পেমেন্ট চূড়ান্ত হয়েছে এবং কমিশন মূল ওয়ালেটে যুক্ত হয়েছে।',
        };
      } catch (err: any) {
        return {
          ok: false,
          statusCode: 503,
          errorCode: 'SETTLEMENT_BACKEND_ERROR',
          order,
          messageBn: `রিচার্জ প্রোভাইডার সফল উত্তর দিয়েছে কিন্তু ওয়ালেট সেটেলমেন্ট সম্পন্ন হয়নি (${err?.message || 'Firestore error'})। অ্যাডমিন পুনরায় রিকনসাইল করতে পারবেন।`,
        };
      }
    }

    if (gatewayResult.status === 'failed' || gatewayResult.status === 'cancelled') {
      const reason = gatewayResult.providerResponseMessage || 'Provider declined recharge';
      try {
        const refunded = await backend.refundHeldOrder({
          orderId: order.orderId,
          targetStatus: gatewayResult.status,
          actorRole: 'provider',
          reason,
          providerTransactionId: gatewayResult.providerTransactionId,
          providerResponseStatus: gatewayResult.providerResponseStatus,
          providerResponseMessage: gatewayResult.providerResponseMessage,
          providerResponseVerified: false,
          statusEvent: providerEvent,
        });
        if (!refunded.ok || !refunded.order) {
          throw new Error(refunded.messageBn || 'Refund transaction declined');
        }
        return {
          ok: true,
          statusCode: 201,
          order: refunded.order,
          walletTransaction: refunded.refundTxn || holdTxn,
          availableBalanceBdt: refunded.walletBalanceAfterBdt ?? order.walletBalanceBeforeBdt,
          messageBn: `রিচার্জ ব্যর্থ হয়েছে: ${reason}। আপনার Main Reseller Wallet ব্যালেন্স সম্পূর্ণ ফেরত দেওয়া হয়েছে।`,
        };
      } catch (err: any) {
        return {
          ok: false,
          statusCode: 503,
          errorCode: 'REFUND_BACKEND_ERROR',
          order,
          messageBn: `প্রোভাইডার রিচার্জ ব্যর্থ হয়েছে কিন্তু ওয়ালেট রিফান্ড সংরক্ষিত হয়নি (${err?.message || 'Firestore error'})। পুনরায় চেষ্টা করা যাবে।`,
        };
      }
    }

    // Processing / Pending / Uncertain gateway state: update order snapshot cleanly, NO commission credited
    if (backend.updateAutomaticDispatchOutcome) {
      try {
        const updated = await backend.updateAutomaticDispatchOutcome({
          orderId: order.orderId,
          status: gatewayResult.status,
          providerTransactionId: gatewayResult.providerTransactionId || '',
          providerResponseStatus: gatewayResult.providerResponseStatus,
          providerResponseMessage: gatewayResult.providerResponseMessage,
          providerResponseVerified: false,
          statusEvent: providerEvent,
          updatedAt: afterTs,
        });
        if (updated.order) {
          return {
            ok: true,
            statusCode: 201,
            order: updated.order,
            walletTransaction: holdTxn,
            availableBalanceBdt: order.walletBalanceAfterHoldBdt,
            messageBn:
              'রিচার্জ অনুরোধ প্রক্রিয়াধীন রয়েছে এবং পেমেন্ট সংরক্ষিত আছে (যাচাইকৃত সফল রিচার্জের পর কমিশন যুক্ত হবে)।',
          };
        }
      } catch {
        // Order remains in Firestore as 'processing' + 'reserved' safely
      }
    }

    return {
      ok: true,
      statusCode: 201,
      order: {
        ...order,
        status: gatewayResult.status,
        providerTransactionId: gatewayResult.providerTransactionId || '',
        providerResponseStatus: gatewayResult.providerResponseStatus,
        providerResponseMessage: gatewayResult.providerResponseMessage,
        providerResponseVerified: false,
        updatedAt: afterTs,
      },
      walletTransaction: holdTxn,
      availableBalanceBdt: order.walletBalanceAfterHoldBdt,
      messageBn:
        'রিচার্জ অনুরোধ প্রক্রিয়াধীন রয়েছে এবং পেমেন্ট সংরক্ষিত আছে (যাচাইকৃত সফল রিচার্জের পর কমিশন যুক্ত হবে)।',
    };
  }

  public async processProviderCallback(
    params: {
      orderId: string;
      providerTransactionId: string;
      status: string;
      amountBdt?: number;
      operatorId?: string;
      timestamp?: string;
      providerResponseMessage?: string;
      signatureHeader?: string;
      secretHeader?: string;
    },
    runtimeBackend?: RechargeWalletBackend
  ): Promise<{
    ok: boolean;
    statusCode: number;
    errorCode?: string;
    message: string;
    order?: MobileRechargeOrderRecord;
    walletTransaction?: WalletTransactionRecord | null;
    duplicateIgnored?: boolean;
  }> {
    const backend = runtimeBackend ?? this.walletBackend;
    if (!backend) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'WALLET_BACKEND_UNAVAILABLE',
        message: 'Authoritative Firestore backend is unavailable.',
      };
    }

    const orderId = String(params.orderId || '').trim();
    const providerTxnId = String(params.providerTransactionId || '').trim();
    const rawStatus = String(params.status || '').trim().toLowerCase() as MobileRechargeOrderStatus;

    if (!orderId || !providerTxnId || !VALID_RECHARGE_STATUSES.includes(rawStatus)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_CALLBACK_PAYLOAD',
        message: 'Missing or invalid orderId, providerTransactionId, or status.',
      };
    }

    // Strict timestamp replay window check when timestamp is provided
    const tsParam = String(params.timestamp || '').trim();
    if (tsParam) {
      const parsedMs = /^\d+$/.test(tsParam)
        ? tsParam.length <= 10
          ? Number(tsParam) * 1000
          : Number(tsParam)
        : new Date(tsParam).getTime();
      if (!Number.isFinite(parsedMs) || Math.abs(Date.now() - parsedMs) > 5 * 60 * 1000) {
        return {
          ok: false,
          statusCode: 401,
          errorCode: 'CALLBACK_TIMESTAMP_EXPIRED',
          message: 'Callback timestamp missing or outside the allowed 5-minute window.',
        };
      }
    }

    const storedSecret = this.secrets.apiSecret.trim();
    if (!storedSecret) {
      return {
        ok: false,
        statusCode: 401,
        errorCode: 'PROVIDER_SECRET_NOT_CONFIGURED',
        message: 'Provider callback verification secret is not configured.',
      };
    }

    let initialOrder: MobileRechargeOrderRecord | null = null;
    try {
      initialOrder = await backend.getOrderById(orderId);
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'ORDER_LOOKUP_FAILED',
        message: `Failed to verify order from Firestore: ${err?.message || 'Service unavailable'}`,
      };
    }

    if (!initialOrder) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        message: 'Recharge order not found.',
      };
    }

    // Verify HMAC signature or explicit secret header
    const callbackAmtNum =
      params.amountBdt !== undefined ? Number(params.amountBdt) : initialOrder.amountBdt;
    const expectedHmacBase = computeCallbackHmacSignature({
      secret: storedSecret,
      orderId,
      providerTransactionId: providerTxnId,
      status: rawStatus,
      amountBdt: callbackAmtNum,
    });
    const expectedHmacWithTs = tsParam
      ? computeCallbackHmacSignature({
          secret: storedSecret,
          orderId,
          providerTransactionId: providerTxnId,
          status: rawStatus,
          amountBdt: callbackAmtNum,
          timestamp: tsParam,
        })
      : '';

    let verified = false;
    const sig = String(params.signatureHeader || '').trim();
    if (sig) {
      if (sig.length === expectedHmacWithTs.length && expectedHmacWithTs) {
        try {
          verified = crypto.timingSafeEqual(
            Buffer.from(sig, 'utf8'),
            Buffer.from(expectedHmacWithTs, 'utf8')
          );
        } catch {
          verified = false;
        }
      }
      if (!verified && sig.length === expectedHmacBase.length && !tsParam) {
        try {
          verified = crypto.timingSafeEqual(
            Buffer.from(sig, 'utf8'),
            Buffer.from(expectedHmacBase, 'utf8')
          );
        } catch {
          verified = false;
        }
      }
    } else if (
      params.secretHeader &&
      String(params.secretHeader).trim().length === storedSecret.length
    ) {
      try {
        verified = crypto.timingSafeEqual(
          Buffer.from(String(params.secretHeader).trim(), 'utf8'),
          Buffer.from(storedSecret, 'utf8')
        );
      } catch {
        verified = false;
      }
    }

    if (!verified) {
      return {
        ok: false,
        statusCode: 401,
        errorCode: 'INVALID_CALLBACK_SIGNATURE',
        message: 'Unverified provider callback rejected.',
      };
    }

    if (
      params.amountBdt === undefined ||
      !Number.isFinite(Number(params.amountBdt)) ||
      bdtToPoishaExact(Number(params.amountBdt)) !== bdtToPoishaExact(initialOrder.amountBdt)
    ) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'AMOUNT_MISMATCH',
        message: 'Callback amount is missing or does not match authoritative order amount.',
      };
    }

    if (
      params.operatorId !== undefined &&
      String(params.operatorId).trim() !== '' &&
      String(params.operatorId).trim().toLowerCase() !== initialOrder.operatorId
    ) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'OPERATOR_MISMATCH',
        message: 'Callback operatorId does not match authoritative order operatorId.',
      };
    }

    const ts = nowIso();
    const msg = String(params.providerResponseMessage || `Provider confirmed ${rawStatus}`).slice(0, 480);
    const statusEvent: MobileRechargeOrderStatusEvent = {
      eventId: `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      status: rawStatus,
      note: `Verified provider callback (${providerTxnId}): ${rawStatus}`,
      actorRole: 'provider',
      createdAt: ts,
    };

    try {
      if (rawStatus === 'successful' || rawStatus === 'completed') {
        const res = await backend.finalizeAndCreditCommission({
          orderId,
          targetStatus: rawStatus,
          actorRole: 'provider',
          providerTransactionId: providerTxnId,
          providerResponseStatus: rawStatus.toUpperCase(),
          providerResponseMessage: msg,
          providerResponseVerified: true,
          finalizeTxnDescription: `মোবাইল রিচার্জ পেমেন্ট চূড়ান্ত (${initialOrder.operatorNameEn} ${initialOrder.maskedMobileNumber} · অর্ডার #${orderId})`,
          commissionTxnDescription: `মোবাইল রিচার্জ কমিশন (${initialOrder.operatorNameEn} ${initialOrder.maskedMobileNumber} · ৳${initialOrder.amountBdt} এর ${initialOrder.commissionRatePercentSnapshot}% · API)`,
          statusEvent,
          isCallback: true,
          callbackReplayKey: true,
        });
        if (!res.ok) {
          return {
            ok: false,
            statusCode: res.statusCode || 400,
            errorCode: res.errorCode,
            message: res.messageBn || 'Failed to finalize order callback.',
          };
        }
        return {
          ok: true,
          statusCode: res.statusCode || 200,
          duplicateIgnored: Boolean(res.duplicateIgnored),
          order: res.order,
          walletTransaction: res.duplicateIgnored ? null : res.commissionTxn || res.finalizeTxn || null,
          message: res.duplicateIgnored
            ? `Duplicate ${rawStatus} callback safely ignored.`
            : `Order ${orderId} updated to ${rawStatus}.`,
        };
      }

      if (rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'refunded') {
        const res = await backend.refundHeldOrder({
          orderId,
          targetStatus: rawStatus,
          actorRole: 'provider',
          reason: msg,
          providerTransactionId: providerTxnId,
          providerResponseStatus: rawStatus.toUpperCase(),
          providerResponseMessage: msg,
          providerResponseVerified: true,
          statusEvent,
          isCallback: true,
          callbackReplayKey: true,
        });
        if (!res.ok) {
          return {
            ok: false,
            statusCode: res.statusCode || 400,
            errorCode: res.errorCode,
            message: res.messageBn || 'Failed to refund order callback.',
          };
        }
        return {
          ok: true,
          statusCode: res.statusCode || 200,
          duplicateIgnored: Boolean(res.duplicateIgnored),
          order: res.order,
          walletTransaction: res.duplicateIgnored ? null : res.refundTxn || res.commissionReversalTxn || null,
          message: res.duplicateIgnored
            ? `Duplicate ${rawStatus} callback safely ignored.`
            : `Order ${orderId} updated to ${rawStatus}.`,
        };
      }

      // Non-terminal pending/processing update — never credits commission
      if (backend.updateAutomaticDispatchOutcome) {
        const updated = await backend.updateAutomaticDispatchOutcome({
          orderId,
          status: rawStatus,
          providerTransactionId: providerTxnId,
          providerResponseStatus: rawStatus.toUpperCase(),
          providerResponseMessage: msg,
          providerResponseVerified: false,
          statusEvent,
          updatedAt: ts,
        });
        return {
          ok: true,
          statusCode: 200,
          order: updated.order || initialOrder,
          walletTransaction: null,
          message: `Order ${orderId} updated to ${rawStatus}.`,
        };
      }

      return {
        ok: true,
        statusCode: 200,
        order: initialOrder,
        walletTransaction: null,
        message: `Order ${orderId} kept in ${rawStatus}.`,
      };
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'CALLBACK_TRANSACTION_FAILED',
        message: `Authoritative wallet transaction failed cleanly: ${err?.message || 'Firestore unavailable'}`,
      };
    }
  }

  public async reconcileOrderByAdmin(
    params: {
      orderId: string;
      nextStatus: MobileRechargeOrderStatus;
      providerTransactionId?: string;
      allowManualFallback?: boolean;
      adminNote: string;
      actorUid: string;
      actorEmail: string;
    },
    runtimeBackend?: RechargeWalletBackend
  ): Promise<{
    ok: boolean;
    statusCode: number;
    errorCode?: string;
    messageBn: string;
    order?: MobileRechargeOrderRecord;
    walletTransaction?: WalletTransactionRecord | null;
    finalizeTransaction?: WalletTransactionRecord | null;
    refundTransaction?: WalletTransactionRecord | null;
    auditLog?: MobileRechargeAuditLogRecord;
  }> {
    const backend = runtimeBackend ?? this.walletBackend;
    if (!backend) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'WALLET_BACKEND_UNAVAILABLE',
        messageBn: 'Authoritative Firestore backend is not configured.',
      };
    }

    if (!VALID_RECHARGE_STATUSES.includes(params.nextStatus)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_STATUS',
        messageBn: 'অবৈধ রিচার্জ স্ট্যাটাস।',
      };
    }

    const noteText = String(params.adminNote || '').trim().slice(0, 1000);
    if ((params.nextStatus === 'failed' || params.nextStatus === 'cancelled') && !noteText) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'REASON_REQUIRED',
        messageBn: 'Failed বা Cancelled করার আগে কারণ (Reason) উল্লেখ করা আবশ্যক।',
      };
    }

    let existingOrder: MobileRechargeOrderRecord | null = null;
    try {
      existingOrder = await backend.getOrderById(params.orderId);
    } catch (err: any) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'ORDER_LOOKUP_FAILED',
        messageBn: `অর্ডার তথ্য লোড করা যায়নি: ${err?.message || 'Firestore unavailable'}`,
      };
    }

    if (!existingOrder) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
      };
    }

    const mode: MobileRechargeOperatingMode = existingOrder.fulfillmentMode || 'manual';
    const isCompletionTarget =
      params.nextStatus === 'completed' || params.nextStatus === 'successful';
    const isManualFallbackAttempt =
      mode === 'automatic' &&
      isCompletionTarget &&
      !existingOrder.providerResponseVerified &&
      Boolean(params.allowManualFallback);

    if (isManualFallbackAttempt && !noteText) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'REASON_REQUIRED',
        messageBn:
          'API ব্যর্থ বা অসমাপ্ত থাকা অর্ডার Manual Processing-এর মাধ্যমে Completed করতে অ্যাডমিন নোট/কারণ লিখুন।',
      };
    }

    const optionalRef = String(params.providerTransactionId || '').trim().slice(0, 120);
    const effectiveNextStatus: MobileRechargeOrderStatus =
      isCompletionTarget && (mode === 'manual' || isManualFallbackAttempt)
        ? 'completed'
        : params.nextStatus;
    const prevStatus = existingOrder.status;
    const ts = nowIso();

    const statusEvent: MobileRechargeOrderStatusEvent = {
      eventId: `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      status: effectiveNextStatus,
      note:
        noteText ||
        (effectiveNextStatus === 'completed'
          ? `Admin (${params.actorEmail}) confirmed manual recharge Completed.${optionalRef ? ` Ref: ${optionalRef}` : ''}`
          : `Admin updated status from ${prevStatus} to ${effectiveNextStatus}.`),
      actorRole: 'admin',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: ts,
    };

    return this.withLocalConcurrencyQueue(`admin:${params.orderId}`, async () => {
      try {
        let updatedOrder: MobileRechargeOrderRecord;
        let walletTxn: WalletTransactionRecord | null = null;
        let finalizeTxn: WalletTransactionRecord | null = null;
        let refundTxn: WalletTransactionRecord | null = null;

        if (effectiveNextStatus === 'completed' || effectiveNextStatus === 'successful') {
          const settled = await backend.finalizeAndCreditCommission({
            orderId: params.orderId,
            targetStatus: effectiveNextStatus,
            actorRole: 'admin',
            actorUid: params.actorUid,
            actorEmail: params.actorEmail,
            providerTransactionId: optionalRef || existingOrder!.providerTransactionId,
            providerResponseStatus: isManualFallbackAttempt
              ? 'MANUAL_FALLBACK_COMPLETED_BY_ADMIN'
              : mode === 'manual'
                ? 'MANUAL_COMPLETED_BY_ADMIN'
                : existingOrder!.providerResponseStatus,
            providerResponseMessage: isManualFallbackAttempt
              ? noteText ||
                'API delivery failed/pending; Admin manually processed recharge and settled wallet.'
              : mode === 'manual'
                ? noteText ||
                  'Admin manually completed recharge, finalized held wallet payment, and settled eligible commission.'
                : existingOrder!.providerResponseMessage,
            providerResponseVerified: existingOrder!.providerResponseVerified,
            allowManualFallback: isManualFallbackAttempt,
            adminNote: noteText,
            finalizeTxnDescription: `মোবাইল রিচার্জ পেমেন্ট চূড়ান্ত (${existingOrder!.operatorNameEn} ${existingOrder!.maskedMobileNumber} · অর্ডার #${existingOrder!.orderId})`,
            commissionTxnDescription: `মোবাইল রিচার্জ কমিশন (${existingOrder!.operatorNameEn} ${existingOrder!.maskedMobileNumber} · ৳${existingOrder!.amountBdt} এর ${existingOrder!.commissionRatePercentSnapshot}% · ${isManualFallbackAttempt ? 'Manual Fallback' : mode === 'manual' ? 'Manual' : 'API'})`,
            statusEvent,
          });
          if (!settled.ok || !settled.order) {
            return {
              ok: false,
              statusCode: settled.statusCode || 400,
              errorCode: settled.errorCode,
              messageBn: settled.messageBn || 'রিচার্জ অর্ডারটি সম্পন্ন করা যায়নি।',
            };
          }
          updatedOrder = settled.order;
          walletTxn = settled.commissionTxn || null;
          finalizeTxn = settled.finalizeTxn || null;
        } else if (
          effectiveNextStatus === 'refunded' ||
          effectiveNextStatus === 'failed' ||
          effectiveNextStatus === 'cancelled'
        ) {
          const reason =
            noteText ||
            (effectiveNextStatus === 'refunded'
              ? 'Admin refund reconciliation'
              : `Order marked ${effectiveNextStatus} by Admin`);
          const refunded = await backend.refundHeldOrder({
            orderId: params.orderId,
            targetStatus: effectiveNextStatus,
            actorRole: 'admin',
            actorUid: params.actorUid,
            actorEmail: params.actorEmail,
            reason,
            providerTransactionId: optionalRef || existingOrder!.providerTransactionId,
            providerResponseStatus:
              effectiveNextStatus === 'failed'
                ? 'ADMIN_MARKED_FAILED'
                : effectiveNextStatus === 'cancelled'
                  ? 'ADMIN_CANCELLED'
                  : 'ADMIN_REFUNDED',
            providerResponseMessage: reason,
            providerResponseVerified: existingOrder!.providerResponseVerified,
            adminNote: noteText,
            statusEvent,
          });
          if (!refunded.ok || !refunded.order) {
            return {
              ok: false,
              statusCode: refunded.statusCode || 400,
              errorCode: refunded.errorCode,
              messageBn: refunded.messageBn || 'রিচার্জ অর্ডার রিফান্ড সম্পন্ন করা যায়নি।',
            };
          }
          updatedOrder = refunded.order;
          walletTxn = refunded.refundTxn || refunded.commissionReversalTxn || null;
          refundTxn = refunded.refundTxn || null;
        } else {
          // Non-terminal transition (e.g., pending -> processing)
          const procRes = await (backend as any).setProcessingStatus?.({
            orderId: params.orderId,
            nextStatus: effectiveNextStatus,
            providerTransactionId: optionalRef || existingOrder!.providerTransactionId,
            providerResponseStatus:
              mode === 'manual' ? 'MANUAL_PROCESSING' : existingOrder!.providerResponseStatus,
            adminNote: noteText,
            statusEvent,
          });
          if (!procRes || !procRes.ok || !procRes.order) {
            return {
              ok: false,
              statusCode: procRes?.statusCode || 400,
              errorCode: procRes?.errorCode || 'INVALID_STATUS_TRANSITION',
              messageBn: procRes?.messageBn || 'স্ট্যাটাস আপডেট করা যায়নি।',
            };
          }
          updatedOrder = procRes.order;
        }

        const actionType = isManualFallbackAttempt
          ? 'mobile_recharge_manual_fallback_completed'
          : effectiveNextStatus === 'completed'
            ? 'mobile_recharge_manual_order_completed'
            : effectiveNextStatus === 'failed' || effectiveNextStatus === 'cancelled'
              ? 'mobile_recharge_order_failed_or_cancelled'
              : 'mobile_recharge_order_reconciled';

        const auditLog = this.appendAuditLog({
          actionType,
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          targetType: 'order',
          targetId: updatedOrder.orderId,
          summary: `Admin (${params.actorEmail}) updated order ${updatedOrder.orderId} from ${prevStatus} to ${effectiveNextStatus}${optionalRef ? ` [Ref: ${optionalRef}]` : ''}.`,
          details: {
            orderId: updatedOrder.orderId,
            fulfillmentMode: mode,
            previousStatus: prevStatus,
            nextStatus: effectiveNextStatus,
            providerTransactionId: updatedOrder.providerTransactionId,
            walletPaymentStatus: updatedOrder.walletPaymentStatus,
            walletHoldTxnId: updatedOrder.walletHoldTxnId || '',
            walletFinalizeTxnId: updatedOrder.walletFinalizeTxnId || '',
            walletRefundTxnId: updatedOrder.walletRefundTxnId || '',
            commissionCredited: updatedOrder.commissionCredited,
            commissionWalletTxnId: updatedOrder.commissionWalletTxnId,
            commissionReversed: updatedOrder.commissionReversed,
            adminUid: params.actorUid,
            timestamp: ts,
            adminNote: updatedOrder.adminNote,
          },
        });
        this.state.orders[updatedOrder.orderId] = { ...updatedOrder };
        this.saveState();

        if (backend.appendAuditLog) {
          try {
            await backend.appendAuditLog(auditLog, {
              logId: auditLog.logId,
              actionType: auditLog.actionType,
              adminUid: params.actorUid,
              adminEmail: params.actorEmail,
              targetCollection: 'mobileRechargeOrders',
              targetId: updatedOrder.orderId,
              summaryBn: auditLog.summary,
              detailsJson: auditLog.detailsJson,
            });
          } catch {
            // Persisted in engine audit log snapshot if remote Firestore audit write hits quota limit
          }
        }

        return {
          ok: true,
          statusCode: 200,
          messageBn:
            effectiveNextStatus === 'completed' || effectiveNextStatus === 'successful'
              ? `অর্ডার #${updatedOrder.orderId} সফলভাবে Completed হয়েছে, পেমেন্ট চূড়ান্ত হয়েছে এবং ৳${updatedOrder.commissionAmountBdt} কমিশন রিসেলারের মূল ওয়ালেটে ক্রেডিট হয়েছে।`
              : effectiveNextStatus === 'failed' || effectiveNextStatus === 'cancelled'
                ? `অর্ডার #${updatedOrder.orderId} ${effectiveNextStatus} হিসেবে আপডেট হয়েছে এবং ৳${updatedOrder.amountBdt} মূল ওয়ালেটে রিফান্ড করা হয়েছে।`
                : `অর্ডার #${updatedOrder.orderId} সফলভাবে ${effectiveNextStatus} হিসেবে আপডেট হয়েছে।`,
          order: updatedOrder,
          walletTransaction: walletTxn,
          finalizeTransaction: finalizeTxn,
          refundTransaction: refundTxn,
          auditLog,
        };
      } catch (err: any) {
        return {
          ok: false,
          statusCode: 503,
          errorCode: 'RECONCILE_BACKEND_FAILED',
          messageBn: `Firestore-এ ওয়ালেট/অর্ডার সমন্বয় ব্যর্থ হওয়ায় কোনো আংশিক পরিবর্তন সংরক্ষিত হয়নি (${err?.message || 'Service unavailable'})। অনুগ্রহ করে আবার চেষ্টা করুন।`,
        };
      }
    });
  }
}
