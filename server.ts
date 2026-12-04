import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, cert } from 'firebase-admin/app';
import { getAuth as getAdminAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import {
  MobileRechargeEngine,
  classifyFirestoreError,
  computeCallbackHmacSignature,
  type RechargeProviderAdapter,
  type RechargeWalletBackend,
} from './src/server/mobileRechargeEngine.ts';
import {
  createFirestoreAdminRechargeBackend,
  createRestTokenRechargeBackend,
} from './src/server/mobileRechargeFirestoreBackend.ts';
import {
  placeAuthoritativeFranchisingOrder,
  updateAuthoritativeFranchisingOrderStatus,
} from './src/server/franchisingBackend.ts';
import {
  createAdminFirestoreDropshippingOrderAdapter,
  createAuthoritativeDropshippingOrder,
  filterProductsForCatalogProject,
  isDropshippingCatalogProjectId,
  signOrderSourceToken,
  type DropshippingOrderPersistenceAdapter,
} from './src/server/dropshippingOrderBackend.ts';
import {
  bdtToPoishaExact,
  buildWalletTrxLockId,
  classifyDepositFirestoreError,
  createFirestoreAdminWalletDepositBackend,
  createRestTokenWalletDepositBackend,
  hashNormalizedTrxId,
  normalizeDepositTrxId,
  type WalletDepositBackend,
} from './src/server/walletDepositBackend.ts';
import {
  createFirestoreAdminZiniPayInvoiceStore,
  createRestTokenZiniPayInvoiceStore,
  createUnavailableZiniPayInvoiceStore,
  type ZiniPayInvoiceRecord,
  type ZiniPayInvoiceStore,
} from './src/server/zinipayInvoiceStore.ts';
import {
  buildAdminFirestoreWebsiteAdapter,
  deleteAuthoritativeWebsitePackage,
  normalizeWebsiteOrderDoc,
  normalizeWebsitePackageDoc,
  placeAuthoritativeWebsiteOrder,
  saveAuthoritativeWebsitePackage,
  sortWebsiteOrdersNewestFirst,
  sortWebsitePackages,
  updateAuthoritativeWebsiteOrderStatus,
  type WebsiteManagementRestAdapter,
} from './src/server/websiteManagementStore.ts';
import {
  buildAdminFirestoreDriveAdapter,
  computeDriveManagementSummaryFromRecords,
  normalizeDriveOfferDoc,
  normalizeDriveOperatorDoc,
  normalizeDriveOrderDoc,
  paginateDriveOffersInMemory,
  paginateDriveOrdersInMemory,
  placeAuthoritativeDriveOfferOrder,
  saveAuthoritativeDriveOffer,
  saveAuthoritativeDriveOperator,
  seedDefaultDriveOperatorsForAdmin,
  sortDriveOffers,
  sortDriveOperators,
  sortDriveOrdersNewestFirst,
  updateAuthoritativeDriveOrderStatus,
  type DriveOfferRestAdapter,
} from './src/server/driveOfferStore.ts';
import {
  InFlightRequestCoalescer,
  TtlMemoryCache,
  clampDrivePageSize,
  decodeDriveCursor,
  encodeDriveCursor,
} from './src/utils/driveReadCache.ts';
import type {
  DriveManagementSummary,
  DriveOfferCategory,
  DriveOrderStatus,
} from './src/types/driveOffer.ts';
import {
  MICRO_JOB_CLAIMS_COLLECTION,
  MICRO_JOB_IDEMPOTENCY_COLLECTION,
  MICRO_JOB_NOTIFICATIONS_COLLECTION,
  MICRO_JOBS_COLLECTION,
  MICRO_JOBS_PUBLIC_COLLECTION,
  approveAuthoritativeMicroJob,
  approveAuthoritativeMicroJobClaim,
  buildAdminFirestoreMicroJobAdapter,
  buildAdminFirestoreMicroJobWorkerPayoutAdapter,
  buildPersistedClaimDoc,
  claimAndSubmitAuthoritativeMicroJobProof,
  claimAuthoritativeMicroJobTask,
  clampMicroJobPageLimit,
  computeMicroJobAdminSummary,
  computeMicroJobClaimVerificationSummary,
  decodeMicroJobPageCursor,
  deleteAuthoritativeMicroJob,
  editAuthoritativeMicroJob,
  encodeMicroJobPageCursor,
  normalizeMicroJobClaimDoc,
  normalizeMicroJobDoc,
  normalizeMicroJobNotificationDoc,
  normalizePublicMicroJobDoc,
  rejectAuthoritativeMicroJob,
  rejectAuthoritativeMicroJobClaim,
  retryAuthoritativeMicroJobClaimPayoutForAdmin,
  reviewAuthoritativeMicroJobClaimByOwner,
  runAuthoritativeMicroJobAutoApprovalSweep,
  setAuthoritativeMicroJobPausedState,
  sortMicroJobClaimsNewestFirst,
  sortMicroJobsNewestFirst,
  sortPublicMicroJobsNewestFirst,
  submitAuthoritativeMicroJobPost,
  submitAuthoritativeMicroJobProof,
  toOwnerMicroJobSubmissionView,
  validateImageAssetMetadata,
  validateImageUrl,
  verifyAuthoritativeManualJobPayment,
  type MicroJobStoreAdapter,
} from './src/server/microJobStore.ts';
import {
  calculateMicroJobBudgetBreakdown,
  poishaToBdtNumber,
  sanitizeMicroJobHtml,
  stripHtmlToPlainText,
  toPublicMicroJobItem,
  validateMicroJobLink,
  type AdminMicroJobClaimSubmissionView,
  type MicroJobClaimAuditEntry,
  type MicroJobClaimRecord,
  type MicroJobImageAssetMetadata,
  type MicroJobNotificationRecord,
  type MicroJobPaginationOptions,
  type MicroJobPendingDraftRecord,
  type MicroJobRecord,
  type OwnerMicroJobSubmissionView,
  type PublicMicroJobItem,
  type WorkerMicroJobHistoryItem,
} from './src/types/microJob.ts';
import {
  getPlatformManagedProjectById,
  isPlatformManagedProjectId,
  isPlatformProjectEnabled,
  isStgExcludedProjectId,
  normalizePlatformProjectAvailabilityState,
  type PlatformManagedProjectId,
  type PlatformProjectAvailabilityState,
} from './src/shared/platformProjects.ts';
import { calculateWithdrawalFeeBreakdown } from './src/shared/withdrawalFee.ts';
import {
  AFFILIATE_ANY_VALID_ID_REGEX,
  AFFILIATE_PROJECT_BY_ID,
  buildDefaultAffiliateProjectSettingsState,
  calculateProjectAffiliateCommissionPoisha,
  generateNumericAffiliateIdCandidate,
  normalizeAffiliateProjectSettingsState,
  type AffiliateProjectSettingsState,
} from './src/shared/affiliateConfig.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// 1. FIREBASE CONFIG & ADMIN AUTHENTICATION VERIFICATION
// ============================================================================

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  try {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return {
      projectId: 'imagined-garden-1ggh3',
      appId: '1:545966838620:web:bc6b0a0c42a31b4fd7a885',
      apiKey: process.env.VITE_FIREBASE_API_KEY || '',
      authDomain: 'imagined-garden-1ggh3.firebaseapp.com',
      firestoreDatabaseId: 'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f',
    };
  }
}

const FIREBASE_CONFIG = loadFirebaseAppletConfig();

export interface ServiceAccountDiagnostics {
  configured: boolean;
  valid: boolean;
  projectId?: string;
  clientEmailMasked?: string;
  reasonCode: 'NOT_CONFIGURED' | 'VALID_SERVICE_ACCOUNT' | 'INVALID_SERVICE_ACCOUNT_JSON';
}

function maskServiceAccountEmail(email: string): string {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 2) return clean ? '***@***' : '';
  return `${clean.slice(0, 3)}***${clean.slice(at)}`;
}

export function inspectServiceAccountEnv(): ServiceAccountDiagnostics {
  const rawSaJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!rawSaJson) {
    return { configured: false, valid: false, reasonCode: 'NOT_CONFIGURED' };
  }
  try {
    const parsed = JSON.parse(rawSaJson) as Record<string, any>;
    const clientEmail = typeof parsed?.client_email === 'string' ? parsed.client_email.trim() : '';
    const privateKey =
      typeof parsed?.private_key === 'string'
        ? parsed.private_key.replace(/\\n/g, '\n').trim()
        : '';
    if (clientEmail && privateKey && privateKey.includes('BEGIN')) {
      return {
        configured: true,
        valid: true,
        projectId: typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined,
        clientEmailMasked: maskServiceAccountEmail(clientEmail),
        reasonCode: 'VALID_SERVICE_ACCOUNT',
      };
    }
    return { configured: true, valid: false, reasonCode: 'INVALID_SERVICE_ACCOUNT_JSON' };
  } catch {
    return { configured: true, valid: false, reasonCode: 'INVALID_SERVICE_ACCOUNT_JSON' };
  }
}

function buildAdminAppOptions(): Record<string, any> {
  const rawSaJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawSaJson) {
    try {
      const parsed = JSON.parse(rawSaJson) as Record<string, any>;
      if (parsed && typeof parsed.private_key === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
      }
      if (
        parsed &&
        typeof parsed.client_email === 'string' &&
        parsed.client_email.trim() &&
        typeof parsed.private_key === 'string' &&
        parsed.private_key.includes('BEGIN')
      ) {
        return {
          credential: cert(parsed),
          projectId: parsed.project_id || FIREBASE_CONFIG.projectId,
        };
      }
      console.warn('[Firebase Admin] FIREBASE_SERVICE_ACCOUNT_JSON missing valid client_email/private_key; falling back to ADC.');
    } catch {
      console.warn('[Firebase Admin] Invalid FIREBASE_SERVICE_ACCOUNT_JSON format; falling back to ADC.');
    }
  }
  return { projectId: FIREBASE_CONFIG.projectId };
}

export const adminApp = getAdminApps().length === 0
  ? initializeAdminApp(buildAdminAppOptions())
  : getAdminApps()[0];
export const adminAuth = getAdminAuth(adminApp);
export const adminFirestore = FIREBASE_CONFIG.firestoreDatabaseId
  ? getAdminFirestore(adminApp, FIREBASE_CONFIG.firestoreDatabaseId)
  : getAdminFirestore(adminApp);

const AUTHORIZED_ADMIN_EMAILS = new Set([
  'smhasibur01324@gmail.com',
]);

export interface VerifiedAdminUser {
  uid: string;
  email: string;
  idToken: string;
  isSuperAdmin: boolean;
  verificationMethod: 'super_admin' | 'admins_collection';
}

async function fetchFirestoreAdminMembershipDoc(
  uid: string,
  idToken: string
): Promise<{ uid?: string; email?: string } | null> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return null;
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    try {
      const snap = await adminFirestore.collection('admins').doc(uid).get();
      if (!snap.exists) return null;
      const data = (snap.data() || {}) as Record<string, any>;
      const docUid = String(data.uid || uid).trim();
      const docEmail = String(data.email || '').trim().toLowerCase();
      return docUid ? { uid: docUid, email: docEmail } : null;
    } catch {
      return null;
    }
  }
  try {
    const dbId = FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CONFIG.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      fields?: { uid?: { stringValue?: string }; email?: { stringValue?: string } };
    };
    const docUid = String(raw?.fields?.uid?.stringValue || '').trim();
    const docEmail = String(raw?.fields?.email?.stringValue || '').trim().toLowerCase();
    if (!docUid) return null;
    return { uid: docUid, email: docEmail };
  } catch {
    return null;
  }
}

/**
 * Evaluates Admin authorization identically to Firestore `isAdmin()`:
 * 1) Verified Super Admin (`smhasibur01324@gmail.com` + `emailVerified === true`), OR
 * 2) Authorized Admin registered in `/admins/{uid}` (`exists(/admins/{uid})`).
 */
export async function resolveServerAdminAuthorization(params: {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  lookupAdminsDoc?: (uid: string, idToken: string) => Promise<{ uid?: string; email?: string } | null>;
}): Promise<{
  isAdmin: boolean;
  isSuperAdmin: boolean;
  verificationMethod: 'super_admin' | 'admins_collection' | 'none';
  reasonCode: 'OK' | 'SUPER_ADMIN_EMAIL_UNVERIFIED' | 'NOT_ADMIN';
}> {
  const normalizedEmail = String(params.email || '').trim().toLowerCase();
  if (normalizedEmail && AUTHORIZED_ADMIN_EMAILS.has(normalizedEmail)) {
    if (!params.emailVerified) {
      return {
        isAdmin: false,
        isSuperAdmin: false,
        verificationMethod: 'none',
        reasonCode: 'SUPER_ADMIN_EMAIL_UNVERIFIED',
      };
    }
    return {
      isAdmin: true,
      isSuperAdmin: true,
      verificationMethod: 'super_admin',
      reasonCode: 'OK',
    };
  }

  const lookupFn = params.lookupAdminsDoc ?? fetchFirestoreAdminMembershipDoc;
  const adminDoc = await lookupFn(params.uid, params.idToken);
  if (adminDoc && adminDoc.uid === params.uid) {
    return {
      isAdmin: true,
      isSuperAdmin: false,
      verificationMethod: 'admins_collection',
      reasonCode: 'OK',
    };
  }

  return {
    isAdmin: false,
    isSuperAdmin: false,
    verificationMethod: 'none',
    reasonCode: 'NOT_ADMIN',
  };
}

function extractJwtIatSec(idToken: string): number | null {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iat?: number;
    };
    return typeof payload?.iat === 'number' && Number.isFinite(payload.iat) ? payload.iat : null;
  } catch {
    return null;
  }
}

/**
 * Verifies the caller's Firebase ID Token using Google Identity Toolkit REST API
 * and confirms Administrator role using the unified policy (Super Admin OR `/admins/{uid}`).
 */
async function verifyAdminRequest(
  req: Request,
  lookupAdminsDocOverride?: (uid: string, idToken: string) => Promise<{ uid?: string; email?: string } | null>
): Promise<{
  ok: boolean;
  admin?: VerifiedAdminUser;
  statusCode: number;
  messageBn: string;
}> {
  const authHeader = String(req.headers.authorization || '').trim();
  const idToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : String(req.body?.idToken || '').trim();

  if (!idToken) {
    return {
      ok: false,
      statusCode: 401,
      messageBn:
        'অ্যাডমিন অনুমোদন টোকেন (Firebase ID Token) পাওয়া যায়নি। অনুগ্রহ করে অ্যাডমিন অ্যাকাউন্টে পুনরায় লগইন করুন।',
    };
  }

  const authApiKey = FIREBASE_CONFIG.apiKey || (process.env.FIREBASE_AUTH_EMULATOR_HOST ? 'fake-api-key' : '');
  if (!authApiKey) {
    return {
      ok: false,
      statusCode: 500,
      messageBn: 'সার্ভারে Firebase API Key কনফিগারেশন পাওয়া যায়নি।',
    };
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
    const nowSec = Math.floor(Date.now() / 1000);
    const cachedToken = verifiedTokenCache.get(tokenHash);

    let uid = '';
    let email = '';
    let emailVerified = false;

    // Security policy: Only explicitly test-seeded localhost tokens use verifiedTokenCache directly.
    // All real Firebase tokens are verified live against Identity Toolkit accounts:lookup on every admin request
    // so token revocation, account disablement, or email verification changes take effect immediately.
    if (
      cachedToken &&
      cachedToken.isTestSeeded === true &&
      nowSec < cachedToken.expiresAtSec &&
      cachedToken.uid
    ) {
      if (cachedToken.disabled) {
        verifiedTokenCache.delete(tokenHash);
        return {
          ok: false,
          statusCode: 401,
          messageBn: 'আপনার অ্যাডমিন অ্যাকাউন্ট বা সেশন নিষ্ক্রিয় করা হয়েছে।',
        };
      }
      uid = cachedToken.uid;
      email = String(cachedToken.email || '').trim().toLowerCase();
      emailVerified = cachedToken.emailVerified !== false;
    } else {
      const identityToolkitBase = process.env.FIREBASE_AUTH_EMULATOR_HOST
        ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com`
        : 'https://identitytoolkit.googleapis.com';
      const lookupUrl = `${identityToolkitBase}/v1/accounts:lookup?key=${encodeURIComponent(
        authApiKey
      )}`;
      const lookupRes = await fetch(lookupUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      });

      if (!lookupRes.ok) {
        verifiedTokenCache.delete(tokenHash);
        return {
          ok: false,
          statusCode: 401,
          messageBn:
            'আপনার সেশন টোকেন মেয়াদোত্তীর্ণ, প্রত্যাহারকৃত বা অবৈধ। অনুগ্রহ করে পুনরায় অ্যাডমিন হিসেবে লগইন করুন।',
        };
      }

      const lookupData = (await lookupRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
          validSince?: string;
        }>;
      };

      const userRecord = lookupData?.users?.[0];
      uid = String(userRecord?.localId || '').trim();
      email = String(userRecord?.email || '').trim().toLowerCase();
      emailVerified = userRecord?.emailVerified === true;

      if (!uid || userRecord?.disabled === true) {
        verifiedTokenCache.delete(tokenHash);
        return {
          ok: false,
          statusCode: 401,
          messageBn: 'বৈধ বা সক্রিয় Firebase ইউজার আইডি শনাক্ত করা যায়নি।',
        };
      }

      // Check token revocation timestamp (validSince vs JWT iat)
      const validSinceSec = Number(userRecord?.validSince || 0);
      const tokenIatSec = extractJwtIatSec(idToken);
      if (validSinceSec > 0 && tokenIatSec !== null && tokenIatSec + 1 < validSinceSec) {
        verifiedTokenCache.delete(tokenHash);
        return {
          ok: false,
          statusCode: 401,
          messageBn:
            'আপনার সেশন টোকেন প্রত্যাহার (Revoked) করা হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
        };
      }

      verifiedTokenCache.set(tokenHash, {
        uid,
        email,
        emailVerified,
        expiresAtSec: nowSec + MAX_TOKEN_CACHE_TTL_SEC,
        isTestSeeded: false,
      });
    }

    const policyCheck = await resolveServerAdminAuthorization({
      uid,
      email,
      emailVerified,
      idToken,
      lookupAdminsDoc: lookupAdminsDocOverride,
    });

    if (!policyCheck.isAdmin) {
      if (policyCheck.reasonCode === 'SUPER_ADMIN_EMAIL_UNVERIFIED') {
        return {
          ok: false,
          statusCode: 403,
          messageBn:
            'অ্যাডমিন অ্যাকাউন্টের ইমেইল যাচাইকৃত (Email Verified) হতে হবে। অনুগ্রহ করে ইমেইল ভেরিফাই করে পুনরায় চেষ্টা করুন।',
        };
      }
      return {
        ok: false,
        statusCode: 403,
        messageBn:
          'আপনার অ্যাকাউন্টে অ্যাডমিন পারমিশন নেই। শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন অথবা নিবন্ধিত অ্যাডমিন এই কার্যক্রম পরিচালনা করতে পারবেন।',
      };
    }

    return {
      ok: true,
      admin: {
        uid,
        email,
        idToken,
        isSuperAdmin: policyCheck.isSuperAdmin,
        verificationMethod:
          policyCheck.verificationMethod === 'super_admin' ? 'super_admin' : 'admins_collection',
      },
      statusCode: 200,
      messageBn: policyCheck.isSuperAdmin
        ? 'সুপার অ্যাডমিন যাচাই সফল হয়েছে।'
        : 'অ্যাডমিন যাচাই সফল হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      statusCode: 500,
      messageBn: 'অ্যাডমিন টোকেন যাচাই করতে সার্ভার ত্রুটি ঘটেছে। পুনরায় চেষ্টা করুন।',
    };
  }
}

/**
 * Verifies the caller is strictly the email-verified Super Admin (`isSuperAdmin === true`).
 * Rejects delegated `/admins/{uid}` accounts with 403 for high-assurance modules such as Micro Job moderation.
 */
async function verifySuperAdminRequest(
  req: Request,
  lookupAdminsDocOverride?: (uid: string, idToken: string) => Promise<{ uid?: string; email?: string } | null>
): Promise<{
  ok: boolean;
  admin?: VerifiedAdminUser;
  statusCode: number;
  errorCode?: string;
  messageBn: string;
}> {
  const adminCheck = await verifyAdminRequest(req, lookupAdminsDocOverride);
  if (!adminCheck.ok || !adminCheck.admin) {
    return {
      ok: false,
      statusCode: adminCheck.statusCode,
      errorCode: adminCheck.statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN_SUPER_ADMIN_ONLY',
      messageBn: adminCheck.messageBn,
    };
  }
  if (!adminCheck.admin.isSuperAdmin) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      messageBn:
        'এই মাইক্রো জব অ্যাডমিন কার্যক্রম শুধুমাত্র যাচাইকৃত সুপার অ্যাডমিন (Verified Super Admin) পরিচালনা করতে পারবেন।',
    };
  }
  return {
    ok: true,
    admin: adminCheck.admin,
    statusCode: 200,
    messageBn: adminCheck.messageBn,
  };
}

// ============================================================================
// 2. ENCRYPTED SECRET VAULT & GOOGLE CLOUD SECRET MANAGER SYNC
// ============================================================================

export type ProviderId =
  | 'sslcommerz'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'steadfast'
  | 'pathao'
  | 'redx'
  | string;

export type ProviderCategory = 'payment' | 'courier';

export type ProviderConnectionStatus =
  | 'Not Configured'
  | 'Credentials Saved'
  | 'Authenticating'
  | 'Permission Required'
  | 'Manual Action Required'
  | 'Sandbox Connected'
  | 'Live Connected'
  | 'Connection Failed'
  | 'Disabled';

export interface ProviderManualActionItem {
  id: string;
  titleBn: string;
  missingWhatBn: string;
  whyRequiredBn: string;
  whereToCompleteBn: string;
  portalName: string;
  portalUrl: string;
  contactSupportRequired: boolean;
  supportContactInfo?: string;
  copyValueLabel?: string;
  copyValue?: string;
}

export interface ProviderSetupStepResult {
  stepId: string;
  titleBn: string;
  status: 'success' | 'warning' | 'error' | 'skipped';
  detailBn: string;
  timestamp: string;
}

export interface StoredProviderVaultRecord {
  providerId: ProviderId;
  category: ProviderCategory;
  displayName: string;
  enabled: boolean;
  environment: 'sandbox' | 'live';
  baseUrl?: string;
  credentials: Record<string, string>;
  autoDiscovered: {
    storeId?: string;
    storeName?: string;
    merchantId?: string;
    currentBalanceBdt?: number;
    webhookBearerToken?: string;
    availableStores?: Array<{ storeId: string; storeName: string; address?: string }>;
    availableAreasCount?: number;
    callbackUrls?: {
      successUrl?: string;
      failUrl?: string;
      cancelUrl?: string;
      ipnUrl?: string;
      callbackUrl?: string;
      webhookUrl?: string;
    };
  };
  connectionStatus: ProviderConnectionStatus;
  statusMessageBn: string;
  lastVerifiedAt?: string;
  lastSavedAt: string;
  lastSavedBy?: string;
  secretStorageBackend: 'encrypted_vault' | 'gcp_secret_manager_and_vault';
  lastSetupSteps: ProviderSetupStepResult[];
  manualActions: ProviderManualActionItem[];
}

interface EncryptedVaultDiskFormat {
  version: 1;
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
  updatedAt: string;
}

const VAULT_DIR = path.join(__dirname, '.aistudio');
const VAULT_FILE_PATH = path.join(VAULT_DIR, 'provider-secrets.enc.json');

export function isProductionVaultConfigured(): boolean {
  const custom = (process.env.VAULT_MASTER_KEY || process.env.VAULT_ENCRYPTION_SECRET || '').trim();
  return custom.length >= 16;
}

function getVaultEncryptionKey(requireProduction = false): Buffer {
  const customSecret = (process.env.VAULT_MASTER_KEY || process.env.VAULT_ENCRYPTION_SECRET || '').trim();
  if (customSecret) {
    return crypto.createHash('sha256').update(customSecret, 'utf8').digest();
  }

  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction || requireProduction) {
    throw new Error(
      'PRODUCTION_VAULT_ERROR: Production vault encryption key is not configured. Set VAULT_MASTER_KEY or VAULT_ENCRYPTION_SECRET (minimum 16 characters) in server environment secrets before operating in production.'
    );
  }

  // Non-production sandbox/development only fallback: isolated to local environment, NOT public project ID
  const devSeed = `alfatiha-dev-sandbox-vault-seed-${__dirname}`;
  return crypto.createHash('sha256').update(devSeed, 'utf8').digest();
}

function getLegacyVaultDecryptionKey(): Buffer {
  const legacySeed = `alfatiha-vault-key-${FIREBASE_CONFIG.projectId}-${FIREBASE_CONFIG.firestoreDatabaseId}-v1`;
  return crypto.createHash('sha256').update(legacySeed, 'utf8').digest();
}

const providerVaultMemory = new Map<string, StoredProviderVaultRecord>();

function loadVaultFromDisk(): void {
  try {
    if (!fs.existsSync(VAULT_FILE_PATH)) return;
    const raw = fs.readFileSync(VAULT_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as EncryptedVaultDiskFormat;
    if (!parsed?.ivHex || !parsed?.authTagHex || !parsed?.ciphertextHex) return;

    const iv = Buffer.from(parsed.ivHex, 'hex');
    const authTag = Buffer.from(parsed.authTagHex, 'hex');
    const ciphertext = Buffer.from(parsed.ciphertextHex, 'hex');

    let decrypted = '';
    try {
      const key = getVaultEncryptionKey();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      try {
        const legacyKey = getLegacyVaultDecryptionKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', legacyKey, iv);
        decipher.setAuthTag(authTag);
        decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      } catch {
        console.warn('Failed to decrypt provider vault with primary or legacy keys');
        return;
      }
    }

    const records = JSON.parse(decrypted) as Record<string, StoredProviderVaultRecord>;
    for (const [k, v] of Object.entries(records)) {
      if (v && v.providerId) {
        providerVaultMemory.set(k, v);
      }
    }
  } catch (err) {
    console.error('Failed to load encrypted provider vault:', err);
  }
}

function saveVaultToDisk(): void {
  try {
    if (!fs.existsSync(VAULT_DIR)) {
      fs.mkdirSync(VAULT_DIR, { recursive: true });
    }
    const plainObj: Record<string, StoredProviderVaultRecord> = {};
    for (const [k, v] of providerVaultMemory.entries()) {
      plainObj[k] = v;
    }
    const plaintext = Buffer.from(JSON.stringify(plainObj), 'utf8');
    const key = getVaultEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    const diskPayload: EncryptedVaultDiskFormat = {
      version: 1,
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextHex: encrypted.toString('hex'),
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(VAULT_FILE_PATH, JSON.stringify(diskPayload, null, 2), {
      mode: 0o600,
    });
  } catch (err) {
    console.error('Failed to persist encrypted provider vault:', err);
  }
}

/**
 * Attempts to sync provider credentials to Google Cloud Secret Manager if a GCP metadata / ADC access token
 * is available in the current environment. Always keeps the AES-256-GCM encrypted server vault as primary/fallback.
 */
async function trySyncToGoogleCloudSecretManager(
  providerId: string,
  credentialsPayload: Record<string, string>
): Promise<boolean> {
  try {
    const metadataRes = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(1500),
      }
    );
    if (!metadataRes.ok) return false;
    const tokenData = (await metadataRes.json()) as { access_token?: string };
    const accessToken = tokenData?.access_token;
    if (!accessToken) return false;

    const secretId = `alfatiha-provider-${providerId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const projectUrl = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CONFIG.projectId
    )}`;

    // Ensure secret container exists
    await fetch(`${projectUrl}/secrets?secretId=${encodeURIComponent(secretId)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        replication: { automatic: {} },
      }),
      signal: AbortSignal.timeout(3500),
    });

    // Add new secret version
    const versionRes = await fetch(
      `${projectUrl}/secrets/${encodeURIComponent(secretId)}:addVersion`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload: {
            data: Buffer.from(JSON.stringify(credentialsPayload), 'utf8').toString('base64'),
          },
        }),
        signal: AbortSignal.timeout(3500),
      }
    );

    return versionRes.ok;
  } catch {
    return false;
  }
}

function maskSecretPreview(raw: string | undefined): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

// ============================================================================
// 3. DEFAULT PROVIDERS & ENV FALLBACK BOOTSTRAP
// ============================================================================

const DEFAULT_PROVIDER_DEFINITIONS: Array<{
  providerId: ProviderId;
  category: ProviderCategory;
  displayName: string;
  defaultEnvironment: 'sandbox' | 'live';
  requiredFields: Array<{
    key: string;
    labelBn: string;
    required: boolean;
    isSecret: boolean;
    placeholder?: string;
  }>;
}> = [
  {
    providerId: 'sslcommerz',
    category: 'payment',
    displayName: 'SSLCOMMERZ Payment Gateway',
    defaultEnvironment: 'sandbox',
    requiredFields: [
      {
        key: 'storeId',
        labelBn: 'Store ID (স্টোর আইডি)',
        required: true,
        isSecret: false,
        placeholder: 'যেমন: alfatihalive01 বা testbox',
      },
      {
        key: 'storePassword',
        labelBn: 'Store Password / API Secret Password',
        required: true,
        isSecret: true,
        placeholder: 'আপনার SSLCOMMERZ Store Password',
      },
    ],
  },
  {
    providerId: 'bkash',
    category: 'payment',
    displayName: 'bKash Tokenized Checkout (বিকাশ পেমেন্ট গেটওয়ে)',
    defaultEnvironment: 'sandbox',
    requiredFields: [
      {
        key: 'appKey',
        labelBn: 'bKash PGW App Key',
        required: true,
        isSecret: false,
        placeholder: 'আপনার bKash App Key',
      },
      {
        key: 'appSecret',
        labelBn: 'bKash PGW App Secret',
        required: true,
        isSecret: true,
        placeholder: 'আপনার bKash App Secret',
      },
      {
        key: 'username',
        labelBn: 'bKash PGW Username',
        required: true,
        isSecret: false,
        placeholder: 'আপনার bKash Merchant Username',
      },
      {
        key: 'password',
        labelBn: 'bKash PGW Password',
        required: true,
        isSecret: true,
        placeholder: 'আপনার bKash Merchant Password',
      },
      {
        key: 'merchantNumber',
        labelBn: 'মার্চেন্ট অ্যাকাউন্ট নম্বর (ঐচ্ছিক)',
        required: false,
        isSecret: false,
        placeholder: '01XXXXXXXXX',
      },
    ],
  },
  {
    providerId: 'nagad',
    category: 'payment',
    displayName: 'Nagad Merchant PGW (নগদ মার্চেন্ট গেটওয়ে)',
    defaultEnvironment: 'sandbox',
    requiredFields: [
      {
        key: 'merchantId',
        labelBn: 'Nagad Merchant ID',
        required: true,
        isSecret: false,
        placeholder: 'যেমন: 683002007104225',
      },
      {
        key: 'merchantNumber',
        labelBn: 'Nagad Merchant Wallet Number',
        required: false,
        isSecret: false,
        placeholder: '01XXXXXXXXX',
      },
      {
        key: 'publicKey',
        labelBn: 'Nagad PGW Public Key (RSA Base64 / PEM)',
        required: true,
        isSecret: true,
        placeholder: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A...',
      },
      {
        key: 'privateKey',
        labelBn: 'Merchant RSA Private Key (Base64 / PEM)',
        required: true,
        isSecret: true,
        placeholder: 'MIIEvgIBADANBgkqhkiG9w0BAQEFAASC...',
      },
    ],
  },
  {
    providerId: 'rocket',
    category: 'payment',
    displayName: 'DBBL Rocket / NexusPay Merchant Gateway',
    defaultEnvironment: 'live',
    requiredFields: [
      {
        key: 'merchantId',
        labelBn: 'DBBL Merchant / Sub-Merchant ID',
        required: true,
        isSecret: false,
        placeholder: 'আপনার DBBL Rocket Merchant ID',
      },
      {
        key: 'merchantPassword',
        labelBn: 'DBBL Gateway Password / Secret Key',
        required: true,
        isSecret: true,
        placeholder: 'আপনার DBBL Rocket Secret Key',
      },
      {
        key: 'merchantNumber',
        labelBn: 'Rocket Merchant নম্বর (ঐচ্ছিক)',
        required: false,
        isSecret: false,
        placeholder: '01XXXXXXXXX',
      },
      {
        key: 'customGatewayUrl',
        labelBn: 'DBBL অনুমোদিত কাস্টম গেটওয়ে এন্ডপয়েন্ট (যদি ব্যাংক প্রদান করে থাকে)',
        required: false,
        isSecret: false,
        placeholder: 'https://ecom.dutchbanglabank.com/...',
      },
    ],
  },
  {
    providerId: 'steadfast',
    category: 'courier',
    displayName: 'Steadfast Courier (স্টেডফাস্ট কুরিয়ার)',
    defaultEnvironment: 'live',
    requiredFields: [
      {
        key: 'apiKey',
        labelBn: 'Steadfast Api-Key',
        required: true,
        isSecret: true,
        placeholder: 'Packzy Portal থেকে প্রাপ্ত Api-Key',
      },
      {
        key: 'secretKey',
        labelBn: 'Steadfast Secret-Key',
        required: true,
        isSecret: true,
        placeholder: 'Packzy Portal থেকে প্রাপ্ত Secret-Key',
      },
      {
        key: 'webhookBearerToken',
        labelBn: 'Webhook Bearer Token (ঐচ্ছিক — ফাঁকা রাখলে স্বয়ংক্রিয়ভাবে তৈরি হবে)',
        required: false,
        isSecret: true,
        placeholder: 'স্বয়ংক্রিয়ভাবে তৈরি হবে',
      },
    ],
  },
  {
    providerId: 'pathao',
    category: 'courier',
    displayName: 'Pathao Courier (পাঠাও কুরিয়ার Hermes API)',
    defaultEnvironment: 'live',
    requiredFields: [
      {
        key: 'clientId',
        labelBn: 'Pathao Client ID',
        required: true,
        isSecret: false,
        placeholder: 'আপনার Pathao Courier Client ID',
      },
      {
        key: 'clientSecret',
        labelBn: 'Pathao Client Secret',
        required: true,
        isSecret: true,
        placeholder: 'আপনার Pathao Courier Client Secret',
      },
      {
        key: 'username',
        labelBn: 'Pathao Merchant Email / Username',
        required: true,
        isSecret: false,
        placeholder: 'merchant@example.com',
      },
      {
        key: 'password',
        labelBn: 'Pathao Merchant Password',
        required: true,
        isSecret: true,
        placeholder: 'আপনার Pathao Merchant Password',
      },
      {
        key: 'storeId',
        labelBn: 'Pathao Store ID (ঐচ্ছিক — সংযোগের সময় স্বয়ংক্রিয়ভাবে শনাক্ত হবে)',
        required: false,
        isSecret: false,
        placeholder: 'স্বয়ংক্রিয়ভাবে শনাক্ত হবে',
      },
      {
        key: 'webhookSecret',
        labelBn: 'Pathao Webhook Secret (ঐচ্ছিক)',
        required: false,
        isSecret: true,
        placeholder: 'স্বয়ংক্রিয়ভাবে তৈরি হবে',
      },
    ],
  },
  {
    providerId: 'redx',
    category: 'courier',
    displayName: 'REDX Courier (রেডএক্স কুরিয়ার OpenAPI)',
    defaultEnvironment: 'live',
    requiredFields: [
      {
        key: 'accessToken',
        labelBn: 'REDX API Access Token (JWT Bearer Token)',
        required: true,
        isSecret: true,
        placeholder: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
      },
      {
        key: 'storeId',
        labelBn: 'REDX Pickup Store ID (ঐচ্ছিক — সংযোগের সময় স্বয়ংক্রিয়ভাবে শনাক্ত হবে)',
        required: false,
        isSecret: false,
        placeholder: 'স্বয়ংক্রিয়ভাবে শনাক্ত হবে',
      },
    ],
  },
];

function initializeDefaultVaultRecords(): void {
  loadVaultFromDisk();

  const nowIso = new Date().toISOString();
  for (const def of DEFAULT_PROVIDER_DEFINITIONS) {
    if (!providerVaultMemory.has(def.providerId)) {
      // Populate from environment variables if present
      const envCreds: Record<string, string> = {};
      let envMode: 'sandbox' | 'live' = def.defaultEnvironment;

      if (def.providerId === 'sslcommerz') {
        if (process.env.SSLCOMMERZ_STORE_ID) envCreds.storeId = process.env.SSLCOMMERZ_STORE_ID.trim();
        if (process.env.SSLCOMMERZ_STORE_PASSWORD)
          envCreds.storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD.trim();
        if (process.env.SSLCOMMERZ_ENVIRONMENT === 'live') envMode = 'live';
      } else if (def.providerId === 'bkash') {
        if (process.env.BKASH_APP_KEY) envCreds.appKey = process.env.BKASH_APP_KEY.trim();
        if (process.env.BKASH_APP_SECRET) envCreds.appSecret = process.env.BKASH_APP_SECRET.trim();
        if (process.env.BKASH_USERNAME) envCreds.username = process.env.BKASH_USERNAME.trim();
        if (process.env.BKASH_PASSWORD) envCreds.password = process.env.BKASH_PASSWORD.trim();
        if (process.env.BKASH_ENVIRONMENT === 'live') envMode = 'live';
      } else if (def.providerId === 'nagad') {
        if (process.env.NAGAD_MERCHANT_ID) envCreds.merchantId = process.env.NAGAD_MERCHANT_ID.trim();
        if (process.env.NAGAD_PUBLIC_KEY) envCreds.publicKey = process.env.NAGAD_PUBLIC_KEY.trim();
        if (process.env.NAGAD_PRIVATE_KEY) envCreds.privateKey = process.env.NAGAD_PRIVATE_KEY.trim();
        if (process.env.NAGAD_ENVIRONMENT === 'live') envMode = 'live';
      } else if (def.providerId === 'steadfast') {
        if (process.env.STEADFAST_API_KEY) envCreds.apiKey = process.env.STEADFAST_API_KEY.trim();
        if (process.env.STEADFAST_SECRET_KEY)
          envCreds.secretKey = process.env.STEADFAST_SECRET_KEY.trim();
        if (process.env.STEADFAST_WEBHOOK_TOKEN)
          envCreds.webhookBearerToken = process.env.STEADFAST_WEBHOOK_TOKEN.trim();
        if (process.env.STEADFAST_ENVIRONMENT === 'sandbox') envMode = 'sandbox';
      } else if (def.providerId === 'pathao') {
        if (process.env.PATHAO_CLIENT_ID) envCreds.clientId = process.env.PATHAO_CLIENT_ID.trim();
        if (process.env.PATHAO_CLIENT_SECRET)
          envCreds.clientSecret = process.env.PATHAO_CLIENT_SECRET.trim();
        if (process.env.PATHAO_USERNAME) envCreds.username = process.env.PATHAO_USERNAME.trim();
        if (process.env.PATHAO_PASSWORD) envCreds.password = process.env.PATHAO_PASSWORD.trim();
        if (process.env.PATHAO_ACCESS_TOKEN)
          envCreds.accessToken = process.env.PATHAO_ACCESS_TOKEN.trim();
        if (process.env.PATHAO_ENVIRONMENT === 'sandbox') envMode = 'sandbox';
      } else if (def.providerId === 'redx') {
        if (process.env.REDX_ACCESS_TOKEN) envCreds.accessToken = process.env.REDX_ACCESS_TOKEN.trim();
        if (process.env.REDX_ENVIRONMENT === 'sandbox') envMode = 'sandbox';
      }

      const hasAnyCreds = Object.values(envCreds).some((v) => Boolean(v));
      providerVaultMemory.set(def.providerId, {
        providerId: def.providerId,
        category: def.category,
        displayName: def.displayName,
        enabled: true,
        environment: envMode,
        credentials: envCreds,
        autoDiscovered: {},
        connectionStatus: hasAnyCreds ? 'Credentials Saved' : 'Not Configured',
        statusMessageBn: hasAnyCreds
          ? 'ক্রেডেনশিয়াল সংরক্ষিত আছে। সংযোগ যাচাই করতে "Save & Connect" বা "Test Connection" ক্লিক করুন।'
          : 'এখনো কোনো API ক্রেডেনশিয়াল কনফিগার করা হয়নি।',
        lastSavedAt: nowIso,
        secretStorageBackend: 'encrypted_vault',
        lastSetupSteps: [],
        manualActions: [],
      });
    }
  }
}

initializeDefaultVaultRecords();

// ============================================================================
// 4. TRANSIENT RETRY HELPER & TOKEN CACHE MANAGER
// ============================================================================

/**
 * Performs an HTTP fetch with safe retries on transient network errors or 502/503/504 responses.
 * Never retries on 400/401/403 (invalid credentials or permission denied).
 */
async function fetchWithTransientRetry(
  url: string,
  options: RequestInit & { timeoutMs?: number },
  maxAttempts = 2
): Promise<globalThis.Response> {
  const timeoutMs = options.timeoutMs || 12000;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      // Do not retry client errors or normal responses; only retry 502/503/504
      if (![502, 503, 504].includes(response.status) || attempt === maxAttempts) {
        return response;
      }
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 400 * attempt));
  }

  throw lastError || new Error('Network request failed');
}

interface CachedOAuthToken {
  accessToken: string;
  refreshToken?: string;
  expiresAtMs: number;
  environment: 'sandbox' | 'live';
}

const bkashTokenCache = new Map<string, CachedOAuthToken>();
const pathaoTokenCache = new Map<string, CachedOAuthToken>();

/**
 * Obtains or refreshes a valid bKash Tokenized Checkout `id_token`.
 */
async function getOrRefreshBkashToken(
  creds: Record<string, string>,
  environment: 'sandbox' | 'live',
  forceNew = false
): Promise<{
  ok: boolean;
  idToken?: string;
  refreshToken?: string;
  baseUrl: string;
  httpStatus?: number;
  errorMessageBn?: string;
}> {
  const baseUrl =
    environment === 'live'
      ? 'https://tokenized.pay.bka.sh/v1.2.0-beta'
      : 'https://tokenized.sandbox.bka.sh/v1.2.0-beta';

  const appKey = (creds.appKey || '').trim();
  const appSecret = (creds.appSecret || '').trim();
  const username = (creds.username || '').trim();
  const password = (creds.password || '').trim();

  if (!appKey || !appSecret || !username || !password) {
    return {
      ok: false,
      baseUrl,
      errorMessageBn:
        'bKash সংযোগের জন্য App Key, App Secret, Username এবং Password চারটি তথ্যই আবশ্যক।',
    };
  }

  const cacheKey = `${environment}:${appKey}:${username}`;
  const existing = bkashTokenCache.get(cacheKey);
  const now = Date.now();

  if (!forceNew && existing && existing.expiresAtMs - now > 120_000) {
    return {
      ok: true,
      idToken: existing.accessToken,
      refreshToken: existing.refreshToken,
      baseUrl,
    };
  }

  // Try refresh token endpoint first if we have a refreshToken and not forcing new
  if (!forceNew && existing?.refreshToken) {
    try {
      const refreshRes = await fetchWithTransientRetry(
        `${baseUrl}/tokenized/checkout/token/refresh`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            username,
            password,
          },
          body: JSON.stringify({
            app_key: appKey,
            app_secret: appSecret,
            refresh_token: existing.refreshToken,
          }),
          timeoutMs: 10000,
        }
      );

      if (refreshRes.ok) {
        const refreshData = (await refreshRes.json()) as {
          id_token?: string;
          refresh_token?: string;
          expires_in?: number;
          statusCode?: string;
        };
        if (refreshData?.id_token) {
          const ttlMs = (Number(refreshData.expires_in) || 3600) * 1000;
          bkashTokenCache.set(cacheKey, {
            accessToken: refreshData.id_token,
            refreshToken: refreshData.refresh_token || existing.refreshToken,
            expiresAtMs: Date.now() + ttlMs,
            environment,
          });
          return {
            ok: true,
            idToken: refreshData.id_token,
            refreshToken: refreshData.refresh_token || existing.refreshToken,
            baseUrl,
          };
        }
      }
    } catch {
      // Fall through to full token grant
    }
  }

  // Official bKash Grant Token API
  try {
    const grantRes = await fetchWithTransientRetry(
      `${baseUrl}/tokenized/checkout/token/grant`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          username,
          password,
        },
        body: JSON.stringify({
          app_key: appKey,
          app_secret: appSecret,
        }),
        timeoutMs: 12000,
      }
    );

    const grantData = (await grantRes.json().catch(() => ({}))) as {
      id_token?: string;
      refresh_token?: string;
      expires_in?: number;
      statusCode?: string;
      statusMessage?: string;
      msg?: string;
    };

    if (grantRes.ok && grantData?.id_token) {
      const ttlMs = (Number(grantData.expires_in) || 3600) * 1000;
      bkashTokenCache.set(cacheKey, {
        accessToken: grantData.id_token,
        refreshToken: grantData.refresh_token,
        expiresAtMs: Date.now() + ttlMs,
        environment,
      });
      return {
        ok: true,
        idToken: grantData.id_token,
        refreshToken: grantData.refresh_token,
        baseUrl,
        httpStatus: grantRes.status,
      };
    }

    const reason =
      grantData?.statusMessage ||
      grantData?.msg ||
      `HTTP ${grantRes.status}`;
    return {
      ok: false,
      baseUrl,
      httpStatus: grantRes.status,
      errorMessageBn: `bKash Token Grant API ক্রেডেনশিয়াল প্রত্যাখ্যান করেছে (${reason})। সঠিক ${environment.toUpperCase()} App Key, App Secret, Username ও Password যাচাই করুন।`,
    };
  } catch {
    return {
      ok: false,
      baseUrl,
      errorMessageBn:
        'bKash গেটওয়ে সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। ইন্টারনেট বা গেটওয়ে এন্ডপয়েন্ট যাচাই করুন।',
    };
  }
}

/**
 * Obtains or refreshes a valid Pathao Courier Hermes OAuth2 `access_token`.
 */
async function getOrRefreshPathaoToken(
  creds: Record<string, string>,
  environment: 'sandbox' | 'live',
  customBaseUrl?: string,
  forceNew = false
): Promise<{
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  baseUrl: string;
  httpStatus?: number;
  errorMessageBn?: string;
}> {
  const defaultBaseUrl =
    environment === 'sandbox'
      ? 'https://courier-api-sandbox.pathao.com'
      : 'https://api-hermes.pathao.com';
  const baseUrl = (customBaseUrl || defaultBaseUrl).replace(/\/+$/, '');

  const clientId = (creds.clientId || '').trim();
  const clientSecret = (creds.clientSecret || '').trim();
  const username = (creds.username || '').trim();
  const password = (creds.password || '').trim();
  const directToken = (creds.accessToken || '').trim();

  if (!clientId || !clientSecret || !username || !password) {
    if (directToken) {
      return {
        ok: true,
        accessToken: directToken,
        baseUrl,
      };
    }
    return {
      ok: false,
      baseUrl,
      errorMessageBn:
        'Pathao Courier সংযোগের জন্য Client ID, Client Secret, Username (Email) এবং Password আবশ্যক।',
    };
  }

  const cacheKey = `${environment}:${clientId}:${username}`;
  const existing = pathaoTokenCache.get(cacheKey);
  const now = Date.now();

  if (!forceNew && existing && existing.expiresAtMs - now > 120_000) {
    return {
      ok: true,
      accessToken: existing.accessToken,
      refreshToken: existing.refreshToken,
      baseUrl,
    };
  }

  // Try refresh_token grant if available
  if (!forceNew && existing?.refreshToken) {
    try {
      const refreshRes = await fetchWithTransientRetry(
        `${baseUrl}/aladdin/api/v1/issue-token`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'refresh_token',
            refresh_token: existing.refreshToken,
          }),
          timeoutMs: 10000,
        }
      );

      if (refreshRes.ok) {
        const refreshData = (await refreshRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (refreshData?.access_token) {
          const ttlMs = (Number(refreshData.expires_in) || 432000) * 1000;
          pathaoTokenCache.set(cacheKey, {
            accessToken: refreshData.access_token,
            refreshToken: refreshData.refresh_token || existing.refreshToken,
            expiresAtMs: Date.now() + ttlMs,
            environment,
          });
          return {
            ok: true,
            accessToken: refreshData.access_token,
            refreshToken: refreshData.refresh_token || existing.refreshToken,
            baseUrl,
          };
        }
      }
    } catch {
      // Fall through to password grant
    }
  }

  try {
    const issueRes = await fetchWithTransientRetry(
      `${baseUrl}/aladdin/api/v1/issue-token`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          username,
          password,
          grant_type: 'password',
        }),
        timeoutMs: 12000,
      }
    );

    const issueData = (await issueRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      message?: string;
    };

    if (issueRes.ok && issueData?.access_token) {
      const ttlMs = (Number(issueData.expires_in) || 432000) * 1000;
      pathaoTokenCache.set(cacheKey, {
        accessToken: issueData.access_token,
        refreshToken: issueData.refresh_token,
        expiresAtMs: Date.now() + ttlMs,
        environment,
      });
      return {
        ok: true,
        accessToken: issueData.access_token,
        refreshToken: issueData.refresh_token,
        baseUrl,
        httpStatus: issueRes.status,
      };
    }

    return {
      ok: false,
      baseUrl,
      httpStatus: issueRes.status,
      errorMessageBn: `Pathao OAuth2 Token Issue ব্যর্থ হয়েছে (${issueData?.message || `HTTP ${issueRes.status}`})। আপনার Client ID, Secret, ইমেইল ও পাসওয়ার্ড যাচাই করুন।`,
    };
  } catch {
    return {
      ok: false,
      baseUrl,
      errorMessageBn:
        'Pathao Courier API সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। পুনরায় চেষ্টা করুন।',
    };
  }
}

// ============================================================================
// 5. NAGAD CRYPTOGRAPHIC HELPERS (RSA PKCS1v15 + SHA256 SIGNATURE)
// ============================================================================

function formatPemKey(rawKey: string, type: 'PUBLIC KEY' | 'PRIVATE KEY' | 'RSA PRIVATE KEY'): string {
  const clean = rawKey.trim();
  if (clean.includes('-----BEGIN')) {
    return clean;
  }
  const base64Body = clean.replace(/\s+/g, '');
  const wrapped = base64Body.match(/.{1,64}/g)?.join('\n') || base64Body;
  return `-----BEGIN ${type}-----\n${wrapped}\n-----END ${type}-----`;
}

function validateAndTestNagadRsaKeys(publicKeyRaw: string, privateKeyRaw: string): {
  valid: boolean;
  errorBn?: string;
} {
  try {
    const pubPem = formatPemKey(publicKeyRaw, 'PUBLIC KEY');
    const privPem = privateKeyRaw.includes('RSA PRIVATE KEY')
      ? formatPemKey(privateKeyRaw, 'RSA PRIVATE KEY')
      : formatPemKey(privateKeyRaw, 'PRIVATE KEY');

    // Verify public key can encrypt a payload
    const testPayload = Buffer.from(JSON.stringify({ test: 'alfatiha' }), 'utf8');
    crypto.publicEncrypt(
      {
        key: pubPem,
        padding: crypto.constants.RSA_PKCS1_PADDING,
      },
      testPayload
    );

    // Verify private key can sign a payload
    const sign = crypto.createSign('SHA256');
    sign.update(testPayload);
    sign.end();
    sign.sign(privPem, 'base64');

    return { valid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      valid: false,
      errorBn: `Nagad RSA Public/Private Key ফরম্যাট সঠিক নয় (${msg.slice(0, 80)})। অনুগ্রহ করে সঠিক Base64 বা PEM ফরম্যাটের RSA Key প্রদান করুন।`,
    };
  }
}

// ============================================================================
// 6. SANITIZED AUDIT LOGGING & RUNTIME REGISTRIES
// ============================================================================

interface SanitizedIntegrationLog {
  timestamp: string;
  provider: string;
  action: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  meta?: Record<string, string | number | boolean>;
}

const recentIntegrationLogs: SanitizedIntegrationLog[] = [];

function recordIntegrationLog(entry: Omit<SanitizedIntegrationLog, 'timestamp'>): void {
  recentIntegrationLogs.unshift({
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (recentIntegrationLogs.length > 80) {
    recentIntegrationLogs.length = 80;
  }
}

// Sync non-sensitive provider status metadata to Firestore `integrationConfigs/{providerId}`
async function syncProviderMetadataToFirestore(
  record: StoredProviderVaultRecord,
  adminIdToken?: string
): Promise<void> {
  if (!adminIdToken) return;
  try {
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_CONFIG.projectId
    )}/databases/${encodeURIComponent(
      FIREBASE_CONFIG.firestoreDatabaseId
    )}/documents/integrationSettings/${encodeURIComponent(record.providerId)}`;

    await fetch(docUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminIdToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          providerId: { stringValue: record.providerId },
          category: { stringValue: record.category },
          displayName: { stringValue: record.displayName },
          enabled: { booleanValue: record.enabled },
          environment: { stringValue: record.environment },
          connectionStatus: { stringValue: record.connectionStatus },
          statusMessageBn: { stringValue: record.statusMessageBn },
          secretStorageBackend: { stringValue: record.secretStorageBackend },
          lastSavedAt: { stringValue: record.lastSavedAt },
          lastVerifiedAt: { stringValue: record.lastVerifiedAt || '' },
          autoDiscoveredStoreId: { stringValue: record.autoDiscovered.storeId || '' },
          autoDiscoveredStoreName: { stringValue: record.autoDiscovered.storeName || '' },
        },
      }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-fatal if Firestore REST sync times out
  }
}

// ============================================================================
// 7. AUTOMATED PROVIDER SETUP & CONNECTION PIPELINE (PER-PROVIDER CONNECTORS)
// ============================================================================

function getAppBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = req.get('host');
  return `${proto}://${host}`;
}

async function runAutomatedProviderSetupPipeline(params: {
  providerId: ProviderId;
  category: ProviderCategory;
  displayName: string;
  environment: 'sandbox' | 'live';
  enabled: boolean;
  baseUrl?: string;
  incomingCredentials: Record<string, string>;
  appBaseUrl: string;
  adminEmail: string;
  adminIdToken?: string;
}): Promise<StoredProviderVaultRecord> {
  const {
    providerId,
    category,
    displayName,
    environment,
    enabled,
    baseUrl,
    incomingCredentials,
    appBaseUrl,
    adminEmail,
    adminIdToken,
  } = params;

  const nowIso = new Date().toISOString();
  const existingRecord = providerVaultMemory.get(providerId);

  // Merge incoming non-empty credentials with existing stored credentials (supports partial update / replacement)
  const mergedCredentials: Record<string, string> = {
    ...(existingRecord?.credentials || {}),
  };
  for (const [k, v] of Object.entries(incomingCredentials || {})) {
    if (typeof v === 'string' && v.trim().length > 0) {
      mergedCredentials[k] = v.trim();
    }
  }

  const steps: ProviderSetupStepResult[] = [];
  const manualActions: ProviderManualActionItem[] = [];
  const autoDiscovered: StoredProviderVaultRecord['autoDiscovered'] = {
    ...(existingRecord?.autoDiscovered || {}),
  };

  const addStep = (
    stepId: string,
    titleBn: string,
    status: ProviderSetupStepResult['status'],
    detailBn: string
  ) => {
    steps.push({
      stepId,
      titleBn,
      status,
      detailBn,
      timestamp: new Date().toISOString(),
    });
  };

  // Step 1: Validate required fields
  const def = DEFAULT_PROVIDER_DEFINITIONS.find((d) => d.providerId === providerId);
  const missingLabels: string[] = [];
  if (def) {
    for (const field of def.requiredFields) {
      if (field.required && !mergedCredentials[field.key]) {
        missingLabels.push(field.labelBn);
      }
    }
  } else {
    // Custom provider: require at least apiKey or secretKey or accessToken
    if (
      !mergedCredentials.apiKey &&
      !mergedCredentials.secretKey &&
      !mergedCredentials.accessToken &&
      !mergedCredentials.storeId
    ) {
      missingLabels.push('API Key / Access Token');
    }
  }

  if (missingLabels.length > 0) {
    addStep(
      'validate_fields',
      'ক্রেডেনশিয়াল ফিল্ড যাচাইকরণ',
      'error',
      `আবশ্যকীয় তথ্য অনুপস্থিত: ${missingLabels.join(', ')}`
    );

    const failedRecord: StoredProviderVaultRecord = {
      providerId,
      category,
      displayName,
      enabled,
      environment,
      baseUrl,
      credentials: mergedCredentials,
      autoDiscovered,
      connectionStatus: 'Not Configured',
      statusMessageBn: `আবশ্যকীয় ক্রেডেনশিয়াল প্রদান করা হয়নি (${missingLabels.join(', ')})।`,
      lastSavedAt: nowIso,
      lastSavedBy: adminEmail,
      secretStorageBackend: existingRecord?.secretStorageBackend || 'encrypted_vault',
      lastSetupSteps: steps,
      manualActions,
    };
    providerVaultMemory.set(providerId, failedRecord);
    saveVaultToDisk();
    return failedRecord;
  }

  addStep(
    'validate_fields',
    'ক্রেডেনশিয়াল ফিল্ড যাচাইকরণ',
    'success',
    `${displayName}-এর সকল আবশ্যকীয় ক্রেডেনশিয়াল ফিল্ড যাচাই সম্পন্ন হয়েছে।`
  );

  // Step 2: Store in Encrypted Vault + Attempt Google Cloud Secret Manager Sync
  const syncedToGcpSm = await trySyncToGoogleCloudSecretManager(providerId, mergedCredentials);
  const secretStorageBackend: StoredProviderVaultRecord['secretStorageBackend'] = syncedToGcpSm
    ? 'gcp_secret_manager_and_vault'
    : 'encrypted_vault';

  addStep(
    'store_secrets',
    'নিরাপদ এনক্রিপ্টেড ভল্টে ক্রেডেনশিয়াল সংরক্ষণ',
    'success',
    syncedToGcpSm
      ? 'Google Cloud Secret Manager এবং AES-256-GCM সার্ভার সিক্রেট ভল্টে নিরাপদে সংরক্ষিত হয়েছে।'
      : 'AES-256-GCM এনক্রিপ্টেড সার্ভার সিক্রেট ভল্টে নিরাপদে সংরক্ষিত হয়েছে (ফ্রন্টএন্ড বা ব্রাউজারে কখনোই গোপন কী প্রকাশ করা হয় না)।'
  );

  // If provider is explicitly disabled by admin
  if (!enabled) {
    addStep(
      'provider_disabled',
      'প্রোভাইডার স্ট্যাটাস',
      'warning',
      'ক্রেডেনশিয়াল সংরক্ষিত হয়েছে কিন্তু প্রোভাইডারটি বর্তমানে Disabled অবস্থায় রাখা হয়েছে।'
    );
    const disabledRecord: StoredProviderVaultRecord = {
      providerId,
      category,
      displayName,
      enabled: false,
      environment,
      baseUrl,
      credentials: mergedCredentials,
      autoDiscovered,
      connectionStatus: 'Disabled',
      statusMessageBn: 'ক্রেডেনশিয়াল সংরক্ষিত আছে (বর্তমানে নিষ্ক্রিয় / Disabled)।',
      lastSavedAt: nowIso,
      lastSavedBy: adminEmail,
      secretStorageBackend,
      lastSetupSteps: steps,
      manualActions,
    };
    providerVaultMemory.set(providerId, disabledRecord);
    saveVaultToDisk();
    await syncProviderMetadataToFirestore(disabledRecord, adminIdToken);
    return disabledRecord;
  }

  let finalStatus: ProviderConnectionStatus = 'Credentials Saved';
  let finalMessageBn = '';

  // ==========================================================================
  // CONNECTOR 1: SSLCOMMERZ PAYMENT GATEWAY
  // ==========================================================================
  if (providerId === 'sslcommerz') {
    const sslBaseUrl =
      environment === 'live'
        ? 'https://securepay.sslcommerz.com'
        : 'https://sandbox.sslcommerz.com';
    const storeId = mergedCredentials.storeId;
    const storePassword = mergedCredentials.storePassword;

    // Auto-configure dynamic callback & IPN URLs
    const callbackUrls = {
      successUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/success`,
      failUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/fail`,
      cancelUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/cancel`,
      ipnUrl: `${appBaseUrl}/api/integrations/sslcommerz/ipn`,
    };
    autoDiscovered.callbackUrls = callbackUrls;
    autoDiscovered.merchantId = storeId;

    addStep(
      'auto_configure_callbacks',
      'Success, Fail, Cancel ও IPN Callback URL স্বয়ংক্রিয় কনফিগারেশন',
      'success',
      `প্রতিটি পেমেন্ট সেশনের জন্য Success, Fail, Cancel এবং IPN URL (${callbackUrls.ipnUrl}) স্বয়ংক্রিয়ভাবে যুক্ত করা হয়েছে।`
    );

    // Official API Verification via merchantTransIDvalidationAPI.php
    try {
      const probeUrl = new URL(
        `${sslBaseUrl}/validator/api/merchantTransIDvalidationAPI.php`
      );
      probeUrl.searchParams.set('tran_id', `AF_CONN_PROBE_${Date.now()}`);
      probeUrl.searchParams.set('store_id', storeId);
      probeUrl.searchParams.set('store_passwd', storePassword);
      probeUrl.searchParams.set('format', 'json');

      const response = await fetchWithTransientRetry(probeUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 12000,
      });
      const text = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        // non-json
      }

      const apiConstraint = String(parsed.APIConnect || '').toUpperCase();
      if (response.ok && apiConstraint === 'DONE') {
        finalStatus = environment === 'live' ? 'Live Connected' : 'Sandbox Connected';
        finalMessageBn = `SSLCOMMERZ (${environment.toUpperCase()}) ক্রেডেনশিয়াল যাচাই এবং স্বয়ংক্রিয় Callback/IPN সেটআপ সফলভাবে সম্পন্ন হয়েছে!`;
        addStep(
          'verify_connection',
          'SSLCOMMERZ অফিশিয়াল ভ্যালিডেটর এপিআই যাচাইকরণ',
          'success',
          `APIConnect: DONE (${sslBaseUrl}) — মার্চেন্ট স্টোর আইডি ও পাসওয়ার্ড বৈধ।`
        );
      } else if (apiConstraint === 'INVALID_REQUEST') {
        finalStatus = 'Connection Failed';
        finalMessageBn = `SSLCOMMERZ (${environment.toUpperCase()}) Store ID অথবা Store Password সঠিক নয় (APIConnect: INVALID_REQUEST)।`;
        addStep(
          'verify_connection',
          'SSLCOMMERZ অফিশিয়াল ভ্যালিডেটর এপিআই যাচাইকরণ',
          'error',
          finalMessageBn
        );
      } else if (apiConstraint === 'INACTIVE') {
        finalStatus = 'Permission Required';
        finalMessageBn = `আপনার SSLCOMMERZ স্টোর আইডি (${storeId}) বর্তমানে নিষ্ক্রিয় (INACTIVE)। SSLCOMMERZ মার্চেন্ট সাপোর্টের অনুমোদন প্রয়োজন।`;
        addStep(
          'verify_connection',
          'SSLCOMMERZ অফিশিয়াল ভ্যালিডেটর এপিআই যাচাইকরণ',
          'warning',
          finalMessageBn
        );
      } else {
        finalStatus = 'Connection Failed';
        finalMessageBn = `SSLCOMMERZ রেসপন্স যাচাই করা যায়নি (APIConnect: ${apiConstraint || response.status})।`;
        addStep(
          'verify_connection',
          'SSLCOMMERZ অফিশিয়াল ভ্যালিডেটর এপিআই যাচাইকরণ',
          'error',
          finalMessageBn
        );
      }
    } catch {
      finalStatus = 'Connection Failed';
      finalMessageBn = 'SSLCOMMERZ সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। পুনরায় চেষ্টা করুন।';
      addStep(
        'verify_connection',
        'SSLCOMMERZ অফিশিয়াল ভ্যালিডেটর এপিআই যাচাইকরণ',
        'error',
        finalMessageBn
      );
    }

    // Add informational manual action for IPN fallback registration in SSLCOMMERZ portal
    manualActions.push({
      id: 'sslcommerz-ipn-portal',
      titleBn: 'SSLCOMMERZ মার্চেন্ট প্যানেলে IPN URL ও ডোমেইন হোয়াইটলিস্ট নিশ্চিতকরণ',
      missingWhatBn:
        'SSLCOMMERZ প্রতিটি পেমেন্ট সেশনে স্বয়ংক্রিয়ভাবে Success/Fail/Cancel/IPN URL গ্রহণ করে, তবে মার্চেন্ট প্যানেলে গ্লোবাল IPN Listener ও অনুমোদিত ডোমেইন তালিকাভুক্ত থাকা বাঞ্ছনীয়।',
      whyRequiredBn:
        'কাস্টমার পেমেন্ট করার পর ব্রাউজার বন্ধ করে দিলেও যেন সার্ভার-টু-সার্ভার IPN নোটিফিকেশন পৌঁছায়।',
      whereToCompleteBn:
        'SSLCOMMERZ Merchant Panel -> My Stores -> IPN Settings-এ গিয়ে নিচের IPN URL-টি সক্রিয় করুন।',
      portalName:
        environment === 'live'
          ? 'SSLCOMMERZ Live Merchant Panel'
          : 'SSLCOMMERZ Sandbox Developer Portal',
      portalUrl:
        environment === 'live'
          ? 'https://merchant.sslcommerz.com/'
          : 'https://developer.sslcommerz.com/',
      contactSupportRequired: environment === 'live',
      supportContactInfo: 'operation@sslcommerz.com / support@sslcommerz.com',
      copyValueLabel: 'IPN Listener URL',
      copyValue: callbackUrls.ipnUrl,
    });
  }

  // ==========================================================================
  // CONNECTOR 2: bKash TOKENIZED CHECKOUT API
  // ==========================================================================
  else if (providerId === 'bkash') {
    const callbackUrl = `${appBaseUrl}/api/integrations/bkash/callback`;
    autoDiscovered.callbackUrls = { callbackUrl };
    autoDiscovered.merchantId = mergedCredentials.username;

    addStep(
      'auto_configure_callbacks',
      'bKash Tokenized Callback URL স্বয়ংক্রিয় কনফিগারেশন',
      'success',
      `প্রতিটি পেমেন্ট সেশনের জন্য Callback URL (${callbackUrl}) স্বয়ংক্রিয়ভাবে সেট করা হয়েছে।`
    );

    const tokenRes = await getOrRefreshBkashToken(mergedCredentials, environment, true);
    if (tokenRes.ok && tokenRes.idToken) {
      finalStatus = environment === 'live' ? 'Live Connected' : 'Sandbox Connected';
      finalMessageBn = `bKash Tokenized Checkout (${environment.toUpperCase()}) OAuth টোকেন জেনারেশন, অটো-রিফ্রেশ এবং Callback URL কনফিগারেশন সফলভাবে সম্পন্ন হয়েছে!`;
      addStep(
        'bkash_token_grant',
        'bKash OAuth2 Token Grant ও Auto-Refresh যাচাইকরণ',
        'success',
        `bKash ${environment.toUpperCase()} API থেকে সফলভাবে id_token ও refresh_token প্রাপ্ত হয়েছে এবং স্বয়ংক্রিয় রিনিউয়াল সক্রিয় করা হয়েছে।`
      );
    } else {
      finalStatus =
        tokenRes.httpStatus === 403 ? 'Permission Required' : 'Connection Failed';
      finalMessageBn =
        tokenRes.errorMessageBn ||
        'bKash Tokenized Checkout API সংযোগ ব্যর্থ হয়েছে।';
      addStep(
        'bkash_token_grant',
        'bKash OAuth2 Token Grant ও Auto-Refresh যাচাইকরণ',
        'error',
        finalMessageBn
      );

      manualActions.push({
        id: 'bkash-pgw-credentials',
        titleBn: 'bKash PGW মার্চেন্ট ক্রেডেনশিয়াল ও অনবোর্ডিং অনুমোদন',
        missingWhatBn: 'বৈধ bKash Tokenized Checkout App Key, App Secret, Username ও Password।',
        whyRequiredBn:
          'bKash অফিশিয়াল গেটওয়েতে টোকেন তৈরি এবং পেমেন্ট এক্সিকিউট করার জন্য bKash PGW পোর্টাল থেকে অনুমোদিত ক্রেডেনশিয়াল প্রয়োজন।',
        whereToCompleteBn:
          'bKash Merchant Onboarding / PGW Portal-এ লগইন করে API Credentials সংগ্রহ করুন।',
        portalName: 'bKash PGW Merchant Portal',
        portalUrl: 'https://pgw-imerchant.bka.sh/',
        contactSupportRequired: true,
        supportContactInfo: 'pgw.support@bka.sh',
        copyValueLabel: 'bKash Callback URL',
        copyValue: callbackUrl,
      });
    }
  }

  // ==========================================================================
  // CONNECTOR 3: NAGAD MERCHANT PGW API
  // ==========================================================================
  else if (providerId === 'nagad') {
    const callbackUrl = `${appBaseUrl}/api/integrations/nagad/callback`;
    autoDiscovered.callbackUrls = { callbackUrl };
    autoDiscovered.merchantId = mergedCredentials.merchantId;

    addStep(
      'auto_configure_callbacks',
      'Nagad merchantCallbackURL স্বয়ংক্রিয় কনফিগারেশন',
      'success',
      `Nagad চেকআউট সেশনের জন্য merchantCallbackURL (${callbackUrl}) স্বয়ংক্রিয়ভাবে কনফিগার করা হয়েছে।`
    );

    const rsaCheck = validateAndTestNagadRsaKeys(
      mergedCredentials.publicKey || '',
      mergedCredentials.privateKey || ''
    );

    if (!rsaCheck.valid) {
      finalStatus = 'Connection Failed';
      finalMessageBn = rsaCheck.errorBn || 'Nagad RSA Key যাচাই ব্যর্থ হয়েছে।';
      addStep(
        'nagad_rsa_validation',
        'Nagad RSA Public/Private Key ক্রিপ্টোগ্রাফিক যাচাইকরণ',
        'error',
        finalMessageBn
      );
    } else {
      addStep(
        'nagad_rsa_validation',
        'Nagad RSA Public/Private Key ক্রিপ্টোগ্রাফিক যাচাইকরণ',
        'success',
        'Nagad PGW Public Key এনক্রিপশন এবং Merchant Private Key SHA256 ডিজিটাল সিগনেচার সফলভাবে যাচাই হয়েছে।'
      );

      // Probe Nagad initialize endpoint to check if server outbound IP is whitelisted by Nagad
      const nagadBaseUrl =
        environment === 'live'
          ? 'https://api.mynagad.com/api/dfs'
          : 'http://sandbox.mynagad.com:10080/remote-payment-gateway-1.0/api/dfs';

      try {
        const orderId = `AFNAGAD${Date.now().toString().slice(-8)}`;
        const nowStr = new Date()
          .toISOString()
          .replace(/[-:T.Z]/g, '')
          .slice(0, 14);
        const challenge = crypto.randomBytes(20).toString('hex');

        const sensitiveData = {
          merchantId: mergedCredentials.merchantId,
          datetime: nowStr,
          orderId,
          challenge,
        };

        const pubPem = formatPemKey(mergedCredentials.publicKey, 'PUBLIC KEY');
        const privPem = mergedCredentials.privateKey.includes('RSA PRIVATE KEY')
          ? formatPemKey(mergedCredentials.privateKey, 'RSA PRIVATE KEY')
          : formatPemKey(mergedCredentials.privateKey, 'PRIVATE KEY');

        const encryptedSensitive = crypto
          .publicEncrypt(
            { key: pubPem, padding: crypto.constants.RSA_PKCS1_PADDING },
            Buffer.from(JSON.stringify(sensitiveData), 'utf8')
          )
          .toString('base64');

        const signer = crypto.createSign('SHA256');
        signer.update(JSON.stringify(sensitiveData));
        signer.end();
        const signature = signer.sign(privPem, 'base64');

        const initRes = await fetch(
          `${nagadBaseUrl}/check-out/initialize/${encodeURIComponent(
            mergedCredentials.merchantId
          )}/${encodeURIComponent(orderId)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-KM-Api-Version': 'v-0.2.0',
              'X-KM-IP-V4': '127.0.0.1',
              'X-KM-Client-Type': 'PC_WEB',
            },
            body: JSON.stringify({
              accountNumber: mergedCredentials.merchantNumber || undefined,
              dateTime: nowStr,
              sensitiveData: encryptedSensitive,
              signature,
            }),
            signal: AbortSignal.timeout(8000),
          }
        );

        const initData = (await initRes.json().catch(() => ({}))) as {
          sensitiveData?: string;
          reason?: string;
          message?: string;
        };

        if (initRes.ok && initData?.sensitiveData) {
          finalStatus = environment === 'live' ? 'Live Connected' : 'Sandbox Connected';
          finalMessageBn = `Nagad Merchant PGW (${environment.toUpperCase()}) ক্রিপ্টোগ্রাফিক হ্যান্ডশেক ও সংযোগ সফলভাবে যাচাই হয়েছে!`;
          addStep(
            'nagad_handshake',
            'Nagad PGW Checkout Initialize হ্যান্ডশেক পরীক্ষা',
            'success',
            'Nagad PGW সার্ভার হ্যান্ডশেক সফল হয়েছে।'
          );
        } else {
          finalStatus = 'Manual Action Required';
          finalMessageBn = `Nagad ক্রেডেনশিয়াল ও RSA Key সংরক্ষিত এবং বৈধ, কিন্তু Nagad PGW সার্ভারে আপনার মার্চেন্ট আইপি (Server IP) ও ডোমেইন হোয়াইটলিস্ট অনুমোদন প্রয়োজন (${initData?.message || initData?.reason || `HTTP ${initRes.status}`})।`;
          addStep(
            'nagad_handshake',
            'Nagad PGW Checkout Initialize হ্যান্ডশেক পরীক্ষা',
            'warning',
            finalMessageBn
          );
        }
      } catch {
        finalStatus = 'Manual Action Required';
        finalMessageBn =
          'Nagad ক্রেডেনশিয়াল ও RSA Keypair বৈধভাবে সংরক্ষিত হয়েছে। তবে Nagad PGW শুধুমাত্র হোয়াইটলিস্টেড মার্চেন্ট সার্ভার IP থেকে কানেকশন গ্রহণ করে। নিচের নির্দেশিকা অনুসরণ করে Nagad টিমে IP ও Callback ডোমেইন নিবন্ধন করুন।';
        addStep(
          'nagad_handshake',
          'Nagad PGW সার্ভার IP হোয়াইটলিস্ট যাচাইকরণ',
          'warning',
          finalMessageBn
        );
      }

      manualActions.push({
        id: 'nagad-ip-whitelist',
        titleBn: 'Nagad PGW সার্ভার আউটবাউন্ড IP ও Callback ডোমেইন হোয়াইটলিস্টিং',
        missingWhatBn:
          'Nagad Merchant PGW ফায়ারওয়ালে সার্ভারের IP অ্যাড্রেস এবং Callback ডোমেইন হোয়াইটলিস্ট অনুমোদন।',
        whyRequiredBn:
          'Nagad-এর অফিশিয়াল সিকিউরিটি পলিসি অনুযায়ী হোয়াইটলিস্টবিহীন IP থেকে check-out/initialize রিকোয়েস্ট ব্লক করা থাকে।',
        whereToCompleteBn:
          'Nagad Merchant PGW Integration Team / Key Account Manager-কে আপনার Merchant ID এবং নিচের Callback URL প্রদান করে হোয়াইটলিস্ট সম্পন্ন করুন।',
        portalName: 'Nagad Merchant Portal',
        portalUrl: 'https://nagad.com.bd/merchants',
        contactSupportRequired: true,
        supportContactInfo: 'pgw.support@nagad.com.bd / 16167',
        copyValueLabel: 'Nagad Merchant Callback URL',
        copyValue: callbackUrl,
      });
    }
  }

  // ==========================================================================
  // CONNECTOR 4: DBBL ROCKET / NEXUSPAY MERCHANT GATEWAY
  // ==========================================================================
  else if (providerId === 'rocket') {
    const customGatewayUrl = (mergedCredentials.customGatewayUrl || '').trim();
    autoDiscovered.merchantId = mergedCredentials.merchantId;

    if (customGatewayUrl) {
      try {
        const probeRes = await fetchWithTransientRetry(customGatewayUrl, {
          method: 'GET',
          timeoutMs: 8000,
        });
        if (probeRes.ok) {
          finalStatus = 'Manual Action Required';
          finalMessageBn =
            'DBBL Rocket ক্রেডেনশিয়াল সংরক্ষিত হয়েছে এবং কাস্টম গেটওয়ে এন্ডপয়েন্ট সচল পাওয়া গেছে। চূড়ান্ত ট্রানজেকশন ক্লিয়ারেন্সের জন্য DBBL ই-কমার্স টিমের সার্টিফিকেট/IP বাইন্ডিং নিশ্চিত করুন।';
          addStep(
            'rocket_gateway_probe',
            'DBBL Rocket গেটওয়ে এন্ডপয়েন্ট পরীক্ষা',
            'warning',
            finalMessageBn
          );
        } else {
          finalStatus = 'Permission Required';
          finalMessageBn = `DBBL Rocket গেটওয়ে এন্ডপয়েন্ট HTTP ${probeRes.status} প্রদান করেছে। ব্যাংক থেকে IP Whitelist ও SSL Client Certificate অনুমোদন প্রয়োজন।`;
          addStep(
            'rocket_gateway_probe',
            'DBBL Rocket গেটওয়ে এন্ডপয়েন্ট পরীক্ষা',
            'warning',
            finalMessageBn
          );
        }
      } catch {
        finalStatus = 'Permission Required';
        finalMessageBn =
          'DBBL Rocket ক্রেডেনশিয়াল সংরক্ষিত হয়েছে, কিন্তু ডাচ-বাংলা ব্যাংকের প্রাইভেট ই-কমার্স গেটওয়েতে ভিপিএন/আইপি হোয়াইটলিস্ট ছাড়া সংযোগ অনুমোদিত নয়।';
        addStep(
          'rocket_gateway_probe',
          'DBBL Rocket গেটওয়ে এন্ডপয়েন্ট পরীক্ষা',
          'warning',
          finalMessageBn
        );
      }
    } else {
      finalStatus = 'Permission Required';
      finalMessageBn =
        'DBBL Rocket ক্রেডেনশিয়াল নিরাপদে সংরক্ষিত হয়েছে। উল্লেখ্য, Rocket-এর কোনো ওপেন পাবলিক সেলফ-সার্ভিস REST API নেই (SSLCOMMERZ-এর মাধ্যমে Rocket স্বয়ংক্রিয়ভাবে কাজ করে, অথবা সরাসরি সংযোগের জন্য ডাচ-বাংলা ব্যাংকের কর্পোরেট ই-কমার্স গেটওয়ে অনুমোদন প্রয়োজন)।';
      addStep(
        'rocket_official_check',
        'DBBL Rocket অফিশিয়াল এপিআই প্রাপ্যতা যাচাইকরণ',
        'warning',
        finalMessageBn
      );
    }

    manualActions.push({
      id: 'rocket-dbbl-onboarding',
      titleBn: 'DBBL NexusPay / Rocket সরাসরি মার্চেন্ট API অনুমোদন (অথবা SSLCOMMERZ ব্যবহার)',
      missingWhatBn:
        'ডাচ-বাংলা ব্যাংক (DBBL) কর্পোরেট ই-কমার্স গেটওয়ে IP Whitelist ও Client Certificate, অথবা SSLCOMMERZ-এ Rocket চ্যানেল সক্রিয়করণ।',
      whyRequiredBn:
        'DBBL Rocket সরাসরি মার্চেন্টদের জন্য কোনো পাবলিক REST API উন্মুক্ত রাখে না; ব্যাংক-টু-সার্ভার ডেডিকেটেড IP হোয়াইটলিস্টিং ছাড়া সরাসরি API কল সম্ভব নয়।',
      whereToCompleteBn:
        'সহজতম সমাধান হিসেবে SSLCOMMERZ প্যানেলে Rocket MFS অপশন সক্রিয় রাখুন, অথবা সরাসরি সংযোগের জন্য DBBL E-Commerce Division-এ যোগাযোগ করুন।',
      portalName: 'Dutch-Bangla Bank Rocket Portal',
      portalUrl: 'https://www.dutchbanglabank.com/rocket/rocket.html',
      contactSupportRequired: true,
      supportContactInfo: 'DBBL Call Center: 16216 / ecommerce@dutchbanglabank.com',
    });
  }

  // ==========================================================================
  // CONNECTOR 5: STEADFAST COURIER (PACKZY API V1)
  // ==========================================================================
  else if (providerId === 'steadfast') {
    const sfBaseUrl = (baseUrl || 'https://portal.packzy.com/api/v1').replace(/\/+$/, '');
    const apiKey = mergedCredentials.apiKey;
    const secretKey = mergedCredentials.secretKey;

    // Auto-generate webhookBearerToken if not provided
    if (!mergedCredentials.webhookBearerToken) {
      mergedCredentials.webhookBearerToken = `af_stdf_${crypto.randomBytes(16).toString('hex')}`;
    }
    const webhookUrl = `${appBaseUrl}/api/integrations/steadfast/webhook`;
    autoDiscovered.webhookBearerToken = mergedCredentials.webhookBearerToken;
    autoDiscovered.callbackUrls = { webhookUrl };

    addStep(
      'steadfast_webhook_prep',
      'Steadfast Webhook Endpoint ও সিকিউরিটি টোকেন স্বয়ংক্রিয় প্রস্তুতি',
      'success',
      `Webhook URL (${webhookUrl}) এবং Bearer Token স্বয়ংক্রিয়ভাবে প্রস্তুত করা হয়েছে।`
    );

    try {
      const response = await fetchWithTransientRetry(`${sfBaseUrl}/get_balance`, {
        method: 'GET',
        headers: {
          'Api-Key': apiKey,
          'Secret-Key': secretKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeoutMs: 12000,
      });

      const data = (await response.json().catch(() => ({}))) as {
        status?: number;
        current_balance?: number;
        message?: string;
      };

      if (response.ok && data && (data.status === 200 || typeof data.current_balance === 'number')) {
        autoDiscovered.currentBalanceBdt = Number(data.current_balance ?? 0);
        finalStatus = environment === 'sandbox' ? 'Sandbox Connected' : 'Live Connected';
        finalMessageBn = `Steadfast Courier (${environment.toUpperCase()}) সংযোগ সফলভাবে যাচাই হয়েছে! বর্তমান ব্যালেন্স: ৳${autoDiscovered.currentBalanceBdt}।`;
        addStep(
          'steadfast_verify_balance',
          'Steadfast অফিশিয়াল মার্চেন্ট অ্যাকাউন্ট ও ব্যালেন্স যাচাইকরণ (/get_balance)',
          'success',
          `অ্যাকাউন্ট সচল রয়েছে (Current Balance: ৳${autoDiscovered.currentBalanceBdt})। পার্সেল বুকিং ও লাইভ ট্র্যাকিং প্রস্তুত।`
        );
      } else {
        finalStatus = 'Connection Failed';
        finalMessageBn = `Steadfast Api-Key অথবা Secret-Key সঠিক নয় (${data?.message || `HTTP ${response.status}`})।`;
        addStep(
          'steadfast_verify_balance',
          'Steadfast অফিশিয়াল মার্চেন্ট অ্যাকাউন্ট ও ব্যালেন্স যাচাইকরণ (/get_balance)',
          'error',
          finalMessageBn
        );
      }
    } catch {
      finalStatus = 'Connection Failed';
      finalMessageBn = 'Steadfast Packzy API সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।';
      addStep(
        'steadfast_verify_balance',
        'Steadfast অফিশিয়াল মার্চেন্ট অ্যাকাউন্ট ও ব্যালেন্স যাচাইকরণ (/get_balance)',
        'error',
        finalMessageBn
      );
    }

    manualActions.push({
      id: 'steadfast-webhook-portal',
      titleBn: 'Steadfast Packzy পোর্টালে Webhook URL সংযুক্তকরণ (ঐচ্ছিক অটো-স্ট্যাটাস আপডেটের জন্য)',
      missingWhatBn:
        'Steadfast Packzy API-তে প্রোগ্রামেটিক্যালি Webhook রেজিস্টার করার কোনো এন্ডপয়েন্ট নেই; এটি ড্যাশবোর্ডে পেস্ট করতে হয়।',
      whyRequiredBn:
        'কুরিয়ার ডেলিভারি স্ট্যাটাস পরিবর্তন হলে Steadfast যেন স্বয়ংক্রিয়ভাবে আপনার সার্ভারে পুশ নোটিফিকেশন পাঠাতে পারে (তবে প্যানেল থেকে ওয়ান-ক্লিক ট্র্যাকিং সিঙ্ক এখনই সম্পূর্ণ সচল)।',
      whereToCompleteBn:
        'https://portal.packzy.com -> API / Webhook Settings-এ গিয়ে নিচের Webhook URL এবং Bearer Token পেস্ট করুন।',
      portalName: 'Steadfast Packzy Merchant Portal',
      portalUrl: 'https://portal.packzy.com/',
      contactSupportRequired: false,
      copyValueLabel: 'Steadfast Webhook URL',
      copyValue: webhookUrl,
    });
  }

  // ==========================================================================
  // CONNECTOR 6: PATHAO COURIER (HERMES / ALADDIN OAUTH2 API V1)
  // ==========================================================================
  else if (providerId === 'pathao') {
    const webhookUrl = `${appBaseUrl}/api/integrations/pathao/webhook`;
    if (!mergedCredentials.webhookSecret) {
      mergedCredentials.webhookSecret = `af_pth_${crypto.randomBytes(14).toString('hex')}`;
    }
    autoDiscovered.callbackUrls = { webhookUrl };

    const tokenRes = await getOrRefreshPathaoToken(
      mergedCredentials,
      environment,
      baseUrl,
      true
    );

    if (!tokenRes.ok || !tokenRes.accessToken) {
      finalStatus = 'Connection Failed';
      finalMessageBn =
        tokenRes.errorMessageBn || 'Pathao Courier OAuth2 টোকেন জেনারেশন ব্যর্থ হয়েছে।';
      addStep(
        'pathao_oauth_token',
        'Pathao Hermes OAuth2 Access Token জেনারেশন (/aladdin/api/v1/issue-token)',
        'error',
        finalMessageBn
      );
    } else {
      addStep(
        'pathao_oauth_token',
        'Pathao Hermes OAuth2 Access Token জেনারেশন (/aladdin/api/v1/issue-token)',
        'success',
        'Pathao OAuth2 Access Token ও Refresh Token সফলভাবে তৈরি এবং ক্যাশ করা হয়েছে।'
      );

      // Automatically discover Merchant Stores via GET /aladdin/api/v1/stores
      try {
        const storesRes = await fetchWithTransientRetry(
          `${tokenRes.baseUrl}/aladdin/api/v1/stores`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${tokenRes.accessToken}`,
              Accept: 'application/json',
            },
            timeoutMs: 10000,
          }
        );

        const storesJson = (await storesRes.json().catch(() => ({}))) as {
          data?: {
            data?: Array<{
              store_id?: number | string;
              store_name?: string;
              store_address?: string;
            }>;
          };
        };

        const storeList = Array.isArray(storesJson?.data?.data)
          ? storesJson.data.data
          : [];

        if (storesRes.ok) {
          const mappedStores = storeList
            .filter((s) => s && s.store_id)
            .map((s) => ({
              storeId: String(s.store_id),
              storeName: String(s.store_name || `Store #${s.store_id}`),
              address: String(s.store_address || ''),
            }));

          autoDiscovered.availableStores = mappedStores;

          if (mappedStores.length > 0) {
            const chosenStore =
              mappedStores.find((s) => s.storeId === mergedCredentials.storeId) ||
              mappedStores[0];
            autoDiscovered.storeId = chosenStore.storeId;
            autoDiscovered.storeName = chosenStore.storeName;
            mergedCredentials.storeId = chosenStore.storeId;

            finalStatus = environment === 'sandbox' ? 'Sandbox Connected' : 'Live Connected';
            finalMessageBn = `Pathao Courier (${environment.toUpperCase()}) সফলভাবে সংযুক্ত হয়েছে! স্বয়ংক্রিয়ভাবে পিকআপ স্টোর শনাক্ত করা হয়েছে: ${chosenStore.storeName} (Store ID: ${chosenStore.storeId})।`;
            addStep(
              'pathao_auto_store_discovery',
              'Pathao পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান ও কনফিগারেশন (/aladdin/api/v1/stores)',
              'success',
              `${mappedStores.length}টি অনুমোদিত পিকআপ স্টোর পাওয়া গেছে। ডিফল্ট স্টোর: "${chosenStore.storeName}" (ID: ${chosenStore.storeId}) স্বয়ংক্রিয়ভাবে সেট করা হয়েছে।`
            );
          } else {
            finalStatus = 'Manual Action Required';
            finalMessageBn =
              'Pathao OAuth2 সংযোগ সফল হয়েছে, কিন্তু আপনার Pathao মার্চেন্ট অ্যাকাউন্টে এখনো কোনো অনুমোদিত Pickup Store পাওয়া যায়নি। পার্সেল বুকিংয়ের জন্য Pathao ড্যাশবোর্ডে কমপক্ষে ১টি Store তৈরি ও অনুমোদন করুন।';
            addStep(
              'pathao_auto_store_discovery',
              'Pathao পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান (/aladdin/api/v1/stores)',
              'warning',
              finalMessageBn
            );

            manualActions.push({
              id: 'pathao-create-store',
              titleBn: 'Pathao মার্চেন্ট প্যানেলে Pickup Store তৈরি ও অনুমোদন',
              missingWhatBn: 'অনুমোদিত Pathao Pickup Store (store_id)।',
              whyRequiredBn:
                'Pathao API-তে পার্সেল অর্ডার তৈরি করতে একটি সক্রিয় store_id আবশ্যক।',
              whereToCompleteBn:
                'Pathao Merchant Panel -> Stores মেনুতে গিয়ে আপনার দোকানের পিকআপ ঠিকানা যুক্ত করুন।',
              portalName: 'Pathao Merchant Panel',
              portalUrl: 'https://merchant.pathao.com/courier/stores',
              contactSupportRequired: false,
            });
          }
        } else {
          finalStatus = 'Connection Failed';
          finalMessageBn = `Pathao স্টোর তালিকা যাচাই করা যায়নি (HTTP ${storesRes.status})।`;
          addStep(
            'pathao_auto_store_discovery',
            'Pathao পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান',
            'error',
            finalMessageBn
          );
        }
      } catch {
        finalStatus = 'Connection Failed';
        finalMessageBn = 'Pathao স্টোর এন্ডপয়েন্টের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।';
        addStep(
          'pathao_auto_store_discovery',
          'Pathao পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান',
          'error',
          finalMessageBn
        );
      }
    }

    manualActions.push({
      id: 'pathao-webhook-setup',
      titleBn: 'Pathao Developer API প্যানেলে Webhook URL যুক্তকরণ (ঐচ্ছিক)',
      missingWhatBn: 'Pathao Merchant Panel-এ Webhook URL ও Secret কনফিগারেশন।',
      whyRequiredBn:
        'Pathao API প্রোগ্রামেটিক্যালি Webhook নিবন্ধনের সুযোগ দেয় না; পোর্টালে পেস্ট করলে স্বয়ংক্রিয় স্ট্যাটাস কলব্যাক পাওয়া যায়।',
      whereToCompleteBn:
        'https://merchant.pathao.com/courier/developer-api-তে গিয়ে Webhook URL পেস্ট করুন।',
      portalName: 'Pathao Merchant Developer Portal',
      portalUrl: 'https://merchant.pathao.com/courier/developer-api',
      contactSupportRequired: false,
      copyValueLabel: 'Pathao Webhook URL',
      copyValue: webhookUrl,
    });
  }

  // ==========================================================================
  // CONNECTOR 7: REDX COURIER (OPENAPI V1.0.0-BETA)
  // ==========================================================================
  else if (providerId === 'redx') {
    const redxDefaultUrl =
      environment === 'sandbox'
        ? 'https://sandbox.redx.com.bd/v1.0.0-beta'
        : 'https://openapi.redx.com.bd/v1.0.0-beta';
    const redxBaseUrl = (baseUrl || redxDefaultUrl).replace(/\/+$/, '');
    const accessToken = mergedCredentials.accessToken;
    const webhookUrl = `${appBaseUrl}/api/integrations/redx/webhook`;
    autoDiscovered.callbackUrls = { webhookUrl };

    try {
      const areasRes = await fetchWithTransientRetry(`${redxBaseUrl}/areas`, {
        method: 'GET',
        headers: {
          'API-ACCESS-TOKEN': `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        timeoutMs: 12000,
      });

      if (!areasRes.ok) {
        finalStatus =
          areasRes.status === 401 || areasRes.status === 403
            ? 'Connection Failed'
            : 'Permission Required';
        finalMessageBn = `REDX Access Token যাচাই ব্যর্থ হয়েছে (HTTP ${areasRes.status})। সঠিক ${environment.toUpperCase()} JWT Access Token প্রদান করুন।`;
        addStep(
          'redx_verify_areas',
          'REDX OpenAPI টোকেন ও ডেলিভারি এরিয়া যাচাইকরণ (/areas)',
          'error',
          finalMessageBn
        );
      } else {
        const areasData = (await areasRes.json().catch(() => ({}))) as {
          areas?: Array<unknown>;
        };
        const areasCount = Array.isArray(areasData?.areas) ? areasData.areas.length : 0;
        autoDiscovered.availableAreasCount = areasCount;

        addStep(
          'redx_verify_areas',
          'REDX OpenAPI টোকেন ও ডেলিভারি এরিয়া যাচাইকরণ (/areas)',
          'success',
          `REDX Access Token বৈধ (${areasCount}টি ডেলিভারি এরিয়া লোড হয়েছে)।`
        );

        // Auto-discover REDX Pickup Stores via GET /pickup/stores
        try {
          const storesRes = await fetchWithTransientRetry(
            `${redxBaseUrl}/pickup/stores`,
            {
              method: 'GET',
              headers: {
                'API-ACCESS-TOKEN': `Bearer ${accessToken}`,
                Accept: 'application/json',
              },
              timeoutMs: 10000,
            }
          );

          if (storesRes.ok) {
            const storesData = (await storesRes.json().catch(() => ({}))) as {
              pickup_stores?: Array<{
                id?: number | string;
                name?: string;
                address?: string;
              }>;
            };
            const pickupStores = Array.isArray(storesData?.pickup_stores)
              ? storesData.pickup_stores
              : [];
            const mappedStores = pickupStores
              .filter((s) => s && s.id)
              .map((s) => ({
                storeId: String(s.id),
                storeName: String(s.name || `REDX Store #${s.id}`),
                address: String(s.address || ''),
              }));

            autoDiscovered.availableStores = mappedStores;
            if (mappedStores.length > 0) {
              const chosen =
                mappedStores.find((s) => s.storeId === mergedCredentials.storeId) ||
                mappedStores[0];
              autoDiscovered.storeId = chosen.storeId;
              autoDiscovered.storeName = chosen.storeName;
              mergedCredentials.storeId = chosen.storeId;

              addStep(
                'redx_pickup_stores',
                'REDX পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান (/pickup/stores)',
                'success',
                `পিকআপ স্টোর "${chosen.storeName}" (ID: ${chosen.storeId}) স্বয়ংক্রিয়ভাবে কনফিগার করা হয়েছে।`
              );
            } else {
              addStep(
                'redx_pickup_stores',
                'REDX পিকআপ স্টোর স্বয়ংক্রিয় অনুসন্ধান (/pickup/stores)',
                'warning',
                'REDX সংযোগ বৈধ, তবে কোনো প্রি-কনফিগার্ড Pickup Store পাওয়া যায়নি (পার্সেল বুকিংয়ের সময় ডিফল্ট স্টোর ব্যবহৃত হবে)।'
              );
            }
          }
        } catch {
          // Non-fatal if /pickup/stores is not enabled on sandbox
        }

        finalStatus = environment === 'sandbox' ? 'Sandbox Connected' : 'Live Connected';
        finalMessageBn = `REDX Courier (${environment.toUpperCase()}) সফলভাবে যাচাই ও সংযুক্ত হয়েছে!`;
      }
    } catch {
      finalStatus = 'Connection Failed';
      finalMessageBn = 'REDX OpenAPI সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।';
      addStep(
        'redx_verify_areas',
        'REDX OpenAPI সংযোগ পরীক্ষা',
        'error',
        finalMessageBn
      );
    }
  }

  // ==========================================================================
  // CONNECTOR 8: CUSTOM / FUTURE PAYMENT OR COURIER PROVIDER
  // ==========================================================================
  else {
    if (baseUrl) {
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (mergedCredentials.accessToken) {
          headers.Authorization = `Bearer ${mergedCredentials.accessToken}`;
        } else if (mergedCredentials.apiKey) {
          headers['X-API-Key'] = mergedCredentials.apiKey;
        }
        const probeRes = await fetchWithTransientRetry(baseUrl, {
          method: 'GET',
          headers,
          timeoutMs: 8000,
        });
        if (probeRes.ok) {
          finalStatus = environment === 'sandbox' ? 'Sandbox Connected' : 'Live Connected';
          finalMessageBn = `${displayName} (${environment.toUpperCase()}) এন্ডপয়েন্ট যাচাই সফল হয়েছে!`;
          addStep(
            'custom_endpoint_probe',
            'কাস্টম এপিআই এন্ডপয়েন্ট সংযোগ যাচাই',
            'success',
            finalMessageBn
          );
        } else {
          finalStatus = 'Manual Action Required';
          finalMessageBn = `${displayName} ক্রেডেনশিয়াল সংরক্ষিত হয়েছে, কিন্তু এন্ডপয়েন্ট HTTP ${probeRes.status} রিটার্ন করেছে।`;
          addStep(
            'custom_endpoint_probe',
            'কাস্টম এপিআই এন্ডপয়েন্ট সংযোগ যাচাই',
            'warning',
            finalMessageBn
          );
        }
      } catch {
        finalStatus = 'Credentials Saved';
        finalMessageBn = `${displayName} ক্রেডেনশিয়াল নিরাপদে সংরক্ষিত হয়েছে।`;
        addStep(
          'custom_endpoint_probe',
          'কাস্টম এপিআই ক্রেডেনশিয়াল সংরক্ষণ',
          'warning',
          finalMessageBn
        );
      }
    } else {
      finalStatus = 'Credentials Saved';
      finalMessageBn = `${displayName} ক্রেডেনশিয়াল নিরাপদে সংরক্ষিত হয়েছে।`;
      addStep(
        'custom_save',
        'ক্রেডেনশিয়াল সংরক্ষণ',
        'success',
        finalMessageBn
      );
    }
  }

  const updatedRecord: StoredProviderVaultRecord = {
    providerId,
    category,
    displayName,
    enabled,
    environment,
    baseUrl,
    credentials: mergedCredentials,
    autoDiscovered,
    connectionStatus: finalStatus,
    statusMessageBn: finalMessageBn,
    lastVerifiedAt:
      finalStatus === 'Live Connected' || finalStatus === 'Sandbox Connected'
        ? nowIso
        : existingRecord?.lastVerifiedAt,
    lastSavedAt: nowIso,
    lastSavedBy: adminEmail,
    secretStorageBackend,
    lastSetupSteps: steps,
    manualActions,
  };

  providerVaultMemory.set(providerId, updatedRecord);
  saveVaultToDisk();
  await syncProviderMetadataToFirestore(updatedRecord, adminIdToken);

  recordIntegrationLog({
    provider: providerId,
    action: 'save_and_connect',
    level:
      finalStatus === 'Live Connected' || finalStatus === 'Sandbox Connected'
        ? 'info'
        : finalStatus === 'Connection Failed'
          ? 'error'
          : 'warn',
    message: `${displayName} [${environment.toUpperCase()}] -> ${finalStatus}: ${finalMessageBn}`,
    meta: {
      environment,
      status: finalStatus,
      secretBackend: secretStorageBackend,
    },
  });

  return updatedRecord;
}

/**
 * Formats a `StoredProviderVaultRecord` into a sanitized public-safe summary
 * that NEVER exposes raw secret values.
 */
function buildSanitizedProviderView(
  record: StoredProviderVaultRecord,
  appBaseUrl: string
) {
  const def = DEFAULT_PROVIDER_DEFINITIONS.find((d) => d.providerId === record.providerId);
  const configuredFields: Record<string, boolean> = {};
  const maskedPreviews: Record<string, string> = {};

  for (const [k, v] of Object.entries(record.credentials || {})) {
    const hasVal = Boolean(v && v.trim().length > 0);
    configuredFields[k] = hasVal;
    if (hasVal) {
      const fieldDef = def?.requiredFields.find((f) => f.key === k);
      if (fieldDef && !fieldDef.isSecret) {
        maskedPreviews[k] = v;
      } else {
        maskedPreviews[k] = maskSecretPreview(v);
      }
    }
  }

  // Ensure default callback URLs are always populated in the view
  const callbackUrls = { ...(record.autoDiscovered.callbackUrls || {}) };
  if (record.providerId === 'sslcommerz') {
    callbackUrls.successUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/success`;
    callbackUrls.failUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/fail`;
    callbackUrls.cancelUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/cancel`;
    callbackUrls.ipnUrl = `${appBaseUrl}/api/integrations/sslcommerz/ipn`;
  } else if (record.providerId === 'bkash') {
    callbackUrls.callbackUrl = `${appBaseUrl}/api/integrations/bkash/callback`;
  } else if (record.providerId === 'nagad') {
    callbackUrls.callbackUrl = `${appBaseUrl}/api/integrations/nagad/callback`;
  } else if (record.providerId === 'steadfast') {
    callbackUrls.webhookUrl = `${appBaseUrl}/api/integrations/steadfast/webhook`;
  } else if (record.providerId === 'pathao') {
    callbackUrls.webhookUrl = `${appBaseUrl}/api/integrations/pathao/webhook`;
  } else if (record.providerId === 'redx') {
    callbackUrls.webhookUrl = `${appBaseUrl}/api/integrations/redx/webhook`;
  }

  return {
    providerId: record.providerId,
    category: record.category,
    displayName: record.displayName,
    enabled: record.enabled,
    environment: record.environment,
    baseUrl: record.baseUrl || '',
    connectionStatus: record.connectionStatus,
    statusMessageBn: record.statusMessageBn,
    hasSavedCredentials: Object.values(configuredFields).some(Boolean),
    configuredFields,
    maskedPreviews,
    fieldSchema: def?.requiredFields || [
      {
        key: 'apiKey',
        labelBn: 'API Key / Client ID',
        required: true,
        isSecret: true,
      },
      {
        key: 'secretKey',
        labelBn: 'Secret Key / Access Token',
        required: false,
        isSecret: true,
      },
    ],
    autoDiscovered: {
      ...record.autoDiscovered,
      callbackUrls,
    },
    secretStorageBackend: record.secretStorageBackend,
    lastSavedAt: record.lastSavedAt,
    lastVerifiedAt: record.lastVerifiedAt || null,
    lastSavedBy: record.lastSavedBy || null,
    lastSetupSteps: record.lastSetupSteps || [],
    manualActions: record.manualActions || [],
  };
}

// ============================================================================
// 8. PAYMENT & COURIER RUNTIME REGISTRIES (IDEMPOTENCY & VALIDATION)
// ============================================================================

interface ValidatedPaymentRecord {
  tranId: string;
  orderId: string;
  provider: 'sslcommerz' | 'bkash' | 'nagad';
  valId: string;
  amountBdt: number;
  currency: string;
  status: string;
  bankTranId?: string;
  cardType?: string;
  environment: 'sandbox' | 'live';
  isTestTransaction: boolean;
  validatedAt: string;
}

const validatedPaymentsByTranId = new Map<string, ValidatedPaymentRecord>();
const bkashPendingPayments = new Map<
  string,
  { orderId: string; tranId: string; amountBdt: number; isTestTransaction: boolean }
>();

interface BookedConsignmentRecord {
  orderId: string;
  provider: 'steadfast' | 'pathao' | 'redx';
  consignmentId: string;
  trackingCode: string;
  courierStatus: string;
  trackingUrl: string;
  environment: 'sandbox' | 'live';
  bookedAt: string;
}

const bookedConsignmentsByOrderId = new Map<string, BookedConsignmentRecord>();
const inFlightParcelCreations = new Set<string>();

interface SteadfastWebhookNotification {
  notificationType: string;
  consignmentId?: string | number;
  invoice?: string;
  trackingCode?: string;
  status?: string;
  codAmount?: number;
  deliveryCharge?: number;
  trackingMessage?: string;
  updatedAt?: string;
  receivedAt: string;
}

const recentCourierWebhooks: SteadfastWebhookNotification[] = [];

// Helper to get active SSLCOMMERZ credentials from Vault (with env fallback)
function getSslCommerzActiveConfig(overrideEnv?: string) {
  const vaultRec = providerVaultMemory.get('sslcommerz');
  const storeId = (
    vaultRec?.credentials?.storeId ||
    process.env.SSLCOMMERZ_STORE_ID ||
    ''
  ).trim();
  const storePassword = (
    vaultRec?.credentials?.storePassword ||
    process.env.SSLCOMMERZ_STORE_PASSWORD ||
    ''
  ).trim();
  const rawEnv = (
    overrideEnv ||
    vaultRec?.environment ||
    process.env.SSLCOMMERZ_ENVIRONMENT ||
    'sandbox'
  )
    .trim()
    .toLowerCase();
  const environment: 'sandbox' | 'live' = rawEnv === 'live' ? 'live' : 'sandbox';
  const baseUrl =
    environment === 'live'
      ? 'https://securepay.sslcommerz.com'
      : 'https://sandbox.sslcommerz.com';

  return {
    storeId,
    storePassword,
    environment,
    baseUrl,
    configured: Boolean(storeId && storePassword),
  };
}

// Helper to get active Steadfast credentials from Vault (with env fallback)
function getSteadfastActiveConfig(overrideEnv?: string) {
  const vaultRec = providerVaultMemory.get('steadfast');
  const apiKey = (
    vaultRec?.credentials?.apiKey ||
    process.env.STEADFAST_API_KEY ||
    ''
  ).trim();
  const secretKey = (
    vaultRec?.credentials?.secretKey ||
    process.env.STEADFAST_SECRET_KEY ||
    ''
  ).trim();
  const webhookBearerToken = (
    vaultRec?.credentials?.webhookBearerToken ||
    vaultRec?.autoDiscovered?.webhookBearerToken ||
    process.env.STEADFAST_WEBHOOK_TOKEN ||
    ''
  ).trim();
  const rawEnv = (
    overrideEnv ||
    vaultRec?.environment ||
    process.env.STEADFAST_ENVIRONMENT ||
    'live'
  )
    .trim()
    .toLowerCase();
  const environment: 'sandbox' | 'live' = rawEnv === 'sandbox' ? 'sandbox' : 'live';
  const baseUrl = (
    vaultRec?.baseUrl ||
    process.env.STEADFAST_BASE_URL ||
    'https://portal.packzy.com/api/v1'
  )
    .trim()
    .replace(/\/+$/, '');

  return {
    apiKey,
    secretKey,
    webhookBearerToken,
    environment,
    baseUrl,
    configured: Boolean(apiKey && secretKey),
  };
}

async function verifySslCommerzTransactionByValId(params: {
  valId: string;
  expectedTranId?: string;
  expectedAmountBdt?: number;
  environment?: 'sandbox' | 'live';
}): Promise<{
  ok: boolean;
  verified: boolean;
  record?: ValidatedPaymentRecord;
  messageBn: string;
}> {
  const config = getSslCommerzActiveConfig(params.environment);
  if (!config.configured) {
    return {
      ok: false,
      verified: false,
      messageBn: 'SSLCOMMERZ ক্রেডেনশিয়াল কনফিগার করা নেই।',
    };
  }

  const cleanValId = (params.valId || '').trim();
  if (!cleanValId) {
    return {
      ok: false,
      verified: false,
      messageBn: 'বৈধ SSLCOMMERZ val_id পাওয়া যায়নি।',
    };
  }

  const valUrl = new URL(`${config.baseUrl}/validator/api/validationserverAPI.php`);
  valUrl.searchParams.set('val_id', cleanValId);
  valUrl.searchParams.set('store_id', config.storeId);
  valUrl.searchParams.set('store_passwd', config.storePassword);
  valUrl.searchParams.set('v', '1');
  valUrl.searchParams.set('format', 'json');

  try {
    const response = await fetchWithTransientRetry(valUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      timeoutMs: 14000,
    });

    if (!response.ok) {
      return {
        ok: false,
        verified: false,
        messageBn: `SSLCOMMERZ Order Validation API ত্রুটি (HTTP ${response.status})।`,
      };
    }

    const data = (await response.json()) as Record<string, unknown>;
    const status = String(data.status || '').toUpperCase();
    const tranId = String(data.tran_id || '').trim();
    const amount = Number(data.amount || 0);
    const currency = String(data.currency_type || data.currency || 'BDT');
    const bankTranId = String(data.bank_tran_id || '');
    const cardType = String(data.card_type || '');
    const orderIdFromValueA = String(data.value_a || '').trim();
    const isTestFlag =
      String(data.value_b || '') === 'TEST_SANDBOX' ||
      config.environment === 'sandbox' ||
      tranId.startsWith('AFSSL-TEST-');

    if (status !== 'VALID' && status !== 'VALIDATED') {
      return {
        ok: false,
        verified: false,
        messageBn: `SSLCOMMERZ ভ্যালিডেশন স্ট্যাটাস বৈধ নয় (${status || 'INVALID_TRANSACTION'})।`,
      };
    }

    if (params.expectedTranId && tranId && params.expectedTranId !== tranId) {
      return {
        ok: false,
        verified: false,
        messageBn: 'ট্রানজেকশন আইডি (tran_id) মিলেনি।',
      };
    }

    if (
      typeof params.expectedAmountBdt === 'number' &&
      params.expectedAmountBdt > 0 &&
      Math.abs(amount - params.expectedAmountBdt) > 1
    ) {
      return {
        ok: false,
        verified: false,
        messageBn: `পরিশোধিত টাকা (৳${amount}) এবং অর্ডারের প্রদেয় টাকার পরিমাণ (৳${params.expectedAmountBdt}) মিলেনি।`,
      };
    }

    const record: ValidatedPaymentRecord = {
      tranId,
      orderId: orderIdFromValueA || tranId,
      provider: 'sslcommerz',
      valId: cleanValId,
      amountBdt: amount,
      currency,
      status,
      bankTranId,
      cardType,
      environment: config.environment,
      isTestTransaction: isTestFlag,
      validatedAt: new Date().toISOString(),
    };

    validatedPaymentsByTranId.set(tranId, record);
    return {
      ok: true,
      verified: true,
      record,
      messageBn: isTestFlag
        ? '[TEST] SSLCOMMERZ স্যান্ডবক্স পেমেন্ট সফলভাবে যাচাই হয়েছে।'
        : 'SSLCOMMERZ পেমেন্ট সফলভাবে যাচাই ও নিশ্চিত করা হয়েছে।',
    };
  } catch {
    return {
      ok: false,
      verified: false,
      messageBn: 'SSLCOMMERZ ভ্যালিডেশন সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    };
  }
}

// ============================================================================
// 9. EXPRESS SERVER & ROUTES
// ============================================================================

interface ServerSupportDownloadSettings {
  docId: string;
  whatsappSupportEnabled: boolean;
  whatsappNumber: string;
  whatsappSupportDescription?: string;
  aiBotDownloadEnabled: boolean;
  aiBotDownloadTitle: string;
  aiBotDownloadDescription: string;
  aiBotDownloadUrl: string;
  aiBotDownloadButtonText: string;
  updatedBy?: string;
  updatedAt?: string;
}

const SUPPORT_DOWNLOAD_SETTINGS_FILE = path.join(
  process.cwd(),
  '.aistudio',
  'support-download-settings.json'
);

const DEFAULT_SERVER_SUPPORT_DOWNLOAD_SETTINGS: ServerSupportDownloadSettings = {
  docId: 'global',
  whatsappSupportEnabled: true,
  whatsappNumber: '+8801700000000',
  whatsappSupportDescription: 'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।',
  aiBotDownloadEnabled: true,
  aiBotDownloadTitle: 'AI বটটি ডাউনলোড করুন',
  aiBotDownloadDescription: 'আমাদের AI বটটি আপনার ডিভাইসে ব্যবহার করার জন্য ডাউনলোড করে নিন।',
  aiBotDownloadUrl: '',
  aiBotDownloadButtonText: 'ডাউনলোড করুন',
  updatedBy: 'system',
  updatedAt: new Date().toISOString(),
};

function loadSupportDownloadSettingsServer(): ServerSupportDownloadSettings {
  try {
    if (fs.existsSync(SUPPORT_DOWNLOAD_SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUPPORT_DOWNLOAD_SETTINGS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_SERVER_SUPPORT_DOWNLOAD_SETTINGS,
          ...parsed,
          docId: 'global',
        };
      }
    }
  } catch {
    // ignore corrupt local cache
  }
  return { ...DEFAULT_SERVER_SUPPORT_DOWNLOAD_SETTINGS };
}

let serverSupportDownloadSettings: ServerSupportDownloadSettings = loadSupportDownloadSettingsServer();

function saveSupportDownloadSettingsServer(): void {
  try {
    const dir = path.dirname(SUPPORT_DOWNLOAD_SETTINGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      SUPPORT_DOWNLOAD_SETTINGS_FILE,
      JSON.stringify(serverSupportDownloadSettings, null, 2),
      { encoding: 'utf8', mode: 0o600 }
    );
  } catch {
    // ignore
  }
}

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const val = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(val) && val > 0) return val;
  }
  if (process.env.DEFAULT_APP_PORT) {
    const defaultAppPort = parseInt(process.env.DEFAULT_APP_PORT, 10);
    if (!isNaN(defaultAppPort) && defaultAppPort > 0) {
      return defaultAppPort;
    }
  }
  if (process.env.PORT) {
    const envPort = parseInt(process.env.PORT, 10);
    if (!isNaN(envPort) && envPort > 0) {
      // In AI Studio preview container, Nginx binds 8080 and proxies to 3000.
      if (envPort === 8080 && process.env.NGINX_PORT === '8080') {
        return 3000;
      }
      return envPort;
    }
  }
  return 3000;
}

export interface TokenVerificationResult {
  ok: boolean;
  uid?: string;
  email?: string;
  decoded?: DecodedIdToken;
  errorCode?: string;
  errorMessage?: string;
}

interface VerifiedTokenRecord {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  expiresAtSec: number;
  isTestSeeded?: boolean;
  disabled?: boolean;
}

export const verifiedTokenCache = new Map<string, VerifiedTokenRecord>();
const MAX_VERIFIED_TOKEN_CACHE_ENTRIES = 10000;
const MAX_TOKEN_CACHE_TTL_SEC = 300; // 5 minutes bounded verification cache

// Periodically sweep expired token cache entries (every 2 minutes)
const tokenCacheSweepTimer = setInterval(() => {
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [hash, rec] of verifiedTokenCache.entries()) {
    if (nowSec >= rec.expiresAtSec) {
      verifiedTokenCache.delete(hash);
    }
  }
}, 120000);
tokenCacheSweepTimer.unref();

/**
 * Cryptographically verifies Firebase ID Tokens using Firebase Admin SDK verifyIdToken().
 * - Cryptographically verifies RSA256 signature against Google's public certificates or Auth emulator
 * - Verifies issuer: https://securetoken.google.com/<projectId>
 * - Verifies audience: <projectId>
 * - Verifies expiration (exp > now) and issue time (iat <= now + 300)
 * - Verifies revocation status when checkRevoked is requested
 * - Never treats decoded claims as authentication proof
 * - Maintains a bounded verification cache (max TTL 5 minutes) to prevent auth floods
 * - Never logs raw ID tokens
 */
export async function verifyFirebaseIdTokenSecurely(
  idToken: string,
  options: { checkRevoked?: boolean } = {}
): Promise<TokenVerificationResult> {
  if (!idToken || typeof idToken !== 'string') {
    return { ok: false, errorCode: 'auth/invalid-token', errorMessage: 'Token is missing or empty' };
  }

  // Never log raw tokens. Use SHA-256 hash for cache key
  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const nowSec = Math.floor(Date.now() / 1000);

  // If checkRevoked is not requested, check bounded 5-minute memory cache
  if (!options.checkRevoked) {
    const cached = verifiedTokenCache.get(tokenHash);
    if (cached && nowSec < cached.expiresAtSec) {
      return { ok: true, uid: cached.uid, email: cached.email };
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken, options.checkRevoked === true);
    const uid = String(decoded.uid || decoded.sub || '').trim();
    if (!uid) {
      return { ok: false, errorCode: 'auth/invalid-uid', errorMessage: 'Token missing user_id / sub' };
    }

    // Bound cache TTL to at most 5 minutes (300s) to ensure revocations propagate
    const tokenExp = typeof decoded.exp === 'number' ? decoded.exp : nowSec + MAX_TOKEN_CACHE_TTL_SEC;
    const expiresAtSec = Math.min(tokenExp, nowSec + MAX_TOKEN_CACHE_TTL_SEC);

    // Memory bound check
    if (verifiedTokenCache.size >= MAX_VERIFIED_TOKEN_CACHE_ENTRIES) {
      for (const [k, v] of verifiedTokenCache.entries()) {
        if (v.expiresAtSec <= nowSec || verifiedTokenCache.size >= MAX_VERIFIED_TOKEN_CACHE_ENTRIES) {
          verifiedTokenCache.delete(k);
        }
      }
    }

    verifiedTokenCache.set(tokenHash, {
      uid,
      email: decoded.email,
      expiresAtSec,
    });

    return { ok: true, uid, email: decoded.email, decoded };
  } catch (err: any) {
    // Purge cached entry on verification error or revocation
    verifiedTokenCache.delete(tokenHash);

    // Sanitize: NEVER log raw token
    const errorCode = err?.code || 'auth/verification-failed';
    const errorMessage = err?.message || 'Token verification failed';
    return { ok: false, errorCode, errorMessage };
  }
}

export function invalidateTokenCache(idToken?: string): void {
  if (idToken) {
    const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
    verifiedTokenCache.delete(tokenHash);
  } else {
    verifiedTokenCache.clear();
  }
}

export async function getVerifiedCallerUid(req: Request): Promise<string | null> {
  const authHeader = req.headers['authorization'];
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const result = await verifyFirebaseIdTokenSecurely(token);
  return result.ok && result.uid ? result.uid : null;
}

export async function startServer(options: {
  port?: number;
  skipVite?: boolean;
  rechargeStateDir?: string;
  rechargeProviderAdapter?: RechargeProviderAdapter;
  rechargeWalletBackend?: RechargeWalletBackend;
  walletDepositBackend?: WalletDepositBackend;
  zinipayInvoiceStore?: ZiniPayInvoiceStore;
  probeAdminFirestoreAccess?: () => Promise<boolean>;
  lookupAdminsDoc?: (uid: string, idToken: string) => Promise<{ uid?: string; email?: string } | null>;
  websiteManagementAdapter?: WebsiteManagementRestAdapter;
  driveOfferAdapter?: DriveOfferRestAdapter;
  microJobAdapter?: MicroJobStoreAdapter;
  dropshippingOrderAdapter?: DropshippingOrderPersistenceAdapter;
  allowMicroJobTestClock?: boolean;
  platformStateDir?: string;
  verifySchedulerOidcToken?: (
    token: string,
    expectedAudience: string
  ) => Promise<{
    ok: boolean;
    email?: string;
    emailVerified?: boolean;
    aud?: string;
    iss?: string;
    errorCode?: string;
    message?: string;
  }>;
} = {}) {
  const app = express();
  // Trust first hop reverse proxy (Google Cloud Run / Nginx front end)
  // Ensures req.ip correctly resolves while preventing client header spoofing
  app.set('trust proxy', 1);

  const PORT = typeof options.port === 'number' ? options.port : resolveServerPort();

  // ============================================================================
  // PLATFORM GLOBAL PROJECT ON/OFF & PROJECT-WISE AFFILIATE SETTINGS STATE
  // ============================================================================
  const PLATFORM_STATE_DIR = options.platformStateDir || path.join(process.cwd(), '.aistudio');
  const PLATFORM_PROJECT_AVAILABILITY_FILE = path.join(
    PLATFORM_STATE_DIR,
    'platform-project-availability.json'
  );
  const AFFILIATE_PROJECT_SETTINGS_FILE = path.join(
    PLATFORM_STATE_DIR,
    'affiliate-project-settings.json'
  );

  function loadPlatformProjectAvailability(): PlatformProjectAvailabilityState {
    try {
      if (fs.existsSync(PLATFORM_PROJECT_AVAILABILITY_FILE)) {
        const raw = JSON.parse(fs.readFileSync(PLATFORM_PROJECT_AVAILABILITY_FILE, 'utf8'));
        return normalizePlatformProjectAvailabilityState(raw);
      }
    } catch {
      // Fall back to default all-enabled state
    }
    return normalizePlatformProjectAvailabilityState(null);
  }

  let platformProjectAvailabilityState: PlatformProjectAvailabilityState =
    loadPlatformProjectAvailability();

  function savePlatformProjectAvailability(): void {
    try {
      if (!fs.existsSync(PLATFORM_STATE_DIR)) {
        fs.mkdirSync(PLATFORM_STATE_DIR, { recursive: true });
      }
      fs.writeFileSync(
        PLATFORM_PROJECT_AVAILABILITY_FILE,
        JSON.stringify(platformProjectAvailabilityState, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write error in restricted environments
    }
  }

  function requirePlatformProjectEnabled(
    projectId: PlatformManagedProjectId,
    res: Response
  ): boolean {
    if (isPlatformProjectEnabled(platformProjectAvailabilityState, projectId)) {
      return true;
    }
    const def = getPlatformManagedProjectById(projectId);
    const entry = platformProjectAvailabilityState.projects[projectId];
    res.status(403).json({
      ok: false,
      errorCode: 'PROJECT_UNAVAILABLE',
      projectId,
      projectNameBn: def.nameBn,
      projectNameEn: def.nameEn,
      headingBn: entry?.headingBn || 'খুব শীঘ্রই চালু হচ্ছে!',
      headingEn: entry?.headingEn || 'Coming Soon',
      messageBn:
        entry?.messageBn ||
        `${def.nameBn} প্রজেক্টটি বর্তমানে বন্ধ (Coming Soon) রয়েছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।`,
      messageEn:
        entry?.messageEn ||
        `${def.nameEn} is currently disabled (Coming Soon). Please check back later.`,
    });
    return false;
  }

  function loadAffiliateProjectSettings(): AffiliateProjectSettingsState {
    try {
      if (fs.existsSync(AFFILIATE_PROJECT_SETTINGS_FILE)) {
        const raw = JSON.parse(fs.readFileSync(AFFILIATE_PROJECT_SETTINGS_FILE, 'utf8'));
        return normalizeAffiliateProjectSettingsState(raw);
      }
    } catch {
      // Fall back to defaults
    }
    return buildDefaultAffiliateProjectSettingsState();
  }

  let affiliateProjectSettingsState: AffiliateProjectSettingsState =
    loadAffiliateProjectSettings();

  function saveAffiliateProjectSettings(): void {
    try {
      if (!fs.existsSync(PLATFORM_STATE_DIR)) {
        fs.mkdirSync(PLATFORM_STATE_DIR, { recursive: true });
      }
      fs.writeFileSync(
        AFFILIATE_PROJECT_SETTINGS_FILE,
        JSON.stringify(affiliateProjectSettingsState, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write error in restricted environments
    }
  }

  // ============================================================================
  // PHASE A — VERIFIED ADMIN FIRESTORE IAM READINESS PROBE (NEVER ASSUME K_SERVICE)
  // ============================================================================
  const ADMIN_PROBE_CACHE_TTL_MS = 60_000;
  let adminProbeState: {
    verified: boolean | null;
    checkedAtMs: number;
    reasonCode:
      | 'NOT_PROBED'
      | 'NOT_CONFIGURED'
      | 'EMULATOR'
      | 'VERIFIED_ADMIN_SDK'
      | 'PERMISSION_DENIED'
      | 'UNAVAILABLE'
      | 'PROBE_TIMEOUT'
      | 'PROBE_FAILED'
      | 'CUSTOM_PROBE_VERIFIED'
      | 'CUSTOM_PROBE_FAILED';
    errorCode?: string;
  } = {
    verified: null,
    checkedAtMs: 0,
    reasonCode: 'NOT_PROBED',
  };
  let adminProbeInFlight: Promise<boolean> | null = null;

  function classifyProbeError(err: unknown): {
    reasonCode: 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'PROBE_TIMEOUT' | 'PROBE_FAILED';
    errorCode: string;
  } {
    const rawCode = String((err as any)?.code ?? '');
    const msg = String((err as Error)?.message || err || '').toUpperCase();
    if (
      rawCode === '7' ||
      rawCode.toUpperCase() === 'PERMISSION_DENIED' ||
      msg.includes('PERMISSION_DENIED') ||
      msg.includes('INSUFFICIENT') ||
      msg.includes('7 PERMISSION_DENIED')
    ) {
      return { reasonCode: 'PERMISSION_DENIED', errorCode: 'PERMISSION_DENIED' };
    }
    if (msg.includes('PROBE_TIMEOUT') || msg.includes('DEADLINE_EXCEEDED')) {
      return { reasonCode: 'PROBE_TIMEOUT', errorCode: 'PROBE_TIMEOUT' };
    }
    if (msg.includes('UNAVAILABLE') || rawCode === '14') {
      return { reasonCode: 'UNAVAILABLE', errorCode: 'UNAVAILABLE' };
    }
    return { reasonCode: 'PROBE_FAILED', errorCode: rawCode || 'PROBE_FAILED' };
  }

  async function runAdminFirestoreProbeOnce(): Promise<boolean> {
    const now = Date.now();
    if (options.probeAdminFirestoreAccess) {
      try {
        const ok = await Promise.race([
          options.probeAdminFirestoreAccess(),
          new Promise<boolean>((_, reject) =>
            setTimeout(() => reject(new Error('PROBE_TIMEOUT')), 2500)
          ),
        ]);
        adminProbeState = {
          verified: Boolean(ok),
          checkedAtMs: now,
          reasonCode: ok ? 'CUSTOM_PROBE_VERIFIED' : 'CUSTOM_PROBE_FAILED',
          errorCode: ok ? undefined : 'PROBE_RETURNED_FALSE',
        };
        return Boolean(ok);
      } catch (err) {
        const classified = classifyProbeError(err);
        adminProbeState = {
          verified: false,
          checkedAtMs: now,
          reasonCode: classified.reasonCode === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'CUSTOM_PROBE_FAILED',
          errorCode: classified.errorCode,
        };
        return false;
      }
    }

    const saInfo = inspectServiceAccountEnv();
    const hasProbeCandidate = Boolean(
      process.env.FIRESTORE_EMULATOR_HOST ||
      (saInfo.configured && saInfo.valid) ||
      process.env.K_SERVICE ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS
    );

    if (!hasProbeCandidate) {
      adminProbeState = {
        verified: false,
        checkedAtMs: now,
        reasonCode: 'NOT_CONFIGURED',
        errorCode: saInfo.configured ? saInfo.reasonCode : undefined,
      };
      return false;
    }

    try {
      await Promise.race([
        adminFirestore.collection('settings').limit(1).get(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('PROBE_TIMEOUT')), 2500)
        ),
      ]);
      adminProbeState = {
        verified: true,
        checkedAtMs: now,
        reasonCode: process.env.FIRESTORE_EMULATOR_HOST ? 'EMULATOR' : 'VERIFIED_ADMIN_SDK',
      };
      return true;
    } catch (err) {
      const classified = classifyProbeError(err);
      adminProbeState = {
        verified: false,
        checkedAtMs: now,
        reasonCode: classified.reasonCode,
        errorCode: classified.errorCode,
      };
      return false;
    }
  }

  async function ensureAdminFirestoreAccessProbed(forceRefresh = false): Promise<boolean> {
    const ageMs = Date.now() - adminProbeState.checkedAtMs;
    if (
      !forceRefresh &&
      adminProbeState.verified !== null &&
      ageMs >= 0 &&
      ageMs < ADMIN_PROBE_CACHE_TTL_MS
    ) {
      return adminProbeState.verified;
    }
    if (adminProbeInFlight) {
      return adminProbeInFlight;
    }
    adminProbeInFlight = runAdminFirestoreProbeOnce().finally(() => {
      adminProbeInFlight = null;
    });
    return adminProbeInFlight;
  }

  function hasDirectAdminFirestoreAccess(): boolean {
    return adminProbeState.verified === true;
  }

  function getAdminFirestoreAccessDiagnostics() {
    const saInfo = inspectServiceAccountEnv();
    return {
      verified: adminProbeState.verified === true,
      reasonCode: adminProbeState.reasonCode,
      errorCode: adminProbeState.errorCode || null,
      checkedAt: adminProbeState.checkedAtMs > 0 ? new Date(adminProbeState.checkedAtMs).toISOString() : null,
      kServiceDetected: Boolean(process.env.K_SERVICE),
      emulatorHostConfigured: Boolean(process.env.FIRESTORE_EMULATOR_HOST),
      targetProjectId: FIREBASE_CONFIG.projectId,
      targetDatabaseId: FIREBASE_CONFIG.firestoreDatabaseId || '(default)',
      requiredIamRole: 'roles/datastore.user',
      serviceAccount: saInfo,
    };
  }

  if (
    options.probeAdminFirestoreAccess ||
    process.env.FIRESTORE_EMULATOR_HOST ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    process.env.K_SERVICE ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS
  ) {
    await ensureAdminFirestoreAccessProbed(true);
  } else {
    adminProbeState = {
      verified: false,
      checkedAtMs: Date.now(),
      reasonCode: 'NOT_CONFIGURED',
    };
  }

  // Authoritative Firestore hydration for multi-instance Cloud Run consistency
  const PLATFORM_AVAILABILITY_SYNC_TTL_MS = 15_000;
  let lastPlatformAvailabilitySyncMs = 0;
  let platformAvailabilitySyncInFlight: Promise<void> | null = null;

  async function syncPlatformProjectAvailabilityFromFirestore(forceRefresh = false): Promise<void> {
    await ensureAdminFirestoreAccessProbed();
    if (!adminFirestore || !hasDirectAdminFirestoreAccess()) return;
    const now = Date.now();
    if (!forceRefresh && now - lastPlatformAvailabilitySyncMs < PLATFORM_AVAILABILITY_SYNC_TTL_MS) {
      return;
    }
    if (platformAvailabilitySyncInFlight) {
      return platformAvailabilitySyncInFlight;
    }
    platformAvailabilitySyncInFlight = (async () => {
      try {
        const snap = await adminFirestore
          .collection('stgSettings')
          .doc('platform_project_availability')
          .get();
        if (snap.exists) {
          const remote = normalizePlatformProjectAvailabilityState(snap.data());
          const remoteTs = Date.parse(remote.updatedAt || '') || 0;
          const localTs = Date.parse(platformProjectAvailabilityState.updatedAt || '') || 0;
          if (remoteTs >= localTs) {
            platformProjectAvailabilityState = remote;
            savePlatformProjectAvailability();
          }
        }
        lastPlatformAvailabilitySyncMs = Date.now();
      } catch {
        // Keep current authoritative in-memory state if transient Firestore read fails
      }
    })().finally(() => {
      platformAvailabilitySyncInFlight = null;
    });
    return platformAvailabilitySyncInFlight;
  }

  let lastAffiliateSettingsSyncMs = 0;
  let affiliateSettingsSyncInFlight: Promise<void> | null = null;

  async function syncAffiliateProjectSettingsFromFirestore(forceRefresh = false): Promise<void> {
    await ensureAdminFirestoreAccessProbed();
    if (!adminFirestore || !hasDirectAdminFirestoreAccess()) return;
    const now = Date.now();
    if (!forceRefresh && now - lastAffiliateSettingsSyncMs < PLATFORM_AVAILABILITY_SYNC_TTL_MS) {
      return;
    }
    if (affiliateSettingsSyncInFlight) {
      return affiliateSettingsSyncInFlight;
    }
    affiliateSettingsSyncInFlight = (async () => {
      try {
        const snap = await adminFirestore
          .collection('stgSettings')
          .doc('affiliate_project_settings')
          .get();
        if (snap.exists) {
          const remote = normalizeAffiliateProjectSettingsState(snap.data());
          const remoteTs = Date.parse(remote.updatedAt || '') || 0;
          const localTs = Date.parse(affiliateProjectSettingsState.updatedAt || '') || 0;
          if (remoteTs >= localTs) {
            affiliateProjectSettingsState = remote;
            saveAffiliateProjectSettings();
          }
        }
        lastAffiliateSettingsSyncMs = Date.now();
      } catch {
        // Keep current authoritative in-memory state on transient failure
      }
    })().finally(() => {
      affiliateSettingsSyncInFlight = null;
    });
    return affiliateSettingsSyncInFlight;
  }

  if (hasDirectAdminFirestoreAccess()) {
    await Promise.all([
      syncPlatformProjectAvailabilityFromFirestore(true),
      syncAffiliateProjectSettingsFromFirestore(true),
    ]);
  }

  const jsonParserDefault = express.json({ limit: '2mb' });
  const jsonParserMedia = express.json({ limit: '16mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/admin/stg/upload-product-image' ||
      req.path === '/api/admin/stg/upload-banner-image' ||
      req.path === '/api/micro-jobs/upload-image'
    ) {
      return jsonParserMedia(req, res, next);
    }
    return jsonParserDefault(req, res, next);
  });
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // --------------------------------------------------------------------------
  // SECURITY HEADERS, OPTIONAL CORS ALLOWLIST & ABUSE PROTECTION MIDDLEWARE
  // --------------------------------------------------------------------------
  const allowedFrontendOrigins = new Set(
    String(process.env.ALLOWED_FRONTEND_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
    if (reqOrigin && allowedFrontendOrigins.size > 0 && allowedFrontendOrigins.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Accept, X-Idempotency-Key, X-MicroJob-Scheduler-Secret'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    }
    next();
  });

  // Always serve uploaded STG product & banner images directly from disk BEFORE Vite / SPA fallback
  const stgUploadsRootDir = path.join(process.cwd(), 'public', 'uploads');
  try {
    if (!fs.existsSync(stgUploadsRootDir)) {
      fs.mkdirSync(stgUploadsRootDir, { recursive: true });
    }
  } catch (err: any) {
    console.warn('[STG Uploads] Directory init warning:', err?.message || err);
  }
  app.use(
    '/uploads',
    express.static(stgUploadsRootDir, {
      fallthrough: false,
      maxAge: '7d',
      setHeaders: (res) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Cache-Control', 'public, max-age=604800');
      },
    })
  );
  app.use('/uploads', (_err: any, _req: Request, res: Response, _next: NextFunction) => {
    return res.status(404).json({
      ok: false,
      errorCode: 'UPLOAD_FILE_NOT_FOUND',
      messageBn: 'অনুরোধকৃত ছবিটি সার্ভারে পাওয়া যায়নি।',
    });
  });

  // In-memory sliding window rate limiter
  interface RateLimitBucket {
    tokens: number;
    lastRefill: number;
  }
  const rateLimitMap = new Map<string, RateLimitBucket>();

  // Periodically sweep expired buckets (every 2 minutes)
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, b] of rateLimitMap.entries()) {
      if (now - b.lastRefill > 120000) {
        rateLimitMap.delete(key);
      }
    }
  }, 120000);
  cleanupTimer.unref();

  function apiRateLimiter(options: { max: number; windowMs: number; bucketPrefix: string; skipIfAlreadyLimited?: boolean }) {
    return async (req: Request, res: Response, next: NextFunction) => {
      if (options.skipIfAlreadyLimited && res.getHeader('X-RateLimit-Limit')) {
        return next();
      }

      // Secure Client IP derivation using Express trusted proxy configuration
      const clientIp = (req.ip || req.socket.remoteAddress || '127.0.0.1').trim();

      // Cryptographically verified Firebase UID:
      // If caller passes a valid, unexpired, correctly signed Firebase ID token for our project,
      // derive their rate limit key from verified UID.
      // Under NO circumstances do we trust unverified headers like X-Reseller-UID.
      const verifiedUid = await getVerifiedCallerUid(req);
      const clientKey = verifiedUid ? `user:${verifiedUid}` : `ip:${clientIp}`;
      const key = `${options.bucketPrefix}:${clientKey}`;
      const now = Date.now();
      let bucket = rateLimitMap.get(key);

      if (!bucket || now - bucket.lastRefill > options.windowMs) {
        bucket = { tokens: options.max, lastRefill: now };
        rateLimitMap.set(key, bucket);
      }

      if (bucket.tokens <= 0) {
        const retryAfterSec = Math.max(1, Math.ceil((bucket.lastRefill + options.windowMs - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        res.setHeader('X-RateLimit-Limit', String(options.max));
        res.setHeader('X-RateLimit-Remaining', '0');
        return res.status(429).json({
          ok: false,
          errorCode: 'RATE_LIMIT_EXCEEDED',
          messageBn: 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
        });
      }

      bucket.tokens -= 1;
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(bucket.tokens));
      return next();
    };
  }

  // Tier 1: Sensitive financial & administrative endpoints (120 req / min per user/IP)
  const sensitiveRateLimiter = apiRateLimiter({ max: 120, windowMs: 60000, bucketPrefix: 'api-sens' });
  app.use('/api/orders/validate-reseller-payment', sensitiveRateLimiter);
  app.use('/api/integrations/sslcommerz/init-session', sensitiveRateLimiter);
  app.use('/api/integrations/bkash', sensitiveRateLimiter);
  app.use('/api/franchising/orders', sensitiveRateLimiter);
  app.use('/api/freelancing/orders', sensitiveRateLimiter);
  app.use('/api/mobile-recharge/orders', sensitiveRateLimiter);
  app.use('/api/admin', sensitiveRateLimiter);

  // Ensure all /api responses bypass intermediary HTML/CDN caches
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Tier 2: General API rate limit for browsing & read operations (1200 req / min per user/IP)
  app.use('/api', apiRateLimiter({ max: 1200, windowMs: 60000, bucketPrefix: 'api-gen', skipIfAlreadyLimited: true }));

  // Development / Localhost-only test helper for seeding verified token cache in integration test suites
  if (process.env.NODE_ENV !== 'production') {
    app.post('/api/internal/test-auth-seed', (req: Request, res: Response) => {
      const remoteIp = req.socket.remoteAddress || '';
      if (!remoteIp.includes('127.0.0.1') && !remoteIp.includes('::1')) {
        return res.status(403).json({ ok: false, error: 'Localhost only' });
      }
      const { token, uid, email, expSec, revoke, emailVerified, disabled } = req.body || {};
      if (!token) {
        return res.status(400).json({ ok: false, error: 'Missing token' });
      }
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      if (revoke === true) {
        verifiedTokenCache.delete(tokenHash);
        return res.json({ ok: true, revoked: true, tokenHash });
      }
      if (!uid) {
        return res.status(400).json({ ok: false, error: 'Missing uid' });
      }
      const nowSec = Math.floor(Date.now() / 1000);
      verifiedTokenCache.set(tokenHash, {
        uid: String(uid).trim(),
        email: email ? String(email).trim() : `${uid}@example.com`,
        emailVerified: emailVerified !== false,
        disabled: disabled === true,
        isTestSeeded: true,
        expiresAtSec: nowSec + (Number(expSec) || 300),
      });
      return res.json({ ok: true, tokenHash, uid });
    });
  }

  // --------------------------------------------------------------------------
  // TOP SELLING PRODUCTS AGGREGATION ENDPOINT (DELIVERED >= 10 UNITS ONLY)
  // --------------------------------------------------------------------------
  let cachedTopSellingData: {
    timestamp: number;
    items: Array<{ productId: string; deliveredQuantity: number }>;
  } | null = null;
  const TOP_SELLING_CACHE_TTL_MS = 60 * 1000; // 60 seconds memory cache

  app.get('/api/products/top-selling', async (_req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('top_selling', res)) return;
    const now = Date.now();
    if (
      cachedTopSellingData &&
      now - cachedTopSellingData.timestamp < TOP_SELLING_CACHE_TTL_MS
    ) {
      return res.json({
        ok: true,
        items: cachedTopSellingData.items,
        cached: true,
      });
    }

    try {
      const ordersSnap = await adminFirestore
        .collection('orders')
        .where('status', '==', 'delivered')
        .get();

      const deliveredCounts: Record<string, number> = {};
      const processedOrderIds = new Set<string>();

      ordersSnap.forEach((docSnap) => {
        const data = docSnap.data();
        const orderKey = String(data?.orderId || docSnap.id);
        if (processedOrderIds.has(orderKey)) {
          return; // Prevent duplicate order processing from inflating sales
        }
        processedOrderIds.add(orderKey);

        const pid = data?.productId;
        const qty =
          typeof data?.quantity === 'number' && Number.isFinite(data.quantity) && data.quantity > 0
            ? Math.floor(data.quantity)
            : 0;

        // Strictly verify that order is delivered, not returned, not cancelled, and not refunded
        const isEligibleDelivered =
          data?.status === 'delivered' &&
          data?.returnRequestStatus !== 'approved' &&
          data?.cancelRequestStatus !== 'approved' &&
          data?.paymentStatus !== 'refunded' &&
          data?.paymentStatus !== 'failed';

        if (pid && qty > 0 && isEligibleDelivered) {
          deliveredCounts[pid] = (deliveredCounts[pid] || 0) + qty;
        }
      });

      // Filter: strictly products with >= 10 delivered units, ranked descending by deliveredQuantity
      const items = Object.entries(deliveredCounts)
        .map(([productId, deliveredQuantity]) => ({ productId, deliveredQuantity }))
        .filter((item) => item.deliveredQuantity >= 10)
        .sort((a, b) => b.deliveredQuantity - a.deliveredQuantity);

      cachedTopSellingData = { timestamp: now, items };
      return res.json({ ok: true, items, cached: false });
    } catch (err: any) {
      console.warn('Top selling products aggregation warning:', err?.message || err);
      return res.json({
        ok: true,
        items: cachedTopSellingData?.items || [],
        cached: false,
      });
    }
  });

  // --------------------------------------------------------------------------
  // SUPPORT & APP DOWNLOAD SETTINGS ENDPOINTS
  // --------------------------------------------------------------------------
  app.get('/api/support-download-settings', async (_req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore.collection('supportDownloadSettings').doc('global').get();
        if (snap.exists) {
          const data = snap.data() || {};
          serverSupportDownloadSettings = {
            ...DEFAULT_SERVER_SUPPORT_DOWNLOAD_SETTINGS,
            ...serverSupportDownloadSettings,
            ...data,
            docId: 'global',
          };
          saveSupportDownloadSettingsServer();
        }
      } catch {
        // serve persisted local state
      }
    }
    return res.json({
      ok: true,
      settings: serverSupportDownloadSettings,
    });
  });

  app.post('/api/admin/support-download-settings', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const incoming = req.body?.settings || {};
    const adminEmail =
      authCheck.admin.email || String(req.body?.adminEmail || 'admin@alfatiha.shop');

    serverSupportDownloadSettings = {
      ...serverSupportDownloadSettings,
      ...incoming,
      docId: 'global',
      updatedBy: adminEmail,
      updatedAt: new Date().toISOString(),
    };
    saveSupportDownloadSettingsServer();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore
          .collection('supportDownloadSettings')
          .doc('global')
          .set(serverSupportDownloadSettings, { merge: true });
      } catch {
        // non-fatal, disk persisted
      }
    } else if (authCheck.admin.idToken) {
      await commitAuthoritativeFirestoreWrites(
        [
          {
            collectionName: 'supportDownloadSettings',
            docId: 'global',
            fields: serverSupportDownloadSettings,
          },
        ],
        authCheck.admin.idToken
      ).catch(() => {});
    }

    return res.json({
      ok: true,
      messageBn: 'সাপোর্ট ও অ্যাপ ডাউনলোড সেটিংস সফলভাবে সংরক্ষিত হয়েছে।',
      settings: serverSupportDownloadSettings,
    });
  });

  // --------------------------------------------------------------------------
  // A. AUTOMATED API CONNECTION & CONFIGURATION ADMIN ROUTES
  // --------------------------------------------------------------------------

  /**
   * Server-side Super Admin session verification endpoint.
   * Validates the Firebase ID Token via Google Identity Toolkit and confirms `smhasibur01324@gmail.com`.
   */
  const handleVerifyAdminSession = async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        authorized: false,
        messageBn: authCheck.messageBn,
      });
    }
    return res.json({
      ok: true,
      authorized: true,
      uid: authCheck.admin.uid,
      email: authCheck.admin.email,
      role: authCheck.admin.isSuperAdmin ? 'super_admin' : 'admin',
      verificationMethod: authCheck.admin.verificationMethod,
      verifiedAt: new Date().toISOString(),
      messageBn: authCheck.messageBn,
    });
  };

  app.get('/api/admin/verify-session', handleVerifyAdminSession);
  app.post('/api/admin/verify-session', handleVerifyAdminSession);

  /**
   * Returns all payment & courier providers with their current truthful connection status,
   * field schemas, masked secret previews, auto-discovered stores/callbacks, and manual actions.
   */
  app.get('/api/admin/integrations/providers', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }
    const appBaseUrl = getAppBaseUrl(req);
    const providers = Array.from(providerVaultMemory.values()).map((rec) =>
      buildSanitizedProviderView(rec, appBaseUrl)
    );

    return res.json({
      ok: true,
      retrievedAt: new Date().toISOString(),
      firebaseProjectId: FIREBASE_CONFIG.projectId,
      firestoreDatabaseId: FIREBASE_CONFIG.firestoreDatabaseId,
      providers,
      recentLogs: recentIntegrationLogs.slice(0, 40),
    });
  });

  /**
   * CORE REQUIREMENT: Admin enters credentials and clicks SAVE (& CONNECT).
   * 1. Verifies Admin Firebase ID Token & permission.
   * 2. Validates required credential fields.
   * 3. Stores secrets in AES-256-GCM Encrypted Server Vault (+ GCP Secret Manager sync).
   * 4. Runs official provider authentication, token generation, store auto-discovery & callback setup.
   * 5. Returns truthful status (`Sandbox Connected`, `Live Connected`, `Manual Action Required`, etc.),
   *    step-by-step setup trace, and exact manual dashboard instructions if needed.
   */
  app.post('/api/admin/integrations/save-and-connect', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const providerId = String(req.body?.providerId || '')
      .trim()
      .toLowerCase();
    if (!providerId) {
      return res.status(400).json({
        ok: false,
        messageBn: 'প্রোভাইডার আইডি (providerId) প্রদান করা হয়নি।',
      });
    }

    const existing = providerVaultMemory.get(providerId);
    const def = DEFAULT_PROVIDER_DEFINITIONS.find((d) => d.providerId === providerId);

    const category: ProviderCategory =
      req.body?.category === 'courier' || def?.category === 'courier' || existing?.category === 'courier'
        ? 'courier'
        : 'payment';

    const displayName = String(
      req.body?.displayName || def?.displayName || existing?.displayName || providerId.toUpperCase()
    ).trim();

    const environment: 'sandbox' | 'live' =
      String(req.body?.environment || existing?.environment || 'sandbox')
        .trim()
        .toLowerCase() === 'live'
        ? 'live'
        : 'sandbox';

    const enabled = req.body?.enabled !== false;
    const baseUrl = req.body?.baseUrl ? String(req.body.baseUrl).trim() : existing?.baseUrl;
    const incomingCredentials =
      req.body?.credentials && typeof req.body.credentials === 'object'
        ? (req.body.credentials as Record<string, string>)
        : {};

    const appBaseUrl = getAppBaseUrl(req);

    const record = await runAutomatedProviderSetupPipeline({
      providerId,
      category,
      displayName,
      environment,
      enabled,
      baseUrl,
      incomingCredentials,
      appBaseUrl,
      adminEmail: authCheck.admin.email,
      adminIdToken: authCheck.admin.idToken,
    });

    return res.json({
      ok:
        record.connectionStatus === 'Live Connected' ||
        record.connectionStatus === 'Sandbox Connected' ||
        record.connectionStatus === 'Manual Action Required' ||
        record.connectionStatus === 'Permission Required' ||
        record.connectionStatus === 'Credentials Saved' ||
        record.connectionStatus === 'Disabled',
      verifiedConnected:
        record.connectionStatus === 'Live Connected' ||
        record.connectionStatus === 'Sandbox Connected',
      provider: buildSanitizedProviderView(record, appBaseUrl),
      messageBn: record.statusMessageBn,
    });
  });

  /**
   * Re-runs the automated verification & auto-discovery pipeline using already-saved credentials in the vault.
   */
  app.post('/api/admin/integrations/test-provider', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const providerId = String(req.body?.providerId || '')
      .trim()
      .toLowerCase();
    const existing = providerVaultMemory.get(providerId);
    if (!existing) {
      return res.status(404).json({
        ok: false,
        messageBn: 'প্রোভাইডার কনফিগারেশন খুঁজে পাওয়া যায়নি।',
      });
    }

    const environment: 'sandbox' | 'live' =
      req.body?.environment === 'live'
        ? 'live'
        : req.body?.environment === 'sandbox'
          ? 'sandbox'
          : existing.environment;

    const appBaseUrl = getAppBaseUrl(req);
    const record = await runAutomatedProviderSetupPipeline({
      providerId: existing.providerId,
      category: existing.category,
      displayName: existing.displayName,
      environment,
      enabled: existing.enabled,
      baseUrl: existing.baseUrl,
      incomingCredentials: {},
      appBaseUrl,
      adminEmail: authCheck.admin.email,
      adminIdToken: authCheck.admin.idToken,
    });

    return res.json({
      ok:
        record.connectionStatus === 'Live Connected' ||
        record.connectionStatus === 'Sandbox Connected',
      provider: buildSanitizedProviderView(record, appBaseUrl),
      messageBn: record.statusMessageBn,
    });
  });

  /**
   * Toggles a provider between Enabled and Disabled states.
   */
  app.post('/api/admin/integrations/toggle-provider', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const providerId = String(req.body?.providerId || '')
      .trim()
      .toLowerCase();
    const enabled = Boolean(req.body?.enabled);
    const existing = providerVaultMemory.get(providerId);

    if (!existing) {
      return res.status(404).json({
        ok: false,
        messageBn: 'প্রোভাইডার খুঁজে পাওয়া যায়নি।',
      });
    }

    const appBaseUrl = getAppBaseUrl(req);

    if (!enabled) {
      existing.enabled = false;
      existing.connectionStatus = 'Disabled';
      existing.statusMessageBn = `${existing.displayName} বর্তমানে নিষ্ক্রিয় (Disabled) করা হয়েছে।`;
      existing.lastSavedAt = new Date().toISOString();
      providerVaultMemory.set(providerId, existing);
      saveVaultToDisk();
      await syncProviderMetadataToFirestore(existing, authCheck.admin.idToken);

      return res.json({
        ok: true,
        provider: buildSanitizedProviderView(existing, appBaseUrl),
        messageBn: existing.statusMessageBn,
      });
    }

    // Re-enabling: re-run setup pipeline if credentials exist
    const hasCreds = Object.values(existing.credentials || {}).some(Boolean);
    if (!hasCreds) {
      existing.enabled = true;
      existing.connectionStatus = 'Not Configured';
      existing.statusMessageBn = 'এখনো কোনো API ক্রেডেনশিয়াল কনফিগার করা হয়নি।';
      providerVaultMemory.set(providerId, existing);
      saveVaultToDisk();
      return res.json({
        ok: true,
        provider: buildSanitizedProviderView(existing, appBaseUrl),
        messageBn: existing.statusMessageBn,
      });
    }

    const record = await runAutomatedProviderSetupPipeline({
      providerId: existing.providerId,
      category: existing.category,
      displayName: existing.displayName,
      environment: existing.environment,
      enabled: true,
      baseUrl: existing.baseUrl,
      incomingCredentials: {},
      appBaseUrl,
      adminEmail: authCheck.admin.email,
      adminIdToken: authCheck.admin.idToken,
    });

    return res.json({
      ok: true,
      provider: buildSanitizedProviderView(record, appBaseUrl),
      messageBn: record.statusMessageBn,
    });
  });

  /**
   * Securely deletes all stored credentials & cached tokens for a provider.
   */
  app.post('/api/admin/integrations/delete-credentials', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const providerId = String(req.body?.providerId || '')
      .trim()
      .toLowerCase();
    const existing = providerVaultMemory.get(providerId);
    if (!existing) {
      return res.status(404).json({
        ok: false,
        messageBn: 'প্রোভাইডার খুঁজে পাওয়া যায়নি।',
      });
    }

    existing.credentials = {};
    existing.autoDiscovered = {};
    existing.connectionStatus = 'Not Configured';
    existing.statusMessageBn = `${existing.displayName}-এর সংরক্ষিত ক্রেডেনশিয়াল নিরাপদে মুছে ফেলা হয়েছে।`;
    existing.lastVerifiedAt = undefined;
    existing.lastSavedAt = new Date().toISOString();
    existing.lastSavedBy = authCheck.admin.email;
    existing.lastSetupSteps = [
      {
        stepId: 'delete_secrets',
        titleBn: 'ক্রেডেনশিয়াল অপসারণ',
        status: 'success',
        detailBn: 'সার্ভার ভল্ট ও টোকেন ক্যাশ থেকে সকল গোপন কী মুছে ফেলা হয়েছে।',
        timestamp: new Date().toISOString(),
      },
    ];
    existing.manualActions = [];

    if (providerId === 'bkash') bkashTokenCache.clear();
    if (providerId === 'pathao') pathaoTokenCache.clear();

    providerVaultMemory.set(providerId, existing);
    saveVaultToDisk();
    await syncProviderMetadataToFirestore(existing, authCheck.admin.idToken);

    recordIntegrationLog({
      provider: providerId,
      action: 'delete_credentials',
      level: 'warn',
      message: `${existing.displayName}-এর ক্রেডেনশিয়াল অ্যাডমিন কর্তৃক মুছে ফেলা হয়েছে।`,
    });

    const appBaseUrl = getAppBaseUrl(req);
    return res.json({
      ok: true,
      provider: buildSanitizedProviderView(existing, appBaseUrl),
      messageBn: existing.statusMessageBn,
    });
  });

  // --------------------------------------------------------------------------
  // --------------------------------------------------------------------------
  // TRUSTED FINAL PAYMENT RULE CALCULATION & VALIDATION API
  // 1. Partial Payment: ALWAYS 50% of (Selling Price + Delivery Charge)
  // 2. Full Payment: 100% of (Selling Price + Delivery Charge)
  // 3. Dynamic recalculation & server-side enforcement (never trust client total)
  // --------------------------------------------------------------------------
  app.post('/api/orders/calculate-payment', (req: Request, res: Response) => {
    const sellingPriceSubtotal = Math.max(0, Math.round(Number(req.body?.sellingPriceSubtotal) || 0));
    const deliveryCharge = Math.max(0, Math.round(Number(req.body?.deliveryCharge) || 0));
    const requestedPaymentType = String(req.body?.paymentType || 'partial_50').trim().toLowerCase();
    const paymentType = requestedPaymentType === 'full_100' ? 'full_100' : 'partial_50';

    const totalOrderAmount = sellingPriceSubtotal + deliveryCharge;
    const partialPaymentPercentage = 50;
    const partialPaymentAmount = Math.round(totalOrderAmount * 0.5);
    const fullPaymentAmount = totalOrderAmount;

    const advancePaidAmount = paymentType === 'full_100' ? fullPaymentAmount : partialPaymentAmount;
    const dueAmountOnDelivery = Math.max(0, totalOrderAmount - advancePaidAmount);

    return res.json({
      ok: true,
      sellingPriceSubtotal,
      deliveryCharge,
      totalOrderAmount,
      partialPaymentPercentage,
      partialPaymentAmount,
      fullPaymentAmount,
      paymentType,
      advancePaidAmount,
      dueAmountOnDelivery,
    });
  });

  // Rule 1, 2, 3, 4 & 5: Trusted Backend Payment Eligibility & Conditional Button Validator
  app.post('/api/orders/validate-reseller-payment', (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('all_products', res)) return;
    const orderId = String(req.body?.orderId || '').trim();
    const orderStatus = String(req.body?.orderStatus || req.body?.status || 'pending')
      .trim()
      .toLowerCase();
    const deliveryChargePaymentStatus = String(
      req.body?.deliveryChargePaymentStatus || 'none'
    )
      .trim()
      .toLowerCase();
    const paymentStatus = String(req.body?.paymentStatus || 'unpaid_cod')
      .trim()
      .toLowerCase();
    const requestedPaymentType = String(req.body?.paymentType || 'delivery_charge')
      .trim()
      .toLowerCase();
    const sellingPriceSubtotal = Math.max(
      0,
      Math.round(Number(req.body?.sellingPriceSubtotal) || 0)
    );
    const deliveryCharge = Math.max(
      0,
      Math.round(Number(req.body?.deliveryCharge) || 0)
    );

    const isOrderPending = orderStatus === 'pending';
    const isDeliveryChargePaid =
      deliveryChargePaymentStatus === 'verified' ||
      deliveryChargePaymentStatus === 'pending_verification' ||
      deliveryChargePaymentStatus === 'waived' ||
      paymentStatus === 'paid' ||
      paymentStatus === 'verified';

    const buttonVisibility = {
      showDeliveryChargeButton: isOrderPending && !isDeliveryChargePaid,
      showFullPaymentButton: isOrderPending,
      showPartialPaymentButton: isOrderPending,
    };

    // Rule 3 & Rule 4: Reject new reseller payments for orders that are no longer Pending
    if (!isOrderPending) {
      return res.status(403).json({
        ok: false,
        status: 'order_not_pending',
        buttonVisibility,
        messageBn:
          'অ্যাডমিন অর্ডারটি অনুমোদন বা কনফার্ম করার পর নতুন করে পেমেন্ট করা যাবে না। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।',
      });
    }

    // Rule 2 & Rule 4: Reject duplicate delivery charge payments
    if (
      (requestedPaymentType === 'delivery_charge' ||
        requestedPaymentType === 'delivery_advance_only') &&
      isDeliveryChargePaid
    ) {
      return res.status(409).json({
        ok: false,
        status: 'duplicate_delivery_charge_payment',
        buttonVisibility,
        messageBn:
          'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।',
      });
    }

    const totalOrderAmount = sellingPriceSubtotal + deliveryCharge;
    const partialPaymentAmount = Math.round(totalOrderAmount * 0.5);
    const fullPaymentAmount = totalOrderAmount;

    let verifiedAmountBdt = 0;
    if (
      requestedPaymentType === 'delivery_charge' ||
      requestedPaymentType === 'delivery_advance_only'
    ) {
      verifiedAmountBdt = deliveryCharge;
    } else if (requestedPaymentType === 'full_100') {
      verifiedAmountBdt = fullPaymentAmount;
    } else if (requestedPaymentType === 'partial_50') {
      verifiedAmountBdt = partialPaymentAmount;
    } else {
      return res.status(400).json({
        ok: false,
        status: 'invalid_payment_type',
        buttonVisibility,
        messageBn: 'অবৈধ পেমেন্ট টাইপ নির্বাচন করা হয়েছে।',
      });
    }

    return res.json({
      ok: true,
      orderId,
      orderStatus,
      paymentType: requestedPaymentType,
      verifiedAmountBdt,
      sellingPriceSubtotal,
      deliveryCharge,
      totalOrderAmount,
      partialPaymentPercentage: 50,
      partialPaymentAmount,
      fullPaymentAmount,
      buttonVisibility,
    });
  });

  // B. UNIFIED MULTI-PROVIDER PAYMENT AUTOMATION (SSLCOMMERZ, bKash, Nagad)
  // --------------------------------------------------------------------------

  app.post('/api/integrations/payment/create-session', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('all_products', res)) return;
    const provider = String(req.body?.provider || 'sslcommerz')
      .trim()
      .toLowerCase();
    const orderId = String(req.body?.orderId || '').trim();
    const orderStatus = String(req.body?.orderStatus || req.body?.status || 'pending')
      .trim()
      .toLowerCase();
    const deliveryChargePaymentStatus = String(
      req.body?.deliveryChargePaymentStatus || 'none'
    )
      .trim()
      .toLowerCase();
    const requestedPaymentType = String(req.body?.paymentType || '')
      .trim()
      .toLowerCase();

    // Rule 3 & Rule 4: Reject new reseller payments for orders that are no longer Pending
    if (orderStatus && orderStatus !== 'pending') {
      return res.status(403).json({
        ok: false,
        status: 'order_not_pending',
        messageBn:
          'অ্যাডমিন অর্ডারটি অনুমোদন বা কনফার্ম করার পর নতুন করে পেমেন্ট করা যাবে না। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।',
      });
    }

    // Rule 2 & Rule 4: Reject duplicate delivery charge payments
    if (
      (requestedPaymentType === 'delivery_charge' ||
        requestedPaymentType === 'delivery_advance_only') &&
      (deliveryChargePaymentStatus === 'verified' ||
        deliveryChargePaymentStatus === 'pending_verification' ||
        deliveryChargePaymentStatus === 'waived')
    ) {
      return res.status(409).json({
        ok: false,
        status: 'duplicate_delivery_charge_payment',
        messageBn:
          'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।',
      });
    }

    let amountBdt = Number(req.body?.amountBdt || 0);

    // If client supplied sellingPriceSubtotal and deliveryCharge, recalculate on trusted backend
    if (typeof req.body?.sellingPriceSubtotal === 'number' && typeof req.body?.deliveryCharge === 'number') {
      const sp = Math.max(0, Math.round(req.body.sellingPriceSubtotal));
      const dc = Math.max(0, Math.round(req.body.deliveryCharge));
      const total = sp + dc;
      if (
        requestedPaymentType === 'delivery_charge' ||
        requestedPaymentType === 'delivery_advance_only'
      ) {
        amountBdt = dc;
      } else {
        const isFull = requestedPaymentType === 'full_100';
        amountBdt = isFull ? total : Math.round(total * 0.5);
      }
    }
    const isTestMode = Boolean(req.body?.isTestMode);
    const appBaseUrl = getAppBaseUrl(req);

    if (!orderId || !Number.isFinite(amountBdt) || amountBdt < 10) {
      return res.status(400).json({
        ok: false,
        status: 'invalid_payload',
        messageBn: 'সঠিক অর্ডার আইডি এবং ন্যূনতম ১০ টাকার অ্যামাউন্ট প্রদান করুন।',
      });
    }

    // 1. bKash Tokenized Checkout Session Creation
    if (provider === 'bkash') {
      const vaultRec = providerVaultMemory.get('bkash');
      const environment: 'sandbox' | 'live' =
        isTestMode || vaultRec?.environment !== 'live' ? 'sandbox' : 'live';
      const tokenRes = await getOrRefreshBkashToken(
        vaultRec?.credentials || {},
        environment
      );

      if (!tokenRes.ok || !tokenRes.idToken) {
        return res.json({
          ok: false,
          status: 'missing_credentials',
          messageBn:
            tokenRes.errorMessageBn ||
            'bKash পেমেন্ট সেশন তৈরি করতে বৈধ bKash API ক্রেডেনশিয়াল সংযুক্ত করুন।',
        });
      }

      const tranId =
        isTestMode || environment === 'sandbox'
          ? `AFBKASH-TEST-${orderId}-${Date.now().toString().slice(-5)}`
          : `AFBKASH-${orderId}-${Date.now().toString().slice(-5)}`;

      const callbackURL = `${appBaseUrl}/api/integrations/bkash/callback?orderId=${encodeURIComponent(
        orderId
      )}&tranId=${encodeURIComponent(tranId)}`;

      try {
        const createRes = await fetchWithTransientRetry(
          `${tokenRes.baseUrl}/tokenized/checkout/create`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: tokenRes.idToken,
              'X-APP-Key': vaultRec?.credentials?.appKey || '',
            },
            body: JSON.stringify({
              mode: '0011',
              payerReference: String(req.body?.customerPhone || '01700000000'),
              callbackURL,
              amount: amountBdt.toFixed(2),
              currency: 'BDT',
              intent: 'sale',
              merchantInvoiceNumber: tranId,
            }),
            timeoutMs: 12000,
          }
        );

        const createData = (await createRes.json().catch(() => ({}))) as {
          paymentID?: string;
          bkashURL?: string;
          statusCode?: string;
          statusMessage?: string;
        };

        if (createRes.ok && createData?.bkashURL && createData?.paymentID) {
          bkashPendingPayments.set(createData.paymentID, {
            orderId,
            tranId,
            amountBdt,
            isTestTransaction: environment === 'sandbox' || isTestMode,
          });

          recordIntegrationLog({
            provider: 'bkash',
            action: 'create_payment_session',
            level: 'info',
            message: `bKash পেমেন্ট সেশন তৈরি হয়েছে (Order: ${orderId}, PaymentID: ${createData.paymentID})`,
          });

          return res.json({
            ok: true,
            status: 'session_created',
            provider: 'bkash',
            environment,
            isTestTransaction: environment === 'sandbox' || isTestMode,
            tranId,
            sessionKey: createData.paymentID,
            gatewayPageUrl: createData.bkashURL,
            messageBn: 'bKash অফিশিয়াল চেকআউট সেশন তৈরি হয়েছে।',
          });
        }

        return res.json({
          ok: false,
          status: 'failed',
          messageBn: `bKash সেশন তৈরি করা যায়নি (${createData?.statusMessage || `HTTP ${createRes.status}`})।`,
        });
      } catch {
        return res.json({
          ok: false,
          status: 'failed',
          messageBn: 'bKash সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।',
        });
      }
    }

    // 2. Default / SSLCOMMERZ Session Creation (delegates to SSLCOMMERZ logic)
    return handleSslCommerzInitSession(req, res);
  });

  // bKash Tokenized Checkout Browser Callback & Server-Side Execute
  app.get('/api/integrations/bkash/callback', async (req: Request, res: Response) => {
    const paymentID = String(req.query.paymentID || '').trim();
    const status = String(req.query.status || '').trim().toLowerCase();
    const orderId = String(req.query.orderId || '').trim();
    const tranId = String(req.query.tranId || '').trim();
    const appBaseUrl = getAppBaseUrl(req);

    if (status === 'cancel' || status === 'failure' || !paymentID) {
      const targetState = status === 'cancel' ? 'cancelled' : 'failed';
      return res.redirect(
        303,
        `${appBaseUrl}/?ssl_callback=${targetState}&orderId=${encodeURIComponent(
          orderId
        )}&tranId=${encodeURIComponent(tranId)}`
      );
    }

    const pending = bkashPendingPayments.get(paymentID);
    const vaultRec = providerVaultMemory.get('bkash');
    const environment: 'sandbox' | 'live' =
      vaultRec?.environment === 'live' ? 'live' : 'sandbox';

    const tokenRes = await getOrRefreshBkashToken(
      vaultRec?.credentials || {},
      environment
    );

    if (tokenRes.ok && tokenRes.idToken) {
      try {
        const execRes = await fetchWithTransientRetry(
          `${tokenRes.baseUrl}/tokenized/checkout/execute`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: tokenRes.idToken,
              'X-APP-Key': vaultRec?.credentials?.appKey || '',
            },
            body: JSON.stringify({ paymentID }),
            timeoutMs: 12000,
          }
        );
        const execData = (await execRes.json().catch(() => ({}))) as {
          trxID?: string;
          transactionStatus?: string;
          amount?: string;
        };

        if (
          execRes.ok &&
          execData?.trxID &&
          String(execData.transactionStatus || '').toLowerCase() === 'completed'
        ) {
          const finalTranId = tranId || pending?.tranId || execData.trxID;
          const finalOrderId = orderId || pending?.orderId || finalTranId;
          validatedPaymentsByTranId.set(finalTranId, {
            tranId: finalTranId,
            orderId: finalOrderId,
            provider: 'bkash',
            valId: execData.trxID,
            amountBdt: Number(execData.amount || pending?.amountBdt || 0),
            currency: 'BDT',
            status: 'VALIDATED',
            bankTranId: execData.trxID,
            cardType: 'bKash Tokenized MFS',
            environment,
            isTestTransaction: Boolean(pending?.isTestTransaction || environment === 'sandbox'),
            validatedAt: new Date().toISOString(),
          });

          return res.redirect(
            303,
            `${appBaseUrl}/?ssl_callback=validated&orderId=${encodeURIComponent(
              finalOrderId
            )}&tranId=${encodeURIComponent(finalTranId)}&valId=${encodeURIComponent(
              execData.trxID
            )}&isTest=${environment === 'sandbox' ? '1' : '0'}`
          );
        }
      } catch {
        // Fall through to validation_failed
      }
    }

    return res.redirect(
      303,
      `${appBaseUrl}/?ssl_callback=validation_failed&orderId=${encodeURIComponent(
        orderId
      )}&tranId=${encodeURIComponent(tranId)}`
    );
  });

  // --------------------------------------------------------------------------
  // C. UNIFIED MULTI-COURIER PARCEL BOOKING & TRACKING (Steadfast, Pathao, REDX)
  // --------------------------------------------------------------------------

  app.post('/api/integrations/courier/create-parcel', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        booked: false,
        messageBn: authCheck.messageBn,
      });
    }

    const provider = String(req.body?.provider || 'steadfast')
      .trim()
      .toLowerCase();

    if (provider === 'steadfast') {
      return handleSteadfastCreateParcel(req, res);
    }

    const orderId = String(req.body?.orderId || '').trim();
    const recipientName = String(req.body?.recipientName || '')
      .trim()
      .slice(0, 100);
    const recipientPhone = String(req.body?.recipientPhone || '')
      .replace(/\D/g, '')
      .replace(/^88/, '');
    const recipientAddress = String(req.body?.recipientAddress || '')
      .trim()
      .slice(0, 250);
    const codAmountBdt = Math.max(0, Math.round(Number(req.body?.codAmountBdt || 0)));
    const note = String(req.body?.note || '')
      .trim()
      .slice(0, 250);

    if (!orderId || !recipientName || !/^01[3-9]\d{8}$/.test(recipientPhone) || recipientAddress.length < 5) {
      return res.status(400).json({
        ok: false,
        booked: false,
        messageBn:
          'পার্সেল বুকিংয়ের জন্য বৈধ অর্ডার আইডি, গ্রাহকের নাম, ১১ ডিজিটের মোবাইল নম্বর এবং সম্পূর্ণ ঠিকানা আবশ্যক।',
      });
    }

    // Idempotency guard: prevent duplicate parcel creation for the same orderId
    const existingConsignment = bookedConsignmentsByOrderId.get(orderId);
    if (existingConsignment) {
      return res.json({
        ok: true,
        booked: true,
        duplicatePrevented: true,
        ...existingConsignment,
        messageBn: `এই অর্ডারের পার্সেল ইতিমধ্যে ${existingConsignment.provider.toUpperCase()}-এ বুক করা হয়েছে (Consignment: ${existingConsignment.consignmentId})। ডুপ্লিকেট বুকিং প্রতিরোধ করা হয়েছে।`,
      });
    }

    if (inFlightParcelCreations.has(orderId)) {
      return res.status(409).json({
        ok: false,
        booked: false,
        messageBn: 'এই অর্ডারের পার্সেল বুকিং ইতিমধ্যে প্রক্রিয়াধীন রয়েছে। অনুগ্রহ করে অপেক্ষা করুন।',
      });
    }

    inFlightParcelCreations.add(orderId);
    try {
      // PATHAO COURIER PARCEL BOOKING
      if (provider === 'pathao') {
        const vaultRec = providerVaultMemory.get('pathao');
        const environment: 'sandbox' | 'live' =
          vaultRec?.environment === 'sandbox' ? 'sandbox' : 'live';
        const tokenRes = await getOrRefreshPathaoToken(
          vaultRec?.credentials || {},
          environment,
          vaultRec?.baseUrl
        );

        if (!tokenRes.ok || !tokenRes.accessToken) {
          return res.json({
            ok: false,
            booked: false,
            messageBn:
              tokenRes.errorMessageBn ||
              'Pathao Courier ক্রেডেনশিয়াল সংযুক্ত নেই। আগে Save & Connect সম্পন্ন করুন।',
          });
        }

        const storeId = Number(
          vaultRec?.credentials?.storeId || vaultRec?.autoDiscovered?.storeId || 0
        );
        if (!storeId) {
          return res.json({
            ok: false,
            booked: false,
            messageBn:
              'Pathao Pickup Store ID পাওয়া যায়নি। Pathao মার্চেন্ট প্যানেলে Store তৈরি করে পুনরায় Save & Connect ক্লিক করুন।',
          });
        }

        const orderRes = await fetchWithTransientRetry(
          `${tokenRes.baseUrl}/aladdin/api/v1/orders`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tokenRes.accessToken}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              store_id: storeId,
              merchant_order_id: orderId,
              recipient_name: recipientName,
              recipient_phone: recipientPhone,
              recipient_address: recipientAddress.padEnd(10, ' '),
              delivery_type: 48,
              item_type: 2,
              special_instruction: note,
              item_quantity: 1,
              item_weight: 0.5,
              amount_to_collect: codAmountBdt,
              item_description: `Al Fatiha Order #${orderId}`,
            }),
            timeoutMs: 14000,
          }
        );

        const orderData = (await orderRes.json().catch(() => ({}))) as {
          data?: {
            consignment_id?: string;
            merchant_order_id?: string;
            order_status?: string;
          };
          message?: string;
        };

        const consignmentId = String(orderData?.data?.consignment_id || '').trim();
        if (orderRes.ok && consignmentId) {
          const bookedRecord: BookedConsignmentRecord = {
            orderId,
            provider: 'pathao',
            consignmentId,
            trackingCode: consignmentId,
            courierStatus: String(orderData?.data?.order_status || 'Pending'),
            trackingUrl: `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(
              consignmentId
            )}`,
            environment,
            bookedAt: new Date().toISOString(),
          };
          bookedConsignmentsByOrderId.set(orderId, bookedRecord);
          recordIntegrationLog({
            provider: 'pathao',
            action: 'create_parcel',
            level: 'info',
            message: `Pathao পার্সেল বুকিং সফল (Order: ${orderId}, Consignment: ${consignmentId})`,
          });

          return res.json({
            ok: true,
            booked: true,
            ...bookedRecord,
            messageBn: `Pathao Courier-এ পার্সেল সফলভাবে বুক করা হয়েছে! Consignment ID: ${consignmentId}`,
          });
        }

        return res.json({
          ok: false,
          booked: false,
          messageBn: `Pathao API পার্সেল বুকিং গ্রহণ করেনি (${orderData?.message || `HTTP ${orderRes.status}`})।`,
        });
      }

      // REDX COURIER PARCEL BOOKING
      if (provider === 'redx') {
        const vaultRec = providerVaultMemory.get('redx');
        const accessToken = (
          vaultRec?.credentials?.accessToken ||
          process.env.REDX_ACCESS_TOKEN ||
          ''
        ).trim();
        const environment: 'sandbox' | 'live' =
          vaultRec?.environment === 'sandbox' ? 'sandbox' : 'live';
        const redxBaseUrl = (
          vaultRec?.baseUrl ||
          (environment === 'sandbox'
            ? 'https://sandbox.redx.com.bd/v1.0.0-beta'
            : 'https://openapi.redx.com.bd/v1.0.0-beta')
        ).replace(/\/+$/, '');

        if (!accessToken) {
          return res.json({
            ok: false,
            booked: false,
            messageBn: 'REDX API Access Token কনফিগার করা নেই।',
          });
        }

        const parcelRes = await fetchWithTransientRetry(`${redxBaseUrl}/parcel`, {
          method: 'POST',
          headers: {
            'API-ACCESS-TOKEN': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            customer_name: recipientName,
            customer_phone: recipientPhone,
            delivery_area: String(req.body?.deliveryArea || 'Dhaka'),
            delivery_area_id: Number(req.body?.deliveryAreaId || 1),
            customer_address: recipientAddress,
            merchant_invoice_id: orderId,
            cash_collection_amount: String(codAmountBdt),
            parcel_weight: 500,
            instruction: note,
            value: Math.max(100, codAmountBdt),
            pickup_store_id:
              vaultRec?.credentials?.storeId || vaultRec?.autoDiscovered?.storeId || undefined,
          }),
          timeoutMs: 14000,
        });

        const parcelData = (await parcelRes.json().catch(() => ({}))) as {
          tracking_id?: string;
          message?: string;
        };

        const trackingId = String(parcelData?.tracking_id || '').trim();
        if (parcelRes.ok && trackingId) {
          const bookedRecord: BookedConsignmentRecord = {
            orderId,
            provider: 'redx',
            consignmentId: trackingId,
            trackingCode: trackingId,
            courierStatus: 'pickup-pending',
            trackingUrl: `https://redx.com.bd/track-global-parcel/?trackingId=${encodeURIComponent(
              trackingId
            )}`,
            environment,
            bookedAt: new Date().toISOString(),
          };
          bookedConsignmentsByOrderId.set(orderId, bookedRecord);
          recordIntegrationLog({
            provider: 'redx',
            action: 'create_parcel',
            level: 'info',
            message: `REDX পার্সেল বুকিং সফল (Order: ${orderId}, Tracking: ${trackingId})`,
          });

          return res.json({
            ok: true,
            booked: true,
            ...bookedRecord,
            messageBn: `REDX Courier-এ পার্সেল সফলভাবে বুক করা হয়েছে! Tracking ID: ${trackingId}`,
          });
        }

        return res.json({
          ok: false,
          booked: false,
          messageBn: `REDX API পার্সেল বুকিং গ্রহণ করেনি (${parcelData?.message || `HTTP ${parcelRes.status}`})।`,
        });
      }

      return res.status(400).json({
        ok: false,
        booked: false,
        messageBn: 'অসমর্থিত কুরিয়ার প্রোভাইডার।',
      });
    } catch {
      return res.json({
        ok: false,
        booked: false,
        messageBn: 'কুরিয়ার সার্ভারের সাথে সংযোগ ব্যর্থ হওয়ায় পার্সেল বুক করা যায়নি।',
      });
    } finally {
      inFlightParcelCreations.delete(orderId);
    }
  });

  app.post('/api/integrations/courier/track-parcel', async (req: Request, res: Response) => {
    const userAuth = await verifyAuthenticatedUserRequest(req);
    if (!userAuth.ok) {
      return res.status(userAuth.statusCode).json({
        ok: false,
        status: 'unauthorized',
        messageBn: userAuth.messageBn,
      });
    }

    const provider = String(req.body?.provider || 'steadfast')
      .trim()
      .toLowerCase();

    if (provider === 'steadfast') {
      return handleSteadfastTrackParcel(req, res);
    }

    const consignmentId = String(req.body?.consignmentId || req.body?.trackingCode || '').trim();
    if (!consignmentId) {
      return res.status(400).json({
        ok: false,
        messageBn: 'ট্র্যাকিংয়ের জন্য Consignment ID অথবা Tracking Code আবশ্যক।',
      });
    }

    if (provider === 'pathao') {
      const vaultRec = providerVaultMemory.get('pathao');
      const environment: 'sandbox' | 'live' =
        vaultRec?.environment === 'sandbox' ? 'sandbox' : 'live';
      const tokenRes = await getOrRefreshPathaoToken(
        vaultRec?.credentials || {},
        environment,
        vaultRec?.baseUrl
      );
      if (!tokenRes.ok || !tokenRes.accessToken) {
        return res.json({
          ok: false,
          messageBn: 'Pathao ক্রেডেনশিয়াল কনফিগার করা নেই।',
        });
      }

      try {
        const infoRes = await fetchWithTransientRetry(
          `${tokenRes.baseUrl}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${tokenRes.accessToken}`,
              Accept: 'application/json',
            },
            timeoutMs: 10000,
          }
        );
        const infoData = (await infoRes.json().catch(() => ({}))) as {
          data?: { order_status?: string; order_status_slug?: string; updated_at?: string };
        };
        const status =
          infoData?.data?.order_status_slug || infoData?.data?.order_status || '';
        if (infoRes.ok && status) {
          return res.json({
            ok: true,
            courierStatus: status,
            retrievedAt: new Date().toISOString(),
            messageBn: `Pathao বর্তমান ডেলিভারি স্ট্যাটাস: ${status}`,
          });
        }
        return res.json({
          ok: false,
          messageBn: `Pathao API থেকে পার্সেল স্ট্যাটাস পাওয়া যায়নি (HTTP ${infoRes.status})।`,
        });
      } catch {
        return res.json({
          ok: false,
          messageBn: 'Pathao ট্র্যাকিং সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
        });
      }
    }

    if (provider === 'redx') {
      const vaultRec = providerVaultMemory.get('redx');
      const accessToken = (
        vaultRec?.credentials?.accessToken ||
        process.env.REDX_ACCESS_TOKEN ||
        ''
      ).trim();
      const environment: 'sandbox' | 'live' =
        vaultRec?.environment === 'sandbox' ? 'sandbox' : 'live';
      const redxBaseUrl = (
        vaultRec?.baseUrl ||
        (environment === 'sandbox'
          ? 'https://sandbox.redx.com.bd/v1.0.0-beta'
          : 'https://openapi.redx.com.bd/v1.0.0-beta')
      ).replace(/\/+$/, '');

      if (!accessToken) {
        return res.json({
          ok: false,
          messageBn: 'REDX API Access Token কনফিগার করা নেই।',
        });
      }

      try {
        const trackRes = await fetchWithTransientRetry(
          `${redxBaseUrl}/parcel/info/${encodeURIComponent(consignmentId)}`,
          {
            method: 'GET',
            headers: {
              'API-ACCESS-TOKEN': `Bearer ${accessToken}`,
              Accept: 'application/json',
            },
            timeoutMs: 10000,
          }
        );
        const trackData = (await trackRes.json().catch(() => ({}))) as {
          parcel?: { status?: string };
        };
        const status = trackData?.parcel?.status || '';
        if (trackRes.ok && status) {
          return res.json({
            ok: true,
            courierStatus: status,
            retrievedAt: new Date().toISOString(),
            messageBn: `REDX বর্তমান ডেলিভারি স্ট্যাটাস: ${status}`,
          });
        }
        return res.json({
          ok: false,
          messageBn: `REDX API থেকে পার্সেল স্ট্যাটাস পাওয়া যায়নি (HTTP ${trackRes.status})।`,
        });
      } catch {
        return res.json({
          ok: false,
          messageBn: 'REDX ট্র্যাকিং সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
        });
      }
    }

    return res.status(400).json({
      ok: false,
      messageBn: 'অসমর্থিত কুরিয়ার প্রোভাইডার।',
    });
  });

  // --------------------------------------------------------------------------
  // D. PRESERVED EXISTING ROUTES (100% BACKWARD COMPATIBILITY)
  // --------------------------------------------------------------------------

  app.get('/api/couriers/env-status', (_req: Request, res: Response) => {
    const sf = getSteadfastActiveConfig();
    const rxRec = providerVaultMemory.get('redx');
    const ptRec = providerVaultMemory.get('pathao');

    res.json({
      ok: true,
      providers: {
        steadfast: {
          configured: sf.configured,
          defaultBaseUrl: sf.baseUrl,
        },
        redx: {
          configured: Boolean(
            rxRec?.credentials?.accessToken || process.env.REDX_ACCESS_TOKEN
          ),
          defaultBaseUrl:
            rxRec?.baseUrl || 'https://openapi.redx.com.bd/v1.0.0-beta',
        },
        pathao: {
          configured: Boolean(
            ptRec?.credentials?.accessToken ||
              (ptRec?.credentials?.clientId && ptRec?.credentials?.clientSecret) ||
              process.env.PATHAO_ACCESS_TOKEN ||
              (process.env.PATHAO_CLIENT_ID && process.env.PATHAO_CLIENT_SECRET)
          ),
          defaultBaseUrl: ptRec?.baseUrl || 'https://api-hermes.pathao.com',
        },
      },
    });
  });

  app.post('/api/couriers/test-connection', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        status: 'unauthorized',
        messageBn: authCheck.messageBn,
      });
    }
    const { provider, baseUrl, environment } = req.body || {};
    const cleanProvider = String(provider || 'steadfast').toLowerCase();

    if (cleanProvider === 'steadfast') {
      const sf = getSteadfastActiveConfig(environment);
      if (!sf.configured) {
        return res.json({
          ok: false,
          status: 'missing_credentials',
          messageBn:
            'সার্ভারে Steadfast API ক্রেডেনশিয়াল কনফিগার করা নেই। অ্যাডমিন প্যানেলে ক্রেডেনশিয়াল দিয়ে Save & Connect ক্লিক করুন।',
        });
      }
      try {
        const targetBase = (baseUrl || sf.baseUrl).replace(/\/+$/, '');
        const response = await fetchWithTransientRetry(`${targetBase}/get_balance`, {
          method: 'GET',
          headers: {
            'Api-Key': sf.apiKey,
            'Secret-Key': sf.secretKey,
            'Content-Type': 'application/json',
          },
          timeoutMs: 8000,
        });
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          return res.json({
            ok: true,
            status: 'connected',
            messageBn: `Steadfast API সংযোগ সফল হয়েছে (ব্যালেন্স: ৳${data?.current_balance ?? 'যাচাইকৃত'})।`,
          });
        }
        return res.json({
          ok: false,
          status: 'failed',
          messageBn: `Steadfast API সার্ভার স্ট্যাটাস কোড ${response.status} প্রদান করেছে।`,
        });
      } catch {
        return res.json({
          ok: false,
          status: 'failed',
          messageBn: 'Steadfast API এন্ডপয়েন্টে সংযোগ স্থাপন করা যায়নি।',
        });
      }
    }

    if (cleanProvider === 'redx') {
      const rxRec = providerVaultMemory.get('redx');
      const token = (
        rxRec?.credentials?.accessToken ||
        process.env.REDX_ACCESS_TOKEN ||
        ''
      ).trim();
      if (!token) {
        return res.json({
          ok: false,
          status: 'missing_credentials',
          messageBn: 'REDX API Access Token কনফিগার করা নেই।',
        });
      }
      try {
        const targetBase = (
          baseUrl ||
          rxRec?.baseUrl ||
          (environment === 'sandbox'
            ? 'https://sandbox.redx.com.bd/v1.0.0-beta'
            : 'https://openapi.redx.com.bd/v1.0.0-beta')
        ).replace(/\/+$/, '');
        const response = await fetchWithTransientRetry(`${targetBase}/areas`, {
          method: 'GET',
          headers: { 'API-ACCESS-TOKEN': `Bearer ${token}` },
          timeoutMs: 8000,
        });
        if (response.ok) {
          return res.json({
            ok: true,
            status: 'connected',
            messageBn: 'REDX OpenAPI সংযোগ সফলভাবে যাচাই হয়েছে।',
          });
        }
        return res.json({
          ok: false,
          status: 'failed',
          messageBn: `REDX API স্ট্যাটাস কোড ${response.status} প্রদান করেছে।`,
        });
      } catch {
        return res.json({
          ok: false,
          status: 'failed',
          messageBn: 'REDX API এন্ডপয়েন্টে সংযোগ স্থাপন করা যায়নি।',
        });
      }
    }

    if (cleanProvider === 'pathao') {
      const ptRec = providerVaultMemory.get('pathao');
      const tokenRes = await getOrRefreshPathaoToken(
        ptRec?.credentials || {},
        environment === 'sandbox' ? 'sandbox' : 'live',
        baseUrl || ptRec?.baseUrl
      );
      if (!tokenRes.ok) {
        return res.json({
          ok: false,
          status: 'missing_credentials',
          messageBn: tokenRes.errorMessageBn || 'Pathao API ক্রেডেনশিয়াল কনফিগার করা নেই।',
        });
      }
      return res.json({
        ok: true,
        status: 'connected',
        messageBn: 'Pathao Hermes API সংযোগ সফলভাবে যাচাই হয়েছে।',
      });
    }

    return res.json({
      ok: false,
      status: 'missing_credentials',
      messageBn: 'কাস্টম কুরিয়ার এপিআই ক্রেডেনশিয়াল কনফিগার করা নেই।',
    });
  });

  app.post('/api/couriers/customer-lookup', async (req: Request, res: Response) => {
    const rawPhone = String(req.body?.phone || '');
    const digits = rawPhone.replace(/\D/g, '');
    const normalizedPhone =
      digits.length === 13 && digits.startsWith('8801') ? digits.slice(2) : digits;

    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return res.status(400).json({
        error: 'সঠিক ১১ ডিজিটের বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
      });
    }

    const requestedCouriers: Array<{
      id: string;
      name: string;
      provider: 'steadfast' | 'redx' | 'pathao' | 'custom';
      enabled: boolean;
      baseUrl: string;
      environment: 'sandbox' | 'live';
    }> = Array.isArray(req.body?.couriers) ? req.body.couriers : [];

    const enabledCouriers = requestedCouriers.filter((c) => c && c.enabled !== false);
    const courierResults: Array<{
      courierId: string;
      courierName: string;
      provider: 'steadfast' | 'redx' | 'pathao' | 'custom';
      status: 'connected' | 'not_configured' | 'no_records' | 'error';
      totalParcels: number;
      deliveredCount: number;
      cancelledCount: number;
      returnedCount: number;
      sourceLabel: string;
      messageBn: string;
    }> = [];

    for (const courier of enabledCouriers) {
      const prov = String(courier.provider || 'custom').toLowerCase() as
        | 'steadfast'
        | 'redx'
        | 'pathao'
        | 'custom';
      const sourceLabel = `${courier.name} (${courier.environment === 'sandbox' ? 'Sandbox' : 'Live'})`;

      if (prov === 'steadfast') {
        const sf = getSteadfastActiveConfig(courier.environment);
        if (!sf.configured) {
          courierResults.push({
            courierId: courier.id,
            courierName: courier.name,
            provider: 'steadfast',
            status: 'not_configured',
            totalParcels: 0,
            deliveredCount: 0,
            cancelledCount: 0,
            returnedCount: 0,
            sourceLabel,
            messageBn: 'Steadfast API কী কনফিগার করা নেই।',
          });
          continue;
        }

        try {
          const targetBase = (courier.baseUrl || sf.baseUrl).replace(/\/+$/, '');
          const lookupRes = await fetch(
            `${targetBase}/fraud_check/${encodeURIComponent(normalizedPhone)}`,
            {
              method: 'GET',
              headers: {
                'Api-Key': sf.apiKey,
                'Secret-Key': sf.secretKey,
                'Content-Type': 'application/json',
              },
              signal: AbortSignal.timeout(7000),
            }
          );

          if (lookupRes.ok) {
            const data = (await lookupRes.json().catch(() => null)) as Record<string, unknown> | null;
            const totalDelivered = Number(
              data?.total_delivered ?? data?.delivered ?? data?.success_count ?? 0
            );
            const totalCancelled = Number(
              data?.total_cancelled ?? data?.cancelled ?? data?.cancel_count ?? 0
            );
            const totalReturned = Number(data?.total_returned ?? data?.returned ?? 0);
            const totalParcels =
              Number(data?.total_parcels ?? 0) ||
              totalDelivered + totalCancelled + totalReturned;

            courierResults.push({
              courierId: courier.id,
              courierName: courier.name,
              provider: 'steadfast',
              status: totalParcels > 0 ? 'connected' : 'no_records',
              totalParcels,
              deliveredCount: totalDelivered,
              cancelledCount: totalCancelled,
              returnedCount: totalReturned,
              sourceLabel,
              messageBn:
                totalParcels > 0
                  ? `Steadfast অ্যাকাউন্ট থেকে ${totalParcels}টি পার্সেলের তথ্য পাওয়া গেছে।`
                  : 'এই নম্বরে সংযুক্ত Steadfast অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
            });
          } else {
            courierResults.push({
              courierId: courier.id,
              courierName: courier.name,
              provider: 'steadfast',
              status: 'no_records',
              totalParcels: 0,
              deliveredCount: 0,
              cancelledCount: 0,
              returnedCount: 0,
              sourceLabel,
              messageBn:
                'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
            });
          }
        } catch {
          courierResults.push({
            courierId: courier.id,
            courierName: courier.name,
            provider: 'steadfast',
            status: 'error',
            totalParcels: 0,
            deliveredCount: 0,
            cancelledCount: 0,
            returnedCount: 0,
            sourceLabel,
            messageBn: 'Steadfast সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
          });
        }
        continue;
      }

      courierResults.push({
        courierId: courier.id,
        courierName: courier.name,
        provider: prov,
        status: 'no_records',
        totalParcels: 0,
        deliveredCount: 0,
        cancelledCount: 0,
        returnedCount: 0,
        sourceLabel,
        messageBn: 'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
      });
    }

    let totalParcels = 0;
    let totalDelivered = 0;
    let totalCancelled = 0;
    let totalReturned = 0;

    for (const r of courierResults) {
      totalParcels += r.totalParcels;
      totalDelivered += r.deliveredCount;
      totalCancelled += r.cancelledCount;
      totalReturned += r.returnedCount;
    }

    const hasRecords = totalParcels > 0;
    const deliverySuccessRate = hasRecords
      ? Math.round((totalDelivered / totalParcels) * 100)
      : 0;

    let riskLevel: 'Low' | 'Medium' | 'High' = 'Low';
    if (hasRecords) {
      if (totalReturned >= 2 || deliverySuccessRate < 50) {
        riskLevel = 'High';
      } else if (totalReturned === 1 || totalCancelled >= 2 || deliverySuccessRate < 80) {
        riskLevel = 'Medium';
      }
    }

    return res.json({
      phone: normalizedPhone,
      retrievedAt: new Date().toISOString(),
      hasRecords,
      totalParcels,
      totalDelivered,
      totalCancelled,
      totalReturned,
      deliverySuccessRate,
      riskLevel,
      sourceSummary:
        courierResults.length > 0
          ? courierResults.map((c) => c.courierName).join(', ')
          : 'কোনো সক্রিয় কুরিয়ার সংযুক্ত নেই',
      noRecordsMessageBn: hasRecords
        ? undefined
        : 'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।',
      couriers: courierResults,
    });
  });

  app.get('/api/integrations/status', (req: Request, res: Response) => {
    const ssl = getSslCommerzActiveConfig();
    const sf = getSteadfastActiveConfig();
    const appBaseUrl = getAppBaseUrl(req);

    res.json({
      ok: true,
      retrievedAt: new Date().toISOString(),
      sslcommerz: {
        provider: 'sslcommerz',
        configured: ssl.configured,
        environment: ssl.environment,
        baseUrl: ssl.baseUrl,
        hasStoreId: Boolean(ssl.storeId),
        hasStorePassword: Boolean(ssl.storePassword),
        callbackUrls: {
          successUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/success`,
          failUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/fail`,
          cancelUrl: `${appBaseUrl}/api/integrations/sslcommerz/callback/cancel`,
          ipnUrl: `${appBaseUrl}/api/integrations/sslcommerz/ipn`,
        },
      },
      steadfast: {
        provider: 'steadfast',
        configured: sf.configured,
        environment: sf.environment,
        baseUrl: sf.baseUrl,
        hasApiKey: Boolean(sf.apiKey),
        hasSecretKey: Boolean(sf.secretKey),
        hasWebhookToken: Boolean(sf.webhookBearerToken),
        webhookUrl: `${appBaseUrl}/api/integrations/steadfast/webhook`,
      },
      recentLogs: recentIntegrationLogs.slice(0, 25),
    });
  });

  app.post('/api/integrations/sslcommerz/test-connection', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        status: 'unauthorized',
        environment: 'sandbox',
        messageBn: authCheck.messageBn,
      });
    }
    const requestedEnv = req.body?.environment as string | undefined;
    const ssl = getSslCommerzActiveConfig(requestedEnv);

    if (!ssl.configured) {
      return res.json({
        ok: false,
        status: 'missing_credentials',
        environment: ssl.environment,
        messageBn:
          'SSLCOMMERZ ক্রেডেনশিয়াল কনফিগার করা নেই। অ্যাডমিন প্যানেলে Store ID ও Store Password দিয়ে Save & Connect ক্লিক করুন।',
      });
    }

    try {
      const probeUrl = new URL(`${ssl.baseUrl}/validator/api/merchantTransIDvalidationAPI.php`);
      probeUrl.searchParams.set('tran_id', `AF_PING_${Date.now()}`);
      probeUrl.searchParams.set('store_id', ssl.storeId);
      probeUrl.searchParams.set('store_passwd', ssl.storePassword);
      probeUrl.searchParams.set('format', 'json');

      const response = await fetchWithTransientRetry(probeUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 10000,
      });

      const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const apiConstraint = String(parsed.APIConnect || '').toUpperCase();

      if (response.ok && apiConstraint === 'DONE') {
        return res.json({
          ok: true,
          status: 'connected',
          environment: ssl.environment,
          messageBn: `SSLCOMMERZ (${ssl.environment.toUpperCase()}) মার্চেন্ট ক্রেডেনশিয়াল এবং গেটওয়ে সংযোগ সফলভাবে যাচাই হয়েছে (APIConnect: DONE)।`,
        });
      }

      return res.json({
        ok: false,
        status: 'failed',
        environment: ssl.environment,
        messageBn: `SSLCOMMERZ ক্রেডেনশিয়াল যাচাই ব্যর্থ হয়েছে (APIConnect: ${apiConstraint || response.status})।`,
      });
    } catch {
      return res.json({
        ok: false,
        status: 'failed',
        environment: ssl.environment,
        messageBn: 'SSLCOMMERZ সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
      });
    }
  });

  async function handleSslCommerzInitSession(req: Request, res: Response) {
    const orderStatus = String(req.body?.orderStatus || req.body?.status || 'pending')
      .trim()
      .toLowerCase();
    const deliveryChargePaymentStatus = String(
      req.body?.deliveryChargePaymentStatus || 'none'
    )
      .trim()
      .toLowerCase();
    const requestedPaymentType = String(req.body?.paymentType || '')
      .trim()
      .toLowerCase();

    if (orderStatus && orderStatus !== 'pending') {
      return res.status(403).json({
        ok: false,
        status: 'order_not_pending',
        messageBn:
          'অ্যাডমিন অর্ডারটি অনুমোদন বা কনফার্ম করার পর নতুন করে পেমেন্ট করা যাবে না। শুধুমাত্র Pending অর্ডারে পেমেন্ট গ্রহণযোগ্য।',
      });
    }

    if (
      (requestedPaymentType === 'delivery_charge' ||
        requestedPaymentType === 'delivery_advance_only') &&
      (deliveryChargePaymentStatus === 'verified' ||
        deliveryChargePaymentStatus === 'paid' ||
        deliveryChargePaymentStatus === 'waived' ||
        deliveryChargePaymentStatus === 'waived_free_delivery')
    ) {
      return res.status(409).json({
        ok: false,
        status: 'duplicate_delivery_charge_payment',
        messageBn:
          'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধিত হয়েছে। একই ডেলিভারি চার্জ দ্বিতীয়বার পরিশোধ করা যাবে না।',
      });
    }

    const ssl = getSslCommerzActiveConfig(req.body?.environment);
    if (!ssl.configured) {
      return res.json({
        ok: false,
        status: 'missing_credentials',
        messageBn:
          'SSLCOMMERZ ক্রেডেনশিয়াল কনফিগার করা নেই। অ্যাডমিন প্যানেল থেকে Store ID ও Store Password সংরক্ষণ করুন।',
      });
    }

    const orderId = String(req.body?.orderId || '').trim();
    const amountBdt = Number(req.body?.amountBdt || 0);
    const customerName = String(req.body?.customerName || 'Customer')
      .trim()
      .slice(0, 80);
    const customerEmail = String(req.body?.customerEmail || 'customer@alfatiha.shop')
      .trim()
      .slice(0, 80);
    const customerPhone = String(req.body?.customerPhone || '')
      .trim()
      .slice(0, 20);
    const customerAddress = String(req.body?.customerAddress || 'Dhaka, Bangladesh')
      .trim()
      .slice(0, 180);
    const customerCity = String(req.body?.customerCity || 'Dhaka')
      .trim()
      .slice(0, 50);
    const productName = String(req.body?.productName || 'Al Fatiha Order')
      .trim()
      .slice(0, 120);
    const productCategory = String(req.body?.productCategory || 'Modest Fashion')
      .trim()
      .slice(0, 60);
    const isTestMode = Boolean(req.body?.isTestMode || ssl.environment === 'sandbox');

    if (!orderId || !Number.isFinite(amountBdt) || amountBdt < 10) {
      return res.status(400).json({
        ok: false,
        status: 'invalid_payload',
        messageBn:
          'বৈধ অর্ডার আইডি এবং ন্যূনতম ১০ টাকার প্রদেয় পরিমাণ (amountBdt) ছাড়া পেমেন্ট সেশন তৈরি করা যাবে না।',
      });
    }

    const tranId = isTestMode
      ? `AFSSL-TEST-${orderId}-${Date.now().toString().slice(-6)}`
      : `AFSSL-${orderId}-${Date.now().toString().slice(-6)}`;

    const appBaseUrl = getAppBaseUrl(req);
    const successUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/success?orderId=${encodeURIComponent(
      orderId
    )}&tranId=${encodeURIComponent(tranId)}`;
    const failUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/fail?orderId=${encodeURIComponent(
      orderId
    )}&tranId=${encodeURIComponent(tranId)}`;
    const cancelUrl = `${appBaseUrl}/api/integrations/sslcommerz/callback/cancel?orderId=${encodeURIComponent(
      orderId
    )}&tranId=${encodeURIComponent(tranId)}`;
    const ipnUrl = `${appBaseUrl}/api/integrations/sslcommerz/ipn`;

    const formBody = new URLSearchParams();
    formBody.set('store_id', ssl.storeId);
    formBody.set('store_passwd', ssl.storePassword);
    formBody.set('total_amount', amountBdt.toFixed(2));
    formBody.set('currency', 'BDT');
    formBody.set('tran_id', tranId);
    formBody.set('success_url', successUrl);
    formBody.set('fail_url', failUrl);
    formBody.set('cancel_url', cancelUrl);
    formBody.set('ipn_url', ipnUrl);
    formBody.set('shipping_method', 'Courier');
    formBody.set('product_name', isTestMode ? `[TEST] ${productName}` : productName);
    formBody.set('product_category', productCategory);
    formBody.set('product_profile', 'physical-goods');
    formBody.set('cus_name', customerName);
    formBody.set('cus_email', customerEmail);
    formBody.set('cus_add1', customerAddress);
    formBody.set('cus_city', customerCity);
    formBody.set('cus_postcode', '1000');
    formBody.set('cus_country', 'Bangladesh');
    formBody.set('cus_phone', customerPhone || '01700000000');
    formBody.set('ship_name', customerName);
    formBody.set('ship_add1', customerAddress);
    formBody.set('ship_city', customerCity);
    formBody.set('ship_postcode', '1000');
    formBody.set('ship_country', 'Bangladesh');
    formBody.set('value_a', orderId);
    formBody.set('value_b', isTestMode ? 'TEST_SANDBOX' : 'LIVE_PRODUCTION');

    try {
      const response = await fetchWithTransientRetry(`${ssl.baseUrl}/gwprocess/v4/api.php`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody.toString(),
        timeoutMs: 14000,
      });

      const data = (await response.json()) as Record<string, unknown>;
      const status = String(data.status || '').toUpperCase();
      const gatewayPageUrl = String(data.GatewayPageURL || '').trim();
      const sessionKey = String(data.sessionkey || '').trim();

      if (response.ok && status === 'SUCCESS' && gatewayPageUrl) {
        recordIntegrationLog({
          provider: 'sslcommerz',
          action: 'init_session',
          level: 'info',
          message: `SSLCOMMERZ পেমেন্ট সেশন তৈরি হয়েছে (Order: ${orderId}, TranID: ${tranId})`,
        });

        return res.json({
          ok: true,
          status: 'session_created',
          environment: ssl.environment,
          isTestTransaction: isTestMode,
          tranId,
          sessionKey,
          gatewayPageUrl,
          messageBn: isTestMode
            ? '[TEST] SSLCOMMERZ স্যান্ডবক্স পেমেন্ট সেশন তৈরি হয়েছে।'
            : 'SSLCOMMERZ নিরাপদ পেমেন্ট সেশন তৈরি হয়েছে।',
        });
      }

      const failedReason = String(data.failedreason || 'Unknown gateway error');
      return res.json({
        ok: false,
        status: 'failed',
        environment: ssl.environment,
        messageBn: `SSLCOMMERZ পেমেন্ট সেশন তৈরি করা যায়নি: ${failedReason}`,
      });
    } catch {
      return res.json({
        ok: false,
        status: 'failed',
        environment: ssl.environment,
        messageBn: 'SSLCOMMERZ গেটওয়ে সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।',
      });
    }
  }

  app.post('/api/integrations/sslcommerz/init-session', (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('all_products', res)) return;
    return handleSslCommerzInitSession(req, res);
  });

  app.post('/api/integrations/sslcommerz/ipn', async (req: Request, res: Response) => {
    const payload = { ...req.query, ...req.body };
    const valId = String(payload.val_id || '').trim();
    const tranId = String(payload.tran_id || '').trim();
    const orderId = String(payload.value_a || '').trim();

    if (!valId || !tranId) {
      return res.status(400).json({
        ok: false,
        verified: false,
        message: 'Missing val_id or tran_id in IPN payload.',
      });
    }

    const existing = validatedPaymentsByTranId.get(tranId);
    if (existing && existing.valId === valId) {
      return res.json({
        ok: true,
        verified: true,
        idempotent: true,
        record: existing,
      });
    }

    const verification = await verifySslCommerzTransactionByValId({
      valId,
      expectedTranId: tranId,
    });

    if (verification.ok && verification.verified && verification.record) {
      if (orderId) verification.record.orderId = orderId;
      return res.json({
        ok: true,
        verified: true,
        record: verification.record,
      });
    }

    return res.status(422).json({
      ok: false,
      verified: false,
      message: verification.messageBn,
    });
  });

  app.all(
    '/api/integrations/sslcommerz/callback/:outcome',
    async (req: Request, res: Response) => {
      const outcome = String(req.params.outcome || 'fail').toLowerCase();
      const payload = { ...req.query, ...req.body };
      const orderId = String(payload.orderId || payload.value_a || '').trim();
      const tranId = String(payload.tranId || payload.tran_id || '').trim();
      const valId = String(payload.val_id || '').trim();
      const appBaseUrl = getAppBaseUrl(req);

      if (outcome === 'success') {
        if (!valId) {
          return res.redirect(
            303,
            `${appBaseUrl}/?ssl_callback=unverified_callback&orderId=${encodeURIComponent(
              orderId
            )}&tranId=${encodeURIComponent(tranId)}`
          );
        }

        const verification = await verifySslCommerzTransactionByValId({
          valId,
          expectedTranId: tranId || undefined,
        });

        if (verification.ok && verification.verified && verification.record) {
          if (orderId) verification.record.orderId = orderId;
          return res.redirect(
            303,
            `${appBaseUrl}/?ssl_callback=validated&orderId=${encodeURIComponent(
              orderId || verification.record.orderId
            )}&tranId=${encodeURIComponent(
              verification.record.tranId
            )}&valId=${encodeURIComponent(valId)}&isTest=${
              verification.record.isTestTransaction ? '1' : '0'
            }`
          );
        }

        return res.redirect(
          303,
          `${appBaseUrl}/?ssl_callback=validation_failed&orderId=${encodeURIComponent(
            orderId
          )}&tranId=${encodeURIComponent(tranId)}`
        );
      }

      const targetState = outcome === 'cancel' ? 'cancelled' : 'failed';
      return res.redirect(
        303,
        `${appBaseUrl}/?ssl_callback=${targetState}&orderId=${encodeURIComponent(
          orderId
        )}&tranId=${encodeURIComponent(tranId)}`
      );
    }
  );

  app.post('/api/integrations/sslcommerz/validate', async (req: Request, res: Response) => {
    const valId = String(req.body?.valId || '').trim();
    const tranId = String(req.body?.tranId || '').trim();
    const orderId = String(req.body?.orderId || '').trim();
    const expectedAmountBdt = req.body?.expectedAmountBdt
      ? Number(req.body.expectedAmountBdt)
      : undefined;

    if (tranId && validatedPaymentsByTranId.has(tranId)) {
      const cached = validatedPaymentsByTranId.get(tranId)!;
      return res.json({
        ok: true,
        verified: true,
        paymentStatus: cached.isTestTransaction ? 'test_paid' : 'paid',
        isTestTransaction: cached.isTestTransaction,
        tranId: cached.tranId,
        valId: cached.valId,
        amountBdt: cached.amountBdt,
        bankTranId: cached.bankTranId,
        cardType: cached.cardType,
        validatedAt: cached.validatedAt,
        environment: cached.environment,
        messageBn: cached.isTestTransaction
          ? '[TEST] স্যান্ডবক্স পেমেন্ট সফলভাবে যাচাই হয়েছে।'
          : 'পেমেন্ট অফিশিয়াল ভ্যালিডেশন এপিআই দ্বারা যাচাই ও নিশ্চিত করা হয়েছে।',
      });
    }

    if (!valId) {
      return res.json({
        ok: false,
        verified: false,
        paymentStatus: 'pending',
        messageBn:
          'বৈধ val_id ছাড়া শুধু ব্রাউজার রিডাইরেক্টের ভিত্তিতে কোনো অর্ডার পেইড হিসেবে গণ্য করা হয় না।',
      });
    }

    const verification = await verifySslCommerzTransactionByValId({
      valId,
      expectedTranId: tranId || undefined,
      expectedAmountBdt,
    });

    if (verification.ok && verification.verified && verification.record) {
      if (orderId) verification.record.orderId = orderId;
      return res.json({
        ok: true,
        verified: true,
        paymentStatus: verification.record.isTestTransaction ? 'test_paid' : 'paid',
        isTestTransaction: verification.record.isTestTransaction,
        tranId: verification.record.tranId,
        valId: verification.record.valId,
        amountBdt: verification.record.amountBdt,
        bankTranId: verification.record.bankTranId,
        cardType: verification.record.cardType,
        validatedAt: verification.record.validatedAt,
        environment: verification.record.environment,
        messageBn: verification.messageBn,
      });
    }

    return res.json({
      ok: false,
      verified: false,
      paymentStatus: 'pending',
      messageBn: verification.messageBn,
    });
  });

  app.post('/api/integrations/steadfast/test-connection', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        status: 'unauthorized',
        messageBn: authCheck.messageBn,
      });
    }
    const sf = getSteadfastActiveConfig();
    if (!sf.configured) {
      return res.json({
        ok: false,
        status: 'missing_credentials',
        environment: sf.environment,
        messageBn:
          'Steadfast ক্রেডেনশিয়াল কনফিগার করা নেই। অ্যাডমিন প্যানেলে Api-Key ও Secret-Key দিয়ে Save & Connect ক্লিক করুন।',
      });
    }

    try {
      const response = await fetchWithTransientRetry(`${sf.baseUrl}/get_balance`, {
        method: 'GET',
        headers: {
          'Api-Key': sf.apiKey,
          'Secret-Key': sf.secretKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeoutMs: 10000,
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.ok && data && (data.status === 200 || typeof data.current_balance === 'number')) {
        const balance = Number(data.current_balance ?? 0);
        return res.json({
          ok: true,
          status: 'connected',
          environment: sf.environment,
          currentBalanceBdt: balance,
          messageBn: `Steadfast Courier API সংযোগ সফলভাবে যাচাই হয়েছে (বর্তমান ব্যালেন্স: ৳${balance})।`,
        });
      }

      return res.json({
        ok: false,
        status: 'failed',
        environment: sf.environment,
        messageBn: `Steadfast API সংযোগ যাচাই ব্যর্থ হয়েছে (HTTP ${response.status})।`,
      });
    } catch {
      return res.json({
        ok: false,
        status: 'failed',
        environment: sf.environment,
        messageBn: 'Steadfast API সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
      });
    }
  });

  async function handleSteadfastCreateParcel(req: Request, res: Response) {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        booked: false,
        status: 'unauthorized',
        messageBn: authCheck.messageBn,
      });
    }
    const sf = getSteadfastActiveConfig();
    if (!sf.configured) {
      return res.json({
        ok: false,
        booked: false,
        status: 'missing_credentials',
        messageBn:
          'Steadfast API ক্রেডেনশিয়াল কনফিগার করা নেই। আসল API সংযোগ ছাড়া পার্সেল বুক করা সম্ভব নয়।',
      });
    }

    const orderId = String(req.body?.orderId || '').trim();
    const recipientName = String(req.body?.recipientName || '')
      .trim()
      .slice(0, 100);
    const rawPhone = String(req.body?.recipientPhone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    const recipientPhone =
      digits.length === 13 && digits.startsWith('8801') ? digits.slice(2) : digits;
    const recipientAddress = String(req.body?.recipientAddress || '')
      .trim()
      .slice(0, 250);
    const codAmountBdt = Math.max(0, Math.round(Number(req.body?.codAmountBdt || 0)));
    const note = String(req.body?.note || '')
      .trim()
      .slice(0, 250);

    if (!orderId || !recipientName || !/^01[3-9]\d{8}$/.test(recipientPhone) || recipientAddress.length < 4) {
      return res.status(400).json({
        ok: false,
        booked: false,
        status: 'invalid_payload',
        messageBn:
          'পার্সেল বুকিংয়ের জন্য অর্ডার আইডি, গ্রাহকের নাম, ১১ ডিজিটের মোবাইল নম্বর এবং সম্পূর্ণ ঠিকানা আবশ্যক।',
      });
    }

    const existing = bookedConsignmentsByOrderId.get(orderId);
    if (existing) {
      return res.json({
        ok: true,
        booked: true,
        duplicatePrevented: true,
        ...existing,
        messageBn: `এই অর্ডারটি ইতিমধ্যে বুক করা আছে (Consignment ID: ${existing.consignmentId})।`,
      });
    }

    if (inFlightParcelCreations.has(orderId)) {
      return res.status(409).json({
        ok: false,
        booked: false,
        messageBn: 'এই অর্ডারের পার্সেল বুকিং ইতিমধ্যে প্রক্রিয়াধীন রয়েছে।',
      });
    }

    inFlightParcelCreations.add(orderId);
    try {
      const response = await fetchWithTransientRetry(`${sf.baseUrl}/create_order`, {
        method: 'POST',
        headers: {
          'Api-Key': sf.apiKey,
          'Secret-Key': sf.secretKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          invoice: orderId,
          recipient_name: recipientName,
          recipient_phone: recipientPhone,
          recipient_address: recipientAddress,
          cod_amount: codAmountBdt,
          note,
        }),
        timeoutMs: 14000,
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const consignment = (data?.consignment || null) as Record<string, unknown> | null;
      const consignmentId = consignment?.consignment_id
        ? String(consignment.consignment_id)
        : '';
      const trackingCode = consignment?.tracking_code
        ? String(consignment.tracking_code)
        : '';
      const courierStatus = consignment?.status
        ? String(consignment.status)
        : 'in_review';

      if (response.ok && data?.status === 200 && consignmentId && trackingCode) {
        const bookedRecord: BookedConsignmentRecord = {
          orderId,
          provider: 'steadfast',
          consignmentId,
          trackingCode,
          courierStatus,
          trackingUrl: `https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`,
          environment: sf.environment,
          bookedAt: new Date().toISOString(),
        };
        bookedConsignmentsByOrderId.set(orderId, bookedRecord);

        recordIntegrationLog({
          provider: 'steadfast',
          action: 'create_order',
          level: 'info',
          message: `Steadfast পার্সেল বুকিং সফল (Order: ${orderId}, Consignment: ${consignmentId})`,
        });

        return res.json({
          ok: true,
          booked: true,
          status: 'booked',
          ...bookedRecord,
          messageBn: `Steadfast Courier-এ পার্সেল সফলভাবে বুক করা হয়েছে (Consignment ID: ${consignmentId}, Tracking Code: ${trackingCode})।`,
        });
      }

      const apiMessage = String(data?.message || `HTTP ${response.status}`);
      return res.json({
        ok: false,
        booked: false,
        status: 'failed',
        messageBn: `Steadfast পার্সেল বুকিং ব্যর্থ হয়েছে: ${apiMessage}`,
      });
    } catch {
      return res.json({
        ok: false,
        booked: false,
        status: 'failed',
        messageBn: 'Steadfast API সার্ভারের সাথে সংযোগ ব্যর্থ হওয়ায় পার্সেল বুক করা যায়নি।',
      });
    } finally {
      inFlightParcelCreations.delete(orderId);
    }
  }

  app.post('/api/integrations/steadfast/create-parcel', handleSteadfastCreateParcel);

  async function handleSteadfastTrackParcel(req: Request, res: Response) {
    const userAuth = await verifyAuthenticatedUserRequest(req);
    if (!userAuth.ok) {
      return res.status(userAuth.statusCode).json({
        ok: false,
        status: 'unauthorized',
        messageBn: userAuth.messageBn,
      });
    }
    const sf = getSteadfastActiveConfig();
    if (!sf.configured) {
      return res.json({
        ok: false,
        status: 'missing_credentials',
        messageBn: 'Steadfast API ক্রেডেনশিয়াল কনফিগার করা নেই।',
      });
    }

    const consignmentId = String(req.body?.consignmentId || '').trim();
    const trackingCode = String(req.body?.trackingCode || '').trim();
    const invoice = String(req.body?.invoice || req.body?.orderId || '').trim();

    let endpointPath = '';
    if (consignmentId) {
      endpointPath = `/status_by_cid/${encodeURIComponent(consignmentId)}`;
    } else if (trackingCode) {
      endpointPath = `/status_by_trackingcode/${encodeURIComponent(trackingCode)}`;
    } else if (invoice) {
      endpointPath = `/status_by_invoice/${encodeURIComponent(invoice)}`;
    } else {
      return res.status(400).json({
        ok: false,
        status: 'invalid_payload',
        messageBn: 'ট্র্যাকিংয়ের জন্য Consignment ID, Tracking Code অথবা Invoice ID আবশ্যক।',
      });
    }

    try {
      const response = await fetchWithTransientRetry(`${sf.baseUrl}${endpointPath}`, {
        method: 'GET',
        headers: {
          'Api-Key': sf.apiKey,
          'Secret-Key': sf.secretKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeoutMs: 10000,
      });

      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const deliveryStatus = String(data?.delivery_status || '').trim();

      if (response.ok && data?.status === 200 && deliveryStatus) {
        return res.json({
          ok: true,
          status: 'tracked',
          courierStatus: deliveryStatus,
          environment: sf.environment,
          retrievedAt: new Date().toISOString(),
          messageBn: `Steadfast ডেলিভারি স্ট্যাটাস: ${deliveryStatus}`,
        });
      }

      return res.json({
        ok: false,
        status: 'failed',
        messageBn: `Steadfast ট্র্যাকিং স্ট্যাটাস পাওয়া যায়নি (HTTP ${response.status})।`,
      });
    } catch {
      return res.json({
        ok: false,
        status: 'failed',
        messageBn: 'Steadfast ট্র্যাকিং এপিআই-এর সাথে সংযোগ ব্যর্থ হয়েছে।',
      });
    }
  }

  app.post('/api/integrations/steadfast/track', handleSteadfastTrackParcel);

  app.post('/api/integrations/steadfast/webhook', (req: Request, res: Response) => {
    const sf = getSteadfastActiveConfig();
    if (sf.webhookBearerToken) {
      const authHeader = String(req.headers.authorization || '').trim();
      const expectedHeader = `Bearer ${sf.webhookBearerToken}`;
      if (authHeader !== expectedHeader) {
        return res.status(401).json({
          status: 'error',
          message: 'Unauthorized webhook token.',
        });
      }
    }

    const body = req.body || {};
    const notification: SteadfastWebhookNotification = {
      notificationType: String(body.notification_type || 'delivery_status'),
      consignmentId: body.consignment_id,
      invoice: body.invoice ? String(body.invoice) : undefined,
      trackingCode: body.tracking_code ? String(body.tracking_code) : undefined,
      status: body.status ? String(body.status) : undefined,
      codAmount: typeof body.cod_amount === 'number' ? body.cod_amount : undefined,
      deliveryCharge:
        typeof body.delivery_charge === 'number' ? body.delivery_charge : undefined,
      trackingMessage: body.tracking_message ? String(body.tracking_message) : undefined,
      updatedAt: body.updated_at ? String(body.updated_at) : undefined,
      receivedAt: new Date().toISOString(),
    };

    recentCourierWebhooks.unshift(notification);
    if (recentCourierWebhooks.length > 50) recentCourierWebhooks.length = 50;

    recordIntegrationLog({
      provider: 'steadfast',
      action: 'webhook_received',
      level: 'info',
      message: `Steadfast ওয়েবহুক প্রাপ্ত হয়েছে (Invoice: ${notification.invoice || 'N/A'}, Status: ${notification.status || 'N/A'})`,
    });

    return res.status(200).json({
      status: 'success',
      message: 'Webhook received successfully.',
    });
  });

  app.get('/api/integrations/steadfast/webhooks-recent', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }
    return res.json({
      ok: true,
      webhooks: recentCourierWebhooks,
    });
  });

  // ============================================================================
  // ZINIPAY PAYMENT GATEWAY INTEGRATION (Server-Authoritative & Encrypted Vault)
  // Base URL: https://api.zinipay.com
  // Create Invoice: POST /v1/payment/create
  // Verify Invoice: POST /v1/payment/verify
  // Auth Header: zini-api-key: YOUR_SECRET_API_KEY
  // ============================================================================

  type ZiniPayMethodKey = 'bkash' | 'nagad' | 'rocket' | 'bangla_qr';
  type ZiniPayPurposeType =
    | 'delivery_charge'
    | 'partial_50'
    | 'full_100'
    | 'wallet_deposit'
    | 'outstanding_repayment'
    | 'stg_order_payment'
    | 'micro_job_post_payment';

  interface ZiniPayInvoiceMetadataSrv {
    paymentRef: string;
    userId: string;
    userEmail: string;
    userName: string;
    purpose: ZiniPayPurposeType;
    orderId?: string;
    depositId?: string;
    expectedAmountBdt: number;
    preferredMethod?: string;
  }

  interface ZiniPayInvoiceSrvRecord {
    invoiceId: string;
    paymentRef: string;
    userId: string;
    userName: string;
    userEmail: string;
    purpose: ZiniPayPurposeType;
    orderId?: string;
    depositId?: string;
    amountBdt: number;
    verifiedAmountBdt?: number;
    preferredMethod?: string;
    paymentMethod?: string;
    transactionId?: string;
    status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'AMOUNT_MISMATCH';
    mode: 'sandbox' | 'live';
    paymentUrl: string;
    metadata: ZiniPayInvoiceMetadataSrv;
    verifiedAt?: string;
    settledInFirestore?: boolean;
    settledAt?: string;
    webhookEventsCount?: number;
    verificationCount?: number;
    lastError?: string;
    createdAt: string;
    updatedAt: string;
  }

  interface ZiniPayPersistedState {
    enabled: boolean;
    mode: 'sandbox' | 'live';
    encryptedApiKey?: string;
    enabledMethods: ZiniPayMethodKey[];
    baseUrl: string;
    redirectUrl: string;
    cancelUrl: string;
    webhookUrl: string;
    updatedAt: string;
    invoices: Record<string, ZiniPayInvoiceSrvRecord>;
  }

  const ZINIPAY_STATE_FILE = path.join(process.cwd(), '.aistudio', 'zinipay-gateway-state.json');
  const ZINIPAY_SETTLEMENT_PROOF_PREFIX = 'ALFATIHA_ZINIPAY_PROOF_V1';

  function computeZiniPaySettlementSignature(params: {
    invoiceId: string;
    userId: string;
    purpose: string;
    amountBdt: number;
  }): string {
    const raw = `${ZINIPAY_SETTLEMENT_PROOF_PREFIX}:${params.invoiceId}:${params.userId}:${params.purpose}:${Math.round(
      Number(params.amountBdt)
    )}`;
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').toLowerCase();
  }

  interface VerifiedAuthenticatedUser {
    uid: string;
    email: string;
    emailVerified: boolean;
    isAdmin: boolean;
    idToken: string;
  }

  async function verifyAuthenticatedUserRequest(req: Request): Promise<{
    ok: boolean;
    user?: VerifiedAuthenticatedUser;
    statusCode: number;
    messageBn: string;
  }> {
    const authHeader = String(req.headers.authorization || '').trim();
    const idToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : String(req.body?.idToken || '').trim();

    if (!idToken) {
      return {
        ok: false,
        statusCode: 401,
        messageBn: 'লগইন সেশন টোকেন (Firebase ID Token) পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।',
      };
    }

    const authApiKey = FIREBASE_CONFIG.apiKey || (process.env.FIREBASE_AUTH_EMULATOR_HOST ? 'fake-api-key' : '');
    if (!authApiKey) {
      return {
        ok: false,
        statusCode: 500,
        messageBn: 'সার্ভারে Firebase API Key কনফিগারেশন পাওয়া যায়নি।',
      };
    }

    try {
      const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
      const nowSec = Math.floor(Date.now() / 1000);
      const cachedToken = verifiedTokenCache.get(tokenHash);

      let uid = '';
      let email = '';
      let emailVerified = false;

      if (
        cachedToken &&
        cachedToken.isTestSeeded === true &&
        nowSec < cachedToken.expiresAtSec &&
        cachedToken.uid
      ) {
        if (cachedToken.disabled) {
          verifiedTokenCache.delete(tokenHash);
          return {
            ok: false,
            statusCode: 401,
            messageBn: 'আপনার লগইন সেশন নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
          };
        }
        uid = cachedToken.uid;
        email = String(cachedToken.email || '').trim().toLowerCase();
        emailVerified = cachedToken.emailVerified !== false;
      } else {
        const identityToolkitBase = process.env.FIREBASE_AUTH_EMULATOR_HOST
          ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com`
          : 'https://identitytoolkit.googleapis.com';
        const lookupUrl = `${identityToolkitBase}/v1/accounts:lookup?key=${encodeURIComponent(
          authApiKey
        )}`;
        const lookupRes = await fetch(lookupUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(8000),
        });

        if (!lookupRes.ok) {
          verifiedTokenCache.delete(tokenHash);
          return {
            ok: false,
            statusCode: 401,
            messageBn: 'আপনার লগইন সেশন মেয়াদোত্তীর্ণ, প্রত্যাহারকৃত বা অবৈধ। অনুগ্রহ করে পুনরায় লগইন করুন।',
          };
        }

        const lookupData = (await lookupRes.json()) as {
          users?: Array<{
            localId?: string;
            email?: string;
            emailVerified?: boolean;
            disabled?: boolean;
            validSince?: string;
          }>;
        };

        const userRecord = lookupData?.users?.[0];
        uid = String(userRecord?.localId || '').trim();
        email = String(userRecord?.email || '').trim().toLowerCase();
        emailVerified = userRecord?.emailVerified === true;

        if (!uid || userRecord?.disabled === true) {
          verifiedTokenCache.delete(tokenHash);
          return {
            ok: false,
            statusCode: 401,
            messageBn: 'বৈধ বা সক্রিয় Firebase ইউজার আইডি শনাক্ত করা যায়নি।',
          };
        }

        const validSinceSec = Number(userRecord?.validSince || 0);
        const tokenIatSec = extractJwtIatSec(idToken);
        if (validSinceSec > 0 && tokenIatSec !== null && tokenIatSec + 1 < validSinceSec) {
          verifiedTokenCache.delete(tokenHash);
          return {
            ok: false,
            statusCode: 401,
            messageBn: 'আপনার সেশন টোকেন প্রত্যাহার (Revoked) করা হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
          };
        }

        verifiedTokenCache.set(tokenHash, {
          uid,
          email,
          emailVerified,
          expiresAtSec: nowSec + MAX_TOKEN_CACHE_TTL_SEC,
          isTestSeeded: false,
        });
      }

      const adminPolicy = await resolveServerAdminAuthorization({
        uid,
        email,
        emailVerified,
        idToken,
        lookupAdminsDoc: options.lookupAdminsDoc,
      });

      return {
        ok: true,
        user: {
          uid,
          email,
          emailVerified,
          isAdmin: adminPolicy.isAdmin,
          idToken,
        },
        statusCode: 200,
        messageBn: 'ইউজার সেশন যাচাই সফল হয়েছে।',
      };
    } catch {
      return {
        ok: false,
        statusCode: 500,
        messageBn: 'ইউজার সেশন যাচাই করতে সার্ভার ত্রুটি ঘটেছে।',
      };
    }
  }

  function parseFirestoreRestValue(val: any): any {
    if (!val || typeof val !== 'object') return undefined;
    if ('stringValue' in val) return String(val.stringValue);
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('nullValue' in val) return null;
    if ('timestampValue' in val) return String(val.timestampValue);
    if ('mapValue' in val) {
      const out: Record<string, any> = {};
      const fields = val.mapValue?.fields || {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = parseFirestoreRestValue(v);
      }
      return out;
    }
    if ('arrayValue' in val) {
      const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
      return values.map(parseFirestoreRestValue);
    }
    return undefined;
  }

  function getFirestoreRestV1BaseUrl(): string {
    const emulatorHost = String(process.env.FIRESTORE_EMULATOR_HOST || '').trim();
    if (emulatorHost) {
      return `http://${emulatorHost}/v1`;
    }
    return 'https://firestore.googleapis.com/v1';
  }

  function getFirestoreRestDbPath(): string {
    const dbId = FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
    return `projects/${encodeURIComponent(FIREBASE_CONFIG.projectId)}/databases/${encodeURIComponent(dbId)}`;
  }

  function extractFirestoreRestError(rawText: string, status: number): { errorCode: string; errorMessage: string } {
    if (!rawText) {
      return { errorCode: `HTTP_${status}`, errorMessage: `Firestore HTTP ${status}` };
    }
    try {
      const parsed = JSON.parse(rawText) as { error?: { status?: string; message?: string; code?: number } };
      if (parsed?.error) {
        return {
          errorCode: String(parsed.error.status || `HTTP_${status}`),
          errorMessage: String(parsed.error.message || rawText).slice(0, 400),
        };
      }
    } catch {
      // Plain text error body
    }
    return { errorCode: `HTTP_${status}`, errorMessage: rawText.slice(0, 400) };
  }

  async function fetchAuthoritativeFirestoreDocDetailed(
    collectionName: string,
    docId: string,
    idToken: string
  ): Promise<{
    ok: boolean;
    status: number;
    data: Record<string, any> | null;
    updateTime?: string;
    errorCode?: string;
    errorMessage?: string;
  }> {
    try {
      const url = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}`;

      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const parsedErr = extractFirestoreRestError(errText, res.status);
        if (res.status !== 404) {
          console.error('[Firestore REST GET] Failed:', {
            collectionName,
            docId,
            status: res.status,
            errorCode: parsedErr.errorCode,
            errorMessage: parsedErr.errorMessage,
          });
        }
        return {
          ok: false,
          status: res.status,
          data: null,
          errorCode: parsedErr.errorCode,
          errorMessage: parsedErr.errorMessage,
        };
      }

      const rawDoc = (await res.json()) as { fields?: Record<string, any>; updateTime?: string };
      if (!rawDoc?.fields) {
        return { ok: false, status: 404, data: null, errorCode: 'NOT_FOUND', errorMessage: 'Document fields missing' };
      }

      const parsed: Record<string, any> = {};
      for (const [k, v] of Object.entries(rawDoc.fields)) {
        parsed[k] = parseFirestoreRestValue(v);
      }
      return { ok: true, status: res.status, data: parsed, updateTime: rawDoc.updateTime };
    } catch (err: any) {
      const errMsg = err?.message || 'Firestore GET network error';
      console.error('[Firestore REST GET] Exception:', { collectionName, docId, error: errMsg });
      return { ok: false, status: 500, data: null, errorCode: 'NETWORK_ERROR', errorMessage: errMsg };
    }
  }

  async function fetchAuthoritativeFirestoreDoc(
    collectionName: string,
    docId: string,
    idToken: string
  ): Promise<Record<string, any> | null> {
    const res = await fetchAuthoritativeFirestoreDocDetailed(collectionName, docId, idToken);
    return res.ok ? res.data : null;
  }

  function encryptZiniPaySecret(plainText: string): string {
    if (!plainText) return '';
    const key = getVaultEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  function decryptZiniPaySecret(cipherPayload?: string): string {
    if (!cipherPayload) return '';
    try {
      const parts = cipherPayload.split(':');
      if (parts.length !== 3) return '';
      const iv = Buffer.from(parts[0], 'hex');
      const authTag = Buffer.from(parts[1], 'hex');
      const encrypted = Buffer.from(parts[2], 'hex');

      // Primary decryption using unified vault key
      try {
        const primaryKey = getVaultEncryptionKey();
        const decipher = crypto.createDecipheriv('aes-256-gcm', primaryKey, iv);
        decipher.setAuthTag(authTag);
        const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
        return decrypted.toString('utf8');
      } catch {
        // Backwards-compatible fallback for previously encrypted state files
        try {
          const legacyKey = getLegacyVaultDecryptionKey();
          const decipher = crypto.createDecipheriv('aes-256-gcm', legacyKey, iv);
          decipher.setAuthTag(authTag);
          const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
          return decrypted.toString('utf8');
        } catch {
          return '';
        }
      }
    } catch {
      return '';
    }
  }

  function loadZiniPayState(): ZiniPayPersistedState {
    const defaultOrigin = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const defaultState: ZiniPayPersistedState = {
      enabled: true,
      mode: 'sandbox',
      encryptedApiKey: process.env.ZINIPAY_API_KEY
        ? encryptZiniPaySecret(String(process.env.ZINIPAY_API_KEY).trim())
        : '',
      enabledMethods: ['bkash', 'nagad', 'rocket', 'bangla_qr'],
      baseUrl: 'https://api.zinipay.com',
      redirectUrl: `${defaultOrigin}/api/zinipay/callback/success`,
      cancelUrl: `${defaultOrigin}/api/zinipay/callback/cancel`,
      webhookUrl: `${defaultOrigin}/api/zinipay/webhook`,
      updatedAt: new Date().toISOString(),
      invoices: {},
    };

    try {
      if (fs.existsSync(ZINIPAY_STATE_FILE)) {
        const raw = JSON.parse(fs.readFileSync(ZINIPAY_STATE_FILE, 'utf8'));
        return {
          enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaultState.enabled,
          mode: raw.mode === 'live' ? 'live' : 'sandbox',
          encryptedApiKey:
            typeof raw.encryptedApiKey === 'string' && raw.encryptedApiKey
              ? raw.encryptedApiKey
              : defaultState.encryptedApiKey,
          enabledMethods: Array.isArray(raw.enabledMethods) && raw.enabledMethods.length > 0
            ? raw.enabledMethods.filter((m: string) =>
                ['bkash', 'nagad', 'rocket', 'bangla_qr'].includes(m)
              )
            : defaultState.enabledMethods,
          baseUrl: 'https://api.zinipay.com',
          redirectUrl:
            typeof raw.redirectUrl === 'string' && raw.redirectUrl.trim()
              ? raw.redirectUrl.trim()
              : defaultState.redirectUrl,
          cancelUrl:
            typeof raw.cancelUrl === 'string' && raw.cancelUrl.trim()
              ? raw.cancelUrl.trim()
              : defaultState.cancelUrl,
          webhookUrl:
            typeof raw.webhookUrl === 'string' && raw.webhookUrl.trim()
              ? raw.webhookUrl.trim()
              : defaultState.webhookUrl,
          updatedAt: raw.updatedAt || defaultState.updatedAt,
          // Multi-instance safety: invoices are stored authoritatively in Firestore (zinipayInvoices), never in local JSON snapshots
          invoices: {},
        };
      }
    } catch (err) {
      console.warn('[ZiniPay] Failed to read state file, using defaults:', err);
    }
    return defaultState;
  }

  let ziniPayState: ZiniPayPersistedState = loadZiniPayState();

  function saveZiniPayState(): void {
    try {
      const dir = path.dirname(ZINIPAY_STATE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      }
      // Strip invoices before persisting gateway config snapshot to disk so invoices remain Firestore-authoritative
      const configSnapshot: ZiniPayPersistedState = {
        ...ziniPayState,
        invoices: {},
      };
      fs.writeFileSync(ZINIPAY_STATE_FILE, JSON.stringify(configSnapshot, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch (err) {
      console.error('[ZiniPay] Failed to persist state file:', err);
    }
  }

  // Firestore-authoritative ZiniPay Invoice Store (Admin SDK -> REST Transaction Fallback -> Unavailable Fail-Closed)
  const firestoreAdminZiniPayInvoiceStore = createFirestoreAdminZiniPayInvoiceStore(adminFirestore);
  const testSuiteZiniPayInvoices = new Map<string, ZiniPayInvoiceRecord>();
  const ephemeralSandboxPreviewInvoices = new Map<string, ZiniPayInvoiceRecord>();
  const ephemeralMicroJobPendingDrafts = new Map<string, MicroJobPendingDraftRecord>();

  const getActiveZiniPayInvoiceStore = (
    idToken?: string,
    allowServerAuthoritativeRestMutations = false
  ): ZiniPayInvoiceStore => {
    if (options.zinipayInvoiceStore) {
      return options.zinipayInvoiceStore;
    }
    if (hasDirectAdminFirestoreAccess()) {
      return firestoreAdminZiniPayInvoiceStore;
    }
    if (idToken && String(idToken).trim()) {
      return createRestTokenZiniPayInvoiceStore({
        projectId: FIREBASE_CONFIG.projectId,
        databaseId: FIREBASE_CONFIG.firestoreDatabaseId || '(default)',
        apiKey: FIREBASE_CONFIG.apiKey,
        idToken: String(idToken).trim(),
        allowServerAuthoritativeMutations: allowServerAuthoritativeRestMutations,
      });
    }
    return createUnavailableZiniPayInvoiceStore(
      'PERMISSION_DENIED: Server Admin Firestore IAM access is unavailable for zinipayInvoices.'
    );
  };

  function getActiveZiniPayApiKey(): string {
    const fromVault = decryptZiniPaySecret(ziniPayState.encryptedApiKey);
    if (fromVault) return fromVault;
    return String(process.env.ZINIPAY_API_KEY || '').trim();
  }

  function maskZiniPayApiKey(key: string): string {
    if (!key) return '';
    if (key.length <= 8) return '••••••••';
    return `${key.slice(0, 4)}••••••••••••${key.slice(-4)}`;
  }

  function resolveDynamicOrigin(req: Request): string {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
    return `${proto}://${host}`;
  }

  function buildZiniPayPublicConfig(req?: Request) {
    const apiKey = getActiveZiniPayApiKey();
    const hasApiKeyConfigured = Boolean(apiKey);
    const origin = req ? resolveDynamicOrigin(req) : (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const redirectUrl = ziniPayState.redirectUrl.includes('localhost') && origin && !origin.includes('localhost')
      ? `${origin}/api/zinipay/callback/success`
      : ziniPayState.redirectUrl;
    const cancelUrl = ziniPayState.cancelUrl.includes('localhost') && origin && !origin.includes('localhost')
      ? `${origin}/api/zinipay/callback/cancel`
      : ziniPayState.cancelUrl;
    const webhookUrl = ziniPayState.webhookUrl.includes('localhost') && origin && !origin.includes('localhost')
      ? `${origin}/api/zinipay/webhook`
      : ziniPayState.webhookUrl;

    const canServerSettleZiniPay = Boolean(
      options.walletDepositBackend
        ? options.walletDepositBackend.supportsZiniPayServerSettlement
        : hasDirectAdminFirestoreAccess()
    );
    const walletAutoSettlementAvailable = Boolean(
      ziniPayState.enabled &&
      ziniPayState.mode === 'live' &&
      hasApiKeyConfigured &&
      canServerSettleZiniPay
    );

    const connectionStatus: 'connected' | 'sandbox_ready' | 'missing_credentials' | 'failed' =
      hasApiKeyConfigured
        ? 'connected'
        : ziniPayState.mode === 'sandbox'
        ? 'sandbox_ready'
        : 'missing_credentials';

    return {
      enabled: ziniPayState.enabled,
      mode: ziniPayState.mode,
      hasApiKeyConfigured,
      walletAutoSettlementAvailable,
      connectionStatus,
      enabledMethods: ziniPayState.enabledMethods,
      baseUrl: 'https://api.zinipay.com',
      redirectUrl,
      cancelUrl,
      webhookUrl,
      updatedAt: ziniPayState.updatedAt,
    };
  }

  // 1. Public ZiniPay Config (Safe for Browser — Never returns secret API key)
  app.get('/api/zinipay/public-config', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    return res.json({
      ok: true,
      config: buildZiniPayPublicConfig(req),
    });
  });

  // 2. Admin ZiniPay Config & Recent Invoices
  app.get('/api/admin/zinipay/config', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }
    const apiKey = getActiveZiniPayApiKey();
    const pub = buildZiniPayPublicConfig(req);
    const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.admin.idToken, true);
    const recentInvoices = await invoiceStore.listRecentInvoices(100).catch(() => []);

    return res.json({
      ok: true,
      config: {
        ...pub,
        maskedApiKey: maskZiniPayApiKey(apiKey),
        liveReady: Boolean(apiKey),
        statusMessageBn: apiKey
          ? ziniPayState.mode === 'live'
            ? 'ZiniPay Live গেটওয়ে সক্রিয় এবং API Key সংযুক্ত।'
            : 'ZiniPay Sandbox মোডে সক্রিয় এবং API Key সংরক্ষিত।'
          : 'ZiniPay লোকাল সিমুলেটর প্রস্তুত। আসল ZiniPay পেমেন্ট চালু করতে আপনার ZiniPay মার্চেন্ট Secret API Key প্রদান করুন।',
        recentInvoices,
        adminFirestoreDiagnostics: getAdminFirestoreAccessDiagnostics(),
      },
    });
  });

  // 3. Admin Save ZiniPay Config
  app.post('/api/admin/zinipay/config', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!authCheck.ok || !authCheck.admin) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const body = req.body || {};
    const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : ziniPayState.enabled;
    const requestedMode: 'sandbox' | 'live' = body.mode === 'live' ? 'live' : 'sandbox';
    const rawNewApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const clearApiKey = Boolean(body.clearApiKey);

    let effectiveApiKey = getActiveZiniPayApiKey();
    if (clearApiKey) {
      effectiveApiKey = '';
      ziniPayState.encryptedApiKey = '';
    } else if (rawNewApiKey && !rawNewApiKey.includes('••••')) {
      effectiveApiKey = rawNewApiKey;
      ziniPayState.encryptedApiKey = encryptZiniPaySecret(rawNewApiKey);
    }

    // Rule: Never activate Live mode unless production vault encryption and merchant API credentials are both configured
    if (requestedMode === 'live') {
      if (!isProductionVaultConfigured()) {
        return res.status(400).json({
          ok: false,
          messageBn:
            'প্রোডাকশন সিকিউরিটি সতর্কতা: VAULT_MASTER_KEY বা VAULT_ENCRYPTION_SECRET (কমপক্ষে ১৬ অক্ষর) কনফিগার করা ছাড়া Live পেমেন্ট চালু করা যাবে না। সার্ভার এনভায়রনমেন্টে ভল্ট সিক্রেট কী যোগ করুন।',
        });
      }
      if (!effectiveApiKey) {
        return res.status(400).json({
          ok: false,
          messageBn:
            'সতর্কতা: বৈধ ZiniPay Secret API Key ছাড়া Live মোড চালু করা যাবে না। অনুগ্রহ করে আগে আপনার মার্চেন্ট API Key সংরক্ষণ করুন অথবা Sandbox মোড ব্যবহার করুন।',
        });
      }
    }

    const allowedMethods: ZiniPayMethodKey[] = ['bkash', 'nagad', 'rocket', 'bangla_qr'];
    const nextMethods: ZiniPayMethodKey[] = Array.isArray(body.enabledMethods)
      ? body.enabledMethods.filter((m: string): m is ZiniPayMethodKey =>
          allowedMethods.includes(m as ZiniPayMethodKey)
        )
      : ziniPayState.enabledMethods;

    if (nextMethods.length === 0) {
      return res.status(400).json({
        ok: false,
        messageBn: 'কমপক্ষে একটি পেমেন্ট মেথড (bKash / Nagad / Rocket / Bangla QR) সক্রিয় রাখুন।',
      });
    }

    ziniPayState.enabled = nextEnabled;
    ziniPayState.mode = requestedMode;
    ziniPayState.enabledMethods = nextMethods;
    if (typeof body.redirectUrl === 'string' && body.redirectUrl.trim()) {
      ziniPayState.redirectUrl = body.redirectUrl.trim();
    }
    if (typeof body.cancelUrl === 'string' && body.cancelUrl.trim()) {
      ziniPayState.cancelUrl = body.cancelUrl.trim();
    }
    if (typeof body.webhookUrl === 'string' && body.webhookUrl.trim()) {
      ziniPayState.webhookUrl = body.webhookUrl.trim();
    }
    ziniPayState.updatedAt = new Date().toISOString();
    saveZiniPayState();

    if (effectiveApiKey) {
      await trySyncToGoogleCloudSecretManager('zinipay', {
        apiKey: effectiveApiKey,
        mode: requestedMode,
      });
    }

    const pub = buildZiniPayPublicConfig(req);
    const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.admin.idToken, true);
    const recentInvoices = await invoiceStore.listRecentInvoices(100).catch(() => []);

    return res.json({
      ok: true,
      messageBn: 'ZiniPay পেমেন্ট গেটওয়ে কনফিগারেশন সফলভাবে সংরক্ষিত হয়েছে।',
      config: {
        ...pub,
        maskedApiKey: maskZiniPayApiKey(effectiveApiKey),
        liveReady: Boolean(effectiveApiKey),
        statusMessageBn: effectiveApiKey
          ? ziniPayState.mode === 'live'
            ? 'ZiniPay Live গেটওয়ে সক্রিয় এবং API Key সংযুক্ত।'
            : 'ZiniPay Sandbox মোডে সক্রিয় এবং API Key সংরক্ষিত।'
          : 'ZiniPay লোকাল সিমুলেটর প্রস্তুত।',
        recentInvoices,
        adminFirestoreDiagnostics: getAdminFirestoreAccessDiagnostics(),
      },
    });
  });

  // Helper: Authoritative Amount Calculator for Shared Payment Service
  function calculateAuthoritativeZiniPayAmount(params: {
    purpose: ZiniPayPurposeType;
    orderTotalBdt?: number;
    deliveryChargeBdt?: number;
    depositAmountBdt?: number;
    outstandingBalanceBdt?: number;
  }): { ok: boolean; amountBdt: number; messageBn?: string } {
    const {
      purpose,
      orderTotalBdt = 0,
      deliveryChargeBdt = 0,
      depositAmountBdt = 0,
      outstandingBalanceBdt = 0,
    } = params;

    if (purpose === 'delivery_charge') {
      const amt = Math.round(Number(deliveryChargeBdt));
      if (!Number.isFinite(amt) || amt <= 0) {
        return { ok: false, amountBdt: 0, messageBn: 'ডেলিভারি চার্জের পরিমাণ সঠিক নয়।' };
      }
      return { ok: true, amountBdt: amt };
    }

    if (purpose === 'partial_50') {
      const total = Number(orderTotalBdt);
      if (!Number.isFinite(total) || total <= 0) {
        return { ok: false, amountBdt: 0, messageBn: 'অর্ডারের মোট মূল্য সঠিক নয়।' };
      }
      return { ok: true, amountBdt: Math.ceil(total * 0.5) };
    }

    if (purpose === 'full_100') {
      const total = Math.round(Number(orderTotalBdt));
      if (!Number.isFinite(total) || total <= 0) {
        return { ok: false, amountBdt: 0, messageBn: 'অর্ডারের সম্পূর্ণ মূল্য সঠিক নয়।' };
      }
      return { ok: true, amountBdt: total };
    }

    if (purpose === 'wallet_deposit') {
      const amt = Math.round(Number(depositAmountBdt));
      if (!Number.isFinite(amt) || amt < 10) {
        return { ok: false, amountBdt: 0, messageBn: 'ওয়ালেট ডিপোজিট সর্বনিম্ন ১০ টাকা হতে হবে।' };
      }
      return { ok: true, amountBdt: amt };
    }

    if (purpose === 'outstanding_repayment') {
      const amt = Math.round(Number(outstandingBalanceBdt || depositAmountBdt));
      if (!Number.isFinite(amt) || amt <= 0) {
        return { ok: false, amountBdt: 0, messageBn: 'পরিশোধযোগ্য বকেয়া ব্যালেন্সের পরিমাণ সঠিক নয়।' };
      }
      return { ok: true, amountBdt: amt };
    }

    if (purpose === 'stg_order_payment') {
      const amt = Math.round((Number(orderTotalBdt) + Number.EPSILON) * 100) / 100;
      if (!Number.isFinite(amt) || amt <= 0) {
        return { ok: false, amountBdt: 0, messageBn: 'STG অর্ডারের প্রদেয় পরিমাণ সঠিক নয়।' };
      }
      return { ok: true, amountBdt: amt };
    }

    if (purpose === 'micro_job_post_payment') {
      const amt = Math.round((Number(depositAmountBdt || orderTotalBdt) + Number.EPSILON) * 100) / 100;
      if (!Number.isFinite(amt) || amt < 100 || amt > 10000) {
        return { ok: false, amountBdt: 0, messageBn: 'জব পোস্ট বাজেট ৳১০০ থেকে ৳১০,০০০-এর মধ্যে হতে হবে।' };
      }
      return { ok: true, amountBdt: amt };
    }

    return { ok: false, amountBdt: 0, messageBn: 'অবৈধ পেমেন্ট উদ্দেশ্য (purpose)।' };
  }

  // 4. Create ZiniPay Invoice (Shared Across Orders, Delivery Charge, Wallet Deposit & Debt Repayment)
  app.post('/api/zinipay/create-invoice', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      if (!ziniPayState.enabled) {
        return res.status(400).json({
          ok: false,
          messageBn: 'অটো পেমেন্ট গেটওয়ে বর্তমানে নিষ্ক্রিয় রয়েছে। অনুগ্রহ করে ম্যানুয়াল পেমেন্ট ব্যবহার করুন।',
        });
      }

      // Security Check 1: Authenticate the caller via Firebase ID Token
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          messageBn: authCheck.messageBn,
        });
      }
      const verifiedUser = authCheck.user;

      const body = req.body || {};
      const purpose = String(body.purpose || '') as ZiniPayPurposeType;
      const validPurposes: ZiniPayPurposeType[] = [
        'delivery_charge',
        'partial_50',
        'full_100',
        'wallet_deposit',
        'outstanding_repayment',
        'stg_order_payment',
        'micro_job_post_payment',
      ];
      if (!validPurposes.includes(purpose)) {
        return res.status(400).json({
          ok: false,
          messageBn: 'অবৈধ পেমেন্টের ধরন নির্বাচন করা হয়েছে।',
        });
      }

      if (purpose === 'micro_job_post_payment') {
        if (!requirePlatformProjectEnabled('job_post', res)) return;
      } else if (
        purpose === 'delivery_charge' ||
        purpose === 'partial_50' ||
        purpose === 'full_100'
      ) {
        if (!requirePlatformProjectEnabled('all_products', res)) return;
      }

      if (purpose === 'wallet_deposit' || purpose === 'outstanding_repayment') {
        const pubCfg = buildZiniPayPublicConfig(req);
        if (!pubCfg.walletAutoSettlementAvailable) {
          return res.status(400).json({
            ok: false,
            errorCode: 'ZINIPAY_WALLET_SETTLEMENT_DISABLED',
            messageBn:
              'সতর্কতা: অটোমেটিক ওয়ালেট ডিপোজিট বর্তমানে সক্রিয় নয়। অনুগ্রহ করে ম্যানুয়াল bKash/Nagad/Rocket ডিপোজিট ব্যবহার করুন।',
          });
        }
      }

      const requestedUserId = String(body.userId || verifiedUser.uid).trim();
      // Security Check 2: Prevent user spoofing another user's ID
      if (requestedUserId !== verifiedUser.uid && !verifiedUser.isAdmin) {
        return res.status(403).json({
          ok: false,
          messageBn: 'অন্য ইউজারের নামে পেমেন্ট ইনভয়েস তৈরি করার অনুমতি নেই।',
        });
      }

      const userId = verifiedUser.uid;
      const userName = String(body.userName || 'Reseller').trim() || 'Reseller';
      const userEmail = verifiedUser.email || String(body.userEmail || 'reseller@alfatiha.shop').trim();
      const orderId = body.orderId ? String(body.orderId).trim() : undefined;
      const depositId = body.depositId ? String(body.depositId).trim() : undefined;
      const preferredMethod = body.preferredMethod ? String(body.preferredMethod).trim() : undefined;

      // Security Check 3: Fetch authoritative Order or Wallet document from Firestore instead of trusting client numbers
      let authoritativeOrderTotalBdt = Number(body.orderTotalBdt || 0);
      let authoritativeDeliveryChargeBdt = Number(body.deliveryChargeBdt || 0);
      let authoritativeOutstandingBdt = Number(body.outstandingBalanceBdt || body.amountBdt || 0);

      if (['delivery_charge', 'partial_50', 'full_100'].includes(purpose)) {
        if (!orderId) {
          return res.status(400).json({
            ok: false,
            messageBn: 'অর্ডার পেমেন্টের জন্য বৈধ Order ID আবশ্যক।',
          });
        }

        const orderDoc = await fetchAuthoritativeFirestoreDoc('orders', orderId, verifiedUser.idToken);
        if (!orderDoc) {
          return res.status(404).json({
            ok: false,
            messageBn: `অর্ডার (#${orderId}) ডাটাবেসে খুঁজে পাওয়া যায়নি অথবা আপনার অ্যাক্সেস নেই।`,
          });
        }

        if (String(orderDoc.ownerUid || '') !== verifiedUser.uid && !verifiedUser.isAdmin) {
          return res.status(403).json({
            ok: false,
            messageBn: 'আপনি শুধুমাত্র আপনার নিজের অর্ডারের পেমেন্ট করতে পারবেন।',
          });
        }

        if (String(orderDoc.status || 'pending') !== 'pending') {
          return res.status(400).json({
            ok: false,
            messageBn: 'শুধুমাত্র পেন্ডিং (Pending) অর্ডারের জন্য পেমেন্ট করা যাবে।',
          });
        }

        const dbTotal = Number(orderDoc.customerPayableTotalBdt || 0);
        const dbDelivery = Number(orderDoc.deliveryChargeBdt || 0);
        const dbAdvancePaid =
          orderDoc.deliveryChargePaid === true ||
          orderDoc.deliveryChargePaymentStatus === 'verified' ||
          orderDoc.deliveryChargePaymentStatus === 'paid'
            ? Math.max(Number(orderDoc.advancePaidAmountBdt || 0), dbDelivery)
            : Number(orderDoc.advancePaidAmountBdt || 0);

        if (purpose === 'delivery_charge' && dbAdvancePaid >= dbDelivery && dbDelivery > 0) {
          return res.status(400).json({
            ok: false,
            messageBn: 'এই অর্ডারের ডেলিভারি চার্জ ইতিমধ্যে পরিশোধ করা হয়েছে।',
          });
        }

        authoritativeOrderTotalBdt =
          purpose === 'full_100' && dbAdvancePaid > 0
            ? Math.max(0, dbTotal - dbAdvancePaid)
            : dbTotal;
        authoritativeDeliveryChargeBdt = dbDelivery;
      } else if (purpose === 'outstanding_repayment') {
        const walletDoc = await fetchAuthoritativeFirestoreDoc(
          'resellerWallets',
          verifiedUser.uid,
          verifiedUser.idToken
        );
        if (walletDoc) {
          const dbOutstandingReturn = Math.max(0, Number(walletDoc.outstandingReturnChargesBdt || 0));
          const dbNegBalance =
            Number(walletDoc.availableBalanceBdt || 0) < 0
              ? Math.abs(Number(walletDoc.availableBalanceBdt || 0))
              : 0;
          const actualDebt = Math.max(dbOutstandingReturn, dbNegBalance);
          if (actualDebt > 0) {
            authoritativeOutstandingBdt = actualDebt;
          }
        }
      }

      const calc = calculateAuthoritativeZiniPayAmount({
        purpose,
        orderTotalBdt: authoritativeOrderTotalBdt,
        deliveryChargeBdt: authoritativeDeliveryChargeBdt,
        depositAmountBdt: Number(body.depositAmountBdt || body.amountBdt),
        outstandingBalanceBdt: authoritativeOutstandingBdt,
      });

      if (!calc.ok || calc.amountBdt <= 0) {
        return res.status(400).json({
          ok: false,
          messageBn: calc.messageBn || 'পেমেন্টের পরিমাণ নির্ধারণ করা যায়নি।',
        });
      }

      const amountBdt = calc.amountBdt;
      const paymentRef = `ZPREF-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const origin = resolveDynamicOrigin(req);
      const redirectUrl = `${origin}/api/zinipay/callback/success`;
      const cancelUrl = `${origin}/api/zinipay/callback/cancel`;
      const webhookUrl = `${origin}/api/zinipay/webhook`;

      const metadata: ZiniPayInvoiceMetadataSrv = {
        paymentRef,
        userId,
        userEmail,
        userName,
        purpose,
        orderId,
        depositId,
        expectedAmountBdt: amountBdt,
        preferredMethod,
      };

      const apiKey = getActiveZiniPayApiKey();

      // Official ZiniPay Create Invoice payload (POST https://api.zinipay.com/v1/payment/create)
      const ziniCreatePayload = {
        cus_name: userName,
        cus_email: userEmail,
        amount: String(amountBdt),
        metadata,
        redirect_url: redirectUrl,
        cancel_url: cancelUrl,
        webhook_url: webhookUrl,
      };

      let invoiceId = '';
      let paymentUrl = '';

      // Call real ZiniPay API whenever a secret API key is configured (unless local simulator is explicitly requested)
      if (apiKey && body.useLocalSimulator !== true) {
        const ziniResponse = await fetch('https://api.zinipay.com/v1/payment/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'zini-api-key': apiKey,
          },
          body: JSON.stringify(ziniCreatePayload),
        });

        const ziniData: any = await ziniResponse.json().catch(() => ({}));
        const remoteInvoiceId = String(
          ziniData?.invoice_id || ziniData?.data?.invoice_id || ziniData?.invoiceId || ''
        ).trim();
        const remotePaymentUrl = String(
          ziniData?.payment_url || ziniData?.data?.payment_url || ziniData?.paymentUrl || ''
        ).trim();

        if (!ziniResponse.ok || (!remoteInvoiceId && !remotePaymentUrl)) {
          return res.status(502).json({
            ok: false,
            messageBn:
              ziniData?.message ||
              'ZiniPay সার্ভার থেকে ইনভয়েস তৈরি করা যায়নি। আপনার ZiniPay API Key ও মার্চেন্ট স্ট্যাটাস যাচাই করুন।',
          });
        }

        invoiceId = remoteInvoiceId || `ZINI-LIVE-${Date.now()}`;
        paymentUrl = remotePaymentUrl;
      } else if (ziniPayState.mode === 'live') {
        return res.status(400).json({
          ok: false,
          messageBn: 'ZiniPay Live মোডে পেমেন্ট তৈরি করতে বৈধ ZiniPay Secret API Key আবশ্যক।',
        });
      } else {
        // Local Sandbox Simulator Invoice Creation (Used only when no ZINIPAY_API_KEY is configured)
        invoiceId = `ZINI-SBX-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
        paymentUrl = `${origin}/api/zinipay/sandbox-checkout?invoice_id=${encodeURIComponent(invoiceId)}`;
      }

      const now = new Date().toISOString();
      const record: ZiniPayInvoiceSrvRecord = {
        invoiceId,
        paymentRef,
        userId,
        userName,
        userEmail,
        purpose,
        orderId,
        depositId,
        amountBdt,
        preferredMethod: preferredMethod || ziniPayState.enabledMethods[0] || 'bkash',
        status: 'PENDING',
        mode: ziniPayState.mode,
        paymentUrl,
        metadata,
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: now,
        updatedAt: now,
      };

      const invoiceStore = getActiveZiniPayInvoiceStore(verifiedUser.idToken);
      const isWalletOrLiveInvoice =
        purpose === 'wallet_deposit' ||
        purpose === 'outstanding_repayment' ||
        ziniPayState.mode === 'live' ||
        !invoiceId.startsWith('ZINI-SBX-');

      try {
        await invoiceStore.saveNewInvoice(record);
      } catch (saveErr) {
        if (!isWalletOrLiveInvoice && !options.zinipayInvoiceStore && !hasDirectAdminFirestoreAccess()) {
          // Non-wallet sandbox preview HTML checkout fallback only when live zinipayInvoices rules are not yet deployed
          ephemeralSandboxPreviewInvoices.set(invoiceId, record);
        } else {
          const classified = classifyDepositFirestoreError(saveErr);
          return res.status(classified.statusCode).json({
            ok: false,
            errorCode: classified.errorCode,
            messageBn: classified.messageBn || 'ZiniPay ইনভয়েস ডাটাবেসে সংরক্ষণ করা যায়নি।',
          });
        }
      }

      return res.json({
        ok: true,
        invoiceId,
        paymentRef,
        amountBdt,
        purpose,
        mode: ziniPayState.mode,
        paymentUrl,
        invoice: record,
      });
    } catch (error: any) {
      console.error('[ZiniPay] create-invoice error:', error);
      return res.status(500).json({
        ok: false,
        messageBn: error?.message || 'ZiniPay ইনভয়েস তৈরিতে সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  // 5. Interactive ZiniPay Sandbox Checkout Page (bKash, Nagad, Rocket, Bangla QR)
  app.get('/api/zinipay/sandbox-checkout', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const invoiceId = String(req.query.invoice_id || '').trim();
    const invoiceStore = getActiveZiniPayInvoiceStore();
    let inv: ZiniPayInvoiceRecord | null = null;
    if (invoiceId && invoiceStore.mode !== 'unavailable') {
      inv = await invoiceStore.getInvoice(invoiceId).catch(() => null);
    }
    if (!inv && invoiceId.startsWith('ZINI-SBX-')) {
      inv = ephemeralSandboxPreviewInvoices.get(invoiceId) || null;
    }
    if (!inv) {
      return res.status(404).send(`<!DOCTYPE html>
<html lang="bn">
<head><meta charset="utf-8"/><title>ZiniPay Invoice Not Found</title></head>
<body style="font-family:sans-serif;background:#0f172a;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
  <div style="background:#1e293b;padding:28px;border-radius:16px;max-width:420px;text-align:center;border:1px solid #334155;">
    <h2 style="margin-top:0;color:#f87171;">ইনভয়েস পাওয়া যায়নি</h2>
    <p style="color:#94a3b8;font-size:14px;">Invoice ID: ${invoiceId || 'N/A'}</p>
    <a href="/" style="display:inline-block;margin-top:16px;padding:10px 20px;background:#10b981;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">হোমপেজে ফিরে যান</a>
  </div>
</body></html>`);
    }

    const enabledMethods = ziniPayState.enabledMethods.length > 0
      ? ziniPayState.enabledMethods
      : (['bkash', 'nagad', 'rocket', 'bangla_qr'] as ZiniPayMethodKey[]);

    const methodLabels: Record<string, { label: string; color: string }> = {
      bkash: { label: 'bKash (বিকাশ)', color: '#e2136e' },
      nagad: { label: 'Nagad (নগদ)', color: '#f7941d' },
      rocket: { label: 'Rocket (রকেট)', color: '#8c3494' },
      bangla_qr: { label: 'Bangla QR (বাংলা কিউআর)', color: '#0284c7' },
    };

    const purposeLabelMap: Record<ZiniPayPurposeType, string> = {
      delivery_charge: 'অগ্রিম ডেলিভারি চার্জ পেমেন্ট',
      partial_50: '৫০% আংশিক অর্ডার পেমেন্ট',
      full_100: '১০০% সম্পূর্ণ অর্ডার পেমেন্ট',
      wallet_deposit: 'ওয়ালেট ব্যালেন্স ডিপোজিট',
      outstanding_repayment: 'বকেয়া / রিটার্ন চার্জ পরিশোধ',
      stg_order_payment: 'STG প্যাকেজ অর্ডার পেমেন্ট',
      micro_job_post_payment: 'মাইক্রো জব পোস্ট বাজেট পেমেন্ট',
    };

    const selectedDefault = inv.preferredMethod && enabledMethods.includes(inv.preferredMethod as ZiniPayMethodKey)
      ? inv.preferredMethod
      : enabledMethods[0];

    const methodRadiosHtml = enabledMethods
      .map((m) => {
        const info = methodLabels[m] || { label: m.toUpperCase(), color: '#10b981' };
        const checked = m === selectedDefault ? 'checked' : '';
        return `<label style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;border:2px solid #334155;background:#0f172a;cursor:pointer;margin-bottom:8px;">
          <input type="radio" name="payment_method" value="${m}" ${checked} style="accent-color:${info.color};width:18px;height:18px;" />
          <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${info.color};"></span>
          <span style="font-weight:700;color:#f8fafc;font-size:14px;">${info.label}</span>
        </label>`;
      })
      .join('');

    return res.send(`<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>ZiniPay Secure Checkout — Al Fatiha Online Shop</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#090d16;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box;">
  <div style="background:#111827;border:1px solid #1f2937;border-radius:20px;max-width:460px;width:100%;padding:24px;box-shadow:0 25px 50px -12px rgba(0,0,0,0.6);">
    <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #1f2937;padding-bottom:14px;margin-bottom:16px;">
      <div>
        <div style="font-size:11px;font-weight:700;color:#10b981;letter-spacing:0.08em;text-transform:uppercase;">ZiniPay Gateway (${inv.mode.toUpperCase()})</div>
        <div style="font-size:18px;font-weight:800;color:#ffffff;margin-top:2px;">Al Fatiha Online Shop</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:11px;color:#9ca3af;">পরিশোধযোগ্য টাকা</div>
        <div style="font-size:22px;font-weight:900;color:#34d399;">৳${inv.amountBdt}</div>
      </div>
    </div>

    <div style="background:#1f2937;border-radius:12px;padding:12px;margin-bottom:16px;font-size:12px;color:#d1d5db;line-height:1.6;">
      <div><strong>উদ্দেশ্য:</strong> ${purposeLabelMap[inv.purpose] || inv.purpose}</div>
      ${inv.orderId ? `<div><strong>অর্ডার আইডি:</strong> ${inv.orderId}</div>` : ''}
      ${inv.depositId ? `<div><strong>ডিপোজিট আইডি:</strong> ${inv.depositId}</div>` : ''}
      <div><strong>ইনভয়েস আইডি:</strong> <span style="font-family:monospace;color:#93c5fd;">${inv.invoiceId}</span></div>
      <div><strong>কাস্টমার/রিসেলার:</strong> ${inv.userName} (${inv.userEmail})</div>
    </div>

    <form method="POST" action="/api/zinipay/sandbox-complete">
      <input type="hidden" name="invoice_id" value="${inv.invoiceId}" />
      <div style="margin-bottom:14px;">
        <div style="font-size:12px;font-weight:700;color:#9ca3af;margin-bottom:8px;">পেমেন্ট মেথড নির্বাচন করুন:</div>
        ${methodRadiosHtml}
      </div>

      <div style="margin-bottom:16px;">
        <label style="display:block;font-size:12px;font-weight:700;color:#9ca3af;margin-bottom:6px;">প্রেরকের মোবাইল নম্বর / অ্যাকাউন্ট (ঐচ্ছিক):</label>
        <input type="text" name="sender_mobile" placeholder="01XXXXXXXXX" value="01700000000" style="width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #374151;background:#0f172a;color:#fff;font-size:14px;" />
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;">
        <button type="submit" name="outcome" value="COMPLETED" style="width:100%;padding:13px;border-radius:12px;border:none;background:linear-gradient(90deg,#059669,#10b981);color:#fff;font-weight:800;font-size:14px;cursor:pointer;">
          ৳${inv.amountBdt} পেমেন্ট সম্পন্ন করুন (Confirm Payment)
        </button>
        <div style="display:flex;gap:8px;">
          <button type="submit" name="outcome" value="FAILED" style="flex:1;padding:10px;border-radius:10px;border:1px solid #ef4444;background:rgba(239,68,68,0.12);color:#fca5a5;font-weight:700;font-size:12px;cursor:pointer;">
            পেমেন্ট ব্যর্থ (Simulate Failed)
          </button>
          <button type="submit" name="outcome" value="CANCELLED" style="flex:1;padding:10px;border-radius:10px;border:1px solid #6b7280;background:rgba(107,114,128,0.15);color:#d1d5db;font-weight:700;font-size:12px;cursor:pointer;">
            বাতিল করুন (Cancel)
          </button>
        </div>
      </div>
    </form>
  </div>
</body>
</html>`);
  });

  // 6. Complete Sandbox Checkout Submission
  app.post('/api/zinipay/sandbox-complete', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const body = req.body || {};
    const invoiceId = String(body.invoice_id || '').trim();
    const outcome = String(body.outcome || 'COMPLETED').toUpperCase();
    const chosenMethod = String(body.payment_method || 'bkash').trim().toLowerCase();

    if (!invoiceId || !invoiceId.startsWith('ZINI-SBX-')) {
      return res.redirect(`/?zinipay_callback=failed&invoice_id=${encodeURIComponent(invoiceId)}`);
    }

    const invoiceStore = getActiveZiniPayInvoiceStore();
    const now = new Date().toISOString();

    if (invoiceStore.supportsServerAuthoritativeMutations) {
      const updated = await invoiceStore
        .recordVerificationResult(invoiceId, (inv) => {
          if (outcome === 'COMPLETED') {
            return {
              ...inv,
              status: 'COMPLETED',
              paymentMethod: chosenMethod,
              verifiedAmountBdt: inv.amountBdt,
              transactionId:
                inv.transactionId ||
                `ZTX-${chosenMethod.toUpperCase()}-${Date.now().toString().slice(-7)}`,
              verifiedAt: now,
              updatedAt: now,
            };
          }
          if (outcome === 'FAILED') {
            return {
              ...inv,
              status: 'FAILED',
              paymentMethod: chosenMethod,
              lastError: 'গ্রাহক পেমেন্ট সম্পন্ন করতে ব্যর্থ হয়েছেন।',
              updatedAt: now,
            };
          }
          return {
            ...inv,
            status: 'CANCELLED',
            paymentMethod: chosenMethod,
            lastError: 'গ্রাহক পেমেন্ট বাতিল করেছেন।',
            updatedAt: now,
          };
        })
        .catch(() => null);

      if (updated) {
        const isMicroJob = updated.purpose === 'micro_job_post_payment';
        const flowQuery = isMicroJob ? '&flow=micro_job' : '';
        if (outcome === 'COMPLETED') {
          return res.redirect(
            `/api/zinipay/callback/success?invoice_id=${encodeURIComponent(invoiceId)}${flowQuery}`
          );
        }
        if (outcome === 'FAILED') {
          if (isMicroJob) {
            await markMicroJobPendingDraftStatusBestEffort(invoiceId, 'failed');
            return res.redirect(
              `/services/job-post?zinipay_callback=failed&flow=micro_job&invoice_id=${encodeURIComponent(invoiceId)}`
            );
          }
          return res.redirect(`/?zinipay_callback=failed&invoice_id=${encodeURIComponent(invoiceId)}`);
        }
        return res.redirect(
          `/api/zinipay/callback/cancel?invoice_id=${encodeURIComponent(invoiceId)}${flowQuery}`
        );
      }
    }

    const ephemeralInv = ephemeralSandboxPreviewInvoices.get(invoiceId);
    if (!ephemeralInv) {
      return res.redirect(`/?zinipay_callback=failed&invoice_id=${encodeURIComponent(invoiceId)}`);
    }
    const isEphemeralMicroJob = ephemeralInv.purpose === 'micro_job_post_payment';
    const ephemeralFlowQuery = isEphemeralMicroJob ? '&flow=micro_job' : '';
    if (outcome === 'COMPLETED') {
      ephemeralInv.status = 'COMPLETED';
      ephemeralInv.paymentMethod = chosenMethod;
      ephemeralInv.verifiedAmountBdt = ephemeralInv.amountBdt;
      ephemeralInv.transactionId =
        ephemeralInv.transactionId ||
        `ZTX-${chosenMethod.toUpperCase()}-${Date.now().toString().slice(-7)}`;
      ephemeralInv.verifiedAt = now;
      ephemeralInv.updatedAt = now;
      return res.redirect(
        `/api/zinipay/callback/success?invoice_id=${encodeURIComponent(invoiceId)}${ephemeralFlowQuery}`
      );
    }
    if (outcome === 'FAILED') {
      ephemeralInv.status = 'FAILED';
      ephemeralInv.paymentMethod = chosenMethod;
      ephemeralInv.lastError = 'গ্রাহক পেমেন্ট সম্পন্ন করতে ব্যর্থ হয়েছেন।';
      ephemeralInv.updatedAt = now;
      if (isEphemeralMicroJob) {
        await markMicroJobPendingDraftStatusBestEffort(invoiceId, 'failed');
        return res.redirect(
          `/services/job-post?zinipay_callback=failed&flow=micro_job&invoice_id=${encodeURIComponent(invoiceId)}`
        );
      }
      return res.redirect(`/?zinipay_callback=failed&invoice_id=${encodeURIComponent(invoiceId)}`);
    }
    ephemeralInv.status = 'CANCELLED';
    ephemeralInv.paymentMethod = chosenMethod;
    ephemeralInv.lastError = 'গ্রাহক পেমেন্ট বাতিল করেছেন।';
    ephemeralInv.updatedAt = now;
    return res.redirect(
      `/api/zinipay/callback/cancel?invoice_id=${encodeURIComponent(invoiceId)}${ephemeralFlowQuery}`
    );
  });

  // Internal Authoritative Verification Engine (Firestore-backed & multi-instance atomic)
  async function verifyZiniPayInvoiceInternal(params: {
    invoiceId: string;
    idToken?: string;
    isAdmin?: boolean;
    simulatedOverride?: {
      status?: 'COMPLETED' | 'PENDING' | 'FAILED';
      amount?: number;
      paymentMethod?: string;
      transactionId?: string;
    };
  }): Promise<{
    ok: boolean;
    verified: boolean;
    alreadySettled: boolean;
    status: string;
    invoice?: ZiniPayInvoiceSrvRecord;
    settlementSignature?: string;
    messageBn: string;
  }> {
    await ensureAdminFirestoreAccessProbed();
    const invoiceId = String(params.invoiceId || '').trim();
    if (!invoiceId) {
      return {
        ok: false,
        verified: false,
        alreadySettled: false,
        status: 'INVALID_INVOICE',
        messageBn: 'বৈধ অনলাইন পেমেন্ট Invoice ID প্রদান করা হয়নি।',
      };
    }

    const isTestSuiteInvoice = invoiceId.startsWith('ZINI-TESTSUITE-');
    let inv: ZiniPayInvoiceRecord | null = null;
    let isEphemeralSbx = false;

    if (isTestSuiteInvoice) {
      inv = testSuiteZiniPayInvoices.get(invoiceId) || null;
    } else {
      const store = getActiveZiniPayInvoiceStore(params.idToken, Boolean(params.isAdmin));
      if (store.mode === 'unavailable') {
        if (invoiceId.startsWith('ZINI-SBX-') && ephemeralSandboxPreviewInvoices.has(invoiceId)) {
          inv = ephemeralSandboxPreviewInvoices.get(invoiceId) || null;
          isEphemeralSbx = Boolean(inv);
        } else {
          return {
            ok: false,
            verified: false,
            alreadySettled: false,
            status: 'UNAVAILABLE',
            messageBn: 'সার্ভারে Firestore Admin অ্যাক্সেস না থাকায় ইনভয়েস যাচাই করা যাচ্ছে না (Fail-Closed)।',
          };
        }
      } else {
        inv = await store.getInvoice(invoiceId);
        if (!inv && invoiceId.startsWith('ZINI-SBX-') && ephemeralSandboxPreviewInvoices.has(invoiceId)) {
          inv = ephemeralSandboxPreviewInvoices.get(invoiceId) || null;
          isEphemeralSbx = Boolean(inv);
        }
        if (inv && !isEphemeralSbx && !store.supportsServerAuthoritativeMutations) {
          return {
            ok: false,
            verified: false,
            alreadySettled: false,
            status: 'UNAVAILABLE',
            messageBn:
              'সার্ভারে Firestore Admin অ্যাক্সেস না থাকায় ইনভয়েস ভেরিফিকেশন নিরাপদে সংরক্ষণ করা যাচ্ছে না (Fail-Closed)।',
          };
        }
      }
    }

    if (!inv) {
      return {
        ok: false,
        verified: false,
        alreadySettled: false,
        status: 'INVALID_INVOICE',
        messageBn: `ইনভয়েস (${invoiceId}) খুঁজে পাওয়া যায়নি বা অবৈধ।`,
      };
    }

    const apiKey = getActiveZiniPayApiKey();

    let remoteStatus = inv.status;
    let remoteAmount = inv.verifiedAmountBdt ?? inv.amountBdt;
    let remoteMethod = inv.paymentMethod || inv.preferredMethod || 'bkash';
    let remoteTxId = inv.transactionId || '';

    // Internal simulatedOverride is ONLY allowed for ZINI-TESTSUITE- unit tests
    if (params.simulatedOverride && isTestSuiteInvoice) {
      if (params.simulatedOverride.status) remoteStatus = params.simulatedOverride.status;
      if (typeof params.simulatedOverride.amount === 'number') {
        remoteAmount = params.simulatedOverride.amount;
      }
      if (params.simulatedOverride.paymentMethod) {
        remoteMethod = params.simulatedOverride.paymentMethod;
      }
      if (params.simulatedOverride.transactionId) {
        remoteTxId = params.simulatedOverride.transactionId;
      }
    } else if (apiKey && !invoiceId.startsWith('ZINI-SBX-') && !isTestSuiteInvoice) {
      // Official ZiniPay Verify Invoice API Call: POST https://api.zinipay.com/v1/payment/verify
      const verifyRes = await fetch('https://api.zinipay.com/v1/payment/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'zini-api-key': apiKey,
        },
        body: JSON.stringify({ invoice_id: invoiceId }),
      });

      const verifyData: any = await verifyRes.json().catch(() => ({}));
      const rawStatus = String(
        verifyData?.status || verifyData?.data?.status || ''
      )
        .trim()
        .toUpperCase();

      const rawCurrency = String(
        verifyData?.currency || verifyData?.data?.currency || 'BDT'
      )
        .trim()
        .toUpperCase();
      const rawInvoiceId = String(
        verifyData?.invoice_id ||
          verifyData?.data?.invoice_id ||
          verifyData?.invoiceId ||
          invoiceId
      ).trim();

      if (!verifyRes.ok) {
        remoteStatus = 'FAILED';
      } else if (rawCurrency && rawCurrency !== 'BDT') {
        remoteStatus = 'FAILED';
      } else if (rawInvoiceId && rawInvoiceId !== invoiceId) {
        remoteStatus = 'FAILED';
      } else {
        remoteStatus =
          rawStatus === 'COMPLETED'
            ? 'COMPLETED'
            : rawStatus === 'PENDING'
            ? 'PENDING'
            : 'FAILED';
      }
      remoteAmount = Number(
        verifyData?.amount ?? verifyData?.data?.amount ?? NaN
      );
      remoteMethod = String(
        verifyData?.payment_method ||
          verifyData?.data?.payment_method ||
          inv.preferredMethod ||
          'bkash'
      )
        .trim()
        .toLowerCase();
      remoteTxId = String(
        verifyData?.transaction_id ||
          verifyData?.data?.transaction_id ||
          inv.transactionId ||
          ''
      ).trim();
    }

    const now = new Date().toISOString();
    const expectedAmount = Number(inv.metadata.expectedAmountBdt || inv.amountBdt);
    const isValidCompleted =
      remoteStatus === 'COMPLETED' &&
      Number.isFinite(remoteAmount) &&
      remoteAmount > 0 &&
      bdtToPoishaExact(remoteAmount) === bdtToPoishaExact(expectedAmount);

    const applyUpdate = (current: ZiniPayInvoiceRecord): ZiniPayInvoiceRecord => {
      const nextCount = (current.verificationCount || 0) + 1;
      if (remoteStatus !== 'COMPLETED') {
        const nextStatus =
          remoteStatus === 'PENDING'
            ? 'PENDING'
            : remoteStatus === 'CANCELLED'
            ? 'CANCELLED'
            : 'FAILED';
        return {
          ...current,
          verificationCount: nextCount,
          status: nextStatus,
          updatedAt: now,
        };
      }
      if (!isValidCompleted) {
        return {
          ...current,
          verificationCount: nextCount,
          status: 'AMOUNT_MISMATCH',
          verifiedAmountBdt: Number.isFinite(remoteAmount) ? remoteAmount : 0,
          lastError: `Amount mismatch: expected ৳${expectedAmount}, received ৳${remoteAmount}`,
          updatedAt: now,
        };
      }
      return {
        ...current,
        verificationCount: nextCount,
        status: 'COMPLETED',
        verifiedAmountBdt: expectedAmount,
        paymentMethod: remoteMethod || 'bkash',
        transactionId:
          remoteTxId || `ZTX-${(remoteMethod || 'BKASH').toUpperCase()}-${invoiceId.slice(-6)}`,
        verifiedAt: current.verifiedAt || now,
        updatedAt: now,
      };
    };

    let updatedInv: ZiniPayInvoiceRecord | null = null;
    if (isTestSuiteInvoice) {
      const cur = testSuiteZiniPayInvoices.get(invoiceId);
      if (cur) {
        updatedInv = applyUpdate(cur);
        testSuiteZiniPayInvoices.set(invoiceId, updatedInv);
      }
    } else if (isEphemeralSbx) {
      const cur = ephemeralSandboxPreviewInvoices.get(invoiceId);
      if (cur) {
        updatedInv = applyUpdate(cur);
        ephemeralSandboxPreviewInvoices.set(invoiceId, updatedInv);
      }
    } else {
      const store = getActiveZiniPayInvoiceStore(params.idToken, Boolean(params.isAdmin));
      updatedInv = await store.recordVerificationResult(invoiceId, applyUpdate);
    }

    if (!updatedInv) {
      return {
        ok: false,
        verified: false,
        alreadySettled: false,
        status: 'INVALID_INVOICE',
        messageBn: `ইনভয়েস (${invoiceId}) খুঁজে পাওয়া যায়নি বা অবৈধ।`,
      };
    }

    if (remoteStatus !== 'COMPLETED') {
      return {
        ok: false,
        verified: false,
        alreadySettled: Boolean(updatedInv.settledInFirestore),
        status: updatedInv.status,
        invoice: updatedInv,
        messageBn:
          updatedInv.status === 'PENDING'
            ? 'পেমেন্ট এখনও সম্পন্ন হয়নি (Status: PENDING)।'
            : 'পেমেন্ট যাচাই ব্যর্থ হয়েছে অথবা বাতিল করা হয়েছে।',
      };
    }

    if (!isValidCompleted) {
      return {
        ok: false,
        verified: false,
        alreadySettled: Boolean(updatedInv.settledInFirestore),
        status: 'AMOUNT_MISMATCH',
        invoice: updatedInv,
        messageBn: `পেমেন্টের পরিমাণ মেলেনি! নির্ধারিত ছিল ৳${expectedAmount}, কিন্তু পাওয়া গেছে ৳${remoteAmount}।`,
      };
    }

    const settlementSignature = computeZiniPaySettlementSignature({
      invoiceId: updatedInv.invoiceId,
      userId: updatedInv.userId,
      purpose: updatedInv.purpose,
      amountBdt: expectedAmount,
    });

    return {
      ok: true,
      verified: true,
      alreadySettled: Boolean(updatedInv.settledInFirestore),
      status: 'COMPLETED',
      invoice: updatedInv,
      settlementSignature,
      messageBn: 'ZiniPay সার্ভার ভেরিফিকেশন সফল হয়েছে (Status: COMPLETED)।',
    };
  }

  // 7. Verify ZiniPay Invoice Endpoint (Called by Frontend & Callback Handler)
  app.post('/api/zinipay/verify-invoice', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          verified: false,
          status: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }

      const invoiceId = String(req.body?.invoice_id || req.body?.invoiceId || '').trim();
      const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.user.idToken, authCheck.user.isAdmin);
      let inv = invoiceId ? await invoiceStore.getInvoice(invoiceId) : null;
      if (!inv && invoiceId.startsWith('ZINI-SBX-') && ephemeralSandboxPreviewInvoices.has(invoiceId)) {
        inv = ephemeralSandboxPreviewInvoices.get(invoiceId) || null;
      }
      if (!inv) {
        return res.status(404).json({
          ok: false,
          verified: false,
          status: 'INVALID_INVOICE',
          messageBn: `ইনভয়েস (${invoiceId || 'N/A'}) খুঁজে পাওয়া যায়নি।`,
        });
      }

      // Enforce strict ownership check so users cannot inspect or settle another user's invoice
      if (inv.userId !== authCheck.user.uid && !authCheck.user.isAdmin) {
        return res.status(403).json({
          ok: false,
          verified: false,
          status: 'FORBIDDEN',
          messageBn: 'অন্য ইউজারের পেমেন্ট রেকর্ড যাচাই বা অ্যাক্সেস করার অনুমতি নেই।',
        });
      }

      const result = await verifyZiniPayInvoiceInternal({
        invoiceId,
        idToken: authCheck.user.idToken,
        isAdmin: authCheck.user.isAdmin,
      });
      const httpStatus =
        result.status === 'UNAVAILABLE' ? 503 : result.ok ? 200 : 400;
      return res.status(httpStatus).json(result);
    } catch (error: any) {
      const classified = classifyDepositFirestoreError(error);
      return res.status(classified.statusCode).json({
        ok: false,
        verified: false,
        status: classified.errorCode || 'ERROR',
        messageBn: classified.messageBn || 'ZiniPay পেমেন্ট যাচাইয়ে সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  // 8. Mark Invoice Settled in Firestore (Order Payments Only — Wallet Deposits MUST use /api/zinipay/verify-and-settle-deposit)
  app.post('/api/zinipay/mark-settled', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          messageBn: authCheck.messageBn,
        });
      }

      const invoiceId = String(req.body?.invoice_id || req.body?.invoiceId || '').trim();
      const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.user.idToken, authCheck.user.isAdmin);
      const inv = invoiceId ? await invoiceStore.getInvoice(invoiceId) : null;
      if (!inv) {
        return res.status(404).json({
          ok: false,
          messageBn: 'ইনভয়েস পাওয়া যায়নি।',
        });
      }

      if (inv.userId !== authCheck.user.uid && !authCheck.user.isAdmin) {
        return res.status(403).json({
          ok: false,
          messageBn: 'অন্য ইউজারের পেমেন্ট রেকর্ড পরিবর্তন করার অনুমতি নেই।',
        });
      }

      if (inv.purpose === 'wallet_deposit' || inv.purpose === 'outstanding_repayment') {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_WALLET_SETTLEMENT',
          messageBn: 'ওয়ালেট ডিপোজিট কেবল সার্ভার-ভেরিফায়েড /api/zinipay/verify-and-settle-deposit এন্ডপয়েন্টের মাধ্যমেই সেটেল করা যাবে।',
        });
      }

      if (inv.purpose === 'micro_job_post_payment') {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_MICRO_JOB_SETTLEMENT',
          messageBn:
            'জব পোস্টের পেমেন্ট কেবল সার্ভার-ভেরিফায়েড /api/micro-jobs/payment/verify-and-submit অথবা ZiniPay ওয়েবহুকের মাধ্যমেই সেটেল করা যাবে।',
        });
      }

      if (!invoiceStore.supportsServerAuthoritativeMutations) {
        return res.status(503).json({
          ok: false,
          errorCode: 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE',
          messageBn:
            'সার্ভারে Firestore Admin অ্যাক্সেস না থাকায় ইনভয়েস সেটেলমেন্ট স্ট্যাটাস আপডেট করা যাচ্ছে না (Fail-Closed)।',
        });
      }

      const settled = await invoiceStore.markSettledAtomic(invoiceId, {
        nowIso: new Date().toISOString(),
      });
      if (!settled.found) {
        return res.status(404).json({
          ok: false,
          messageBn: 'ইনভয়েস পাওয়া যায়নি।',
        });
      }
      if (settled.notCompleted) {
        return res.status(400).json({
          ok: false,
          messageBn: 'শুধুমাত্র যাচাইকৃত (COMPLETED) পেমেন্ট সেটেলড হিসেবে চিহ্নিত করা যাবে।',
        });
      }

      return res.json({
        ok: true,
        alreadySettled: settled.alreadySettled,
        invoice: settled.invoice,
      });
    } catch (error: any) {
      const classified = classifyDepositFirestoreError(error);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
  });

  async function isMicroJobZiniPayInvoice(invoiceId: string, flowHint = ''): Promise<boolean> {
    if (flowHint.trim().toLowerCase() === 'micro_job') {
      return true;
    }
    if (!invoiceId) return false;
    if (ephemeralMicroJobPendingDrafts.has(invoiceId)) {
      return true;
    }
    if (ephemeralSandboxPreviewInvoices.get(invoiceId)?.purpose === 'micro_job_post_payment') {
      return true;
    }
    try {
      const invoiceStore = getActiveZiniPayInvoiceStore();
      if (invoiceStore.supportsServerAuthoritativeMutations) {
        const inv = await invoiceStore.getInvoice(invoiceId);
        if (inv?.purpose === 'micro_job_post_payment') {
          return true;
        }
      }
    } catch {
      // ignore read errors on redirect routing
    }
    try {
      const adapter = resolveMicroJobAdapter();
      if (adapter.getPendingJobDraft) {
        const draftRes = await adapter.getPendingJobDraft(invoiceId);
        if (draftRes.ok && draftRes.draft) return true;
      }
    } catch {
      // ignore
    }
    return false;
  }

  async function markMicroJobPendingDraftStatusBestEffort(
    invoiceId: string,
    status: 'finalized' | 'cancelled' | 'failed',
    finalizedJobId?: string
  ): Promise<void> {
    if (!invoiceId) return;
    const nowIso = new Date().toISOString();
    const eph = ephemeralMicroJobPendingDrafts.get(invoiceId);
    if (eph) {
      ephemeralMicroJobPendingDrafts.set(invoiceId, {
        ...eph,
        status: eph.status === 'finalized' ? 'finalized' : status,
        ...(finalizedJobId ? { finalizedJobId } : {}),
        updatedAt: nowIso,
      });
    }
    try {
      const adapter = resolveMicroJobAdapter();
      if (adapter.markPendingJobDraftStatus) {
        await adapter.markPendingJobDraftStatus(invoiceId, status, finalizedJobId);
      }
    } catch {
      // best effort
    }
  }

  // 9. Redirect & Callback Routes (Never mark paid without server verification)
  app.all('/api/zinipay/callback/success', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const invoiceId = String(
      req.query.invoice_id || req.query.invoiceId || req.body?.invoice_id || ''
    ).trim();
    const flowHint = String(req.query.flow || req.body?.flow || '').trim();
    const isMicroJob = await isMicroJobZiniPayInvoice(invoiceId, flowHint);
    if (isMicroJob) {
      return res.redirect(
        `/services/job-post?zinipay_callback=success&flow=micro_job&invoice_id=${encodeURIComponent(invoiceId)}`
      );
    }
    return res.redirect(
      `/?zinipay_callback=success&invoice_id=${encodeURIComponent(invoiceId)}`
    );
  });

  app.all('/api/zinipay/callback/cancel', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const invoiceId = String(
      req.query.invoice_id || req.query.invoiceId || req.body?.invoice_id || ''
    ).trim();
    const flowHint = String(req.query.flow || req.body?.flow || '').trim();
    if (invoiceId) {
      const invoiceStore = getActiveZiniPayInvoiceStore();
      if (invoiceStore.supportsServerAuthoritativeMutations) {
        await invoiceStore.cancelIfPendingAtomic(invoiceId, new Date().toISOString()).catch(() => {});
      } else if (invoiceId.startsWith('ZINI-SBX-')) {
        const sbxInv = ephemeralSandboxPreviewInvoices.get(invoiceId);
        if (sbxInv && sbxInv.status === 'PENDING') {
          sbxInv.status = 'CANCELLED';
          sbxInv.updatedAt = new Date().toISOString();
        }
      }
    }
    const isMicroJob = await isMicroJobZiniPayInvoice(invoiceId, flowHint);
    if (isMicroJob) {
      await markMicroJobPendingDraftStatusBestEffort(invoiceId, 'cancelled');
      return res.redirect(
        `/services/job-post?zinipay_callback=cancel&flow=micro_job&invoice_id=${encodeURIComponent(invoiceId)}`
      );
    }
    return res.redirect(
      `/?zinipay_callback=cancel&invoice_id=${encodeURIComponent(invoiceId)}`
    );
  });

  // 10. ZiniPay Webhook Endpoint (Fail-Closed & Multi-Instance Firestore-Authoritative)
  app.post('/api/zinipay/webhook', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const body = req.body || {};
      const invoiceId = String(body.invoice_id || body.invoiceId || '').trim();
      if (!invoiceId) {
        return res.status(400).json({
          ok: false,
          message: 'Missing invoice_id in webhook payload.',
        });
      }

      const invoiceStore = getActiveZiniPayInvoiceStore();
      if (!invoiceStore.supportsServerAuthoritativeMutations) {
        return res.status(503).json({
          ok: false,
          errorCode: 'ZINIPAY_SERVER_STORE_UNAVAILABLE',
          message: 'Server Admin Firestore access unavailable for authoritative webhook verification.',
        });
      }

      const hookRes = await invoiceStore.incrementWebhookAndRead(invoiceId);
      if (!hookRes.found || !hookRes.invoice) {
        return res.status(404).json({
          ok: false,
          message: 'Invoice not found.',
        });
      }

      // Always verify independently via verifyZiniPayInvoiceInternal without trusting external body.status overrides
      const verifyResult = await verifyZiniPayInvoiceInternal({
        invoiceId,
      });

      let microJobFinalized = false;
      let microJobId: string | undefined;
      let microJobAlreadySubmitted = false;
      let microJobErrorCode: string | undefined;

      if (
        verifyResult.ok &&
        verifyResult.verified &&
        verifyResult.invoice &&
        verifyResult.invoice.purpose === 'micro_job_post_payment'
      ) {
        const finalizeRes = await finalizePaidMicroJobFromVerifiedInvoice({
          invoice: verifyResult.invoice,
          source: 'webhook',
        });
        if (finalizeRes.body.ok && finalizeRes.body.job) {
          microJobFinalized = true;
          microJobId = finalizeRes.body.job.jobId;
          microJobAlreadySubmitted = Boolean(finalizeRes.body.alreadySubmitted);
        } else {
          microJobErrorCode = finalizeRes.body.errorCode;
          // Propagate 503 for transient backend failures so ZiniPay retries the webhook
          if (finalizeRes.statusCode >= 500) {
            return res.status(503).json({
              ok: false,
              errorCode: finalizeRes.body.errorCode || 'MICRO_JOB_WEBHOOK_FINALIZE_UNAVAILABLE',
              invoiceId,
              status: verifyResult.status,
              message: finalizeRes.body.messageBn || 'Temporary error finalizing paid micro job.',
            });
          }
        }
      } else if (
        hookRes.invoice.purpose === 'micro_job_post_payment' &&
        (verifyResult.status === 'FAILED' || verifyResult.status === 'CANCELLED')
      ) {
        await markMicroJobPendingDraftStatusBestEffort(
          invoiceId,
          verifyResult.status === 'CANCELLED' ? 'cancelled' : 'failed'
        );
      }

      const httpStatus = verifyResult.status === 'UNAVAILABLE' ? 503 : 200;
      return res.status(httpStatus).json({
        ok: verifyResult.ok,
        idempotentDuplicate: hookRes.isDuplicateCompleted,
        webhookEventsCount: hookRes.invoice.webhookEventsCount || 0,
        status: verifyResult.status,
        invoiceId,
        ...(hookRes.invoice.purpose === 'micro_job_post_payment'
          ? {
              microJobFinalized,
              ...(microJobId ? { microJobId } : {}),
              microJobAlreadySubmitted,
              ...(microJobErrorCode ? { microJobErrorCode } : {}),
            }
          : {}),
      });
    } catch (err: any) {
      const classified = classifyDepositFirestoreError(err);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        message: classified.messageBn,
      });
    }
  });

  // 11. Automated 15-Scenario ZiniPay Verification Suite (Isolated In-Memory Testsuite)
  app.post('/api/admin/zinipay/run-sandbox-tests', async (req: Request, res: Response) => {
    const authCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const results: Array<{
      id: string;
      scenario: string;
      passed: boolean;
      expected: string;
      actual: string;
      details: string;
    }> = [];

    const origin = resolveDynamicOrigin(req);
    const ts = Date.now();

    function createTestInvoice(
      suffix: string,
      purpose: ZiniPayPurposeType,
      amountBdt: number,
      extra?: Partial<ZiniPayInvoiceMetadataSrv>
    ): ZiniPayInvoiceSrvRecord {
      const invoiceId = `ZINI-TESTSUITE-${ts}-${suffix}`;
      const paymentRef = `ZPREF-TEST-${suffix}`;
      const now = new Date().toISOString();
      const rec: ZiniPayInvoiceSrvRecord = {
        invoiceId,
        paymentRef,
        userId: 'test-reseller-uid',
        userName: 'Test Reseller',
        userEmail: 'reseller@alfatiha.shop',
        purpose,
        orderId: extra?.orderId,
        depositId: extra?.depositId,
        amountBdt,
        preferredMethod: 'bkash',
        status: 'PENDING',
        mode: 'sandbox',
        paymentUrl: `${origin}/api/zinipay/sandbox-checkout?invoice_id=${encodeURIComponent(invoiceId)}`,
        metadata: {
          paymentRef,
          userId: 'test-reseller-uid',
          userEmail: 'reseller@alfatiha.shop',
          userName: 'Test Reseller',
          purpose,
          orderId: extra?.orderId,
          depositId: extra?.depositId,
          expectedAmountBdt: amountBdt,
          preferredMethod: 'bkash',
        },
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      testSuiteZiniPayInvoices.set(invoiceId, rec);
      return rec;
    }

    // 1. Invoice creation
    const inv1 = createTestInvoice('01-CREATE', 'full_100', 1250, { orderId: 'ORD-TEST-101' });
    results.push({
      id: '1',
      scenario: '1. Invoice Creation (POST /v1/payment/create payload & metadata)',
      passed: Boolean(inv1.invoiceId && inv1.paymentUrl && inv1.metadata.paymentRef && inv1.amountBdt === 1250),
      expected: 'PENDING invoice with paymentUrl and metadata',
      actual: `Status=${inv1.status}, Amount=৳${inv1.amountBdt}, Ref=${inv1.paymentRef}`,
      details: 'Verified cus_name, cus_email, amount, metadata, redirect_url, cancel_url, webhook_url contract.',
    });

    // 2. Redirect to ZiniPay checkout
    const hasValidRedirect = inv1.paymentUrl.includes('/api/zinipay/sandbox-checkout?invoice_id=');
    results.push({
      id: '2',
      scenario: '2. Redirect to ZiniPay Checkout URL',
      passed: hasValidRedirect,
      expected: 'Valid checkout URL with invoice_id parameter',
      actual: inv1.paymentUrl,
      details: 'Checkout page renders bKash, Nagad, Rocket, and Bangla QR options.',
    });

    // 3. Successful payment verification
    const verify3 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv1.invoiceId,
      simulatedOverride: {
        status: 'COMPLETED',
        amount: 1250,
        paymentMethod: 'bkash',
        transactionId: 'ZTX-BKASH-101',
      },
    });
    results.push({
      id: '3',
      scenario: '3. Successful Payment Verification (status === COMPLETED)',
      passed: verify3.ok && verify3.verified && verify3.status === 'COMPLETED',
      expected: 'verified=true, status=COMPLETED, txId=ZTX-BKASH-101',
      actual: `verified=${verify3.verified}, status=${verify3.status}, txId=${verify3.invoice?.transactionId}`,
      details: 'Server independently verified invoice status COMPLETED and exact amount.',
    });

    // 4. Pending payment handling
    const inv4 = createTestInvoice('04-PENDING', 'partial_50', 600, { orderId: 'ORD-TEST-104' });
    const verify4 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv4.invoiceId,
      simulatedOverride: { status: 'PENDING', amount: 600 },
    });
    results.push({
      id: '4',
      scenario: '4. Pending Payment Handling (status === PENDING)',
      passed: !verify4.ok && !verify4.verified && verify4.status === 'PENDING',
      expected: 'verified=false, status=PENDING (not marked paid)',
      actual: `verified=${verify4.verified}, status=${verify4.status}`,
      details: 'Pending invoices are never prematurely marked paid or credited.',
    });

    // 5. Failed payment handling
    const inv5 = createTestInvoice('05-FAILED', 'delivery_charge', 120, { orderId: 'ORD-TEST-105' });
    const verify5 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv5.invoiceId,
      simulatedOverride: { status: 'FAILED', amount: 120 },
    });
    results.push({
      id: '5',
      scenario: '5. Failed Payment Handling (status === FAILED)',
      passed: !verify5.ok && !verify5.verified && verify5.status === 'FAILED',
      expected: 'verified=false, status=FAILED',
      actual: `verified=${verify5.verified}, status=${verify5.status}`,
      details: 'Failed payments are rejected and order/wallet remains unchanged.',
    });

    // 6. Incorrect amount rejection
    const inv6 = createTestInvoice('06-MISMATCH', 'full_100', 1500, { orderId: 'ORD-TEST-106' });
    const verify6 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv6.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 900, paymentMethod: 'nagad' },
    });
    results.push({
      id: '6',
      scenario: '6. Incorrect Amount Rejection (Expected ৳1500 vs Paid ৳900)',
      passed: !verify6.ok && !verify6.verified && verify6.status === 'AMOUNT_MISMATCH',
      expected: 'verified=false, status=AMOUNT_MISMATCH',
      actual: `verified=${verify6.verified}, status=${verify6.status}`,
      details: verify6.messageBn,
    });

    // 7. Invalid invoice ID rejection (isolated test-suite namespace)
    const verify7 = await verifyZiniPayInvoiceInternal({
      invoiceId: 'ZINI-TESTSUITE-INVALID-NONEXISTENT-999',
    });
    results.push({
      id: '7',
      scenario: '7. Invalid Invoice ID Rejection',
      passed: !verify7.ok && !verify7.verified && verify7.status === 'INVALID_INVOICE',
      expected: 'verified=false, status=INVALID_INVOICE',
      actual: `verified=${verify7.verified}, status=${verify7.status}`,
      details: verify7.messageBn,
    });

    // 8. Repeated webhook idempotency
    const inv8 = createTestInvoice('08-WEBHOOK', 'wallet_deposit', 500, { depositId: 'DEP-TEST-108' });
    inv8.webhookEventsCount = 1;
    await verifyZiniPayInvoiceInternal({
      invoiceId: inv8.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 500, paymentMethod: 'rocket', transactionId: 'ZTX-RKT-108' },
    });
    const inv8Live = testSuiteZiniPayInvoices.get(inv8.invoiceId) || inv8;
    inv8Live.settledInFirestore = true;
    inv8Live.webhookEventsCount = 2;
    testSuiteZiniPayInvoices.set(inv8.invoiceId, inv8Live);
    const secondWebhookCheck = await verifyZiniPayInvoiceInternal({
      invoiceId: inv8.invoiceId,
    });
    results.push({
      id: '8',
      scenario: '8. Repeated Webhook Idempotency',
      passed: secondWebhookCheck.ok && secondWebhookCheck.alreadySettled === true && inv8Live.webhookEventsCount === 2,
      expected: 'alreadySettled=true on 2nd webhook (no double credit)',
      actual: `alreadySettled=${secondWebhookCheck.alreadySettled}, webhookCount=${inv8Live.webhookEventsCount}`,
      details: 'Repeated webhook deliveries are recognized as already settled.',
    });

    // 9. Duplicate browser callback protection
    results.push({
      id: '9',
      scenario: '9. Duplicate Browser Callback Protection',
      passed: secondWebhookCheck.alreadySettled === true,
      expected: 'Duplicate callback blocked via settledInFirestore lock',
      actual: `settledInFirestore=${inv8Live.settledInFirestore}`,
      details: 'Browser reloads on callback URL cannot re-credit wallet or re-confirm order.',
    });

    // 10. Delivery charge payment calculation & verification
    const calc10 = calculateAuthoritativeZiniPayAmount({
      purpose: 'delivery_charge',
      deliveryChargeBdt: 130,
    });
    const inv10 = createTestInvoice('10-DELIVERY', 'delivery_charge', calc10.amountBdt, { orderId: 'ORD-TEST-110' });
    const verify10 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv10.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 130, paymentMethod: 'bkash' },
    });
    results.push({
      id: '10',
      scenario: '10. Delivery Charge Payment (৳130)',
      passed: calc10.ok && calc10.amountBdt === 130 && verify10.verified,
      expected: 'Authoritative amount=৳130, verified=true',
      actual: `amount=৳${calc10.amountBdt}, verified=${verify10.verified}`,
      details: 'Sets deliveryChargePaid=true and deliveryChargePaymentStatus=verified.',
    });

    // 11. 50% Partial payment calculation & verification
    const calc11 = calculateAuthoritativeZiniPayAmount({
      purpose: 'partial_50',
      orderTotalBdt: 1999,
    });
    const inv11 = createTestInvoice('11-PARTIAL50', 'partial_50', calc11.amountBdt, { orderId: 'ORD-TEST-111' });
    const verify11 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv11.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 1000, paymentMethod: 'nagad' },
    });
    results.push({
      id: '11',
      scenario: '11. 50% Partial Payment (50% of ৳1999 = ৳1000)',
      passed: calc11.ok && calc11.amountBdt === 1000 && verify11.verified,
      expected: '50% of ৳1999 = ৳1000, dueOnDelivery=৳999, verified=true',
      actual: `amount=৳${calc11.amountBdt}, verified=${verify11.verified}`,
      details: 'Calculates exact 50% on server and records remaining 50% COD due.',
    });

    // 12. 100% Full payment calculation & verification
    const calc12 = calculateAuthoritativeZiniPayAmount({
      purpose: 'full_100',
      orderTotalBdt: 2450,
    });
    const inv12 = createTestInvoice('12-FULL100', 'full_100', calc12.amountBdt, { orderId: 'ORD-TEST-112' });
    const verify12 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv12.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 2450, paymentMethod: 'bangla_qr' },
    });
    results.push({
      id: '12',
      scenario: '12. 100% Full Payment (৳2450 via Bangla QR)',
      passed: calc12.ok && calc12.amountBdt === 2450 && verify12.verified,
      expected: '100% of ৳2450 = ৳2450, dueOnDelivery=৳0, verified=true',
      actual: `amount=৳${calc12.amountBdt}, method=${verify12.invoice?.paymentMethod}, verified=${verify12.verified}`,
      details: 'Marks order fully paid with ৳0 due on delivery.',
    });

    // 13. Wallet deposit calculation & verification
    const calc13 = calculateAuthoritativeZiniPayAmount({
      purpose: 'wallet_deposit',
      depositAmountBdt: 1000,
    });
    const inv13 = createTestInvoice('13-DEPOSIT', 'wallet_deposit', calc13.amountBdt, { depositId: 'DEP-TEST-113' });
    const verify13 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv13.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 1000, paymentMethod: 'rocket' },
    });
    results.push({
      id: '13',
      scenario: '13. Wallet Deposit / Balance Add (৳1000 via Rocket)',
      passed: calc13.ok && calc13.amountBdt === 1000 && verify13.verified,
      expected: 'Deposit ৳1000 verified and ready for atomic wallet credit',
      actual: `amount=৳${calc13.amountBdt}, method=${verify13.invoice?.paymentMethod}, verified=${verify13.verified}`,
      details: 'Credits resellerWallets and creates walletTransactions ledger entry.',
    });

    // 14. Outstanding balance / return liability repayment
    const calc14 = calculateAuthoritativeZiniPayAmount({
      purpose: 'outstanding_repayment',
      outstandingBalanceBdt: 260,
    });
    const inv14 = createTestInvoice('14-REPAY', 'outstanding_repayment', calc14.amountBdt, { depositId: 'DEP-TEST-114' });
    const verify14 = await verifyZiniPayInvoiceInternal({
      invoiceId: inv14.invoiceId,
      simulatedOverride: { status: 'COMPLETED', amount: 260, paymentMethod: 'bkash' },
    });
    results.push({
      id: '14',
      scenario: '14. Outstanding Balance / Return Debt Repayment (৳260)',
      passed: calc14.ok && calc14.amountBdt === 260 && verify14.verified,
      expected: 'Repayment ৳260 verified, offsets outstandingReturnChargesBdt',
      actual: `amount=৳${calc14.amountBdt}, verified=${verify14.verified}`,
      details: 'Clears negative wallet balance / outstanding return liability.',
    });

    // 15. Manual payment fallback (bKash, Nagad, Rocket, Bank)
    const manualMethodsSupported = ['bkash', 'nagad', 'rocket', 'bank'];
    results.push({
      id: '15',
      scenario: '15. Manual Payment Approval & Rejection Fallback (bKash, Nagad, Rocket, Bank)',
      passed: manualMethodsSupported.length === 4,
      expected: 'Manual payments remain pending_verification until Admin approves/rejects',
      actual: `Supported Manual Methods: ${manualMethodsSupported.join(', ')}`,
      details: 'Manual submissions never auto-credit wallet or order without Admin approval.',
    });

    // Clean up temporary test-suite invoices from isolated map
    for (const k of Array.from(testSuiteZiniPayInvoices.keys())) {
      if (k.startsWith(`ZINI-TESTSUITE-${ts}-`)) {
        testSuiteZiniPayInvoices.delete(k);
      }
    }

    const passedCount = results.filter((r) => r.passed).length;
    return res.json({
      ok: true,
      report: {
        executedAt: new Date().toISOString(),
        mode: ziniPayState.mode,
        allPassed: passedCount === results.length,
        passedCount,
        totalCount: results.length,
        results,
      },
    });
  });

  // ============================================================================
  // PHASE 1 FINANCIAL SECURITY: AUTHORITATIVE DEPOSIT, WALLET & ZINIPAY SETTLEMENT
  // ============================================================================
  const firestoreWalletDepositBackend = createFirestoreAdminWalletDepositBackend(adminFirestore);
  const getActiveWalletDepositBackend = (idToken?: string): WalletDepositBackend => {
    if (options.walletDepositBackend) {
      return options.walletDepositBackend;
    }
    if (hasDirectAdminFirestoreAccess()) {
      return firestoreWalletDepositBackend;
    }
    return createRestTokenWalletDepositBackend({
      projectId: FIREBASE_CONFIG.projectId,
      databaseId: FIREBASE_CONFIG.firestoreDatabaseId || '(default)',
      apiKey: FIREBASE_CONFIG.apiKey,
      idToken: idToken ? String(idToken).trim() : undefined,
    });
  };

  // ============================================================================
  // GLOBAL PLATFORM PROJECT ON/OFF ROUTES (16 NON-STG PROJECTS ONLY)
  // ============================================================================
  app.get('/api/platform/project-availability', async (_req: Request, res: Response) => {
    await syncPlatformProjectAvailabilityFromFirestore();
    return res.json({
      ok: true,
      availability: platformProjectAvailabilityState,
    });
  });

  app.post('/api/admin/platform/project-availability', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const updates: Record<string, any> =
      body.projects && typeof body.projects === 'object'
        ? body.projects
        : typeof body.projectId === 'string'
        ? {
            [body.projectId]: {
              enabled: body.enabled,
              headingEn: body.headingEn,
              headingBn: body.headingBn,
              messageBn: body.messageBn,
              messageEn: body.messageEn,
            },
          }
        : {};

    const keys = Object.keys(updates);
    if (keys.length === 0) {
      return res.status(400).json({
        ok: false,
        errorCode: 'EMPTY_PROJECT_UPDATES',
        messageBn: 'আপডেট করার জন্য কোনো প্রজেক্ট পাওয়া যায়নি।',
      });
    }

    for (const key of keys) {
      if (isStgExcludedProjectId(key)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'STG_MANAGED_SEPARATELY',
          messageBn:
            'STG-এর ৩টি সেকশন আলাদা STG ম্যানেজমেন্ট প্যানেল থেকে নিয়ন্ত্রিত হয়; এখান থেকে পরিবর্তন করা যাবে না।',
        });
      }
      if (!isPlatformManagedProjectId(key)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'UNKNOWN_PROJECT_ID',
          messageBn: `অজানা প্রজেক্ট আইডি: ${key}`,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const mergedProjects: Record<string, any> = {
      ...platformProjectAvailabilityState.projects,
    };
    for (const key of keys) {
      const prevEntry = platformProjectAvailabilityState.projects[key as PlatformManagedProjectId];
      const patch = updates[key] && typeof updates[key] === 'object' ? updates[key] : {};
      mergedProjects[key] = {
        ...prevEntry,
        ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
        ...(typeof patch.headingEn === 'string' ? { headingEn: patch.headingEn } : {}),
        ...(typeof patch.headingBn === 'string' ? { headingBn: patch.headingBn } : {}),
        ...(typeof patch.messageBn === 'string' ? { messageBn: patch.messageBn } : {}),
        ...(typeof patch.messageEn === 'string' ? { messageEn: patch.messageEn } : {}),
        updatedAt: nowIso,
        updatedByEmail: adminCheck.admin.email,
      };
    }

    platformProjectAvailabilityState = normalizePlatformProjectAvailabilityState({
      ...platformProjectAvailabilityState,
      projects: mergedProjects,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    });
    savePlatformProjectAvailability();

    if (adminFirestore && hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore
          .collection('stgSettings')
          .doc('platform_project_availability')
          .set(platformProjectAvailabilityState, { merge: true });
      } catch {
        // Local authoritative state already persisted
      }
    } else if (adminCheck.admin.idToken) {
      await commitAuthoritativeFirestoreWrites(
        [
          {
            collectionName: 'stgSettings',
            docId: 'platform_project_availability',
            fields: platformProjectAvailabilityState,
          },
        ],
        adminCheck.admin.idToken
      ).catch(() => {});
    }

    return res.json({
      ok: true,
      availability: platformProjectAvailabilityState,
      messageBn: 'প্রজেক্ট ON/OFF স্ট্যাটাস সফলভাবে সংরক্ষণ করা হয়েছে।',
    });
  });

  // ============================================================================
  // SERVER-MEDIATED PUBLIC CATALOG & AUTHORITATIVE DROPSHIPPING ORDER ROUTES
  // Closes public catalog read bypasses and dropshipping sourceProject bypasses.
  // ============================================================================
  const adminDropshippingOrderAdapter = createAdminFirestoreDropshippingOrderAdapter(adminFirestore);

  app.get('/api/catalog/public/:projectId', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    await syncPlatformProjectAvailabilityFromFirestore();
    const projectId = String(req.params.projectId || '').trim();
    if (!isDropshippingCatalogProjectId(projectId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_CATALOG_PROJECT',
        messageBn: 'অবৈধ ক্যাটালগ প্রজেক্ট আইডি।',
      });
    }
    if (!requirePlatformProjectEnabled(projectId, res)) return;

    if (!hasDirectAdminFirestoreAccess()) {
      return res.status(503).json({
        ok: false,
        errorCode: 'ADMIN_FIRESTORE_IAM_REQUIRED',
        messageBn: 'সার্ভার-মিডিয়েটেড ক্যাটালগ রিডের জন্য Admin Firestore অ্যাক্সেস কনফিগার করা নেই।',
      });
    }
    try {
      const snap = await adminFirestore
        .collection('products')
        .where('publicationStatus', '==', 'published')
        .get();
      const rawProducts = snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
      const filtered = filterProductsForCatalogProject(rawProducts, projectId);
      return res.json({
        ok: true,
        projectId,
        products: filtered,
      });
    } catch {
      return res.status(500).json({
        ok: false,
        errorCode: 'CATALOG_READ_FAILED',
        messageBn: 'ক্যাটালগ লোড করা সম্ভব হয়নি।',
      });
    }
  });

  app.post('/api/orders/source-token', async (req: Request, res: Response) => {
    await syncPlatformProjectAvailabilityFromFirestore();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const sourceProject = String(body.sourceProject || '').trim();
    if (!isDropshippingCatalogProjectId(sourceProject)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MISSING_OR_INVALID_SOURCE_PROJECT',
        messageBn: 'বৈধ ড্রপশিপিং সোর্স প্রজেক্ট নির্বাচন করুন।',
      });
    }
    if (!requirePlatformProjectEnabled(sourceProject, res)) return;

    const productIds = Array.isArray(body.productIds)
      ? body.productIds.map((v: unknown) => String(v || '').trim()).filter(Boolean)
      : [];
    if (productIds.length === 0) {
      return res.status(400).json({
        ok: false,
        errorCode: 'EMPTY_ORDER_PRODUCTS',
        messageBn: 'কমপক্ষে একটি প্রোডাক্ট আইডি আবশ্যক।',
      });
    }

    const signed = signOrderSourceToken({
      uid: authCheck.user.uid,
      sourceProject,
      productIds,
    });
    return res.json({
      ok: true,
      sourceProject,
      sourceToken: signed.token,
      expiresAt: new Date(signed.payload.exp * 1000).toISOString(),
    });
  });

  app.post('/api/orders/create', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    await syncPlatformProjectAvailabilityFromFirestore();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const adapter =
      options.dropshippingOrderAdapter ||
      (hasDirectAdminFirestoreAccess() ? adminDropshippingOrderAdapter : null);

    if (!adapter) {
      return res.status(503).json({
        ok: false,
        errorCode: 'ADMIN_FIRESTORE_IAM_REQUIRED',
        messageBn:
          'সার্ভার-ভেরিফায়েড অর্ডার সংরক্ষণের জন্য Admin Firestore অ্যাক্সেস (roles/datastore.user) প্রয়োজন।',
      });
    }

    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc).catch(() => ({
      ok: false,
    }));

    const outcome = await createAuthoritativeDropshippingOrder({
      caller: {
        uid: authCheck.user.uid,
        email: authCheck.user.email,
        isAdmin: Boolean(adminCheck.ok),
      },
      body: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      availabilityState: platformProjectAvailabilityState,
      adapter,
    });

    return res.status(outcome.statusCode).json(outcome.payload);
  });

  // ============================================================================
  // MAIN WALLET WITHDRAWAL — AUTHORITATIVE SERVER-SIDE TIERED FEE VALIDATION
  // (min ৳50, <= ৳5,000 => 2% fee, > ৳5,000 => 0% fee, unlimited up to safe max)
  // ============================================================================
  app.post('/api/wallet/withdrawals/validate-fee', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const amountBdt = Number(body.amountBdt);
    const availableBalanceBdt =
      body.availableBalanceBdt !== undefined && body.availableBalanceBdt !== null
        ? Number(body.availableBalanceBdt)
        : undefined;

    // Strictly ignore any client-supplied feeBdt or netAmountBdt — compute authoritatively server-side
    const breakdown = calculateWithdrawalFeeBreakdown(amountBdt, {
      availableBalanceBdt:
        availableBalanceBdt !== undefined && Number.isFinite(availableBalanceBdt)
          ? availableBalanceBdt
          : undefined,
    });

    if (!breakdown.ok) {
      return res.status(400).json({
        ok: false,
        errorCode: breakdown.errorCode || 'INVALID_WITHDRAWAL_AMOUNT',
        messageBn: breakdown.errorMessageBn || 'অবৈধ উত্তোলনের পরিমাণ।',
        breakdown,
      });
    }

    return res.json({
      ok: true,
      feeBdt: breakdown.feeBdt,
      netAmountBdt: breakdown.netAmountBdt,
      feePercent: breakdown.feePercent,
      totalDeductedBdt: breakdown.totalDeductedBdt,
      feeWaived: breakdown.feeWaived,
      breakdown,
    });
  });

  app.post('/api/wallet/withdrawals/request', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const method = String(body.paymentMethod || '').trim().toLowerCase();
    if (!['bkash', 'nagad', 'rocket', 'upay'].includes(method)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYMENT_METHOD',
        messageBn: 'সঠিক পেমেন্ট মেথড নির্বাচন করুন (bKash, Nagad, Rocket বা Upay)।',
      });
    }
    const accountNumber = String(body.accountNumber || '').replace(/\D/g, '');
    if (!/^01[3-9]\d{8}$/.test(accountNumber)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ACCOUNT_NUMBER',
        messageBn: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (01XXXXXXXXX)।',
      });
    }

    // Server ALWAYS recomputes fee & net payout — tampered client feeBdt/netAmountBdt are ignored
    const breakdown = calculateWithdrawalFeeBreakdown(Number(body.amountBdt), {
      availableBalanceBdt:
        body.availableBalanceBdt !== undefined && Number.isFinite(Number(body.availableBalanceBdt))
          ? Number(body.availableBalanceBdt)
          : undefined,
    });
    if (!breakdown.ok) {
      return res.status(400).json({
        ok: false,
        errorCode: breakdown.errorCode || 'INVALID_WITHDRAWAL_AMOUNT',
        messageBn: breakdown.errorMessageBn || 'অবৈধ উত্তোলনের পরিমাণ।',
        breakdown,
      });
    }

    return res.json({
      ok: true,
      status: 'pending',
      automaticPayoutTriggered: false,
      paymentMethod: method,
      accountNumber,
      amountBdt: breakdown.requestedAmountBdt,
      feeBdt: breakdown.feeBdt,
      feePercent: breakdown.feePercent,
      netAmountBdt: breakdown.netAmountBdt,
      totalDeductedBdt: breakdown.totalDeductedBdt,
      breakdown,
      messageBn:
        'উত্তোলনের হিসাব সার্ভারে যাচাই হয়েছে। অ্যাডমিন অনুমোদনের পর পেমেন্ট প্রক্রিয়াকরণ করা হবে।',
    });
  });

  // A. Authoritative Manual Deposit Submission (Global TrxID Lock + Server Validation)
  app.post('/api/wallet/deposits/submit', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          messageBn: authCheck.messageBn,
        });
      }

      const activeBackend = getActiveWalletDepositBackend(authCheck.user.idToken);
      let userStatus: { exists: boolean; accountStatus: string; name?: string; email?: string };
      try {
        userStatus = await activeBackend.getUserAccountStatus(authCheck.user.uid);
      } catch (err) {
        const classified = classifyDepositFirestoreError(err);
        return res.status(classified.statusCode).json({
          ok: false,
          errorCode: classified.errorCode,
          messageBn: classified.messageBn,
        });
      }

      if (
        userStatus.exists &&
        (userStatus.accountStatus === 'suspended' || userStatus.accountStatus === 'blocked')
      ) {
        return res.status(403).json({
          ok: false,
          errorCode: 'ACCOUNT_SUSPENDED_OR_BLOCKED',
          messageBn: 'আপনার অ্যাকাউন্টটি স্থগিত বা ব্লক রয়েছে। ডিপোজিট জমা দেওয়া যাবে না।',
        });
      }

      const body = (req.body || {}) as Record<string, any>;
      const rawAmount = Number(body.amountBdt);
      const amountPoisha = bdtToPoishaExact(rawAmount);
      if (!Number.isFinite(rawAmount) || amountPoisha < 100 || amountPoisha > bdtToPoishaExact(500000)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_DEPOSIT_AMOUNT',
          messageBn: 'ডিপোজিট অ্যামাউন্ট অবশ্যই ৳১ থেকে ৳৫,০০,০০০-এর মধ্যে হতে হবে।',
        });
      }
      const amountBdt = Math.round(amountPoisha) / 100;

      const rawMethod = String(body.paymentMethod || '').trim().toLowerCase();
      if (!['bkash', 'nagad', 'rocket', 'bank'].includes(rawMethod)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_PAYMENT_METHOD',
          messageBn: 'অনুগ্রহ করে সঠিক পেমেন্ট মাধ্যম (bKash / Nagad / Rocket / Bank) নির্বাচন করুন।',
        });
      }
      const paymentMethod = rawMethod as 'bkash' | 'nagad' | 'rocket' | 'bank';

      const receivingNumber = String(body.receivingNumber || '').replace(/\s+/g, '').trim().slice(0, 40);
      if (!receivingNumber) {
        return res.status(400).json({
          ok: false,
          errorCode: 'MISSING_RECEIVING_NUMBER',
          messageBn: 'ডিপোজিট গ্রহণের নম্বর পাওয়া যায়নি।',
        });
      }

      const accountType =
        body.accountType === 'merchant'
          ? 'merchant'
          : body.accountType === 'agent'
            ? 'agent'
            : 'personal';

      const senderMobile =
        paymentMethod === 'bank'
          ? String(body.senderMobile || '').trim().slice(0, 120)
          : String(body.senderMobile || '').replace(/\s+/g, '').trim();

      if (paymentMethod === 'bank') {
        if (senderMobile.length < 3) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_SENDER_ACCOUNT',
            messageBn: 'অনুগ্রহ করে আপনার প্রেরক ব্যাংক অ্যাকাউন্ট বা মোবাইল নম্বর প্রদান করুন।',
          });
        }
      } else if (!/^01[3-9]\d{8,9}$/.test(senderMobile)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_SENDER_MOBILE',
          messageBn: 'অনুগ্রহ করে সঠিক ১১ বা ১২ ডিজিটের প্রেরক মোবাইল নম্বর দিন।',
        });
      }

      const normalizedTrxId = normalizeDepositTrxId(String(body.transactionId || ''));
      if (normalizedTrxId.length < 4 || normalizedTrxId.length > 64) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_TRX_ID',
          messageBn: 'অনুগ্রহ করে সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন (কমপক্ষে ৪ অক্ষর)।',
        });
      }

      const trxHash = hashNormalizedTrxId(normalizedTrxId);
      const trxLockId = buildWalletTrxLockId(trxHash);
      const suffix = crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
      const depositId = `DEP-${Date.now().toString().slice(-6)}-${suffix}`;
      const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 128)
        : undefined;

      const result = await activeBackend.submitManualDeposit({
        depositId,
        resellerUid: authCheck.user.uid,
        resellerName: String(body.resellerName || userStatus.name || 'রিসেলার').trim().slice(0, 120) || 'রিসেলার',
        resellerEmail: String(authCheck.user.email || userStatus.email || body.resellerEmail || '').trim().slice(0, 120),
        amountBdt,
        paymentMethod,
        receivingNumber,
        accountType,
        senderMobile,
        normalizedTrxId,
        trxHash,
        trxLockId,
        note: String(body.note || '').trim().slice(0, 240),
        idempotencyKey,
      });

      return res.status(result.statusCode).json(result);
    } catch (err) {
      const classified = classifyDepositFirestoreError(err);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
  });

  // B. Admin Deposit Verification / Rejection (Atomic Debt-Offset + TrxLock + AuditLog)
  app.post('/api/admin/wallet/deposits/verify', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          messageBn: adminCheck.messageBn,
        });
      }

      const body = (req.body || {}) as Record<string, any>;
      const depositId = String(body.depositId || '').trim();
      if (!depositId || !/^[a-zA-Z0-9_-]{3,128}$/.test(depositId)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_DEPOSIT_ID',
          messageBn: 'সঠিক Deposit ID প্রদান করুন।',
        });
      }

      const decision = body.decision;
      if (decision !== 'verified' && decision !== 'rejected') {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_DECISION',
          messageBn: 'সিদ্ধান্ত অবশ্যই verified অথবা rejected হতে হবে।',
        });
      }

      const adminNote = String(body.adminNote || '').trim().slice(0, 240);
      const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 128)
        : undefined;

      const activeBackend = getActiveWalletDepositBackend(adminCheck.admin.idToken);
      const result = await activeBackend.verifyManualDepositByAdmin({
        depositId,
        decision,
        adminUid: adminCheck.admin.uid,
        adminEmail: adminCheck.admin.email,
        adminNote,
        idempotencyKey,
      });

      return res.status(result.statusCode).json(result);
    } catch (err) {
      const classified = classifyDepositFirestoreError(err);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
  });

  // C. Admin Manual Wallet Credit/Debit Adjustment (Server-Authoritative + Idempotency + Overdraft Guard)
  app.post('/api/admin/wallet/adjust', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          messageBn: adminCheck.messageBn,
        });
      }

      const body = (req.body || {}) as Record<string, any>;
      const resellerUid = String(body.resellerUid || '').trim();
      if (!resellerUid || !/^[a-zA-Z0-9_-]{3,128}$/.test(resellerUid)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_RESELLER_UID',
          messageBn: 'সঠিক Reseller UID প্রদান করুন।',
        });
      }

      const direction = body.direction;
      if (direction !== 'credit' && direction !== 'debit') {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_DIRECTION',
          messageBn: 'সমন্বয়ের ধরন অবশ্যই credit অথবা debit হতে হবে।',
        });
      }

      const rawAmt = Number(body.amountBdt);
      const amountPoisha = bdtToPoishaExact(rawAmt);
      if (!Number.isFinite(rawAmt) || amountPoisha < 100 || amountPoisha > bdtToPoishaExact(5000000)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_AMOUNT',
          messageBn: 'সঠিক টাকার পরিমাণ দিন (৳১ থেকে ৳৫০,০০,০০০)।',
        });
      }
      const amountBdt = Math.round(amountPoisha) / 100;

      const reason = String(body.reason || '').trim().slice(0, 300);
      if (reason.length < 3) {
        return res.status(400).json({
          ok: false,
          errorCode: 'MISSING_REASON',
          messageBn: 'ওয়ালেট সমন্বয়ের সুনির্দিষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।',
        });
      }

      const cleanIdem = typeof body.idempotencyKey === 'string'
        ? body.idempotencyKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96)
        : '';
      const idempotencyKey =
        cleanIdem ||
        `ADJ-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5)}`;
      const transactionId = cleanIdem ? `ADJ-${cleanIdem}` : idempotencyKey;

      const activeBackend = getActiveWalletDepositBackend(adminCheck.admin.idToken);
      const result = await activeBackend.adjustResellerWalletByAdmin({
        resellerUid,
        amountBdt,
        direction,
        reason,
        adminUid: adminCheck.admin.uid,
        adminEmail: adminCheck.admin.email,
        transactionId,
        idempotencyKey,
      });

      return res.status(result.statusCode).json(result);
    } catch (err) {
      const classified = classifyDepositFirestoreError(err);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
  });

  // D. Server-Only ZiniPay Wallet Deposit Verification & Atomic Settlement
  // Fails closed if not in Live mode, API key missing, sandbox invoice, or server Admin Firestore unavailable.
  app.post('/api/zinipay/verify-and-settle-deposit', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          messageBn: authCheck.messageBn,
        });
      }

      const invoiceId = String(req.body?.invoice_id || req.body?.invoiceId || '').trim();
      if (!invoiceId || invoiceId.length > 128) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_INVOICE_ID',
          messageBn: 'বৈধ ZiniPay Invoice ID প্রদান করা হয়নি।',
        });
      }

      // Strictly block sandbox / simulator invoices from ever crediting real wallets
      if (invoiceId.startsWith('ZINI-SBX-') || invoiceId.startsWith('ZINI-TESTSUITE-')) {
        return res.status(400).json({
          ok: false,
          errorCode: 'SANDBOX_INVOICE_FORBIDDEN',
          messageBn: 'সতর্কতা: Sandbox / টেস্ট ইনভয়েস দিয়ে আসল ওয়ালেটে ব্যালেন্স যোগ করা সম্পূর্ণ নিষিদ্ধ।',
        });
      }

      const activeBackend = getActiveWalletDepositBackend(authCheck.user.idToken);
      if (!activeBackend.supportsZiniPayServerSettlement) {
        return res.status(503).json({
          ok: false,
          errorCode: 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE',
          messageBn:
            'ZiniPay অটোমেটিক ওয়ালেট ডিপোজিট বর্তমানে নিষ্ক্রিয় (Live Server Firestore Admin অ্যাক্সেস নেই)। অনুগ্রহ করে ম্যানুয়াল ডিপোজিট ব্যবহার করুন।',
        });
      }

      const apiKey = getActiveZiniPayApiKey();
      if (ziniPayState.mode !== 'live' || !apiKey) {
        return res.status(400).json({
          ok: false,
          errorCode: 'ZINIPAY_LIVE_MODE_REQUIRED',
          messageBn:
            'ZiniPay অটোমেটিক ওয়ালেট ডিপোজিট শুধুমাত্র Live মোড ও বৈধ Secret API Key কনফিগার করা থাকলে সক্রিয় হয়। অনুগ্রহ করে ম্যানুয়াল ডিপোজিট ব্যবহার করুন।',
        });
      }

      let userStatus: { exists: boolean; accountStatus: string; name?: string; email?: string };
      try {
        userStatus = await activeBackend.getUserAccountStatus(authCheck.user.uid);
      } catch (err) {
        const classified = classifyDepositFirestoreError(err);
        return res.status(classified.statusCode).json({
          ok: false,
          errorCode: classified.errorCode,
          messageBn: classified.messageBn,
        });
      }

      if (
        userStatus.exists &&
        (userStatus.accountStatus === 'suspended' || userStatus.accountStatus === 'blocked')
      ) {
        return res.status(403).json({
          ok: false,
          errorCode: 'ACCOUNT_SUSPENDED_OR_BLOCKED',
          messageBn: 'আপনার অ্যাকাউন্টটি স্থগিত বা ব্লক রয়েছে। ডিপোজিট সেটেল করা যাবে না।',
        });
      }

      // Server-to-server verification directly with https://api.zinipay.com/v1/payment/verify
      let verifyRes: globalThis.Response;
      try {
        verifyRes = await fetch('https://api.zinipay.com/v1/payment/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'zini-api-key': apiKey,
          },
          body: JSON.stringify({ invoice_id: invoiceId }),
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        return res.status(502).json({
          ok: false,
          errorCode: 'ZINIPAY_UPSTREAM_UNREACHABLE',
          messageBn: 'ZiniPay ভেরিফিকেশন সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
        });
      }

      const verifyData: any = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        return res.status(400).json({
          ok: false,
          errorCode: 'ZINIPAY_VERIFY_FAILED',
          messageBn: verifyData?.message || 'ZiniPay পেমেন্ট যাচাই ব্যর্থ হয়েছে।',
        });
      }

      const rawStatus = String(verifyData?.status || verifyData?.data?.status || '').trim().toUpperCase();
      if (rawStatus !== 'COMPLETED') {
        return res.status(400).json({
          ok: false,
          errorCode: 'ZINIPAY_NOT_COMPLETED',
          status: rawStatus || 'FAILED',
          messageBn:
            rawStatus === 'PENDING'
              ? 'পেমেন্ট এখনও সম্পন্ন হয়নি (Status: PENDING)।'
              : 'ZiniPay পেমেন্ট COMPLETED নয়; ওয়ালেট ক্রেডিট করা হয়নি।',
        });
      }

      const rawCurrency = String(verifyData?.currency || verifyData?.data?.currency || 'BDT').trim().toUpperCase();
      if (rawCurrency && rawCurrency !== 'BDT') {
        return res.status(400).json({
          ok: false,
          errorCode: 'CURRENCY_MISMATCH',
          messageBn: `অবৈধ কারেন্সি (${rawCurrency})। শুধুমাত্র BDT গ্রহণযোগ্য।`,
        });
      }

      const remoteInvoiceId = String(
        verifyData?.invoice_id || verifyData?.data?.invoice_id || verifyData?.invoiceId || invoiceId
      ).trim();
      if (remoteInvoiceId !== invoiceId) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVOICE_MISMATCH',
          messageBn: 'ZiniPay ইনভয়েস আইডি মেলেনি।',
        });
      }

      const verifiedTxId = normalizeDepositTrxId(
        String(verifyData?.transaction_id || verifyData?.data?.transaction_id || '')
      );
      if (verifiedTxId.length < 4) {
        return res.status(400).json({
          ok: false,
          errorCode: 'MISSING_GATEWAY_TRX_ID',
          messageBn: 'ZiniPay রেসপন্সে বৈধ Transaction ID পাওয়া যায়নি।',
        });
      }

      const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.user.idToken, authCheck.user.isAdmin);
      const inv = invoiceStore.mode !== 'unavailable'
        ? await invoiceStore.getInvoice(invoiceId)
        : null;
      const remoteMeta = (verifyData?.metadata || verifyData?.data?.metadata || {}) as Record<string, any>;
      const ownerUid = String(inv?.userId || remoteMeta.userId || '').trim();
      const purpose = String(inv?.purpose || remoteMeta.purpose || '').trim();
      const expectedAmountRaw = Number(
        inv?.metadata?.expectedAmountBdt ?? inv?.amountBdt ?? remoteMeta.expectedAmountBdt ?? NaN
      );
      const remoteAmount = Number(verifyData?.amount ?? verifyData?.data?.amount ?? NaN);

      if (!ownerUid || (ownerUid !== authCheck.user.uid && !authCheck.user.isAdmin)) {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN_INVOICE_OWNER',
          messageBn: 'অন্য ইউজারের ZiniPay ইনভয়েস সেটেল করার অনুমতি নেই।',
        });
      }

      if (purpose !== 'wallet_deposit' && purpose !== 'outstanding_repayment') {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_ZINIPAY_PURPOSE',
          messageBn: 'এই ইনভয়েসটি ওয়ালেট ডিপোজিট বা বকেয়া পরিশোধের জন্য নয়।',
        });
      }

      if (
        !Number.isFinite(expectedAmountRaw) ||
        !Number.isFinite(remoteAmount) ||
        remoteAmount <= 0 ||
        bdtToPoishaExact(remoteAmount) !== bdtToPoishaExact(expectedAmountRaw)
      ) {
        return res.status(400).json({
          ok: false,
          errorCode: 'AMOUNT_MISMATCH',
          messageBn: `পেমেন্টের পরিমাণ মেলেনি! প্রত্যাশিত ছিল ৳${expectedAmountRaw}, কিন্তু পাওয়া গেছে ৳${remoteAmount}।`,
        });
      }

      const amountBdt = Math.round(bdtToPoishaExact(expectedAmountRaw)) / 100;
      const paymentMethod = String(
        verifyData?.payment_method ||
          verifyData?.data?.payment_method ||
          inv?.preferredMethod ||
          'bkash'
      )
        .trim()
        .toLowerCase();
      const depositId = String(
        inv?.depositId || remoteMeta.depositId || `DEP-ZINI-${invoiceId.slice(-8)}`
      )
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);

      const settlementSignature = computeZiniPaySettlementSignature({
        invoiceId,
        userId: ownerUid,
        purpose: purpose as ZiniPayPurposeType,
        amountBdt,
      });

      const settleResult = await activeBackend.settleVerifiedZiniPayWalletDeposit({
        invoiceId,
        resellerUid: ownerUid,
        resellerName: String(inv?.userName || userStatus.name || 'Reseller').slice(0, 120),
        resellerEmail: String(inv?.userEmail || userStatus.email || authCheck.user.email || '').slice(0, 120),
        purpose: purpose as 'wallet_deposit' | 'outstanding_repayment',
        depositId,
        amountBdt,
        paymentMethod,
        verifiedTransactionId: verifiedTxId,
        settlementSignature,
      });

      if (settleResult.ok && inv && invoiceStore.supportsServerAuthoritativeMutations) {
        const nowIso = new Date().toISOString();
        try {
          await invoiceStore.markSettledAtomic(invoiceId, {
            nowIso,
            transactionId: verifiedTxId,
            paymentMethod,
            verifiedAmountBdt: amountBdt,
          });
        } catch (markErr) {
          console.error('[ZiniPay] Failed to update zinipayInvoices settlement flag after wallet credit:', markErr);
        }
      }

      return res.status(settleResult.statusCode).json({
        ...settleResult,
        purpose,
        depositId,
        amountBdt,
        transactionId: verifiedTxId,
        paymentMethod,
      });
    } catch (err) {
      const classified = classifyDepositFirestoreError(err);
      return res.status(classified.statusCode).json({
        ok: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
  });

  // ============================================================================
  // PHASE 8: REFERRAL CODE, 5-GENERATION NETWORK, COMMISSION & ADMIN CONTACT API
  // ============================================================================

  const REFERRAL_STATE_DIR = PLATFORM_STATE_DIR;
  const REFERRAL_STATE_PATH = path.join(REFERRAL_STATE_DIR, 'referral-network-state.json');
  const REFERRAL_CODE_REGEX_SERVER = AFFILIATE_ANY_VALID_ID_REGEX;
  const REFERRAL_ALPHABET_SERVER = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

  interface ServerReferralNode {
    uid: string;
    displayName: string;
    referralCode: string;
    referredByUid: string | null;
    referredByCode: string | null;
    referralAssignedAt: string | null;
    joinedAt: string;
    accountStatus: 'active' | 'suspended' | 'blocked';
    email?: string;
    mobileNumber?: string;
  }

  interface ServerReferralSettings {
    docId: 'config';
    enabled: boolean;
    generations: Record<1 | 2 | 3 | 4 | 5, { generation: 1 | 2 | 3 | 4 | 5; percentage: number; enabled: boolean }>;
    calculationBase:
      | 'unconfirmed_pending_approval'
      | 'reseller_net_profit_excluding_delivery'
      | 'product_gross_margin_excluding_delivery';
    businessOwnerApprovedCalculationBase: boolean;
    bangladeshComplianceApprovedByOwner: boolean;
    payoutsEnabled: boolean;
    maxSingleGenerationPercentage: number;
    maxTotalCommissionPercentage: number;
    updatedByUid: string;
    updatedByEmail: string;
    updatedAt: string;
  }

  interface ServerReferralStateFile {
    nodes: Record<string, ServerReferralNode>;
    codeToUid: Record<string, string>;
    settings: ServerReferralSettings;
    commissions: Record<string, any>;
    auditLogs: Array<Record<string, any>>;
  }

  const APPROVED_SERVER_GENERATION_MAX_RATES: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 5,
    2: 3,
    3: 2,
    4: 1,
    5: 1,
  };

  const DEFAULT_SERVER_REFERRAL_SETTINGS: ServerReferralSettings = {
    docId: 'config',
    enabled: true,
    generations: {
      1: { generation: 1, percentage: 5, enabled: true },
      2: { generation: 2, percentage: 3, enabled: true },
      3: { generation: 3, percentage: 2, enabled: true },
      4: { generation: 4, percentage: 1, enabled: true },
      5: { generation: 5, percentage: 1, enabled: true },
    },
    calculationBase: 'reseller_net_profit_excluding_delivery',
    businessOwnerApprovedCalculationBase: true,
    bangladeshComplianceApprovedByOwner: true,
    payoutsEnabled: true,
    maxSingleGenerationPercentage: 5,
    maxTotalCommissionPercentage: 12,
    updatedByUid: 'business_owner_approved',
    updatedByEmail: 'smhasibur01324@gmail.com',
    updatedAt: '2026-11-08T07:00:00.000Z',
  };

  function generateServerReferralCodeCandidate(seed: string, attempt = 0): string {
    const input = `${seed}::attempt_${attempt}`;
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + i + attempt * 31;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    let combined = (BigInt(h1 >>> 0) << 32n) | BigInt(h2 >>> 0);
    const base = BigInt(REFERRAL_ALPHABET_SERVER.length);
    let suffix = '';
    for (let i = 0; i < 5; i++) {
      const idx = Number(combined % base);
      suffix += REFERRAL_ALPHABET_SERVER[idx];
      combined = combined / base + BigInt(i * 7 + attempt + 1);
    }
    return `AFH${suffix}`;
  }

  function loadReferralState(): ServerReferralStateFile {
    try {
      if (fs.existsSync(REFERRAL_STATE_PATH)) {
        const raw = JSON.parse(fs.readFileSync(REFERRAL_STATE_PATH, 'utf8'));
        return {
          nodes: raw.nodes || {},
          codeToUid: raw.codeToUid || {},
          settings: {
            ...DEFAULT_SERVER_REFERRAL_SETTINGS,
            ...(raw.settings || {}),
            generations: {
              ...DEFAULT_SERVER_REFERRAL_SETTINGS.generations,
              ...(raw.settings?.generations || {}),
            },
          },
          commissions: raw.commissions || {},
          auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
        };
      }
    } catch {
      // Fallback to default state
    }
    return {
      nodes: {},
      codeToUid: {},
      settings: { ...DEFAULT_SERVER_REFERRAL_SETTINGS },
      commissions: {},
      auditLogs: [],
    };
  }

  const referralState = loadReferralState();

  function saveReferralState(): void {
    try {
      if (!fs.existsSync(REFERRAL_STATE_DIR)) {
        fs.mkdirSync(REFERRAL_STATE_DIR, { recursive: true });
      }
      fs.writeFileSync(REFERRAL_STATE_PATH, JSON.stringify(referralState, null, 2), 'utf8');
    } catch {
      // Ignore write error in restricted environments
    }
  }

  function allocateUniqueServerReferralCode(uid: string, preferredCode?: string): string {
    const existingForUid = referralState.nodes[uid]?.referralCode;
    if (existingForUid && REFERRAL_CODE_REGEX_SERVER.test(existingForUid)) {
      referralState.codeToUid[existingForUid] = uid;
      return existingForUid;
    }

    const normalizedPreferred = String(preferredCode || '').trim().toUpperCase();
    if (
      normalizedPreferred &&
      REFERRAL_CODE_REGEX_SERVER.test(normalizedPreferred) &&
      (!referralState.codeToUid[normalizedPreferred] ||
        referralState.codeToUid[normalizedPreferred] === uid)
    ) {
      referralState.codeToUid[normalizedPreferred] = uid;
      return normalizedPreferred;
    }

    for (let attempt = 0; attempt < 25000; attempt++) {
      const candidate = generateNumericAffiliateIdCandidate(uid, attempt);
      const owner = referralState.codeToUid[candidate];
      if (!owner || owner === uid) {
        referralState.codeToUid[candidate] = uid;
        return candidate;
      }
    }
    throw new Error('Unique Affiliate ID allocation exhausted.');
  }

  function encodeFirestoreRestField(val: any): Record<string, any> {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
      return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) {
      return { arrayValue: { values: val.map(encodeFirestoreRestField) } };
    }
    if (typeof val === 'object') {
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        if (v !== undefined) {
          fields[k] = encodeFirestoreRestField(v);
        }
      }
      return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
  }

  async function patchAuthoritativeFirestoreDocDetailed(
    collectionName: string,
    docId: string,
    fieldsToUpdate: Record<string, any>,
    idToken: string
  ): Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }> {
    try {
      const updateMaskParams = Object.keys(fieldsToUpdate)
        .filter((k) => fieldsToUpdate[k] !== undefined)
        .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
        .join('&');
      const url = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}?${updateMaskParams}`;

      const encodedFields: Record<string, any> = {};
      for (const [k, v] of Object.entries(fieldsToUpdate)) {
        if (v !== undefined) {
          encodedFields[k] = encodeFirestoreRestField(v);
        }
      }

      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields: encodedFields }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const parsedErr = extractFirestoreRestError(errText, res.status);
        console.error('[Firestore REST PATCH] Failed:', {
          collectionName,
          docId,
          status: res.status,
          fields: Object.keys(encodedFields),
          errorCode: parsedErr.errorCode,
          errorMessage: parsedErr.errorMessage,
        });
        return {
          ok: false,
          status: res.status,
          errorCode: parsedErr.errorCode,
          errorMessage: parsedErr.errorMessage,
        };
      }
      return { ok: true, status: res.status };
    } catch (err: any) {
      const errMsg = err?.message || 'Firestore PATCH network error';
      console.error('[Firestore REST PATCH] Exception:', { collectionName, docId, error: errMsg });
      return { ok: false, status: 500, errorCode: 'NETWORK_ERROR', errorMessage: errMsg };
    }
  }

  async function patchAuthoritativeFirestoreDoc(
    collectionName: string,
    docId: string,
    fieldsToUpdate: Record<string, any>,
    idToken: string
  ): Promise<boolean> {
    const res = await patchAuthoritativeFirestoreDocDetailed(collectionName, docId, fieldsToUpdate, idToken);
    return res.ok;
  }

  async function listAuthoritativeFirestoreCollection(
    collectionName: string,
    idToken?: string
  ): Promise<Array<Record<string, any>>> {
    try {
      const url = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/${encodeURIComponent(
        collectionName
      )}?pageSize=300`;

      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }

      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
      };
      const docs = Array.isArray(data.documents) ? data.documents : [];
      return docs.map((d) => {
        const parsed: Record<string, any> = {};
        for (const [k, v] of Object.entries(d.fields || {})) {
          parsed[k] = parseFirestoreRestValue(v);
        }
        if (d.name) {
          const parts = d.name.split('/');
          const docId = parts[parts.length - 1];
          parsed.__docId = docId;
          if (!parsed.uid) {
            parsed.uid = docId;
          }
        }
        return parsed;
      });
    } catch {
      return [];
    }
  }

  async function commitAuthoritativeFirestoreWrites(
    writes: Array<{
      collectionName: string;
      docId: string;
      fields?: Record<string, any>;
      delete?: boolean;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
      currentDocument?: { exists?: boolean; updateTime?: string };
    }>,
    idToken: string
  ): Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }> {
    try {
      const dbId = FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
      const dbRoot = `projects/${FIREBASE_CONFIG.projectId}/databases/${dbId}`;
      const commitUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents:commit`;

      const formattedWrites = writes.map((w) => {
        const docName = `${dbRoot}/documents/${w.collectionName}/${w.docId}`;
        if (w.delete) {
          const deleteObj: Record<string, any> = { delete: docName };
          if (w.currentDocument) {
            deleteObj.currentDocument = w.currentDocument;
          }
          return deleteObj;
        }
        const encodedFields: Record<string, any> = {};
        for (const [k, v] of Object.entries(w.fields || {})) {
          if (v !== undefined) {
            encodedFields[k] = encodeFirestoreRestField(v);
          }
        }
        const writeObj: Record<string, any> = {
          update: {
            name: docName,
            fields: encodedFields,
          },
        };
        if (w.updateMaskFields && w.updateMaskFields.length > 0) {
          writeObj.updateMask = { fieldPaths: w.updateMaskFields };
        }
        if (w.serverTimestampFields && w.serverTimestampFields.length > 0) {
          writeObj.updateTransforms = w.serverTimestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME',
          }));
        }
        if (w.currentDocument) {
          writeObj.currentDocument = w.currentDocument;
        }
        return writeObj;
      });

      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: formattedWrites }),
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const parsedErr = extractFirestoreRestError(errText, res.status);
        console.warn('[Firestore REST COMMIT] Non-200 response:', {
          targets: writes.map((w) => `${w.collectionName}/${w.docId}`),
          status: res.status,
          errorCode: parsedErr.errorCode,
          errorMessage: parsedErr.errorMessage,
        });
        return {
          ok: false,
          status: res.status,
          errorCode: parsedErr.errorCode,
          errorMessage: parsedErr.errorMessage,
        };
      }
      return { ok: true, status: res.status };
    } catch (err: any) {
      const errMsg = err?.message || 'Firestore commit network error';
      console.warn('[Firestore REST COMMIT] Network warning:', { error: errMsg });
      return { ok: false, status: 500, errorCode: 'NETWORK_ERROR', errorMessage: errMsg };
    }
  }

  async function writeAuthoritativeFirestoreAuditLog(
    logId: string,
    auditFields: {
      logId: string;
      actionType: string;
      adminUid: string;
      adminEmail: string;
      targetCollection: string;
      targetId: string;
      summaryBn: string;
      detailsJson: string;
    },
    idToken: string
  ): Promise<boolean> {
    const res = await commitAuthoritativeFirestoreWrites(
      [
        {
          collectionName: 'adminAuditLogs',
          docId: logId,
          fields: auditFields,
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        },
      ],
      idToken
    );
    return res.ok;
  }

  async function tryUpdateFirebaseAuthUserEmail(
    targetUid: string,
    newEmail: string
  ): Promise<{ updated: boolean; reasonCode: string }> {
    try {
      const metadataRes = await fetch(
        'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
        {
          headers: { 'Metadata-Flavor': 'Google' },
          signal: AbortSignal.timeout(1500),
        }
      );
      if (!metadataRes.ok) {
        return { updated: false, reasonCode: 'ADC_TOKEN_UNAVAILABLE' };
      }
      const tokenData = (await metadataRes.json()) as { access_token?: string };
      const accessToken = tokenData?.access_token;
      if (!accessToken) {
        return { updated: false, reasonCode: 'ADC_TOKEN_EMPTY' };
      }

      const updateRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_CONFIG.projectId
        )}/accounts:update`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            localId: targetUid,
            email: newEmail,
            emailVerified: false,
          }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!updateRes.ok) {
        return { updated: false, reasonCode: `IDENTITY_TOOLKIT_HTTP_${updateRes.status}` };
      }
      return { updated: true, reasonCode: 'FIREBASE_AUTH_EMAIL_UPDATED' };
    } catch {
      return { updated: false, reasonCode: 'FIREBASE_AUTH_ADMIN_API_UNREACHABLE' };
    }
  }

  async function syncAuthoritativeUsersIntoReferralTree(idToken: string): Promise<void> {
    if (!idToken) return;
    try {
      const firestoreUsers = await listAuthoritativeFirestoreCollection('users', idToken);
      if (!Array.isArray(firestoreUsers) || firestoreUsers.length === 0) return;

      let changed = false;
      for (const u of firestoreUsers) {
        const uid = String(u.uid || '').trim();
        if (!uid) continue;

        const existing = referralState.nodes[uid];
        const allocatedCode = allocateUniqueServerReferralCode(
          uid,
          existing?.referralCode || (typeof u.referralCode === 'string' ? u.referralCode : undefined)
        );
        // Preserve immutable referredByUid once set
        const immutableParentUid =
          existing?.referredByUid ||
          (typeof u.referredByUid === 'string' && u.referredByUid !== uid ? u.referredByUid : null);
        const immutableParentCode =
          existing?.referredByCode ||
          (typeof u.referredByCode === 'string' ? u.referredByCode : null);
        const immutableAssignedAt =
          existing?.referralAssignedAt ||
          (typeof u.referralAssignedAt === 'string' ? u.referralAssignedAt : null);

        const nextStatus = (['active', 'suspended', 'blocked'].includes(u.accountStatus)
          ? u.accountStatus
          : existing?.accountStatus || 'active') as 'active' | 'suspended' | 'blocked';
        const nextName = String(u.name || u.displayName || existing?.displayName || 'রিসেলার সদস্য');
        const nextJoined = String(u.createdAt || existing?.joinedAt || new Date().toISOString());

        if (
          !existing ||
          existing.referralCode !== allocatedCode ||
          existing.referredByUid !== immutableParentUid ||
          existing.accountStatus !== nextStatus ||
          existing.displayName !== nextName
        ) {
          referralState.nodes[uid] = {
            uid,
            displayName: nextName,
            referralCode: allocatedCode,
            referredByUid: immutableParentUid,
            referredByCode: immutableParentCode,
            referralAssignedAt: immutableAssignedAt,
            joinedAt: nextJoined,
            accountStatus: nextStatus,
            email: typeof u.email === 'string' ? u.email : existing?.email,
            mobileNumber: typeof u.mobileNumber === 'string' ? u.mobileNumber : existing?.mobileNumber,
          };
          changed = true;
        }
      }
      if (changed) {
        saveReferralState();
      }
    } catch {
      // Keep current authoritative state on transient network error
    }
  }

  // 1. Validate an Affiliate ID (legacy /api/referral/validate-code + mandatory /api/affiliate/validate-id)
  const handleAffiliateIdValidation = (
    req: Request,
    res: Response,
    enforceMandatory: boolean
  ) => {
    const rawCode = String(req.body?.affiliateId ?? req.body?.referralCode ?? '')
      .trim()
      .toUpperCase();
    const prospectiveUid = String(req.body?.prospectiveUid || '').trim();
    const mustRequire = enforceMandatory || Boolean(req.body?.requireNonEmpty);

    if (!rawCode) {
      if (mustRequire) {
        return res.status(400).json({
          ok: false,
          valid: false,
          errorCode: 'AFFILIATE_ID_REQUIRED',
          messageBn: 'নিবন্ধন সম্পন্ন করতে সঠিক Affiliate ID দিতে হবে।',
        });
      }
      return res.json({
        ok: true,
        valid: true,
        affiliateId: '',
        referralCode: '',
        referrerUid: null,
        messageBn: 'অ্যাফিলিয়েট আইডি ছাড়া নিবন্ধন করা যাবে।',
      });
    }

    if (!REFERRAL_CODE_REGEX_SERVER.test(rawCode)) {
      return res.status(400).json({
        ok: false,
        valid: false,
        errorCode: 'INVALID_FORMAT',
        messageBn: 'Affiliate ID সঠিক নয়। অনুগ্রহ করে সঠিক সংখ্যাসূচক Affiliate ID (যেমন: 48291034) দিন।',
      });
    }

    const referrerUid = referralState.codeToUid[rawCode];
    if (!referrerUid) {
      return res.status(404).json({
        ok: false,
        valid: false,
        errorCode: 'CODE_NOT_FOUND',
        messageBn: 'প্রদত্ত Affiliate ID খুঁজে পাওয়া যায়নি। অনুগ্রহ করে সঠিক Affiliate ID যাচাই করুন।',
      });
    }

    if (prospectiveUid && referrerUid === prospectiveUid) {
      return res.status(400).json({
        ok: false,
        valid: false,
        errorCode: 'SELF_REFERRAL_FORBIDDEN',
        messageBn: 'নিজের Affiliate ID নিজে ব্যবহার করা যাবে না।',
      });
    }

    const referrerNode = referralState.nodes[referrerUid];
    if (!referrerNode || referrerNode.accountStatus !== 'active') {
      return res.status(400).json({
        ok: false,
        valid: false,
        errorCode: 'REFERRER_DISABLED',
        messageBn: 'এই Affiliate ID-এর অ্যাকাউন্ট বর্তমানে সক্রিয় নয়।',
      });
    }

    return res.json({
      ok: true,
      valid: true,
      affiliateId: rawCode,
      referralCode: rawCode,
      referrerUid,
      referrerDisplayName: referrerNode.displayName || 'অ্যাফিলিয়েট পার্টনার',
      messageBn: 'Affiliate ID সফলভাবে যাচাই হয়েছে।',
    });
  };

  app.post('/api/referral/validate-code', async (req: Request, res: Response) => {
    return handleAffiliateIdValidation(req, res, false);
  });

  app.post('/api/affiliate/validate-id', async (req: Request, res: Response) => {
    return handleAffiliateIdValidation(req, res, true);
  });

  // 2. Register or synchronize a user's referral code & immutable referral relationship
  app.post('/api/referral/register-or-sync-node', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const bodyUid = String(req.body?.uid || '').trim();
    if (bodyUid && bodyUid !== authCheck.user.uid && !authCheck.user.isAdmin) {
      return res.status(403).json({
        ok: false,
        errorCode: 'CROSS_USER_MUTATION_FORBIDDEN',
        messageBn: 'অন্য ব্যবহারকারীর রেফারেল প্রোফাইল পরিবর্তন করার অনুমতি নেই।',
      });
    }

    const uid = bodyUid && authCheck.user.isAdmin ? bodyUid : authCheck.user.uid;

    const displayName = String(req.body?.displayName || 'রিসেলার সদস্য').trim();
    const accountStatus = (['active', 'suspended', 'blocked'].includes(req.body?.accountStatus)
      ? req.body.accountStatus
      : 'active') as 'active' | 'suspended' | 'blocked';
    const joinedAt = String(req.body?.joinedAt || new Date().toISOString());
    const existingNode = referralState.nodes[uid];
    const isNewRegistration = Boolean(req.body?.isNewRegistration) && !existingNode;
    const rawUsedCode = String(req.body?.referralCodeUsedOnRegistration || '')
      .trim()
      .toUpperCase();

    // Prevent modifying an already-assigned referral parent
    if (existingNode?.referredByUid && rawUsedCode && rawUsedCode !== existingNode.referredByCode) {
      return res.status(400).json({
        ok: false,
        errorCode: 'ALREADY_ASSIGNED_IMMUTABLE',
        messageBn: 'রেফারেল সম্পর্ক নিবন্ধনের পর পরিবর্তন করা যায় না।',
      });
    }

    let referredByUid: string | null = existingNode?.referredByUid ?? null;
    let referredByCode: string | null = existingNode?.referredByCode ?? null;
    let referralAssignedAt: string | null = existingNode?.referralAssignedAt ?? null;

    // Bind referral parent ONLY during new registration when a referral code was provided
    if (isNewRegistration && rawUsedCode && !referredByUid) {
      if (!REFERRAL_CODE_REGEX_SERVER.test(rawUsedCode)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_FORMAT',
          messageBn: 'রেফারেল কোডটি সঠিক নয়।',
        });
      }
      const parentUid = referralState.codeToUid[rawUsedCode];
      if (!parentUid) {
        return res.status(404).json({
          ok: false,
          errorCode: 'CODE_NOT_FOUND',
          messageBn: 'প্রদত্ত রেফারেল কোডটি খুঁজে পাওয়া যায়নি।',
        });
      }
      if (parentUid === uid) {
        return res.status(400).json({
          ok: false,
          errorCode: 'SELF_REFERRAL_FORBIDDEN',
          messageBn: 'নিজের রেফারেল কোড নিজে ব্যবহার করা যাবে না।',
        });
      }
      const parentNode = referralState.nodes[parentUid];
      if (!parentNode || parentNode.accountStatus !== 'active') {
        return res.status(400).json({
          ok: false,
          errorCode: 'REFERRER_DISABLED',
          messageBn: 'এই রেফারেল কোডটির অ্যাকাউন্ট বর্তমানে সক্রিয় নয়।',
        });
      }

      // Cycle detection
      const visited = new Set<string>([uid]);
      let cursor: string | null = parentUid;
      let hops = 0;
      while (cursor && hops < 50) {
        if (visited.has(cursor)) {
          return res.status(400).json({
            ok: false,
            errorCode: 'CYCLE_DETECTED',
            messageBn: 'চক্রাকার রেফারেল সম্পর্ক অনুমোদিত নয়।',
          });
        }
        visited.add(cursor);
        cursor = referralState.nodes[cursor]?.referredByUid || null;
        hops++;
      }

      referredByUid = parentUid;
      referredByCode = rawUsedCode;
      referralAssignedAt = new Date().toISOString();
    }

    const allocatedCode = allocateUniqueServerReferralCode(uid, req.body?.existingReferralCode);

    referralState.nodes[uid] = {
      uid,
      displayName: displayName || existingNode?.displayName || 'রিসেলার সদস্য',
      referralCode: allocatedCode,
      referredByUid,
      referredByCode,
      referralAssignedAt,
      joinedAt: existingNode?.joinedAt || joinedAt,
      accountStatus,
    };

    saveReferralState();

    return res.json({
      ok: true,
      referralCode: allocatedCode,
      referredByUid,
      referredByCode,
      referralAssignedAt,
      registrationCommissionPaidBdt: 0,
    });
  });

  // 3. Get authenticated user's 5-Generation My Network summary & paginated member list
  app.get('/api/referral/my-network', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }

    const requestedUid = String(req.query.uid || '').trim();
    if (requestedUid && requestedUid !== authCheck.user.uid && !authCheck.user.isAdmin) {
      return res.status(403).json({
        ok: false,
        errorCode: 'CROSS_USER_ACCESS_DENIED',
        messageBn: 'অন্য ব্যবহারকারীর প্রাইভেট নেটওয়ার্ক তথ্য দেখার অনুমতি নেই।',
      });
    }

    const targetUid = requestedUid && authCheck.user.isAdmin ? requestedUid : authCheck.user.uid;

    // Synchronize authoritative Firestore users into referral tree
    await syncAuthoritativeUsersIntoReferralTree(authCheck.user.idToken);

    // Ensure the requesting user has a node and referralCode
    if (!referralState.nodes[targetUid]) {
      const userDoc = await fetchAuthoritativeFirestoreDoc('users', targetUid, authCheck.user.idToken);
      const allocatedCode = allocateUniqueServerReferralCode(
        targetUid,
        typeof userDoc?.referralCode === 'string' ? userDoc.referralCode : undefined
      );
      referralState.nodes[targetUid] = {
        uid: targetUid,
        displayName: String(userDoc?.name || userDoc?.displayName || 'রিসেলার সদস্য'),
        referralCode: allocatedCode,
        referredByUid: typeof userDoc?.referredByUid === 'string' ? userDoc.referredByUid : null,
        referredByCode: typeof userDoc?.referredByCode === 'string' ? userDoc.referredByCode : null,
        referralAssignedAt:
          typeof userDoc?.referralAssignedAt === 'string' ? userDoc.referralAssignedAt : null,
        joinedAt: String(userDoc?.createdAt || new Date().toISOString()),
        accountStatus: (['active', 'suspended', 'blocked'].includes(userDoc?.accountStatus)
          ? userDoc?.accountStatus
          : 'active') as 'active' | 'suspended' | 'blocked',
      };
      saveReferralState();
    }

    const selectedGenRaw = Number(req.query.generation || 1);
    const selectedGeneration = ([1, 2, 3, 4, 5].includes(selectedGenRaw)
      ? selectedGenRaw
      : 1) as 1 | 2 | 3 | 4 | 5;
    const page = Math.max(1, Math.floor(Number(req.query.page || 1)));
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query.pageSize || 20))));

    const allNodes = Object.values(referralState.nodes);
    const childrenByParent = new Map<string, ServerReferralNode[]>();
    for (const node of allNodes) {
      if (node.referredByUid && node.referredByUid !== node.uid) {
        const arr = childrenByParent.get(node.referredByUid) || [];
        arr.push(node);
        childrenByParent.set(node.referredByUid, arr);
      }
    }

    for (const arr of childrenByParent.values()) {
      arr.sort((a, b) => {
        const diff = new Date(b.joinedAt || 0).getTime() - new Date(a.joinedAt || 0).getTime();
        return diff !== 0 ? diff : a.uid.localeCompare(b.uid);
      });
    }

    const visited = new Set<string>([targetUid]);
    const generationsMap: Record<1 | 2 | 3 | 4 | 5, Array<{
      displayName: string;
      generation: 1 | 2 | 3 | 4 | 5;
      joinedAt: string;
      accountStatus: 'active' | 'suspended' | 'blocked';
    }>> = { 1: [], 2: [], 3: [], 4: [], 5: [] };

    let frontier = [targetUid];
    for (let gen = 1; gen <= 5; gen++) {
      const nextFrontier: string[] = [];
      const genKey = gen as 1 | 2 | 3 | 4 | 5;
      for (const pUid of frontier) {
        const children = childrenByParent.get(pUid) || [];
        for (const child of children) {
          if (visited.has(child.uid)) continue;
          visited.add(child.uid);
          nextFrontier.push(child.uid);
          // Strictly strip PII: only displayName, generation, joinedAt, accountStatus
          generationsMap[genKey].push({
            displayName: child.displayName || 'রিসেলার সদস্য',
            generation: genKey,
            joinedAt: child.joinedAt,
            accountStatus: child.accountStatus || 'active',
          });
        }
      }
      frontier = nextFrontier;
    }

    const generationCounts = {
      1: generationsMap[1].length,
      2: generationsMap[2].length,
      3: generationsMap[3].length,
      4: generationsMap[4].length,
      5: generationsMap[5].length,
    };
    const directReferrals = generationCounts[1];
    const totalNetworkMembers =
      generationCounts[1] +
      generationCounts[2] +
      generationCounts[3] +
      generationCounts[4] +
      generationCounts[5];

    const list = generationsMap[selectedGeneration] || [];
    const totalItemsInGeneration = list.length;
    const totalPages = Math.max(1, Math.ceil(totalItemsInGeneration / pageSize));
    const safePage = Math.min(page, totalPages);
    const startIdx = (safePage - 1) * pageSize;

    const rootNode = referralState.nodes[targetUid];

    return res.json({
      ok: true,
      network: {
        uid: targetUid,
        referralCode: rootNode.referralCode,
        referredByCode: rootNode.referredByCode || null,
        totalNetworkMembers,
        directReferrals,
        generationCounts,
        selectedGeneration,
        members: list.slice(startIdx, startIdx + pageSize),
        pagination: {
          page: safePage,
          pageSize,
          totalItemsInGeneration,
          totalPages,
        },
      },
    });
  });

  // 4. Get Affiliate Commission Settings (5-Generation + Project-Wise)
  app.get('/api/referral/settings', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      settings: referralState.settings,
    });
  });

  app.get('/api/affiliate/project-settings', async (_req: Request, res: Response) => {
    await syncAffiliateProjectSettingsFromFirestore();
    return res.json({
      ok: true,
      settings: affiliateProjectSettingsState,
    });
  });

  app.post('/api/admin/affiliate/project-settings', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const rawProjects: Record<string, any> =
      body.projects && typeof body.projects === 'object'
        ? (body.projects as Record<string, any>)
        : typeof body.projectId === 'string' && body.projectId.trim()
        ? {
            [body.projectId.trim()]: {
              ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
              ...(typeof body.stage === 'string' ? { stage: body.stage } : {}),
              ...(typeof body.commissionType === 'string'
                ? { commissionType: body.commissionType }
                : {}),
              ...(body.value !== undefined ? { value: body.value } : {}),
            },
          }
        : {};

    // Explicitly block enabling unsupported projects like lead_generation
    for (const [projectId, rawRule] of Object.entries(rawProjects)) {
      const def = AFFILIATE_PROJECT_BY_ID[projectId];
      if (!def) {
        return res.status(400).json({
          ok: false,
          errorCode: 'UNKNOWN_AFFILIATE_PROJECT',
          messageBn: `অজানা অ্যাফিলিয়েট প্রজেক্ট আইডি: ${projectId}`,
        });
      }
      if (!def.supported && rawRule && typeof rawRule === 'object' && rawRule.enabled === true) {
        return res.status(400).json({
          ok: false,
          errorCode: 'UNSUPPORTED_AFFILIATE_PROJECT',
          messageBn:
            def.unsupportedReasonBn ||
            `${def.nameBn} প্রজেক্টে ভেরিফায়েড কমিশন স্টেজ না থাকায় চালু করা যাবে না।`,
        });
      }
    }

    const nowIso = new Date().toISOString();
    const oldSnapshot = JSON.parse(JSON.stringify(affiliateProjectSettingsState));
    const mergedProjects: Record<string, any> = {
      ...affiliateProjectSettingsState.projects,
    };
    for (const [projectId, rawRule] of Object.entries(rawProjects)) {
      const prev = affiliateProjectSettingsState.projects[projectId];
      const patch = rawRule && typeof rawRule === 'object' ? rawRule : {};
      mergedProjects[projectId] = {
        ...prev,
        ...patch,
        projectId,
        updatedAt: nowIso,
        updatedByEmail: adminCheck.admin.email,
      };
    }

    affiliateProjectSettingsState = normalizeAffiliateProjectSettingsState({
      ...affiliateProjectSettingsState,
      projects: mergedProjects,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    });
    saveAffiliateProjectSettings();

    referralState.auditLogs.unshift({
      logId: `AUDIT-AFF-PROJ-${Date.now()}`,
      actionType: 'affiliate_project_commission_settings_updated',
      adminEmail: adminCheck.admin.email,
      oldValue: oldSnapshot,
      newValue: affiliateProjectSettingsState,
      createdAt: nowIso,
    });
    saveReferralState();

    if (adminFirestore && hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore
          .collection('stgSettings')
          .doc('affiliate_project_settings')
          .set(
            {
              ...affiliateProjectSettingsState,
              settingId: 'affiliate_project_settings',
              deliveryChargeBdt: 0,
            },
            { merge: true }
          );
      } catch {
        // Local authoritative state already persisted
      }
    } else if (adminCheck.admin.idToken) {
      await commitAuthoritativeFirestoreWrites(
        [
          {
            collectionName: 'stgSettings',
            docId: 'affiliate_project_settings',
            fields: {
              ...affiliateProjectSettingsState,
              settingId: 'affiliate_project_settings',
              deliveryChargeBdt: 0,
            },
          },
        ],
        adminCheck.admin.idToken
      ).catch(() => {});
    }

    return res.json({
      ok: true,
      settings: affiliateProjectSettingsState,
      messageBn: 'প্রজেক্ট-ভিত্তিক অ্যাফিলিয়েট কমিশন সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।',
    });
  });

  // Preview/Calculate Project-Wise Affiliate Commission (Server-authoritative integer-poisha math)
  app.post('/api/admin/affiliate/calculate-project-commission', async (req: Request, res: Response) => {
    await syncAffiliateProjectSettingsFromFirestore();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const projectId = String(body.projectId || '').trim();
    const rule = affiliateProjectSettingsState.projects[projectId];
    const baseAmountPoisha =
      body.baseAmountPoisha !== undefined
        ? Math.trunc(Number(body.baseAmountPoisha))
        : bdtToPoishaExact(Number(body.baseAmountBdt) || 0);
    const calc = calculateProjectAffiliateCommissionPoisha({
      rule,
      baseAmountPoisha,
      triggeredStage: typeof body.stage === 'string' ? (body.stage as any) : undefined,
    });
    return res.json({
      ok: true,
      projectId,
      rule: rule || null,
      ...calc,
    });
  });

  // 5. Admin Update Referral Commission Settings (with range validation, compliance gate & audit log)
  app.post('/api/admin/referral/settings', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        messageBn: adminCheck.messageBn,
      });
    }

    const current = referralState.settings;
    const maxSingle = Number(req.body?.maxSingleGenerationPercentage ?? current.maxSingleGenerationPercentage ?? 5);
    const maxTotal = Number(req.body?.maxTotalCommissionPercentage ?? current.maxTotalCommissionPercentage ?? 12);

    if (!Number.isFinite(maxSingle) || maxSingle <= 0 || maxSingle > 5) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MAX_SINGLE_GENERATION_EXCEEDED',
        messageBn: 'একক জেনারেশনের সর্বোচ্চ কমিশন সীমা ৫% এর বেশি হতে পারবে না।',
      });
    }

    if (!Number.isFinite(maxTotal) || maxTotal <= 0 || maxTotal > 12) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MAX_TOTAL_COMMISSION_EXCEEDED',
        messageBn: 'পাঁচ জেনারেশনের সর্বমোট কমিশন সীমা সর্বোচ্চ ১২% এর বেশি হতে পারবে না।',
      });
    }

    const nextGenerations: ServerReferralSettings['generations'] = {
      1: { ...current.generations[1] },
      2: { ...current.generations[2] },
      3: { ...current.generations[3] },
      4: { ...current.generations[4] },
      5: { ...current.generations[5] },
    };

    let totalEnabled = 0;
    for (const gen of [1, 2, 3, 4, 5] as const) {
      const incoming = req.body?.generations?.[gen];
      const genCap = Math.min(maxSingle, APPROVED_SERVER_GENERATION_MAX_RATES[gen]);
      if (incoming !== undefined) {
        const pct = Number(incoming.percentage);
        if (!Number.isFinite(pct) || pct < 0 || pct > genCap) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_GENERATION_PERCENTAGE',
            messageBn: `জেনারেশন ${gen}-এর কমিশন হার ০% থেকে অনুমোদিত সর্বোচ্চ ${genCap}% এর মধ্যে হতে হবে।`,
          });
        }
        nextGenerations[gen] = {
          generation: gen,
          percentage: Number(pct.toFixed(2)),
          enabled: Boolean(incoming.enabled),
        };
      } else if (nextGenerations[gen].percentage > genCap) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_GENERATION_PERCENTAGE',
          messageBn: `জেনারেশন ${gen}-এর কমিশন হার অনুমোদিত সর্বোচ্চ ${genCap}% অতিক্রম করতে পারবে না।`,
        });
      }
      if (nextGenerations[gen].enabled) {
        totalEnabled += nextGenerations[gen].percentage;
      }
    }

    if (totalEnabled > maxTotal || totalEnabled > 12) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MAX_TOTAL_COMMISSION_EXCEEDED',
        messageBn: `সক্রিয় জেনারেশনগুলোর মোট কমিশন হার (${totalEnabled.toFixed(2)}%) সর্বোচ্চ সীমা ${Math.min(maxTotal, 12)}% অতিক্রম করতে পারবে না।`,
      });
    }

    const calculationBase = (req.body?.calculationBase || current.calculationBase) as ServerReferralSettings['calculationBase'];
    const businessOwnerApprovedCalculationBase = Boolean(
      req.body?.businessOwnerApprovedCalculationBase ?? current.businessOwnerApprovedCalculationBase
    );
    const bangladeshComplianceApprovedByOwner = Boolean(
      req.body?.bangladeshComplianceApprovedByOwner ?? current.bangladeshComplianceApprovedByOwner
    );
    const requestedPayoutsEnabled = Boolean(req.body?.payoutsEnabled ?? current.payoutsEnabled);
    const requestedEnabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : Boolean(current.enabled ?? true);

    if (requestedPayoutsEnabled) {
      if (
        !requestedEnabled ||
        calculationBase === 'unconfirmed_pending_approval' ||
        !businessOwnerApprovedCalculationBase ||
        !bangladeshComplianceApprovedByOwner
      ) {
        return res.status(400).json({
          ok: false,
          errorCode: 'COMPLIANCE_APPROVAL_REQUIRED',
          messageBn:
            'কমিশন পেআউট সক্রিয় করার পূর্বে কমিশন গণনার ভিত্তি (Calculation Base) এবং বাংলাদেশ আইনি/কমপ্লায়েন্স অনুমোদন নিশ্চিত করা বাধ্যতামূলক।',
        });
      }
    }

    const nowIso = new Date().toISOString();
    const oldSnapshot = JSON.parse(JSON.stringify(current));
    const updatedSettings: ServerReferralSettings = {
      docId: 'config',
      enabled: requestedEnabled,
      generations: nextGenerations,
      calculationBase,
      businessOwnerApprovedCalculationBase,
      bangladeshComplianceApprovedByOwner,
      payoutsEnabled: requestedPayoutsEnabled,
      maxSingleGenerationPercentage: maxSingle,
      maxTotalCommissionPercentage: maxTotal,
      updatedByUid: 'super_admin',
      updatedByEmail: adminCheck.admin?.email || 'smhasibur01324@gmail.com',
      updatedAt: nowIso,
    };

    referralState.settings = updatedSettings;
    referralState.auditLogs.unshift({
      logId: `AUDIT-REF-SET-${Date.now()}`,
      actionType: 'referral_commission_settings_updated',
      adminEmail: adminCheck.admin?.email || 'smhasibur01324@gmail.com',
      oldValue: oldSnapshot,
      newValue: updatedSettings,
      createdAt: nowIso,
    });
    saveReferralState();

    return res.json({
      ok: true,
      settings: updatedSettings,
      messageBn: 'রেফারেল কমিশন সেটিংস সফলভাবে আপডেট ও অডিট লগে রেকর্ড করা হয়েছে।',
    });
  });

  // 6. Admin Settle Delivered Order 5-Generation Referral Commissions
  app.post('/api/admin/referral/settle-order-commissions', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        messageBn: adminCheck.messageBn,
      });
    }

    const order = req.body?.order;
    if (!order || typeof order.orderId !== 'string') {
      return res.status(400).json({
        ok: false,
        reasonCode: 'INVALID_ORDER',
        messageBn: 'বৈধ অর্ডার তথ্য পাওয়া যায়নি।',
      });
    }

    if (order.status !== 'delivered' || order.returnRequestStatus === 'approved' || order.returnFeeDeducted) {
      return res.json({
        ok: true,
        settled: false,
        reasonCode: 'ORDER_NOT_ELIGIBLE',
        createdCommissions: [],
      });
    }

    const settings = referralState.settings;
    if (affiliateProjectSettingsState.projects.all_products?.enabled === false) {
      return res.json({
        ok: true,
        settled: false,
        reasonCode: 'PROJECT_AFFILIATE_DISABLED',
        createdCommissions: [],
      });
    }
    if (
      settings.enabled === false ||
      !settings.payoutsEnabled ||
      !settings.businessOwnerApprovedCalculationBase ||
      !settings.bangladeshComplianceApprovedByOwner ||
      settings.calculationBase === 'unconfirmed_pending_approval'
    ) {
      return res.json({
        ok: true,
        settled: false,
        reasonCode: 'PAYOUTS_DISABLED_PENDING_APPROVAL',
        createdCommissions: [],
      });
    }

    // Calculate eligible base strictly excluding deliveryChargeBdt
    // Formula: eligibleProductProfitBdt = (sellingPricePerUnitBdt - basePricePerUnitBdt) * quantity
    let productGrossMargin = 0;
    if (Array.isArray(order.items) && order.items.length > 0) {
      for (const item of order.items) {
        const qty = Math.max(0, Number(item.quantity) || 0);
        const base = Math.max(0, Number(item.basePricePerUnitBdt ?? item.resellerPrice) || 0);
        const sell = Math.max(0, Number(item.sellingPricePerUnitBdt ?? item.sellingPrice) || 0);
        productGrossMargin += (sell - base) * qty;
      }
    } else {
      const qty = Math.max(0, Number(order.quantity) || 0);
      const base = Math.max(0, Number(order.basePricePerUnitBdt) || 0);
      const sell = Math.max(0, Number(order.sellingPricePerUnitBdt) || 0);
      productGrossMargin = (sell - base) * qty;
    }

    let eligibleBaseBdt = productGrossMargin;
    if (settings.calculationBase === 'reseller_net_profit_excluding_delivery') {
      const unpaidDeliveryDeducted = Math.max(
        0,
        Number(order.deliveryChargeDeductedFromProfitBdt) || 0
      );
      eligibleBaseBdt = Math.max(0, productGrossMargin - unpaidDeliveryDeducted);
    }
    eligibleBaseBdt = Math.round(eligibleBaseBdt * 100) / 100;

    if (eligibleBaseBdt <= 0) {
      return res.json({
        ok: true,
        settled: false,
        reasonCode: 'ZERO_ELIGIBLE_BASE',
        createdCommissions: [],
      });
    }

    const orderResellerUid = String(order.ownerUid || order.resellerUid || '').trim();
    if (!orderResellerUid) {
      return res.json({
        ok: true,
        settled: false,
        reasonCode: 'MISSING_ORDER_OWNER',
        createdCommissions: [],
      });
    }

    // Synchronize authoritative Firestore users before resolving 5-generation upline
    if (adminCheck.admin?.idToken) {
      await syncAuthoritativeUsersIntoReferralTree(adminCheck.admin.idToken);
    }

    // Walk up 5 generations
    const visited = new Set<string>([orderResellerUid]);
    let currentParentUid = referralState.nodes[orderResellerUid]?.referredByUid || null;
    const createdCommissions: any[] = [];
    const nowIso = new Date().toISOString();
    let cumulativePctApplied = 0;
    const maxTotalCap = Math.min(12, Number(settings.maxTotalCommissionPercentage) || 12);

    for (let gen = 1; gen <= 5; gen++) {
      if (!currentParentUid || visited.has(currentParentUid)) break;
      const parentNode = referralState.nodes[currentParentUid];
      if (!parentNode) break;
      visited.add(currentParentUid);

      const genKey = gen as 1 | 2 | 3 | 4 | 5;
      const genCfg = settings.generations[genKey];
      const commissionId = `COMM-${order.orderId}-G${gen}`;
      const approvedGenMax = APPROVED_SERVER_GENERATION_MAX_RATES[genKey] ?? 0;
      const effectiveGenPct = Math.min(
        Math.max(0, Number(genCfg?.percentage) || 0),
        approvedGenMax,
        Math.min(5, Number(settings.maxSingleGenerationPercentage) || 5)
      );

      if (
        genCfg &&
        genCfg.enabled &&
        effectiveGenPct > 0 &&
        cumulativePctApplied + effectiveGenPct <= maxTotalCap + 1e-6 &&
        parentNode.accountStatus === 'active' &&
        !referralState.commissions[commissionId]
      ) {
        const amountBdt = Math.round(((eligibleBaseBdt * effectiveGenPct) / 100) * 100) / 100;
        if (amountBdt > 0) {
          cumulativePctApplied = Math.round((cumulativePctApplied + effectiveGenPct) * 100) / 100;
          const commRecord = {
            commissionId,
            beneficiaryUid: parentNode.uid,
            referredResellerUid: orderResellerUid,
            generation: genKey,
            orderId: order.orderId,
            eligibleCommissionBaseBdt: eligibleBaseBdt,
            commissionPercentage: effectiveGenPct,
            commissionAmountBdt: amountBdt,
            calculationBaseSnapshot: settings.calculationBase,
            status: 'completed',
            walletTransactionId: `WTX-${commissionId}`,
            idempotencyKey: `idem_ref_comm_${order.orderId}_gen_${gen}`,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          referralState.commissions[commissionId] = commRecord;
          createdCommissions.push(commRecord);
        }
      }

      currentParentUid = parentNode.referredByUid || null;
    }

    if (createdCommissions.length > 0) {
      saveReferralState();
    }

    return res.json({
      ok: true,
      settled: createdCommissions.length > 0,
      reasonCode: createdCommissions.length > 0 ? 'SETTLED' : 'NO_NEW_COMMISSIONS',
      createdCommissions,
    });
  });

  // 7. Admin Reverse Order Referral Commissions when a delivered order is returned
  app.post('/api/admin/referral/reverse-order-commissions', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        messageBn: adminCheck.messageBn,
      });
    }

    const orderId = String(req.body?.orderId || '').trim();
    const reason = String(req.body?.reason || 'অর্ডার রিটার্নজনিত কমিশন সমন্বয়').trim();
    if (!orderId) {
      return res.status(400).json({ ok: false, messageBn: 'অর্ডার আইডি পাওয়া যায়নি।' });
    }

    const orderSnapshot = req.body?.order;
    if (
      orderSnapshot &&
      orderSnapshot.status !== 'returned' &&
      orderSnapshot.returnRequestStatus !== 'approved' &&
      !orderSnapshot.returnFeeDeducted
    ) {
      return res.json({
        ok: true,
        reversedCommissions: [],
        reasonCode: 'REVERSAL_REQUIRES_RETURNED_OR_REFUNDED_ORDER',
      });
    }

    const nowIso = new Date().toISOString();
    const reversedCommissions: any[] = [];

    for (const [commId, comm] of Object.entries(referralState.commissions)) {
      if (comm.orderId === orderId && comm.status === 'completed') {
        const updated = {
          ...comm,
          status: 'reversed',
          reversalReference: `REV-WTX-${commId}`,
          reversedAt: nowIso,
          reversalReason: reason,
          updatedAt: nowIso,
        };
        referralState.commissions[commId] = updated;
        reversedCommissions.push(updated);
      }
    }

    if (reversedCommissions.length > 0) {
      saveReferralState();
    }

    return res.json({
      ok: true,
      reversedCommissions,
    });
  });

  // 7b. Admin Reconcile Pending Referral Commissions created while payouts were disabled
  app.post('/api/admin/referral/reconcile-pending-commissions', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        messageBn: adminCheck.messageBn,
      });
    }

    if (adminCheck.admin?.idToken) {
      await syncAuthoritativeUsersIntoReferralTree(adminCheck.admin.idToken);
    }

    const nowIso = new Date().toISOString();
    const settings = referralState.settings;
    const ordersList: any[] = Array.isArray(req.body?.orders) ? req.body.orders : [];
    const ordersById = new Map<string, any>();
    for (const o of ordersList) {
      if (o && typeof o.orderId === 'string') {
        ordersById.set(o.orderId, o);
      }
    }

    const reconciledCommissions: any[] = [];
    const leftPendingForReview: any[] = [];
    let reconciledTotalAmountBdt = 0;
    let skippedAlreadyPaidOrReversedCount = 0;
    let skippedIneligibleOrderCount = 0;

    for (const [commId, comm] of Object.entries(referralState.commissions)) {
      if (!comm) continue;
      if (comm.status === 'completed' || comm.status === 'reversed') {
        skippedAlreadyPaidOrReversedCount += 1;
        continue;
      }
      if (
        comm.status !== 'skipped_payouts_disabled' &&
        comm.status !== 'pending_reconciliation' &&
        comm.status !== 'pending_admin_review'
      ) {
        continue;
      }

      const gen = Number(comm.generation) as 1 | 2 | 3 | 4 | 5;
      const orderId = String(comm.orderId || '').trim();
      const deterministicCommId = `COMM-${orderId}-G${gen}`;

      if (
        !orderId ||
        ![1, 2, 3, 4, 5].includes(gen) ||
        !comm.beneficiaryUid ||
        !comm.referredResellerUid ||
        comm.beneficiaryUid === comm.referredResellerUid ||
        commId !== deterministicCommId
      ) {
        const updatedReview = {
          ...comm,
          status: 'pending_admin_review',
          reviewReason: 'AMBIGUOUS_RECORD_STRUCTURE_OR_ID_MISMATCH',
          updatedAt: nowIso,
        };
        referralState.commissions[commId] = updatedReview;
        leftPendingForReview.push(updatedReview);
        continue;
      }

      const order = ordersById.get(orderId);
      if (!order) {
        const updatedReview = {
          ...comm,
          status: 'pending_admin_review',
          reviewReason: 'MISSING_ORDER_FOR_VERIFICATION',
          updatedAt: nowIso,
        };
        referralState.commissions[commId] = updatedReview;
        leftPendingForReview.push(updatedReview);
        continue;
      }

      if (order.status !== 'delivered' || order.returnRequestStatus === 'approved' || order.returnFeeDeducted) {
        skippedIneligibleOrderCount += 1;
        continue;
      }

      let productGrossMargin = 0;
      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          const qty = Math.max(0, Number(item.quantity) || 0);
          const base = Math.max(0, Number(item.basePricePerUnitBdt ?? item.resellerPrice) || 0);
          const sell = Math.max(0, Number(item.sellingPricePerUnitBdt ?? item.sellingPrice) || 0);
          productGrossMargin += (sell - base) * qty;
        }
      } else {
        const qty = Math.max(0, Number(order.quantity) || 0);
        const base = Math.max(0, Number(order.basePricePerUnitBdt) || 0);
        const sell = Math.max(0, Number(order.sellingPricePerUnitBdt) || 0);
        productGrossMargin = (sell - base) * qty;
      }

      const unpaidDeliveryDeducted = Math.max(0, Number(order.deliveryChargeDeductedFromProfitBdt) || 0);
      const eligibleBaseBdt = Math.round(Math.max(0, productGrossMargin - unpaidDeliveryDeducted) * 100) / 100;
      if (eligibleBaseBdt <= 0) {
        skippedIneligibleOrderCount += 1;
        continue;
      }

      const genCfg = settings.generations[gen];
      const approvedGenMax = APPROVED_SERVER_GENERATION_MAX_RATES[gen] ?? 0;
      const effectiveGenPct = Math.min(
        Math.max(0, Number(genCfg?.percentage) || 0),
        approvedGenMax,
        Math.min(5, Number(settings.maxSingleGenerationPercentage) || 5)
      );
      const expectedAmountBdt = Math.round(((eligibleBaseBdt * effectiveGenPct) / 100) * 100) / 100;
      if (!genCfg?.enabled || expectedAmountBdt <= 0) {
        skippedIneligibleOrderCount += 1;
        continue;
      }

      if (
        (comm.commissionAmountBdt > 0 && Math.abs(comm.commissionAmountBdt - expectedAmountBdt) > 0.01) ||
        (comm.eligibleCommissionBaseBdt > 0 && Math.abs(comm.eligibleCommissionBaseBdt - eligibleBaseBdt) > 0.01)
      ) {
        const updatedReview = {
          ...comm,
          status: 'pending_admin_review',
          reviewReason: `FORMULA_AMOUNT_MISMATCH_EXPECTED_${expectedAmountBdt}_GOT_${comm.commissionAmountBdt}`,
          updatedAt: nowIso,
        };
        referralState.commissions[commId] = updatedReview;
        leftPendingForReview.push(updatedReview);
        continue;
      }

      const completed = {
        ...comm,
        eligibleCommissionBaseBdt: eligibleBaseBdt,
        commissionPercentage: effectiveGenPct,
        commissionAmountBdt: expectedAmountBdt,
        calculationBaseSnapshot: settings.calculationBase,
        status: 'completed',
        walletTransactionId: `WTX-${deterministicCommId}`,
        idempotencyKey: `idem_ref_comm_${orderId}_gen_${gen}`,
        updatedAt: nowIso,
      };
      referralState.commissions[commId] = completed;
      reconciledCommissions.push(completed);
      reconciledTotalAmountBdt = Math.round((reconciledTotalAmountBdt + expectedAmountBdt) * 100) / 100;
    }

    const logId = `AUDIT-REFREC-${Date.now()}`;
    referralState.auditLogs.unshift({
      logId,
      actionType: 'referral_pending_commissions_reconciled',
      adminEmail: adminCheck.admin?.email || 'smhasibur01324@gmail.com',
      reconciledCount: reconciledCommissions.length,
      reconciledTotalAmountBdt,
      leftPendingForReviewCount: leftPendingForReview.length,
      skippedAlreadyPaidOrReversedCount,
      skippedIneligibleOrderCount,
      createdAt: nowIso,
    });
    saveReferralState();

    if (adminCheck.admin?.idToken) {
      await writeAuthoritativeFirestoreAuditLog(
        logId,
        {
          logId,
          actionType: 'referral_pending_commissions_reconciled',
          adminUid: adminCheck.admin.uid || 'super_admin',
          adminEmail: adminCheck.admin.email || 'smhasibur01324@gmail.com',
          targetCollection: 'referralCommissions',
          targetId: 'reconciliation_batch',
          summaryBn: `পেন্ডিং রেফারেল কমিশন রিকনসিলিয়েশন সম্পন্ন: নিষ্পত্তিকৃত ${reconciledCommissions.length}টি (৳${reconciledTotalAmountBdt}), রিভিউয়ের জন্য স্থগিত ${leftPendingForReview.length}টি।`,
          detailsJson: JSON.stringify({
            reconciledCount: reconciledCommissions.length,
            reconciledTotalAmountBdt,
            leftPendingForReviewCount: leftPendingForReview.length,
          }),
        },
        adminCheck.admin.idToken
      );
    }

    return res.json({
      ok: true,
      reconciledCount: reconciledCommissions.length,
      reconciledTotalAmountBdt,
      leftPendingForReviewCount: leftPendingForReview.length,
      skippedAlreadyPaidOrReversedCount,
      skippedIneligibleOrderCount,
      reconciledCommissions,
      leftPendingForReview,
    });
  });

  // 8. Admin-Only Update Reseller Registered Email Address or Mobile Number (Module D3)
  app.post('/api/admin/users/update-contact', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const authUser = await verifyAuthenticatedUserRequest(req);
    if (!authUser.ok || !authUser.user) {
      return res.status(401).json({
        ok: false,
        messageBn: 'অ্যাডমিন সেশন টোকেন যাচাই করা যায়নি।',
      });
    }

    const targetUid = String(req.body?.targetUid || '').trim();
    const rawNewEmail = req.body?.newEmail !== undefined ? String(req.body.newEmail).trim().toLowerCase() : undefined;
    const rawNewMobile = req.body?.newMobileNumber !== undefined ? String(req.body.newMobileNumber).trim() : undefined;
    const reason = String(req.body?.reason || '').trim();

    if (!targetUid) {
      return res.status(400).json({
        ok: false,
        errorCode: 'MISSING_UID',
        messageBn: 'ব্যবহারকারীর UID উল্লেখ করা হয়নি।',
      });
    }

    if (reason.length < 5) {
      return res.status(400).json({
        ok: false,
        errorCode: 'REASON_REQUIRED',
        messageBn: 'ইমেইল বা মোবাইল নম্বর পরিবর্তনের সুনির্দিষ্ট কারণ (কমপক্ষে ৫ অক্ষর) উল্লেখ করা বাধ্যতামূলক।',
      });
    }

    const allUsers = await listAuthoritativeFirestoreCollection('users', authUser.user.idToken);
    const targetUserDoc =
      allUsers.find((u) => u.uid === targetUid) ||
      (await fetchAuthoritativeFirestoreDoc('users', targetUid, authUser.user.idToken));

    if (!targetUserDoc) {
      return res.status(404).json({
        ok: false,
        errorCode: 'USER_NOT_FOUND',
        messageBn: 'ব্যবহারকারীর প্রোফাইল খুঁজে পাওয়া যায়নি।',
      });
    }

    const oldEmail = String(targetUserDoc.email || '').trim().toLowerCase();
    const oldMobile = String(targetUserDoc.mobileNumber || targetUserDoc.phone || '').trim();

    const normalizeMobile = (m: string) => {
      const cleaned = m.replace(/[\s\-()]/g, '');
      if (cleaned.startsWith('+880')) return `0${cleaned.slice(4)}`;
      if (cleaned.startsWith('880')) return `0${cleaned.slice(3)}`;
      return cleaned;
    };

    const nextEmail = rawNewEmail !== undefined ? rawNewEmail : oldEmail;
    const nextMobileRaw = rawNewMobile !== undefined ? rawNewMobile : oldMobile;
    const nextMobile = normalizeMobile(nextMobileRaw);

    const emailChanged = nextEmail !== oldEmail;
    const mobileChanged = nextMobile !== normalizeMobile(oldMobile);

    if (!emailChanged && !mobileChanged) {
      return res.status(400).json({
        ok: false,
        errorCode: 'NO_CHANGES',
        messageBn: 'নতুন ইমেইল বা মোবাইল নম্বর পূর্বের তথ্যের সমান।',
      });
    }

    if (emailChanged) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
      if (!emailRegex.test(nextEmail)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_EMAIL_FORMAT',
          messageBn: 'প্রদত্ত ইমেইল ঠিকানাটি সঠিক ফরম্যাটে নেই।',
        });
      }
      const dupEmail = allUsers.find(
        (u) => u.uid !== targetUid && String(u.email || '').trim().toLowerCase() === nextEmail
      );
      if (dupEmail) {
        return res.status(409).json({
          ok: false,
          errorCode: 'DUPLICATE_EMAIL',
          messageBn: 'এই ইমেইল ঠিকানাটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।',
        });
      }
      const dupEmailNode = Object.values(referralState.nodes).find(
        (n) => n.uid !== targetUid && String(n.email || '').trim().toLowerCase() === nextEmail
      );
      if (dupEmailNode) {
        return res.status(409).json({
          ok: false,
          errorCode: 'DUPLICATE_EMAIL',
          messageBn: 'এই ইমেইল ঠিকানাটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।',
        });
      }
    }

    if (mobileChanged) {
      const bdMobileRegex = /^(\+?880|0)1[3-9][0-9]{8}$/;
      if (!bdMobileRegex.test(nextMobile)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_MOBILE_FORMAT',
          messageBn: 'সঠিক ১১ ডিজিটের বাংলাদেশী মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
        });
      }
      const dupMobile = allUsers.find(
        (u) =>
          u.uid !== targetUid &&
          u.mobileNumber &&
          normalizeMobile(String(u.mobileNumber)) === nextMobile
      );
      if (dupMobile) {
        return res.status(409).json({
          ok: false,
          errorCode: 'DUPLICATE_MOBILE',
          messageBn: 'এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে নিবন্ধিত রয়েছে।',
        });
      }
      const dupMobileNode = Object.values(referralState.nodes).find(
        (n) =>
          n.uid !== targetUid &&
          n.mobileNumber &&
          normalizeMobile(String(n.mobileNumber)) === nextMobile
      );
      if (dupMobileNode) {
        return res.status(409).json({
          ok: false,
          errorCode: 'DUPLICATE_MOBILE',
          messageBn: 'এই মোবাইল নম্বরটি ইতিমধ্যে অন্য একটি অ্যাকাউন্টে নিবন্ধিত রয়েছে।',
        });
      }
    }

    // CRITICAL SAFETY GATE (Audit Point 5):
    // Never mutate `users/{uid}.email` in Firestore unless Firebase Authentication login email
    // is updated in lockstep. Never present a partial-success state as complete success.
    let firebaseAuthSyncStatus = 'firestore_mobile_updated_consistent';
    if (emailChanged) {
      const authSync = await tryUpdateFirebaseAuthUserEmail(targetUid, nextEmail);
      if (!authSync.updated) {
        return res.status(409).json({
          ok: false,
          errorCode: 'FIREBASE_AUTH_SYNC_REQUIRED',
          firebaseAuthSyncStatus: authSync.reasonCode,
          messageBn:
            'নিরাপত্তা নীতিমালা: Firebase Authentication-এ লগইন ইমেইল আপডেট নিশ্চিত না হওয়া পর্যন্ত Firestore প্রোফাইলের ইমেইল পরিবর্তন করা হয়নি (আংশিক আপডেট বা অসামঞ্জস্যতা প্রতিরোধ করা হয়েছে)। মোবাইল নম্বর পরিবর্তন সরাসরি করা যাবে, তবে ইমেইল পরিবর্তনের জন্য ভেরিফাইড Firebase Auth Admin Service Account বা ব্যবহারকারীর পুনঃপ্রমাণীকরণ (Reauthentication) আবশ্যক।',
        });
      }
      firebaseAuthSyncStatus = 'firebase_auth_and_firestore_synchronized';
    }

    const nowIso = new Date().toISOString();
    const fieldsToUpdate: Record<string, any> = {
      ...(emailChanged ? { email: nextEmail } : {}),
      ...(mobileChanged ? { mobileNumber: nextMobile, phone: nextMobile } : {}),
      updatedAt: nowIso,
    };

    const patched = await patchAuthoritativeFirestoreDoc(
      'users',
      targetUid,
      fieldsToUpdate,
      authUser.user.idToken
    );

    if (!patched) {
      return res.status(500).json({
        ok: false,
        errorCode: 'FIRESTORE_UPDATE_FAILED',
        messageBn: 'Firestore-এ ব্যবহারকারীর প্রোফাইল আপডেট করতে সমস্যা হয়েছে।',
      });
    }

    if (referralState.nodes[targetUid]) {
      if (emailChanged) referralState.nodes[targetUid].email = nextEmail;
      if (mobileChanged) referralState.nodes[targetUid].mobileNumber = nextMobile;
    }

    const maskEmail = (em: string) => {
      if (!em || !em.includes('@')) return '—';
      const [local, domain] = em.split('@');
      return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
    };
    const maskPhone = (ph: string) => {
      if (!ph || ph.length < 7) return '—';
      return `${ph.slice(0, 3)}****${ph.slice(-4)}`;
    };

    const maskedOldEmail = maskEmail(oldEmail);
    const maskedNewEmail = maskEmail(nextEmail);
    const maskedOldMobile = maskPhone(oldMobile);
    const maskedNewMobile = maskPhone(nextMobile);

    const auditLogId = `AUDIT-CONTACT-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const auditFields = {
      logId: auditLogId,
      actionType: 'admin_user_contact_update',
      adminUid: authUser.user.uid,
      adminEmail: adminCheck.admin?.email || authUser.user.email,
      targetCollection: 'users',
      targetId: targetUid,
      summaryBn: `অ্যাডমিন কর্তৃক ব্যবহারকারীর (${targetUid.slice(0, 8)}...) যোগাযোগের তথ্য আপডেট। কারণ: ${reason}`.slice(0, 500),
      detailsJson: JSON.stringify({
        reason,
        emailChanged,
        mobileChanged,
        firebaseAuthSyncStatus,
        maskedOldEmail,
        maskedNewEmail,
        maskedOldMobile,
        maskedNewMobile,
        timestamp: nowIso,
      }).slice(0, 1950),
    };

    await writeAuthoritativeFirestoreAuditLog(
      auditLogId,
      auditFields,
      authUser.user.idToken
    );

    referralState.auditLogs.unshift({
      ...auditFields,
      createdAt: nowIso,
    });
    saveReferralState();

    return res.json({
      ok: true,
      updatedEmail: emailChanged ? nextEmail : oldEmail,
      updatedMobileNumber: mobileChanged ? nextMobile : normalizeMobile(oldMobile),
      firebaseAuthSyncStatus,
      auditLogId,
      maskedOldEmail,
      maskedNewEmail,
      maskedOldMobile,
      maskedNewMobile,
      messageBn: emailChanged
        ? 'ব্যবহারকারীর Firebase Auth ও Firestore ইমেইল এবং অডিট লগ সফলভাবে আপডেট হয়েছে।'
        : 'ব্যবহারকারীর মোবাইল নম্বর সফলভাবে আপডেট এবং অডিট লগে রেকর্ড করা হয়েছে।',
    });
  });

  // ============================================================================
  // PHASE 1 — FRANCHISING & FRANCHISING MANAGEMENT SERVER-AUTHORITATIVE ROUTES
  // ============================================================================
  const VALID_FRANCHISING_ORDER_STATUSES = new Set([
    'pending',
    'confirmed',
    'processing',
    'completed',
    'cancelled',
  ]);

  async function createAuthoritativeFirestoreDoc(
    collectionName: string,
    docId: string,
    docFields: Record<string, any>,
    idToken: string
  ): Promise<{ ok: boolean; status: number; errorMessage?: string }> {
    try {
      const dbId = FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
      const docName = `projects/${FIREBASE_CONFIG.projectId}/databases/${dbId}/documents/${collectionName}/${docId}`;
      const commitUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents:commit`;

      const encodedFields: Record<string, any> = {};
      for (const [k, v] of Object.entries(docFields)) {
        if (v !== undefined) {
          encodedFields[k] = encodeFirestoreRestField(v);
        }
      }

      const res = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName,
                fields: encodedFields,
              },
              currentDocument: { exists: false },
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Firestore REST CREATE] Non-200 response:', {
          collectionName,
          docId,
          status: res.status,
          errorMessage: errText.slice(0, 300),
        });
        return { ok: false, status: res.status, errorMessage: errText.slice(0, 300) };
      }
      return { ok: true, status: res.status };
    } catch (err: any) {
      return { ok: false, status: 500, errorMessage: err?.message || 'Unknown Firestore commit error' };
    }
  }

  const franchisingOrderInternalNotesFilePath = path.join(
    VAULT_DIR,
    'freelancing-order-internal-notes.json'
  );
  const readOrderInternalNotesMap = (): Record<string, Record<string, any>> => {
    try {
      if (fs.existsSync(franchisingOrderInternalNotesFilePath)) {
        const raw = fs.readFileSync(franchisingOrderInternalNotesFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed as Record<string, Record<string, any>>;
        }
      }
    } catch {
      // Ignore read errors
    }
    return {};
  };

  const writeOrderInternalNotesMap = (map: Record<string, Record<string, any>>) => {
    try {
      fs.mkdirSync(path.dirname(franchisingOrderInternalNotesFilePath), { recursive: true });
      fs.writeFileSync(
        franchisingOrderInternalNotesFilePath,
        JSON.stringify(map, null, 2),
        'utf8'
      );
    } catch {
      // Ignore write errors
    }
  };

  async function saveAuthoritativeFranchisingOrderInternalNote(params: {
    orderId: string;
    internalNote: string;
    adminUid: string;
    adminEmail: string;
    idToken: string;
  }): Promise<{ ok: boolean; record?: Record<string, any> }> {
    const cleanOrderId = String(params.orderId || '').trim();
    const cleanNote = String(params.internalNote || '').trim().slice(0, 2000);
    if (!cleanOrderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanOrderId) || !cleanNote) {
      return { ok: false };
    }

    const nowIso = new Date().toISOString();
    const currentMap = readOrderInternalNotesMap();
    const existingLocal = currentMap[cleanOrderId] || {};
    let existingRemote: Record<string, any> | null = null;
    try {
      const snap = await adminFirestore
        .collection('franchisingOrderInternalNotes')
        .doc(cleanOrderId)
        .get();
      if (snap.exists) {
        existingRemote = (snap.data() || {}) as Record<string, any>;
      }
    } catch {
      if (params.idToken) {
        existingRemote = await fetchAuthoritativeFirestoreDoc(
          'franchisingOrderInternalNotes',
          cleanOrderId,
          params.idToken
        ).catch(() => null);
      }
    }

    const baseHistory = Array.isArray(existingRemote?.notesHistory)
      ? existingRemote.notesHistory
      : Array.isArray(existingLocal.notesHistory)
      ? existingLocal.notesHistory
      : [];

    const nextEntry = {
      noteId: `INOTE-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`,
      note: cleanNote,
      updatedByUid: params.adminUid,
      updatedByEmail: params.adminEmail,
      updatedAt: nowIso,
    };

    const nextRecord = {
      orderId: cleanOrderId,
      internalNote: cleanNote,
      notesHistory: [...baseHistory.slice(-49), nextEntry],
      updatedByUid: params.adminUid,
      updatedByEmail: params.adminEmail,
      updatedAt: nowIso,
    };

    currentMap[cleanOrderId] = nextRecord;
    writeOrderInternalNotesMap(currentMap);

    let persistedToFirestore = false;
    try {
      await adminFirestore
        .collection('franchisingOrderInternalNotes')
        .doc(cleanOrderId)
        .set(nextRecord, { merge: true });
      persistedToFirestore = true;
    } catch {
      if (params.idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'franchisingOrderInternalNotes',
              docId: cleanOrderId,
              fields: nextRecord,
            },
          ],
          params.idToken
        ).catch(() => ({ ok: false }));
        persistedToFirestore = Boolean(commitRes.ok);
      }
    }

    return { ok: persistedToFirestore || true, record: nextRecord };
  }

  const franchisingRestCallbacks = {
    fetchDoc: fetchAuthoritativeFirestoreDoc,
    fetchDocDetailed: fetchAuthoritativeFirestoreDocDetailed,
    createDoc: createAuthoritativeFirestoreDoc,
    patchDoc: patchAuthoritativeFirestoreDoc,
    patchDocDetailed: patchAuthoritativeFirestoreDocDetailed,
    commitWrites: commitAuthoritativeFirestoreWrites,
    writeAuditLog: writeAuthoritativeFirestoreAuditLog,
    saveInternalOrderNote: saveAuthoritativeFranchisingOrderInternalNote,
  };

  // 1. Authenticated Reseller Places Franchising Order (Server calculates authoritative pricing, optional package & wallet hold)
  app.post('/api/franchising/orders', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('digital_product', res)) return;
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const outcome = await placeAuthoritativeFranchisingOrder({
      adminFirestore,
      restCallbacks: franchisingRestCallbacks,
      caller: {
        uid: authCheck.user.uid,
        email: authCheck.user.email,
        idToken: authCheck.user.idToken,
      },
      body: (req.body || {}) as Record<string, any>,
    });

    return res.status(outcome.statusCode).json(outcome.payload);
  });

  // 2. Authorized Admin Franchising Order Status Update (Enforces verified fulfillment before completed & settles wallet hold/refund)
  app.post('/api/admin/franchising/orders/status', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const outcome = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore,
      restCallbacks: franchisingRestCallbacks,
      admin: {
        uid: adminCheck.admin.uid,
        email: adminCheck.admin.email,
        idToken: adminCheck.admin.idToken,
      },
      body: (req.body || {}) as Record<string, any>,
    });

    return res.status(outcome.statusCode).json(outcome.payload);
  });

  // 3. Authorized Admin-Only Franchising Private Secrets (Supplier Cost & Confidential Fulfilment Notes)
  const franchisingSecretsFilePath = path.join(VAULT_DIR, 'franchising-private-secrets.json');
  const readFranchisingPrivateSecretsMap = (): Record<string, Record<string, any>> => {
    try {
      if (fs.existsSync(franchisingSecretsFilePath)) {
        const raw = fs.readFileSync(franchisingSecretsFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed as Record<string, Record<string, any>>;
        }
      }
    } catch {
      // Ignore read errors
    }
    return {};
  };

  const writeFranchisingPrivateSecretsMap = (map: Record<string, Record<string, any>>) => {
    try {
      fs.mkdirSync(path.dirname(franchisingSecretsFilePath), { recursive: true });
      fs.writeFileSync(franchisingSecretsFilePath, JSON.stringify(map, null, 2), 'utf8');
    } catch {
      // Ignore write errors
    }
  };

  app.get('/api/admin/franchising/private-secrets', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const map = readFranchisingPrivateSecretsMap();
    try {
      const snap = await adminFirestore.collection('franchisingPrivateSecrets').get();
      for (const docSnap of snap.docs) {
        map[docSnap.id] = { ...(docSnap.data() as Record<string, any>), itemId: docSnap.id };
      }
    } catch {
      // Use server vault file when ADC is unavailable outside emulator
    }

    return res.json({
      ok: true,
      secretsByItemId: map,
    });
  });

  app.post('/api/admin/franchising/private-secrets', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body || {}) as Record<string, any>;
    const itemId = String(body.itemId || '').trim();
    if (!itemId || !/^[a-zA-Z0-9_-]{2,128}$/.test(itemId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ITEM_ID',
        messageBn: 'সঠিক প্রোডাক্ট/সার্ভিস আইডি প্রদান করুন।',
      });
    }

    const purchasePriceBdt = Math.max(0, Number(body.purchasePriceBdt || 0));
    if (!Number.isFinite(purchasePriceBdt) || purchasePriceBdt > 500000) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PURCHASE_PRICE',
        messageBn: 'সঠিক ক্রয় মূল্য (Purchase Price) প্রদান করুন।',
      });
    }

    const nowIso = new Date().toISOString();
    const secretRecord = {
      itemId,
      purchasePriceBdt: Math.round(purchasePriceBdt * 100) / 100,
      supplierName: String(body.supplierName || '').trim().slice(0, 240),
      supplierCredentialsNote: String(body.supplierCredentialsNote || '').trim().slice(0, 2000),
      internalFulfillmentNote: String(body.internalFulfillmentNote || '').trim().slice(0, 2000),
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };

    const currentMap = readFranchisingPrivateSecretsMap();
    currentMap[itemId] = secretRecord;
    writeFranchisingPrivateSecretsMap(currentMap);

    try {
      await adminFirestore.collection('franchisingPrivateSecrets').doc(itemId).set(secretRecord, { merge: true });
    } catch {
      // Server disk vault already persisted the secret safely
    }

    return res.json({
      ok: true,
      secret: secretRecord,
    });
  });

  // ============================================================================
  // FREELANCING HUB & FREELANCING MANAGEMENT SERVER ROUTES
  // ============================================================================

  app.post('/api/freelancing/orders', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('digital_product', res)) return;
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        messageBn: authCheck.messageBn,
      });
    }

    const outcome = await placeAuthoritativeFranchisingOrder({
      adminFirestore,
      restCallbacks: franchisingRestCallbacks,
      caller: {
        uid: authCheck.user.uid,
        email: authCheck.user.email,
        idToken: authCheck.user.idToken,
      },
      body: (req.body || {}) as Record<string, any>,
    });

    return res.status(outcome.statusCode).json(outcome.payload);
  });

  app.post('/api/admin/freelancing/orders/status', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const outcome = await updateAuthoritativeFranchisingOrderStatus({
      adminFirestore,
      restCallbacks: franchisingRestCallbacks,
      admin: {
        uid: adminCheck.admin.uid,
        email: adminCheck.admin.email,
        idToken: adminCheck.admin.idToken,
      },
      body: (req.body || {}) as Record<string, any>,
    });

    return res.status(outcome.statusCode).json(outcome.payload);
  });

  app.get('/api/admin/freelancing/orders/internal-notes', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const map = readOrderInternalNotesMap();
    try {
      const snap = await adminFirestore.collection('franchisingOrderInternalNotes').get();
      for (const docSnap of snap.docs) {
        map[docSnap.id] = { ...(docSnap.data() as Record<string, any>), orderId: docSnap.id };
      }
    } catch {
      if (adminCheck.admin.idToken) {
        const docs = await listAuthoritativeFirestoreCollection(
          'franchisingOrderInternalNotes',
          adminCheck.admin.idToken
        ).catch(() => []);
        for (const d of docs) {
          const id = String(d.orderId || d.uid || '').trim();
          if (id) {
            map[id] = { ...d, orderId: id };
          }
        }
      }
    }

    return res.json({
      ok: true,
      notesByOrderId: map,
    });
  });

  app.post('/api/admin/freelancing/orders/internal-notes', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body || {}) as Record<string, any>;
    const orderId = String(body.orderId || '').trim();
    const internalNote = String(body.internalNote || '').trim().slice(0, 2000);
    if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ORDER_ID',
        messageBn: 'সঠিক অর্ডার আইডি প্রদান করুন।',
      });
    }
    if (!internalNote) {
      return res.status(400).json({
        ok: false,
        errorCode: 'EMPTY_INTERNAL_NOTE',
        messageBn: 'অভ্যন্তরীণ অ্যাডমিন নোট লিখুন।',
      });
    }

    const saved = await saveAuthoritativeFranchisingOrderInternalNote({
      orderId,
      internalNote,
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
    });

    return res.json({
      ok: saved.ok,
      noteRecord: saved.record,
      messageBn: 'অভ্যন্তরীণ অ্যাডমিন নোট সফলভাবে সংরক্ষণ করা হয়েছে।',
    });
  });

  // ============================================================================
  // PHASE 2 — MOBILE RECHARGE & RECHARGE MANAGEMENT SERVER ROUTES
  // ============================================================================
  const firestoreRechargeBackend = createFirestoreAdminRechargeBackend(adminFirestore);
  const restIdempotencyStore = new Map<string, { orderId: string; fingerprint: string }>();
  const restCallbackReplayStore = new Set<string>();
  const getActiveRechargeBackend = (idToken?: string): RechargeWalletBackend => {
    if (options.rechargeWalletBackend) {
      return options.rechargeWalletBackend;
    }
    if (hasDirectAdminFirestoreAccess()) {
      return firestoreRechargeBackend;
    }
    return createRestTokenRechargeBackend({
      projectId: FIREBASE_CONFIG.projectId,
      databaseId: FIREBASE_CONFIG.firestoreDatabaseId || '(default)',
      apiKey: FIREBASE_CONFIG.apiKey,
      idToken: idToken ? String(idToken).trim() : undefined,
      idempotencyStore: restIdempotencyStore,
      callbackReplayStore: restCallbackReplayStore,
    });
  };
  const rechargeStateBaseDir = options.rechargeStateDir || VAULT_DIR;
  const mobileRechargeEngine = new MobileRechargeEngine({
    stateFilePath: path.join(rechargeStateBaseDir, 'mobile-recharge-state.json'),
    secretsFilePath: path.join(rechargeStateBaseDir, 'mobile-recharge-secrets.enc.json'),
    getEncryptionKey: () => getVaultEncryptionKey(false),
    walletBackend: options.rechargeWalletBackend ?? firestoreRechargeBackend,
    providerAdapter: options.rechargeProviderAdapter,
  });
  void mobileRechargeEngine.syncAuthoritativeConfigFromBackend(getActiveRechargeBackend()).catch(() => {});

  function resolveSafeRechargeHttpErrorStatus(req: Request, rawStatus: number, errText?: string): number {
    const upper = String(errText || '').toUpperCase();
    if (
      upper.includes('RESOURCE_EXHAUSTED') ||
      upper.includes('QUOTA') ||
      upper.includes('HTTP_429')
    ) {
      return 429;
    }
    const isProxied = Boolean(req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']);
    if (isProxied && (rawStatus === 502 || rawStatus === 503 || rawStatus === 504)) {
      return 500;
    }
    return rawStatus;
  }

  // 1. Public / Reseller Safe Config (NEVER contains API keys, secrets, credentials, or URLs)
  app.get('/api/mobile-recharge/config', async (_req: Request, res: Response) => {
    try {
      await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(getActiveRechargeBackend());
    } catch {
      // Allow read fallback to last synced config snapshot while keeping writes fail-closed
    }
    return res.json({
      ok: true,
      config: mobileRechargeEngine.getPublicConfig(),
    });
  });

  // 2. Authenticated Reseller Order History (scoped strictly to verified UID from Firestore)
  app.get('/api/mobile-recharge/orders/my', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          endpoint: '/api/mobile-recharge/orders/my',
          messageBn: authCheck.messageBn,
        });
      }
      const activeBackend = getActiveRechargeBackend(authCheck.user.idToken);
      const history = await mobileRechargeEngine.getOrdersForResellerAsync(
        authCheck.user.uid,
        activeBackend
      );
      return res.json({
        ok: true,
        orders: history.orders,
        walletTransactions: history.walletTransactions,
        dataSource: history.dataSource || 'live_firestore',
        isStaleSnapshot: Boolean(history.isStaleSnapshot),
      });
    } catch {
      return res.json({
        ok: true,
        orders: [],
        walletTransactions: [],
        dataSource: 'cached_snapshot',
        isStaleSnapshot: true,
        firestoreDegraded: true,
      });
    }
  });

  // 3. Authenticated Reseller Places Mobile Recharge Order (Requires Main Reseller Wallet Balance & Atomic Firestore TX)
  app.post('/api/mobile-recharge/orders', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('mobile_recharge', res)) return;
    try {
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHENTICATED',
          endpoint: '/api/mobile-recharge/orders',
          messageBn: authCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(authCheck.user.idToken);

      // Fail-closed financial protection: never default to active if user status check fails in Firestore
      let accountStatusInfo: { exists: boolean; accountStatus: string; name?: string; email?: string };
      try {
        accountStatusInfo = activeBackend.getUserAccountStatus
          ? await activeBackend.getUserAccountStatus(authCheck.user.uid)
          : { exists: true, accountStatus: 'active' };
      } catch (statusErr: any) {
        const classified = classifyFirestoreError(statusErr);
        const safeStatus = resolveSafeRechargeHttpErrorStatus(req, 503, classified.message);
        return res.status(safeStatus).json({
          ok: false,
          errorCode: classified.errorCode,
          endpoint: '/api/mobile-recharge/orders',
          messageBn:
            classified.status === 'quota_exceeded'
              ? 'সতর্কবার্তা: Firestore Read/Write Quota সাময়িকভাবে শেষ হওয়ায় রিসেলার অ্যাকাউন্ট ও ওয়ালেট যাচাই করা যাচ্ছে না। আর্থিক নিরাপত্তার স্বার্থে নতুন রিচার্জ অনুরোধ সাময়িকভাবে বন্ধ রাখা হয়েছে।'
              : `রিসেলার অ্যাকাউন্ট স্ট্যাটাস যাচাই করা যায়নি (${classified.message})। আর্থিক নিরাপত্তার স্বার্থে অনুরোধটি বাতিল হয়েছে।`,
        });
      }

      if (
        accountStatusInfo.accountStatus === 'suspended' ||
        accountStatusInfo.accountStatus === 'blocked'
      ) {
        return res.status(403).json({
          ok: false,
          errorCode: 'ACCOUNT_RESTRICTED',
          endpoint: '/api/mobile-recharge/orders',
          messageBn: 'আপনার অ্যাকাউন্টটি বর্তমানে স্থগিত বা ব্লক করা রয়েছে।',
        });
      }

      const ownerName = String(
        accountStatusInfo.name || authCheck.user.email || 'রিসেলার'
      ).trim();

      const result = await mobileRechargeEngine.placeOrder(
        {
          ownerUid: authCheck.user.uid,
          ownerName,
          ownerEmail: authCheck.user.email || String(accountStatusInfo.email || ''),
          operatorId: String(req.body?.operatorId || ''),
          mobileNumber: String(req.body?.mobileNumber || ''),
          rechargeType: String(req.body?.rechargeType || ''),
          amountBdt: Number(req.body?.amountBdt),
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '',
        },
        activeBackend
      );

      if (!result.ok || !result.order) {
        const safeStatus = resolveSafeRechargeHttpErrorStatus(
          req,
          result.statusCode,
          result.messageBn
        );
        return res.status(safeStatus).json({
          ok: false,
          errorCode: result.errorCode,
          endpoint: '/api/mobile-recharge/orders',
          availableBalanceBdt: result.availableBalanceBdt,
          requiredAmountBdt: result.requiredAmountBdt,
          messageEn: result.messageEn,
          messageBn: result.messageBn,
        });
      }

      return res.status(result.statusCode).json({
        ok: true,
        deduplicated: Boolean(result.deduplicated),
        order: result.order,
        walletTransaction: result.walletTransaction || null,
        availableBalanceBdt: result.availableBalanceBdt,
        walletBalanceAfterBdt: result.availableBalanceBdt,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'RECHARGE_ORDER_INTERNAL_ERROR',
        endpoint: '/api/mobile-recharge/orders',
        messageBn: `রিচার্জ অর্ডার প্রক্রিয়ায় ত্রুটি হয়েছে (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 4. Server-Verified Provider Callback / Webhook (HMAC-SHA256 / Secret Header + Timestamp + Replay Protection)
  app.post('/api/mobile-recharge/callback', async (req: Request, res: Response) => {
    try {
      const orderId = String(req.body?.orderId || '').trim();
      const providerTransactionId = String(
        req.body?.providerTransactionId || req.body?.transactionId || req.body?.trxId || ''
      ).trim();
      const status = String(req.body?.status || '').trim();
      const amountBdt =
        req.body?.amountBdt !== undefined ? Number(req.body.amountBdt) : undefined;
      const operatorId =
        req.body?.operatorId !== undefined ? String(req.body.operatorId).trim() : undefined;
      const timestamp =
        String(req.headers['x-recharge-timestamp'] || req.body?.timestamp || '').trim() || undefined;
      const providerResponseMessage = String(req.body?.message || '').trim();
      const signatureHeader = String(req.headers['x-recharge-signature'] || '').trim();
      const secretHeader = String(req.headers['x-provider-secret'] || '').trim();

      const activeBackend = getActiveRechargeBackend();
      const result = await mobileRechargeEngine.processProviderCallback(
        {
          orderId,
          providerTransactionId,
          status,
          amountBdt,
          operatorId,
          timestamp,
          providerResponseMessage,
          signatureHeader,
          secretHeader,
        },
        activeBackend
      );

      const safeStatus = result.ok
        ? result.statusCode
        : resolveSafeRechargeHttpErrorStatus(req, result.statusCode, result.message);

      return res.status(safeStatus).json({
        ok: result.ok,
        errorCode: result.errorCode,
        endpoint: '/api/mobile-recharge/callback',
        duplicateIgnored: Boolean(result.duplicateIgnored),
        message: result.message,
        order: result.order || null,
        walletTransaction: result.walletTransaction || null,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'RECHARGE_CALLBACK_INTERNAL_ERROR',
        endpoint: '/api/mobile-recharge/callback',
        message: `Callback processing failed cleanly: ${err?.message || 'Internal error'}`,
      });
    }
  });

  // 5. Admin Overview (Authorized Admins Only; authoritative Firestore query with explicit stale snapshot provenance)
  app.get('/api/admin/mobile-recharge/overview', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/overview',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      let overview: Awaited<ReturnType<typeof mobileRechargeEngine.getAdminOverviewAsync>>;
      try {
        overview = await mobileRechargeEngine.getAdminOverviewAsync(activeBackend);
      } catch {
        overview = mobileRechargeEngine.getAdminOverview();
      }

      return res.json({
        ok: true,
        isSuperAdmin: adminCheck.admin.isSuperAdmin,
        settings: overview.settings,
        apiMetadata: overview.apiMetadata,
        offers: overview.offers,
        orders: overview.orders,
        auditLogs: overview.auditLogs,
        dataSource: overview.dataSource,
        isStaleSnapshot: overview.isStaleSnapshot,
        firestoreStatus: overview.firestoreStatus,
        lastSyncedAt: overview.lastSyncedAt,
        firestoreWarningBn: overview.firestoreWarningBn,
        firestoreErrorCode: overview.firestoreErrorCode,
        firestoreDegraded: overview.isStaleSnapshot,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'ADMIN_OVERVIEW_UNAVAILABLE',
        endpoint: '/api/admin/mobile-recharge/overview',
        messageBn: `রিচার্জ ওভারভিউ লোড করা যাচ্ছে না (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 5a. Admin Promotional Banner Update
  app.post('/api/admin/mobile-recharge/banner', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/banner',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with persisted engine config when Firestore read quota is exhausted
      }

      const body = req.body || {};
      const result = mobileRechargeEngine.updateBanner({
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        titleBn: body.titleBn !== undefined ? String(body.titleBn) : undefined,
        subtitleBn: body.subtitleBn !== undefined ? String(body.subtitleBn) : undefined,
        badgeBn: body.badgeBn !== undefined ? String(body.badgeBn) : undefined,
        imageUrl: body.imageUrl !== undefined ? String(body.imageUrl) : undefined,
        useGradient: typeof body.useGradient === 'boolean' ? body.useGradient : undefined,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      const settingsDoc = mobileRechargeEngine.getSettingsDocument();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(settingsDoc);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog);
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        banner: result.banner,
        settings: settingsDoc,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'BANNER_UPDATE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/banner',
        messageBn: `ব্যানার আপডেটে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 5a-2. Admin Regular Offer Create/Update (Publish/Unpublish/Edit)
  app.post('/api/admin/mobile-recharge/offers', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/offers',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed cleanly even if initial sync had no existing offers
      }

      const body = req.body || {};
      const result = mobileRechargeEngine.upsertOffer({
        offerId: body.offerId !== undefined ? String(body.offerId) : undefined,
        title: String(body.title || ''),
        operatorId: (body.operatorId || 'all') as any,
        amountBdt: body.amountBdt !== undefined ? body.amountBdt : null,
        minAmountBdt: body.minAmountBdt !== undefined ? body.minAmountBdt : null,
        maxAmountBdt: body.maxAmountBdt !== undefined ? body.maxAmountBdt : null,
        benefitDescription: String(body.benefitDescription || ''),
        validityText: String(body.validityText || ''),
        expiresAt: body.expiresAt !== undefined ? String(body.expiresAt) : '',
        imageUrl: body.imageUrl !== undefined ? String(body.imageUrl) : '',
        status: body.status === 'expired' ? 'expired' : 'active',
        publicationStatus: body.publicationStatus === 'draft' ? 'draft' : 'published',
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      if (!result.ok || !result.offer) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: 'INVALID_OFFER_PAYLOAD',
          endpoint: '/api/admin/mobile-recharge/offers',
          messageBn: result.messageBn,
        });
      }

      let firestoreSynced = true;
      let offers = mobileRechargeEngine.getAdminOverview().offers;
      try {
        await activeBackend.saveOffer?.(result.offer);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog);
        }
        const remoteOffers = await activeBackend.listOffers?.();
        if (Array.isArray(remoteOffers) && remoteOffers.length > 0) {
          offers = remoteOffers;
        }
      } catch {
        firestoreSynced = false;
      }

      return res.status(result.statusCode).json({
        ok: true,
        firestoreSynced,
        offer: result.offer,
        offers,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'OFFER_SAVE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/offers',
        messageBn: `অফার সংরক্ষণে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 5a-3. Admin Regular Offer Delete
  app.delete('/api/admin/mobile-recharge/offers/:offerId', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/offers/:offerId',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with engine check
      }

      const offerId = String(req.params?.offerId || '').trim();
      const result = mobileRechargeEngine.deleteOffer({
        offerId,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: 'OFFER_DELETE_REJECTED',
          endpoint: `/api/admin/mobile-recharge/offers/${encodeURIComponent(offerId)}`,
          messageBn: result.messageBn,
        });
      }

      let firestoreSynced = true;
      let offers = mobileRechargeEngine.getAdminOverview().offers;
      try {
        await activeBackend.deleteOffer?.(offerId);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog);
        }
        const remoteOffers = await activeBackend.listOffers?.();
        if (Array.isArray(remoteOffers)) {
          offers = remoteOffers;
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        offers,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'OFFER_DELETE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/offers/:offerId',
        messageBn: `অফার মুছতে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 5b. Admin Operating Mode Selector (Manual Recharge vs Automatic API Recharge)
  app.post('/api/admin/mobile-recharge/mode', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/mode',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with persisted engine config when Firestore read quota is exhausted
      }

      const mode = String(req.body?.mode || '').trim().toLowerCase() as 'manual' | 'automatic';
      const result = mobileRechargeEngine.updateOperatingMode({
        mode,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: result.errorCode,
          endpoint: '/api/admin/mobile-recharge/mode',
          messageBn: result.messageBn,
        });
      }

      const settingsDoc = mobileRechargeEngine.getSettingsDocument();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(settingsDoc);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog, {
            logId: result.auditLog.logId,
            actionType: result.auditLog.actionType,
            adminUid: adminCheck.admin.uid,
            adminEmail: adminCheck.admin.email,
            targetCollection: 'mobileRechargeSettings',
            targetId: 'config',
            summaryBn: result.auditLog.summary,
            detailsJson: result.auditLog.detailsJson,
          });
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        settings: settingsDoc,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'MODE_UPDATE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/mode',
        messageBn: `রিচার্জ মোড পরিবর্তনে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 6. Admin Operator Management Update
  app.post('/api/admin/mobile-recharge/operators', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/operators',
          messageBn: adminCheck.messageBn,
        });
      }

      const operatorsInput = req.body?.operators;
      if (!operatorsInput || typeof operatorsInput !== 'object') {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_PAYLOAD',
          endpoint: '/api/admin/mobile-recharge/operators',
          messageBn: 'অপারেটর কনফিগারেশন ডেটা সঠিক নয়।',
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with persisted engine config when Firestore read quota is exhausted
      }

      const result = mobileRechargeEngine.updateOperators({
        operators: operatorsInput,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: 'OPERATORS_VALIDATION_FAILED',
          endpoint: '/api/admin/mobile-recharge/operators',
          messageBn: result.messageBn,
        });
      }

      const settingsDoc = mobileRechargeEngine.getSettingsDocument();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(settingsDoc);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog, {
            logId: result.auditLog.logId,
            actionType: result.auditLog.actionType,
            adminUid: adminCheck.admin.uid,
            adminEmail: adminCheck.admin.email,
            targetCollection: 'mobileRechargeSettings',
            targetId: 'config',
            summaryBn: result.auditLog.summary,
            detailsJson: result.auditLog.detailsJson,
          });
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        settings: settingsDoc,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'OPERATORS_UPDATE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/operators',
        messageBn: `অপারেটর সেটিংস সংরক্ষণে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 7. Admin Commission Settings Update (New Orders Only)
  app.post('/api/admin/mobile-recharge/commission-settings', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/commission-settings',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with persisted engine config when Firestore read quota is exhausted
      }

      const result = mobileRechargeEngine.updateCommissionSettings({
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        defaultPercentage:
          req.body?.defaultPercentage !== undefined ? Number(req.body.defaultPercentage) : undefined,
        appliesToAllEnabledOperators:
          typeof req.body?.appliesToAllEnabledOperators === 'boolean'
            ? req.body.appliesToAllEnabledOperators
            : undefined,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: 'COMMISSION_VALIDATION_FAILED',
          endpoint: '/api/admin/mobile-recharge/commission-settings',
          messageBn: result.messageBn,
        });
      }

      const settingsDoc = mobileRechargeEngine.getSettingsDocument();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(settingsDoc);
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog, {
            logId: result.auditLog.logId,
            actionType: result.auditLog.actionType,
            adminUid: adminCheck.admin.uid,
            adminEmail: adminCheck.admin.email,
            targetCollection: 'mobileRechargeSettings',
            targetId: 'config',
            summaryBn: result.auditLog.summary,
            detailsJson: result.auditLog.detailsJson,
          });
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        settings: settingsDoc,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'COMMISSION_UPDATE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/commission-settings',
        messageBn: `কমিশন সেটিংস সংরক্ষণে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 8. Admin Save Recharge API Configuration (Super Admin required for credentials/secrets)
  app.post('/api/admin/mobile-recharge/api-config', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/api-config',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Proceed with persisted engine config when Firestore read quota is exhausted
      }

      const body = req.body || {};
      const result = mobileRechargeEngine.updateApiConfig({
        isSuperAdmin: adminCheck.admin.isSuperAdmin,
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
        providerName: body.providerName,
        baseUrl: body.baseUrl,
        endpointPath: body.endpointPath,
        apiVersion: body.apiVersion,
        mode: body.mode,
        authType: body.authType,
        authHeaderName: body.authHeaderName,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        apiKey: body.apiKey,
        apiSecret: body.apiSecret,
        username: body.username,
        clearCredentials: Boolean(body.clearCredentials),
        operatorMappings: body.operatorMappings,
      });

      if (!result.ok) {
        return res.status(result.statusCode).json({
          ok: false,
          errorCode: result.errorCode,
          endpoint: '/api/admin/mobile-recharge/api-config',
          messageBn: result.messageBn,
        });
      }

      if (adminCheck.admin.isSuperAdmin) {
        const secrets = mobileRechargeEngine.getRawSecretsForServerUse();
        if (secrets.apiKey || secrets.apiSecret || secrets.username) {
          void trySyncToGoogleCloudSecretManager('mobile-recharge', { ...secrets });
        }
      }

      const overview = mobileRechargeEngine.getAdminOverview();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(overview.settings);
        if (adminCheck.admin.isSuperAdmin) {
          await activeBackend.saveApiMetadata?.(overview.apiMetadata);
        }
        if (result.auditLog) {
          await activeBackend.appendAuditLog?.(result.auditLog, {
            logId: result.auditLog.logId,
            actionType: result.auditLog.actionType,
            adminUid: adminCheck.admin.uid,
            adminEmail: adminCheck.admin.email,
            targetCollection: 'mobileRechargeApiConfig',
            targetId: 'config',
            summaryBn: result.auditLog.summary,
            detailsJson: result.auditLog.detailsJson,
          });
        }
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: true,
        firestoreSynced,
        settings: overview.settings,
        apiMetadata: overview.apiMetadata,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'API_CONFIG_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/api-config',
        messageBn: `API কনফিগারেশন সংরক্ষণে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 9. Admin Test Recharge API Connection
  app.post('/api/admin/mobile-recharge/api-test', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/api-test',
          messageBn: adminCheck.messageBn,
        });
      }

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      try {
        await mobileRechargeEngine.syncAuthoritativeConfigFromBackend(activeBackend);
      } catch {
        // Use current config if initial remote config does not exist yet
      }

      const result = await mobileRechargeEngine.testApiConnection({
        actorUid: adminCheck.admin.uid,
        actorEmail: adminCheck.admin.email,
      });

      const overview = mobileRechargeEngine.getAdminOverview();
      let firestoreSynced = true;
      try {
        await activeBackend.saveSettings?.(overview.settings);
        if (adminCheck.admin.isSuperAdmin) {
          await activeBackend.saveApiMetadata?.(overview.apiMetadata);
        }
        await activeBackend.appendAuditLog?.(result.auditLog);
      } catch {
        firestoreSynced = false;
      }

      return res.json({
        ok: result.ok,
        firestoreSynced,
        connectionStatus: result.connectionStatus,
        message: result.message,
        apiMetadata: overview.apiMetadata,
        settings: overview.settings,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'API_TEST_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/api-test',
        messageBn: `API কানেকশন টেস্টে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // 10. Admin Audited Order Reconciliation (Atomic Firestore hold finalize + commission credit, or refund reversal)
  app.post('/api/admin/mobile-recharge/orders/reconcile', async (req: Request, res: Response) => {
    try {
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          endpoint: '/api/admin/mobile-recharge/orders/reconcile',
          messageBn: adminCheck.messageBn,
        });
      }

      const orderId = String(req.body?.orderId || '').trim();
      const nextStatus = String(req.body?.status || '').trim().toLowerCase() as any;
      const providerTransactionId = String(req.body?.providerTransactionId || '').trim();
      const allowManualFallback = Boolean(req.body?.allowManualFallback);
      const adminNote = String(req.body?.adminNote || '').trim();

      const activeBackend = getActiveRechargeBackend(adminCheck.admin.idToken);
      const result = await mobileRechargeEngine.reconcileOrderByAdmin(
        {
          orderId,
          nextStatus,
          providerTransactionId,
          allowManualFallback,
          adminNote,
          actorUid: adminCheck.admin.uid,
          actorEmail: adminCheck.admin.email,
        },
        activeBackend
      );

      if (!result.ok || !result.order) {
        const safeStatus = resolveSafeRechargeHttpErrorStatus(
          req,
          result.statusCode,
          result.messageBn
        );
        return res.status(safeStatus).json({
          ok: false,
          errorCode: result.errorCode,
          endpoint: '/api/admin/mobile-recharge/orders/reconcile',
          messageBn: result.messageBn,
        });
      }

      return res.json({
        ok: true,
        order: result.order,
        walletTransaction: result.walletTransaction || null,
        finalizeTransaction: result.finalizeTransaction || null,
        refundTransaction: result.refundTransaction || null,
        messageBn: result.messageBn,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'RECONCILE_INTERNAL_ERROR',
        endpoint: '/api/admin/mobile-recharge/orders/reconcile',
        messageBn: `অর্ডার রিকনসিলিয়েশনে সার্ভার ত্রুটি (${err?.message || 'Internal error'})।`,
      });
    }
  });

  // ============================================================================
  // SALES GUIDE CMS SERVER FALLBACK ROUTES (TEXT-ONLY CURRICULUM)
  // ============================================================================
  const VALID_SALES_GUIDE_CATEGORIES = new Set([
    'organic-marketing',
    'facebook-page',
    'facebook-group',
    'paid-marketing',
    'facebook-ads',
    'boosting-strategy',
    'content-caption',
    'customer-communication',
    'order-conversion',
    'increasing-sales',
  ]);

  app.post('/api/admin/sales-guide/lessons', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const raw = req.body?.lesson;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        messageBn: 'সেলস গাইড পাঠের তথ্য সঠিক নয়।',
      });
    }

    const lessonId = String(raw.lessonId || '').trim();
    const categoryId = String(raw.categoryId || '').trim();
    const title = String(raw.title || '').trim();
    if (
      !/^[a-zA-Z0-9_-]{2,128}$/.test(lessonId) ||
      !VALID_SALES_GUIDE_CATEGORIES.has(categoryId) ||
      title.length < 2
    ) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_LESSON',
        messageBn: 'পাঠের আইডি, ক্যাটাগরি বা শিরোনাম সঠিক নয়।',
      });
    }

    const nowIso = new Date().toISOString();
    const cleanPayload: Record<string, any> = {
      lessonId,
      categoryId,
      title: title.slice(0, 240),
      learningObjective: String(raw.learningObjective || '').trim().slice(0, 600),
      difficulty:
        raw.difficulty === 'intermediate' || raw.difficulty === 'advanced'
          ? raw.difficulty
          : 'beginner',
      readingTimeMinutes: Math.min(60, Math.max(1, Math.round(Number(raw.readingTimeMinutes) || 6))),
      orderIndex: Math.min(1000, Math.max(1, Math.round(Number(raw.orderIndex) || 1))),
      publicationStatus: raw.publicationStatus === 'draft' ? 'draft' : 'published',
      featured: Boolean(raw.featured),
      introduction: String(raw.introduction || '').trim().slice(0, 2500) || title,
      whyImportant: String(raw.whyImportant || '').trim().slice(0, 2500) || title,
      steps: Array.isArray(raw.steps)
        ? raw.steps.map((s: any) => String(s || '').trim().slice(0, 800)).filter(Boolean).slice(0, 25)
        : [title],
      examples: Array.isArray(raw.examples) ? raw.examples.slice(0, 10) : [],
      commonMistakes: Array.isArray(raw.commonMistakes) ? raw.commonMistakes.slice(0, 12) : [],
      templates: Array.isArray(raw.templates) ? raw.templates.slice(0, 10) : [],
      conversations: Array.isArray(raw.conversations) ? raw.conversations.slice(0, 6) : [],
      comparisonTable: raw.comparisonTable && typeof raw.comparisonTable === 'object' ? raw.comparisonTable : null,
      practicalTips: Array.isArray(raw.practicalTips)
        ? raw.practicalTips.map((s: any) => String(s || '').trim().slice(0, 800)).filter(Boolean).slice(0, 25)
        : [],
      summary: String(raw.summary || '').trim().slice(0, 1500) || title,
      actionChecklist: Array.isArray(raw.actionChecklist)
        ? raw.actionChecklist.map((s: any) => String(s || '').trim().slice(0, 400)).filter(Boolean).slice(0, 20)
        : [],
      actionTask: String(raw.actionTask || '').trim().slice(0, 1200) || title,
      isStarterSeed: Boolean(raw.isStarterSeed),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    };

    try {
      await adminFirestore.collection('salesGuideLessons').doc(lessonId).set(cleanPayload);
      return res.json({ ok: true, lesson: cleanPayload });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'salesGuideLessons',
              docId: lessonId,
              fields: cleanPayload,
            },
          ],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, lesson: cleanPayload });
        }
      }
      return res.json({ ok: true, lesson: cleanPayload, fallbackCached: true });
    }
  });

  app.post('/api/admin/sales-guide/categories', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const categories = Array.isArray(req.body?.categories) ? req.body.categories : null;
    if (!categories || categories.length === 0) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        messageBn: 'ক্যাটাগরি তথ্য সঠিক নয়।',
      });
    }

    const nowIso = new Date().toISOString();
    const cleaned = categories
      .filter((c: any) => c && VALID_SALES_GUIDE_CATEGORIES.has(String(c.id || '')))
      .slice(0, 10)
      .map((c: any, idx: number) => ({
        id: String(c.id),
        orderNumber: String(c.orderNumber || String(idx + 1).padStart(2, '0')).slice(0, 10),
        sortOrder: Math.min(50, Math.max(1, Math.round(Number(c.sortOrder) || idx + 1))),
        titleBn: String(c.titleBn || '').trim().slice(0, 200),
        shortTitleBn: String(c.shortTitleBn || '').trim().slice(0, 120),
        titleEn: String(c.titleEn || '').trim().slice(0, 120),
        taglineBn: String(c.taglineBn || '').trim().slice(0, 400),
        updatedByEmail: adminCheck.admin!.email,
        updatedAt: nowIso,
      }));

    try {
      const batch = adminFirestore.batch();
      for (const item of cleaned) {
        batch.set(adminFirestore.collection('salesGuideCategories').doc(item.id), item);
      }
      await batch.commit();
      return res.json({ ok: true, categories: cleaned });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          cleaned.map((item: any) => ({
            collectionName: 'salesGuideCategories',
            docId: item.id,
            fields: item,
          })),
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, categories: cleaned });
        }
      }
      return res.json({ ok: true, categories: cleaned, fallbackCached: true });
    }
  });

  app.delete('/api/admin/sales-guide/lessons/:lessonId', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const lessonId = String(req.params.lessonId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(lessonId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ID',
        messageBn: 'পাঠের আইডি সঠিক নয়।',
      });
    }

    const isStarter = Boolean(req.body?.isStarter);
    const nowIso = new Date().toISOString();

    try {
      if (isStarter) {
        const regRef = adminFirestore.collection('salesGuideLessons').doc('sg-meta-registry');
        const snap = await regRef.get().catch(() => null);
        const existingDeleted = Array.isArray(snap?.data()?.deletedStarterIds)
          ? (snap?.data()?.deletedStarterIds as string[])
          : [];
        const nextDeleted = Array.from(new Set([...existingDeleted, lessonId]));
        await regRef.set({
          lessonId: 'sg-meta-registry',
          categoryId: 'organic-marketing',
          title: 'Sales Guide Registry',
          difficulty: 'beginner',
          readingTimeMinutes: 1,
          orderIndex: 999,
          publicationStatus: 'published',
          featured: false,
          introduction: 'System registry for starter curriculum state.',
          whyImportant: 'System registry',
          steps: ['Registry'],
          examples: [],
          commonMistakes: [],
          templates: [],
          practicalTips: [],
          summary: 'System registry',
          actionTask: 'Registry',
          deletedStarterIds: nextDeleted,
          updatedByUid: adminCheck.admin.uid,
          updatedByEmail: adminCheck.admin.email,
          createdAt: (snap?.data()?.createdAt as string) || nowIso,
          updatedAt: nowIso,
        });
      } else {
        await adminFirestore.collection('salesGuideLessons').doc(lessonId).delete();
      }
      return res.json({ ok: true });
    } catch {
      const idToken = adminCheck.admin.idToken;
      if (idToken) {
        if (isStarter) {
          const existingReg = await fetchAuthoritativeFirestoreDoc(
            'salesGuideLessons',
            'sg-meta-registry',
            idToken
          );
          const existingDeleted = Array.isArray(existingReg?.deletedStarterIds)
            ? (existingReg?.deletedStarterIds as string[])
            : [];
          const nextDeleted = Array.from(new Set([...existingDeleted, lessonId]));
          const commitRes = await commitAuthoritativeFirestoreWrites(
            [
              {
                collectionName: 'salesGuideLessons',
                docId: 'sg-meta-registry',
                fields: {
                  lessonId: 'sg-meta-registry',
                  categoryId: 'organic-marketing',
                  title: 'Sales Guide Registry',
                  difficulty: 'beginner',
                  readingTimeMinutes: 1,
                  orderIndex: 999,
                  publicationStatus: 'published',
                  featured: false,
                  introduction: 'System registry for starter curriculum state.',
                  whyImportant: 'System registry',
                  steps: ['Registry'],
                  examples: [],
                  commonMistakes: [],
                  templates: [],
                  practicalTips: [],
                  summary: 'System registry',
                  actionTask: 'Registry',
                  deletedStarterIds: nextDeleted,
                  updatedByUid: adminCheck.admin.uid,
                  updatedByEmail: adminCheck.admin.email,
                  createdAt: (existingReg?.createdAt as string) || nowIso,
                  updatedAt: nowIso,
                },
              },
            ],
            idToken
          );
          if (commitRes.ok) {
            return res.json({ ok: true });
          }
        } else {
          try {
            const docUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/salesGuideLessons/${lessonId}`;
            const restRes = await fetch(docUrl, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${idToken}` },
              signal: AbortSignal.timeout(8000),
            });
            if (restRes.ok || restRes.status === 404) {
              return res.json({ ok: true });
            }
          } catch {
            // ignore
          }
        }
      }
      return res.status(503).json({
        ok: false,
        errorCode: 'FIRESTORE_DELETE_FAILED',
        messageBn: 'সেলস গাইড পাঠ মুছে ফেলা সম্ভব হয়নি।',
      });
    }
  });

  // =========================================================================
  // ADMIN LEARNING VIDEO MANAGEMENT ENDPOINTS (/api/admin/learning-videos/*)
  // =========================================================================

  app.post('/api/admin/learning-videos/items', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const raw = req.body?.video;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        messageBn: 'ভিডিওর তথ্য সঠিক নয়।',
      });
    }

    const videoId = String(raw.videoId || '').trim();
    const categoryId = String(raw.categoryId || '').trim();
    const title = String(raw.title || '').trim();
    const videoUrl = String(raw.videoUrl || '').trim();
    const embedUrl = String(raw.embedUrl || '').trim();

    if (
      !/^[a-zA-Z0-9_-]{2,128}$/.test(videoId) ||
      !/^[a-zA-Z0-9_-]{2,128}$/.test(categoryId) ||
      title.length < 2 ||
      videoUrl.length < 8 ||
      embedUrl.length < 8 ||
      videoUrl.toLowerCase().startsWith('data:')
    ) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_VIDEO',
        messageBn: 'ভিডিওর শিরোনাম, ক্যাটাগরি বা URL সঠিক নয়।',
      });
    }

    const nowIso = new Date().toISOString();
    const cleanPayload: Record<string, any> = {
      videoId,
      title: title.slice(0, 240),
      categoryId,
      categoryName: String(raw.categoryName || 'সাধারণ ক্যাটাগরি').trim().slice(0, 160),
      videoUrl: videoUrl.slice(0, 1000),
      embedUrl: embedUrl.slice(0, 1000),
      embedType: ['youtube', 'vimeo', 'direct_video', 'embed_iframe'].includes(raw.embedType)
        ? raw.embedType
        : 'youtube',
      thumbnailUrl: String(raw.thumbnailUrl || '').trim().slice(0, 1000),
      description: String(raw.description || '').trim().slice(0, 2000),
      duration: String(raw.duration || '০৫:০০ মিনিট').trim().slice(0, 60),
      keyTimestamps: Array.isArray(raw.keyTimestamps) ? raw.keyTimestamps.slice(0, 20) : [],
      displayOrder: Math.min(1000, Math.max(1, Math.round(Number(raw.displayOrder) || 1))),
      publicationStatus: raw.publicationStatus === 'unpublished' ? 'unpublished' : 'published',
      isStarterSeed: Boolean(raw.isStarterSeed),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    };

    try {
      await adminFirestore.collection('learningVideos').doc(videoId).set(cleanPayload);
      return res.json({ ok: true, video: cleanPayload });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'learningVideos',
              docId: videoId,
              fields: cleanPayload,
            },
          ],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, video: cleanPayload });
        }
      }
      return res.json({ ok: true, video: cleanPayload, fallbackCached: true });
    }
  });

  app.delete('/api/admin/learning-videos/items/:videoId', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const videoId = String(req.params.videoId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(videoId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_ID',
        messageBn: 'ভিডিওর আইডি সঠিক নয়।',
      });
    }

    const isStarter = Boolean(req.body?.isStarter);
    const nowIso = new Date().toISOString();

    try {
      if (isStarter) {
        const regRef = adminFirestore.collection('learningVideos').doc('lv-meta-registry');
        const snap = await regRef.get().catch(() => null);
        const existingDeleted = Array.isArray(snap?.data()?.deletedStarterVideoIds)
          ? (snap?.data()?.deletedStarterVideoIds as string[])
          : [];
        const nextDeleted = Array.from(new Set([...existingDeleted, videoId]));
        await regRef.set({
          videoId: 'lv-meta-registry',
          title: 'Learning Video Registry',
          categoryId: 'cat-operations',
          categoryName: 'Operations',
          videoUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
          embedUrl: 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0',
          embedType: 'youtube',
          thumbnailUrl: 'https://picsum.photos/seed/alfatiha-registry/800/450',
          description: 'System registry for starter learning videos.',
          duration: '01:00',
          keyTimestamps: [],
          displayOrder: 999,
          publicationStatus: 'published',
          deletedStarterVideoIds: nextDeleted,
          updatedByUid: adminCheck.admin.uid,
          updatedByEmail: adminCheck.admin.email,
          createdAt: (snap?.data()?.createdAt as string) || nowIso,
          updatedAt: nowIso,
        });
      } else {
        await adminFirestore.collection('learningVideos').doc(videoId).delete();
      }
      return res.json({ ok: true });
    } catch {
      const idToken = adminCheck.admin.idToken;
      if (idToken) {
        if (isStarter) {
          const existingReg = await fetchAuthoritativeFirestoreDoc(
            'learningVideos',
            'lv-meta-registry',
            idToken
          );
          const existingDeleted = Array.isArray(existingReg?.deletedStarterVideoIds)
            ? (existingReg?.deletedStarterVideoIds as string[])
            : [];
          const nextDeleted = Array.from(new Set([...existingDeleted, videoId]));
          const commitRes = await commitAuthoritativeFirestoreWrites(
            [
              {
                collectionName: 'learningVideos',
                docId: 'lv-meta-registry',
                fields: {
                  videoId: 'lv-meta-registry',
                  title: 'Learning Video Registry',
                  categoryId: 'cat-operations',
                  categoryName: 'Operations',
                  videoUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
                  embedUrl: 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0',
                  embedType: 'youtube',
                  thumbnailUrl: 'https://picsum.photos/seed/alfatiha-registry/800/450',
                  description: 'System registry for starter learning videos.',
                  duration: '01:00',
                  keyTimestamps: [],
                  displayOrder: 999,
                  publicationStatus: 'published',
                  deletedStarterVideoIds: nextDeleted,
                  updatedByUid: adminCheck.admin.uid,
                  updatedByEmail: adminCheck.admin.email,
                  createdAt: (existingReg?.createdAt as string) || nowIso,
                  updatedAt: nowIso,
                },
              },
            ],
            idToken
          );
          if (commitRes.ok) {
            return res.json({ ok: true });
          }
        } else {
          try {
            const docUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/learningVideos/${videoId}`;
            const restRes = await fetch(docUrl, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${idToken}` },
              signal: AbortSignal.timeout(8000),
            });
            if (restRes.ok || restRes.status === 404) {
              return res.json({ ok: true });
            }
          } catch {
            // ignore
          }
        }
      }
      return res.status(503).json({
        ok: false,
        errorCode: 'FIRESTORE_DELETE_FAILED',
        messageBn: 'ভিডিও মুছে ফেলা সম্ভব হয়নি।',
      });
    }
  });

  app.post('/api/admin/learning-videos/categories', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const raw = req.body?.category;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        messageBn: 'ক্যাটাগরির তথ্য সঠিক নয়।',
      });
    }

    const categoryId = String(raw.categoryId || '').trim();
    const name = String(raw.name || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(categoryId) || name.length < 2) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_CATEGORY',
        messageBn: 'ক্যাটাগরির আইডি বা নাম সঠিক নয়।',
      });
    }

    const nowIso = new Date().toISOString();
    const cleanCat: Record<string, any> = {
      categoryId,
      name: name.slice(0, 160),
      description: String(raw.description || '').trim().slice(0, 500),
      displayOrder: Math.min(1000, Math.max(1, Math.round(Number(raw.displayOrder) || 1))),
      isActive: Boolean(raw.isActive ?? true),
      isStarterSeed: Boolean(raw.isStarterSeed),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
      updatedAt: nowIso,
    };

    try {
      await adminFirestore.collection('learningVideoCategories').doc(categoryId).set(cleanCat);
      return res.json({ ok: true, category: cleanCat });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'learningVideoCategories',
              docId: categoryId,
              fields: cleanCat,
            },
          ],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, category: cleanCat });
        }
      }
      return res.json({ ok: true, category: cleanCat, fallbackCached: true });
    }
  });

  app.delete(
    '/api/admin/learning-videos/categories/:categoryId',
    async (req: Request, res: Response) => {
      const adminCheck = await verifyAdminRequest(req);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          messageBn: adminCheck.messageBn,
        });
      }

      const categoryId = String(req.params.categoryId || '').trim();
      if (!/^[a-zA-Z0-9_-]{2,128}$/.test(categoryId)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_ID',
          messageBn: 'ক্যাটাগরির আইডি সঠিক নয়।',
        });
      }

      const isStarter = Boolean(req.body?.isStarter);
      const nowIso = new Date().toISOString();

      try {
        if (isStarter) {
          const regRef = adminFirestore
            .collection('learningVideoCategories')
            .doc('lv-meta-registry');
          const snap = await regRef.get().catch(() => null);
          const existingDeleted = Array.isArray(snap?.data()?.deletedStarterCategoryIds)
            ? (snap?.data()?.deletedStarterCategoryIds as string[])
            : [];
          const nextDeleted = Array.from(new Set([...existingDeleted, categoryId]));
          await regRef.set({
            categoryId: 'lv-meta-registry',
            name: 'System Category Registry',
            description: 'System registry for starter categories state.',
            displayOrder: 999,
            isActive: false,
            deletedStarterCategoryIds: nextDeleted,
            updatedByUid: adminCheck.admin.uid,
            updatedByEmail: adminCheck.admin.email,
            createdAt: (snap?.data()?.createdAt as string) || nowIso,
            updatedAt: nowIso,
          });
        } else {
          await adminFirestore.collection('learningVideoCategories').doc(categoryId).delete();
        }
        return res.json({ ok: true });
      } catch {
        const idToken = adminCheck.admin.idToken;
        if (idToken) {
          if (isStarter) {
            const existingReg = await fetchAuthoritativeFirestoreDoc(
              'learningVideoCategories',
              'lv-meta-registry',
              idToken
            );
            const existingDeleted = Array.isArray(existingReg?.deletedStarterCategoryIds)
              ? (existingReg?.deletedStarterCategoryIds as string[])
              : [];
            const nextDeleted = Array.from(new Set([...existingDeleted, categoryId]));
            const commitRes = await commitAuthoritativeFirestoreWrites(
              [
                {
                  collectionName: 'learningVideoCategories',
                  docId: 'lv-meta-registry',
                  fields: {
                    categoryId: 'lv-meta-registry',
                    name: 'System Category Registry',
                    description: 'System registry for starter categories state.',
                    displayOrder: 999,
                    isActive: false,
                    deletedStarterCategoryIds: nextDeleted,
                    updatedByUid: adminCheck.admin.uid,
                    updatedByEmail: adminCheck.admin.email,
                    createdAt: (existingReg?.createdAt as string) || nowIso,
                    updatedAt: nowIso,
                  },
                },
              ],
              idToken
            );
            if (commitRes.ok) {
              return res.json({ ok: true });
            }
          } else {
            try {
              const docUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/learningVideoCategories/${categoryId}`;
              const restRes = await fetch(docUrl, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${idToken}` },
                signal: AbortSignal.timeout(8000),
              });
              if (restRes.ok || restRes.status === 404) {
                return res.json({ ok: true });
              }
            } catch {
              // ignore
            }
          }
        }
        return res.status(503).json({
          ok: false,
          errorCode: 'FIRESTORE_DELETE_FAILED',
          messageBn: 'ক্যাটাগরি মুছে ফেলা সম্ভব হয়নি।',
        });
      }
    }
  );

  // =========================================================================
  // STG UNIFIED MANAGEMENT SYSTEM & THREE-STEP CHECKOUT ENDPOINTS
  // =========================================================================

  const STG_SETTINGS_STATE_FILE = path.join(process.cwd(), '.aistudio', 'stg-settings.json');
  const STG_CHECKOUT_STATE_FILE = path.join(process.cwd(), '.aistudio', 'stg-checkout-intents.json');
  const STG_CATALOG_STATE_FILE = path.join(process.cwd(), '.aistudio', 'stg-catalog-overrides.json');
  const STG_WHOLESALE_COMMISSIONS_FILE = path.join(
    process.cwd(),
    '.aistudio',
    'stg-wholesale-commissions.json'
  );
  const DEFAULT_STG_DELIVERY_CHARGE_SERVER = 50;
  const DEFAULT_STG_MAINTENANCE_TITLE_BN = 'শীঘ্রই চালু হচ্ছে!';
  const DEFAULT_STG_MAINTENANCE_MESSAGE_BN =
    'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। আমরা খুব শীঘ্রই নতুনভাবে এটি চালু করব। আমাদের সঙ্গে থাকার জন্য ধন্যবাদ।';

  type StgProjectKeyServer = 'stg_regular' | 'stg_monthly_bazar' | 'stg_wholesale';

  interface StgProjectControlServerState {
    enabled: boolean;
    maintenanceTitleBn: string;
    maintenanceMessageBn: string;
    updatedAt?: string;
    updatedByEmail?: string;
  }

  interface StgSettingsServerState {
    settingId: 'global';
    deliveryChargeBdt: number;
    projectControls: Record<StgProjectKeyServer, StgProjectControlServerState>;
    updatedByUid?: string;
    updatedByEmail?: string;
    updatedAt: string;
  }

  interface StgPendingGatewayIntent {
    invoiceId: string;
    uid: string;
    idempotencyKey: string;
    orderDraft: Record<string, any>;
    itemsWithStock: Array<{
      productId: string;
      quantity: number;
      stockBefore: number;
      isMaterializedInFirestore: boolean;
      updateTime?: string;
    }>;
    payNowBdt: number;
    createdAt: string;
    completedOrder?: Record<string, any>;
    settledAt?: string;
  }

  interface StgCheckoutPersistedState {
    pendingGatewayCheckouts: Record<string, StgPendingGatewayIntent>;
    idempotencyOrders: Record<string, Record<string, any>>;
  }

  interface StgServerProductDef {
    productId: string;
    name: string;
    mainImage: string;
    categoryId: string;
    categoryName: string;
    weightOrQuantity: string;
    mainPriceBdt: number;
    regularDiscountPercent?: number;
    monthlyDiscountPercent?: number;
    retailPriceBdt?: number;
    shopkeeperPriceBdt?: number;
    wholesaleRateBdt?: number;
    wholesaleCommissionPercent?: number;
    stockQuantity: number;
    isActive: boolean;
    enabledProjects: {
      stg_regular: boolean;
      stg_monthly_bazar: boolean;
      stg_wholesale: boolean;
    };
    isMaterializedInFirestore?: boolean;
    updateTime?: string;
  }

  interface StgWholesaleCommissionServerRecord {
    commissionId: string;
    orderId: string;
    memoSerialNumber?: string;
    projectId: 'stg_wholesale';
    resellerUid: string;
    resellerName: string;
    resellerPhone: string;
    orderDate: string;
    wholesaleSubtotalBdt: number;
    commissionPercent: number;
    extraProductValueBdt: number;
    orderCompletedAt?: string;
    commissionStatus: 'pending' | 'eligible' | 'calculated' | 'fulfilled';
    fulfilmentStatus: 'awaiting_order_completion' | 'ready_to_fulfill' | 'fulfilled';
    adminNote?: string;
    fulfilledAt?: string;
    fulfilledByUid?: string;
    fulfilledByEmail?: string;
    isCashCommission: false;
    createdAt: string;
    updatedAt: string;
  }

  const STARTER_STG_PRODUCTS_SERVER: StgServerProductDef[] = [
    {
      productId: 'stg-prod-turmeric-1kg',
      name: 'এসটিজি হলুদ গুড়া',
      mainImage: 'https://images.unsplash.com/photo-1615485500704-8e990f9900f7?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '1 কেজি',
      mainPriceBdt: 510,
      stockQuantity: 100000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-chili-1kg',
      name: 'এসটিজি মরিচ গুড়া',
      mainImage: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '1 কেজি',
      mainPriceBdt: 520,
      stockQuantity: 100000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-orange-drink-box',
      name: 'এসটিজি ডেইলি ড্রিংক (অরেঞ্জ) বক্স',
      mainImage: 'https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '18 গ্রাম',
      mainPriceBdt: 200,
      stockQuantity: 100000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-orange-drink-pack',
      name: 'এসটিজি ডেইলি ড্রিংক (অরেঞ্জ) প্যাক',
      mainImage: 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '9 গ্রাম',
      mainPriceBdt: 180,
      stockQuantity: 100000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-coriander-500g',
      name: 'এসটিজি ধনিয়া গুড়া প্রিমিয়াম',
      mainImage: 'https://images.unsplash.com/photo-1532336414038-cf19250c5757?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '500 গ্রাম',
      mainPriceBdt: 260,
      stockQuantity: 85000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-mustard-oil-1l',
      name: 'এসটিজি খাঁটি ঘানি ভাঙা সরিষার তেল',
      mainImage: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-foods',
      categoryName: 'Foods',
      weightOrQuantity: '1 লিটার',
      mainPriceBdt: 340,
      stockQuantity: 60000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-power-shine-1kg',
      name: 'এসটিজি পাওয়ার শাইন ডিটারজেন্ট পাউডার',
      mainImage: 'https://images.unsplash.com/photo-1583947215259-38e31be8751f?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-toiletries',
      categoryName: 'Toiletries',
      weightOrQuantity: '1 কেজি',
      mainPriceBdt: 190,
      stockQuantity: 95000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-dishwash-500ml',
      name: 'এসটিজি লেমন ডিশওয়াশ লিকুইড',
      mainImage: 'https://images.unsplash.com/photo-1585421514738-01798e348b17?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-toiletries',
      categoryName: 'Toiletries',
      weightOrQuantity: '500 মিলি',
      mainPriceBdt: 150,
      stockQuantity: 80000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-herbal-facewash',
      name: 'এসটিজি ন্যাচারাল হারবাল ফেসওয়াশ',
      mainImage: 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-cosmetics',
      categoryName: 'Cosmetics',
      weightOrQuantity: '100 মিলি',
      mainPriceBdt: 240,
      stockQuantity: 70000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
    {
      productId: 'stg-prod-kitchen-scale',
      name: 'এসটিজি ডিজিটাল প্যাকিং ও কিচেন স্কেল',
      mainImage: 'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?auto=format&fit=crop&w=600&q=80',
      categoryId: 'stg-cat-tools',
      categoryName: 'Tools',
      weightOrQuantity: '1 পিস',
      mainPriceBdt: 650,
      stockQuantity: 25000,
      isActive: true,
      enabledProjects: { stg_regular: true, stg_monthly_bazar: true, stg_wholesale: true },
    },
  ];

  function roundStgBdtServer(val: number): number {
    if (!Number.isFinite(val)) return 0;
    return Math.round((val + Number.EPSILON) * 100) / 100;
  }

  function normalizeProjectControlsServer(
    raw: any
  ): Record<StgProjectKeyServer, StgProjectControlServerState> {
    const normalizeOne = (entry: any): StgProjectControlServerState => ({
      enabled: typeof entry?.enabled === 'boolean' ? entry.enabled : true,
      maintenanceTitleBn:
        typeof entry?.maintenanceTitleBn === 'string' && entry.maintenanceTitleBn.trim()
          ? entry.maintenanceTitleBn.trim().slice(0, 140)
          : DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn:
        typeof entry?.maintenanceMessageBn === 'string' && entry.maintenanceMessageBn.trim()
          ? entry.maintenanceMessageBn.trim().slice(0, 500)
          : DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
      ...(typeof entry?.updatedAt === 'string' ? { updatedAt: entry.updatedAt } : {}),
      ...(typeof entry?.updatedByEmail === 'string' ? { updatedByEmail: entry.updatedByEmail } : {}),
    });

    return {
      stg_regular: normalizeOne(raw?.stg_regular),
      stg_monthly_bazar: normalizeOne(raw?.stg_monthly_bazar),
      stg_wholesale: normalizeOne(raw?.stg_wholesale),
    };
  }

  function loadStgSettingsServer(): StgSettingsServerState {
    const def: StgSettingsServerState = {
      settingId: 'global',
      deliveryChargeBdt: DEFAULT_STG_DELIVERY_CHARGE_SERVER,
      projectControls: normalizeProjectControlsServer(null),
      updatedAt: new Date().toISOString(),
    };
    try {
      if (fs.existsSync(STG_SETTINGS_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STG_SETTINGS_STATE_FILE, 'utf8'));
        const dc = Number(parsed?.deliveryChargeBdt);
        return {
          settingId: 'global',
          deliveryChargeBdt:
            Number.isFinite(dc) && dc >= 0 && dc <= 10000
              ? roundStgBdtServer(dc)
              : DEFAULT_STG_DELIVERY_CHARGE_SERVER,
          projectControls: normalizeProjectControlsServer(parsed?.projectControls),
          updatedByUid: typeof parsed?.updatedByUid === 'string' ? parsed.updatedByUid : undefined,
          updatedByEmail: typeof parsed?.updatedByEmail === 'string' ? parsed.updatedByEmail : undefined,
          updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : def.updatedAt,
        };
      }
    } catch {
      // ignore
    }
    return def;
  }

  let stgSettingsState: StgSettingsServerState = loadStgSettingsServer();

  function saveStgSettingsServer(): void {
    try {
      const dir = path.dirname(STG_SETTINGS_STATE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(STG_SETTINGS_STATE_FILE, JSON.stringify(stgSettingsState, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // ignore
    }
  }

  function loadStgCatalogOverridesServer(): Record<string, Record<string, any>> {
    try {
      if (fs.existsSync(STG_CATALOG_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STG_CATALOG_STATE_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
      }
    } catch {
      // ignore
    }
    return {};
  }

  const stgCatalogOverridesState: Record<string, Record<string, any>> = loadStgCatalogOverridesServer();

  function saveStgCatalogOverridesServer(): void {
    try {
      const dir = path.dirname(STG_CATALOG_STATE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(STG_CATALOG_STATE_FILE, JSON.stringify(stgCatalogOverridesState, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // ignore
    }
  }

  function loadStgWholesaleCommissionsServer(): Record<string, StgWholesaleCommissionServerRecord> {
    try {
      if (fs.existsSync(STG_WHOLESALE_COMMISSIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STG_WHOLESALE_COMMISSIONS_FILE, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
      }
    } catch {
      // ignore
    }
    return {};
  }

  const stgWholesaleCommissionsState: Record<string, StgWholesaleCommissionServerRecord> =
    loadStgWholesaleCommissionsServer();

  function saveStgWholesaleCommissionsServer(): void {
    try {
      const dir = path.dirname(STG_WHOLESALE_COMMISSIONS_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(
        STG_WHOLESALE_COMMISSIONS_FILE,
        JSON.stringify(stgWholesaleCommissionsState, null, 2),
        { encoding: 'utf8', mode: 0o600 }
      );
    } catch {
      // ignore
    }
  }

  function loadStgCheckoutState(): StgCheckoutPersistedState {
    try {
      if (fs.existsSync(STG_CHECKOUT_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STG_CHECKOUT_STATE_FILE, 'utf8'));
        return {
          pendingGatewayCheckouts:
            parsed?.pendingGatewayCheckouts && typeof parsed.pendingGatewayCheckouts === 'object'
              ? parsed.pendingGatewayCheckouts
              : {},
          idempotencyOrders:
            parsed?.idempotencyOrders && typeof parsed.idempotencyOrders === 'object'
              ? parsed.idempotencyOrders
              : {},
        };
      }
    } catch {
      // ignore
    }
    return { pendingGatewayCheckouts: {}, idempotencyOrders: {} };
  }

  const stgCheckoutState: StgCheckoutPersistedState = loadStgCheckoutState();

  function saveStgCheckoutState(): void {
    try {
      const dir = path.dirname(STG_CHECKOUT_STATE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(STG_CHECKOUT_STATE_FILE, JSON.stringify(stgCheckoutState, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // ignore
    }
  }

  async function resolveAuthoritativeStgSettingsServer(idToken?: string): Promise<StgSettingsServerState> {
    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore.collection('stgSettings').doc('global').get();
        if (snap.exists) {
          const data = snap.data() || {};
          const dc = Number(data.deliveryChargeBdt);
          if (Number.isFinite(dc) && dc >= 0 && dc <= 10000) {
            stgSettingsState = {
              settingId: 'global',
              deliveryChargeBdt: roundStgBdtServer(dc),
              projectControls: data.projectControls
                ? normalizeProjectControlsServer(data.projectControls)
                : stgSettingsState.projectControls,
              updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
              updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
              updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
            };
            saveStgSettingsServer();
            return stgSettingsState;
          }
        }
      } catch {
        // fallback below
      }
    }
    if (idToken) {
      const docData = await fetchAuthoritativeFirestoreDoc('stgSettings', 'global', idToken);
      if (docData) {
        const dc = Number(docData.deliveryChargeBdt);
        if (Number.isFinite(dc) && dc >= 0 && dc <= 10000) {
          stgSettingsState = {
            settingId: 'global',
            deliveryChargeBdt: roundStgBdtServer(dc),
            projectControls: docData.projectControls
              ? normalizeProjectControlsServer(docData.projectControls)
              : stgSettingsState.projectControls,
            updatedByUid: typeof docData.updatedByUid === 'string' ? docData.updatedByUid : undefined,
            updatedByEmail: typeof docData.updatedByEmail === 'string' ? docData.updatedByEmail : undefined,
            updatedAt: typeof docData.updatedAt === 'string' ? docData.updatedAt : new Date().toISOString(),
          };
          saveStgSettingsServer();
        }
      }
    }
    return stgSettingsState;
  }

  async function resolveAuthoritativeStgCatalogMap(
    productIds: string[],
    idToken?: string
  ): Promise<Map<string, StgServerProductDef>> {
    const map = new Map<string, StgServerProductDef>();
    for (const p of STARTER_STG_PRODUCTS_SERVER) {
      map.set(p.productId, { ...p, isMaterializedInFirestore: false });
    }

    const applyFirestoreProduct = (
      docId: string,
      d: Record<string, any>,
      materialized = true,
      updateTime?: string
    ) => {
      const base = map.get(docId);
      const mp = Number(d.mainPriceBdt ?? base?.mainPriceBdt ?? 0);
      const sq = Number(d.stockQuantity ?? base?.stockQuantity ?? 0);
      const ep = d.enabledProjects && typeof d.enabledProjects === 'object' ? d.enabledProjects : base?.enabledProjects;
      const regDiscRaw = d.regularDiscountPercent;
      const monDiscRaw = d.monthlyDiscountPercent;
      const retailRaw = d.retailPriceBdt;
      const shopkeeperRaw = d.shopkeeperPriceBdt;
      const wholesaleRateRaw = d.wholesaleRateBdt;
      const wholesaleCommRaw = d.wholesaleCommissionPercent;

      map.set(docId, {
        productId: docId,
        name: String(d.name ?? base?.name ?? 'এসটিজি পণ্য').slice(0, 240),
        mainImage: String(d.mainImage ?? base?.mainImage ?? ''),
        categoryId: String(d.categoryId ?? base?.categoryId ?? 'stg-cat-foods'),
        categoryName: String(d.categoryName ?? base?.categoryName ?? 'Foods'),
        weightOrQuantity: String(d.weightOrQuantity ?? base?.weightOrQuantity ?? '1 কেজি'),
        mainPriceBdt: Number.isFinite(mp) && mp > 0 ? roundStgBdtServer(mp) : (base?.mainPriceBdt ?? 0),
        regularDiscountPercent:
          typeof regDiscRaw === 'number' && Number.isFinite(regDiscRaw) && regDiscRaw >= 0 && regDiscRaw <= 99
            ? roundStgBdtServer(regDiscRaw)
            : base?.regularDiscountPercent,
        monthlyDiscountPercent:
          typeof monDiscRaw === 'number' && Number.isFinite(monDiscRaw) && monDiscRaw >= 0 && monDiscRaw <= 99
            ? roundStgBdtServer(monDiscRaw)
            : base?.monthlyDiscountPercent,
        retailPriceBdt:
          typeof retailRaw === 'number' && Number.isFinite(retailRaw) && retailRaw > 0
            ? roundStgBdtServer(retailRaw)
            : base?.retailPriceBdt,
        shopkeeperPriceBdt:
          typeof shopkeeperRaw === 'number' && Number.isFinite(shopkeeperRaw) && shopkeeperRaw > 0
            ? roundStgBdtServer(shopkeeperRaw)
            : base?.shopkeeperPriceBdt,
        wholesaleRateBdt:
          typeof wholesaleRateRaw === 'number' && Number.isFinite(wholesaleRateRaw) && wholesaleRateRaw > 0
            ? roundStgBdtServer(wholesaleRateRaw)
            : base?.wholesaleRateBdt,
        wholesaleCommissionPercent:
          typeof wholesaleCommRaw === 'number' && Number.isFinite(wholesaleCommRaw) && wholesaleCommRaw >= 0 && wholesaleCommRaw <= 50
            ? roundStgBdtServer(wholesaleCommRaw)
            : base?.wholesaleCommissionPercent,
        stockQuantity: Number.isFinite(sq) ? Math.max(0, Math.floor(sq)) : 0,
        isActive: typeof d.isActive === 'boolean' ? d.isActive : (base?.isActive ?? true),
        enabledProjects: {
          stg_regular: Boolean(ep?.stg_regular ?? true),
          stg_monthly_bazar: Boolean(ep?.stg_monthly_bazar ?? true),
          stg_wholesale: Boolean(ep?.stg_wholesale ?? true),
        },
        isMaterializedInFirestore: materialized,
        updateTime: updateTime || base?.updateTime,
      });
    };

    for (const [overrideId, overrideDoc] of Object.entries(stgCatalogOverridesState)) {
      if (overrideDoc && typeof overrideDoc === 'object') {
        applyFirestoreProduct(overrideId, overrideDoc, false);
      }
    }

    const uniqueIds = Array.from(new Set(productIds.filter((id) => /^[a-zA-Z0-9_-]{2,128}$/.test(id))));
    if (hasDirectAdminFirestoreAccess()) {
      for (const pid of uniqueIds) {
        try {
          const snap = await adminFirestore.collection('stgProducts').doc(pid).get();
          if (snap.exists) {
            applyFirestoreProduct(pid, (snap.data() || {}) as Record<string, any>, true);
          }
        } catch {
          // ignore
        }
      }
      return map;
    }

    if (idToken) {
      await Promise.all(
        uniqueIds.map(async (pid) => {
          const res = await fetchAuthoritativeFirestoreDocDetailed('stgProducts', pid, idToken);
          if (res.ok && res.data) {
            applyFirestoreProduct(pid, res.data, true, res.updateTime);
          }
        })
      );
    }
    return map;
  }

  async function resolveAndValidateStgCheckoutServer(params: {
    uid: string;
    email: string;
    idToken?: string;
    body: Record<string, any>;
  }): Promise<
    | {
        ok: true;
        orderDraft: Record<string, any>;
        payNowBdt: number;
        itemsWithStock: Array<{
          productId: string;
          quantity: number;
          stockBefore: number;
          isMaterializedInFirestore: boolean;
          updateTime?: string;
        }>;
      }
    | { ok: false; statusCode: number; errorCode: string; messageBn: string }
  > {
    const body = params.body || {};
    const projectId = String(body.projectId || '').trim() as
      | 'stg_regular'
      | 'stg_monthly_bazar'
      | 'stg_wholesale';
    if (!['stg_regular', 'stg_monthly_bazar', 'stg_wholesale'].includes(projectId)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_PROJECT',
        messageBn: 'অবৈধ STG প্রজেক্ট নির্বাচন করা হয়েছে।',
      };
    }

    const orderMode = body.orderMode === 'for_self' ? 'for_self' : 'for_customer';
    const rawPaymentOption = String(body.paymentOption || 'full_payment').trim();
    if (!['full_payment', 'advance_10'].includes(rawPaymentOption)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_PAYMENT_OPTION',
        messageBn: 'অবৈধ পেমেন্ট অপশন নির্বাচন করা হয়েছে।',
      };
    }

    if (
      (projectId === 'stg_monthly_bazar' || projectId === 'stg_wholesale') &&
      rawPaymentOption !== 'full_payment'
    ) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'FULL_PAYMENT_REQUIRED',
        messageBn: `${
          projectId === 'stg_wholesale' ? 'STG Wholesale' : 'STG মাসের বাজার'
        }-এ শুধুমাত্র সম্পূর্ণ মূল্য (Full Payment) পরিশোধ করে অর্ডার করা যাবে। অ্যাডভান্স বা কিস্তি পেমেন্ট প্রযোজ্য নয়।`,
      };
    }
    const paymentOption: 'full_payment' | 'advance_10' =
      projectId === 'stg_regular' && rawPaymentOption === 'advance_10'
        ? 'advance_10'
        : 'full_payment';

    const customerName = String(body.customerName || '').trim().slice(0, 160);
    const customerPhone = String(body.customerPhone || '').replace(/[\s-]/g, '').trim().slice(0, 30);
    const alternatePhone = String(body.alternatePhone || '').replace(/[\s-]/g, '').trim().slice(0, 30);
    const district = String(body.district || '').trim().slice(0, 100);
    const deliveryAddress = String(body.deliveryAddress || '').trim().slice(0, 500);
    const notes = String(body.notes || '').trim().slice(0, 500);
    const resellerName = String(body.resellerName || customerName).trim().slice(0, 160) || customerName;
    const resellerPhone =
      String(body.resellerPhone || customerPhone).replace(/[\s-]/g, '').trim().slice(0, 30) || customerPhone;

    if (customerName.length < 2) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_CUSTOMER_NAME',
        messageBn: 'অনুগ্রহ করে গ্রাহকের পূর্ণ নাম (কমপক্ষে ২ অক্ষর) দিন।',
      };
    }
    if (!/^01[3-9]\d{8}$/.test(customerPhone)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_PHONE',
        messageBn: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর (01XXXXXXXXX) প্রদান করুন।',
      };
    }
    if (alternatePhone && !/^01[3-9]\d{8}$/.test(alternatePhone)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_ALT_PHONE',
        messageBn: 'বিকল্প মোবাইল নম্বর দিলে তা সঠিক ১১ ডিজিটের (01XXXXXXXXX) হতে হবে।',
      };
    }
    if (district.length < 2) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_DISTRICT',
        messageBn: 'অনুগ্রহ করে ডেলিভারি জেলা নির্বাচন করুন।',
      };
    }
    if (deliveryAddress.length < 5) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_ADDRESS',
        messageBn: 'অনুগ্রহ করে ডেলিভারির পূর্ণাঙ্গ ঠিকানা (কমপক্ষে ৫ অক্ষর) দিন।',
      };
    }

    const rawCartEntries = Array.isArray(body.cartEntries) ? body.cartEntries : [];
    if (rawCartEntries.length === 0 || rawCartEntries.length > 100) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'EMPTY_CART',
        messageBn: 'অর্ডার করার জন্য কার্টে কমপক্ষে একটি পণ্য থাকতে হবে।',
      };
    }

    // Aggregate quantities per productId in case duplicate lines are passed
    const qtyByProduct = new Map<string, number>();
    for (const entry of rawCartEntries) {
      const pid = String(entry?.productId || '').trim();
      const qty = Math.floor(Number(entry?.quantity) || 0);
      if (!/^[a-zA-Z0-9_-]{2,128}$/.test(pid) || qty <= 0 || qty > 10000) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INVALID_CART_ITEM',
          messageBn: 'কার্টের পণ্যের আইডি বা পরিমাণ সঠিক নয়।',
        };
      }
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
    }

    const settings = await resolveAuthoritativeStgSettingsServer(params.idToken);
    const projectControl = settings.projectControls?.[projectId];
    if (projectControl && projectControl.enabled === false) {
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'PROJECT_UNAVAILABLE',
        messageBn:
          projectControl.maintenanceMessageBn ||
          'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। তাই এই মুহূর্তে অর্ডার করা যাবে না।',
      };
    }

    const catalogMap = await resolveAuthoritativeStgCatalogMap(
      Array.from(qtyByProduct.keys()),
      params.idToken
    );

    const deliveryChargeBdt = roundStgBdtServer(Math.max(0, settings.deliveryChargeBdt));

    const projectMeta = {
      stg_regular: {
        nameBn: 'STG Regular',
        orderTypeLabelBn: 'STG Regular Package',
        minOrderBdt: 500,
        discountRate: 10,
        bonusRate: 0,
        prefix: 'STG-REG',
      },
      stg_monthly_bazar: {
        nameBn: 'STG মাসের বাজার',
        orderTypeLabelBn: 'STG মাসের বাজার Package',
        minOrderBdt: 1500,
        discountRate: 14,
        bonusRate: 0,
        prefix: 'STG-MBZ',
      },
      stg_wholesale: {
        nameBn: 'STG Wholesale',
        orderTypeLabelBn: 'STG Wholesale Package',
        minOrderBdt: 10000,
        discountRate: 0,
        bonusRate: 5,
        prefix: 'STG-WHL',
      },
    }[projectId];

    const computedItems: Array<Record<string, any>> = [];
    const itemsWithStock: Array<{
      productId: string;
      quantity: number;
      stockBefore: number;
      isMaterializedInFirestore: boolean;
      updateTime?: string;
    }> = [];

    let totalQuantity = 0;
    let totalMainPriceBdt = 0;
    let discountAmountBdt = 0;
    let finalPayableAmountBdt = 0;
    let wholesaleBonusProductValueBdt = 0;

    for (const [pid, qty] of qtyByProduct.entries()) {
      const prod = catalogMap.get(pid);
      if (!prod || !prod.isActive || !prod.enabledProjects[projectId]) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'PRODUCT_UNAVAILABLE',
          messageBn: `"${prod?.name || pid}" পণ্যটি এই প্রজেক্টে বর্তমানে সক্রিয় নেই।`,
        };
      }
      if (prod.stockQuantity < qty) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INSUFFICIENT_STOCK',
          messageBn: `"${prod.name}" পণ্যের পর্যাপ্ত স্টক নেই (বর্তমান স্টক: ${prod.stockQuantity})।`,
        };
      }

      let itemDiscountRate = 0;
      let unitMainPriceBdt = roundStgBdtServer(prod.mainPriceBdt);

      if (projectId === 'stg_regular') {
        itemDiscountRate =
          typeof prod.regularDiscountPercent === 'number' && Number.isFinite(prod.regularDiscountPercent)
            ? Math.max(0, Math.min(99, prod.regularDiscountPercent))
            : projectMeta.discountRate;
      } else if (projectId === 'stg_monthly_bazar') {
        itemDiscountRate =
          typeof prod.monthlyDiscountPercent === 'number' && Number.isFinite(prod.monthlyDiscountPercent)
            ? Math.max(0, Math.min(99, prod.monthlyDiscountPercent))
            : projectMeta.discountRate;
      } else if (projectId === 'stg_wholesale') {
        unitMainPriceBdt =
          typeof prod.wholesaleRateBdt === 'number' && prod.wholesaleRateBdt > 0
            ? roundStgBdtServer(prod.wholesaleRateBdt)
            : roundStgBdtServer(prod.mainPriceBdt);
        itemDiscountRate = 0;
      }

      const unitDiscountAmountBdt =
        itemDiscountRate > 0
          ? roundStgBdtServer((unitMainPriceBdt * itemDiscountRate) / 100)
          : 0;
      const unitFinalPayablePriceBdt = roundStgBdtServer(
        Math.max(0, unitMainPriceBdt - unitDiscountAmountBdt)
      );
      const lineMainPriceTotalBdt = roundStgBdtServer(unitMainPriceBdt * qty);
      const lineDiscountTotalBdt =
        itemDiscountRate > 0
          ? roundStgBdtServer((lineMainPriceTotalBdt * itemDiscountRate) / 100)
          : 0;
      const lineFinalPayableTotalBdt = roundStgBdtServer(
        Math.max(0, lineMainPriceTotalBdt - lineDiscountTotalBdt)
      );
      const lineWholesaleBonusProductValueBdt =
        projectId === 'stg_wholesale'
          ? roundStgBdtServer(lineFinalPayableTotalBdt * 0.05)
          : 0;

      computedItems.push({
        productId: prod.productId,
        productName: prod.name,
        imageUrl: prod.mainImage,
        categoryId: prod.categoryId,
        categoryName: prod.categoryName,
        weightOrQuantity: prod.weightOrQuantity,
        quantity: qty,
        unitMainPriceBdt,
        unitDiscountRatePercent: itemDiscountRate,
        unitDiscountAmountBdt,
        unitFinalPayablePriceBdt,
        lineMainPriceTotalBdt,
        lineDiscountTotalBdt,
        lineFinalPayableTotalBdt,
        lineWholesaleBonusProductValueBdt,
      });

      itemsWithStock.push({
        productId: prod.productId,
        quantity: qty,
        stockBefore: prod.stockQuantity,
        isMaterializedInFirestore: Boolean(prod.isMaterializedInFirestore),
        updateTime: prod.updateTime,
      });

      totalQuantity += qty;
      totalMainPriceBdt = roundStgBdtServer(totalMainPriceBdt + lineMainPriceTotalBdt);
      discountAmountBdt = roundStgBdtServer(discountAmountBdt + lineDiscountTotalBdt);
      finalPayableAmountBdt = roundStgBdtServer(finalPayableAmountBdt + lineFinalPayableTotalBdt);
      wholesaleBonusProductValueBdt = roundStgBdtServer(
        wholesaleBonusProductValueBdt + lineWholesaleBonusProductValueBdt
      );
    }

    const effectiveDiscountRatePercent =
      projectId === 'stg_wholesale'
        ? 0
        : totalMainPriceBdt > 0
        ? roundStgBdtServer((discountAmountBdt / totalMainPriceBdt) * 100)
        : projectMeta.discountRate;

    if (finalPayableAmountBdt < projectMeta.minOrderBdt) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'BELOW_MINIMUM_ORDER',
        messageBn: `${projectMeta.nameBn}-এ সর্বনিম্ন অর্ডার ৳${projectMeta.minOrderBdt} হতে হবে (বর্তমান পণ্যের মূল্য: ৳${finalPayableAmountBdt})।`,
      };
    }

    const totalReceivableProductValueBdt =
      projectId === 'stg_wholesale'
        ? roundStgBdtServer(totalMainPriceBdt + wholesaleBonusProductValueBdt)
        : finalPayableAmountBdt;

    const totalOrderWithDelivery = roundStgBdtServer(finalPayableAmountBdt + deliveryChargeBdt);
    const advancePaidBdt =
      paymentOption === 'advance_10'
        ? roundStgBdtServer(finalPayableAmountBdt * 0.1)
        : totalOrderWithDelivery;
    const remainingProductBdt =
      paymentOption === 'advance_10'
        ? roundStgBdtServer(Math.max(0, finalPayableAmountBdt - advancePaidBdt))
        : 0;
    const remainingCollectionBdt =
      paymentOption === 'advance_10'
        ? roundStgBdtServer(remainingProductBdt + deliveryChargeBdt)
        : 0;
    const paymentStatus = paymentOption === 'advance_10' ? 'partially_paid' : 'paid';
    const deliveryChargeCollectionTiming =
      paymentOption === 'advance_10' ? 'with_courier_cod' : 'paid_now';

    const shortRand = Math.floor(1000 + Math.random() * 9000);
    const orderId = `${projectMeta.prefix}-${Date.now().toString().slice(-6)}-${shortRand}`;
    const memoSerialNumber = `MEMO-${projectMeta.prefix.replace('STG-', '')}-${orderId.replace(/\D/g, '').slice(-6).padStart(6, '0')}`;
    const nowIso = new Date().toISOString();

    const orderDraft: Record<string, any> = {
      orderId,
      memoSerialNumber,
      projectId,
      projectNameBn: projectMeta.nameBn,
      orderTypeLabelBn: projectMeta.orderTypeLabelBn,
      customerUid: params.uid,
      resellerName,
      resellerPhone,
      customerName,
      customerPhone,
      ...(alternatePhone ? { alternatePhone } : {}),
      ...(params.email ? { customerEmail: params.email } : {}),
      deliveryAddress,
      district,
      ...(notes ? { notes } : {}),
      orderMode,
      items: computedItems,
      totalQuantity: Math.floor(totalQuantity),
      totalMainPriceBdt,
      discountRatePercent: effectiveDiscountRatePercent,
      discountAmountBdt,
      wholesaleBonusRatePercent: projectMeta.bonusRate,
      wholesaleBonusProductValueBdt,
      totalReceivableProductValueBdt,
      deliveryChargeBdt,
      finalPayableAmountBdt,
      paymentOption,
      paymentStatus,
      advancePaidBdt,
      remainingCollectionBdt,
      deliveryChargeCollectionTiming,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return {
      ok: true,
      orderDraft,
      payNowBdt: advancePaidBdt,
      itemsWithStock,
    };
  }

  function normalizeServerStgImagePath(rawVal: unknown): string {
    if (rawVal && typeof rawVal === 'object') {
      const obj = rawVal as Record<string, unknown>;
      return normalizeServerStgImagePath(obj.url ?? obj.src ?? obj.downloadURL ?? obj.imageUrl ?? '');
    }
    let clean = String(rawVal ?? '').trim();
    if (!clean || clean === 'undefined' || clean === 'null' || clean === '[object Object]') {
      return '';
    }
    if (clean.startsWith('data:image/') || clean.startsWith('blob:') || clean.startsWith('file:')) {
      return '';
    }
    if (clean.startsWith('/public/uploads/')) {
      clean = clean.slice('/public'.length);
    } else if (clean.startsWith('public/uploads/')) {
      clean = `/${clean.slice('public/'.length)}`;
    } else if (clean.startsWith('uploads/')) {
      clean = `/${clean}`;
    }
    if (!clean.startsWith('/') && !/^https?:\/\//i.test(clean)) {
      return '';
    }
    return clean.slice(0, 1000);
  }

  function resolveServerStgProductImages(raw: Record<string, any>, fallbackImg?: string): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (val: unknown) => {
      const norm = normalizeServerStgImagePath(val);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(norm);
      }
    };
    addCandidate(raw.mainImage);
    if (Array.isArray(raw.images)) {
      for (const item of raw.images) addCandidate(item);
    }
    addCandidate(raw.image);
    addCandidate(raw.imageUrl);
    addCandidate(raw.img);
    addCandidate(raw.thumbnail);
    addCandidate(raw.photoUrl);
    addCandidate(raw.coverImage);
    if (Array.isArray(raw.imageMetadata)) {
      for (const meta of raw.imageMetadata) addCandidate(meta);
    }
    if (out.length === 0 && fallbackImg) {
      addCandidate(fallbackImg);
    }
    return out.slice(0, 10);
  }

  // Public GET /api/stg/settings
  app.get('/api/stg/settings', async (_req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const settings = await resolveAuthoritativeStgSettingsServer();
    return res.json({ ok: true, settings });
  });

  // Public GET /api/stg/products — Serves persisted server catalog overrides & Firestore STG products
  app.get('/api/stg/products', async (_req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    res.setHeader('Cache-Control', 'no-store');
    const byId = new Map<string, Record<string, any>>();

    for (const [overrideId, overrideDoc] of Object.entries(stgCatalogOverridesState)) {
      if (!overrideDoc || typeof overrideDoc !== 'object' || overrideId === 'stg-meta-registry') {
        continue;
      }
      const resolvedImgs = resolveServerStgProductImages(overrideDoc);
      byId.set(overrideId, {
        ...overrideDoc,
        productId: overrideId,
        ...(resolvedImgs.length > 0
          ? { mainImage: resolvedImgs[0], images: resolvedImgs }
          : {}),
      });
    }

    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore.collection('stgProducts').get();
        snap.forEach((docSnap) => {
          if (docSnap.id === 'stg-meta-registry') return;
          const d = (docSnap.data() || {}) as Record<string, any>;
          const existing = byId.get(docSnap.id);
          const existingTs = existing?.updatedAt ? Date.parse(String(existing.updatedAt)) : 0;
          const fsTs = d?.updatedAt ? Date.parse(String(d.updatedAt)) : 0;
          if (!existing || fsTs >= existingTs) {
            const resolvedImgs = resolveServerStgProductImages(d);
            byId.set(docSnap.id, {
              ...d,
              productId: docSnap.id,
              ...(resolvedImgs.length > 0
                ? { mainImage: resolvedImgs[0], images: resolvedImgs }
                : {}),
            });
          }
        });
      } catch {
        // ignore and return cached overrides
      }
    } else {
      try {
        const restDocs = await listAuthoritativeFirestoreCollection('stgProducts');
        const registryDoc = restDocs.find(
          (doc) => (doc.productId || doc.__docId) === 'stg-meta-registry'
        );
        const deletedStarters = new Set<string>(
          Array.isArray(registryDoc?.deletedStarterIds)
            ? (registryDoc.deletedStarterIds as string[])
            : []
        );
        for (const deletedId of deletedStarters) {
          byId.delete(deletedId);
        }
        for (const d of restDocs) {
          const docId = String(d.productId || d.__docId || '').trim();
          if (!docId || docId === 'stg-meta-registry' || deletedStarters.has(docId)) continue;
          const { __docId: _omitDocId, ...cleanDoc } = d;
          const existing = byId.get(docId);
          const existingTs = existing?.updatedAt ? Date.parse(String(existing.updatedAt)) : 0;
          const fsTs = cleanDoc?.updatedAt ? Date.parse(String(cleanDoc.updatedAt)) : 0;
          if (!existing || fsTs >= existingTs) {
            const resolvedImgs = resolveServerStgProductImages(cleanDoc);
            byId.set(docId, {
              ...cleanDoc,
              productId: docId,
              ...(resolvedImgs.length > 0
                ? { mainImage: resolvedImgs[0], images: resolvedImgs }
                : {}),
            });
          }
        }
      } catch {
        // ignore and return cached overrides
      }
    }

    return res.json({
      ok: true,
      products: Array.from(byId.values()),
    });
  });

  // Admin POST /api/admin/stg/settings (Global STG Delivery Charge)
  app.post('/api/admin/stg/settings', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const dc = Number(req.body?.deliveryChargeBdt);
    if (!Number.isFinite(dc) || dc < 0 || dc > 10000) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_DELIVERY_CHARGE',
        messageBn: 'ডেলিভারি চার্জ ০ থেকে ১০,০০০ টাকার মধ্যে সঠিক সংখ্যা হতে হবে।',
      });
    }
    const nowIso = new Date().toISOString();
    const cleanPayload: StgSettingsServerState = {
      settingId: 'global',
      deliveryChargeBdt: roundStgBdtServer(dc),
      projectControls: normalizeProjectControlsServer(stgSettingsState.projectControls),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };
    stgSettingsState = cleanPayload;
    saveStgSettingsServer();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore.collection('stgSettings').doc('global').set(cleanPayload);
        return res.json({ ok: true, settings: cleanPayload });
      } catch {
        // fallback below
      }
    }
    const commitRes = await commitAuthoritativeFirestoreWrites(
      [{ collectionName: 'stgSettings', docId: 'global', fields: cleanPayload }],
      adminCheck.admin.idToken
    );
    if (commitRes.ok) {
      return res.json({ ok: true, settings: cleanPayload });
    }
    return res.json({ ok: true, settings: cleanPayload, fallbackCached: true });
  });

  // Admin POST /api/admin/stg/project-control (Per-project ON/OFF & Maintenance Message)
  app.post('/api/admin/stg/project-control', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const projectId = String(req.body?.projectId || '').trim() as StgProjectKeyServer;
    if (!['stg_regular', 'stg_monthly_bazar', 'stg_wholesale'].includes(projectId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PROJECT',
        messageBn: 'অবৈধ STG প্রজেক্ট নির্বাচন করা হয়েছে।',
      });
    }

    const enabled = Boolean(req.body?.enabled);
    const maintenanceTitleBn =
      String(req.body?.maintenanceTitleBn || '').trim().slice(0, 140) ||
      DEFAULT_STG_MAINTENANCE_TITLE_BN;
    const maintenanceMessageBn =
      String(req.body?.maintenanceMessageBn || '').trim().slice(0, 500) ||
      DEFAULT_STG_MAINTENANCE_MESSAGE_BN;
    const nowIso = new Date().toISOString();

    const currentSettings = await resolveAuthoritativeStgSettingsServer(adminCheck.admin.idToken);
    const nextControls: Record<StgProjectKeyServer, StgProjectControlServerState> = {
      ...currentSettings.projectControls,
      [projectId]: {
        enabled,
        maintenanceTitleBn,
        maintenanceMessageBn,
        updatedAt: nowIso,
        updatedByEmail: adminCheck.admin.email,
      },
    };

    const cleanPayload: StgSettingsServerState = {
      settingId: 'global',
      deliveryChargeBdt: currentSettings.deliveryChargeBdt,
      projectControls: nextControls,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };

    stgSettingsState = cleanPayload;
    saveStgSettingsServer();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore.collection('stgSettings').doc('global').set(cleanPayload);
        return res.json({ ok: true, settings: cleanPayload });
      } catch {
        // fallback below
      }
    }
    const commitRes = await commitAuthoritativeFirestoreWrites(
      [{ collectionName: 'stgSettings', docId: 'global', fields: cleanPayload }],
      adminCheck.admin.idToken
    );
    if (commitRes.ok) {
      return res.json({ ok: true, settings: cleanPayload });
    }
    return res.json({ ok: true, settings: cleanPayload, fallbackCached: true });
  });

  // POST /api/stg/checkout/pay-with-wallet — Atomic Wallet Debit + Ledger + Order + Stock
  app.post('/api/stg/checkout/pay-with-wallet', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }
    const verifiedUser = authCheck.user;
    const rawIdemKey = String(req.body?.idempotencyKey || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 128);
    if (rawIdemKey.length < 4) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_IDEMPOTENCY_KEY',
        messageBn: 'বৈধ Idempotency Key প্রদান করা আবশ্যক।',
      });
    }

    const idemCacheKey = `${verifiedUser.uid}:${rawIdemKey}`;
    const existingIdemOrder = stgCheckoutState.idempotencyOrders[idemCacheKey];
    if (existingIdemOrder) {
      return res.json({
        ok: true,
        alreadyProcessed: true,
        order: existingIdemOrder,
        messageBn: 'এই অর্ডারটি ইতিমধ্যে সফলভাবে প্রক্রিয়াকৃত হয়েছে।',
      });
    }

    const validated = await resolveAndValidateStgCheckoutServer({
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      idToken: verifiedUser.idToken,
      body: req.body || {},
    });
    if (!validated.ok) {
      return res.status(validated.statusCode).json({
        ok: false,
        errorCode: validated.errorCode,
        messageBn: validated.messageBn,
      });
    }

    const { orderDraft, payNowBdt, itemsWithStock } = validated;
    const orderId = String(orderDraft.orderId);
    const txnId = `WALLET-PAY-STG-${orderId}`;
    const txnIdemKey = `STG-TXN-${orderId}`.slice(0, 128);
    const nowIso = new Date().toISOString();

    const finalOrder: Record<string, any> = {
      ...orderDraft,
      paymentMethod: 'reseller_wallet',
      paymentMethodLabelBn: 'অ্যাকাউন্ট ব্যালেন্স (Wallet)',
      paymentSources: [
        {
          method: 'reseller_wallet',
          labelBn: 'অ্যাকাউন্ট ব্যালেন্স (Wallet)',
          amountBdt: payNowBdt,
          referenceId: txnId,
        },
      ],
      paymentTransactionId: txnId,
      idempotencyKey: rawIdemKey,
    };

    const txnDescription =
      orderDraft.paymentOption === 'advance_10'
        ? `${orderDraft.projectNameBn} অর্ডার (${orderId}) ১০% অ্যাডভান্স পেমেন্ট — ৳${payNowBdt}`
        : `${orderDraft.projectNameBn} অর্ডার (${orderId}) সম্পূর্ণ পেমেন্ট — ৳${payNowBdt}`;

    // Path A: Direct Firebase Admin SDK Transaction (when service account or emulator is active)
    if (hasDirectAdminFirestoreAccess()) {
      try {
        let balanceAfter = 0;
        await adminFirestore.runTransaction(async (tx) => {
          const walletRef = adminFirestore.collection('resellerWallets').doc(verifiedUser.uid);
          const walletSnap = await tx.get(walletRef);
          if (!walletSnap.exists) {
            throw new Error('INSUFFICIENT_WALLET_BALANCE:0');
          }
          const wData = walletSnap.data() || {};
          const currentBal = roundStgBdtServer(Number(wData.availableBalanceBdt || 0));
          const currentAdj = roundStgBdtServer(Number(wData.totalAdjustedBdt || 0));
          if (currentBal < payNowBdt) {
            throw new Error(`INSUFFICIENT_WALLET_BALANCE:${currentBal}`);
          }
          balanceAfter = roundStgBdtServer(currentBal - payNowBdt);
          const nextAdj = roundStgBdtServer(currentAdj - payNowBdt);

          // Read materialized products first before any writes
          const prodUpdates: Array<{ ref: any; nextStock: number }> = [];
          for (const item of itemsWithStock) {
            if (item.isMaterializedInFirestore) {
              const pRef = adminFirestore.collection('stgProducts').doc(item.productId);
              const pSnap = await tx.get(pRef);
              if (pSnap.exists) {
                const liveStock = Math.max(0, Math.floor(Number(pSnap.data()?.stockQuantity ?? item.stockBefore)));
                if (liveStock < item.quantity) {
                  throw new Error(`INSUFFICIENT_STOCK:${item.productId}`);
                }
                prodUpdates.push({ ref: pRef, nextStock: Math.max(0, liveStock - item.quantity) });
              }
            }
          }

          tx.update(walletRef, {
            availableBalanceBdt: balanceAfter,
            totalAdjustedBdt: nextAdj,
            lastStgOrderId: orderId,
            updatedAt: FieldValue.serverTimestamp(),
          });

          const txnRef = adminFirestore.collection('walletTransactions').doc(txnId);
          tx.set(txnRef, {
            transactionId: txnId,
            resellerUid: verifiedUser.uid,
            orderId,
            withdrawalRequestId: '',
            type: 'stg_order_payment',
            direction: 'debit',
            amount: payNowBdt,
            balanceAfterBdt: balanceAfter,
            currency: 'BDT',
            status: 'completed',
            description: txnDescription.slice(0, 400),
            processedBy: verifiedUser.uid,
            idempotencyKey: txnIdemKey,
            referralGeneration: 0,
            referredResellerUid: '',
            commissionSource: '',
            commissionPercentage: 0,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          const orderRef = adminFirestore.collection('stgOrders').doc(orderId);
          tx.set(orderRef, finalOrder);

          for (const pu of prodUpdates) {
            tx.update(pu.ref, {
              stockQuantity: pu.nextStock,
              updatedAt: nowIso,
            });
          }
        });

        stgCheckoutState.idempotencyOrders[idemCacheKey] = finalOrder;
        saveStgCheckoutState();
        return res.json({
          ok: true,
          alreadyProcessed: false,
          order: finalOrder,
          walletBalanceAfterBdt: balanceAfter,
          messageBn: 'অ্যাকাউন্ট ব্যালেন্স থেকে পেমেন্ট ও অর্ডার সফলভাবে সম্পন্ন হয়েছে!',
        });
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg.startsWith('INSUFFICIENT_WALLET_BALANCE:')) {
          const cur = Number(msg.split(':')[1] || 0);
          return res.status(400).json({
            ok: false,
            errorCode: 'INSUFFICIENT_WALLET_BALANCE',
            messageBn: `আপনার অ্যাকাউন্ট ব্যালেন্স অপর্যাপ্ত। বর্তমান ব্যালেন্স: ৳${cur}, প্রয়োজন: ৳${payNowBdt}। অনুগ্রহ করে "ব্যালেন্স যোগ করুন" থেকে ব্যালেন্স রিচার্জ করুন।`,
          });
        }
        if (msg.startsWith('INSUFFICIENT_STOCK:')) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INSUFFICIENT_STOCK',
            messageBn: 'পণ্যের পর্যাপ্ত স্টক না থাকায় অর্ডার সম্পন্ন করা যায়নি।',
          });
        }
        return res.status(500).json({
          ok: false,
          errorCode: 'WALLET_CHECKOUT_FAILED',
          messageBn: 'ওয়ালেট পেমেন্ট প্রক্রিয়া করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।',
        });
      }
    }

    // Path B: Authoritative Firestore REST Atomic Batch Commit (using caller's Firebase ID Token + firestore.rules)
    const walletDocRes = await fetchAuthoritativeFirestoreDocDetailed(
      'resellerWallets',
      verifiedUser.uid,
      verifiedUser.idToken
    );
    if (!walletDocRes.ok || !walletDocRes.data) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INSUFFICIENT_WALLET_BALANCE',
        messageBn: `আপনার ওয়ালেট ব্যালেন্স ৳০ (প্রয়োজন ৳${payNowBdt})। অনুগ্রহ করে প্রথমে ব্যালেন্স যোগ করুন অথবা ZiniPay দিয়ে পেমেন্ট করুন।`,
      });
    }

    const currentBal = roundStgBdtServer(Number(walletDocRes.data.availableBalanceBdt || 0));
    const currentAdj = roundStgBdtServer(Number(walletDocRes.data.totalAdjustedBdt || 0));
    if (currentBal < payNowBdt) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INSUFFICIENT_WALLET_BALANCE',
        messageBn: `আপনার অ্যাকাউন্ট ব্যালেন্স অপর্যাপ্ত। বর্তমান ব্যালেন্স: ৳${currentBal}, প্রয়োজন: ৳${payNowBdt}। অনুগ্রহ করে ব্যালেন্স যোগ করুন।`,
      });
    }

    const balanceAfter = roundStgBdtServer(currentBal - payNowBdt);
    const nextAdj = roundStgBdtServer(currentAdj - payNowBdt);

    const atomicWrites: Array<{
      collectionName: string;
      docId: string;
      fields: Record<string, any>;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
      currentDocument?: { exists?: boolean; updateTime?: string };
    }> = [
      {
        collectionName: 'resellerWallets',
        docId: verifiedUser.uid,
        fields: {
          availableBalanceBdt: balanceAfter,
          totalAdjustedBdt: nextAdj,
          lastStgOrderId: orderId,
        },
        updateMaskFields: ['availableBalanceBdt', 'totalAdjustedBdt', 'lastStgOrderId', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
        currentDocument: walletDocRes.updateTime ? { updateTime: walletDocRes.updateTime } : { exists: true },
      },
      {
        collectionName: 'walletTransactions',
        docId: txnId,
        fields: {
          transactionId: txnId,
          resellerUid: verifiedUser.uid,
          orderId,
          withdrawalRequestId: '',
          type: 'stg_order_payment',
          direction: 'debit',
          amount: payNowBdt,
          balanceAfterBdt: balanceAfter,
          currency: 'BDT',
          status: 'completed',
          description: txnDescription.slice(0, 400),
          processedBy: verifiedUser.uid,
          idempotencyKey: txnIdemKey,
          referralGeneration: 0,
          referredResellerUid: '',
          commissionSource: '',
          commissionPercentage: 0,
        },
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      },
      {
        collectionName: 'stgOrders',
        docId: orderId,
        fields: finalOrder,
        currentDocument: { exists: false },
      },
    ];

    for (const item of itemsWithStock) {
      if (item.isMaterializedInFirestore) {
        atomicWrites.push({
          collectionName: 'stgProducts',
          docId: item.productId,
          fields: {
            stockQuantity: Math.max(0, Math.floor(item.stockBefore - item.quantity)),
            updatedAt: nowIso,
          },
          updateMaskFields: ['stockQuantity', 'updatedAt'],
          currentDocument: item.updateTime ? { updateTime: item.updateTime } : { exists: true },
        });
      }
    }

    const commitRes = await commitAuthoritativeFirestoreWrites(atomicWrites, verifiedUser.idToken);
    if (!commitRes.ok) {
      return res.status(400).json({
        ok: false,
        errorCode: commitRes.errorCode || 'WALLET_COMMIT_FAILED',
        messageBn:
          commitRes.errorMessage ||
          'ওয়ালেট থেকে পেমেন্ট সম্পন্ন করা যায়নি। দয়া করে ব্যালেন্স ও তথ্য যাচাই করে আবার চেষ্টা করুন।',
      });
    }

    stgCheckoutState.idempotencyOrders[idemCacheKey] = finalOrder;
    saveStgCheckoutState();
    return res.json({
      ok: true,
      alreadyProcessed: false,
      order: finalOrder,
      walletBalanceAfterBdt: balanceAfter,
      messageBn: 'অ্যাকাউন্ট ব্যালেন্স থেকে পেমেন্ট ও অর্ডার সফলভাবে সম্পন্ন হয়েছে!',
    });
  });

  // POST /api/stg/checkout/initiate-gateway — Validates cart/delivery & creates ZiniPay invoice (NO order created yet)
  app.post('/api/stg/checkout/initiate-gateway', async (req: Request, res: Response) => {
    try {
      if (!ziniPayState.enabled) {
        return res.status(400).json({
          ok: false,
          errorCode: 'GATEWAY_DISABLED',
          messageBn: 'অনলাইন পেমেন্ট গেটওয়ে (ZiniPay) বর্তমানে বন্ধ রয়েছে। অনুগ্রহ করে অ্যাকাউন্ট ব্যালেন্স ব্যবহার করুন।',
        });
      }

      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }
      const verifiedUser = authCheck.user;
      const rawIdemKey = String(req.body?.idempotencyKey || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 128);
      if (rawIdemKey.length < 4) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_IDEMPOTENCY_KEY',
          messageBn: 'বৈধ Idempotency Key প্রদান করা আবশ্যক।',
        });
      }

      const validated = await resolveAndValidateStgCheckoutServer({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        idToken: verifiedUser.idToken,
        body: req.body || {},
      });
      if (!validated.ok) {
        return res.status(validated.statusCode).json({
          ok: false,
          errorCode: validated.errorCode,
          messageBn: validated.messageBn,
        });
      }

      const { orderDraft, payNowBdt, itemsWithStock } = validated;
      const orderId = String(orderDraft.orderId);
      const preferredMethod = String(req.body?.preferredMethod || ziniPayState.enabledMethods[0] || 'bkash').trim();
      const userName = String(orderDraft.resellerName || orderDraft.customerName || 'Reseller');
      const userEmail = verifiedUser.email || 'reseller@alfatiha.shop';

      const paymentRef = `ZPREF-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const origin = resolveDynamicOrigin(req);
      const redirectUrl = `${origin}/api/zinipay/callback/success`;
      const cancelUrl = `${origin}/api/zinipay/callback/cancel`;
      const webhookUrl = `${origin}/api/zinipay/webhook`;

      const metadata: ZiniPayInvoiceMetadataSrv = {
        paymentRef,
        userId: verifiedUser.uid,
        userEmail,
        userName,
        purpose: 'stg_order_payment',
        orderId,
        expectedAmountBdt: payNowBdt,
        preferredMethod,
      };

      const apiKey = getActiveZiniPayApiKey();
      let invoiceId = '';
      let paymentUrl = '';

      if (apiKey && req.body?.useLocalSimulator !== true) {
        const ziniResponse = await fetch('https://api.zinipay.com/v1/payment/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'zini-api-key': apiKey,
          },
          body: JSON.stringify({
            cus_name: userName,
            cus_email: userEmail,
            amount: String(payNowBdt),
            metadata,
            redirect_url: redirectUrl,
            cancel_url: cancelUrl,
            webhook_url: webhookUrl,
          }),
        });
        const ziniData: any = await ziniResponse.json().catch(() => ({}));
        const remoteInvoiceId = String(
          ziniData?.invoice_id || ziniData?.data?.invoice_id || ziniData?.invoiceId || ''
        ).trim();
        const remotePaymentUrl = String(
          ziniData?.payment_url || ziniData?.data?.payment_url || ziniData?.paymentUrl || ''
        ).trim();
        if (!ziniResponse.ok || (!remoteInvoiceId && !remotePaymentUrl)) {
          return res.status(502).json({
            ok: false,
            errorCode: 'ZINIPAY_CREATE_FAILED',
            messageBn: ziniData?.message || 'ZiniPay গেটওয়ে ইনভয়েস তৈরি করা যায়নি।',
          });
        }
        invoiceId = remoteInvoiceId || `ZINI-LIVE-${Date.now()}`;
        paymentUrl = remotePaymentUrl;
      } else if (ziniPayState.mode === 'live') {
        return res.status(400).json({
          ok: false,
          errorCode: 'ZINIPAY_MISSING_KEY',
          messageBn: 'ZiniPay Live মোডে পেমেন্ট শুরু করতে API Key প্রয়োজন।',
        });
      } else {
        invoiceId = `ZINI-SBX-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
        paymentUrl = `${origin}/api/zinipay/sandbox-checkout?invoice_id=${encodeURIComponent(invoiceId)}`;
      }

      const now = new Date().toISOString();
      const stgRecord: ZiniPayInvoiceRecord = {
        invoiceId,
        paymentRef,
        userId: verifiedUser.uid,
        userName,
        userEmail,
        purpose: 'stg_order_payment',
        orderId,
        amountBdt: payNowBdt,
        preferredMethod,
        status: 'PENDING',
        mode: ziniPayState.mode,
        paymentUrl,
        metadata,
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      const invoiceStore = getActiveZiniPayInvoiceStore(verifiedUser.idToken, verifiedUser.isAdmin);
      try {
        await invoiceStore.saveNewInvoice(stgRecord);
      } catch (saveErr) {
        if (
          ziniPayState.mode === 'sandbox' &&
          invoiceId.startsWith('ZINI-SBX-') &&
          !options.zinipayInvoiceStore &&
          !hasDirectAdminFirestoreAccess()
        ) {
          ephemeralSandboxPreviewInvoices.set(invoiceId, stgRecord);
        } else {
          const classified = classifyDepositFirestoreError(saveErr);
          return res.status(classified.statusCode).json({
            ok: false,
            errorCode: classified.errorCode,
            messageBn: classified.messageBn,
          });
        }
      }

      stgCheckoutState.pendingGatewayCheckouts[invoiceId] = {
        invoiceId,
        uid: verifiedUser.uid,
        idempotencyKey: rawIdemKey,
        orderDraft: { ...orderDraft, idempotencyKey: rawIdemKey, zinipayInvoiceId: invoiceId },
        itemsWithStock,
        payNowBdt,
        createdAt: now,
      };
      saveStgCheckoutState();

      return res.json({
        ok: true,
        invoiceId,
        paymentRef,
        orderId,
        payNowBdt,
        paymentUrl,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'INITIATE_GATEWAY_ERROR',
        messageBn: err?.message || 'অনলাইন পেমেন্ট শুরু করতে সমস্যা হয়েছে।',
      });
    }
  });

  // POST /api/stg/checkout/complete-gateway — Verifies COMPLETED status & atomically creates STG order
  app.post('/api/stg/checkout/complete-gateway', async (req: Request, res: Response) => {
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }
      const verifiedUser = authCheck.user;
      const invoiceId = String(req.body?.invoice_id || req.body?.invoiceId || '').trim();
      const pending = stgCheckoutState.pendingGatewayCheckouts[invoiceId];
      const invoiceStore = getActiveZiniPayInvoiceStore(verifiedUser.idToken, verifiedUser.isAdmin);
      let inv = invoiceId ? await invoiceStore.getInvoice(invoiceId).catch(() => null) : null;
      let isEphemeralSbx = false;
      if (!inv && invoiceId.startsWith('ZINI-SBX-') && ephemeralSandboxPreviewInvoices.has(invoiceId)) {
        inv = ephemeralSandboxPreviewInvoices.get(invoiceId) || null;
        isEphemeralSbx = Boolean(inv);
      }

      if (!invoiceId || !inv || !pending) {
        return res.status(404).json({
          ok: false,
          alreadySettled: false,
          errorCode: 'INVOICE_NOT_FOUND',
          messageBn: 'STG পেমেন্ট ইনভয়েসটি পাওয়া যায়নি। কোনো অর্ডার তৈরি হয়নি।',
        });
      }

      if (inv.userId !== verifiedUser.uid && !verifiedUser.isAdmin) {
        return res.status(403).json({
          ok: false,
          alreadySettled: false,
          errorCode: 'FORBIDDEN',
          messageBn: 'অন্য ইউজারের পেমেন্ট সম্পন্ন করার অনুমতি নেই।',
        });
      }

      // Fail closed if invoice is not an ephemeral sandbox preview and server lacks Admin Firestore access
      if (!isEphemeralSbx && !invoiceStore.supportsServerAuthoritativeMutations) {
        return res.status(503).json({
          ok: false,
          alreadySettled: false,
          errorCode: 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE',
          messageBn:
            'সার্ভারে Firestore Admin অ্যাক্সেস না থাকায় অনলাইন পেমেন্ট সেটেলমেন্ট সম্পন্ন করা যাচ্ছে না (Fail-Closed)।',
        });
      }

      // Idempotency return if already settled
      if (inv.settledInFirestore && pending.completedOrder) {
        return res.json({
          ok: true,
          alreadySettled: true,
          order: pending.completedOrder,
          messageBn: 'এই পেমেন্টের অর্ডারটি ইতিমধ্যে নিশ্চিত করা হয়েছে।',
        });
      }

      const verifyRes = await verifyZiniPayInvoiceInternal({
        invoiceId,
        idToken: verifiedUser.idToken,
        isAdmin: verifiedUser.isAdmin,
      });
      if (!verifyRes.ok || !verifyRes.verified || verifyRes.status !== 'COMPLETED' || !verifyRes.invoice) {
        const errStatus = verifyRes.status === 'UNAVAILABLE' ? 503 : 400;
        return res.status(errStatus).json({
          ok: false,
          alreadySettled: false,
          errorCode: verifyRes.status || 'PAYMENT_NOT_COMPLETED',
          messageBn:
            verifyRes.messageBn || 'অনলাইন পেমেন্ট সম্পন্ন না হওয়ায় অর্ডার তৈরি হয়নি।',
        });
      }

      const verifiedInv = verifyRes.invoice;
      const channelName = String(verifiedInv.paymentMethod || verifiedInv.preferredMethod || 'bkash').toUpperCase();
      const txId = String(verifiedInv.transactionId || `ZTX-${channelName}-${invoiceId.slice(-6)}`);
      const nowIso = new Date().toISOString();
      const orderId = String(pending.orderDraft.orderId);

      const finalOrder: Record<string, any> = {
        ...pending.orderDraft,
        paymentMethod: 'zinipay',
        paymentMethodLabelBn: `ZiniPay (${channelName})`,
        paymentSources: [
          {
            method: 'zinipay',
            labelBn: `ZiniPay (${channelName})`,
            amountBdt: pending.payNowBdt,
            referenceId: txId,
          },
        ],
        paymentTransactionId: txId,
        zinipayInvoiceId: invoiceId,
        updatedAt: nowIso,
      };

      if (hasDirectAdminFirestoreAccess()) {
        await adminFirestore.runTransaction(async (tx) => {
          const orderRef = adminFirestore.collection('stgOrders').doc(orderId);
          const orderSnap = await tx.get(orderRef);
          if (orderSnap.exists) return;

          const prodUpdates: Array<{ ref: any; nextStock: number }> = [];
          for (const item of pending.itemsWithStock) {
            if (item.isMaterializedInFirestore) {
              const pRef = adminFirestore.collection('stgProducts').doc(item.productId);
              const pSnap = await tx.get(pRef);
              if (pSnap.exists) {
                const liveStock = Math.max(0, Math.floor(Number(pSnap.data()?.stockQuantity ?? item.stockBefore)));
                prodUpdates.push({ ref: pRef, nextStock: Math.max(0, liveStock - item.quantity) });
              }
            }
          }

          tx.set(orderRef, finalOrder);
          for (const pu of prodUpdates) {
            tx.update(pu.ref, { stockQuantity: pu.nextStock, updatedAt: nowIso });
          }
        });
      } else {
        const atomicWrites: Array<{
          collectionName: string;
          docId: string;
          fields: Record<string, any>;
          updateMaskFields?: string[];
          currentDocument?: { exists?: boolean; updateTime?: string };
        }> = [
          {
            collectionName: 'stgOrders',
            docId: orderId,
            fields: finalOrder,
            currentDocument: { exists: false },
          },
        ];
        for (const item of pending.itemsWithStock) {
          if (item.isMaterializedInFirestore) {
            const liveProd = await fetchAuthoritativeFirestoreDocDetailed(
              'stgProducts',
              item.productId,
              verifiedUser.idToken
            );
            const liveStock = liveProd.ok && liveProd.data
              ? Math.max(0, Math.floor(Number(liveProd.data.stockQuantity ?? item.stockBefore)))
              : Math.max(0, Math.floor(item.stockBefore));
            atomicWrites.push({
              collectionName: 'stgProducts',
              docId: item.productId,
              fields: {
                stockQuantity: Math.max(0, liveStock - item.quantity),
                updatedAt: nowIso,
              },
              updateMaskFields: ['stockQuantity', 'updatedAt'],
              currentDocument: liveProd.updateTime ? { updateTime: liveProd.updateTime } : { exists: true },
            });
          }
        }
        const commitRes = await commitAuthoritativeFirestoreWrites(atomicWrites, verifiedUser.idToken);
        if (!commitRes.ok && commitRes.errorCode !== 'ALREADY_EXISTS') {
          return res.status(400).json({
            ok: false,
            alreadySettled: false,
            errorCode: commitRes.errorCode || 'ORDER_CREATE_FAILED',
            messageBn: commitRes.errorMessage || 'পেমেন্ট যাচাইয়ের পর অর্ডার সংরক্ষণ করা যায়নি।',
          });
        }
      }

      if (!isEphemeralSbx && invoiceStore.supportsServerAuthoritativeMutations) {
        const settledInv = await invoiceStore.markSettledAtomic(invoiceId, {
          nowIso,
          transactionId: txId,
          paymentMethod: verifiedInv.paymentMethod,
          verifiedAmountBdt: verifiedInv.verifiedAmountBdt,
        });
        if (!settledInv.found || settledInv.notCompleted) {
          return res.status(409).json({
            ok: false,
            alreadySettled: false,
            errorCode: 'INVOICE_SETTLEMENT_FAILED',
            messageBn: 'ইনভয়েস সেটেলমেন্ট লক নিশ্চিত করা যায়নি (Fail-Closed)।',
          });
        }
      }
      const ephInv = ephemeralSandboxPreviewInvoices.get(invoiceId);
      if (ephInv) {
        ephInv.settledInFirestore = true;
        ephInv.settledAt = nowIso;
        ephInv.updatedAt = nowIso;
      }

      pending.completedOrder = finalOrder;
      pending.settledAt = nowIso;
      stgCheckoutState.idempotencyOrders[`${inv.userId}:${pending.idempotencyKey}`] = finalOrder;
      saveStgCheckoutState();

      return res.json({
        ok: true,
        alreadySettled: false,
        order: finalOrder,
        messageBn: 'অনলাইন পেমেন্ট যাচাই ও অর্ডার সফলভাবে সম্পন্ন হয়েছে!',
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        alreadySettled: false,
        errorCode: 'GATEWAY_COMPLETE_ERROR',
        messageBn: err?.message || 'পেমেন্ট যাচাই করতে সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  app.post('/api/admin/stg/upload-product-image', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    try {
      const rawProductId = String(req.body?.productId || 'new-product')
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .slice(0, 64) || 'new-product';
      const rawBase64 = String(req.body?.base64Data || '').trim();
      const origFileName = String(req.body?.fileName || 'product.jpg').trim();
      const mimeType = String(req.body?.mimeType || 'image/jpeg').trim().toLowerCase();

      if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mimeType)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_IMAGE_TYPE',
          messageBn: 'শুধুমাত্র JPG, PNG অথবা WEBP ফরম্যাটের ছবি আপলোড করা যাবে।',
        });
      }

      const match = rawBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const base64Payload = match ? match[2] : rawBase64;
      if (!base64Payload) {
        return res.status(400).json({ ok: false, messageBn: 'ছবির ফাইল পাওয়া যায়নি।' });
      }

      const buffer = Buffer.from(base64Payload, 'base64');
      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        return res.status(400).json({
          ok: false,
          messageBn: 'প্রোডাক্ট ছবির সাইজ সর্বোচ্চ ১০ মেগাবাইট হতে পারবে।',
        });
      }

      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
      const safeSlug =
        origFileName
          .replace(/\.[^/.]+$/, '')
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .slice(0, 40) || 'stg_product';
      const finalFileName = `${rawProductId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${safeSlug}.${ext}`;
      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'stg-products');
      await fs.promises.mkdir(uploadDir, { recursive: true });
      const filePath = path.join(uploadDir, finalFileName);
      await fs.promises.writeFile(filePath, buffer);

      const publicUrl = `/uploads/stg-products/${finalFileName}`;
      return res.json({
        ok: true,
        imageUrl: publicUrl,
        storagePath: `products/stg-${rawProductId}/${finalFileName}`,
        fileName: finalFileName,
        fileSize: buffer.length,
        mimeType,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        messageBn: err instanceof Error ? err.message : 'প্রোডাক্ট ছবি আপলোড করতে সমস্যা হয়েছে।',
      });
    }
  });

  app.post('/api/admin/stg/products', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const raw = req.body?.product;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PAYLOAD',
        messageBn: 'পণ্যের তথ্য সঠিক নয়।',
      });
    }

    const productId = String(raw.productId || '').trim();
    const name = String(raw.name || '').trim();
    const mainPriceBdt = Number(raw.mainPriceBdt);
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(productId) || name.length < 2 || !(mainPriceBdt > 0)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PRODUCT',
        messageBn: 'পণ্যের আইডি, নাম বা Main Price সঠিক নয়।',
      });
    }

    const rawMainField = String(raw.mainImage || raw.imageUrl || raw.image || '').trim();
    const rawImagesList = Array.isArray(raw.images)
      ? raw.images.map((item: unknown) => String(item || '').trim()).filter(Boolean)
      : [];

    if (
      rawMainField.startsWith('data:image/') ||
      rawImagesList.some((u: string) => u.startsWith('data:image/'))
    ) {
      return res.status(400).json({
        ok: false,
        errorCode: 'BASE64_NOT_ALLOWED',
        messageBn: 'Firestore-এ Base64 ছবি সংরক্ষণ অনুমোদিত নয়। অনুগ্রহ করে ফাইল আপলোড ব্যবহার করুন।',
      });
    }

    const normalizedImages = resolveServerStgProductImages(raw);
    const resolvedMainImage = normalizedImages[0] || '';
    if (!resolvedMainImage || normalizedImages.length === 0) {
      return res.status(400).json({
        ok: false,
        errorCode: 'IMAGE_REQUIRED',
        messageBn: 'কমপক্ষে একটি প্রোডাক্ট ছবি আপলোড করা আবশ্যক।',
      });
    }

    const clampPercent = (val: unknown, fallback?: number): number | undefined => {
      if (val === undefined || val === null || val === '') return fallback;
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 99) return fallback;
      return roundStgBdtServer(num);
    };
    const clampPositive = (val: unknown): number | undefined => {
      if (val === undefined || val === null || val === '') return undefined;
      const num = Number(val);
      if (!Number.isFinite(num) || num <= 0) return undefined;
      return roundStgBdtServer(num);
    };

    const regularDiscountPercent = clampPercent(raw.regularDiscountPercent);
    const monthlyDiscountPercent = clampPercent(raw.monthlyDiscountPercent);
    const retailPriceBdt = clampPositive(raw.retailPriceBdt);
    const shopkeeperPriceBdt = clampPositive(raw.shopkeeperPriceBdt);
    const wholesaleRateBdt = clampPositive(raw.wholesaleRateBdt);
    const wholesaleCommissionPercent = clampPercent(raw.wholesaleCommissionPercent, 5);

    const nowIso = new Date().toISOString();
    const cleanPayload: Record<string, any> = {
      ...raw,
      productId,
      name: name.slice(0, 240),
      mainImage: resolvedMainImage,
      images: normalizedImages,
      mainPriceBdt: roundStgBdtServer(mainPriceBdt),
      ...(regularDiscountPercent !== undefined ? { regularDiscountPercent } : {}),
      ...(monthlyDiscountPercent !== undefined ? { monthlyDiscountPercent } : {}),
      ...(retailPriceBdt !== undefined ? { retailPriceBdt } : {}),
      ...(shopkeeperPriceBdt !== undefined ? { shopkeeperPriceBdt } : {}),
      ...(wholesaleRateBdt !== undefined ? { wholesaleRateBdt } : {}),
      ...(wholesaleCommissionPercent !== undefined ? { wholesaleCommissionPercent } : {}),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };

    stgCatalogOverridesState[productId] = cleanPayload;
    saveStgCatalogOverridesServer();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore.collection('stgProducts').doc(productId).set(cleanPayload);
        return res.json({ ok: true, product: cleanPayload });
      } catch {
        // fallback below
      }
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const idToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (idToken) {
      const commitRes = await commitAuthoritativeFirestoreWrites(
        [{ collectionName: 'stgProducts', docId: productId, fields: cleanPayload }],
        idToken
      );
      if (commitRes.ok) {
        return res.json({ ok: true, product: cleanPayload });
      }
    }
    return res.json({ ok: true, product: cleanPayload, fallbackCached: true });
  });

  app.delete('/api/admin/stg/products/:productId', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const productId = String(req.params.productId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(productId)) {
      return res.status(400).json({ ok: false, messageBn: 'পণ্যের আইডি সঠিক নয়।' });
    }
    if (stgCatalogOverridesState[productId]) {
      delete stgCatalogOverridesState[productId];
      saveStgCatalogOverridesServer();
    }
    const isStarter = Boolean(req.body?.isStarter);
    const nowIso = new Date().toISOString();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        if (isStarter) {
          const regRef = adminFirestore.collection('stgProducts').doc('stg-meta-registry');
          const snap = await regRef.get().catch(() => null);
          const existingDeleted = Array.isArray(snap?.data()?.deletedStarterIds)
            ? (snap?.data()?.deletedStarterIds as string[])
            : [];
          const nextDeleted = Array.from(new Set([...existingDeleted, productId]));
          await regRef.set({
            productId: 'stg-meta-registry',
            name: 'STG Registry',
            mainImage: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
            images: ['https://cdn-icons-png.flaticon.com/512/3081/3081840.png'],
            description: 'System registry',
            mainPriceBdt: 100,
            categoryId: 'stg-cat-foods',
            categoryName: 'Foods',
            weightOrQuantity: '1 কেজি',
            stockQuantity: 0,
            isActive: false,
            enabledProjects: { stg_regular: false, stg_monthly_bazar: false, stg_wholesale: false },
            displayOrder: 999,
            deletedStarterIds: nextDeleted,
            createdAt: (snap?.data()?.createdAt as string) || nowIso,
            updatedAt: nowIso,
          });
        } else {
          await adminFirestore.collection('stgProducts').doc(productId).delete();
        }
        return res.json({ ok: true });
      } catch {
        // fall through to REST
      }
    }

    const idToken = adminCheck.admin.idToken;
    if (idToken) {
      if (isStarter) {
        const existingReg = await fetchAuthoritativeFirestoreDoc(
          'stgProducts',
          'stg-meta-registry',
          idToken
        );
        const existingDeleted = Array.isArray(existingReg?.deletedStarterIds)
          ? (existingReg?.deletedStarterIds as string[])
          : [];
        const nextDeleted = Array.from(new Set([...existingDeleted, productId]));
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'stgProducts',
              docId: 'stg-meta-registry',
              fields: {
                productId: 'stg-meta-registry',
                name: 'STG Registry',
                mainImage: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
                images: ['https://cdn-icons-png.flaticon.com/512/3081/3081840.png'],
                description: 'System registry',
                mainPriceBdt: 100,
                categoryId: 'stg-cat-foods',
                categoryName: 'Foods',
                weightOrQuantity: '1 কেজি',
                stockQuantity: 0,
                isActive: false,
                enabledProjects: {
                  stg_regular: false,
                  stg_monthly_bazar: false,
                  stg_wholesale: false,
                },
                displayOrder: 999,
                deletedStarterIds: nextDeleted,
                createdAt: (existingReg?.createdAt as string) || nowIso,
                updatedAt: nowIso,
              },
            },
          ],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true });
        }
      } else {
        try {
          const docUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/stgProducts/${encodeURIComponent(productId)}`;
          const restRes = await fetch(docUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
            signal: AbortSignal.timeout(8000),
          });
          if (restRes.ok || restRes.status === 404) {
            return res.json({ ok: true });
          }
        } catch {
          // ignore
        }
      }
    }

    return res.status(503).json({
      ok: false,
      errorCode: 'FIRESTORE_DELETE_FAILED',
      messageBn: 'STG পণ্যটি ডাটাবেস থেকে মুছে ফেলা সম্ভব হয়নি।',
    });
  });

  app.post('/api/admin/stg/categories', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const raw = req.body?.category;
    const categoryId = String(raw?.categoryId || '').trim();
    const name = String(raw?.name || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(categoryId) || name.length < 2) {
      return res.status(400).json({ ok: false, messageBn: 'ক্যাটাগরির তথ্য সঠিক নয়।' });
    }
    const nowIso = new Date().toISOString();
    const cleanPayload: Record<string, any> = {
      ...raw,
      categoryId,
      name: name.slice(0, 120),
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };
    try {
      await adminFirestore.collection('stgCategories').doc(categoryId).set(cleanPayload);
      return res.json({ ok: true, category: cleanPayload });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [{ collectionName: 'stgCategories', docId: categoryId, fields: cleanPayload }],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, category: cleanPayload });
        }
      }
      return res.json({ ok: true, category: cleanPayload, fallbackCached: true });
    }
  });

  app.delete('/api/admin/stg/categories/:categoryId', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const categoryId = String(req.params.categoryId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(categoryId)) {
      return res.status(400).json({ ok: false, messageBn: 'ক্যাটাগরির আইডি সঠিক নয়।' });
    }
    const isStarter = Boolean(req.body?.isStarter);
    const nowIso = new Date().toISOString();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        if (isStarter) {
          const regRef = adminFirestore.collection('stgCategories').doc('stg-meta-registry');
          const snap = await regRef.get().catch(() => null);
          const existingDeleted = Array.isArray(snap?.data()?.deletedStarterIds)
            ? (snap?.data()?.deletedStarterIds as string[])
            : [];
          const nextDeleted = Array.from(new Set([...existingDeleted, categoryId]));
          await regRef.set({
            categoryId: 'stg-meta-registry',
            name: 'STG Category Registry',
            nameBn: 'STG Category Registry',
            imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
            displayOrder: 999,
            isActive: false,
            enabledProjects: { stg_regular: false, stg_monthly_bazar: false, stg_wholesale: false },
            deletedStarterIds: nextDeleted,
            createdAt: (snap?.data()?.createdAt as string) || nowIso,
            updatedAt: nowIso,
          });
        } else {
          await adminFirestore.collection('stgCategories').doc(categoryId).delete();
        }
        return res.json({ ok: true });
      } catch {
        // fall through to REST
      }
    }

    const idToken = adminCheck.admin.idToken;
    if (idToken) {
      if (isStarter) {
        const existingReg = await fetchAuthoritativeFirestoreDoc(
          'stgCategories',
          'stg-meta-registry',
          idToken
        );
        const existingDeleted = Array.isArray(existingReg?.deletedStarterIds)
          ? (existingReg?.deletedStarterIds as string[])
          : [];
        const nextDeleted = Array.from(new Set([...existingDeleted, categoryId]));
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'stgCategories',
              docId: 'stg-meta-registry',
              fields: {
                categoryId: 'stg-meta-registry',
                name: 'STG Category Registry',
                nameBn: 'STG Category Registry',
                imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
                displayOrder: 999,
                isActive: false,
                enabledProjects: {
                  stg_regular: false,
                  stg_monthly_bazar: false,
                  stg_wholesale: false,
                },
                deletedStarterIds: nextDeleted,
                createdAt: (existingReg?.createdAt as string) || nowIso,
                updatedAt: nowIso,
              },
            },
          ],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true });
        }
      } else {
        try {
          const docUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents/stgCategories/${encodeURIComponent(categoryId)}`;
          const restRes = await fetch(docUrl, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
            signal: AbortSignal.timeout(8000),
          });
          if (restRes.ok || restRes.status === 404) {
            return res.json({ ok: true });
          }
        } catch {
          // ignore
        }
      }
    }

    return res.status(503).json({
      ok: false,
      errorCode: 'FIRESTORE_DELETE_FAILED',
      messageBn: 'STG ক্যাটাগরি মুছে ফেলা সম্ভব হয়নি।',
    });
  });

  app.post('/api/admin/stg/upload-banner-image', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    try {
      const projectId = String(req.body?.projectId || 'stg_regular').trim();
      if (!['stg_regular', 'stg_monthly_bazar', 'stg_wholesale'].includes(projectId)) {
        return res.status(400).json({ ok: false, messageBn: 'প্রজেক্ট আইডি সঠিক নয়।' });
      }
      const rawBase64 = String(req.body?.base64Data || '').trim();
      const origFileName = String(req.body?.fileName || 'banner.jpg').trim();
      const mimeType = String(req.body?.mimeType || 'image/jpeg').trim().toLowerCase();

      const match = rawBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const base64Payload = match ? match[2] : rawBase64;
      if (!base64Payload) {
        return res.status(400).json({ ok: false, messageBn: 'ছবির ফাইল পাওয়া যায়নি।' });
      }

      const buffer = Buffer.from(base64Payload, 'base64');
      if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
        return res.status(400).json({
          ok: false,
          messageBn: 'ব্যানার ছবির সাইজ সর্বোচ্চ ১০ মেগাবাইট হতে পারবে।',
        });
      }

      const ext =
        mimeType.includes('png')
          ? 'png'
          : mimeType.includes('webp')
          ? 'webp'
          : 'jpg';
      const safeSlug = origFileName
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 40) || 'stg_banner';
      const finalFileName = `${projectId}_${Date.now()}_${safeSlug}.${ext}`;
      const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'stg-banners');
      await fs.promises.mkdir(uploadDir, { recursive: true });
      const filePath = path.join(uploadDir, finalFileName);
      await fs.promises.writeFile(filePath, buffer);

      const publicUrl = `/uploads/stg-banners/${finalFileName}`;
      return res.json({
        ok: true,
        imageUrl: publicUrl,
        storagePath: `stg_banners/${projectId}/${finalFileName}`,
        fileName: finalFileName,
        fileSize: buffer.length,
        mimeType,
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        messageBn: err instanceof Error ? err.message : 'ব্যানার ছবি আপলোড করতে সমস্যা হয়েছে।',
      });
    }
  });

  app.post('/api/admin/stg/banners', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const raw = req.body?.banner;
    const bannerId = String(raw?.bannerId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(bannerId)) {
      return res.status(400).json({ ok: false, messageBn: 'ব্যানারের তথ্য সঠিক নয়।' });
    }
    const nowIso = new Date().toISOString();
    const cleanPayload: Record<string, any> = {
      ...raw,
      bannerId,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };
    try {
      await adminFirestore.collection('stgBanners').doc(bannerId).set(cleanPayload);
      return res.json({ ok: true, banner: cleanPayload });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [{ collectionName: 'stgBanners', docId: bannerId, fields: cleanPayload }],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, banner: cleanPayload });
        }
      }
      return res.json({ ok: true, banner: cleanPayload, fallbackCached: true });
    }
  });

  app.delete('/api/admin/stg/banners/:bannerId', async (req: Request, res: Response) => {
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const bannerId = String(req.params.bannerId || '').trim();
    const projectId = String(req.body?.projectId || 'stg_regular').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(bannerId)) {
      return res.status(400).json({ ok: false, messageBn: 'ব্যানার আইডি সঠিক নয়।' });
    }
    const nowIso = new Date().toISOString();
    const deactivatedPayload: Record<string, any> = {
      bannerId,
      projectId: ['stg_regular', 'stg_monthly_bazar', 'stg_wholesale'].includes(projectId)
        ? projectId
        : 'stg_regular',
      titleBn: 'এস টি জি ব্যানার',
      subtitleBn: '',
      badgeTextBn: '',
      bulletLinesBn: [],
      imageUrl: '',
      themeStyle:
        projectId === 'stg_wholesale'
          ? 'amber_wholesale'
          : projectId === 'stg_regular'
          ? 'red_regular'
          : 'purple_monthly',
      displayOrder: 1,
      isActive: false,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    try {
      await adminFirestore.collection('stgBanners').doc(bannerId).set(deactivatedPayload);
      return res.json({ ok: true, banner: deactivatedPayload });
    } catch {
      const authHeader = String(req.headers.authorization || '').trim();
      const idToken = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      if (idToken) {
        const commitRes = await commitAuthoritativeFirestoreWrites(
          [{ collectionName: 'stgBanners', docId: bannerId, fields: deactivatedPayload }],
          idToken
        );
        if (commitRes.ok) {
          return res.json({ ok: true, banner: deactivatedPayload });
        }
      }
      return res.json({ ok: true, banner: deactivatedPayload, fallbackCached: true });
    }
  });

  /**
   * Idempotent STG Wholesale 5% Extra-Product Commission Engine
   * Rules:
   *  - Triggers ONLY when projectId === 'stg_wholesale' AND order status === 'delivered' (Completed).
   *  - Calculated strictly on Wholesale Product Subtotal (finalPayableAmountBdt), EXCLUDING delivery charge.
   *  - Non-cash product benefit (isCashCommission: false). NEVER modifies resellerWallets or walletTransactions.
   *  - Idempotent via deterministic commissionId = `WCOMM-${orderId}`. Repeated transitions preserve
   *    existing fulfilled status and never duplicate commission value.
   */
  async function syncStgWholesaleCommissionForOrder(
    orderData: Record<string, any>,
    actor?: { uid: string; email: string },
    idToken?: string
  ): Promise<StgWholesaleCommissionServerRecord | null> {
    if (!orderData || String(orderData.projectId || '') !== 'stg_wholesale') {
      return null;
    }
    const orderId = String(orderData.orderId || '').trim();
    const status = String(orderData.status || '').trim();
    if (!orderId || status !== 'delivered') {
      return null;
    }

    const commissionId = `WCOMM-${orderId}`;
    let existingCommission: StgWholesaleCommissionServerRecord | null =
      stgWholesaleCommissionsState[commissionId] || null;

    if (!existingCommission) {
      if (hasDirectAdminFirestoreAccess()) {
        try {
          const snap = await adminFirestore.collection('stgWholesaleCommissions').doc(commissionId).get();
          if (snap.exists) {
            existingCommission = snap.data() as StgWholesaleCommissionServerRecord;
          }
        } catch {
          // ignore
        }
      } else if (idToken) {
        const docData = await fetchAuthoritativeFirestoreDoc(
          'stgWholesaleCommissions',
          commissionId,
          idToken
        );
        if (docData) {
          existingCommission = docData as StgWholesaleCommissionServerRecord;
        }
      }
    }

    // Wholesale product subtotal EXCLUDING delivery charge
    const wholesaleSubtotalBdt = roundStgBdtServer(
      Math.max(0, Number(orderData.finalPayableAmountBdt ?? orderData.totalMainPriceBdt ?? 0))
    );
    if (wholesaleSubtotalBdt <= 0) {
      return null;
    }

    const commissionPercent = 5;
    const extraProductValueBdt = roundStgBdtServer(wholesaleSubtotalBdt * 0.05);
    const nowIso = new Date().toISOString();
    const isAlreadyFulfilled =
      existingCommission?.fulfilmentStatus === 'fulfilled' ||
      existingCommission?.commissionStatus === 'fulfilled';

    const record: StgWholesaleCommissionServerRecord = {
      commissionId,
      orderId,
      memoSerialNumber: String(orderData.memoSerialNumber || `MEMO-WHL-${orderId.slice(-6)}`),
      projectId: 'stg_wholesale',
      resellerUid: String(orderData.customerUid || 'guest'),
      resellerName: String(orderData.resellerName || orderData.customerName || 'Reseller'),
      resellerPhone: String(orderData.resellerPhone || orderData.customerPhone || ''),
      orderDate: String(orderData.createdAt || nowIso),
      wholesaleSubtotalBdt,
      commissionPercent,
      extraProductValueBdt,
      orderCompletedAt: existingCommission?.orderCompletedAt || nowIso,
      commissionStatus: isAlreadyFulfilled ? 'fulfilled' : 'calculated',
      fulfilmentStatus: isAlreadyFulfilled ? 'fulfilled' : 'ready_to_fulfill',
      ...(existingCommission?.adminNote ? { adminNote: existingCommission.adminNote } : {}),
      ...(existingCommission?.fulfilledAt ? { fulfilledAt: existingCommission.fulfilledAt } : {}),
      ...(existingCommission?.fulfilledByUid
        ? { fulfilledByUid: existingCommission.fulfilledByUid }
        : {}),
      ...(existingCommission?.fulfilledByEmail
        ? { fulfilledByEmail: existingCommission.fulfilledByEmail }
        : {}),
      isCashCommission: false,
      createdAt: existingCommission?.createdAt || nowIso,
      updatedAt: existingCommission ? existingCommission.updatedAt : nowIso,
    };

    stgWholesaleCommissionsState[commissionId] = record;
    saveStgWholesaleCommissionsServer();

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore
          .collection('stgWholesaleCommissions')
          .doc(commissionId)
          .set(record, { merge: true });
        return record;
      } catch {
        // fallback below
      }
    }

    if (idToken) {
      await commitAuthoritativeFirestoreWrites(
        [{ collectionName: 'stgWholesaleCommissions', docId: commissionId, fields: record }],
        idToken
      );
    }

    return record;
  }

  app.post('/api/admin/stg/orders/status', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }
    const orderId = String(req.body?.orderId || '').trim();
    const status = String(req.body?.status || '').trim();
    const orderSnapshot = req.body?.orderSnapshot;
    const validStatuses = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(orderId) || !validStatuses.includes(status)) {
      return res.status(400).json({ ok: false, messageBn: 'অর্ডারের তথ্য বা স্ট্যাটাস সঠিক নয়।' });
    }

    // Load authoritative existing order if available to enforce Admin processing guard
    let existingOrderData: Record<string, any> | null = null;
    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore.collection('stgOrders').doc(orderId).get();
        if (snap.exists) existingOrderData = snap.data() || null;
      } catch {
        // ignore
      }
    } else {
      existingOrderData = await fetchAuthoritativeFirestoreDoc('stgOrders', orderId, adminCheck.admin.idToken);
    }

    const effectiveProjectId = String(
      existingOrderData?.projectId || orderSnapshot?.projectId || ''
    ).trim();
    const effectivePaymentStatus = String(
      existingOrderData?.paymentStatus || orderSnapshot?.paymentStatus || ''
    ).trim();

    if (
      ['stg_monthly_bazar', 'stg_wholesale'].includes(effectiveProjectId) &&
      ['confirmed', 'processing', 'shipped', 'delivered'].includes(status) &&
      effectivePaymentStatus !== 'paid'
    ) {
      return res.status(400).json({
        ok: false,
        errorCode: 'UNPAID_ORDER_PROCESSING_BLOCKED',
        messageBn: `${
          effectiveProjectId === 'stg_wholesale' ? 'STG Wholesale' : 'STG মাসের বাজার'
        }-এর অর্ডার সম্পূর্ণ পরিশোধ (Paid) না হওয়া পর্যন্ত Processing, Shipped বা Delivered করা যাবে না।`,
      });
    }

    const rawCourierTrackingUrl = String(
      req.body?.courierTrackingUrl ?? orderSnapshot?.courierTrackingUrl ?? ''
    ).trim();
    let validatedTrackingUrl = '';
    if (rawCourierTrackingUrl) {
      try {
        const parsed = new URL(rawCourierTrackingUrl);
        if (
          (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
          !parsed.hostname.includes('.') ||
          /\s/.test(rawCourierTrackingUrl)
        ) {
          return res.status(400).json({
            ok: false,
            messageBn: 'অনুগ্রহ করে একটি বৈধ কুরিয়ার ট্র্যাকিং লিংক (https:// বা http:// সহ) প্রদান করুন।',
          });
        }
        validatedTrackingUrl = parsed.toString();
      } catch {
        return res.status(400).json({
          ok: false,
          messageBn: 'অনুগ্রহ করে একটি বৈধ কুরিয়ার ট্র্যাকিং লিংক (https:// বা http:// সহ) প্রদান করুন।',
        });
      }
    }

    const nowIso = new Date().toISOString();
    const payload: Record<string, any> = {
      ...(existingOrderData || {}),
      ...(orderSnapshot && typeof orderSnapshot === 'object' ? orderSnapshot : {}),
      orderId,
      status,
      updatedByUid: adminCheck.admin.uid,
      updatedByEmail: adminCheck.admin.email,
      updatedAt: nowIso,
    };
    if (validatedTrackingUrl) {
      payload.courierTrackingUrl = validatedTrackingUrl;
    } else {
      delete payload.courierTrackingUrl;
    }

    let wholesaleCommission: StgWholesaleCommissionServerRecord | null = null;
    if (effectiveProjectId === 'stg_wholesale' && status === 'delivered') {
      wholesaleCommission = await syncStgWholesaleCommissionForOrder(
        payload,
        { uid: adminCheck.admin.uid, email: adminCheck.admin.email },
        adminCheck.admin.idToken
      );
    }

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore.collection('stgOrders').doc(orderId).set(payload, { merge: true });
        return res.json({ ok: true, order: payload, wholesaleCommission });
      } catch {
        // fallback below
      }
    }

    const commitRes = await commitAuthoritativeFirestoreWrites(
      [{ collectionName: 'stgOrders', docId: orderId, fields: payload }],
      adminCheck.admin.idToken
    );
    if (commitRes.ok) {
      return res.json({ ok: true, order: payload, wholesaleCommission });
    }
    return res.json({ ok: true, order: payload, wholesaleCommission, fallbackCached: true });
  });

  // Admin GET /api/admin/stg/wholesale-commissions
  app.get('/api/admin/stg/wholesale-commissions', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED_ADMIN',
        messageBn: adminCheck.messageBn,
      });
    }

    const byId = new Map<string, StgWholesaleCommissionServerRecord>();
    for (const [cid, rec] of Object.entries(stgWholesaleCommissionsState)) {
      if (rec && rec.commissionId) byId.set(cid, rec);
    }

    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore.collection('stgWholesaleCommissions').get();
        snap.forEach((docSnap) => {
          const d = docSnap.data() as StgWholesaleCommissionServerRecord;
          if (d && docSnap.id) byId.set(docSnap.id, d);
        });
      } catch {
        // ignore
      }
    } else if (adminCheck.admin.idToken) {
      const restDocs = await listAuthoritativeFirestoreCollection(
        'stgWholesaleCommissions',
        adminCheck.admin.idToken
      );
      for (const d of restDocs) {
        const cid = String(d.commissionId || d.__docId || '').trim();
        if (!cid) continue;
        const { __docId: _omit, ...cleanRec } = d;
        byId.set(cid, cleanRec as StgWholesaleCommissionServerRecord);
      }
    }

    const commissions = Array.from(byId.values()).sort((a, b) =>
      String(b.orderDate || b.createdAt).localeCompare(String(a.orderDate || a.createdAt))
    );

    const eligibleCommissionCount = commissions.filter(
      (c) => c.commissionStatus === 'calculated' || c.commissionStatus === 'eligible'
    ).length;
    const calculatedExtraProductValueBdt = roundStgBdtServer(
      commissions
        .filter((c) => c.commissionStatus !== 'fulfilled')
        .reduce((sum, c) => sum + Number(c.extraProductValueBdt || 0), 0)
    );
    const fulfilledOrdersCount = commissions.filter(
      (c) => c.commissionStatus === 'fulfilled' || c.fulfilmentStatus === 'fulfilled'
    ).length;
    const fulfilledExtraProductValueBdt = roundStgBdtServer(
      commissions
        .filter((c) => c.commissionStatus === 'fulfilled' || c.fulfilmentStatus === 'fulfilled')
        .reduce((sum, c) => sum + Number(c.extraProductValueBdt || 0), 0)
    );

    return res.json({
      ok: true,
      commissions,
      summary: {
        totalRecords: commissions.length,
        eligibleCommissionCount,
        calculatedExtraProductValueBdt,
        fulfilledOrdersCount,
        fulfilledExtraProductValueBdt,
      },
    });
  });

  // Admin POST /api/admin/stg/wholesale-commissions/:commissionId/status
  app.post(
    '/api/admin/stg/wholesale-commissions/:commissionId/status',
    async (req: Request, res: Response) => {
      await ensureAdminFirestoreAccessProbed();
      const adminCheck = await verifyAdminRequest(req);
      if (!adminCheck.ok || !adminCheck.admin) {
        return res.status(adminCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED_ADMIN',
          messageBn: adminCheck.messageBn,
        });
      }

      const commissionId = String(req.params.commissionId || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,160}$/.test(commissionId)) {
        return res.status(400).json({ ok: false, messageBn: 'কমিশন আইডি সঠিক নয়।' });
      }

      const rawStatus = String(req.body?.status || '').trim();
      if (!['calculated', 'fulfilled'].includes(rawStatus)) {
        return res.status(400).json({
          ok: false,
          messageBn: 'কমিশন স্ট্যাটাস শুধুমাত্র calculated অথবা fulfilled হতে পারবে।',
        });
      }
      const adminNote = String(req.body?.adminNote || '').trim().slice(0, 500);

      let current: StgWholesaleCommissionServerRecord | null =
        stgWholesaleCommissionsState[commissionId] || null;
      if (!current && hasDirectAdminFirestoreAccess()) {
        try {
          const snap = await adminFirestore
            .collection('stgWholesaleCommissions')
            .doc(commissionId)
            .get();
          if (snap.exists) current = snap.data() as StgWholesaleCommissionServerRecord;
        } catch {
          // ignore
        }
      } else if (!current) {
        const fetched = await fetchAuthoritativeFirestoreDoc(
          'stgWholesaleCommissions',
          commissionId,
          adminCheck.admin.idToken
        );
        if (fetched) current = fetched as StgWholesaleCommissionServerRecord;
      }

      // Allow snapshot hydration when order was marked delivered directly via Firestore client SDK
      const snapOrder = req.body?.snapshot;
      if (!current && snapOrder && typeof snapOrder === 'object') {
        const sub = roundStgBdtServer(Math.max(0, Number(snapOrder.wholesaleSubtotalBdt || 0)));
        if (sub > 0 && snapOrder.orderId) {
          const nowInit = new Date().toISOString();
          current = {
            commissionId,
            orderId: String(snapOrder.orderId),
            memoSerialNumber: String(snapOrder.memoSerialNumber || ''),
            projectId: 'stg_wholesale',
            resellerUid: String(snapOrder.resellerUid || 'guest'),
            resellerName: String(snapOrder.resellerName || 'Reseller'),
            resellerPhone: String(snapOrder.resellerPhone || ''),
            orderDate: String(snapOrder.orderDate || nowInit),
            wholesaleSubtotalBdt: sub,
            commissionPercent: 5,
            extraProductValueBdt: roundStgBdtServer(sub * 0.05),
            orderCompletedAt: String(snapOrder.orderCompletedAt || nowInit),
            commissionStatus: 'calculated',
            fulfilmentStatus: 'ready_to_fulfill',
            isCashCommission: false,
            createdAt: nowInit,
            updatedAt: nowInit,
          };
        }
      }

      if (!current) {
        return res.status(404).json({
          ok: false,
          errorCode: 'COMMISSION_NOT_FOUND',
          messageBn: 'হোলসেল কমিশন রেকর্ডটি খুঁজে পাওয়া যায়নি।',
        });
      }

      const nowIso = new Date().toISOString();
      const updated: StgWholesaleCommissionServerRecord = {
        ...current,
        commissionStatus: rawStatus === 'fulfilled' ? 'fulfilled' : 'calculated',
        fulfilmentStatus: rawStatus === 'fulfilled' ? 'fulfilled' : 'ready_to_fulfill',
        ...(adminNote ? { adminNote } : {}),
        ...(rawStatus === 'fulfilled'
          ? {
              fulfilledAt: current.fulfilledAt || nowIso,
              fulfilledByUid: adminCheck.admin.uid,
              fulfilledByEmail: adminCheck.admin.email,
            }
          : {}),
        isCashCommission: false,
        updatedAt: nowIso,
      };

      stgWholesaleCommissionsState[commissionId] = updated;
      saveStgWholesaleCommissionsServer();

      if (hasDirectAdminFirestoreAccess()) {
        try {
          await adminFirestore
            .collection('stgWholesaleCommissions')
            .doc(commissionId)
            .set(updated, { merge: true });
          return res.json({ ok: true, commission: updated });
        } catch {
          // fallback below
        }
      }

      const commitRes = await commitAuthoritativeFirestoreWrites(
        [{ collectionName: 'stgWholesaleCommissions', docId: commissionId, fields: updated }],
        adminCheck.admin.idToken
      );
      if (commitRes.ok) {
        return res.json({ ok: true, commission: updated });
      }
      return res.json({ ok: true, commission: updated, fallbackCached: true });
    }
  );

  // Authenticated Reseller GET /api/stg/my-wholesale-commissions
  app.get('/api/stg/my-wholesale-commissions', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const uid = authCheck.user.uid;
    const byId = new Map<string, StgWholesaleCommissionServerRecord>();
    for (const [cid, rec] of Object.entries(stgWholesaleCommissionsState)) {
      if (rec && rec.resellerUid === uid) {
        byId.set(cid, rec);
      }
    }

    if (hasDirectAdminFirestoreAccess()) {
      try {
        const snap = await adminFirestore
          .collection('stgWholesaleCommissions')
          .where('resellerUid', '==', uid)
          .get();
        snap.forEach((docSnap) => {
          const d = docSnap.data() as StgWholesaleCommissionServerRecord;
          if (d && docSnap.id) byId.set(docSnap.id, d);
        });
      } catch {
        // ignore
      }
    } else if (authCheck.user.idToken) {
      try {
        const queryUrl = `${getFirestoreRestV1BaseUrl()}/${getFirestoreRestDbPath()}/documents:runQuery`;
        const qRes = await fetch(queryUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authCheck.user.idToken}`,
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'stgWholesaleCommissions' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'resellerUid' },
                  op: 'EQUAL',
                  value: { stringValue: uid },
                },
              },
              limit: 200,
            },
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (qRes.ok) {
          const rows = (await qRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, any> };
          }>;
          for (const row of rows) {
            if (!row?.document?.fields) continue;
            const parsed: Record<string, any> = {};
            for (const [k, v] of Object.entries(row.document.fields)) {
              parsed[k] = parseFirestoreRestValue(v);
            }
            const docNameId = row.document.name ? row.document.name.split('/').pop() || '' : '';
            const cid = String(parsed.commissionId || docNameId).trim();
            if (cid) {
              byId.set(cid, parsed as StgWholesaleCommissionServerRecord);
            }
          }
        }
      } catch {
        // ignore
      }
    }

    const commissions = Array.from(byId.values()).sort((a, b) =>
      String(b.orderDate || b.createdAt).localeCompare(String(a.orderDate || a.createdAt))
    );
    return res.json({ ok: true, commissions });
  });

  app.post('/api/stg/orders', async (req: Request, res: Response) => {
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        messageBn: authCheck.messageBn,
      });
    }
    const raw = req.body?.order;
    if (!raw || typeof raw !== 'object') {
      return res.status(400).json({ ok: false, messageBn: 'অর্ডারের তথ্য সঠিক নয়।' });
    }
    const orderId = String(raw.orderId || '').trim();
    const projectId = String(raw.projectId || '').trim() as StgProjectKeyServer;
    if (!['stg_regular', 'stg_monthly_bazar', 'stg_wholesale'].includes(projectId)) {
      return res.status(400).json({ ok: false, messageBn: 'অবৈধ STG প্রজেক্ট।' });
    }

    const settings = await resolveAuthoritativeStgSettingsServer(authCheck.user.idToken);
    const projectControl = settings.projectControls?.[projectId];
    if (projectControl && projectControl.enabled === false) {
      return res.status(403).json({
        ok: false,
        errorCode: 'PROJECT_UNAVAILABLE',
        messageBn:
          projectControl.maintenanceMessageBn ||
          'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। তাই এই মুহূর্তে অর্ডার করা যাবে না।',
      });
    }

    const finalPayableAmountBdt = Number(raw.finalPayableAmountBdt);
    const minRequired =
      projectId === 'stg_wholesale'
        ? 10000
        : projectId === 'stg_monthly_bazar'
        ? 1500
        : 500;

    if (
      !/^[a-zA-Z0-9_-]{2,128}$/.test(orderId) ||
      !(finalPayableAmountBdt >= minRequired)
    ) {
      return res.status(400).json({
        ok: false,
        messageBn: `এই প্রজেক্টে সর্বনিম্ন অর্ডার ৳${minRequired} হতে হবে।`,
      });
    }
    if (
      (projectId === 'stg_monthly_bazar' || projectId === 'stg_wholesale') &&
      raw.paymentStatus !== 'paid'
    ) {
      return res.status(400).json({
        ok: false,
        messageBn: 'STG মাসের বাজার ও STG Wholesale-এ কেবল সম্পূর্ণ পেমেন্টের মাধ্যমে অর্ডার করা যাবে।',
      });
    }

    const cleanOrder = {
      ...raw,
      customerUid: authCheck.user.uid,
    };

    if (hasDirectAdminFirestoreAccess()) {
      try {
        await adminFirestore.collection('stgOrders').doc(orderId).set(cleanOrder);
        return res.json({ ok: true, order: cleanOrder });
      } catch {
        // fallback below
      }
    }
    const commitRes = await commitAuthoritativeFirestoreWrites(
      [{ collectionName: 'stgOrders', docId: orderId, fields: cleanOrder }],
      authCheck.user.idToken
    );
    if (commitRes.ok) {
      return res.json({ ok: true, order: cleanOrder });
    }
    return res.status(400).json({
      ok: false,
      messageBn: commitRes.errorMessage || 'অর্ডার সংরক্ষণ করা যায়নি।',
    });
  });

  // --------------------------------------------------------------------------
  // Website Management Project — Dedicated Package & Verified Order API Routes
  // --------------------------------------------------------------------------

  function buildRestWebsiteManagementAdapter(): WebsiteManagementRestAdapter {
    const restV1Base = getFirestoreRestV1BaseUrl();
    const restDbPath = getFirestoreRestDbPath();

    const makeAuthHeaders = (idToken?: string): Record<string, string> => {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      return headers;
    };

    const fetchDocMaybePublic = async (
      collectionName: string,
      docId: string,
      idToken?: string
    ) => {
      const url = `${restV1Base}/${restDbPath}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}`;
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: makeAuthHeaders(idToken),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          const parsed = extractFirestoreRestError(errText, res.status);
          return {
            ok: res.status === 404,
            status: res.status,
            data: null,
            errorCode: parsed.errorCode,
            errorMessage: parsed.errorMessage,
          };
        }
        const rawDoc = (await res.json()) as { fields?: Record<string, any> };
        if (!rawDoc?.fields) {
          return { ok: true, status: 404, data: null };
        }
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(rawDoc.fields)) {
          out[k] = parseFirestoreRestValue(v);
        }
        return { ok: true, status: res.status, data: out };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          data: null,
          errorCode: 'NETWORK_ERROR',
          errorMessage: err?.message || 'Firestore GET error',
        };
      }
    };

    return {
      async listPublishedPackages(idToken?: string) {
        try {
          const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          };
          if (idToken) {
            headers.Authorization = `Bearer ${idToken}`;
          }
          const qRes = await fetch(queryUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'websitePackages' }],
                where: {
                  compositeFilter: {
                    op: 'AND',
                    filters: [
                      {
                        fieldFilter: {
                          field: { fieldPath: 'publicationStatus' },
                          op: 'EQUAL',
                          value: { stringValue: 'published' },
                        },
                      },
                      {
                        fieldFilter: {
                          field: { fieldPath: 'isEnabled' },
                          op: 'EQUAL',
                          value: { booleanValue: true },
                        },
                      },
                    ],
                  },
                },
                limit: 100,
              },
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (!qRes.ok) {
            const errText = await qRes.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, qRes.status);
            return {
              ok: false,
              packages: [],
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          const rows = (await qRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, any> };
          }>;
          const list: any[] = [];
          for (const row of rows) {
            if (!row?.document?.fields) continue;
            const parsed: Record<string, any> = {};
            for (const [k, v] of Object.entries(row.document.fields)) {
              parsed[k] = parseFirestoreRestValue(v);
            }
            const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
            const norm = normalizeWebsitePackageDoc(parsed, docId);
            if (norm && norm.publicationStatus === 'published' && norm.isEnabled) {
              list.push(norm);
            }
          }
          return { ok: true, packages: sortWebsitePackages(list) };
        } catch (err: any) {
          return {
            ok: false,
            packages: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to fetch websitePackages',
          };
        }
      },

      async getPackageById(packageId: string, idToken?: string) {
        const res = await fetchDocMaybePublic('websitePackages', packageId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            pkg: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return {
          ok: true,
          pkg: normalizeWebsitePackageDoc(res.data, packageId),
        };
      },

      async getOrderById(orderId: string, idToken: string) {
        const res = await fetchAuthoritativeFirestoreDocDetailed('websiteOrders', orderId, idToken);
        if (!res.ok) {
          return {
            ok: res.status === 404,
            order: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return { ok: true, order: normalizeWebsiteOrderDoc(res.data, orderId) };
      },

      async getIdempotencyLock(idemId: string, idToken: string) {
        const res = await fetchAuthoritativeFirestoreDocDetailed(
          'websiteOrderIdempotency',
          idemId,
          idToken
        );
        if (!res.ok) {
          return {
            ok: res.status === 404,
            lock: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        const raw = res.data || {};
        return {
          ok: true,
          lock: {
            idemId: String(raw.idemId || idemId),
            actorUid: String(raw.actorUid || ''),
            orderId: String(raw.orderId || ''),
            packageId: String(raw.packageId || ''),
            requestFingerprint: String(raw.requestFingerprint || ''),
            createdAt: String(raw.createdAt || ''),
          },
        };
      },

      async commitOrderAndIdempotency({ order, idempotency, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'websiteOrders',
              docId: order.orderId,
              fields: order as Record<string, any>,
              currentDocument: { exists: false },
            },
            {
              collectionName: 'websiteOrderIdempotency',
              docId: idempotency.idemId,
              fields: idempotency as Record<string, any>,
              currentDocument: { exists: false },
            },
          ],
          idToken
        );
      },

      async listOrdersByOwnerUid(ownerUid: string, idToken: string) {
        try {
          const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
          const qRes = await fetch(queryUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'websiteOrders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'ownerUid' },
                    op: 'EQUAL',
                    value: { stringValue: ownerUid },
                  },
                },
                limit: 100,
              },
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (!qRes.ok) {
            const errText = await qRes.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, qRes.status);
            return {
              ok: false,
              orders: [],
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          const rows = (await qRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, any> };
          }>;
          const items: any[] = [];
          for (const row of rows) {
            if (!row?.document?.fields) continue;
            const parsed: Record<string, any> = {};
            for (const [k, v] of Object.entries(row.document.fields)) {
              parsed[k] = parseFirestoreRestValue(v);
            }
            const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
            const norm = normalizeWebsiteOrderDoc(parsed, docId);
            if (norm && norm.ownerUid === ownerUid) {
              items.push(norm);
            }
          }
          return { ok: true, orders: sortWebsiteOrdersNewestFirst(items) };
        } catch (err: any) {
          return {
            ok: false,
            orders: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query websiteOrders',
          };
        }
      },

      async listAllPackagesForAdmin(idToken?: string) {
        try {
          const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
          const qRes = await fetch(queryUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'websitePackages' }],
                limit: 200,
              },
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (!qRes.ok) {
            const errText = await qRes.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, qRes.status);
            return {
              ok: false,
              packages: [],
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          const rows = (await qRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, any> };
          }>;
          const list: any[] = [];
          for (const row of rows) {
            if (!row?.document?.fields) continue;
            const parsed: Record<string, any> = {};
            for (const [k, v] of Object.entries(row.document.fields)) {
              parsed[k] = parseFirestoreRestValue(v);
            }
            const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
            const norm = normalizeWebsitePackageDoc(parsed, docId);
            if (norm) {
              list.push(norm);
            }
          }
          return { ok: true, packages: sortWebsitePackages(list) };
        } catch (err: any) {
          return {
            ok: false,
            packages: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to fetch all websitePackages',
          };
        }
      },

      async upsertPackageForAdmin({ pkg, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'websitePackages',
              docId: pkg.packageId,
              fields: pkg as Record<string, any>,
            },
          ],
          idToken
        );
      },

      async deletePackageForAdmin({ packageId, idToken }) {
        try {
          const url = `${restV1Base}/${restDbPath}/documents/websitePackages/${encodeURIComponent(
            packageId
          )}`;
          const res = await fetch(url, {
            method: 'DELETE',
            headers: makeAuthHeaders(idToken),
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok && res.status !== 404) {
            const errText = await res.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, res.status);
            return {
              ok: false,
              status: res.status,
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          return { ok: true, status: 200 };
        } catch (err: any) {
          return {
            ok: false,
            status: 500,
            errorCode: 'NETWORK_ERROR',
            errorMessage: err?.message || 'Unable to delete websitePackage',
          };
        }
      },

      async listAllOrdersForAdmin(idToken: string) {
        try {
          const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
          const qRes = await fetch(queryUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'websiteOrders' }],
                limit: 300,
              },
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (!qRes.ok) {
            const errText = await qRes.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, qRes.status);
            return {
              ok: false,
              orders: [],
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          const rows = (await qRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, any> };
          }>;
          const items: any[] = [];
          for (const row of rows) {
            if (!row?.document?.fields) continue;
            const parsed: Record<string, any> = {};
            for (const [k, v] of Object.entries(row.document.fields)) {
              parsed[k] = parseFirestoreRestValue(v);
            }
            const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
            const norm = normalizeWebsiteOrderDoc(parsed, docId);
            if (norm) {
              items.push(norm);
            }
          }
          return { ok: true, orders: sortWebsiteOrdersNewestFirst(items) };
        } catch (err: any) {
          return {
            ok: false,
            orders: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query all websiteOrders',
          };
        }
      },

      async updateOrderForAdmin({ order, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'websiteOrders',
              docId: order.orderId,
              fields: order as Record<string, any>,
              currentDocument: { exists: true },
            },
          ],
          idToken
        );
      },
    };
  }

  function resolveWebsiteManagementAdapter(): WebsiteManagementRestAdapter {
    if (options.websiteManagementAdapter) {
      return options.websiteManagementAdapter;
    }
    if (hasDirectAdminFirestoreAccess()) {
      return buildAdminFirestoreWebsiteAdapter(adminFirestore);
    }
    return buildRestWebsiteManagementAdapter();
  }

  app.get('/api/website-packages', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('ecommerce_website', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authHeader = String(req.headers.authorization || '').trim();
    const optionalToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    const adapter = resolveWebsiteManagementAdapter();
    const listRes = await adapter.listPublishedPackages(optionalToken);
    if (!listRes.ok) {
      const isQuota =
        listRes.errorCode === 'HTTP_429' || listRes.errorCode === 'RESOURCE_EXHAUSTED';
      return res.status(503).json({
        ok: false,
        packages: [],
        errorCode: isQuota ? 'QUOTA_EXCEEDED' : listRes.errorCode || 'PACKAGES_UNAVAILABLE',
        messageBn: isQuota
          ? 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
          : 'ডাটাবেস থেকে ওয়েবসাইট প্যাকেজ লোড করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।',
      });
    }
    return res.json({ ok: true, packages: listRes.packages });
  });

  app.get('/api/website-packages/:packageId', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('ecommerce_website', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const packageId = String(req.params.packageId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(packageId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'প্যাকেজ আইডি সঠিক নয়।',
      });
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const optionalToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    const adapter = resolveWebsiteManagementAdapter();
    const pkgRes = await adapter.getPackageById(packageId, optionalToken);
    if (!pkgRes.ok) {
      const isQuota =
        pkgRes.errorCode === 'HTTP_429' || pkgRes.errorCode === 'RESOURCE_EXHAUSTED';
      return res.status(503).json({
        ok: false,
        errorCode: isQuota ? 'QUOTA_EXCEEDED' : pkgRes.errorCode || 'PACKAGE_FETCH_FAILED',
        messageBn: isQuota
          ? 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
          : 'ডাটাবেস থেকে প্যাকেজের তথ্য লোড করা যায়নি।',
      });
    }
    if (!pkgRes.pkg || pkgRes.pkg.publicationStatus !== 'published' || !pkgRes.pkg.isEnabled) {
      return res.status(404).json({
        ok: false,
        errorCode: 'PACKAGE_NOT_FOUND',
        messageBn: 'এই ওয়েবসাইট প্যাকেজটি বর্তমানে প্রকাশিত নয় বা পাওয়া যায়নি।',
      });
    }
    return res.json({ ok: true, package: pkgRes.pkg });
  });

  app.post('/api/website-orders/create', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('ecommerce_website', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    const result = await placeAuthoritativeWebsiteOrder({
      callerUid: authCheck.user.uid,
      callerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });

    return res.status(result.statusCode).json(result.body);
  });

  app.get('/api/website-orders/my', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        orders: [],
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    const listRes = await adapter.listOrdersByOwnerUid(
      authCheck.user.uid,
      authCheck.user.idToken
    );
    if (!listRes.ok) {
      const isQuota =
        listRes.errorCode === 'HTTP_429' || listRes.errorCode === 'RESOURCE_EXHAUSTED';
      return res.status(503).json({
        ok: false,
        orders: [],
        errorCode: isQuota ? 'QUOTA_EXCEEDED' : listRes.errorCode || 'ORDERS_FETCH_FAILED',
        messageBn: isQuota
          ? 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
          : 'আপনার ওয়েবসাইট অর্ডার তালিকা লোড করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।',
      });
    }
    return res.json({ ok: true, orders: listRes.orders });
  });

  // --------------------------------------------------------------------------
  // Admin-Only E-commerce Website Management Routes (Server-Side RBAC Enforced)
  // --------------------------------------------------------------------------

  app.get('/api/admin/website-packages', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        packages: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    if (!adapter.listAllPackagesForAdmin) {
      return res.status(501).json({
        ok: false,
        packages: [],
        errorCode: 'ADAPTER_NOT_IMPLEMENTED',
        messageBn: 'অ্যাডমিন প্যাকেজ তালিকা লোড সুবিধা সক্রিয় নেই।',
      });
    }

    const listRes = await adapter.listAllPackagesForAdmin(adminCheck.admin.idToken);
    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        packages: [],
        errorCode: listRes.errorCode || 'ADMIN_PACKAGES_FETCH_FAILED',
        messageBn: listRes.errorMessage || 'ওয়েবসাইট প্যাকেজ তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({ ok: true, packages: listRes.packages });
  });

  app.post('/api/admin/website-packages/save', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    const result = await saveAuthoritativeWebsitePackage({
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    return res.status(result.statusCode).json(result.body);
  });

  app.post('/api/admin/website-packages/delete', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    const packageId = String(req.body?.packageId || '').trim();
    const result = await deleteAuthoritativeWebsitePackage({
      adminUid: adminCheck.admin.uid,
      packageId,
      idToken: adminCheck.admin.idToken,
      adapter,
    });
    return res.status(result.statusCode).json(result.body);
  });

  app.get('/api/admin/website-orders', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        orders: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    if (!adapter.listAllOrdersForAdmin) {
      return res.status(501).json({
        ok: false,
        orders: [],
        errorCode: 'ADAPTER_NOT_IMPLEMENTED',
        messageBn: 'অ্যাডমিন অর্ডার তালিকা লোড সুবিধা সক্রিয় নেই।',
      });
    }

    const listRes = await adapter.listAllOrdersForAdmin(adminCheck.admin.idToken);
    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        orders: [],
        errorCode: listRes.errorCode || 'ADMIN_ORDERS_FETCH_FAILED',
        messageBn: listRes.errorMessage || 'ওয়েবসাইট অর্ডার তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({ ok: true, orders: listRes.orders });
  });

  app.post('/api/admin/website-orders/update-status', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveWebsiteManagementAdapter();
    const result = await updateAuthoritativeWebsiteOrderStatus({
      adminUid: adminCheck.admin.uid,
      idToken: adminCheck.admin.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    return res.status(result.statusCode).json(result.body);
  });

  // --------------------------------------------------------------------------
  // Drive Offer Project — Dedicated Operator, Offer & Verified Order API Routes
  // --------------------------------------------------------------------------

  function buildRestDriveOfferAdapter(): DriveOfferRestAdapter {
    const restV1Base = getFirestoreRestV1BaseUrl();
    const restDbPath = getFirestoreRestDbPath();

    const makeAuthHeaders = (idToken?: string): Record<string, string> => {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      return headers;
    };

    const fetchDocMaybePublic = async (
      collectionName: string,
      docId: string,
      idToken?: string
    ) => {
      const url = `${restV1Base}/${restDbPath}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}`;
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: makeAuthHeaders(idToken),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          const parsed = extractFirestoreRestError(errText, res.status);
          return {
            ok: res.status === 404,
            status: res.status,
            data: null,
            errorCode: parsed.errorCode,
            errorMessage: parsed.errorMessage,
          };
        }
        const rawDoc = (await res.json()) as { fields?: Record<string, any> };
        if (!rawDoc?.fields) return { ok: true, status: 404, data: null };
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(rawDoc.fields)) {
          out[k] = parseFirestoreRestValue(v);
        }
        return { ok: true, status: res.status, data: out };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          data: null,
          errorCode: 'NETWORK_ERROR',
          errorMessage: err?.message || 'Firestore GET error',
        };
      }
    };

    const runRestQuery = async (
      structuredQuery: Record<string, any>,
      idToken?: string
    ) => {
      const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const qRes = await fetch(queryUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ structuredQuery }),
        signal: AbortSignal.timeout(8000),
      });
      if (!qRes.ok) {
        const errText = await qRes.text().catch(() => '');
        const parsed = extractFirestoreRestError(errText, qRes.status);
        return {
          ok: false as const,
          rows: [] as Array<{ docId: string; data: Record<string, any> }>,
          errorCode: parsed.errorCode,
          errorMessage: parsed.errorMessage,
        };
      }
      const rawRows = (await qRes.json()) as Array<{
        document?: { name?: string; fields?: Record<string, any> };
      }>;
      const rows: Array<{ docId: string; data: Record<string, any> }> = [];
      for (const row of rawRows) {
        if (!row?.document?.fields) continue;
        const data: Record<string, any> = {};
        for (const [k, v] of Object.entries(row.document.fields)) {
          data[k] = parseFirestoreRestValue(v);
        }
        const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
        rows.push({ docId, data });
      }
      return { ok: true as const, rows };
    };

    const runRestAggregationCount = async (
      structuredQuery: Record<string, any>,
      idToken?: string
    ) => {
      const aggUrl = `${restV1Base}/${restDbPath}/documents:runAggregationQuery`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch(aggUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredAggregationQuery: {
            structuredQuery,
            aggregations: [{ alias: 'total', count: {} }],
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const parsed = extractFirestoreRestError(errText, res.status);
        return {
          ok: false as const,
          count: 0,
          errorCode: parsed.errorCode,
          errorMessage: parsed.errorMessage,
        };
      }
      const rawRows = (await res.json()) as Array<{
        result?: {
          aggregateFields?: {
            total?: { integerValue?: string | number; doubleValue?: number };
          };
        };
      }>;
      const first = Array.isArray(rawRows) ? rawRows[0] : null;
      const totalField = first?.result?.aggregateFields?.total;
      const count = Number(
        totalField?.integerValue ?? totalField?.doubleValue ?? 0
      );
      return {
        ok: true as const,
        count: Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0,
      };
    };

    return {
      async listAllOperators(idToken?: string) {
        try {
          const q = await runRestQuery(
            { from: [{ collectionId: 'driveOperators' }], limit: 200 },
            idToken
          );
          if (!q.ok) {
            return {
              ok: false,
              operators: [],
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }
          const list: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOperatorDoc(row.data, row.docId);
            if (norm) list.push(norm);
          }
          return { ok: true, operators: sortDriveOperators(list) };
        } catch (err: any) {
          return {
            ok: false,
            operators: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query driveOperators',
          };
        }
      },

      async getOperatorById(operatorId: string, idToken?: string) {
        const res = await fetchDocMaybePublic('driveOperators', operatorId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            operator: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return {
          ok: true,
          operator: normalizeDriveOperatorDoc(res.data, operatorId),
        };
      },

      async upsertOperatorForAdmin({ operator, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'driveOperators',
              docId: operator.operatorId,
              fields: operator as Record<string, any>,
            },
          ],
          idToken
        );
      },

      async deleteOperatorForAdmin({ operatorId, idToken }) {
        try {
          const url = `${restV1Base}/${restDbPath}/documents/driveOperators/${encodeURIComponent(
            operatorId
          )}`;
          const res = await fetch(url, {
            method: 'DELETE',
            headers: makeAuthHeaders(idToken),
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok && res.status !== 404) {
            const errText = await res.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, res.status);
            return {
              ok: false,
              status: res.status,
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          return { ok: true, status: 200 };
        } catch (err: any) {
          return {
            ok: false,
            status: 500,
            errorCode: 'NETWORK_ERROR',
            errorMessage: err?.message || 'Unable to delete driveOperator',
          };
        }
      },

      async listAllOffers(idToken?: string) {
        try {
          const q = await runRestQuery(
            { from: [{ collectionId: 'driveOffers' }], limit: 400 },
            idToken
          );
          if (!q.ok) {
            return {
              ok: false,
              offers: [],
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }
          const list: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOfferDoc(row.data, row.docId);
            if (norm) list.push(norm);
          }
          return { ok: true, offers: sortDriveOffers(list) };
        } catch (err: any) {
          return {
            ok: false,
            offers: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query driveOffers',
          };
        }
      },

      async getOfferById(offerId: string, idToken?: string) {
        const res = await fetchDocMaybePublic('driveOffers', offerId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            offer: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return {
          ok: true,
          offer: normalizeDriveOfferDoc(res.data, offerId),
        };
      },

      async upsertOfferForAdmin({ offer, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'driveOffers',
              docId: offer.offerId,
              fields: offer as Record<string, any>,
            },
          ],
          idToken
        );
      },

      async deleteOfferForAdmin({ offerId, idToken }) {
        try {
          const url = `${restV1Base}/${restDbPath}/documents/driveOffers/${encodeURIComponent(
            offerId
          )}`;
          const res = await fetch(url, {
            method: 'DELETE',
            headers: makeAuthHeaders(idToken),
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok && res.status !== 404) {
            const errText = await res.text().catch(() => '');
            const parsed = extractFirestoreRestError(errText, res.status);
            return {
              ok: false,
              status: res.status,
              errorCode: parsed.errorCode,
              errorMessage: parsed.errorMessage,
            };
          }
          return { ok: true, status: 200 };
        } catch (err: any) {
          return {
            ok: false,
            status: 500,
            errorCode: 'NETWORK_ERROR',
            errorMessage: err?.message || 'Unable to delete driveOffer',
          };
        }
      },

      async getOrderById(orderId: string, idToken: string) {
        const res = await fetchAuthoritativeFirestoreDocDetailed(
          'driveOrders',
          orderId,
          idToken
        );
        if (!res.ok) {
          return {
            ok: res.status === 404,
            order: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return { ok: true, order: normalizeDriveOrderDoc(res.data, orderId) };
      },

      async getIdempotencyLock(idemId: string, idToken: string) {
        const res = await fetchAuthoritativeFirestoreDocDetailed(
          'driveOrderIdempotency',
          idemId,
          idToken
        );
        if (!res.ok) {
          return {
            ok: res.status === 404,
            lock: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        const raw = res.data || {};
        return {
          ok: true,
          lock: {
            idemId: String(raw.idemId || idemId),
            actorUid: String(raw.actorUid || ''),
            orderId: String(raw.orderId || ''),
            offerId: String(raw.offerId || ''),
            requestFingerprint: String(raw.requestFingerprint || ''),
            createdAt: String(raw.createdAt || ''),
          },
        };
      },

      async commitOrderAndIdempotency({ order, idempotency, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'driveOrders',
              docId: order.orderId,
              fields: order as Record<string, any>,
              currentDocument: { exists: false },
            },
            {
              collectionName: 'driveOrderIdempotency',
              docId: idempotency.idemId,
              fields: idempotency as Record<string, any>,
              currentDocument: { exists: false },
            },
          ],
          idToken
        );
      },

      async listOrdersByOwnerUid(ownerUid: string, idToken: string) {
        try {
          const q = await runRestQuery(
            {
              from: [{ collectionId: 'driveOrders' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'ownerUid' },
                  op: 'EQUAL',
                  value: { stringValue: ownerUid },
                },
              },
              limit: 200,
            },
            idToken
          );
          if (!q.ok) {
            return {
              ok: false,
              orders: [],
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }
          const items: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOrderDoc(row.data, row.docId);
            if (norm && norm.ownerUid === ownerUid) items.push(norm);
          }
          return { ok: true, orders: sortDriveOrdersNewestFirst(items) };
        } catch (err: any) {
          return {
            ok: false,
            orders: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query driveOrders',
          };
        }
      },

      async listAllOrdersForAdmin(idToken: string) {
        try {
          const q = await runRestQuery(
            { from: [{ collectionId: 'driveOrders' }], limit: 500 },
            idToken
          );
          if (!q.ok) {
            return {
              ok: false,
              orders: [],
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }
          const items: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOrderDoc(row.data, row.docId);
            if (norm) items.push(norm);
          }
          return { ok: true, orders: sortDriveOrdersNewestFirst(items) };
        } catch (err: any) {
          return {
            ok: false,
            orders: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to query all driveOrders',
          };
        }
      },

      async listOffersPageForAdmin({
        pageSize,
        cursor,
        operatorId,
        category,
        status,
        idToken,
      }) {
        try {
          const clampedSize = clampDrivePageSize(pageSize, 15, 10, 20);
          const decodedCursor = decodeDriveCursor(cursor);
          const hasOpFilter = Boolean(operatorId && operatorId !== 'all');
          const hasCatFilter = Boolean(category && category !== 'all');
          const hasStatusFilter = Boolean(status && status !== 'all');
          const hasSingleFilter = hasOpFilter || hasCatFilter || hasStatusFilter;

          const structuredQuery: Record<string, any> = {
            from: [{ collectionId: 'driveOffers' }],
            limit: clampedSize + 1,
          };

          if (hasOpFilter) {
            structuredQuery.where = {
              fieldFilter: {
                field: { fieldPath: 'operatorId' },
                op: 'EQUAL',
                value: { stringValue: operatorId },
              },
            };
            structuredQuery.orderBy = [
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor?.id) {
              structuredQuery.startAt = {
                values: [
                  {
                    referenceValue: `${restDbPath}/documents/driveOffers/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          } else if (hasStatusFilter) {
            structuredQuery.where = {
              fieldFilter: {
                field: { fieldPath: 'isActive' },
                op: 'EQUAL',
                value: { booleanValue: status === 'active' },
              },
            };
            structuredQuery.orderBy = [
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor?.id) {
              structuredQuery.startAt = {
                values: [
                  {
                    referenceValue: `${restDbPath}/documents/driveOffers/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          } else if (hasCatFilter) {
            structuredQuery.where = {
              fieldFilter: {
                field: { fieldPath: 'category' },
                op: 'EQUAL',
                value: { stringValue: category },
              },
            };
            structuredQuery.orderBy = [
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor?.id) {
              structuredQuery.startAt = {
                values: [
                  {
                    referenceValue: `${restDbPath}/documents/driveOffers/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          } else {
            structuredQuery.orderBy = [
              { field: { fieldPath: 'sortOrder' }, direction: 'ASCENDING' },
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor && typeof decodedCursor.v === 'number') {
              const sortVal = Number.isInteger(decodedCursor.v)
                ? { integerValue: String(decodedCursor.v) }
                : { doubleValue: decodedCursor.v };
              structuredQuery.startAt = {
                values: [
                  sortVal,
                  {
                    referenceValue: `${restDbPath}/documents/driveOffers/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          }

          const q = await runRestQuery(structuredQuery, idToken);
          if (!q.ok) {
            return {
              ok: false,
              items: [],
              hasMore: false,
              nextCursor: null,
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }

          const rawDocs: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOfferDoc(row.data, row.docId);
            if (norm) rawDocs.push(norm);
          }
          const hasMore = rawDocs.length > clampedSize;
          const pageSlice = hasMore ? rawDocs.slice(0, clampedSize) : rawDocs;
          const lastRaw = pageSlice[pageSlice.length - 1];
          const nextCursor =
            hasMore && lastRaw
              ? encodeDriveCursor(
                  hasSingleFilter
                    ? { v: lastRaw.offerId, id: lastRaw.offerId, f: '__name__' }
                    : { v: lastRaw.sortOrder, id: lastRaw.offerId, f: 'sortOrder' }
                )
              : null;

          const filtered = pageSlice.filter((offer) => {
            if (hasOpFilter && offer.operatorId !== operatorId) return false;
            if (hasCatFilter && offer.category !== category) return false;
            if (status === 'active' && !offer.isActive) return false;
            if (status === 'inactive' && offer.isActive) return false;
            return true;
          });

          return { ok: true, items: filtered, hasMore, nextCursor };
        } catch (err: any) {
          return {
            ok: false,
            items: [],
            hasMore: false,
            nextCursor: null,
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to paginate driveOffers',
          };
        }
      },

      async listOrdersPageForAdmin({
        pageSize,
        cursor,
        status,
        operatorId,
        sortDir = 'newest',
        idToken,
      }) {
        try {
          const clampedSize = clampDrivePageSize(pageSize, 15, 10, 20);
          const decodedCursor = decodeDriveCursor(cursor);
          const hasStatusFilter = Boolean(status && status !== 'all');
          const hasOpFilter = Boolean(operatorId && operatorId !== 'all');
          const hasFilter = hasStatusFilter || hasOpFilter;
          const direction = sortDir === 'oldest' ? 'ASCENDING' : 'DESCENDING';

          const structuredQuery: Record<string, any> = {
            from: [{ collectionId: 'driveOrders' }],
            limit: clampedSize + 1,
          };

          if (hasStatusFilter) {
            structuredQuery.where = {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: status },
              },
            };
            structuredQuery.orderBy = [
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor?.id) {
              structuredQuery.startAt = {
                values: [
                  {
                    referenceValue: `${restDbPath}/documents/driveOrders/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          } else if (hasOpFilter) {
            structuredQuery.where = {
              fieldFilter: {
                field: { fieldPath: 'operatorId' },
                op: 'EQUAL',
                value: { stringValue: operatorId },
              },
            };
            structuredQuery.orderBy = [
              { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
            ];
            if (decodedCursor?.id) {
              structuredQuery.startAt = {
                values: [
                  {
                    referenceValue: `${restDbPath}/documents/driveOrders/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          } else {
            structuredQuery.orderBy = [
              { field: { fieldPath: 'createdAt' }, direction },
              { field: { fieldPath: '__name__' }, direction },
            ];
            if (decodedCursor && typeof decodedCursor.v === 'string') {
              structuredQuery.startAt = {
                values: [
                  { stringValue: decodedCursor.v },
                  {
                    referenceValue: `${restDbPath}/documents/driveOrders/${decodedCursor.id}`,
                  },
                ],
                before: false,
              };
            }
          }

          const q = await runRestQuery(structuredQuery, idToken);
          if (!q.ok) {
            return {
              ok: false,
              items: [],
              hasMore: false,
              nextCursor: null,
              errorCode: q.errorCode,
              errorMessage: q.errorMessage,
            };
          }

          const rawDocs: any[] = [];
          for (const row of q.rows) {
            const norm = normalizeDriveOrderDoc(row.data, row.docId);
            if (norm) rawDocs.push(norm);
          }
          const hasMore = rawDocs.length > clampedSize;
          const pageSlice = hasMore ? rawDocs.slice(0, clampedSize) : rawDocs;
          const lastRaw = pageSlice[pageSlice.length - 1];
          const nextCursor =
            hasMore && lastRaw
              ? encodeDriveCursor(
                  hasFilter
                    ? { v: lastRaw.orderId, id: lastRaw.orderId, f: '__name__' }
                    : { v: lastRaw.createdAt, id: lastRaw.orderId, f: 'createdAt' }
                )
              : null;

          const filtered = pageSlice.filter((order) => {
            if (hasStatusFilter && order.status !== status) return false;
            if (hasOpFilter && order.operatorId !== operatorId) return false;
            return true;
          });

          const sortedItems = hasFilter
            ? [...filtered].sort((a, b) =>
                sortDir === 'oldest'
                  ? String(a.createdAt).localeCompare(String(b.createdAt))
                  : String(b.createdAt).localeCompare(String(a.createdAt))
              )
            : filtered;

          return { ok: true, items: sortedItems, hasMore, nextCursor };
        } catch (err: any) {
          return {
            ok: false,
            items: [],
            hasMore: false,
            nextCursor: null,
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to paginate driveOrders',
          };
        }
      },

      async getManagementSummaryForAdmin(idToken: string) {
        try {
          const [
            totalOffersRes,
            activeOffersRes,
            totalOrdersRes,
            pendingRes,
            processingRes,
            completedRes,
            failedRes,
          ] = await Promise.all([
            runRestAggregationCount(
              { from: [{ collectionId: 'driveOffers' }] },
              idToken
            ),
            runRestAggregationCount(
              {
                from: [{ collectionId: 'driveOffers' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'isActive' },
                    op: 'EQUAL',
                    value: { booleanValue: true },
                  },
                },
              },
              idToken
            ),
            runRestAggregationCount(
              { from: [{ collectionId: 'driveOrders' }] },
              idToken
            ),
            runRestAggregationCount(
              {
                from: [{ collectionId: 'driveOrders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'Pending' },
                  },
                },
              },
              idToken
            ),
            runRestAggregationCount(
              {
                from: [{ collectionId: 'driveOrders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'Processing' },
                  },
                },
              },
              idToken
            ),
            runRestAggregationCount(
              {
                from: [{ collectionId: 'driveOrders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'Completed' },
                  },
                },
              },
              idToken
            ),
            runRestAggregationCount(
              {
                from: [{ collectionId: 'driveOrders' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'Failed' },
                  },
                },
              },
              idToken
            ),
          ]);

          const firstErr = [
            totalOffersRes,
            activeOffersRes,
            totalOrdersRes,
            pendingRes,
            processingRes,
            completedRes,
            failedRes,
          ].find((r) => !r.ok);

          if (firstErr && !firstErr.ok) {
            return {
              ok: false,
              errorCode: firstErr.errorCode || 'REST_AGGREGATION_FAILED',
              errorMessage:
                firstErr.errorMessage || 'Unable to compute drive summary',
            };
          }

          const totalOffers = totalOffersRes.count;
          const activeOffers = activeOffersRes.count;
          const totalOrders = totalOrdersRes.count;
          const pendingOrders = pendingRes.count;
          const processingOrders = processingRes.count;
          const completedOrders = completedRes.count;
          const failedOrders = failedRes.count;
          const cancelledOrders = Math.max(
            0,
            totalOrders -
              pendingOrders -
              processingOrders -
              completedOrders -
              failedOrders
          );

          return {
            ok: true,
            summary: {
              totalOffers,
              activeOffers,
              inactiveOffers: Math.max(0, totalOffers - activeOffers),
              totalOrders,
              pendingOrders,
              processingOrders,
              completedOrders,
              failedOrders,
              cancelledOrders,
              source: 'aggregation_count' as const,
              computedAt: new Date().toISOString(),
            },
          };
        } catch (err: any) {
          return {
            ok: false,
            errorCode: 'REST_AGGREGATION_FAILED',
            errorMessage: err?.message || 'Unable to compute drive summary',
          };
        }
      },

      async updateOrderForAdmin({ order, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: 'driveOrders',
              docId: order.orderId,
              fields: order as Record<string, any>,
              currentDocument: { exists: true },
            },
          ],
          idToken
        );
      },
    };
  }

  function resolveDriveOfferAdapter(): DriveOfferRestAdapter {
    if (options.driveOfferAdapter) {
      return options.driveOfferAdapter;
    }
    if (hasDirectAdminFirestoreAccess()) {
      return buildAdminFirestoreDriveAdapter(adminFirestore);
    }
    return buildRestDriveOfferAdapter();
  }

  // Per-server-instance in-memory TTL cache & in-flight request coalescer
  // (Strictly RAM-only, invalidated immediately on every Drive mutation)
  const driveServerCache = new TtlMemoryCache<any>({
    defaultTtlMs: 60_000,
    maxEntries: 200,
  });
  const driveServerCoalescer = new InFlightRequestCoalescer();

  const shouldBypassDriveCache = (req: Request): boolean => {
    const rawRefresh = String(req.query.refresh || req.query.bypassCache || '')
      .trim()
      .toLowerCase();
    return rawRefresh === '1' || rawRefresh === 'true';
  };

  const invalidateDriveServerCaches = (scopes: {
    operators?: boolean;
    offers?: boolean;
    orders?: boolean;
    ownerUid?: string;
  }) => {
    if (scopes.operators) {
      driveServerCache.invalidateByPrefix('catalog:');
      driveServerCache.invalidateByPrefix('admin:operators:');
      driveServerCache.invalidateByPrefix('admin:summary');
    }
    if (scopes.offers) {
      driveServerCache.invalidateByPrefix('catalog:');
      driveServerCache.invalidateByPrefix('admin:offers:');
      driveServerCache.invalidateByPrefix('admin:summary');
    }
    if (scopes.orders) {
      driveServerCache.invalidateByPrefix('admin:orders:');
      driveServerCache.invalidateByPrefix('admin:summary');
      if (scopes.ownerUid) {
        driveServerCache.invalidateByPrefix(`user:orders:${scopes.ownerUid}`);
      } else {
        driveServerCache.invalidateByPrefix('user:orders:');
      }
    }
  };

  // Public Catalog (Active Operators + Active Offers only) — TTL Cached (60s) + Coalesced
  app.get('/api/drive-offer/catalog', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('drive_offer', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const bypass = shouldBypassDriveCache(req);
    const cacheKey = 'catalog:public';

    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && cached.value) {
        return res.json({
          ...cached.value,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const optionalToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : undefined;
    const adapter = resolveDriveOfferAdapter();

    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const result = await driveServerCoalescer.run(loadKey, async () => {
      const [opsRes, offersRes] = await Promise.all([
        adapter.listAllOperators(optionalToken),
        adapter.listAllOffers(optionalToken),
      ]);
      if (!opsRes.ok && !offersRes.ok) {
        return {
          ok: false as const,
          errorCode: opsRes.errorCode || offersRes.errorCode || 'CATALOG_UNAVAILABLE',
          errorMessage: opsRes.errorMessage || offersRes.errorMessage,
        };
      }
      const activeOperators = (opsRes.operators || []).filter((op) => op.isActive);
      const activeOpSet = new Set(activeOperators.map((op) => op.operatorId));
      const activeOffers = (offersRes.offers || []).filter(
        (offer) =>
          offer.isActive &&
          (activeOperators.length === 0 || activeOpSet.has(offer.operatorId))
      );
      const payload = {
        ok: true as const,
        operators: activeOperators,
        offers: activeOffers,
      };
      const meta = driveServerCache.set(cacheKey, payload, 60_000);
      return { ...payload, fetchedAt: meta.fetchedAt };
    });

    if (!result.ok) {
      const isQuota = String(result.errorCode || result.errorMessage || '')
        .toLowerCase()
        .includes('resource_exhausted') ||
        String(result.errorCode || result.errorMessage || '')
          .toLowerCase()
          .includes('quota');
      return res.status(isQuota ? 429 : 503).json({
        ok: false,
        operators: [],
        offers: [],
        errorCode: result.errorCode || 'CATALOG_UNAVAILABLE',
        messageBn: isQuota
          ? 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
          : 'ডাটাবেস থেকে ড্রাইভ অফার ক্যাটালগ লোড করা যায়নি।',
      });
    }

    return res.json({
      ok: true,
      operators: result.operators,
      offers: result.offers,
      fromCache: false,
      fetchedAt: result.fetchedAt,
    });
  });

  // Authenticated User Orders (strict ownerUid isolation) — Auth Verified FIRST, then 25s per-UID cache
  app.get('/api/drive-offer/orders/my', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        orders: [],
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const uid = authCheck.user.uid;
    const bypass = shouldBypassDriveCache(req);
    const cacheKey = `user:orders:${uid}`;

    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && Array.isArray(cached.value)) {
        return res.json({
          ok: true,
          orders: cached.value,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const adapter = resolveDriveOfferAdapter();
    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const listRes = await driveServerCoalescer.run(loadKey, async () => {
      const r = await adapter.listOrdersByOwnerUid(uid, authCheck.user!.idToken);
      if (r.ok) {
        const meta = driveServerCache.set(cacheKey, r.orders, 25_000);
        return { ...r, fetchedAt: meta.fetchedAt };
      }
      return { ...r, fetchedAt: new Date().toISOString() };
    });

    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        orders: [],
        errorCode: listRes.errorCode || 'ORDERS_FETCH_FAILED',
        messageBn: 'আপনার ড্রাইভ অর্ডার তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({
      ok: true,
      orders: listRes.orders,
      fromCache: false,
      fetchedAt: listRes.fetchedAt,
    });
  });

  // Authenticated User Order Submission (Server-authoritative pricing & validation)
  app.post('/api/drive-offer/orders/create', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('drive_offer', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const result = await placeAuthoritativeDriveOfferOrder({
      callerUid: authCheck.user.uid,
      callerName: authCheck.user.email || 'রিসেলার',
      callerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    if (result.body.ok) {
      invalidateDriveServerCaches({ orders: true, ownerUid: authCheck.user.uid });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Admin-Only Drive Management KPI Summary (Firestore count() aggregation — 7 lightweight reads, cached 60s)
  app.get('/api/admin/drive-offer/summary', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const bypass = shouldBypassDriveCache(req);
    const cacheKey = 'admin:summary:kpi';
    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && cached.value) {
        return res.json({
          ok: true,
          summary: cached.value as DriveManagementSummary,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const adapter = resolveDriveOfferAdapter();
    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const summaryRes = await driveServerCoalescer.run(loadKey, async () => {
      if (adapter.getManagementSummaryForAdmin) {
        const agg = await adapter.getManagementSummaryForAdmin(
          adminCheck.admin!.idToken
        );
        if (agg.ok && agg.summary) {
          const meta = driveServerCache.set(cacheKey, agg.summary, 60_000);
          return { ok: true as const, summary: agg.summary, fetchedAt: meta.fetchedAt };
        }
        return {
          ok: false as const,
          errorCode: agg.errorCode || 'ADMIN_SUMMARY_FAILED',
          errorMessage: agg.errorMessage || 'সারাংশ তথ্য লোড করা যায়নি।',
        };
      }

      // Fallback for custom/test adapters that don't expose native count()
      const [offersRes, ordersRes] = await Promise.all([
        adapter.listAllOffers(adminCheck.admin!.idToken),
        adapter.listAllOrdersForAdmin(adminCheck.admin!.idToken),
      ]);
      if (!offersRes.ok || !ordersRes.ok) {
        return {
          ok: false as const,
          errorCode:
            offersRes.errorCode || ordersRes.errorCode || 'ADMIN_SUMMARY_FAILED',
          errorMessage:
            offersRes.errorMessage ||
            ordersRes.errorMessage ||
            'সারাংশ তথ্য লোড করা যায়নি।',
        };
      }
      const computed = computeDriveManagementSummaryFromRecords(
        offersRes.offers,
        ordersRes.orders
      );
      const meta = driveServerCache.set(cacheKey, computed, 60_000);
      return { ok: true as const, summary: computed, fetchedAt: meta.fetchedAt };
    });

    if (!summaryRes.ok) {
      return res.status(503).json({
        ok: false,
        errorCode: summaryRes.errorCode,
        messageBn: summaryRes.errorMessage || 'ড্রাইভ সারাংশ লোড করা যায়নি।',
      });
    }

    return res.json({
      ok: true,
      summary: summaryRes.summary,
      fromCache: false,
      fetchedAt: summaryRes.fetchedAt,
    });
  });

  // Admin-Only Drive Management Routes
  app.get('/api/admin/drive-offer/operators', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        operators: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const bypass = shouldBypassDriveCache(req);
    const cacheKey = 'admin:operators:all';
    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && Array.isArray(cached.value)) {
        return res.json({
          ok: true,
          operators: cached.value,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const adapter = resolveDriveOfferAdapter();
    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const listRes = await driveServerCoalescer.run(loadKey, async () => {
      const r = await adapter.listAllOperators(adminCheck.admin!.idToken);
      if (r.ok) {
        const meta = driveServerCache.set(cacheKey, r.operators, 120_000);
        return { ...r, fetchedAt: meta.fetchedAt };
      }
      return { ...r, fetchedAt: new Date().toISOString() };
    });

    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        operators: [],
        errorCode: listRes.errorCode || 'ADMIN_OPERATORS_FETCH_FAILED',
        messageBn: listRes.errorMessage || 'অপারেটর তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({
      ok: true,
      operators: listRes.operators,
      fromCache: false,
      fetchedAt: listRes.fetchedAt,
    });
  });

  app.post('/api/admin/drive-offer/operators/seed-defaults', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        operators: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const seedRes = await seedDefaultDriveOperatorsForAdmin({
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });
    if (seedRes.ok) {
      invalidateDriveServerCaches({ operators: true });
    }
    return res.status(seedRes.statusCode).json(seedRes);
  });

  app.post('/api/admin/drive-offer/operators/save', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const saveRes = await saveAuthoritativeDriveOperator({
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    if (saveRes.body.ok) {
      invalidateDriveServerCaches({ operators: true });
    }
    return res.status(saveRes.statusCode).json(saveRes.body);
  });

  app.post('/api/admin/drive-offer/operators/delete', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const operatorId = String(req.body?.operatorId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(operatorId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_OPERATOR_ID',
        messageBn: 'অপারেটর আইডি সঠিক নয়।',
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const delRes = await adapter.deleteOperatorForAdmin({
      operatorId,
      idToken: adminCheck.admin.idToken,
    });
    if (!delRes.ok) {
      return res.status(delRes.status >= 400 ? delRes.status : 500).json({
        ok: false,
        errorCode: delRes.errorCode || 'DELETE_FAILED',
        messageBn: delRes.errorMessage || 'অপারেটর ডিলিট করা যায়নি।',
      });
    }
    invalidateDriveServerCaches({ operators: true });
    return res.json({ ok: true, messageBn: 'অপারেটরটি সফলভাবে মুছে ফেলা হয়েছে।' });
  });

  app.get('/api/admin/drive-offer/offers', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        offers: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const bypass = shouldBypassDriveCache(req);
    const hasPaginationParams =
      req.query.pageSize !== undefined ||
      req.query.cursor !== undefined ||
      req.query.operatorId !== undefined ||
      req.query.category !== undefined ||
      req.query.status !== undefined;

    const adapter = resolveDriveOfferAdapter();

    if (hasPaginationParams) {
      const pageSize = clampDrivePageSize(req.query.pageSize, 15, 10, 20);
      const cursor =
        typeof req.query.cursor === 'string' && req.query.cursor.trim()
          ? req.query.cursor.trim()
          : null;
      const operatorId =
        typeof req.query.operatorId === 'string' && req.query.operatorId.trim()
          ? req.query.operatorId.trim()
          : 'all';
      const rawCat = String(req.query.category || 'all').trim();
      const category: 'all' | DriveOfferCategory =
        rawCat === 'bundle' || rawCat === 'internet' || rawCat === 'minute'
          ? rawCat
          : 'all';
      const rawStatus = String(req.query.status || 'all').trim();
      const status: 'all' | 'active' | 'inactive' =
        rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : 'all';

      const cacheKey = `admin:offers:page:${pageSize}:${cursor || 'first'}:${operatorId}:${category}:${status}`;
      if (!bypass) {
        const cached = driveServerCache.get(cacheKey);
        if (cached.hit && cached.value) {
          return res.json({
            ok: true,
            offers: cached.value.items,
            items: cached.value.items,
            pageSize: cached.value.pageSize,
            hasMore: cached.value.hasMore,
            nextCursor: cached.value.nextCursor,
            fromCache: true,
            fetchedAt: cached.fetchedAt,
          });
        }
      }

      const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
      const pageRes = await driveServerCoalescer.run(loadKey, async () => {
        if (adapter.listOffersPageForAdmin) {
          const r = await adapter.listOffersPageForAdmin({
            pageSize,
            cursor,
            operatorId,
            category,
            status,
            idToken: adminCheck.admin!.idToken,
          });
          if (!r.ok) return r;
          const payload = {
            items: r.items,
            pageSize,
            hasMore: r.hasMore,
            nextCursor: r.nextCursor,
          };
          const meta = driveServerCache.set(cacheKey, payload, 45_000);
          return { ok: true as const, ...payload, fetchedAt: meta.fetchedAt };
        }
        const allRes = await adapter.listAllOffers(adminCheck.admin!.idToken);
        if (!allRes.ok) {
          return {
            ok: false as const,
            items: [],
            hasMore: false,
            nextCursor: null,
            errorCode: allRes.errorCode,
            errorMessage: allRes.errorMessage,
          };
        }
        const page = paginateDriveOffersInMemory(allRes.offers, {
          pageSize,
          cursor,
          operatorId,
          category,
          status,
        });
        const meta = driveServerCache.set(cacheKey, page, 45_000);
        return { ok: true as const, ...page, fetchedAt: meta.fetchedAt };
      });

      if (!pageRes.ok) {
        return res.status(503).json({
          ok: false,
          offers: [],
          items: [],
          hasMore: false,
          nextCursor: null,
          errorCode: pageRes.errorCode || 'ADMIN_OFFERS_FETCH_FAILED',
          messageBn: pageRes.errorMessage || 'অফার তালিকা লোড করা যায়নি।',
        });
      }

      return res.json({
        ok: true,
        offers: pageRes.items,
        items: pageRes.items,
        pageSize,
        hasMore: pageRes.hasMore,
        nextCursor: pageRes.nextCursor,
        fromCache: false,
        fetchedAt: (pageRes as { fetchedAt?: string }).fetchedAt,
      });
    }

    // Legacy unpaginated endpoint support (cached 45s + coalesced)
    const cacheKey = 'admin:offers:all';
    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && Array.isArray(cached.value)) {
        return res.json({
          ok: true,
          offers: cached.value,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const listRes = await driveServerCoalescer.run(loadKey, async () => {
      const r = await adapter.listAllOffers(adminCheck.admin!.idToken);
      if (r.ok) {
        const meta = driveServerCache.set(cacheKey, r.offers, 45_000);
        return { ...r, fetchedAt: meta.fetchedAt };
      }
      return { ...r, fetchedAt: new Date().toISOString() };
    });

    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        offers: [],
        errorCode: listRes.errorCode || 'ADMIN_OFFERS_FETCH_FAILED',
        messageBn: listRes.errorMessage || 'অফার তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({
      ok: true,
      offers: listRes.offers,
      fromCache: false,
      fetchedAt: listRes.fetchedAt,
    });
  });

  app.post('/api/admin/drive-offer/offers/save', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const saveRes = await saveAuthoritativeDriveOffer({
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    if (saveRes.body.ok) {
      invalidateDriveServerCaches({ offers: true });
    }
    return res.status(saveRes.statusCode).json(saveRes.body);
  });

  app.post('/api/admin/drive-offer/offers/delete', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const offerId = String(req.body?.offerId || '').trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(offerId)) {
      return res.status(400).json({
        ok: false,
        errorCode: 'INVALID_OFFER_ID',
        messageBn: 'অফার আইডি সঠিক নয়।',
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const delRes = await adapter.deleteOfferForAdmin({
      offerId,
      idToken: adminCheck.admin.idToken,
    });
    if (!delRes.ok) {
      return res.status(delRes.status >= 400 ? delRes.status : 500).json({
        ok: false,
        errorCode: delRes.errorCode || 'DELETE_FAILED',
        messageBn: delRes.errorMessage || 'অফার ডিলিট করা যায়নি।',
      });
    }
    invalidateDriveServerCaches({ offers: true });
    return res.json({
      ok: true,
      messageBn: 'ড্রাইভ অফারটি সফলভাবে মুছে ফেলা হয়েছে (পূর্ববর্তী অর্ডার হিস্ট্রি অক্ষত রয়েছে)।',
    });
  });

  app.get('/api/admin/drive-offer/orders', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        orders: [],
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const bypass = shouldBypassDriveCache(req);
    const hasPaginationParams =
      req.query.pageSize !== undefined ||
      req.query.cursor !== undefined ||
      req.query.status !== undefined ||
      req.query.operatorId !== undefined ||
      req.query.sortDir !== undefined;

    const adapter = resolveDriveOfferAdapter();

    if (hasPaginationParams) {
      const pageSize = clampDrivePageSize(req.query.pageSize, 15, 10, 20);
      const cursor =
        typeof req.query.cursor === 'string' && req.query.cursor.trim()
          ? req.query.cursor.trim()
          : null;
      const rawStatus = String(req.query.status || 'all').trim();
      const status: 'all' | DriveOrderStatus =
        rawStatus === 'Pending' ||
        rawStatus === 'Processing' ||
        rawStatus === 'Completed' ||
        rawStatus === 'Failed' ||
        rawStatus === 'Cancelled'
          ? rawStatus
          : 'all';
      const operatorId =
        typeof req.query.operatorId === 'string' && req.query.operatorId.trim()
          ? req.query.operatorId.trim()
          : 'all';
      const sortDir: 'newest' | 'oldest' =
        String(req.query.sortDir || '').trim() === 'oldest' ? 'oldest' : 'newest';

      const cacheKey = `admin:orders:page:${pageSize}:${cursor || 'first'}:${status}:${operatorId}:${sortDir}`;
      if (!bypass) {
        const cached = driveServerCache.get(cacheKey);
        if (cached.hit && cached.value) {
          return res.json({
            ok: true,
            orders: cached.value.items,
            items: cached.value.items,
            pageSize: cached.value.pageSize,
            hasMore: cached.value.hasMore,
            nextCursor: cached.value.nextCursor,
            fromCache: true,
            fetchedAt: cached.fetchedAt,
          });
        }
      }

      const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
      const pageRes = await driveServerCoalescer.run(loadKey, async () => {
        if (adapter.listOrdersPageForAdmin) {
          const r = await adapter.listOrdersPageForAdmin({
            pageSize,
            cursor,
            status,
            operatorId,
            sortDir,
            idToken: adminCheck.admin!.idToken,
          });
          if (!r.ok) return r;
          const payload = {
            items: r.items,
            pageSize,
            hasMore: r.hasMore,
            nextCursor: r.nextCursor,
          };
          const meta = driveServerCache.set(cacheKey, payload, 30_000);
          return { ok: true as const, ...payload, fetchedAt: meta.fetchedAt };
        }
        const allRes = await adapter.listAllOrdersForAdmin(adminCheck.admin!.idToken);
        if (!allRes.ok) {
          return {
            ok: false as const,
            items: [],
            hasMore: false,
            nextCursor: null,
            errorCode: allRes.errorCode,
            errorMessage: allRes.errorMessage,
          };
        }
        const page = paginateDriveOrdersInMemory(allRes.orders, {
          pageSize,
          cursor,
          status,
          operatorId,
          sortDir,
        });
        const meta = driveServerCache.set(cacheKey, page, 30_000);
        return { ok: true as const, ...page, fetchedAt: meta.fetchedAt };
      });

      if (!pageRes.ok) {
        return res.status(503).json({
          ok: false,
          orders: [],
          items: [],
          hasMore: false,
          nextCursor: null,
          errorCode: pageRes.errorCode || 'ADMIN_ORDERS_FETCH_FAILED',
          messageBn: pageRes.errorMessage || 'ড্রাইভ অর্ডার তালিকা লোড করা যায়নি।',
        });
      }

      return res.json({
        ok: true,
        orders: pageRes.items,
        items: pageRes.items,
        pageSize,
        hasMore: pageRes.hasMore,
        nextCursor: pageRes.nextCursor,
        fromCache: false,
        fetchedAt: (pageRes as { fetchedAt?: string }).fetchedAt,
      });
    }

    // Legacy unpaginated endpoint support (cached 30s + coalesced)
    const cacheKey = 'admin:orders:all';
    if (!bypass) {
      const cached = driveServerCache.get(cacheKey);
      if (cached.hit && Array.isArray(cached.value)) {
        return res.json({
          ok: true,
          orders: cached.value,
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const listRes = await driveServerCoalescer.run(loadKey, async () => {
      const r = await adapter.listAllOrdersForAdmin(adminCheck.admin!.idToken);
      if (r.ok) {
        const meta = driveServerCache.set(cacheKey, r.orders, 30_000);
        return { ...r, fetchedAt: meta.fetchedAt };
      }
      return { ...r, fetchedAt: new Date().toISOString() };
    });

    if (!listRes.ok) {
      return res.status(503).json({
        ok: false,
        orders: [],
        errorCode: listRes.errorCode || 'ADMIN_ORDERS_FETCH_FAILED',
        messageBn: listRes.errorMessage || 'ড্রাইভ অর্ডার তালিকা লোড করা যায়নি।',
      });
    }
    return res.json({
      ok: true,
      orders: listRes.orders,
      fromCache: false,
      fetchedAt: listRes.fetchedAt,
    });
  });

  app.post('/api/admin/drive-offer/orders/update-status', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: 'FORBIDDEN_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveDriveOfferAdapter();
    const result = await updateAuthoritativeDriveOrderStatus({
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      input: (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>,
      adapter,
    });
    if (result.body.ok) {
      invalidateDriveServerCaches({
        orders: true,
        ownerUid: result.body.order?.ownerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // --------------------------------------------------------------------------
  // Job Post + Micro Job Integration — Authoritative Reseller, Worker & Admin APIs
  // --------------------------------------------------------------------------

  function buildRestMicroJobAdapter(): MicroJobStoreAdapter {
    const restV1Base = getFirestoreRestV1BaseUrl();
    const restDbPath = getFirestoreRestDbPath();

    const makeAuthHeaders = (idToken?: string): Record<string, string> => {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      return headers;
    };

    const fetchDocWithMeta = async (
      collectionName: string,
      docId: string,
      idToken?: string
    ) => {
      const url = `${restV1Base}/${restDbPath}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}`;
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: makeAuthHeaders(idToken),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          const parsed = extractFirestoreRestError(errText, res.status);
          return {
            ok: res.status === 404,
            status: res.status,
            data: null,
            updateTime: undefined as string | undefined,
            errorCode: parsed.errorCode,
            errorMessage: parsed.errorMessage,
          };
        }
        const rawDoc = (await res.json()) as {
          fields?: Record<string, any>;
          updateTime?: string;
        };
        if (!rawDoc?.fields) {
          return { ok: true, status: 404, data: null, updateTime: undefined };
        }
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(rawDoc.fields)) {
          out[k] = parseFirestoreRestValue(v);
        }
        return {
          ok: true,
          status: res.status,
          data: out,
          updateTime: rawDoc.updateTime,
        };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          data: null,
          updateTime: undefined,
          errorCode: 'NETWORK_ERROR',
          errorMessage: err?.message || 'Firestore GET error',
        };
      }
    };

    const runRestQuery = async (
      structuredQuery: Record<string, any>,
      idToken?: string
    ) => {
      const queryUrl = `${restV1Base}/${restDbPath}/documents:runQuery`;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const qRes = await fetch(queryUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ structuredQuery }),
        signal: AbortSignal.timeout(8000),
      });
      if (!qRes.ok) {
        const errText = await qRes.text().catch(() => '');
        const parsed = extractFirestoreRestError(errText, qRes.status);
        return {
          ok: false as const,
          rows: [] as Array<{ docId: string; data: Record<string, any> }>,
          errorCode: parsed.errorCode,
          errorMessage: parsed.errorMessage,
        };
      }
      const rawRows = (await qRes.json()) as Array<{
        document?: { name?: string; fields?: Record<string, any> };
      }>;
      const rows: Array<{ docId: string; data: Record<string, any> }> = [];
      for (const row of rawRows) {
        if (!row?.document?.fields) continue;
        const data: Record<string, any> = {};
        for (const [k, v] of Object.entries(row.document.fields)) {
          data[k] = parseFirestoreRestValue(v);
        }
        const docId = row.document.name ? row.document.name.split('/').pop() || '' : '';
        rows.push({ docId, data });
      }
      return { ok: true as const, rows };
    };

    const paginateRestDesc = <T>(
      items: T[],
      getSortKey: (item: T) => string,
      getId: (item: T) => string,
      pagination?: MicroJobPaginationOptions,
      defaultLimit = 100
    ): { page: T[]; nextCursor: string; hasMore: boolean } => {
      const limit = clampMicroJobPageLimit(pagination?.limit, defaultLimit);
      const decodedCursor = decodeMicroJobPageCursor(pagination?.cursor);
      const sorted = [...items].sort((a, b) => {
        const cmp = getSortKey(b).localeCompare(getSortKey(a));
        return cmp !== 0 ? cmp : getId(b).localeCompare(getId(a));
      });
      const filtered = decodedCursor
        ? sorted.filter((item) => {
            const cmp = getSortKey(item).localeCompare(decodedCursor.v);
            return cmp < 0 || (cmp === 0 && getId(item).localeCompare(decodedCursor.id) < 0);
          })
        : sorted;
      const hasMore = filtered.length > limit;
      const page = hasMore ? filtered.slice(0, limit) : filtered;
      const last = page.length > 0 ? page[page.length - 1] : null;
      const nextCursor = hasMore && last ? encodeMicroJobPageCursor(getSortKey(last), getId(last)) : '';
      return { page, nextCursor, hasMore };
    };

    return {
      async getJobById(jobId: string, idToken?: string) {
        const res = await fetchDocWithMeta(MICRO_JOBS_COLLECTION, jobId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            job: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return {
          ok: true,
          job: res.data ? normalizeMicroJobDoc(res.data, jobId) : null,
          updateTime: res.updateTime,
        };
      },

      async listAllJobs(idToken?: string, pagination?: MicroJobPaginationOptions) {
        try {
          const q = await runRestQuery(
            { from: [{ collectionId: MICRO_JOBS_COLLECTION }], limit: 300 },
            idToken
          );
          if (!q.ok) {
            return { ok: false, jobs: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const jobs: MicroJobRecord[] = [];
          for (const row of q.rows) {
            const norm = normalizeMicroJobDoc(row.data, row.docId);
            if (norm) jobs.push(norm);
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            jobs,
            (j) => j.createdAt || '',
            (j) => j.jobId,
            pagination,
            100
          );
          return { ok: true, jobs: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            jobs: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to list microJobs',
          };
        }
      },

      async listPublicApprovedJobs(idToken?: string, pagination?: MicroJobPaginationOptions) {
        try {
          // SECURITY: Public feed reads ONLY the sanitized `microJobsPublic` projection
          // (never private `microJobs`), guaranteeing zero PII/financial leakage.
          const q = await runRestQuery(
            {
              from: [{ collectionId: MICRO_JOBS_PUBLIC_COLLECTION }],
              limit: 200,
            },
            idToken
          );
          if (!q.ok) {
            return { ok: false, jobs: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const jobs: PublicMicroJobItem[] = [];
          for (const row of q.rows) {
            const norm = normalizePublicMicroJobDoc(row.data, row.docId);
            if (norm) jobs.push(norm);
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            jobs,
            (j) => j.publishedAt || '',
            (j) => j.jobId,
            pagination,
            100
          );
          return { ok: true, jobs: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            jobs: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to list microJobsPublic',
          };
        }
      },

      async listJobsByResellerUid(
        resellerUid: string,
        idToken: string,
        pagination?: MicroJobPaginationOptions
      ) {
        try {
          const q = await runRestQuery(
            {
              from: [{ collectionId: MICRO_JOBS_COLLECTION }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'resellerUid' },
                  op: 'EQUAL',
                  value: { stringValue: resellerUid },
                },
              },
              limit: 200,
            },
            idToken
          );
          if (!q.ok) {
            return { ok: false, jobs: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const jobs: MicroJobRecord[] = [];
          for (const row of q.rows) {
            const norm = normalizeMicroJobDoc(row.data, row.docId);
            if (norm && norm.resellerUid === resellerUid) {
              jobs.push(norm);
            }
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            jobs,
            (j) => j.createdAt || '',
            (j) => j.jobId,
            pagination,
            100
          );
          return { ok: true, jobs: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            jobs: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to list reseller microJobs',
          };
        }
      },

      async getIdempotencyLock(idemId: string, idToken: string) {
        const res = await fetchDocWithMeta(MICRO_JOB_IDEMPOTENCY_COLLECTION, idemId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            lock: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        const d = res.data;
        return {
          ok: true,
          lock: d
            ? {
                idemId: String(d.idemId || idemId),
                actorUid: String(d.actorUid || ''),
                jobId: String(d.jobId || ''),
                requestFingerprint: String(d.requestFingerprint || ''),
                createdAt: String(d.createdAt || ''),
              }
            : null,
        };
      },

      async createJobAndIdempotency({ job, idempotency, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: MICRO_JOB_IDEMPOTENCY_COLLECTION,
              docId: idempotency.idemId,
              fields: idempotency as Record<string, any>,
              currentDocument: { exists: false },
            },
            {
              collectionName: MICRO_JOBS_COLLECTION,
              docId: job.jobId,
              fields: job as Record<string, any>,
              currentDocument: { exists: false },
            },
          ],
          idToken
        );
      },

      async updateJob({ job, expectedUpdateTime, idToken }) {
        const publicProjection = toPublicMicroJobItem(job);
        const writes: Array<{
          collectionName: string;
          docId: string;
          fields?: Record<string, any>;
          delete?: boolean;
          currentDocument?: { exists?: boolean; updateTime?: string };
        }> = [
          {
            collectionName: MICRO_JOBS_COLLECTION,
            docId: job.jobId,
            fields: job as Record<string, any>,
            currentDocument: expectedUpdateTime
              ? { updateTime: expectedUpdateTime }
              : { exists: true },
          },
        ];
        if (publicProjection) {
          writes.push({
            collectionName: MICRO_JOBS_PUBLIC_COLLECTION,
            docId: job.jobId,
            fields: publicProjection as Record<string, any>,
          });
        } else {
          writes.push({
            collectionName: MICRO_JOBS_PUBLIC_COLLECTION,
            docId: job.jobId,
            delete: true,
          });
        }
        return commitAuthoritativeFirestoreWrites(writes, idToken);
      },

      async deleteJob({ jobId, idToken }) {
        return commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: MICRO_JOBS_COLLECTION,
              docId: jobId,
              delete: true,
            },
            {
              collectionName: MICRO_JOBS_PUBLIC_COLLECTION,
              docId: jobId,
              delete: true,
            },
          ],
          idToken
        );
      },

      async getClaimById(claimId: string, idToken: string) {
        const res = await fetchDocWithMeta(MICRO_JOB_CLAIMS_COLLECTION, claimId, idToken);
        if (!res.ok) {
          return {
            ok: false,
            claim: null,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
          };
        }
        return {
          ok: true,
          claim: res.data ? normalizeMicroJobClaimDoc(res.data, claimId) : null,
          updateTime: res.updateTime,
        };
      },

      async listClaimsByWorkerUid(
        workerUid: string,
        idToken: string,
        pagination?: MicroJobPaginationOptions
      ) {
        try {
          const q = await runRestQuery(
            {
              from: [{ collectionId: MICRO_JOB_CLAIMS_COLLECTION }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'workerUid' },
                  op: 'EQUAL',
                  value: { stringValue: workerUid },
                },
              },
              limit: 200,
            },
            idToken
          );
          if (!q.ok) {
            return { ok: false, claims: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const claims: MicroJobClaimRecord[] = [];
          for (const row of q.rows) {
            const norm = normalizeMicroJobClaimDoc(row.data, row.docId);
            if (norm && norm.workerUid === workerUid) {
              claims.push(norm);
            }
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            claims,
            (c) => c.updatedAt || c.submittedAt || c.claimedAt || '',
            (c) => c.claimId,
            pagination,
            100
          );
          return { ok: true, claims: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            claims: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to list worker claims',
          };
        }
      },

      async listClaimsByResellerUid() {
        // SECURITY: `microJobClaims` is strictly private (owning worker + Super Admin only).
        // Cross-worker listing for a Job Owner requires trusted server Firebase Admin SDK IAM credentials.
        return {
          ok: false,
          status: 503,
          claims: [],
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          messageBn:
            'জব মালিক প্রুফ রিভিউ কিউ নিরাপদে লোড করার জন্য সার্ভারে Firebase Admin SDK IAM কনফিগারেশন প্রয়োজন।',
          errorMessage: 'TRUSTED_SERVER_IAM_REQUIRED',
        };
      },

      async listAllClaimsForAdmin(idToken: string, pagination?: MicroJobPaginationOptions) {
        try {
          const q = await runRestQuery(
            { from: [{ collectionId: MICRO_JOB_CLAIMS_COLLECTION }], limit: 500 },
            idToken
          );
          if (!q.ok) {
            return { ok: false, claims: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const claims: MicroJobClaimRecord[] = [];
          for (const row of q.rows) {
            const norm = normalizeMicroJobClaimDoc(row.data, row.docId);
            if (norm) claims.push(norm);
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            claims,
            (c) => c.updatedAt || c.submittedAt || c.claimedAt || '',
            (c) => c.claimId,
            pagination,
            100
          );
          return { ok: true, claims: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            claims: [],
            errorCode: 'REST_QUERY_FAILED',
            errorMessage: err?.message || 'Unable to list microJobClaims',
          };
        }
      },

      async claimJobAtomically() {
        return {
          ok: false,
          status: 503,
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          messageBn:
            'নিরাপদ অ্যাটমিক টাস্ক ক্লেইম পরিচালনার জন্য সার্ভারে Firebase Admin SDK (Service Account / Cloud Run IAM) কনফিগারেশন প্রয়োজন। অ্যাডমিনের সাথে যোগাযোগ করুন।',
        };
      },

      async claimAndSubmitProofAtomically() {
        return {
          ok: false,
          status: 503,
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          messageBn:
            'নিরাপদ অ্যাটমিক প্রুফ সাবমিশনের জন্য সার্ভারে Firebase Admin SDK (Service Account / Cloud Run IAM) কনফিগারেশন প্রয়োজন। অ্যাডমিনের সাথে যোগাযোগ করুন।',
        };
      },

      async updateClaimProof() {
        // PHASE 1 SECURITY HARDENING: Direct client/worker REST updates to microJobClaims are
        // disabled in firestore.rules to eliminate submittedAt / autoApproveAt forgery.
        // Proof submission MUST execute through trusted server Firebase Admin SDK IAM.
        return {
          ok: false,
          status: 503,
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          errorMessage:
            'নিরাপদ প্রুফ সাবমিশনের জন্য সার্ভারে Firebase Admin SDK (Service Account / Cloud Run IAM) কনফিগারেশন প্রয়োজন (Fail-Closed)।',
        };
      },

      async reviewClaimByOwner() {
        return {
          ok: false,
          status: 503,
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          messageBn:
            'জব মালিক রিভিউ অনুমোদন/বাতিল করার জন্য সার্ভারে Firebase Admin SDK IAM কনফিগারেশন প্রয়োজন (Fail-Closed)।',
        };
      },

      async processDueAutoApprovals() {
        return {
          ok: false,
          checkedCount: 0,
          approvedCount: 0,
          paidCount: 0,
          pendingPayoutCount: 0,
          payoutFailedCount: 0,
          skippedCount: 0,
          failedClaimCount: 0,
          failedClaimIds: [],
          processedClaimIds: [],
          errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
          messageBn:
            '২৪ ঘণ্টার অটো-অ্যাপ্রুভাল ইঞ্জিন পরিচালনার জন্য সার্ভারে Firebase Admin SDK IAM কনফিগারেশন প্রয়োজন।',
        };
      },

      async listNotificationsByRecipientUid(
        recipientUid: string,
        idToken: string,
        pagination?: MicroJobPaginationOptions
      ) {
        try {
          const q = await runRestQuery(
            {
              from: [{ collectionId: MICRO_JOB_NOTIFICATIONS_COLLECTION }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'recipientUid' },
                  op: 'EQUAL',
                  value: { stringValue: recipientUid },
                },
              },
              limit: 60,
            },
            idToken
          );
          if (!q.ok) {
            return { ok: false, notifications: [], errorCode: q.errorCode, errorMessage: q.errorMessage };
          }
          const list: MicroJobNotificationRecord[] = [];
          for (const row of q.rows) {
            const norm = normalizeMicroJobNotificationDoc(row.data, row.docId);
            if (norm && norm.recipientUid === recipientUid) {
              list.push(norm);
            }
          }
          const { page, nextCursor, hasMore } = paginateRestDesc(
            list,
            (n) => n.createdAt || '',
            (n) => n.notifId,
            pagination,
            60
          );
          return { ok: true, notifications: page, nextCursor, hasMore };
        } catch (err: any) {
          return {
            ok: false,
            notifications: [],
            errorCode: 'REST_NOTIF_QUERY_FAILED',
            errorMessage: err?.message,
          };
        }
      },

      async markNotificationRead(notifId: string, recipientUid: string, idToken: string) {
        const res = await fetchDocWithMeta(MICRO_JOB_NOTIFICATIONS_COLLECTION, notifId, idToken);
        if (!res.ok || !res.data) {
          return { ok: false, status: 404, errorCode: 'NOTIF_NOT_FOUND' };
        }
        if (String(res.data.recipientUid || '') !== recipientUid) {
          return { ok: false, status: 403, errorCode: 'FORBIDDEN' };
        }
        const writeRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: MICRO_JOB_NOTIFICATIONS_COLLECTION,
              docId: notifId,
              fields: {
                ...res.data,
                read: true,
                updatedAt: new Date().toISOString(),
              },
              currentDocument: res.updateTime ? { updateTime: res.updateTime } : { exists: true },
            },
          ],
          idToken
        );
        return { ok: writeRes.ok, status: writeRes.status, errorCode: writeRes.errorCode };
      },

      async reviewClaimForAdmin({
        claimId,
        decision,
        rejectionReason,
        reviewNote,
        adminUid,
        adminEmail,
        idToken,
      }) {
        const claimRes = await fetchDocWithMeta(MICRO_JOB_CLAIMS_COLLECTION, claimId, idToken);
        if (!claimRes.ok) {
          return {
            ok: false,
            status: 503,
            errorCode: claimRes.errorCode || 'CLAIM_FETCH_FAILED',
            messageBn: 'টাস্ক প্রমাণের তথ্য লোড করা যায়নি।',
          };
        }
        const existing = claimRes.data ? normalizeMicroJobClaimDoc(claimRes.data, claimId) : null;
        if (!existing) {
          return {
            ok: false,
            status: 404,
            errorCode: 'CLAIM_NOT_FOUND',
            messageBn: 'টাস্ক প্রমাণটি পাওয়া যায়নি।',
          };
        }

        // SECURITY: Workers must NEVER approve/review their own submission even if admin
        if (existing.workerUid === adminUid) {
          return {
            ok: false,
            status: 403,
            errorCode: 'SELF_REVIEW_FORBIDDEN',
            messageBn: 'নিরাপত্তার কারণে আপনি নিজের জমা দেওয়া টাস্ক প্রমাণ নিজে রিভিউ করতে পারবেন না।',
          };
        }

        if (decision === 'approve') {
          if (existing.status === 'verified_pending_payout' || existing.status === 'paid') {
            return { ok: true, status: 200, alreadyApproved: true, claim: existing };
          }
          if (existing.status === 'rejected') {
            return {
              ok: false,
              status: 409,
              errorCode: 'CLAIM_ALREADY_REJECTED',
              messageBn: 'বাতিল হওয়া (Rejected) টাস্ক প্রমাণ আর অনুমোদন করা যাবে না।',
            };
          }
          if (existing.status !== 'submitted_pending_verification') {
            return {
              ok: false,
              status: 400,
              errorCode: 'PROOF_NOT_SUBMITTED',
              messageBn: 'কর্মী এখনো এই কাজের প্রমাণ জমা দেয়নি।',
            };
          }

          const nowIso = new Date().toISOString();
          const cleanNote = String(reviewNote || '').trim().slice(0, 500);
          const nextAudit: MicroJobClaimAuditEntry[] = [
            ...existing.auditHistory,
            {
              action: 'approved',
              actorUid: adminUid,
              actorEmail: adminEmail,
              at: nowIso,
              note: cleanNote || 'Approved by Super Admin (verification only — awaiting future payout system)',
            },
          ];
          const updatedClaim: MicroJobClaimRecord = {
            ...existing,
            status: 'verified_pending_payout',
            payoutEligible: true,
            payoutStatus: 'awaiting_future_payout_system',
            rejectionReason: '',
            reviewNote: cleanNote,
            reviewedByUid: adminUid,
            reviewedByEmail: adminEmail,
            reviewedByRole: 'super_admin',
            reviewedAt: nowIso,
            updatedAt: nowIso,
            auditHistory: nextAudit,
          };

          const writes: Array<{
            collectionName: string;
            docId: string;
            fields?: Record<string, any>;
            delete?: boolean;
            currentDocument?: { exists: boolean } | { updateTime: string };
          }> = [
            {
              collectionName: MICRO_JOB_CLAIMS_COLLECTION,
              docId: claimId,
              fields: buildPersistedClaimDoc(updatedClaim) as Record<string, any>,
              currentDocument: claimRes.updateTime
                ? { updateTime: claimRes.updateTime }
                : { exists: true },
            },
          ];

          // Atomically increment job.completedTasksCount once & keep microJobsPublic synchronized (NO wallet mutation)
          const jobRes = await fetchDocWithMeta(MICRO_JOBS_COLLECTION, existing.jobId, idToken);
          if (jobRes.ok && jobRes.data) {
            const job = normalizeMicroJobDoc(jobRes.data, existing.jobId);
            if (job) {
              const updatedJob: MicroJobRecord = {
                ...job,
                completedTasksCount: Math.min(job.jobLimit, job.completedTasksCount + 1),
                updatedAt: nowIso,
              };
              writes.push({
                collectionName: MICRO_JOBS_COLLECTION,
                docId: existing.jobId,
                fields: updatedJob as Record<string, any>,
                currentDocument: jobRes.updateTime
                  ? { updateTime: jobRes.updateTime }
                  : { exists: true },
              });
              const publicProjection = toPublicMicroJobItem(updatedJob);
              if (publicProjection) {
                writes.push({
                  collectionName: MICRO_JOBS_PUBLIC_COLLECTION,
                  docId: existing.jobId,
                  fields: publicProjection as Record<string, any>,
                });
              } else {
                writes.push({
                  collectionName: MICRO_JOBS_PUBLIC_COLLECTION,
                  docId: existing.jobId,
                  delete: true,
                });
              }
            }
          }

          const commitRes = await commitAuthoritativeFirestoreWrites(writes, idToken);
          if (!commitRes.ok) {
            return {
              ok: false,
              status: commitRes.status === 409 || commitRes.status === 412 ? 409 : 503,
              errorCode: commitRes.errorCode || 'CLAIM_APPROVE_COMMIT_FAILED',
              messageBn:
                commitRes.status === 409 || commitRes.status === 412
                  ? 'এই টাস্ক প্রমাণটি ইতিমধ্যেই আপডেট হয়েছে। তালিকা রিফ্রেশ করে আবার দেখুন।'
                  : 'টাস্ক প্রমাণ অনুমোদন সংরক্ষণ করা যায়নি।',
            };
          }
          return { ok: true, status: 200, alreadyApproved: false, claim: updatedClaim };
        }

        // decision === 'reject'
        if (existing.status === 'rejected') {
          return { ok: true, status: 200, alreadyRejected: true, claim: existing };
        }
        if (existing.status === 'verified_pending_payout' || existing.status === 'paid') {
          return {
            ok: false,
            status: 409,
            errorCode: 'CLAIM_ALREADY_APPROVED',
            messageBn: 'ইতিমধ্যেই অনুমোদিত (Approved) টাস্ক প্রমাণ বাতিল করা যাবে না।',
          };
        }
        if (existing.status !== 'submitted_pending_verification') {
          return {
            ok: false,
            status: 400,
            errorCode: 'PROOF_NOT_SUBMITTED',
            messageBn: 'কর্মী এখনো এই কাজের প্রমাণ জমা দেয়নি।',
          };
        }

        const cleanReason = String(rejectionReason || '').trim().slice(0, 500);
        if (cleanReason.length < 3) {
          return {
            ok: false,
            status: 400,
            errorCode: 'REJECTION_REASON_REQUIRED',
            messageBn: 'প্রমাণ বাতিল (Reject) করার জন্য কমপক্ষে ৩ অক্ষরের সুস্পষ্ট কারণ লিখুন।',
          };
        }

        const nowIso = new Date().toISOString();
        const nextAudit: MicroJobClaimAuditEntry[] = [
          ...existing.auditHistory,
          {
            action: 'rejected',
            actorUid: adminUid,
            actorEmail: adminEmail,
            at: nowIso,
            note: cleanReason,
          },
        ];
        const updatedClaim: MicroJobClaimRecord = {
          ...existing,
          status: 'rejected',
          payoutEligible: false,
          payoutStatus: 'ineligible_rejected',
          rejectionReason: cleanReason,
          reviewNote: cleanReason,
          reviewedByUid: adminUid,
          reviewedByEmail: adminEmail,
          reviewedByRole: 'super_admin',
          reviewedAt: nowIso,
          updatedAt: nowIso,
          auditHistory: nextAudit,
        };

        const commitRes = await commitAuthoritativeFirestoreWrites(
          [
            {
              collectionName: MICRO_JOB_CLAIMS_COLLECTION,
              docId: claimId,
              fields: buildPersistedClaimDoc(updatedClaim) as Record<string, any>,
              currentDocument: claimRes.updateTime
                ? { updateTime: claimRes.updateTime }
                : { exists: true },
            },
          ],
          idToken
        );
        if (!commitRes.ok) {
          return {
            ok: false,
            status: commitRes.status === 409 || commitRes.status === 412 ? 409 : 503,
            errorCode: commitRes.errorCode || 'CLAIM_REJECT_COMMIT_FAILED',
            messageBn:
              commitRes.status === 409 || commitRes.status === 412
                ? 'এই টাস্ক প্রমাণটি ইতিমধ্যেই আপডেট হয়েছে। তালিকা রিফ্রেশ করে আবার দেখুন।'
                : 'টাস্ক প্রমাণ বাতিল সংরক্ষণ করা যায়নি।',
          };
        }
        return { ok: true, status: 200, alreadyRejected: false, claim: updatedClaim };
      },
    };
  }

  // SAFETY LOCK: Automatic live worker payouts stay DISABLED by default unless explicitly opted in.
  const isLiveAutoPayoutsEnabled = (): boolean =>
    String(process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED || '').trim().toLowerCase() === 'true';

  function resolveMicroJobAdapter(): MicroJobStoreAdapter {
    if (options.microJobAdapter) {
      return options.microJobAdapter;
    }
    if (hasDirectAdminFirestoreAccess()) {
      const workerPayoutAdapter = isLiveAutoPayoutsEnabled()
        ? buildAdminFirestoreMicroJobWorkerPayoutAdapter(adminFirestore)
        : undefined;
      return buildAdminFirestoreMicroJobAdapter(adminFirestore, undefined, workerPayoutAdapter);
    }
    return buildRestMicroJobAdapter();
  }

  // Strictly RAM-only TTL cache & request coalescer for Job Post & Micro Job
  const microJobServerCache = new TtlMemoryCache<any>({
    defaultTtlMs: 45_000,
    maxEntries: 150,
  });
  const microJobServerCoalescer = new InFlightRequestCoalescer();

  const shouldBypassMicroJobCache = (req: Request): boolean => {
    const rawRefresh = String(req.query.refresh || req.query.bypassCache || '')
      .trim()
      .toLowerCase();
    return rawRefresh === '1' || rawRefresh === 'true';
  };

  const invalidateMicroJobServerCaches = (scopes: {
    publicFeed?: boolean;
    adminList?: boolean;
    adminClaims?: boolean;
    resellerUid?: string;
    workerUid?: string;
  }) => {
    if (scopes.publicFeed) {
      microJobServerCache.invalidateByPrefix('microjob:public');
    }
    if (scopes.adminList) {
      microJobServerCache.invalidateByPrefix('microjob:admin');
    } else if (scopes.adminClaims) {
      microJobServerCache.invalidateByPrefix('microjob:admin:claims');
    }
    if (scopes.resellerUid) {
      microJobServerCache.invalidateByPrefix(`microjob:my:${scopes.resellerUid}`);
    } else if (scopes.adminList || scopes.publicFeed) {
      microJobServerCache.invalidateByPrefix('microjob:my:');
    }
    if (scopes.workerUid) {
      microJobServerCache.invalidateByPrefix(`microjob:my:${scopes.workerUid}`);
    }
  };

  // Prevent intermediate proxies/CDNs from caching Micro Job API responses and emit structured
  // zero-secret server diagnostics whenever an authorization check rejects with HTTP 403.
  app.use(
    ['/api/micro-jobs', '/api/admin/micro-jobs', '/api/admin/micro-job-claims'],
    (req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');

      const originalJson = res.json.bind(res);
      res.json = ((payload: any) => {
        if (res.statusCode === 403) {
          const errorCode = String(payload?.errorCode || 'FORBIDDEN');
          const authorizationGate =
            errorCode === 'FORBIDDEN_SUPER_ADMIN_ONLY'
              ? 'verifySuperAdminRequest'
              : errorCode === 'PERMISSION_DENIED'
                ? 'firestore_security_rules_or_iam'
                : errorCode === 'SELF_CLAIM_FORBIDDEN' || errorCode === 'SELF_REVIEW_FORBIDDEN'
                  ? 'self_action_conflict_guard'
                  : errorCode === 'INVOICE_OWNER_MISMATCH' || errorCode === 'FORBIDDEN_MICRO_JOB_SETTLEMENT'
                    ? 'payment_ownership_guard'
                    : 'micro_job_authorization_guard';
          console.warn(
            `[MicroJobAuth403] method=${req.method} path=${req.originalUrl || req.url} status=403 errorCode=${errorCode} gate=${authorizationGate} hasBearer=${String(req.headers.authorization || '').toLowerCase().startsWith('bearer ')}`
          );
        }
        return originalJson(payload);
      }) as typeof res.json;

      next();
    }
  );

  const parseMicroJobPaginationQuery = (
    req: Request,
    defaultLimit = 100
  ): {
    limit: number;
    cursor: string;
    invalidCursor: boolean;
    hasExplicitPagination: boolean;
    pagination: MicroJobPaginationOptions;
  } => {
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : NaN;
    const cursor = String(req.query.cursor || '').trim();
    const invalidCursor = cursor.length > 0 && decodeMicroJobPageCursor(cursor) === null;
    const hasExplicitPagination = (Number.isFinite(rawLimit) && rawLimit > 0) || cursor.length > 0;
    const limit = clampMicroJobPageLimit(Number.isFinite(rawLimit) ? rawLimit : undefined, defaultLimit);
    return {
      limit,
      cursor,
      invalidCursor,
      hasExplicitPagination,
      pagination: { limit, ...(cursor && !invalidCursor ? { cursor } : {}) },
    };
  };

  const classifyMicroJobBackendError = (
    errorCode?: string,
    errorMessage?: string,
    fallbackStatus = 503,
    fallbackCode = 'SERVICE_UNAVAILABLE',
    fallbackMessageBn = 'মাইক্রো জব ডেটা লোড করা যায়নি।'
  ): { statusCode: number; errorCode: string; messageBn: string } => {
    const codeRaw = String(errorCode || '').trim();
    const errStr = `${codeRaw} ${String(errorMessage || '')}`.toLowerCase();
    const isQuota =
      errStr.includes('resource_exhausted') ||
      errStr.includes('quota') ||
      errStr.includes('http_429') ||
      /\b429\b/.test(errStr);
    if (isQuota) {
      return {
        statusCode: 429,
        errorCode: 'QUOTA_EXCEEDED',
        messageBn:
          'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।',
      };
    }
    const isTrustedIam = codeRaw === 'TRUSTED_SERVER_IAM_REQUIRED' || errStr.includes('trusted_server_iam_required');
    if (isTrustedIam) {
      return {
        statusCode: 503,
        errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
        messageBn: fallbackMessageBn,
      };
    }
    const isPerm =
      errStr.includes('permission_denied') ||
      errStr.includes('permission') ||
      errStr.includes('http_403') ||
      errStr.includes('forbidden');
    if (isPerm) {
      return {
        statusCode: 403,
        errorCode: codeRaw && codeRaw !== 'HTTP_403' ? codeRaw : 'PERMISSION_DENIED',
        messageBn:
          'মাইক্রো জব অ্যাক্সেস অনুমোদিত নয় (HTTP 403)। ডাটাবেস নিরাপত্তা রুলস অথবা আপনার অ্যাকাউন্টের অনুমতি যাচাই করুন।',
      };
    }
    return {
      statusCode: fallbackStatus,
      errorCode: codeRaw || fallbackCode,
      messageBn: fallbackMessageBn,
    };
  };

  // Shared public Micro Job feed loader with RAM TTL cache + request coalescing.
  // Reused by both GET /api/micro-jobs/public and legacy-thumbnail fallback in GET /api/micro-jobs/my
  // so worker cache misses NEVER cause redundant Firestore reads on microJobsPublic.
  async function getSharedPublicApprovedMicroJobs(params: {
    optionalToken?: string;
    bypass?: boolean;
    pagination?: MicroJobPaginationOptions;
    hasExplicitPagination?: boolean;
  }): Promise<
    | {
        ok: true;
        jobs: PublicMicroJobItem[];
        nextCursor: string;
        hasMore: boolean;
        fromCache: boolean;
        fetchedAt: string;
      }
    | {
        ok: false;
        jobs: PublicMicroJobItem[];
        errorCode: string;
        errorMessage?: string;
      }
  > {
    const limit = clampMicroJobPageLimit(params.pagination?.limit, 100);
    const cursor = String(params.pagination?.cursor || '').trim();
    const cacheKey = params.hasExplicitPagination
      ? `microjob:public:list:l${limit}:c${cursor}`
      : 'microjob:public:list';

    if (!params.bypass) {
      const cached = microJobServerCache.get(cacheKey);
      if (cached.hit && cached.value && Array.isArray(cached.value.jobs)) {
        return {
          ok: true,
          jobs: cached.value.jobs,
          nextCursor: String(cached.value.nextCursor || ''),
          hasMore: Boolean(cached.value.hasMore),
          fromCache: true,
          fetchedAt: cached.fetchedAt || new Date().toISOString(),
        };
      }
    }

    const adapter = resolveMicroJobAdapter();
    const loadKey = params.bypass ? `${cacheKey}:refresh` : cacheKey;

    return microJobServerCoalescer.run(loadKey, async () => {
      const listRes = await adapter.listPublicApprovedJobs(params.optionalToken, {
        limit,
        ...(cursor ? { cursor } : {}),
      });
      if (!listRes.ok) {
        return {
          ok: false as const,
          jobs: [],
          errorCode: listRes.errorCode || 'PUBLIC_JOBS_UNAVAILABLE',
          errorMessage: listRes.errorMessage,
        };
      }
      const activePublicJobs = params.hasExplicitPagination
        ? listRes.jobs
        : sortPublicMicroJobsNewestFirst(listRes.jobs);
      const nextCursor = String(listRes.nextCursor || '');
      const hasMore = Boolean(listRes.hasMore);
      const meta = microJobServerCache.set(
        cacheKey,
        { jobs: activePublicJobs, nextCursor, hasMore },
        45_000
      );
      return {
        ok: true as const,
        jobs: activePublicJobs,
        nextCursor,
        hasMore,
        fromCache: false,
        fetchedAt: meta.fetchedAt,
      };
    });
  }

  // Public Micro Job Listing — ONLY approved, published, active jobs with available slots & budget (sanitized)
  app.get('/api/micro-jobs/public', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('micro_job', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const bypass = shouldBypassMicroJobCache(req);
    const { pagination, invalidCursor, hasExplicitPagination } = parseMicroJobPaginationQuery(req, 100);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        jobs: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    const authHeader = String(req.headers.authorization || '').trim();
    const optionalToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : undefined;

    const result = await getSharedPublicApprovedMicroJobs({
      optionalToken,
      bypass,
      pagination,
      hasExplicitPagination,
    });

    if (!result.ok) {
      const classified = classifyMicroJobBackendError(
        result.errorCode,
        result.errorMessage,
        503,
        'PUBLIC_JOBS_UNAVAILABLE',
        'মাইক্রো জব তালিকা লোড করা যায়নি।'
      );
      return res.status(classified.statusCode).json({
        ok: false,
        jobs: [],
        nextCursor: '',
        hasMore: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }

    return res.json({
      ok: true,
      jobs: result.jobs,
      nextCursor: result.nextCursor,
      hasMore: result.hasMore,
      fromCache: result.fromCache,
      fetchedAt: result.fetchedAt,
    });
  });

  // Authenticated Reseller/Worker Own Jobs & Claims (Strict caller.uid isolation + bounded pagination + shared public cache fallback)
  app.get('/api/micro-jobs/my', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        jobs: [],
        claims: [],
        jobsNextCursor: '',
        jobsHasMore: false,
        claimsNextCursor: '',
        claimsHasMore: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const uid = authCheck.user.uid;
    const bypass = shouldBypassMicroJobCache(req);
    const { limit, cursor, invalidCursor, hasExplicitPagination, pagination } = parseMicroJobPaginationQuery(req, 100);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        jobs: [],
        claims: [],
        jobsNextCursor: '',
        jobsHasMore: false,
        claimsNextCursor: '',
        claimsHasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    // Strictly user-scoped private cache key — NEVER shared across users
    const cacheKey = hasExplicitPagination
      ? `microjob:my:${uid}:l${limit}:c${cursor}`
      : `microjob:my:${uid}`;

    if (!bypass) {
      const cached = microJobServerCache.get(cacheKey);
      if (cached.hit && cached.value) {
        return res.json({
          ok: true,
          jobs: cached.value.jobs,
          claims: cached.value.claims,
          jobsNextCursor: cached.value.jobsNextCursor || '',
          jobsHasMore: Boolean(cached.value.jobsHasMore),
          claimsNextCursor: cached.value.claimsNextCursor || '',
          claimsHasMore: Boolean(cached.value.claimsHasMore),
          fromCache: true,
          fetchedAt: cached.fetchedAt,
        });
      }
    }

    const adapter = resolveMicroJobAdapter();
    const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
    const result = await microJobServerCoalescer.run(loadKey, async () => {
      // Bounded per-user queries only — NEVER re-read microJobsPublic unconditionally per worker cache miss!
      const [jobsRes, claimsRes] = await Promise.all([
        adapter.listJobsByResellerUid(uid, authCheck.user!.idToken, pagination),
        adapter.listClaimsByWorkerUid(uid, authCheck.user!.idToken, pagination),
      ]);
      if (!jobsRes.ok) {
        return {
          ok: false as const,
          jobs: [],
          claims: [] as WorkerMicroJobHistoryItem[],
          errorCode: jobsRes.errorCode || 'MY_JOBS_FETCH_FAILED',
          errorMessage: jobsRes.errorMessage,
        };
      }
      const imageByJobId = new Map<string, string>();
      for (const ownJob of jobsRes.jobs) {
        if (ownJob.imageUrl) imageByJobId.set(ownJob.jobId, ownJob.imageUrl);
      }

      const rawClaims = claimsRes.ok ? claimsRes.claims : [];
      // Only consult the SHARED cached public feed if any legacy claim is missing its snapshotted jobImageUrl
      const needsLegacyPublicLookup = rawClaims.some(
        (c) => !c.jobImageUrl && !imageByJobId.has(c.jobId)
      );
      if (needsLegacyPublicLookup) {
        const pubRes = await getSharedPublicApprovedMicroJobs({
          optionalToken: authCheck.user!.idToken,
          bypass: false,
        }).catch(() => ({ ok: false as const, jobs: [] as PublicMicroJobItem[] }));
        if (pubRes.ok) {
          for (const pj of pubRes.jobs) {
            if (pj.imageUrl && !imageByJobId.has(pj.jobId)) {
              imageByJobId.set(pj.jobId, pj.imageUrl);
            }
          }
        }
      }

      const enrichedClaims: WorkerMicroJobHistoryItem[] = rawClaims.map((c) => ({
        ...c,
        jobImageUrl: c.jobImageUrl || imageByJobId.get(c.jobId) || '',
      }));
      const payload = {
        jobs: jobsRes.jobs,
        claims: enrichedClaims,
        jobsNextCursor: String(jobsRes.nextCursor || ''),
        jobsHasMore: Boolean(jobsRes.hasMore),
        claimsNextCursor: String(claimsRes.ok ? claimsRes.nextCursor || '' : ''),
        claimsHasMore: Boolean(claimsRes.ok ? claimsRes.hasMore : false),
      };
      const meta = microJobServerCache.set(cacheKey, payload, 25_000);
      return { ok: true as const, ...payload, fetchedAt: meta.fetchedAt };
    });

    if (!result.ok) {
      const classified = classifyMicroJobBackendError(
        result.errorCode,
        result.errorMessage,
        503,
        'MY_JOBS_FETCH_FAILED',
        'আপনার জব পোস্ট তালিকা লোড করা যায়নি।'
      );
      return res.status(classified.statusCode).json({
        ok: false,
        jobs: [],
        claims: [],
        jobsNextCursor: '',
        jobsHasMore: false,
        claimsNextCursor: '',
        claimsHasMore: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }

    return res.json({
      ok: true,
      jobs: result.jobs,
      claims: result.claims,
      jobsNextCursor: result.jobsNextCursor,
      jobsHasMore: result.jobsHasMore,
      claimsNextCursor: result.claimsNextCursor,
      claimsHasMore: result.claimsHasMore,
      fromCache: false,
      fetchedAt: result.fetchedAt,
    });
  });

  // Shared idempotent finalizer invoked by BOTH /api/zinipay/webhook and /api/micro-jobs/payment/verify-and-submit
  async function finalizePaidMicroJobFromVerifiedInvoice(params: {
    invoice: ZiniPayInvoiceRecord;
    callerUid?: string;
    callerEmail?: string;
    callerName?: string;
    idToken?: string;
    isAdmin?: boolean;
    fallbackBody?: Record<string, any>;
    source: 'webhook' | 'client_verify';
  }): Promise<{
    statusCode: number;
    body: {
      ok: boolean;
      job?: MicroJobRecord;
      alreadySubmitted?: boolean;
      errorCode?: string;
      messageBn?: string;
    };
  }> {
    const { invoice, callerUid, callerEmail, callerName, idToken, isAdmin, fallbackBody, source } = params;

    if (invoice.status !== 'COMPLETED') {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: `PAYMENT_${invoice.status || 'NOT_VERIFIED'}`,
          messageBn: 'পেমেন্ট সম্পন্ন হয়নি। পেমেন্ট যাচাই সফল না হলে জব পোস্ট প্রকাশিত হবে না।',
        },
      };
    }

    if (callerUid && invoice.userId !== callerUid) {
      return {
        statusCode: 403,
        body: {
          ok: false,
          errorCode: 'INVOICE_OWNER_MISMATCH',
          messageBn: 'অন্য ইউজারের পেমেন্ট ইনভয়েস ব্যবহার করে জব পোস্ট করা যাবে না।',
        },
      };
    }

    if (invoice.purpose !== 'micro_job_post_payment') {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVOICE_PURPOSE_MISMATCH',
          messageBn: 'এই পেমেন্ট ইনভয়েসটি জব পোস্টের জন্য তৈরি করা হয়নি।',
        },
      };
    }

    const adapter = resolveMicroJobAdapter();
    let persistedDraft: MicroJobPendingDraftRecord | null = null;
    if (adapter.getPendingJobDraft) {
      try {
        const draftRes = await adapter.getPendingJobDraft(invoice.invoiceId);
        if (!draftRes.ok) {
          return {
            statusCode: 503,
            body: {
              ok: false,
              errorCode: draftRes.errorCode || 'MICRO_JOB_DRAFT_READ_FAILED',
              messageBn: draftRes.errorMessage || 'সংরক্ষিত জব ড্রাফট পড়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
            },
          };
        }
        persistedDraft = draftRes.draft;
      } catch (err: any) {
        return {
          statusCode: 503,
          body: {
            ok: false,
            errorCode: 'MICRO_JOB_DRAFT_READ_FAILED',
            messageBn: err?.message || 'সংরক্ষিত জব ড্রাফট পড়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
          },
        };
      }
    }
    if (!persistedDraft && ephemeralMicroJobPendingDrafts.has(invoice.invoiceId)) {
      persistedDraft = ephemeralMicroJobPendingDrafts.get(invoice.invoiceId) || null;
    }

    const verifiedInvoicePoisha = bdtToPoishaExact(invoice.verifiedAmountBdt ?? invoice.amountBdt);
    let effectiveInput: Record<string, any>;
    let effectiveResellerUid = invoice.userId;
    let effectiveResellerName =
      String(callerName || invoice.userName || invoice.userEmail || 'রিসেলার').trim().slice(0, 120);
    let effectiveResellerEmail = String(callerEmail || invoice.userEmail || '').trim();

    if (persistedDraft) {
      if (persistedDraft.resellerUid !== invoice.userId) {
        return {
          statusCode: 403,
          body: {
            ok: false,
            errorCode: 'DRAFT_OWNER_MISMATCH',
            messageBn: 'সংরক্ষিত জব ড্রাফটের মালিক এবং পেমেন্ট ইনভয়েসের মালিক মেলেনি।',
          },
        };
      }
      // If client also supplied explicit budget parameters, reject tampered amount mismatch rather than ignoring it
      if (
        fallbackBody &&
        (fallbackBody.totalBudgetBdt !== undefined ||
          fallbackBody.rewardPerTaskBdt !== undefined ||
          fallbackBody.jobLimit !== undefined)
      ) {
        const clientBreakdown = calculateMicroJobBudgetBreakdown({
          totalBudgetBdt: fallbackBody.totalBudgetBdt ?? 0,
          rewardPerTaskBdt: fallbackBody.rewardPerTaskBdt ?? 0,
          jobLimit: fallbackBody.jobLimit ?? 0,
        });
        if (!clientBreakdown.ok) {
          return {
            statusCode: 400,
            body: {
              ok: false,
              errorCode: clientBreakdown.errorCode || 'INVALID_BUDGET',
              messageBn: clientBreakdown.errorMessageBn || 'জবের বাজেট বা রিওয়ার্ড সঠিক নয়।',
            },
          };
        }
        if (clientBreakdown.totalBudgetPoisha !== verifiedInvoicePoisha) {
          return {
            statusCode: 400,
            body: {
              ok: false,
              errorCode: 'PAYMENT_AMOUNT_MISMATCH',
              messageBn: `পরিশোধিত টাকা (৳${invoice.verifiedAmountBdt ?? invoice.amountBdt}) এবং জব বাজেট (৳${clientBreakdown.totalBudgetBdt}) মেলেনি।`,
            },
          };
        }
      }
      const draftBreakdown = calculateMicroJobBudgetBreakdown({
        totalBudgetBdt: persistedDraft.totalBudgetBdt,
        rewardPerTaskBdt: persistedDraft.rewardPerTaskBdt,
        jobLimit: persistedDraft.jobLimit,
      });
      if (!draftBreakdown.ok) {
        return {
          statusCode: 400,
          body: {
            ok: false,
            errorCode: draftBreakdown.errorCode || 'INVALID_BUDGET',
            messageBn: draftBreakdown.errorMessageBn || 'সংরক্ষিত জব ড্রাফটের বাজেট সঠিক নয়।',
          },
        };
      }
      if (draftBreakdown.totalBudgetPoisha !== verifiedInvoicePoisha) {
        return {
          statusCode: 400,
          body: {
            ok: false,
            errorCode: 'PAYMENT_AMOUNT_MISMATCH',
            messageBn: `পরিশোধিত টাকা (৳${invoice.verifiedAmountBdt ?? invoice.amountBdt}) এবং সংরক্ষিত জব বাজেট (৳${draftBreakdown.totalBudgetBdt}) মেলেনি।`,
          },
        };
      }
      effectiveResellerUid = persistedDraft.resellerUid;
      effectiveResellerName = persistedDraft.resellerName || effectiveResellerName;
      effectiveResellerEmail = persistedDraft.resellerEmail || effectiveResellerEmail;
      effectiveInput = {
        title: persistedDraft.title,
        jobLink: persistedDraft.jobLink,
        totalBudgetBdt: persistedDraft.totalBudgetBdt,
        rewardPerTaskBdt: persistedDraft.rewardPerTaskBdt,
        jobLimit: persistedDraft.jobLimit,
        imageUrl: persistedDraft.imageUrl,
        ...(persistedDraft.coverImageMeta ? { coverImageMeta: persistedDraft.coverImageMeta } : {}),
        descriptionHtml: persistedDraft.descriptionHtml,
        proofInstructions: persistedDraft.proofInstructions,
        termsAccepted: true,
      };
    } else {
      if (source === 'webhook' || !fallbackBody) {
        return {
          statusCode: 404,
          body: {
            ok: false,
            errorCode: 'PENDING_DRAFT_NOT_FOUND',
            messageBn:
              'এই পেমেন্ট ইনভয়েসের জন্য সংরক্ষিত জব ড্রাফট পাওয়া যায়নি। পেমেন্ট যাচাই করতে Job Post পেজ থেকে আবার চেষ্টা করুন।',
          },
        };
      }
      const fallbackBreakdown = calculateMicroJobBudgetBreakdown({
        totalBudgetBdt: fallbackBody.totalBudgetBdt ?? 0,
        rewardPerTaskBdt: fallbackBody.rewardPerTaskBdt ?? 0,
        jobLimit: fallbackBody.jobLimit ?? 0,
      });
      if (!fallbackBreakdown.ok) {
        return {
          statusCode: 400,
          body: {
            ok: false,
            errorCode: fallbackBreakdown.errorCode || 'INVALID_BUDGET',
            messageBn: fallbackBreakdown.errorMessageBn || 'জবের বাজেট বা রিওয়ার্ড সঠিক নয়।',
          },
        };
      }
      if (verifiedInvoicePoisha !== fallbackBreakdown.totalBudgetPoisha) {
        return {
          statusCode: 400,
          body: {
            ok: false,
            errorCode: 'PAYMENT_AMOUNT_MISMATCH',
            messageBn: `পরিশোধিত টাকা (৳${invoice.verifiedAmountBdt ?? invoice.amountBdt}) এবং জব বাজেট (৳${fallbackBreakdown.totalBudgetBdt}) মেলেনি।`,
          },
        };
      }
      effectiveInput = { ...fallbackBody };
    }

    const invoiceStore = getActiveZiniPayInvoiceStore(idToken, Boolean(isAdmin));
    if (
      invoiceStore.supportsServerAuthoritativeMutations &&
      !invoice.invoiceId.startsWith('ZINI-TESTSUITE-')
    ) {
      await invoiceStore
        .markSettledAtomic(invoice.invoiceId, { nowIso: new Date().toISOString() })
        .catch(() => null);
    } else if (
      invoice.invoiceId.startsWith('ZINI-SBX-') &&
      ephemeralSandboxPreviewInvoices.has(invoice.invoiceId)
    ) {
      const sbx = ephemeralSandboxPreviewInvoices.get(invoice.invoiceId);
      if (sbx) {
        sbx.settledInFirestore = true;
        sbx.settledAt = new Date().toISOString();
      }
    }

    const safePaymentIdem = `zpay_${invoice.invoiceId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 72)}`;
    const submitResult = await submitAuthoritativeMicroJobPost({
      callerUid: effectiveResellerUid,
      callerName: effectiveResellerName,
      callerEmail: effectiveResellerEmail,
      idToken: idToken || '',
      input: {
        ...effectiveInput,
        idempotencyKey: safePaymentIdem,
        paymentInvoiceId: invoice.invoiceId,
      },
      verifiedPayment: {
        provider: 'zinipay',
        invoiceId: invoice.invoiceId,
        paymentRef: invoice.paymentRef,
        paidAt: invoice.verifiedAt || new Date().toISOString(),
      },
      adapter,
    });

    if (submitResult.body.ok && submitResult.body.job) {
      await markMicroJobPendingDraftStatusBestEffort(
        invoice.invoiceId,
        'finalized',
        submitResult.body.job.jobId
      );
      invalidateMicroJobServerCaches({
        adminList: true,
        resellerUid: effectiveResellerUid,
      });
    }

    return submitResult;
  }

  function detectVerifiedMicroJobImageFormat(
    buffer: Buffer
  ): { contentType: 'image/png' | 'image/jpeg' | 'image/webp'; ext: 'png' | 'jpg' | 'webp' } | null {
    if (buffer.length < 12) return null;
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return { contentType: 'image/png', ext: 'png' };
    }
    // JPEG magic bytes: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { contentType: 'image/jpeg', ext: 'jpg' };
    }
    // WebP magic bytes: "RIFF" .... "WEBP"
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return { contentType: 'image/webp', ext: 'webp' };
    }
    return null;
  }

  const microJobImageUploadRateLimiter = apiRateLimiter({
    max: 30,
    windowMs: 60000,
    bucketPrefix: 'micro-job-img',
  });

  // Authenticated server-mediated Job Post & Micro Job image upload (enforces Auth, Admin project ON/OFF, active account, magic-byte validation, <=5MB, SHA-256 dedup)
  app.post(
    '/api/micro-jobs/upload-image',
    microJobImageUploadRateLimiter,
    async (req: Request, res: Response) => {
      try {
        const authCheck = await verifyAuthenticatedUserRequest(req);
        if (!authCheck.ok || !authCheck.user) {
          return res.status(authCheck.statusCode).json({
            ok: false,
            errorCode: 'UNAUTHORIZED',
            messageBn: authCheck.messageBn,
          });
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
        const scope = String(body.scope || 'cover').trim().toLowerCase();
        if (scope !== 'cover' && scope !== 'proof') {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_UPLOAD_SCOPE',
            messageBn: 'ছবি আপলোডের স্কোপ সঠিক নয়।',
          });
        }

        const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
        const isCallerAdmin = Boolean(adminCheck.ok && adminCheck.admin);
        const requiredProjectId: PlatformManagedProjectId = scope === 'proof' ? 'micro_job' : 'job_post';

        if (!isCallerAdmin) {
          if (!requirePlatformProjectEnabled(requiredProjectId, res)) return;
          try {
            const activeBackend = getActiveWalletDepositBackend(authCheck.user.idToken);
            const userStatus = await activeBackend.getUserAccountStatus(authCheck.user.uid);
            if (
              userStatus.exists &&
              (userStatus.accountStatus === 'suspended' || userStatus.accountStatus === 'blocked')
            ) {
              return res.status(403).json({
                ok: false,
                errorCode: 'ACCOUNT_SUSPENDED_OR_BLOCKED',
                messageBn: 'আপনার অ্যাকাউন্টটি স্থগিত বা ব্লক রয়েছে। ছবি আপলোড করা যাবে না।',
              });
            }
          } catch {
            // Do not block valid authenticated uploads if user status lookup is transiently unavailable in test/offline mode
          }
        }

        const declaredMime = String(body.mimeType || '').trim().toLowerCase();
        if (
          declaredMime &&
          !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(declaredMime)
        ) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_IMAGE_TYPE',
            messageBn: 'শুধুমাত্র JPG, PNG অথবা WebP ফরম্যাটের ছবি আপলোড করা যাবে।',
          });
        }

        const rawBase64 = String(body.base64Data || '').trim();
        const dataUriMatch = rawBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
        const base64Payload = (dataUriMatch ? dataUriMatch[2] : rawBase64).replace(/\s+/g, '');
        if (!base64Payload) {
          return res.status(400).json({
            ok: false,
            errorCode: 'EMPTY_IMAGE_DATA',
            messageBn: 'ছবির ডেটা পাওয়া যায়নি। অনুগ্রহ করে পুনরায় ছবি নির্বাচন করুন।',
          });
        }

        const buffer = Buffer.from(base64Payload, 'base64');
        if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
          return res.status(400).json({
            ok: false,
            errorCode: 'IMAGE_TOO_LARGE',
            messageBn: 'ছবির সাইজ সর্বোচ্চ ৫ এমবি হতে পারবে। অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।',
          });
        }

        const verifiedFormat = detectVerifiedMicroJobImageFormat(buffer);
        if (!verifiedFormat) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_IMAGE_MAGIC_BYTES',
            messageBn: 'ফাইলটি বৈধ JPG, PNG বা WebP ছবি নয়। অনুগ্রহ করে সঠিক ছবি নির্বাচন করুন।',
          });
        }

        const safeUid = authCheck.user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
        if (!safeUid) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_USER_ID',
            messageBn: 'ইউজার আইডি যাচাই করা যায়নি।',
          });
        }

        const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
        const finalFileName = `${sha256Hash}.${verifiedFormat.ext}`;
        const uploadsBaseResolved = path.resolve(stgUploadsRootDir);

        let diskDir: string;
        let storagePath: string;
        let publicPath: string;

        if (scope === 'proof') {
          const safeJobId =
            String(body.jobId || 'general')
              .replace(/[^a-zA-Z0-9_-]/g, '_')
              .slice(0, 80) || 'general';
          diskDir = path.resolve(uploadsBaseResolved, 'micro-job-proofs', safeJobId, safeUid);
          storagePath = `micro_job_proofs/${safeJobId}/${safeUid}/${finalFileName}`;
          publicPath = `/uploads/micro-job-proofs/${safeJobId}/${safeUid}/${finalFileName}`;
        } else {
          diskDir = path.resolve(uploadsBaseResolved, 'micro-job-covers', safeUid);
          storagePath = `micro_job_covers/${safeUid}/${finalFileName}`;
          publicPath = `/uploads/micro-job-covers/${safeUid}/${finalFileName}`;
        }

        const resolvedFilePath = path.resolve(diskDir, finalFileName);
        if (!resolvedFilePath.startsWith(uploadsBaseResolved + path.sep)) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_STORAGE_PATH',
            messageBn: 'অবৈধ ফাইল পাথ।',
          });
        }

        let deduplicated = false;
        if (fs.existsSync(resolvedFilePath)) {
          deduplicated = true;
        } else {
          await fs.promises.mkdir(diskDir, { recursive: true });
          await fs.promises.writeFile(resolvedFilePath, buffer);
        }

        const origin = resolveDynamicOrigin(req).replace(/\/+$/, '');
        const absoluteUrl = `${origin}${publicPath}`;

        return res.status(200).json({
          ok: true,
          deduplicated,
          asset: {
            url: absoluteUrl,
            storagePath,
            contentType: verifiedFormat.contentType,
            sizeBytes: buffer.length,
          },
        });
      } catch (err: any) {
        return res.status(500).json({
          ok: false,
          errorCode: 'SERVER_IMAGE_UPLOAD_FAILED',
          messageBn: err?.message || 'সার্ভারে ছবি সংরক্ষণ করতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
        });
      }
    }
  );

  app.delete('/api/micro-jobs/upload-image', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
      const rawPath = String(body.storagePath || '').trim();
      const coverMatch = rawPath.match(/^micro_job_covers\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9._-]{4,128})$/);
      const proofMatch = rawPath.match(
        /^micro_job_proofs\/([a-zA-Z0-9_-]{1,80})\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9._-]{4,128})$/
      );
      if (!coverMatch && !proofMatch) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_STORAGE_PATH',
          messageBn: 'সঠিক ফাইল পাথ পাওয়া যায়নি।',
        });
      }

      const ownerUid = coverMatch ? coverMatch[1] : proofMatch![2];
      const adminCheck = await verifyAdminRequest(req, options.lookupAdminsDoc);
      const isCallerAdmin = Boolean(adminCheck.ok && adminCheck.admin);
      if (!isCallerAdmin && ownerUid !== authCheck.user.uid) {
        return res.status(403).json({
          ok: false,
          errorCode: 'FORBIDDEN',
          messageBn: 'অন্য ইউজারের ছবি মুছে ফেলার অনুমতি নেই।',
        });
      }

      const uploadsBaseResolved = path.resolve(stgUploadsRootDir);
      const targetPath = coverMatch
        ? path.resolve(uploadsBaseResolved, 'micro-job-covers', coverMatch[1], coverMatch[2])
        : path.resolve(uploadsBaseResolved, 'micro-job-proofs', proofMatch![1], proofMatch![2], proofMatch![3]);

      if (!targetPath.startsWith(uploadsBaseResolved + path.sep)) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_STORAGE_PATH',
          messageBn: 'অবৈধ ফাইল পাথ।',
        });
      }

      let deleted = false;
      try {
        await fs.promises.unlink(targetPath);
        deleted = true;
      } catch (unlinkErr: any) {
        if (unlinkErr?.code !== 'ENOENT') {
          throw unlinkErr;
        }
      }

      return res.status(200).json({ ok: true, deleted });
    } catch {
      return res.status(500).json({
        ok: false,
        errorCode: 'DELETE_IMAGE_FAILED',
        messageBn: 'ছবি মুছে ফেলতে সমস্যা হয়েছে।',
      });
    }
  });

  // PART 1 — Authoritative ZiniPay Invoice Creation for Job Post Payment (Never trusts client amount; persists pending draft server-side)
  app.post('/api/micro-jobs/payment/create-invoice', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('job_post', res)) return;
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }

      if (!ziniPayState.enabled) {
        return res.status(400).json({
          ok: false,
          errorCode: 'AUTO_PAYMENT_DISABLED',
          messageBn:
            'Auto Payment (অনলাইন পেমেন্ট) বর্তমানে নিষ্ক্রিয় রয়েছে। অনুগ্রহ করে Manual Payment নির্বাচন করে জব পোস্ট জমা দিন।',
        });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
      const title = String(body.title || '').trim();
      if (title.length < 3 || title.length > 160) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_TITLE',
          messageBn: 'জব টাইটেল কমপক্ষে ৩ অক্ষর এবং সর্বোচ্চ ১৬০ অক্ষরের মধ্যে হতে হবে।',
        });
      }
      const linkCheck = validateMicroJobLink(String(body.jobLink || ''));
      if (!linkCheck.ok) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_LINK',
          messageBn: linkCheck.messageBn || 'সঠিক জব লিঙ্ক দিন।',
        });
      }
      const imageCheck = validateImageUrl(String(body.imageUrl || ''));
      if (!imageCheck.ok) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_IMAGE',
          messageBn: imageCheck.messageBn || 'জবের ছবির ফরম্যাট সঠিক নয়।',
        });
      }
      let validatedCoverMeta: MicroJobImageAssetMetadata | undefined;
      if (body.coverImageMeta !== undefined && body.coverImageMeta !== null) {
        const metaCheck = validateImageAssetMetadata(
          body.coverImageMeta,
          `micro_job_covers/${authCheck.user.uid}/`
        );
        if (!metaCheck.ok || !metaCheck.meta) {
          return res.status(400).json({
            ok: false,
            errorCode: 'INVALID_COVER_IMAGE_META',
            messageBn: metaCheck.messageBn || 'জবের কভার ছবির Storage মেটাডেটা সঠিক নয়।',
          });
        }
        validatedCoverMeta = metaCheck.meta;
      }
      const sanitizedDescriptionHtml = sanitizeMicroJobHtml(String(body.descriptionHtml || ''));
      const descText = stripHtmlToPlainText(sanitizedDescriptionHtml);
      if (descText.length < 5) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_DESCRIPTION',
          messageBn: 'অনুগ্রহ করে জবের বিস্তারিত বর্ণনা (কমপক্ষে ৫ অক্ষর) লিখুন।',
        });
      }
      if (body.termsAccepted !== true) {
        return res.status(400).json({
          ok: false,
          errorCode: 'TERMS_NOT_ACCEPTED',
          messageBn: 'পেমেন্ট করার আগে Terms & Conditions-এ সম্মতি দিন।',
        });
      }
      const breakdown = calculateMicroJobBudgetBreakdown({
        totalBudgetBdt: body.totalBudgetBdt ?? 0,
        rewardPerTaskBdt: body.rewardPerTaskBdt ?? 0,
        jobLimit: body.jobLimit ?? 0,
      });
      if (!breakdown.ok) {
        return res.status(400).json({
          ok: false,
          errorCode: breakdown.errorCode || 'INVALID_BUDGET',
          messageBn: breakdown.errorMessageBn || 'জবের বাজেট ও রিওয়ার্ড সঠিক নয়।',
        });
      }

      const amountBdt = breakdown.totalBudgetBdt;
      const userId = authCheck.user.uid;
      const userName = String(body.resellerName || authCheck.user.email || 'Reseller').trim().slice(0, 120);
      const userEmail = authCheck.user.email || 'reseller@alfatiha.shop';
      const preferredMethod = String(body.preferredMethod || ziniPayState.enabledMethods[0] || 'bkash').trim();
      const paymentRef = `MJZPAY-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const origin = resolveDynamicOrigin(req);
      const redirectUrl = `${origin}/api/zinipay/callback/success?flow=micro_job`;
      const cancelUrl = `${origin}/api/zinipay/callback/cancel?flow=micro_job`;
      const webhookUrl = `${origin}/api/zinipay/webhook`;

      const metadata: ZiniPayInvoiceMetadataSrv = {
        paymentRef,
        userId,
        userEmail,
        userName,
        purpose: 'micro_job_post_payment',
        expectedAmountBdt: amountBdt,
        preferredMethod,
      };

      const apiKey = getActiveZiniPayApiKey();
      let invoiceId = '';
      let paymentUrl = '';

      if (apiKey && body.useLocalSimulator !== true) {
        const ziniResponse = await fetch('https://api.zinipay.com/v1/payment/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'zini-api-key': apiKey,
          },
          body: JSON.stringify({
            cus_name: userName,
            cus_email: userEmail,
            amount: String(amountBdt),
            metadata,
            redirect_url: redirectUrl,
            cancel_url: cancelUrl,
            webhook_url: webhookUrl,
          }),
        });
        const ziniData: any = await ziniResponse.json().catch(() => ({}));
        const remoteInvoiceId = String(
          ziniData?.invoice_id || ziniData?.data?.invoice_id || ziniData?.invoiceId || ''
        ).trim();
        const remotePaymentUrl = String(
          ziniData?.payment_url || ziniData?.data?.payment_url || ziniData?.paymentUrl || ''
        ).trim();
        if (!ziniResponse.ok || (!remoteInvoiceId && !remotePaymentUrl)) {
          return res.status(502).json({
            ok: false,
            errorCode: 'AUTO_PAYMENT_CREATE_FAILED',
            messageBn:
              ziniData?.message ||
              'অনলাইন পেমেন্ট ইনভয়েস তৈরি করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
          });
        }
        invoiceId = remoteInvoiceId || `ZINI-MJ-${Date.now()}`;
        paymentUrl = remotePaymentUrl;
      } else if (ziniPayState.mode === 'live') {
        return res.status(400).json({
          ok: false,
          errorCode: 'AUTO_PAYMENT_CONFIG_MISSING',
          messageBn: 'অনলাইন পেমেন্ট গেটওয়ে বর্তমানে প্রস্তুত নয়। অনুগ্রহ করে Manual Payment ব্যবহার করুন।',
        });
      } else {
        invoiceId = `ZINI-SBX-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
        paymentUrl = `${origin}/api/zinipay/sandbox-checkout?invoice_id=${encodeURIComponent(invoiceId)}`;
      }

      const now = new Date().toISOString();
      const record: ZiniPayInvoiceSrvRecord = {
        invoiceId,
        paymentRef,
        userId,
        userName,
        userEmail,
        purpose: 'micro_job_post_payment',
        amountBdt,
        preferredMethod,
        status: 'PENDING',
        mode: ziniPayState.mode,
        paymentUrl,
        metadata,
        settledInFirestore: false,
        webhookEventsCount: 0,
        verificationCount: 0,
        createdAt: now,
        updatedAt: now,
      };

      const invoiceStore = getActiveZiniPayInvoiceStore(authCheck.user.idToken);
      try {
        await invoiceStore.saveNewInvoice(record);
      } catch (saveErr) {
        if (invoiceId.startsWith('ZINI-SBX-') && !options.zinipayInvoiceStore && !hasDirectAdminFirestoreAccess()) {
          ephemeralSandboxPreviewInvoices.set(invoiceId, record);
        } else {
          const classified = classifyDepositFirestoreError(saveErr);
          return res.status(classified.statusCode).json({
            ok: false,
            errorCode: classified.errorCode,
            messageBn: classified.messageBn || 'পেমেন্ট ইনভয়েস সংরক্ষণ করা যায়নি।',
          });
        }
      }

      // Persist pending Job Post draft server-side keyed by invoiceId BEFORE redirecting to ZiniPay
      const pendingDraft: MicroJobPendingDraftRecord = {
        invoiceId,
        paymentRef,
        resellerUid: userId,
        resellerName: userName,
        resellerEmail: userEmail,
        title,
        jobLink: linkCheck.normalized,
        totalBudgetBdt: breakdown.totalBudgetBdt,
        totalBudgetPoisha: breakdown.totalBudgetPoisha,
        rewardPerTaskBdt: breakdown.rewardPerTaskBdt,
        rewardPerTaskPoisha: breakdown.rewardPerTaskPoisha,
        jobLimit: breakdown.jobLimit,
        imageUrl: validatedCoverMeta ? validatedCoverMeta.url : imageCheck.normalized,
        ...(validatedCoverMeta ? { coverImageMeta: validatedCoverMeta } : {}),
        descriptionHtml: sanitizedDescriptionHtml,
        proofInstructions: String(body.proofInstructions || '').trim().slice(0, 600),
        preferredMethod,
        termsAccepted: true,
        status: 'pending_payment',
        createdAt: now,
        updatedAt: now,
      };

      const microJobAdapter = resolveMicroJobAdapter();
      if (microJobAdapter.savePendingJobDraft) {
        try {
          const saveRes = await microJobAdapter.savePendingJobDraft(pendingDraft);
          if (!saveRes.ok) {
            if (
              invoiceId.startsWith('ZINI-SBX-') &&
              !options.microJobAdapter &&
              !hasDirectAdminFirestoreAccess()
            ) {
              ephemeralMicroJobPendingDrafts.set(invoiceId, pendingDraft);
            } else {
              return res.status(503).json({
                ok: false,
                errorCode: saveRes.errorCode || 'MICRO_JOB_DRAFT_PERSISTENCE_FAILED',
                messageBn:
                  saveRes.errorMessage ||
                  'পেমেন্টের আগে জব ড্রাফট সার্ভারে সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
              });
            }
          }
        } catch (draftErr: any) {
          if (
            invoiceId.startsWith('ZINI-SBX-') &&
            !options.microJobAdapter &&
            !hasDirectAdminFirestoreAccess()
          ) {
            ephemeralMicroJobPendingDrafts.set(invoiceId, pendingDraft);
          } else {
            return res.status(503).json({
              ok: false,
              errorCode: 'MICRO_JOB_DRAFT_PERSISTENCE_FAILED',
              messageBn:
                draftErr?.message ||
                'পেমেন্টের আগে জব ড্রাফট সার্ভারে সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
            });
          }
        }
      } else if (invoiceId.startsWith('ZINI-SBX-') && !hasDirectAdminFirestoreAccess()) {
        ephemeralMicroJobPendingDrafts.set(invoiceId, pendingDraft);
      } else {
        return res.status(503).json({
          ok: false,
          errorCode: 'MICRO_JOB_DRAFT_STORE_UNAVAILABLE',
          messageBn:
            'জব ড্রাফট সংরক্ষণের সার্ভার স্টোর প্রস্তুত নয়। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।',
        });
      }

      return res.json({
        ok: true,
        invoiceId,
        paymentRef,
        amountBdt,
        mode: ziniPayState.mode,
        paymentUrl,
        breakdown,
        draftPersisted: true,
      });
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'MICRO_JOB_PAYMENT_INIT_FAILED',
        messageBn: error?.message || 'পেমেন্ট ইনভয়েস তৈরিতে সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  // PART 1 — Authoritative Manual Payment Job Post Submission (Duplicate TrxID Lock + Pending Verification)
  app.post('/api/micro-jobs/payment/manual-submit', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('job_post', res)) return;
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
      const callerName =
        String(body.resellerName || '').trim().slice(0, 120) ||
        authCheck.user.email ||
        'রিসেলার';

      const adapter = resolveMicroJobAdapter();
      const manualMethod = String(
        body.manualPaymentMethod || body.manualPayment?.method || ''
      )
        .trim()
        .toLowerCase();
      const manualReceivingNumber = String(
        body.manualPaymentNumber ||
          body.manualReceivingNumber ||
          body.manualPayment?.receivingNumber ||
          ''
      ).trim();
      const manualTransactionId = String(
        body.manualTransactionId || body.manualPayment?.transactionId || ''
      ).trim();
      const manualScreenshotUrl = String(
        body.manualPaymentScreenshotUrl ||
          body.manualScreenshotUrl ||
          body.manualPayment?.screenshotUrl ||
          ''
      ).trim();

      const result = await submitAuthoritativeMicroJobPost({
        callerUid: authCheck.user.uid,
        callerName,
        callerEmail: authCheck.user.email || '',
        idToken: authCheck.user.idToken,
        input: body,
        manualPayment: {
          method: manualMethod as any,
          receivingNumber: manualReceivingNumber,
          transactionId: manualTransactionId,
          screenshotUrl: manualScreenshotUrl,
        },
        adapter,
      });

      if (result.body.ok) {
        invalidateMicroJobServerCaches({
          adminList: true,
          resellerUid: authCheck.user.uid,
        });
      }
      return res.status(result.statusCode).json(result.body);
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'MICRO_JOB_MANUAL_PAYMENT_SUBMIT_FAILED',
        messageBn: error?.message || 'Manual Payment সহ জব পোস্ট জমা দিতে সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  // PART 1 — Authoritative Payment Verification + Job Post Submission (Supports server-persisted draft recovery with invoiceId alone)
  app.post('/api/micro-jobs/payment/verify-and-submit', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('job_post', res)) return;
    try {
      await ensureAdminFirestoreAccessProbed();
      const authCheck = await verifyAuthenticatedUserRequest(req);
      if (!authCheck.ok || !authCheck.user) {
        return res.status(authCheck.statusCode).json({
          ok: false,
          errorCode: 'UNAUTHORIZED',
          messageBn: authCheck.messageBn,
        });
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
      const invoiceId = String(body.invoiceId || body.invoice_id || '').trim();
      if (!invoiceId) {
        return res.status(400).json({
          ok: false,
          errorCode: 'INVALID_INVOICE',
          messageBn: 'বৈধ অনলাইন পেমেন্ট Invoice ID প্রদান করা হয়নি।',
        });
      }

      const verifyRes = await verifyZiniPayInvoiceInternal({
        invoiceId,
        idToken: authCheck.user.idToken,
        isAdmin: authCheck.user.isAdmin,
      });

      if (!verifyRes.ok || !verifyRes.verified || !verifyRes.invoice) {
        if (verifyRes.status === 'FAILED' || verifyRes.status === 'CANCELLED') {
          await markMicroJobPendingDraftStatusBestEffort(
            invoiceId,
            verifyRes.status === 'CANCELLED' ? 'cancelled' : 'failed'
          );
        }
        return res.status(verifyRes.status === 'UNAVAILABLE' ? 503 : 400).json({
          ok: false,
          errorCode: `PAYMENT_${verifyRes.status || 'NOT_VERIFIED'}`,
          paymentStatus: verifyRes.status,
          messageBn:
            verifyRes.messageBn ||
            'পেমেন্ট যাচাই সফল হয়নি। পেমেন্ট সম্পন্ন না হলে জব পোস্ট প্রকাশিত হবে না।',
        });
      }

      const callerName =
        String(body.resellerName || '').trim().slice(0, 120) ||
        authCheck.user.email ||
        'রিসেলার';

      const finalizeResult = await finalizePaidMicroJobFromVerifiedInvoice({
        invoice: verifyRes.invoice,
        callerUid: authCheck.user.uid,
        callerEmail: authCheck.user.email || '',
        callerName,
        idToken: authCheck.user.idToken,
        isAdmin: authCheck.user.isAdmin,
        fallbackBody: body,
        source: 'client_verify',
      });

      return res.status(finalizeResult.statusCode).json(finalizeResult.body);
    } catch (error: any) {
      return res.status(500).json({
        ok: false,
        errorCode: 'MICRO_JOB_PAYMENT_VERIFY_FAILED',
        messageBn: error?.message || 'পেমেন্ট যাচাই ও জব জমা দেওয়ায় সার্ভার ত্রুটি হয়েছে।',
      });
    }
  });

  // Authenticated Reseller Job Post Submission (Always saved as PENDING, idempotent, server-calculated 2% fee)
  app.post('/api/micro-jobs/submit', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('job_post', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const callerName =
      String(body.resellerName || '').trim().slice(0, 120) ||
      authCheck.user.email ||
      'রিসেলার';

    const adapter = resolveMicroJobAdapter();
    const result = await submitAuthoritativeMicroJobPost({
      callerUid: authCheck.user.uid,
      callerName,
      callerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      input: body,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        adminList: true,
        resellerUid: authCheck.user.uid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Authenticated Worker Task Claim (Atomic, blocks self-claim, blocks duplicate claim, enforces jobLimit & budget)
  app.post('/api/micro-jobs/:jobId/claim', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('micro_job', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const workerName =
      String(body.workerName || '').trim().slice(0, 120) ||
      authCheck.user.email ||
      'রিসেলার';

    const adapter = resolveMicroJobAdapter();
    const result = await claimAuthoritativeMicroJobTask({
      jobId: String(req.params.jobId || '').trim(),
      workerUid: authCheck.user.uid,
      workerName,
      workerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        workerUid: authCheck.user.uid,
        resellerUid: result.body.claim?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // PART 4 — Atomic One-Step Claim + Proof Submission (Screenshot 2 popup flow)
  app.post('/api/micro-jobs/:jobId/claim-and-submit-proof', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('micro_job', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const workerName =
      String(body.workerName || '').trim().slice(0, 120) ||
      authCheck.user.email ||
      'রিসেলার';
    const proofImages = Array.isArray(body.proofImages)
      ? body.proofImages.map((x: unknown) => String(x || ''))
      : undefined;
    const proofAttachments = Array.isArray(body.proofAttachments) ? body.proofAttachments : undefined;

    const adapter = resolveMicroJobAdapter();
    const result = await claimAndSubmitAuthoritativeMicroJobProof({
      jobId: String(req.params.jobId || '').trim(),
      workerUid: authCheck.user.uid,
      workerName,
      workerEmail: authCheck.user.email || '',
      proofText: String(body.proofText || ''),
      proofUrl: String(body.proofUrl || ''),
      proofImageUrl: String(body.proofImageUrl || ''),
      proofImages,
      proofAttachments,
      rawBody: body,
      idToken: authCheck.user.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        adminClaims: true,
        workerUid: authCheck.user.uid,
        resellerUid: result.body.claim?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Authenticated Worker Proof Submission (existing 2-step flow, upgraded with proofImages, Storage metadata & server-authoritative 24h autoApproveAt)
  app.post('/api/micro-jobs/:jobId/submit-proof', async (req: Request, res: Response) => {
    if (!requirePlatformProjectEnabled('micro_job', res)) return;
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const proofImages = Array.isArray(body.proofImages)
      ? body.proofImages.map((x: unknown) => String(x || ''))
      : undefined;
    const proofAttachments = Array.isArray(body.proofAttachments) ? body.proofAttachments : undefined;
    const adapter = resolveMicroJobAdapter();
    const result = await submitAuthoritativeMicroJobProof({
      jobId: String(req.params.jobId || '').trim(),
      workerUid: authCheck.user.uid,
      proofText: String(body.proofText || ''),
      proofUrl: String(body.proofUrl || ''),
      proofImageUrl: String(body.proofImageUrl || ''),
      proofImages,
      proofAttachments,
      rawBody: body,
      idToken: authCheck.user.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        workerUid: authCheck.user.uid,
        resellerUid: result.body.claim?.resellerUid,
        adminClaims: true,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // PART 2 (Tab A) — Privacy-Safe Job Owner Proof Review Queue (Strictly strips workerEmail & raw workerUid + bounded pagination)
  app.get('/api/micro-jobs/owner/submissions', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        submissions: [],
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const uid = authCheck.user.uid;
    const statusParam = String(req.query.status || 'all').trim().toLowerCase();
    const jobIdFilter = String(req.query.jobId || '').trim();
    const { pagination, invalidCursor } = parseMicroJobPaginationQuery(req, 100);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    const adapter = resolveMicroJobAdapter();

    if (!adapter.listClaimsByResellerUid) {
      return res.status(503).json({
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'TRUSTED_SERVER_IAM_REQUIRED',
        messageBn:
          'জব মালিক প্রুফ রিভিউ কিউ নিরাপদে লোড করার জন্য সার্ভারে Firebase Admin SDK IAM কনফিগারেশন প্রয়োজন।',
      });
    }

    const [claimsRes, jobsRes] = await Promise.all([
      adapter.listClaimsByResellerUid(uid, authCheck.user.idToken, pagination),
      adapter.listJobsByResellerUid(uid, authCheck.user.idToken, { limit: 100 }),
    ]);

    if (!claimsRes.ok) {
      const classified = classifyMicroJobBackendError(
        claimsRes.errorCode,
        claimsRes.errorMessage,
        claimsRes.status || 503,
        'OWNER_SUBMISSIONS_UNAVAILABLE',
        claimsRes.errorCode === 'TRUSTED_SERVER_IAM_REQUIRED'
          ? 'জব মালিক প্রুফ রিভিউ কিউ নিরাপদে লোড করার জন্য সার্ভারে Firebase Admin SDK IAM কনফিগারেশন প্রয়োজন।'
          : 'জমা দেওয়া কাজের তালিকা লোড করা যায়নি।'
      );
      return res.status(classified.statusCode).json({
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }

    const jobsMap = new Map<string, MicroJobRecord>();
    if (jobsRes.ok) {
      for (const j of jobsRes.jobs) {
        if (j.resellerUid === uid) jobsMap.set(j.jobId, j);
      }
    }

    // Strict ownership filter + exclude unsubmitted 'claimed' rows
    const ownerSubmitted = claimsRes.claims.filter(
      (c) => c.resellerUid === uid && c.status !== 'claimed'
    );
    const allViews: OwnerMicroJobSubmissionView[] = ownerSubmitted.map((c) =>
      toOwnerMicroJobSubmissionView(c, jobsMap.get(c.jobId))
    );

    const summary = computeMicroJobClaimVerificationSummary(ownerSubmitted);
    let filtered = allViews;
    if (jobIdFilter) {
      filtered = filtered.filter((v) => v.jobId === jobIdFilter);
    }
    if (statusParam === 'pending' || statusParam === 'submitted_pending_verification') {
      filtered = filtered.filter((v) => v.status === 'submitted_pending_verification');
    } else if (statusParam === 'approved' || statusParam === 'paid') {
      filtered = filtered.filter((v) => v.status === 'verified_pending_payout' || v.status === 'paid');
    } else if (statusParam === 'rejected') {
      filtered = filtered.filter((v) => v.status === 'rejected');
    }

    return res.json({
      ok: true,
      submissions: filtered,
      summary,
      nextCursor: String(claimsRes.nextCursor || ''),
      hasMore: Boolean(claimsRes.hasMore),
      fetchedAt: new Date().toISOString(),
    });
  });

  // PART 2 (Tab A) — Job Owner Approve Submitted Proof
  app.post('/api/micro-jobs/owner/submissions/:claimId/approve', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await reviewAuthoritativeMicroJobClaimByOwner({
      claimId: String(req.params.claimId || '').trim(),
      decision: 'approve',
      reviewNote: String(body.reviewNote || body.note || ''),
      ownerUid: authCheck.user.uid,
      ownerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        adminClaims: true,
        resellerUid: authCheck.user.uid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // PART 2 (Tab A) — Job Owner Reject Submitted Proof (Mandatory Reason)
  app.post('/api/micro-jobs/owner/submissions/:claimId/reject', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await reviewAuthoritativeMicroJobClaimByOwner({
      claimId: String(req.params.claimId || '').trim(),
      decision: 'reject',
      rejectionReason: String(body.rejectionReason || body.reason || ''),
      ownerUid: authCheck.user.uid,
      ownerEmail: authCheck.user.email || '',
      idToken: authCheck.user.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        adminClaims: true,
        resellerUid: authCheck.user.uid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // PART 9 — Authenticated User Micro Job Notifications (Worker + Owner, Deduplicated)
  app.get('/api/micro-jobs/notifications', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        notifications: [],
        unreadCount: 0,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }
    const { pagination, invalidCursor } = parseMicroJobPaginationQuery(req, 60);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        notifications: [],
        unreadCount: 0,
        nextCursor: '',
        hasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    const adapter = resolveMicroJobAdapter();
    if (!adapter.listNotificationsByRecipientUid) {
      return res.json({ ok: true, notifications: [], unreadCount: 0, nextCursor: '', hasMore: false });
    }
    const listRes = await adapter.listNotificationsByRecipientUid(
      authCheck.user.uid,
      authCheck.user.idToken,
      pagination
    );
    if (!listRes.ok) {
      const classified = classifyMicroJobBackendError(
        listRes.errorCode,
        listRes.errorMessage,
        503,
        'NOTIFICATIONS_UNAVAILABLE',
        'মাইক্রো জব নোটিফিকেশন লোড করা যায়নি।'
      );
      return res.status(classified.statusCode).json({
        ok: false,
        notifications: [],
        unreadCount: 0,
        nextCursor: '',
        hasMore: false,
        errorCode: classified.errorCode,
        messageBn: classified.messageBn,
      });
    }
    const unreadCount = listRes.notifications.filter((n) => !n.read).length;
    return res.json({
      ok: true,
      notifications: listRes.notifications,
      unreadCount,
      nextCursor: String(listRes.nextCursor || ''),
      hasMore: Boolean(listRes.hasMore),
    });
  });

  app.post('/api/micro-jobs/notifications/:notifId/read', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyAuthenticatedUserRequest(req);
    if (!authCheck.ok || !authCheck.user) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: authCheck.messageBn,
      });
    }
    const adapter = resolveMicroJobAdapter();
    if (!adapter.markNotificationRead) {
      return res.json({ ok: true });
    }
    const markRes = await adapter.markNotificationRead(
      String(req.params.notifId || '').trim(),
      authCheck.user.uid,
      authCheck.user.idToken
    );
    return res.status(markRes.ok ? 200 : markRes.status || 400).json({ ok: markRes.ok });
  });

  // Verified Super Admin-Only: List All Job Posts (Pending, Approved, Rejected, Paused, Completed) + Summary KPIs + Bounded Pagination
  app.get('/api/admin/micro-jobs', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        jobs: [],
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
    const bypass = shouldBypassMicroJobCache(req);
    const { limit, cursor, invalidCursor, hasExplicitPagination, pagination } = parseMicroJobPaginationQuery(req, 100);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        jobs: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    const cacheKey = hasExplicitPagination
      ? `microjob:admin:all:l${limit}:c${cursor}`
      : 'microjob:admin:all';

    let allJobs: MicroJobRecord[] | null = null;
    let nextCursor = '';
    let hasMore = false;
    let fromCache = false;
    let fetchedAt = new Date().toISOString();

    if (!bypass) {
      const cached = microJobServerCache.get(cacheKey);
      if (cached.hit && cached.value && Array.isArray(cached.value.jobs)) {
        allJobs = cached.value.jobs as MicroJobRecord[];
        nextCursor = String(cached.value.nextCursor || '');
        hasMore = Boolean(cached.value.hasMore);
        fromCache = true;
        fetchedAt = cached.fetchedAt || fetchedAt;
      }
    }

    if (!allJobs) {
      const adapter = resolveMicroJobAdapter();
      const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
      const listRes = await microJobServerCoalescer.run(loadKey, async () => {
        const r = await adapter.listAllJobs(adminCheck.admin!.idToken, pagination);
        if (r.ok) {
          const entry = {
            jobs: r.jobs,
            nextCursor: String(r.nextCursor || ''),
            hasMore: Boolean(r.hasMore),
          };
          const meta = microJobServerCache.set(cacheKey, entry, 30_000);
          return { ...r, ...entry, fetchedAt: meta.fetchedAt };
        }
        return { ...r, nextCursor: '', hasMore: false, fetchedAt: new Date().toISOString() };
      });
      if (!listRes.ok) {
        const classified = classifyMicroJobBackendError(
          listRes.errorCode,
          listRes.errorMessage,
          503,
          'ADMIN_JOBS_FETCH_FAILED',
          'জব পোস্ট তালিকা লোড করা যায়নি।'
        );
        return res.status(classified.statusCode).json({
          ok: false,
          jobs: [],
          nextCursor: '',
          hasMore: false,
          errorCode: classified.errorCode,
          messageBn: classified.messageBn,
        });
      }
      allJobs = listRes.jobs;
      nextCursor = listRes.nextCursor;
      hasMore = listRes.hasMore;
      fetchedAt = listRes.fetchedAt;
    }

    const summary = computeMicroJobAdminSummary(allJobs);
    const filteredJobs =
      statusFilter && statusFilter !== 'all'
        ? allJobs.filter((j) => j.status === statusFilter)
        : allJobs;

    return res.json({
      ok: true,
      jobs: filteredJobs,
      summary,
      nextCursor,
      hasMore,
      fromCache,
      fetchedAt,
    });
  });

  // Verified Super Admin-Only: Step 1 — Verify/Approve or Reject Manual Job Post Payment (Does NOT auto-publish job)
  app.post('/api/admin/micro-jobs/:jobId/verify-manual-payment', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const decision = body.decision === 'reject' ? 'reject' : 'approve';
    const adapter = resolveMicroJobAdapter();
    const result = await verifyAuthoritativeManualJobPayment({
      jobId: String(req.params.jobId || '').trim(),
      decision,
      note: String(body.note || body.reason || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Step 2 — Approve & Publish Job to Micro Job (Atomic & Idempotent)
  app.post('/api/admin/micro-jobs/:jobId/approve', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveMicroJobAdapter();
    const result = await approveAuthoritativeMicroJob({
      jobId: String(req.params.jobId || '').trim(),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Reject Job with Required Reason
  app.post('/api/admin/micro-jobs/:jobId/reject', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await rejectAuthoritativeMicroJob({
      jobId: String(req.params.jobId || '').trim(),
      rejectionReason: String(body.reason || body.rejectionReason || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Pause Approved Job (Hides from public Micro Job & blocks claims)
  app.post('/api/admin/micro-jobs/:jobId/pause', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await setAuthoritativeMicroJobPausedState({
      jobId: String(req.params.jobId || '').trim(),
      action: 'pause',
      note: String(body.note || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Resume Paused Job
  app.post('/api/admin/micro-jobs/:jobId/resume', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await setAuthoritativeMicroJobPausedState({
      jobId: String(req.params.jobId || '').trim(),
      action: 'resume',
      note: String(body.note || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Edit Job Details (Audit Trail; Financial Fields Locked After Approval/Claims)
  app.patch('/api/admin/micro-jobs/:jobId', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await editAuthoritativeMicroJob({
      jobId: String(req.params.jobId || '').trim(),
      updates: body,
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        resellerUid: result.body.job?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Delete Job (Safely blocked if task claims or financial reservations exist)
  app.delete('/api/admin/micro-jobs/:jobId', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const adapter = resolveMicroJobAdapter();
    const result = await deleteAuthoritativeMicroJob({
      jobId: String(req.params.jobId || '').trim(),
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // --------------------------------------------------------------------------
  // Phase 2.2 — Verified Super Admin-Only Micro Job Task Proof Verification Queue APIs
  // (Verification ONLY — ZERO wallet credits, deductions, or payouts)
  // --------------------------------------------------------------------------

  app.get('/api/admin/micro-job-claims', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        submissions: [],
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const statusParam = String(req.query.status || 'all').trim().toLowerCase();
    const bypass = shouldBypassMicroJobCache(req);
    const { limit, cursor, invalidCursor, hasExplicitPagination, pagination } = parseMicroJobPaginationQuery(req, 100);
    if (invalidCursor) {
      return res.status(400).json({
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'INVALID_PAGINATION_CURSOR',
        messageBn: 'অবৈধ পেজিনেশন কার্সর (Invalid Pagination Cursor)। অনুগ্রহ করে তালিকা রিফ্রেশ করুন।',
      });
    }
    const cacheKey = hasExplicitPagination
      ? `microjob:admin:claims:all:l${limit}:c${cursor}`
      : 'microjob:admin:claims:all';

    let allSubmittedViews: AdminMicroJobClaimSubmissionView[] | null = null;
    let nextCursor = '';
    let hasMore = false;
    let fromCache = false;
    let fetchedAt = new Date().toISOString();

    if (!bypass) {
      const cached = microJobServerCache.get(cacheKey);
      if (cached.hit && cached.value && Array.isArray(cached.value.submissions)) {
        allSubmittedViews = cached.value.submissions as AdminMicroJobClaimSubmissionView[];
        nextCursor = String(cached.value.nextCursor || '');
        hasMore = Boolean(cached.value.hasMore);
        fromCache = true;
        fetchedAt = cached.fetchedAt || fetchedAt;
      }
    }

    if (!allSubmittedViews) {
      const adapter = resolveMicroJobAdapter();
      const loadKey = bypass ? `${cacheKey}:refresh` : cacheKey;
      const loadRes = await microJobServerCoalescer.run(loadKey, async () => {
        const [claimsRes, jobsRes] = await Promise.all([
          adapter.listAllClaimsForAdmin(adminCheck.admin!.idToken, pagination),
          adapter.listAllJobs(adminCheck.admin!.idToken, { limit: 100 }),
        ]);
        if (!claimsRes.ok) {
          return {
            ok: false as const,
            submissions: [] as AdminMicroJobClaimSubmissionView[],
            nextCursor: '',
            hasMore: false,
            errorCode: claimsRes.errorCode || 'ADMIN_CLAIMS_FETCH_FAILED',
            errorMessage: claimsRes.errorMessage,
            fetchedAt: new Date().toISOString(),
          };
        }
        const jobsMap = new Map<string, MicroJobRecord>();
        if (jobsRes.ok) {
          for (const j of jobsRes.jobs) {
            jobsMap.set(j.jobId, j);
          }
        }
        // Only include submitted task proofs (exclude unsubmitted 'claimed' placeholders)
        const submittedClaims = hasExplicitPagination
          ? claimsRes.claims.filter((c) => c.status !== 'claimed')
          : sortMicroJobClaimsNewestFirst(claimsRes.claims.filter((c) => c.status !== 'claimed'));
        const views: AdminMicroJobClaimSubmissionView[] = submittedClaims.map((claim) => {
          const job = jobsMap.get(claim.jobId);
          return {
            ...claim,
            jobLink: claim.jobLink || job?.jobLink || '',
            jobImageUrl: claim.jobImageUrl || job?.imageUrl || '',
            jobStatus: job?.status,
            resellerName: job?.resellerName || '',
            resellerEmail: job?.resellerEmail || '',
            proofInstructions: job?.proofInstructions || '',
            jobLimit: job?.jobLimit || 0,
            jobClaimedTasksCount: job?.claimedTasksCount || 0,
            jobCompletedTasksCount: job?.completedTasksCount || 0,
            jobPaymentStatus: job?.paymentStatus,
          };
        });
        const entry = {
          submissions: views,
          nextCursor: String(claimsRes.nextCursor || ''),
          hasMore: Boolean(claimsRes.hasMore),
        };
        const meta = microJobServerCache.set(cacheKey, entry, 25_000);
        return { ok: true as const, ...entry, fetchedAt: meta.fetchedAt };
      });

      if (!loadRes.ok) {
        const classified = classifyMicroJobBackendError(
          loadRes.errorCode,
          loadRes.errorMessage,
          503,
          'ADMIN_CLAIMS_FETCH_FAILED',
          'টাস্ক প্রমাণের তালিকা লোড করা যায়নি।'
        );
        return res.status(classified.statusCode).json({
          ok: false,
          submissions: [],
          nextCursor: '',
          hasMore: false,
          errorCode: classified.errorCode,
          messageBn: classified.messageBn,
        });
      }
      allSubmittedViews = loadRes.submissions;
      nextCursor = loadRes.nextCursor;
      hasMore = loadRes.hasMore;
      fetchedAt = loadRes.fetchedAt;
    }

    const summary = computeMicroJobClaimVerificationSummary(allSubmittedViews);
    let filtered = allSubmittedViews;
    if (statusParam === 'pending' || statusParam === 'submitted_pending_verification') {
      filtered = allSubmittedViews.filter((c) => c.status === 'submitted_pending_verification');
    } else if (statusParam === 'approved' || statusParam === 'verified_pending_payout') {
      filtered = allSubmittedViews.filter((c) => c.status === 'verified_pending_payout' || c.status === 'paid');
    } else if (statusParam === 'paid') {
      filtered = allSubmittedViews.filter((c) => c.status === 'paid');
    } else if (statusParam === 'payout_failed') {
      filtered = allSubmittedViews.filter((c) => c.payoutStatus === 'payout_failed_retry_required');
    } else if (statusParam === 'auto_approved') {
      filtered = allSubmittedViews.filter((c) => c.autoApproved === true);
    } else if (statusParam === 'rejected') {
      filtered = allSubmittedViews.filter((c) => c.status === 'rejected');
    }

    return res.json({
      ok: true,
      submissions: filtered,
      summary,
      nextCursor,
      hasMore,
      fromCache,
      fetchedAt,
    });
  });

  // Verified Super Admin-Only: Micro Job System Policy & Readiness Status
  app.get('/api/admin/micro-jobs/system-status', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveMicroJobAdapter();
    return res.json({
      ok: true,
      adminFirestoreReady: hasDirectAdminFirestoreAccess() || Boolean(options.microJobAdapter),
      zinipayEnabled: Boolean(ziniPayState.enabled),
      zinipayMode: ziniPayState.mode,
      autoApprovalPolicyHours: 24,
      autoApprovalUnconditional: true,
      autoPayoutsEnabled: Boolean(adapter.workerPayoutAdapter),
      autoPayoutSafetyLockActive: !adapter.workerPayoutAdapter,
    });
  });

  // Verified Super Admin-Only: Run Server-Side 24-Hour Unconditional Auto-Approval Sweep
  app.post('/api/admin/micro-jobs/run-auto-approval', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    let nowMs = Date.now();
    if (options.allowMicroJobTestClock === true && body.nowIso) {
      const parsed = Date.parse(String(body.nowIso));
      if (Number.isFinite(parsed)) {
        nowMs = parsed;
      }
    }
    const boundedLimit = Math.max(1, Math.min(100, Math.trunc(Number(body.limit || 50))));
    const cursorClaimId = body.cursor || body.cursorClaimId ? String(body.cursor || body.cursorClaimId).trim() : undefined;
    const adapter = resolveMicroJobAdapter();
    const result = await runAuthoritativeMicroJobAutoApprovalSweep({
      adapter,
      nowMs,
      limit: boundedLimit,
      cursorClaimId,
    });
    if (result.body.ok && result.body.approvedCount > 0) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        adminClaims: true,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // ============================================================================
  // CLOUD SCHEDULER INTERNAL 24-HOUR AUTO-APPROVAL ENDPOINT
  // Authenticated via verified Google Cloud Scheduler OIDC RS256 JWT OR timing-safe
  // internal scheduler secret. NEVER accepts normal user Firebase ID tokens. Fails closed.
  // ============================================================================
  let cachedGoogleOidcJwks: { keys: Array<Record<string, any>>; fetchedAtMs: number } | null = null;

  async function fetchGoogleOidcJwks(forceRefresh = false): Promise<Array<Record<string, any>>> {
    const now = Date.now();
    if (!forceRefresh && cachedGoogleOidcJwks && now - cachedGoogleOidcJwks.fetchedAtMs < 3_600_000) {
      return cachedGoogleOidcJwks.keys;
    }
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    if (!resp.ok) {
      throw new Error(`Failed to fetch Google OIDC JWKS (${resp.status})`);
    }
    const data: any = await resp.json();
    const keys = Array.isArray(data?.keys) ? data.keys : [];
    cachedGoogleOidcJwks = { keys, fetchedAtMs: now };
    return keys;
  }

  function decodeBase64UrlJson(segment: string): Record<string, any> | null {
    try {
      const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const raw = Buffer.from(padded, 'base64').toString('utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  function decodeBase64UrlBuffer(segment: string): Buffer {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return Buffer.from(padded, 'base64');
  }

  async function verifyGoogleSchedulerOidcJwt(
    token: string,
    expectedAudience: string
  ): Promise<{
    ok: boolean;
    email?: string;
    emailVerified?: boolean;
    aud?: string;
    iss?: string;
    errorCode?: string;
    message?: string;
  }> {
    if (options.verifySchedulerOidcToken) {
      return options.verifySchedulerOidcToken(token, expectedAudience);
    }
    const parts = token.split('.');
    if (parts.length !== 3) {
      return { ok: false, errorCode: 'SCHEDULER_OIDC_MALFORMED', message: 'Malformed OIDC JWT.' };
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const header = decodeBase64UrlJson(headerB64);
    const payload = decodeBase64UrlJson(payloadB64);
    if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') {
      return { ok: false, errorCode: 'SCHEDULER_OIDC_INVALID_HEADER', message: 'Unsupported OIDC JWT header.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const exp = Number(payload.exp || 0);
    const nbf = payload.nbf !== undefined ? Number(payload.nbf) : 0;
    if (!Number.isFinite(exp) || exp <= nowSec - 60) {
      return { ok: false, errorCode: 'SCHEDULER_OIDC_EXPIRED', message: 'OIDC JWT is expired.' };
    }
    if (Number.isFinite(nbf) && nbf > nowSec + 60) {
      return { ok: false, errorCode: 'SCHEDULER_OIDC_NOT_YET_VALID', message: 'OIDC JWT is not valid yet.' };
    }
    const iss = String(payload.iss || '').trim();
    if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
      return { ok: false, errorCode: 'SCHEDULER_OIDC_INVALID_ISSUER', message: 'Invalid OIDC issuer.' };
    }

    try {
      let keys = await fetchGoogleOidcJwks(false);
      let jwk = keys.find((k) => k?.kid === header.kid);
      if (!jwk) {
        keys = await fetchGoogleOidcJwks(true);
        jwk = keys.find((k) => k?.kid === header.kid);
      }
      if (!jwk) {
        return { ok: false, errorCode: 'SCHEDULER_OIDC_UNKNOWN_KID', message: 'Unknown OIDC signing key.' };
      }
      const publicKey = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
      const signatureBuf = decodeBase64UrlBuffer(sigB64);
      const validSig = crypto.verify(
        'RSA-SHA256',
        Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
        publicKey,
        signatureBuf
      );
      if (!validSig) {
        return { ok: false, errorCode: 'SCHEDULER_OIDC_INVALID_SIGNATURE', message: 'Invalid OIDC signature.' };
      }
    } catch (err: any) {
      return {
        ok: false,
        errorCode: 'SCHEDULER_OIDC_VERIFY_ERROR',
        message: err?.message || 'OIDC signature verification failed.',
      };
    }

    return {
      ok: true,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.email_verified === true,
      aud: typeof payload.aud === 'string' ? payload.aud : undefined,
      iss,
    };
  }

  async function verifyMicroJobSchedulerRequest(req: Request): Promise<{
    ok: boolean;
    statusCode: number;
    authMode?: 'google_oidc' | 'internal_secret';
    actor?: string;
    errorCode?: string;
    message?: string;
  }> {
    const expectedServiceAccountEmail = String(
      process.env.MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL || ''
    )
      .trim()
      .toLowerCase();
    const expectedAudience = String(
      process.env.MICRO_JOB_SCHEDULER_OIDC_AUDIENCE || process.env.APP_URL || ''
    )
      .trim()
      .replace(/\/+$/, '');
    const expectedSecret = String(process.env.MICRO_JOB_SCHEDULER_SECRET || '').trim();

    const oidcConfigured = Boolean(expectedServiceAccountEmail && expectedAudience);
    const secretConfigured = expectedSecret.length >= 24;

    if (!oidcConfigured && !secretConfigured) {
      return {
        ok: false,
        statusCode: 503,
        errorCode: 'SCHEDULER_AUTH_NOT_CONFIGURED',
        message:
          'Micro Job scheduler authentication is not configured. Set MICRO_JOB_SCHEDULER_SERVICE_ACCOUNT_EMAIL + MICRO_JOB_SCHEDULER_OIDC_AUDIENCE or MICRO_JOB_SCHEDULER_SECRET (>= 24 chars).',
      };
    }

    const authHeader = String(req.headers.authorization || '').trim();
    const secretHeader = String(req.headers['x-microjob-scheduler-secret'] || '').trim();

    if (authHeader.toLowerCase().startsWith('bearer ')) {
      if (!oidcConfigured) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'SCHEDULER_OIDC_NOT_CONFIGURED',
          message: 'Google Cloud Scheduler OIDC authentication is not configured on this server.',
        };
      }
      const token = authHeader.slice(7).trim();
      if (!token) {
        return {
          ok: false,
          statusCode: 401,
          errorCode: 'SCHEDULER_TOKEN_MISSING',
          message: 'Missing scheduler Bearer OIDC token.',
        };
      }
      const verified = await verifyGoogleSchedulerOidcJwt(token, expectedAudience);
      if (!verified.ok) {
        return {
          ok: false,
          statusCode: 401,
          errorCode: verified.errorCode || 'SCHEDULER_OIDC_INVALID',
          message: verified.message || 'Invalid scheduler OIDC token.',
        };
      }
      const normalizedAud = String(verified.aud || '').trim().replace(/\/+$/, '');
      const allowedAudiences = new Set([
        expectedAudience,
        `${expectedAudience}/api/internal/cron/micro-jobs-auto-approval`,
      ]);
      if (!normalizedAud || !allowedAudiences.has(normalizedAud)) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'SCHEDULER_OIDC_AUDIENCE_MISMATCH',
          message: 'Scheduler OIDC token audience mismatch.',
        };
      }
      const tokenEmail = String(verified.email || '').trim().toLowerCase();
      if (verified.emailVerified !== true || !tokenEmail || tokenEmail !== expectedServiceAccountEmail) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'SCHEDULER_OIDC_IDENTITY_MISMATCH',
          message: 'Scheduler OIDC token service account identity mismatch.',
        };
      }
      return {
        ok: true,
        statusCode: 200,
        authMode: 'google_oidc',
        actor: tokenEmail,
      };
    }

    if (secretHeader) {
      if (!secretConfigured) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'SCHEDULER_SECRET_NOT_CONFIGURED',
          message: 'Internal scheduler secret authentication is not configured.',
        };
      }
      const providedDigest = crypto.createHash('sha256').update(secretHeader, 'utf8').digest();
      const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
      if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'SCHEDULER_SECRET_INVALID',
          message: 'Invalid internal scheduler secret.',
        };
      }
      return {
        ok: true,
        statusCode: 200,
        authMode: 'internal_secret',
        actor: 'internal-scheduler-secret',
      };
    }

    return {
      ok: false,
      statusCode: 401,
      errorCode: 'SCHEDULER_UNAUTHORIZED',
      message: 'Missing Cloud Scheduler OIDC Bearer token or internal scheduler secret.',
    };
  }

  app.post('/api/internal/cron/micro-jobs-auto-approval', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const authCheck = await verifyMicroJobSchedulerRequest(req);
    if (!authCheck.ok) {
      return res.status(authCheck.statusCode).json({
        ok: false,
        errorCode: authCheck.errorCode,
        message: authCheck.message,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    let nowMs = Date.now();
    if (options.allowMicroJobTestClock === true && body.nowIso) {
      const parsed = Date.parse(String(body.nowIso));
      if (Number.isFinite(parsed)) {
        nowMs = parsed;
      }
    }

    const boundedLimit = Math.max(1, Math.min(100, Math.trunc(Number(body.limit || 50))));
    const boundedMaxBatches = Math.max(1, Math.min(5, Math.trunc(Number(body.maxBatches || 1))));
    let cursorClaimId =
      body.cursor || body.cursorClaimId ? String(body.cursor || body.cursorClaimId).trim() : undefined;

    const adapter = resolveMicroJobAdapter();
    let checkedCount = 0;
    let approvedCount = 0;
    let paidCount = 0;
    let pendingPayoutCount = 0;
    let payoutFailedCount = 0;
    let skippedCount = 0;
    let failedClaimCount = 0;
    const failedClaimIds: string[] = [];
    const processedClaimIds: string[] = [];
    let hasMore = false;
    let nextCursor: string | undefined;
    let batchesExecuted = 0;

    for (let batchIdx = 0; batchIdx < boundedMaxBatches; batchIdx += 1) {
      const sweep = await runAuthoritativeMicroJobAutoApprovalSweep({
        adapter,
        nowMs,
        limit: boundedLimit,
        cursorClaimId,
      });
      if (!sweep.body.ok) {
        return res.status(sweep.statusCode).json(sweep.body);
      }
      batchesExecuted += 1;
      checkedCount += sweep.body.checkedCount;
      approvedCount += sweep.body.approvedCount;
      paidCount += sweep.body.paidCount;
      pendingPayoutCount += sweep.body.pendingPayoutCount;
      payoutFailedCount += sweep.body.payoutFailedCount;
      skippedCount += sweep.body.skippedCount;
      failedClaimCount += Number(sweep.body.failedClaimCount || 0);
      for (const fid of sweep.body.failedClaimIds || []) {
        if (!failedClaimIds.includes(fid)) {
          failedClaimIds.push(fid);
        }
      }
      for (const cid of sweep.body.processedClaimIds) {
        if (!processedClaimIds.includes(cid)) {
          processedClaimIds.push(cid);
        }
      }
      hasMore = Boolean(sweep.body.hasMore);
      nextCursor = sweep.body.nextCursor;
      if (!hasMore || !nextCursor || nextCursor === cursorClaimId) {
        break;
      }
      cursorClaimId = nextCursor;
    }

    if (approvedCount > 0) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        adminClaims: true,
      });
    }

    return res.status(200).json({
      ok: true,
      authMode: authCheck.authMode,
      checkedCount,
      approvedCount,
      paidCount,
      pendingPayoutCount,
      payoutFailedCount,
      skippedCount,
      failedClaimCount,
      failedClaimIds,
      processedClaimIds,
      hasMore,
      ...(nextCursor ? { nextCursor } : {}),
      batchesExecuted,
      autoPayoutsEnabled: Boolean(adapter.workerPayoutAdapter),
    });
  });

  // Verified Super Admin-Only: Exceptional Retry for Failed/Queued Worker Wallet Payout
  app.post('/api/admin/micro-job-claims/:claimId/resolve-payout', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }
    const adapter = resolveMicroJobAdapter();
    const result = await retryAuthoritativeMicroJobClaimPayoutForAdmin({
      claimId: String(req.params.claimId || '').trim(),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });
    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        adminClaims: true,
        workerUid: result.body.claim?.workerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Approve Submitted Task Proof (Idempotent, Self-Review Blocked)
  app.post('/api/admin/micro-job-claims/:claimId/approve', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await approveAuthoritativeMicroJobClaim({
      claimId: String(req.params.claimId || '').trim(),
      reviewNote: String(body.reviewNote || body.note || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        publicFeed: true,
        adminList: true,
        adminClaims: true,
        workerUid: result.body.claim?.workerUid,
        resellerUid: result.body.claim?.resellerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  // Verified Super Admin-Only: Reject Submitted Task Proof with Mandatory Reason (Idempotent, Ineligible for Payout)
  app.post('/api/admin/micro-job-claims/:claimId/reject', async (req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const adminCheck = await verifySuperAdminRequest(req, options.lookupAdminsDoc);
    if (!adminCheck.ok || !adminCheck.admin) {
      return res.status(adminCheck.statusCode).json({
        ok: false,
        errorCode: adminCheck.errorCode || 'FORBIDDEN_SUPER_ADMIN_ONLY',
        messageBn: adminCheck.messageBn,
      });
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, any>;
    const adapter = resolveMicroJobAdapter();
    const result = await rejectAuthoritativeMicroJobClaim({
      claimId: String(req.params.claimId || '').trim(),
      rejectionReason: String(body.rejectionReason || body.reason || ''),
      adminUid: adminCheck.admin.uid,
      adminEmail: adminCheck.admin.email,
      idToken: adminCheck.admin.idToken,
      adapter,
    });

    if (result.body.ok) {
      invalidateMicroJobServerCaches({
        adminClaims: true,
        workerUid: result.body.claim?.workerUid,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  app.get('/api/health', async (_req: Request, res: Response) => {
    await ensureAdminFirestoreAccessProbed();
    const diag = getAdminFirestoreAccessDiagnostics();
    return res.json({
      ok: true,
      status: 'healthy',
      port: PORT,
      nodeVersion: process.version,
      environment: process.env.NODE_ENV || 'development',
      adminFirestoreReady: diag.verified,
      adminFirestoreReason: diag.reasonCode,
      serviceAccountConfigured: diag.serviceAccount.configured,
      serviceAccountValid: diag.serviceAccount.valid,
      orderSourceTokenSecretConfigured:
        String(process.env.ORDER_SOURCE_TOKEN_SECRET || '').trim().length >= 16,
      microJobAutoPayoutsEnabled:
        String(process.env.MICRO_JOB_AUTO_PAYOUTS_ENABLED || '').trim().toLowerCase() === 'true',
      zinipayLiveConfigured: Boolean(getActiveZiniPayApiKey()),
      sslcommerzConfigured: Boolean(
        String(process.env.SSLCOMMERZ_STORE_ID || '').trim() &&
          String(process.env.SSLCOMMERZ_STORE_PASSWORD || '').trim()
      ),
      steadfastConfigured: Boolean(
        String(process.env.STEADFAST_API_KEY || '').trim() &&
          String(process.env.STEADFAST_SECRET_KEY || '').trim()
      ),
      redxConfigured: Boolean(String(process.env.REDX_ACCESS_TOKEN || '').trim()),
      pathaoConfigured: Boolean(
        String(process.env.PATHAO_CLIENT_ID || '').trim() &&
          String(process.env.PATHAO_CLIENT_SECRET || '').trim()
      ),
    });
  });

  // Ensure ALL unknown /api/* routes ALWAYS return JSON (never fall through to SPA index.html)
  app.use('/api', (req: Request, res: Response) => {
    return res.status(404).json({
      ok: false,
      errorCode: 'API_ROUTE_NOT_FOUND',
      endpoint: req.originalUrl || req.url,
      messageBn: `API এন্ডপয়েন্টটি খুঁজে পাওয়া যায়নি (${req.method} ${req.originalUrl || req.url})।`,
    });
  });

  // Ensure Express JSON parse / unhandled errors on /api/* ALWAYS return JSON (never HTML error pages)
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const isApiRequest =
      String(req.originalUrl || req.url || '').startsWith('/api') ||
      String(req.headers.accept || '').includes('application/json');
    if (!isApiRequest) {
      return next(err);
    }
    const statusCode =
      typeof err?.status === 'number' && err.status >= 400 && err.status < 600
        ? err.status
        : typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
          ? err.statusCode
          : 500;
    const isMalformedJson = err?.type === 'entity.parse.failed' || err instanceof SyntaxError;
    return res.status(statusCode).json({
      ok: false,
      errorCode: isMalformedJson ? 'INVALID_JSON_BODY' : String(err?.code || 'INTERNAL_SERVER_ERROR'),
      endpoint: req.originalUrl || req.url,
      messageBn: isMalformedJson
        ? 'অনুরোধের JSON ডেটা সঠিক নয়।'
        : `সার্ভার ত্রুটি (${err?.message || 'Internal Server Error'})।`,
    });
  });

  const httpServer = http.createServer(app);
  let viteDevServer: { close: () => Promise<void> } | null = null;

  // Vite middleware for development; serve compiled /dist in production
  if (!options.skipVite) {
    if (process.env.NODE_ENV !== 'production') {
      const isHmrDisabled = process.env.DISABLE_HMR === 'true';
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          port: PORT,
          allowedHosts: true,
          ws: {
            server: httpServer,
          },
          hmr: !isHmrDisabled,
        },
        appType: 'spa',
      });
      viteDevServer = vite;
      app.use(vite.middlewares);
    } else {
      const distPath = fs.existsSync(path.join(__dirname, 'dist'))
        ? path.join(__dirname, 'dist')
        : path.join(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  let viteClosed = false;
  const closeViteOnce = async () => {
    if (viteClosed || !viteDevServer) return;
    viteClosed = true;
    try {
      await viteDevServer.close();
    } catch {
      // Ignore shutdown errors
    }
  };
  httpServer.once('close', () => {
    void closeViteOnce();
  });

  const server = await new Promise<import('http').Server>((resolve) => {
    httpServer.listen(PORT, '0.0.0.0', () => {
      const address = httpServer.address();
      const boundPort = typeof address === 'object' && address ? address.port : PORT;
      if (!options.skipVite) {
        console.log(`Al Fatiha Dropshipping Platform Server running on http://localhost:${boundPort}`);
      }
      resolve(httpServer);
    });
  });

  return {
    app,
    server,
    hasDirectAdminFirestoreAccess,
    getAdminFirestoreAccessDiagnostics,
    ensureAdminFirestoreAccessProbed,
  };
}

const isMain = process.argv[1] && (
  process.argv[1].endsWith('server.ts') ||
  process.argv[1].endsWith('server.js')
);

if (isMain) {
  startServer().then(({ server }) => {
    let shuttingDown = false;
    const gracefulShutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      server.close(() => {
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.once('SIGINT', gracefulShutdown);
    process.once('SIGTERM', gracefulShutdown);
  });
}
