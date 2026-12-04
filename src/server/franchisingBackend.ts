import crypto from 'node:crypto';
import type { Firestore, Timestamp } from 'firebase-admin/firestore';
import type {
  FranchisingOrderPaymentMethod,
  FranchisingOrderPaymentStatus,
  FranchisingOrderRecord,
  FranchisingOrderStatus,
  FranchisingOrderStatusEvent,
  FranchisingPackageOption,
} from '../types/commerce.ts';
import { bdtToPoisha, poishaToBdt, sha256Hex } from './mobileRechargeFirestoreBackend.ts';
import {
  FREELANCING_STARTER_REGISTRY_DOC_ID,
  STARTER_FREELANCING_ITEMS,
  parseFreelancingStarterRegistryDoc,
} from '../shared/freelancingStarterData.ts';

function isFreelancingItemId(itemId: string): boolean {
  const lower = String(itemId || '').trim().toLowerCase();
  return (
    lower.startsWith('flc-') ||
    lower.startsWith('flcitem-') ||
    lower.startsWith('freelancing-')
  );
}

function resolveStarterFreelancingItemDoc(itemId: string): Record<string, any> | null {
  if (!isFreelancingItemId(itemId)) return null;
  const starter = STARTER_FREELANCING_ITEMS.find((i) => i.itemId === itemId);
  if (!starter) return null;
  return {
    ...starter,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'published',
  };
}

function toIsoStringSafe(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof (value as Timestamp).toDate === 'function') {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (value instanceof Date) return value.toISOString();
  return '';
}

function stripUndefinedFields<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export function buildFranchisingIdempotencyDocId(uid: string, idempotencyKey: string): string {
  return `FRNIDEM-${sha256Hex(`${uid}:${idempotencyKey}`).slice(0, 48)}`;
}

export function computeFranchisingRequestFingerprint(params: {
  uid: string;
  itemId: string;
  packageId: string;
  paymentMethod: FranchisingOrderPaymentMethod;
  quantity: number;
  targetUrlOrAccount: string;
}): string {
  const canonical = [
    String(params.uid || '').trim(),
    String(params.itemId || '').trim(),
    String(params.packageId || '').trim(),
    String(params.paymentMethod || 'manual_reference').trim(),
    String(Number(params.quantity || 1)),
    String(params.targetUrlOrAccount || '').trim().toLowerCase(),
  ].join('|');
  return sha256Hex(canonical);
}

export interface FranchisingFirestoreDocFetchResult {
  ok: boolean;
  status: number;
  data: Record<string, any> | null;
  updateTime?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface FranchisingFirestoreWriteResult {
  ok: boolean;
  status: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface FranchisingRestCommitWrite {
  collectionName: string;
  docId: string;
  fields: Record<string, any>;
  updateMaskFields?: string[];
  serverTimestampFields?: string[];
  currentDocument?: { exists?: boolean; updateTime?: string };
}

export interface FranchisingRestFallbackCallbacks {
  fetchDoc: (collectionName: string, docId: string, idToken: string) => Promise<Record<string, any> | null>;
  fetchDocDetailed?: (
    collectionName: string,
    docId: string,
    idToken: string
  ) => Promise<FranchisingFirestoreDocFetchResult>;
  createDoc: (
    collectionName: string,
    docId: string,
    docFields: Record<string, any>,
    idToken: string
  ) => Promise<{ ok: boolean; status: number; errorMessage?: string }>;
  patchDoc: (
    collectionName: string,
    docId: string,
    fieldsToUpdate: Record<string, any>,
    idToken: string
  ) => Promise<boolean>;
  patchDocDetailed?: (
    collectionName: string,
    docId: string,
    fieldsToUpdate: Record<string, any>,
    idToken: string
  ) => Promise<FranchisingFirestoreWriteResult>;
  commitWrites?: (
    writes: FranchisingRestCommitWrite[],
    idToken: string
  ) => Promise<FranchisingFirestoreWriteResult>;
  writeAuditLog: (logId: string, fields: any, idToken: string) => Promise<unknown>;
  saveInternalOrderNote?: (params: {
    orderId: string;
    internalNote: string;
    adminUid: string;
    adminEmail: string;
    idToken: string;
  }) => Promise<{ ok: boolean; record?: Record<string, any> }>;
}

const CUSTOMER_HIDDEN_ORDER_KEYS = new Set([
  'internalAdminNote',
  'internalNote',
  'internalNotes',
  'internalFulfillmentNote',
  'purchasePriceBdt',
  'supplierName',
  'supplierCredentialsNote',
  'supplierCostBdt',
  'wholesalePriceBdt',
  'supplierContact',
  'supplierUrl',
]);

export function sanitizeFreelancingOrderForCustomer<T extends Record<string, any>>(order: T): T {
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(order || {})) {
    if (!CUSTOMER_HIDDEN_ORDER_KEYS.has(key) && value !== undefined) {
      clean[key] = value;
    }
  }
  if (Array.isArray(clean.statusHistory)) {
    clean.statusHistory = clean.statusHistory.map((ev: any) => {
      if (!ev || typeof ev !== 'object') return ev;
      const evClean: Record<string, any> = {};
      for (const [k, v] of Object.entries(ev)) {
        if (!CUSTOMER_HIDDEN_ORDER_KEYS.has(k) && v !== undefined) {
          evClean[k] = v;
        }
      }
      return evClean;
    });
  }
  return clean as T;
}

const inMemoryIdempotencyFallback = new Map<
  string,
  { fingerprint: string; order: FranchisingOrderRecord }
>();

const FRN_ITEM_META_REGEX = /\n?<!--FRN_META:([\s\S]*?)-->$/;

export function extractFranchisingItemMetaFromDescription(rawDescription: unknown): {
  cleanDescription: string;
  meta: Record<string, any> | null;
} {
  const str = typeof rawDescription === 'string' ? rawDescription : '';
  const match = str.match(FRN_ITEM_META_REGEX);
  if (!match) {
    return { cleanDescription: str, meta: null };
  }
  const cleanDescription = str.slice(0, match.index ?? str.length).trimEnd();
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed === 'object') {
      return { cleanDescription, meta: parsed as Record<string, any> };
    }
  } catch {
    // Ignore malformed metadata
  }
  return { cleanDescription, meta: null };
}

export function resolveItemOrPackagePricing(
  itemDoc: Record<string, any>,
  requestedPackageId: string
): {
  ok: boolean;
  errorCode?: string;
  messageBn?: string;
  selectedPackageId?: string;
  selectedPackageLabel?: string;
  regularPriceBdt: number;
  resellerUnitPriceBdt: number;
} {
  const { meta } = extractFranchisingItemMetaFromDescription(itemDoc.description);
  const fallbackItem =
    itemDoc.itemId && isFreelancingItemId(String(itemDoc.itemId))
      ? resolveStarterFreelancingItemDoc(String(itemDoc.itemId))
      : null;
  const rawPackages = Array.isArray(itemDoc.packages)
    ? itemDoc.packages
    : Array.isArray(meta?.packages)
    ? meta.packages
    : Array.isArray(fallbackItem?.packages)
    ? fallbackItem.packages
    : [];

  const packages: FranchisingPackageOption[] = rawPackages.filter(
    (p: any) =>
      p &&
      typeof p === 'object' &&
      p.enabled !== false &&
      Number(p.resellerPriceBdt || 0) > 0
  );

  if (requestedPackageId) {
    const matched = packages.find((p) => String(p.packageId || '').trim() === requestedPackageId);
    if (!matched) {
      return {
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'নির্বাচিত প্যাকেজটি পাওয়া যায়নি অথবা বর্তমানে নিষ্ক্রিয় রয়েছে।',
        regularPriceBdt: 0,
        resellerUnitPriceBdt: 0,
      };
    }
    const resellerUnitPriceBdt = poishaToBdt(bdtToPoisha(Number(matched.resellerPriceBdt || 0)));
    const regularPriceBdt = poishaToBdt(
      bdtToPoisha(
        Math.max(
          0,
          Number(matched.regularPriceBdt ?? matched.sellingPriceBdt ?? itemDoc.regularPriceBdt ?? 0)
        )
      )
    );
    return {
      ok: true,
      selectedPackageId: String(matched.packageId),
      selectedPackageLabel: matched.durationLabel
        ? `${matched.label} (${matched.durationLabel})`.slice(0, 160)
        : String(matched.label).slice(0, 160),
      regularPriceBdt,
      resellerUnitPriceBdt,
    };
  }

  const regularPriceBdt = poishaToBdt(bdtToPoisha(Math.max(0, Number(itemDoc.regularPriceBdt || 0))));
  const resellerUnitPriceBdt = poishaToBdt(bdtToPoisha(Number(itemDoc.resellerPriceBdt || 0)));
  if (!Number.isFinite(resellerUnitPriceBdt) || resellerUnitPriceBdt <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_ITEM_PRICE',
      messageBn: 'সার্ভিসটির রিসেলার মূল্য সঠিকভাবে নির্ধারিত নয়।',
      regularPriceBdt: 0,
      resellerUnitPriceBdt: 0,
    };
  }

  return {
    ok: true,
    regularPriceBdt,
    resellerUnitPriceBdt,
  };
}

export async function placeAuthoritativeFranchisingOrder(params: {
  adminFirestore: Firestore;
  restCallbacks: FranchisingRestFallbackCallbacks;
  caller: {
    uid: string;
    email: string;
    idToken: string;
  };
  body: Record<string, any>;
}): Promise<{
  statusCode: number;
  payload: Record<string, any>;
}> {
  const { adminFirestore, restCallbacks, caller, body } = params;

  const itemId = String(body?.itemId || '').trim();
  const packageId = String(body?.packageId || '').trim();
  const paymentMethodRaw = String(body?.paymentMethod || 'manual_reference').trim();
  const paymentMethod: FranchisingOrderPaymentMethod =
    paymentMethodRaw === 'wallet' ? 'wallet' : 'manual_reference';
  const customerName = String(body?.customerName || '').trim();
  const customerPhone = String(body?.customerPhone || '').trim();
  const targetUrlOrAccount = String(body?.targetUrlOrAccount || '').trim();
  const customerNotes = String(body?.customerNotes || '').trim().slice(0, 2000);
  const paymentReference = String(body?.paymentReference || '').trim().slice(0, 240);
  const quantityRaw = Number(body?.quantity ?? 1);
  const rawIdempotency = String(body?.idempotencyKey || '').trim();

  if (!itemId || !/^[a-zA-Z0-9_-]{1,128}$/.test(itemId)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ITEM_ID',
        messageBn: 'সঠিক ফ্র্যাঞ্চাইজিং প্রোডাক্ট বা সার্ভিস নির্বাচন করুন।',
      },
    };
  }

  if (packageId && !/^[a-zA-Z0-9_-]{1,128}$/.test(packageId)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'সঠিক সার্ভিস প্যাকেজ নির্বাচন করুন।',
      },
    };
  }

  if (customerName.length < 2 || customerName.length > 160) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_CUSTOMER_NAME',
        messageBn: 'অনুগ্রহ করে সঠিক নাম (কমপক্ষে ২ অক্ষর) প্রদান করুন।',
      },
    };
  }

  if (customerPhone.length < 6 || customerPhone.length > 40) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_PHONE',
        messageBn: 'সঠিক মোবাইল নম্বর বা যোগাযোগ নম্বর প্রদান করুন।',
      },
    };
  }

  if (targetUrlOrAccount.length < 2 || targetUrlOrAccount.length > 500) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_TARGET_ACCOUNT',
        messageBn: 'ডেলিভারি ইমেইল, পেইজ লিংক বা অ্যাকাউন্টের তথ্য সঠিকভাবে লিখুন।',
      },
    };
  }

  if (!Number.isInteger(quantityRaw) || quantityRaw < 1 || quantityRaw > 100) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_QUANTITY',
        messageBn: 'পরিমাণ ১ থেকে ১০০ এর মধ্যে পূর্ণসংখ্যা হতে হবে।',
      },
    };
  }
  const quantity = quantityRaw;

  const hasValidIdemKey = Boolean(rawIdempotency && /^[a-zA-Z0-9_-]{8,128}$/.test(rawIdempotency));
  const requestFingerprint = computeFranchisingRequestFingerprint({
    uid: caller.uid,
    itemId,
    packageId,
    paymentMethod,
    quantity,
    targetUrlOrAccount,
  });

  // Check in-memory idempotency cache first (covers REST fallback mode as well)
  if (hasValidIdemKey) {
    const memKey = `${caller.uid}:${rawIdempotency}`;
    const cached = inMemoryIdempotencyFallback.get(memKey);
    if (cached) {
      if (cached.fingerprint !== requestFingerprint) {
        return {
          statusCode: 409,
          payload: {
            ok: false,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            messageBn:
              'একই Idempotency Key ব্যবহার করে ভিন্ন অর্ডার তথ্য পাঠানো হয়েছে (Conflict)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
          },
        };
      }
      return {
        statusCode: 200,
        payload: {
          ok: true,
          deduplicated: true,
          order: cached.order,
          messageBn: 'আপনার ফ্র্যাঞ্চাইজিং অর্ডারটি ইতিমধ্যে গৃহীত হয়েছে।',
        },
      };
    }
  }

  const useAdminSdkPrimary =
    Boolean(process.env.FIRESTORE_EMULATOR_HOST) || paymentMethod === 'wallet';

  if (useAdminSdkPrimary) {
    try {
      const orderPrefix = isFreelancingItemId(itemId) ? 'flc' : 'FRN';
      const orderId = `${orderPrefix}-${Date.now().toString(36).toUpperCase()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;
      const idempotencyKey = hasValidIdemKey ? rawIdempotency : `IDEM-${orderId}`;
      const idemDocId = buildFranchisingIdempotencyDocId(caller.uid, idempotencyKey);

      const idemRef = adminFirestore.collection('franchisingIdempotency').doc(idemDocId);
      const userRef = adminFirestore.collection('users').doc(caller.uid);
      const itemRef = adminFirestore.collection('franchisingItems').doc(itemId);
      const walletRef = adminFirestore.collection('resellerWallets').doc(caller.uid);
      const orderRef = adminFirestore.collection('franchisingOrders').doc(orderId);
      const holdTxnId = `FRN-HOLD-${orderId}`;
      const holdTxnRef = adminFirestore.collection('walletTransactions').doc(holdTxnId);

      const registryRef = isFreelancingItemId(itemId)
        ? adminFirestore.collection('franchisingCategories').doc(FREELANCING_STARTER_REGISTRY_DOC_ID)
        : null;

      const txOutcome = await adminFirestore.runTransaction(async (tx) => {
        // 1. ALL READS FIRST
        const [idemSnap, userSnap, itemSnap, registrySnap] = await Promise.all([
          tx.get(idemRef),
          tx.get(userRef),
          tx.get(itemRef),
          registryRef ? tx.get(registryRef) : Promise.resolve(null),
        ]);

        if (idemSnap.exists) {
          const idemData = (idemSnap.data() || {}) as Record<string, any>;
          if (
            idemData.requestFingerprint &&
            String(idemData.requestFingerprint) !== requestFingerprint
          ) {
            return {
              statusCode: 409,
              payload: {
                ok: false,
                errorCode: 'IDEMPOTENCY_CONFLICT',
                messageBn:
                  'একই Idempotency Key ব্যবহার করে ভিন্ন অর্ডার তথ্য পাঠানো হয়েছে (Conflict)।',
              },
            };
          }
          const existingOrderId = String(idemData.orderId || '');
          if (existingOrderId) {
            const existingOrderSnap = await tx.get(
              adminFirestore.collection('franchisingOrders').doc(existingOrderId)
            );
            if (existingOrderSnap.exists) {
              return {
                statusCode: 200,
                payload: {
                  ok: true,
                  deduplicated: true,
                  order: existingOrderSnap.data() as FranchisingOrderRecord,
                  messageBn: 'আপনার ফ্র্যাঞ্চাইজিং অর্ডারটি ইতিমধ্যে গৃহীত হয়েছে।',
                },
              };
            }
          }
        }

        const userData = userSnap.exists ? (userSnap.data() as Record<string, any>) : null;
        if (
          userData &&
          (userData.accountStatus === 'suspended' || userData.accountStatus === 'blocked')
        ) {
          return {
            statusCode: 403,
            payload: {
              ok: false,
              errorCode: 'ACCOUNT_RESTRICTED',
              messageBn: 'আপনার অ্যাকাউন্টটি বর্তমানে স্থগিত বা ব্লক করা রয়েছে।',
            },
          };
        }

        const registry = registrySnap?.exists
          ? parseFreelancingStarterRegistryDoc((registrySnap.data() || {}) as Record<string, any>)
          : null;
        if (registry && (registry.d.includes(itemId) || registry.h.includes(itemId))) {
          return {
            statusCode: 403,
            payload: {
              ok: false,
              errorCode: 'ITEM_NOT_ACTIVE',
              messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি অ্যাডমিন কর্তৃক নিষ্ক্রিয় বা মুছে ফেলা হয়েছে।',
            },
          };
        }

        const fallbackItemDoc = !itemSnap.exists ? resolveStarterFreelancingItemDoc(itemId) : null;
        if (!itemSnap.exists && !fallbackItemDoc) {
          return {
            statusCode: 404,
            payload: {
              ok: false,
              errorCode: 'ITEM_NOT_FOUND_OR_UNPUBLISHED',
              messageBn: 'নির্বাচিত সার্ভিসটি পাওয়া যায়নি অথবা বর্তমানে প্রকাশিত নয়।',
            },
          };
        }

        const itemDoc = itemSnap.exists
          ? ((itemSnap.data() || {}) as Record<string, any>)
          : (fallbackItemDoc as Record<string, any>);
        if (itemDoc.publicationStatus !== 'published' || itemDoc.enabled !== true) {
          return {
            statusCode: 403,
            payload: {
              ok: false,
              errorCode: 'ITEM_NOT_ACTIVE',
              messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি বর্তমানে অর্ডারের জন্য সক্রিয় নয়।',
            },
          };
        }

        const categoryId = String(itemDoc.categoryId || '').trim();
        if (categoryId) {
          if (registry && (registry.hc.includes(categoryId) || registry.dc.includes(categoryId))) {
            return {
              statusCode: 403,
              payload: {
                ok: false,
                errorCode: 'CATEGORY_DISABLED',
                messageBn: 'এই সার্ভিসটির ক্যাটাগরি বর্তমানে বন্ধ (Disabled) রয়েছে।',
              },
            };
          }
          const catSnap = await tx.get(
            adminFirestore.collection('franchisingCategories').doc(categoryId)
          );
          if (catSnap.exists && (catSnap.data() as Record<string, any>)?.enabled === false) {
            return {
              statusCode: 403,
              payload: {
                ok: false,
                errorCode: 'CATEGORY_DISABLED',
                messageBn: 'এই সার্ভিসটির ক্যাটাগরি বর্তমানে বন্ধ (Disabled) রয়েছে।',
              },
            };
          }
        }

        if (itemDoc.availabilityStatus === 'unavailable') {
          return {
            statusCode: 409,
            payload: {
              ok: false,
              errorCode: 'ITEM_UNAVAILABLE',
              messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি বর্তমানে স্টক/অ্যাভেইলেবিলিটি শেষ রয়েছে।',
            },
          };
        }

        const priceRes = resolveItemOrPackagePricing(itemDoc, packageId);
        if (!priceRes.ok) {
          return {
            statusCode: 400,
            payload: {
              ok: false,
              errorCode: priceRes.errorCode || 'INVALID_ITEM_PRICE',
              messageBn: priceRes.messageBn || 'সার্ভিস বা প্যাকেজের মূল্য সঠিক নয়।',
            },
          };
        }

        const unitPoisha = bdtToPoisha(priceRes.resellerUnitPriceBdt);
        const totalPoisha = unitPoisha * quantity;
        const totalAmountBdt = poishaToBdt(totalPoisha);

        let walletSnapData: Record<string, any> | null = null;
        let nextAvailableBdt = 0;
        let nextTotalAdjustedBdt = 0;

        if (paymentMethod === 'wallet') {
          const walletSnap = await tx.get(walletRef);
          walletSnapData = walletSnap.exists ? (walletSnap.data() as Record<string, any>) : null;
          const currentAvailablePoisha = bdtToPoisha(
            Number(walletSnapData?.availableBalanceBdt || 0)
          );
          const currentAdjustedPoisha = bdtToPoisha(Number(walletSnapData?.totalAdjustedBdt || 0));

          if (!walletSnap.exists || currentAvailablePoisha < totalPoisha) {
            return {
              statusCode: 400,
              payload: {
                ok: false,
                errorCode: 'INSUFFICIENT_WALLET_BALANCE',
                availableBalanceBdt: poishaToBdt(Math.max(0, currentAvailablePoisha)),
                requiredAmountBdt: totalAmountBdt,
                messageBn: `আপনার মেইন রিসেলার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই (প্রয়োজন ৳${totalAmountBdt}, বর্তমান ব্যালেন্স ৳${poishaToBdt(
                  Math.max(0, currentAvailablePoisha)
                )})। অনুগ্রহ করে ডিপোজিট করুন অথবা রেফারেন্স পেমেন্ট নির্বাচন করুন।`,
              },
            };
          }

          nextAvailableBdt = poishaToBdt(currentAvailablePoisha - totalPoisha);
          nextTotalAdjustedBdt = poishaToBdt(currentAdjustedPoisha - totalPoisha);
        }

        const nowIso = new Date().toISOString();
        const ownerName = String(
          userData?.name || userData?.displayName || customerName || 'রিসেলার'
        )
          .trim()
          .slice(0, 160);
        const ownerEmail = String(caller.email || userData?.email || '')
          .trim()
          .slice(0, 180);

        const paymentStatus: FranchisingOrderPaymentStatus =
          paymentMethod === 'wallet' ? 'wallet_reserved' : 'pending_verification';

        const resolvedOrderImageUrl = String(
          itemDoc.imageUrl ||
            (itemDoc.itemId ? resolveStarterFreelancingItemDoc(String(itemDoc.itemId))?.imageUrl : '') ||
            ''
        ).slice(0, 900000);

        const newOrderRecord: FranchisingOrderRecord = stripUndefinedFields({
          orderId,
          itemId,
          itemName: String(itemDoc.name || 'Franchising Service').slice(0, 240),
          categoryId: String(itemDoc.categoryId || 'general').slice(0, 128),
          categoryName: String(itemDoc.categoryName || 'Franchising').slice(0, 160),
          imageUrl: resolvedOrderImageUrl,
          selectedPackageId: priceRes.selectedPackageId,
          selectedPackageLabel: priceRes.selectedPackageLabel,
          ownerUid: caller.uid,
          ownerName,
          ownerEmail,
          customerName,
          customerPhone,
          targetUrlOrAccount,
          customerNotes,
          paymentReference:
            paymentMethod === 'wallet'
              ? paymentReference || `Main Reseller Wallet (${holdTxnId})`
              : paymentReference,
          paymentMethod,
          paymentStatus,
          walletHoldTxnId: paymentMethod === 'wallet' ? holdTxnId : undefined,
          fulfillmentVerified: false,
          quantity,
          regularPriceBdt: priceRes.regularPriceBdt,
          resellerUnitPriceBdt: priceRes.resellerUnitPriceBdt,
          totalAmountBdt,
          status: 'pending',
          adminNote: '',
          statusHistory: [
            {
              eventId: `EVT-${Date.now().toString(36).toUpperCase()}`,
              previousStatus: 'pending',
              status: 'pending',
              note:
                paymentMethod === 'wallet'
                  ? `রিসেলার ওয়ালেট থেকে ৳${totalAmountBdt} সংরক্ষিত (Reserved) সহ অর্ডার জমা হয়েছে।`
                  : 'রিসেলার কর্তৃক ফ্র্যাঞ্চাইজিং অর্ডার অনুরোধ জমা দেওয়া হয়েছে।',
              updatedByUid: caller.uid,
              updatedByEmail: ownerEmail || caller.uid,
              updatedAt: nowIso,
            },
          ],
          idempotencyKey,
          updatedByEmail: ownerEmail || caller.uid,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        // 2. WRITES
        if (paymentMethod === 'wallet') {
          tx.set(
            walletRef,
            {
              ...(walletSnapData || {
                resellerUid: caller.uid,
                ownerUid: caller.uid,
                pendingProfitBdt: 0,
                settledProfitBdt: 0,
                totalCreditedEarningsBdt: 0,
                reservedWithdrawalBdt: 0,
                totalWithdrawnBdt: 0,
                totalDepositsBdt: 0,
                currency: 'BDT',
              }),
              availableBalanceBdt: nextAvailableBdt,
              totalAdjustedBdt: nextTotalAdjustedBdt,
              updatedAt: nowIso,
            },
            { merge: true }
          );

          tx.set(holdTxnRef, {
            transactionId: holdTxnId,
            resellerUid: caller.uid,
            orderId,
            withdrawalRequestId: '',
            type: 'franchising_order_payment',
            direction: 'debit',
            amount: totalAmountBdt,
            balanceAfterBdt: nextAvailableBdt,
            currency: 'BDT',
            status: 'reserved',
            description: `Franchising অর্ডার #${orderId} (${newOrderRecord.itemName}) বাবদ ওয়ালেট হোল্ড ৳${totalAmountBdt}`
              .slice(0, 400),
            processedBy: caller.uid,
            idempotencyKey: `IDEM-HOLD-${orderId}`,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }

        tx.set(orderRef, newOrderRecord);
        tx.set(idemRef, {
          idempotencyDocId: idemDocId,
          uid: caller.uid,
          idempotencyKey,
          orderId,
          requestFingerprint,
          paymentMethod,
          totalAmountBdt,
          createdAt: nowIso,
        });

        return {
          statusCode: 201,
          payload: {
            ok: true,
            order: newOrderRecord,
            messageBn:
              paymentMethod === 'wallet'
                ? `আপনার মেইন ওয়ালেট থেকে ৳${totalAmountBdt} সংরক্ষিত হয়ে অর্ডার #${orderId} সফলভাবে জমা হয়েছে।`
                : 'আপনার ফ্র্যাঞ্চাইজিং অর্ডারটি সফলভাবে জমা হয়েছে।',
          },
        };
      });

      if (txOutcome.statusCode === 201 && hasValidIdemKey && txOutcome.payload.order) {
        if (inMemoryIdempotencyFallback.size > 500) {
          inMemoryIdempotencyFallback.clear();
        }
        inMemoryIdempotencyFallback.set(`${caller.uid}:${rawIdempotency}`, {
          fingerprint: requestFingerprint,
          order: txOutcome.payload.order as FranchisingOrderRecord,
        });
      }

      return txOutcome;
    } catch (err: any) {
      // Fail closed if wallet payment was requested and transaction failed
      if (paymentMethod === 'wallet') {
        return {
          statusCode: 503,
          payload: {
            ok: false,
            errorCode: 'WALLET_TRANSACTION_UNAVAILABLE',
            messageBn:
              'ওয়ালেট ট্রানজ্যাকশন সম্পন্ন করা যায়নি। আপনার ব্যালেন্স অপরিবর্তিত রয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
          },
        };
      }
      // For manual_reference when Admin SDK has no ADC outside emulator, fall through to REST with caller idToken
    }
  }

  // Fallback for manual_reference via Firestore REST API using caller's verified ID token
  const userDoc = await restCallbacks.fetchDoc('users', caller.uid, caller.idToken);
  if (
    userDoc &&
    (userDoc.accountStatus === 'suspended' || userDoc.accountStatus === 'blocked')
  ) {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        errorCode: 'ACCOUNT_RESTRICTED',
        messageBn: 'আপনার অ্যাকাউন্টটি বর্তমানে স্থগিত বা ব্লক করা রয়েছে।',
      },
    };
  }

  const [fetchedItemDoc, registryDoc] = await Promise.all([
    restCallbacks.fetchDoc('franchisingItems', itemId, caller.idToken),
    isFreelancingItemId(itemId)
      ? restCallbacks.fetchDoc(
          'franchisingCategories',
          FREELANCING_STARTER_REGISTRY_DOC_ID,
          caller.idToken
        )
      : Promise.resolve(null),
  ]);
  const registry = registryDoc ? parseFreelancingStarterRegistryDoc(registryDoc) : null;
  if (registry && (registry.d.includes(itemId) || registry.h.includes(itemId))) {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        errorCode: 'ITEM_NOT_ACTIVE',
        messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি অ্যাডমিন কর্তৃক নিষ্ক্রিয় বা মুছে ফেলা হয়েছে।',
      },
    };
  }

  const itemDoc = fetchedItemDoc || resolveStarterFreelancingItemDoc(itemId);
  if (!itemDoc) {
    return {
      statusCode: 404,
      payload: {
        ok: false,
        errorCode: 'ITEM_NOT_FOUND_OR_UNPUBLISHED',
        messageBn: 'নির্বাচিত সার্ভিসটি পাওয়া যায়নি অথবা বর্তমানে প্রকাশিত নয়।',
      },
    };
  }

  if (itemDoc.publicationStatus !== 'published' || itemDoc.enabled !== true) {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        errorCode: 'ITEM_NOT_ACTIVE',
        messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি বর্তমানে অর্ডারের জন্য সক্রিয় নয়।',
      },
    };
  }

  if (itemDoc.categoryId) {
    const catIdStr = String(itemDoc.categoryId);
    if (registry && (registry.hc.includes(catIdStr) || registry.dc.includes(catIdStr))) {
      return {
        statusCode: 403,
        payload: {
          ok: false,
          errorCode: 'CATEGORY_DISABLED',
          messageBn: 'এই সার্ভিসটির ক্যাটাগরি বর্তমানে বন্ধ (Disabled) রয়েছে।',
        },
      };
    }
    const catDoc = await restCallbacks.fetchDoc(
      'franchisingCategories',
      catIdStr,
      caller.idToken
    );
    if (catDoc && catDoc.enabled === false) {
      return {
        statusCode: 403,
        payload: {
          ok: false,
          errorCode: 'CATEGORY_DISABLED',
          messageBn: 'এই সার্ভিসটির ক্যাটাগরি বর্তমানে বন্ধ (Disabled) রয়েছে।',
        },
      };
    }
  }

  if (itemDoc.availabilityStatus === 'unavailable') {
    return {
      statusCode: 409,
      payload: {
        ok: false,
        errorCode: 'ITEM_UNAVAILABLE',
        messageBn: 'এই প্রোডাক্ট বা সার্ভিসটি বর্তমানে স্টক/অ্যাভেইলেবিলিটি শেষ রয়েছে।',
      },
    };
  }

  const priceRes = resolveItemOrPackagePricing(itemDoc, packageId);
  if (!priceRes.ok) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: priceRes.errorCode || 'INVALID_ITEM_PRICE',
        messageBn: priceRes.messageBn || 'সার্ভিসটির রিসেলার মূল্য সঠিকভাবে নির্ধারিত নয়।',
      },
    };
  }

  const regularPriceBdt = Number(priceRes.regularPriceBdt ?? itemDoc.regularPriceBdt ?? 0);
  const resellerUnitPriceBdt = Number(priceRes.resellerUnitPriceBdt ?? itemDoc.resellerPriceBdt ?? 0);
  const totalAmountBdt = poishaToBdt(bdtToPoisha(resellerUnitPriceBdt) * quantity);
  const nowIso = new Date().toISOString();
  const orderPrefix = isFreelancingItemId(itemId) ? 'flc' : 'FRN';
  const orderId = hasValidIdemKey
    ? `${orderPrefix}-${sha256Hex(`${caller.uid}:${rawIdempotency}`).slice(0, 12).toUpperCase()}`
    : `${orderPrefix}-${Date.now().toString(36).toUpperCase()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;
  const idempotencyKey = hasValidIdemKey ? rawIdempotency : `IDEM-${orderId}`;

  const ownerName = String(
    userDoc?.name || userDoc?.displayName || customerName || 'রিসেলার'
  )
    .trim()
    .slice(0, 160);
  const ownerEmail = (caller.email || String(userDoc?.email || '')).trim().slice(0, 180);

  const customerNotesWithPkg =
    priceRes.selectedPackageLabel && !customerNotes.includes(priceRes.selectedPackageLabel)
      ? `[প্যাকেজ: ${priceRes.selectedPackageLabel}] ${customerNotes}`.trim().slice(0, 2000)
      : customerNotes;

  const resolvedOrderImageUrl = String(
    itemDoc.imageUrl ||
      (itemDoc.itemId ? resolveStarterFreelancingItemDoc(String(itemDoc.itemId))?.imageUrl : '') ||
      ''
  ).slice(0, 900000);

  const newOrderRecord: FranchisingOrderRecord = stripUndefinedFields({
    orderId,
    itemId,
    itemName: String(itemDoc.name || 'Franchising Service').slice(0, 240),
    categoryId: String(itemDoc.categoryId || 'general').slice(0, 128),
    categoryName: String(itemDoc.categoryName || 'Franchising').slice(0, 160),
    imageUrl: resolvedOrderImageUrl,
    selectedPackageId: priceRes.selectedPackageId,
    selectedPackageLabel: priceRes.selectedPackageLabel,
    ownerUid: caller.uid,
    ownerName,
    ownerEmail,
    customerName,
    customerPhone,
    targetUrlOrAccount,
    customerNotes: customerNotesWithPkg,
    paymentReference,
    paymentMethod: 'manual_reference',
    paymentStatus: 'pending_verification',
    fulfillmentVerified: false,
    quantity,
    regularPriceBdt,
    resellerUnitPriceBdt,
    totalAmountBdt,
    status: 'pending',
    adminNote: '',
    statusHistory: [
      {
        eventId: `EVT-${Date.now().toString(36).toUpperCase()}`,
        previousStatus: 'pending',
        status: 'pending',
        note: 'রিসেলার কর্তৃক অর্ডার অনুরোধ জমা দেওয়া হয়েছে।',
        updatedByUid: caller.uid,
        updatedByEmail: ownerEmail || caller.uid,
        updatedAt: nowIso,
      },
    ],
    idempotencyKey,
    updatedByEmail: ownerEmail || caller.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  if (!fetchedItemDoc && isFreelancingItemId(itemId)) {
    // Best-effort seed starter item if caller has admin privileges
    await restCallbacks
      .createDoc(
        'franchisingItems',
        itemId,
        stripUndefinedFields({
          itemId,
          categoryId: String(itemDoc.categoryId || 'flc-cat-digital-products'),
          categoryName: String(itemDoc.categoryName || 'Digital Products').slice(0, 160),
          name: String(itemDoc.name || 'Digital Product').slice(0, 240),
          shortDescription: String(itemDoc.shortDescription || '').slice(0, 500),
          description: String(itemDoc.description || 'Digital Service').slice(0, 7500),
          imageUrl: String(itemDoc.imageUrl || '').slice(0, 900000),
          packages: Array.isArray(itemDoc.packages) ? itemDoc.packages : undefined,
          regularPriceBdt: Number(itemDoc.regularPriceBdt ?? regularPriceBdt),
          resellerPriceBdt: Number(itemDoc.resellerPriceBdt ?? resellerUnitPriceBdt),
          availabilityStatus: 'available',
          enabled: true,
          publicationStatus: 'published',
          deliveryNote: String(itemDoc.deliveryNote || '').slice(0, 1000),
          createdByUid: caller.uid,
          createdByEmail: ownerEmail || 'smhasibur01324@gmail.com',
          updatedByEmail: ownerEmail || 'smhasibur01324@gmail.com',
          createdAt: nowIso,
          updatedAt: nowIso,
        }),
        caller.idToken
      )
      .catch(() => {});
  }

  let created = await restCallbacks.createDoc(
    'franchisingOrders',
    orderId,
    newOrderRecord,
    caller.idToken
  );

  if (!created.ok && created.status === 403) {
    // Retry with strict 18-key Phase-1 order schema in case remote rules enforce Phase-1 keys and top-level item price equality
    const ruleSafeRegularBdt = Number(itemDoc.regularPriceBdt ?? regularPriceBdt);
    const ruleSafeResellerBdt = Number(itemDoc.resellerPriceBdt ?? resellerUnitPriceBdt);
    const ruleSafeTotalBdt = poishaToBdt(bdtToPoisha(ruleSafeResellerBdt) * quantity);
    const phase1OrderPayload: Record<string, any> = {
      orderId: newOrderRecord.orderId,
      itemId: newOrderRecord.itemId,
      itemName: newOrderRecord.itemName,
      categoryId: newOrderRecord.categoryId,
      categoryName: newOrderRecord.categoryName,
      imageUrl: newOrderRecord.imageUrl,
      ownerUid: newOrderRecord.ownerUid,
      ownerName: newOrderRecord.ownerName,
      ownerEmail: newOrderRecord.ownerEmail,
      customerName: newOrderRecord.customerName,
      customerPhone: newOrderRecord.customerPhone,
      targetUrlOrAccount: newOrderRecord.targetUrlOrAccount,
      customerNotes: newOrderRecord.customerNotes,
      paymentReference: newOrderRecord.paymentReference,
      quantity: newOrderRecord.quantity,
      regularPriceBdt: ruleSafeRegularBdt,
      resellerUnitPriceBdt: ruleSafeResellerBdt,
      totalAmountBdt: ruleSafeTotalBdt,
      status: newOrderRecord.status,
      adminNote: newOrderRecord.adminNote,
      statusHistory: newOrderRecord.statusHistory,
      idempotencyKey: newOrderRecord.idempotencyKey,
      updatedByEmail: newOrderRecord.updatedByEmail,
      createdAt: newOrderRecord.createdAt,
      updatedAt: newOrderRecord.updatedAt,
    };
    created = await restCallbacks.createDoc(
      'franchisingOrders',
      orderId,
      phase1OrderPayload,
      caller.idToken
    );
  }

  if (!created.ok) {
    return {
      statusCode: created.status >= 400 && created.status < 500 ? created.status : 500,
      payload: {
        ok: false,
        errorCode: created.status === 429 ? 'FIRESTORE_QUOTA_EXCEEDED' : 'ORDER_CREATE_FAILED',
        messageBn:
          created.status === 429
            ? 'Firestore কোটা সীমা অতিক্রম করায় অর্ডার সংরক্ষণ করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
            : 'অর্ডারটি Firestore ডেটাবেসে সংরক্ষণ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
      },
    };
  }

  if (hasValidIdemKey) {
    if (inMemoryIdempotencyFallback.size > 500) {
      inMemoryIdempotencyFallback.clear();
    }
    inMemoryIdempotencyFallback.set(`${caller.uid}:${rawIdempotency}`, {
      fingerprint: requestFingerprint,
      order: newOrderRecord,
    });
  }

  return {
    statusCode: 201,
    payload: {
      ok: true,
      order: newOrderRecord,
      messageBn: 'আপনার অর্ডারটি সফলভাবে জমা হয়েছে।',
    },
  };
}

const VALID_FRANCHISING_ORDER_STATUSES = new Set<FranchisingOrderStatus>([
  'pending',
  'confirmed',
  'processing',
  'completed',
  'cancelled',
]);

function sanitizeOrderStatusHistory(
  rawHistory: unknown,
  nextEvent: FranchisingOrderStatusEvent
): FranchisingOrderStatusEvent[] {
  const arr = Array.isArray(rawHistory) ? rawHistory : [];
  const cleanExisting: FranchisingOrderStatusEvent[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Record<string, any>;
    const cleanPrev =
      ev.previousStatus && VALID_FRANCHISING_ORDER_STATUSES.has(ev.previousStatus)
        ? (ev.previousStatus as FranchisingOrderStatus)
        : undefined;
    cleanExisting.push(
      stripUndefinedFields({
        eventId: String(ev.eventId || `EVT-${cleanExisting.length + 1}`).slice(0, 128),
        previousStatus: cleanPrev,
        status: (VALID_FRANCHISING_ORDER_STATUSES.has(ev.status)
          ? ev.status
          : 'pending') as FranchisingOrderStatus,
        note: String(ev.note || '').slice(0, 1000),
        customerNote:
          typeof ev.customerNote === 'string' && ev.customerNote.trim()
            ? ev.customerNote.trim().slice(0, 1000)
            : undefined,
        reason:
          typeof ev.reason === 'string' && ev.reason.trim()
            ? ev.reason.trim().slice(0, 1000)
            : undefined,
        updatedByUid:
          typeof ev.updatedByUid === 'string' && ev.updatedByUid.trim()
            ? ev.updatedByUid.trim().slice(0, 128)
            : undefined,
        updatedByEmail: String(ev.updatedByEmail || '').slice(0, 180),
        updatedAt: toIsoStringSafe(ev.updatedAt) || nextEvent.updatedAt,
      })
    );
  }
  return [...cleanExisting.slice(-28), stripUndefinedFields(nextEvent)];
}

export async function updateAuthoritativeFranchisingOrderStatus(params: {
  adminFirestore: Firestore;
  restCallbacks: FranchisingRestFallbackCallbacks;
  admin: {
    uid: string;
    email: string;
    idToken: string;
  };
  body: Record<string, any>;
}): Promise<{
  statusCode: number;
  payload: Record<string, any>;
}> {
  const { adminFirestore, restCallbacks, admin, body } = params;

  const orderId = String(body?.orderId || '').trim();
  const rawStatusInput = String(body?.status || '').trim().toLowerCase();
  const normalizedStatusInput =
    rawStatusInput === 'refund' || rawStatusInput === 'refunded' ? 'cancelled' : rawStatusInput;
  const nextStatus = normalizedStatusInput as FranchisingOrderStatus;
  const rawAdminNote = String(body?.adminNote || '').trim().slice(0, 1000);
  const customerUpdateNote = String(body?.customerUpdateNote || '').trim().slice(0, 1000);
  const cancelOrChangeReason = String(body?.reason || body?.cancelReason || '').trim().slice(0, 1000);
  const internalAdminNote = String(body?.internalAdminNote || '').trim().slice(0, 2000);
  // Only customer-safe notes belong on franchisingOrders; internalAdminNote is stored separately.
  const adminNote = (customerUpdateNote || rawAdminNote).slice(0, 1000);
  const fulfillmentVerifiedInput = body?.fulfillmentVerified;
  const fulfillmentReference = String(body?.fulfillmentReference || '').trim().slice(0, 500);

  if (!orderId || !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ORDER_ID',
        messageBn: 'সঠিক অর্ডার আইডি প্রদান করুন।',
      },
    };
  }

  if (!VALID_FRANCHISING_ORDER_STATUSES.has(nextStatus)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ORDER_STATUS',
        messageBn: 'অনুমোদিত অর্ডার স্ট্যাটাস নির্বাচন করুন।',
      },
    };
  }

  // Do not mark a digital product as delivered (completed) before actual fulfilment is verified
  if (nextStatus === 'completed') {
    const isExplicitlyUnverified = fulfillmentVerifiedInput === false;
    const hasVerificationProof = Boolean(fulfillmentReference || adminNote);
    if (isExplicitlyUnverified || !hasVerificationProof) {
      return {
        statusCode: 400,
        payload: {
          ok: false,
          errorCode: 'FULFILLMENT_VERIFICATION_REQUIRED',
          messageBn:
            'ডিজিটাল প্রোডাক্ট বা সার্ভিস ডেলিভারি (Completed) মার্ক করার আগে প্রকৃত ফুলফিলমেন্ট যাচাই নিশ্চিত করুন এবং ডেলিভারি রেফারেন্স বা নোট প্রদান করুন।',
        },
      };
    }
  }

  const shouldUseAdminSdk =
    Boolean(process.env.FIRESTORE_EMULATOR_HOST) ||
    Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
    Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);

  // Try Admin SDK transaction first when emulator or service-account credentials are configured
  if (shouldUseAdminSdk) {
    try {
      const orderRef = adminFirestore.collection('franchisingOrders').doc(orderId);
      const internalNoteRef = adminFirestore
        .collection('franchisingOrderInternalNotes')
        .doc(orderId);
      const txOutcome = await adminFirestore.runTransaction(async (tx) => {
        const [orderSnap, internalNoteSnap] = await Promise.all([
          tx.get(orderRef),
          internalAdminNote ? tx.get(internalNoteRef) : Promise.resolve(null),
        ]);
        if (!orderSnap.exists) {
          return {
            statusCode: 404,
            payload: {
              ok: false,
              errorCode: 'ORDER_NOT_FOUND',
              messageBn: 'উক্ত অর্ডারটি Firestore-এ পাওয়া যায়নি।',
            },
          };
        }

        const existingOrder = (orderSnap.data() || {}) as Record<string, any>;
        const prevStatus = String(existingOrder.status || 'pending') as FranchisingOrderStatus;
        const prevPaymentStatus = String(
          existingOrder.paymentStatus || ''
        ) as FranchisingOrderPaymentStatus;
        const ownerUid = String(existingOrder.ownerUid || '').trim();
        const totalAmountBdt = poishaToBdt(bdtToPoisha(Number(existingOrder.totalAmountBdt || 0)));
        const totalPoisha = bdtToPoisha(totalAmountBdt);

        // Prevent reopening an already refunded/cancelled wallet order
        if (
          prevStatus === 'cancelled' &&
          nextStatus !== 'cancelled' &&
          prevPaymentStatus === 'wallet_refunded'
        ) {
          return {
            statusCode: 409,
            payload: {
              ok: false,
              errorCode: 'ORDER_ALREADY_REFUNDED',
              messageBn: 'এই অর্ডারটি ইতিমধ্যে বাতিল এবং ওয়ালেটে রিফান্ড করা হয়েছে।',
            },
          };
        }

        // Prevent duplicate identical status updates (no note/reference/reason change)
        const hasNewNoteOrRef = Boolean(
          (adminNote && adminNote !== String(existingOrder.adminNote || '')) ||
            (customerUpdateNote && customerUpdateNote !== String(existingOrder.customerUpdateNote || '')) ||
            (fulfillmentReference &&
              fulfillmentReference !== String(existingOrder.fulfillmentReference || '')) ||
            (cancelOrChangeReason && cancelOrChangeReason !== String(existingOrder.cancelReason || ''))
        );
        if (prevStatus === nextStatus && !hasNewNoteOrRef) {
          let internalSavedRecord: Record<string, any> | undefined;
          if (internalAdminNote && restCallbacks.saveInternalOrderNote) {
            const noteRes = await restCallbacks.saveInternalOrderNote({
              orderId,
              internalNote: internalAdminNote,
              adminUid: admin.uid,
              adminEmail: admin.email,
              idToken: admin.idToken,
            });
            internalSavedRecord = noteRes.record;
          }
          return {
            statusCode: 200,
            payload: {
              ok: true,
              deduplicated: true,
              orderId,
              status: prevStatus,
              adminNote: String(existingOrder.adminNote || ''),
              customerUpdateNote: existingOrder.customerUpdateNote,
              cancelReason: existingOrder.cancelReason,
              paymentStatus: prevPaymentStatus || undefined,
              fulfillmentVerified: existingOrder.fulfillmentVerified,
              fulfillmentReference: existingOrder.fulfillmentReference,
              statusHistory: Array.isArray(existingOrder.statusHistory)
                ? existingOrder.statusHistory
                : [],
              updatedAt: toIsoStringSafe(existingOrder.updatedAt) || new Date().toISOString(),
              internalNoteRecord: internalSavedRecord,
              messageBn: internalAdminNote
                ? `অভ্যন্তরীণ নোট সংরক্ষণ করা হয়েছে (স্ট্যাটাস পূর্বের "${prevStatus}"-এই রয়েছে)।`
                : `অর্ডার #${orderId} এর স্ট্যাটাস ইতিমধ্যে "${prevStatus}" হিসেবে সংরক্ষিত রয়েছে।`,
            },
          };
        }

        const nowIso = new Date().toISOString();
        let nextPaymentStatus = prevPaymentStatus;
        let walletFinalizeTxnId = existingOrder.walletFinalizeTxnId as string | undefined;
        let walletRefundTxnId = existingOrder.walletRefundTxnId as string | undefined;

        const canSettleOrRefundWallet =
          ownerUid &&
          totalPoisha > 0 &&
          ((prevPaymentStatus === 'wallet_reserved' &&
            (nextStatus === 'completed' || nextStatus === 'cancelled')) ||
            (prevPaymentStatus === 'wallet_finalized' && nextStatus === 'cancelled'));

        if (canSettleOrRefundWallet) {
          const holdTxnId = String(existingOrder.walletHoldTxnId || `FRN-HOLD-${orderId}`);
          const holdTxnRef = adminFirestore.collection('walletTransactions').doc(holdTxnId);
          const walletRef = adminFirestore.collection('resellerWallets').doc(ownerUid);

          if (nextStatus === 'completed' && prevPaymentStatus === 'wallet_reserved') {
            const finId = `FRN-FIN-${orderId}`;
            const finRef = adminFirestore.collection('walletTransactions').doc(finId);
            const [holdSnap, finSnap, walletSnap] = await Promise.all([
              tx.get(holdTxnRef),
              tx.get(finRef),
              tx.get(walletRef),
            ]);
            const walletBalBdt = poishaToBdt(
              bdtToPoisha(Number((walletSnap.data() as any)?.availableBalanceBdt || 0))
            );

            if (holdSnap.exists) {
              tx.update(holdTxnRef, {
                status: 'completed',
                updatedAt: nowIso,
              });
            }
            if (!finSnap.exists) {
              tx.set(finRef, {
                transactionId: finId,
                resellerUid: ownerUid,
                orderId,
                withdrawalRequestId: '',
                type: 'franchising_order_finalize',
                direction: 'debit',
                amount: totalAmountBdt,
                balanceAfterBdt: walletBalBdt,
                currency: 'BDT',
                status: 'completed',
                description: `Franchising অর্ডার #${orderId} ভেরিফাইড ডেলিভারি চূড়ান্তকরণ`
                  .slice(0, 400),
                processedBy: admin.uid,
                idempotencyKey: `IDEM-FIN-${orderId}`,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            }
            nextPaymentStatus = 'wallet_finalized';
            walletFinalizeTxnId = finId;
          } else if (nextStatus === 'cancelled') {
            const refId = `FRN-REF-${orderId}`;
            const refTxnRef = adminFirestore.collection('walletTransactions').doc(refId);
            const [holdSnap, refSnap, walletSnap] = await Promise.all([
              tx.get(holdTxnRef),
              tx.get(refTxnRef),
              tx.get(walletRef),
            ]);

            if (!refSnap.exists) {
              const wData = (walletSnap.data() || {}) as Record<string, any>;
              const nextAvailBdt = poishaToBdt(
                bdtToPoisha(Number(wData.availableBalanceBdt || 0)) + totalPoisha
              );
              const nextAdjBdt = poishaToBdt(
                bdtToPoisha(Number(wData.totalAdjustedBdt || 0)) + totalPoisha
              );

              tx.set(
                walletRef,
                {
                  resellerUid: ownerUid,
                  ownerUid,
                  totalCreditedEarningsBdt: Number(wData.totalCreditedEarningsBdt || 0),
                  reservedWithdrawalBdt: Number(wData.reservedWithdrawalBdt || 0),
                  totalWithdrawnBdt: Number(wData.totalWithdrawnBdt || 0),
                  currency: 'BDT',
                  ...wData,
                  availableBalanceBdt: nextAvailBdt,
                  totalAdjustedBdt: nextAdjBdt,
                  updatedAt: nowIso,
                },
                { merge: true }
              );

              if (holdSnap.exists) {
                tx.update(holdTxnRef, {
                  status: 'reversed',
                  updatedAt: nowIso,
                });
              }

              tx.set(refTxnRef, {
                transactionId: refId,
                resellerUid: ownerUid,
                orderId,
                withdrawalRequestId: '',
                type: 'franchising_order_refund',
                direction: 'credit',
                amount: totalAmountBdt,
                balanceAfterBdt: nextAvailBdt,
                currency: 'BDT',
                status: 'completed',
                description: `বাতিলকৃত অর্ডার #${orderId} বাবদ ওয়ালেট রিফান্ড ৳${totalAmountBdt}`.slice(
                  0,
                  400
                ),
                processedBy: admin.uid,
                idempotencyKey: `IDEM-REF-${orderId}`,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            }
            nextPaymentStatus = 'wallet_refunded';
            walletRefundTxnId = refId;
          }
        }

        const effectiveAdminNote = adminNote || String(existingOrder.adminNote || '');
        const effectiveCancelReason =
          nextStatus === 'cancelled'
            ? cancelOrChangeReason || adminNote || String(existingOrder.cancelReason || '') || undefined
            : existingOrder.cancelReason
            ? String(existingOrder.cancelReason)
            : undefined;
        const effectiveCustomerUpdateNote =
          customerUpdateNote ||
          (existingOrder.customerUpdateNote ? String(existingOrder.customerUpdateNote) : undefined);

        const nextEvent: FranchisingOrderStatusEvent = stripUndefinedFields({
          eventId: `EVT-${Date.now().toString(36).toUpperCase()}-${crypto
            .randomBytes(2)
            .toString('hex')
            .toUpperCase()}`,
          previousStatus: prevStatus,
          status: nextStatus,
          note:
            adminNote ||
            (nextStatus === 'completed'
              ? `ফুলফিলমেন্ট যাচাই সম্পন্ন (${fulfillmentReference})।`
              : nextStatus === 'cancelled'
              ? cancelOrChangeReason
                ? `অর্ডার বাতিল করা হয়েছে: ${cancelOrChangeReason}`
                : nextPaymentStatus === 'wallet_refunded'
                ? `অর্ডার বাতিল ও মেইন ওয়ালেটে ৳${totalAmountBdt} রিফান্ড সম্পন্ন হয়েছে।`
                : 'অ্যাডমিন অর্ডারটি বাতিল করেছেন।'
              : `অ্যাডমিন অর্ডার স্ট্যাটাস "${nextStatus}" এ আপডেট করেছেন।`),
          customerNote: adminNote || undefined,
          reason: cancelOrChangeReason || undefined,
          updatedByUid: admin.uid,
          updatedByEmail: admin.email,
          updatedAt: nowIso,
        });
        const nextHistory = sanitizeOrderStatusHistory(existingOrder.statusHistory, nextEvent);

        const isCompletedNow = nextStatus === 'completed';
        const includeFulfillmentFields =
          isCompletedNow ||
          fulfillmentVerifiedInput === true ||
          Boolean(fulfillmentReference) ||
          'fulfillmentVerified' in existingOrder;

        const updatedFields = stripUndefinedFields({
          status: nextStatus,
          adminNote: effectiveAdminNote,
          customerUpdateNote: effectiveCustomerUpdateNote,
          cancelReason: effectiveCancelReason,
          paymentStatus: nextPaymentStatus || undefined,
          walletFinalizeTxnId,
          walletRefundTxnId,
          ...(includeFulfillmentFields
            ? {
                fulfillmentVerified: isCompletedNow
                  ? true
                  : Boolean(existingOrder.fulfillmentVerified),
                fulfillmentReference:
                  fulfillmentReference ||
                  (typeof existingOrder.fulfillmentReference === 'string' &&
                  existingOrder.fulfillmentReference
                    ? existingOrder.fulfillmentReference
                    : undefined),
                fulfilledAt: isCompletedNow
                  ? nowIso
                  : existingOrder.fulfilledAt
                  ? toIsoStringSafe(existingOrder.fulfilledAt) || undefined
                  : undefined,
                fulfilledByEmail: isCompletedNow
                  ? admin.email
                  : existingOrder.fulfilledByEmail || undefined,
              }
            : {}),
          statusHistory: nextHistory,
          updatedByEmail: admin.email,
          updatedAt: nowIso,
        });

        tx.update(orderRef, updatedFields);

        if (internalAdminNote) {
          const prevNoteData = internalNoteSnap?.exists
            ? ((internalNoteSnap.data() || {}) as Record<string, any>)
            : {};
          const prevEntries = Array.isArray(prevNoteData.notesHistory)
            ? prevNoteData.notesHistory
            : [];
          const nextInternalEntry = {
            noteId: `INOTE-${Date.now().toString(36).toUpperCase()}-${crypto
              .randomBytes(2)
              .toString('hex')
              .toUpperCase()}`,
            note: internalAdminNote,
            updatedByUid: admin.uid,
            updatedByEmail: admin.email,
            updatedAt: nowIso,
          };
          tx.set(
            internalNoteRef,
            {
              orderId,
              internalNote: internalAdminNote,
              notesHistory: [...prevEntries.slice(-49), nextInternalEntry],
              updatedByUid: admin.uid,
              updatedByEmail: admin.email,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }

        const auditLogId = `AUDIT-FRN-ORD-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 7)
          .toUpperCase()}`;
        tx.set(adminFirestore.collection('adminAuditLogs').doc(auditLogId), {
          logId: auditLogId,
          actionType: 'franchising_order_status_update',
          adminUid: admin.uid,
          adminEmail: admin.email,
          targetCollection: 'franchisingOrders',
          targetId: orderId,
          summaryBn: `অর্ডার #${orderId} এর স্ট্যাটাস "${prevStatus}" থেকে "${nextStatus}" এ পরিবর্তন।`.slice(
            0,
            500
          ),
          detailsJson: JSON.stringify({
            orderId,
            previousStatus: prevStatus,
            nextStatus,
            paymentStatus: nextPaymentStatus,
            fulfillmentVerified: updatedFields.fulfillmentVerified,
            fulfillmentReference: updatedFields.fulfillmentReference,
            adminNote: effectiveAdminNote,
            cancelReason: effectiveCancelReason,
            hasInternalNoteUpdated: Boolean(internalAdminNote),
            updatedAt: nowIso,
          }).slice(0, 1950),
          createdAt: nowIso,
        });

        return {
          statusCode: 200,
          payload: {
            ok: true,
            orderId,
            status: nextStatus,
            adminNote: effectiveAdminNote,
            customerUpdateNote: effectiveCustomerUpdateNote,
            cancelReason: effectiveCancelReason,
            paymentStatus: nextPaymentStatus || undefined,
            fulfillmentVerified: updatedFields.fulfillmentVerified,
            fulfillmentReference: updatedFields.fulfillmentReference,
            statusHistory: nextHistory,
            updatedAt: nowIso,
            messageBn:
              nextStatus === 'cancelled' && nextPaymentStatus === 'wallet_refunded'
                ? `অর্ডার #${orderId} বাতিল এবং ওয়ালেটে ৳${totalAmountBdt} রিফান্ড সম্পন্ন হয়েছে।`
                : `অর্ডার #${orderId} এর স্ট্যাটাস সফলভাবে "${nextStatus}" এ আপডেট হয়েছে।`,
          },
        };
      });

      if (txOutcome.statusCode === 200 && internalAdminNote && restCallbacks.saveInternalOrderNote) {
        await restCallbacks
          .saveInternalOrderNote({
            orderId,
            internalNote: internalAdminNote,
            adminUid: admin.uid,
            adminEmail: admin.email,
            idToken: admin.idToken,
          })
          .catch(() => {});
      }

      return txOutcome;
    } catch (adminErr: any) {
      console.error('[FranchisingOrderStatusUpdate] Admin SDK runTransaction failed; trying REST API:', {
        orderId,
        nextStatus,
        code: adminErr?.code,
        message: adminErr?.message,
      });
    }
  }

  // REST API path using verified Admin Firebase ID Token (with atomic :commit for wallet settlement/refund)
  let existingOrder: Record<string, any> | null = null;
  let orderUpdateTime: string | undefined;

  if (restCallbacks.fetchDocDetailed) {
    const fetched = await restCallbacks.fetchDocDetailed('franchisingOrders', orderId, admin.idToken);
    if (!fetched.ok) {
      if (fetched.status === 404) {
        return {
          statusCode: 404,
          payload: {
            ok: false,
            errorCode: 'ORDER_NOT_FOUND',
            messageBn: 'উক্ত অর্ডারটি Firestore-এ পাওয়া যায়নি।',
          },
        };
      }
      const errStatus =
        fetched.status === 401 || fetched.status === 403 || fetched.status === 429
          ? fetched.status
          : 502;
      return {
        statusCode: errStatus,
        payload: {
          ok: false,
          errorCode:
            fetched.status === 429
              ? 'FIRESTORE_QUOTA_EXCEEDED'
              : fetched.status === 401 || fetched.status === 403
              ? 'FIRESTORE_PERMISSION_DENIED'
              : 'FIRESTORE_READ_FAILED',
          detail: fetched.errorMessage || fetched.errorCode,
          messageBn:
            fetched.status === 429
              ? 'Firestore কোটা সীমা অতিক্রম করায় অর্ডার তথ্য পড়া যায়নি।'
              : fetched.status === 401 || fetched.status === 403
              ? 'অর্ডার তথ্য পড়ার জন্য Firestore অনুমতি (Permission) পাওয়া যায়নি।'
              : 'অর্ডার তথ্য সংগ্রহ করতে Firestore সার্ভার ত্রুটি ঘটেছে।',
        },
      };
    }
    existingOrder = fetched.data;
    orderUpdateTime = fetched.updateTime;
  } else {
    existingOrder = await restCallbacks.fetchDoc('franchisingOrders', orderId, admin.idToken);
  }

  if (!existingOrder) {
    return {
      statusCode: 404,
      payload: {
        ok: false,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'উক্ত অর্ডারটি Firestore-এ পাওয়া যায়নি।',
      },
    };
  }

  const prevStatus = String(existingOrder.status || 'pending') as FranchisingOrderStatus;
  const prevPaymentStatus = String(
    existingOrder.paymentStatus || ''
  ) as FranchisingOrderPaymentStatus;
  const ownerUid = String(existingOrder.ownerUid || '').trim();
  const totalAmountBdt = poishaToBdt(bdtToPoisha(Number(existingOrder.totalAmountBdt || 0)));
  const totalPoisha = bdtToPoisha(totalAmountBdt);

  if (
    prevStatus === 'cancelled' &&
    nextStatus !== 'cancelled' &&
    prevPaymentStatus === 'wallet_refunded'
  ) {
    return {
      statusCode: 409,
      payload: {
        ok: false,
        errorCode: 'ORDER_ALREADY_REFUNDED',
        messageBn: 'এই অর্ডারটি ইতিমধ্যে বাতিল এবং ওয়ালেটে রিফান্ড করা হয়েছে।',
      },
    };
  }

  // Prevent duplicate identical status updates on REST path
  const hasNewNoteOrRef = Boolean(
    (adminNote && adminNote !== String(existingOrder.adminNote || '')) ||
      (customerUpdateNote && customerUpdateNote !== String(existingOrder.customerUpdateNote || '')) ||
      (fulfillmentReference &&
        fulfillmentReference !== String(existingOrder.fulfillmentReference || '')) ||
      (cancelOrChangeReason && cancelOrChangeReason !== String(existingOrder.cancelReason || ''))
  );
  if (prevStatus === nextStatus && !hasNewNoteOrRef) {
    let internalSavedRecord: Record<string, any> | undefined;
    if (internalAdminNote && restCallbacks.saveInternalOrderNote) {
      const noteRes = await restCallbacks.saveInternalOrderNote({
        orderId,
        internalNote: internalAdminNote,
        adminUid: admin.uid,
        adminEmail: admin.email,
        idToken: admin.idToken,
      });
      internalSavedRecord = noteRes.record;
    }
    return {
      statusCode: 200,
      payload: {
        ok: true,
        deduplicated: true,
        orderId,
        status: prevStatus,
        adminNote: String(existingOrder.adminNote || ''),
        customerUpdateNote: existingOrder.customerUpdateNote,
        cancelReason: existingOrder.cancelReason,
        paymentStatus: prevPaymentStatus || undefined,
        fulfillmentVerified: existingOrder.fulfillmentVerified,
        fulfillmentReference: existingOrder.fulfillmentReference,
        statusHistory: Array.isArray(existingOrder.statusHistory) ? existingOrder.statusHistory : [],
        updatedAt: toIsoStringSafe(existingOrder.updatedAt) || new Date().toISOString(),
        internalNoteRecord: internalSavedRecord,
        messageBn: internalAdminNote
          ? `অভ্যন্তরীণ নোট সংরক্ষণ করা হয়েছে (স্ট্যাটাস পূর্বের "${prevStatus}"-এই রয়েছে)।`
          : `অর্ডার #${orderId} এর স্ট্যাটাস ইতিমধ্যে "${prevStatus}" হিসেবে সংরক্ষিত রয়েছে।`,
      },
    };
  }

  const nowIso = new Date().toISOString();
  const isCompletedNow = nextStatus === 'completed';
  const requiresWalletSettlement =
    Boolean(ownerUid) &&
    totalPoisha > 0 &&
    ((prevPaymentStatus === 'wallet_reserved' &&
      (nextStatus === 'completed' || nextStatus === 'cancelled')) ||
      (prevPaymentStatus === 'wallet_finalized' && nextStatus === 'cancelled'));

  let nextPaymentStatus = prevPaymentStatus;
  if (requiresWalletSettlement) {
    nextPaymentStatus = nextStatus === 'completed' ? 'wallet_finalized' : 'wallet_refunded';
  }

  const effectiveAdminNote = adminNote || String(existingOrder.adminNote || '');
  const effectiveCancelReason =
    nextStatus === 'cancelled'
      ? cancelOrChangeReason || adminNote || String(existingOrder.cancelReason || '') || undefined
      : existingOrder.cancelReason
      ? String(existingOrder.cancelReason)
      : undefined;
  const effectiveCustomerUpdateNote =
    customerUpdateNote ||
    (existingOrder.customerUpdateNote ? String(existingOrder.customerUpdateNote) : undefined);

  const nextEvent: FranchisingOrderStatusEvent = stripUndefinedFields({
    eventId: `EVT-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`,
    previousStatus: prevStatus,
    status: nextStatus,
    note:
      adminNote ||
      (isCompletedNow
        ? `ফুলফিলমেন্ট যাচাই সম্পন্ন (${fulfillmentReference})।`
        : nextStatus === 'cancelled'
        ? cancelOrChangeReason
          ? `অর্ডার বাতিল করা হয়েছে: ${cancelOrChangeReason}`
          : nextPaymentStatus === 'wallet_refunded'
          ? `অর্ডার বাতিল ও মেইন ওয়ালেটে ৳${totalAmountBdt} রিফান্ড সম্পন্ন হয়েছে।`
          : 'অ্যাডমিন অর্ডারটি বাতিল করেছেন।'
        : `অ্যাডমিন অর্ডার স্ট্যাটাস "${nextStatus}" এ আপডেট করেছেন।`),
    customerNote: adminNote || undefined,
    reason: cancelOrChangeReason || undefined,
    updatedByUid: admin.uid,
    updatedByEmail: admin.email,
    updatedAt: nowIso,
  });
  const nextHistory = sanitizeOrderStatusHistory(existingOrder.statusHistory, nextEvent);

  const includeFulfillmentFields =
    isCompletedNow ||
    fulfillmentVerifiedInput === true ||
    Boolean(fulfillmentReference) ||
    'fulfillmentVerified' in existingOrder;

  const auditLogId = `AUDIT-FRN-ORD-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)
    .toUpperCase()}`;

  // Atomic REST :commit path when wallet hold settlement/refund is needed
  if (requiresWalletSettlement) {
    if (!restCallbacks.commitWrites || !restCallbacks.fetchDocDetailed) {
      return {
        statusCode: 503,
        payload: {
          ok: false,
          errorCode: 'WALLET_SETTLEMENT_REQUIRES_TRANSACTION',
          messageBn:
            'ওয়ালেট-পেমেন্টকৃত অর্ডার চূড়ান্ত বা রিফান্ড করতে সার্ভার ট্রানজ্যাকশন প্রয়োজন। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
        },
      };
    }

    const holdTxnId = String(existingOrder.walletHoldTxnId || `FRN-HOLD-${orderId}`);
    const settlementTxnId =
      nextStatus === 'completed' ? `FRN-FIN-${orderId}` : `FRN-REF-${orderId}`;

    const [walletRes, holdTxnRes, settlementTxnRes] = await Promise.all([
      restCallbacks.fetchDocDetailed('resellerWallets', ownerUid, admin.idToken),
      restCallbacks.fetchDocDetailed('walletTransactions', holdTxnId, admin.idToken),
      restCallbacks.fetchDocDetailed('walletTransactions', settlementTxnId, admin.idToken),
    ]);

    const writes: FranchisingRestCommitWrite[] = [];
    let walletFinalizeTxnId = existingOrder.walletFinalizeTxnId as string | undefined;
    let walletRefundTxnId = existingOrder.walletRefundTxnId as string | undefined;

    if (nextStatus === 'completed') {
      const walletBalBdt = poishaToBdt(
        bdtToPoisha(Number(walletRes.data?.availableBalanceBdt || 0))
      );

      if (holdTxnRes.ok && holdTxnRes.data) {
        writes.push({
          collectionName: 'walletTransactions',
          docId: holdTxnId,
          fields: { status: 'completed' },
          updateMaskFields: ['status'],
          serverTimestampFields: ['updatedAt'],
          currentDocument: holdTxnRes.updateTime
            ? { updateTime: holdTxnRes.updateTime }
            : { exists: true },
        });
      }

      if (!settlementTxnRes.ok && settlementTxnRes.status === 404) {
        writes.push({
          collectionName: 'walletTransactions',
          docId: settlementTxnId,
          fields: {
            transactionId: settlementTxnId,
            resellerUid: ownerUid,
            orderId,
            withdrawalRequestId: '',
            type: 'franchising_order_finalize',
            direction: 'debit',
            amount: totalAmountBdt,
            balanceAfterBdt: walletBalBdt,
            currency: 'BDT',
            status: 'completed',
            description: `Franchising অর্ডার #${orderId} ভেরিফাইড ডেলিভারি চূড়ান্তকরণ`.slice(
              0,
              400
            ),
            processedBy: admin.uid,
            idempotencyKey: `IDEM-FIN-${orderId}`,
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
          currentDocument: { exists: false },
        });
      }
      walletFinalizeTxnId = settlementTxnId;
    } else if (nextStatus === 'cancelled') {
      if (!settlementTxnRes.ok && settlementTxnRes.status === 404) {
        if (!walletRes.ok || !walletRes.data) {
          return {
            statusCode: walletRes.status === 404 ? 404 : 500,
            payload: {
              ok: false,
              errorCode: 'WALLET_NOT_FOUND_FOR_REFUND',
              detail: walletRes.errorMessage,
              messageBn: 'রিফান্ডের জন্য রিসেলার ওয়ালেট ডকুমেন্ট পাওয়া যায়নি।',
            },
          };
        }

        const nextAvailBdt = poishaToBdt(
          bdtToPoisha(Number(walletRes.data.availableBalanceBdt || 0)) + totalPoisha
        );
        const nextAdjBdt = poishaToBdt(
          bdtToPoisha(Number(walletRes.data.totalAdjustedBdt || 0)) + totalPoisha
        );

        writes.push({
          collectionName: 'resellerWallets',
          docId: ownerUid,
          fields: {
            availableBalanceBdt: nextAvailBdt,
            totalAdjustedBdt: nextAdjBdt,
          },
          updateMaskFields: ['availableBalanceBdt', 'totalAdjustedBdt'],
          serverTimestampFields: ['updatedAt'],
          currentDocument: walletRes.updateTime
            ? { updateTime: walletRes.updateTime }
            : { exists: true },
        });

        if (holdTxnRes.ok && holdTxnRes.data) {
          writes.push({
            collectionName: 'walletTransactions',
            docId: holdTxnId,
            fields: { status: 'reversed' },
            updateMaskFields: ['status'],
            serverTimestampFields: ['updatedAt'],
            currentDocument: holdTxnRes.updateTime
              ? { updateTime: holdTxnRes.updateTime }
              : { exists: true },
          });
        }

        writes.push({
          collectionName: 'walletTransactions',
          docId: settlementTxnId,
          fields: {
            transactionId: settlementTxnId,
            resellerUid: ownerUid,
            orderId,
            withdrawalRequestId: '',
            type: 'franchising_order_refund',
            direction: 'credit',
            amount: totalAmountBdt,
            balanceAfterBdt: nextAvailBdt,
            currency: 'BDT',
            status: 'completed',
            description: `বাতিলকৃত অর্ডার #${orderId} বাবদ ওয়ালেট রিফান্ড ৳${totalAmountBdt}`.slice(
              0,
              400
            ),
            processedBy: admin.uid,
            idempotencyKey: `IDEM-REF-${orderId}`,
          },
          serverTimestampFields: ['createdAt', 'updatedAt'],
          currentDocument: { exists: false },
        });
      }
      walletRefundTxnId = settlementTxnId;
    }

    const commitOrderFields = stripUndefinedFields({
      status: nextStatus,
      adminNote: effectiveAdminNote,
      customerUpdateNote: effectiveCustomerUpdateNote,
      cancelReason: effectiveCancelReason,
      paymentStatus: nextPaymentStatus,
      walletFinalizeTxnId,
      walletRefundTxnId,
      ...(includeFulfillmentFields
        ? {
            fulfillmentVerified: isCompletedNow
              ? true
              : Boolean(existingOrder.fulfillmentVerified),
            fulfillmentReference:
              fulfillmentReference ||
              (typeof existingOrder.fulfillmentReference === 'string' &&
              existingOrder.fulfillmentReference
                ? existingOrder.fulfillmentReference
                : undefined),
            fulfilledAt: isCompletedNow
              ? nowIso
              : existingOrder.fulfilledAt
              ? toIsoStringSafe(existingOrder.fulfilledAt) || undefined
              : undefined,
            fulfilledByEmail: isCompletedNow
              ? admin.email
              : existingOrder.fulfilledByEmail || undefined,
          }
        : {}),
      statusHistory: nextHistory,
      updatedByEmail: admin.email,
      updatedAt: nowIso,
    });

    writes.push({
      collectionName: 'franchisingOrders',
      docId: orderId,
      fields: commitOrderFields,
      updateMaskFields: Object.keys(commitOrderFields),
      currentDocument: orderUpdateTime ? { updateTime: orderUpdateTime } : { exists: true },
    });

    writes.push({
      collectionName: 'adminAuditLogs',
      docId: auditLogId,
      fields: {
        logId: auditLogId,
        actionType: 'franchising_order_status_update',
        adminUid: admin.uid,
        adminEmail: admin.email,
        targetCollection: 'franchisingOrders',
        targetId: orderId,
        summaryBn: `অর্ডার #${orderId} এর স্ট্যাটাস "${prevStatus}" থেকে "${nextStatus}" এ পরিবর্তন।`.slice(
          0,
          500
        ),
        detailsJson: JSON.stringify({
          orderId,
          previousStatus: prevStatus,
          nextStatus,
          paymentStatus: nextPaymentStatus,
          fulfillmentVerified: commitOrderFields.fulfillmentVerified,
          fulfillmentReference: commitOrderFields.fulfillmentReference,
          adminNote,
          updatedAt: nowIso,
        }).slice(0, 1950),
      },
      serverTimestampFields: ['createdAt'],
      currentDocument: { exists: false },
    });

    let commitRes = await restCallbacks.commitWrites(writes, admin.idToken);
    // Compatibility fallback if remote deployed rules reject extended keys (customerUpdateNote / cancelReason)
    if (
      !commitRes.ok &&
      (commitRes.status === 403 || commitRes.status === 400) &&
      ('customerUpdateNote' in commitOrderFields || 'cancelReason' in commitOrderFields)
    ) {
      const compatOrderFields = { ...commitOrderFields };
      delete (compatOrderFields as any).customerUpdateNote;
      delete (compatOrderFields as any).cancelReason;
      const compatWrites = writes.map((w) =>
        w.collectionName === 'franchisingOrders'
          ? {
              ...w,
              fields: compatOrderFields,
              updateMaskFields: Object.keys(compatOrderFields),
            }
          : w
      );
      commitRes = await restCallbacks.commitWrites(compatWrites, admin.idToken);
    }

    if (!commitRes.ok) {
      // Check for concurrent idempotent completion
      if (commitRes.status === 409 || commitRes.errorCode === 'ALREADY_EXISTS' || commitRes.errorCode === 'FAILED_PRECONDITION') {
        const reFetched = await restCallbacks.fetchDocDetailed('franchisingOrders', orderId, admin.idToken);
        if (
          reFetched.ok &&
          reFetched.data &&
          reFetched.data.status === nextStatus &&
          reFetched.data.paymentStatus === nextPaymentStatus
        ) {
          return {
            statusCode: 200,
            payload: {
              ok: true,
              deduplicated: true,
              orderId,
              status: nextStatus,
              adminNote: String(reFetched.data.adminNote || effectiveAdminNote),
              customerUpdateNote: reFetched.data.customerUpdateNote,
              cancelReason: reFetched.data.cancelReason,
              paymentStatus: nextPaymentStatus,
              fulfillmentVerified: reFetched.data.fulfillmentVerified,
              fulfillmentReference: reFetched.data.fulfillmentReference,
              statusHistory: reFetched.data.statusHistory || nextHistory,
              updatedAt: reFetched.data.updatedAt || nowIso,
              messageBn:
                nextStatus === 'cancelled' && nextPaymentStatus === 'wallet_refunded'
                  ? `অর্ডার #${orderId} ইতিমধ্যে বাতিল ও ওয়ালেটে রিফান্ড সম্পন্ন হয়েছে।`
                  : `অর্ডার #${orderId} এর স্ট্যাটাস ইতিমধ্যে "${nextStatus}" হিসেবে আপডেট হয়েছে।`,
            },
          };
        }
      }

      console.error('[FranchisingOrderStatusUpdate] Atomic wallet REST commit failed:', {
        orderId,
        nextStatus,
        status: commitRes.status,
        errorCode: commitRes.errorCode,
        errorMessage: commitRes.errorMessage,
      });

      const errHttpStatus =
        commitRes.status === 429
          ? 429
          : commitRes.status === 403 || commitRes.status === 401
          ? commitRes.status
          : 500;
      return {
        statusCode: errHttpStatus,
        payload: {
          ok: false,
          errorCode:
            commitRes.status === 429
              ? 'FIRESTORE_QUOTA_EXCEEDED'
              : commitRes.status === 403 || commitRes.status === 401
              ? 'FIRESTORE_PERMISSION_DENIED'
              : 'ORDER_UPDATE_FAILED',
          detail: commitRes.errorMessage || commitRes.errorCode,
          messageBn:
            commitRes.status === 429
              ? 'Firestore কোটা সীমা অতিক্রম করায় অর্ডার স্ট্যাটাস আপডেট করা যায়নি।'
              : commitRes.status === 403 || commitRes.status === 401
              ? 'Firestore নিরাপত্তা নিয়ম বা অ্যাডমিন অনুমতি যাচাইয়ে অর্ডার আপডেট ব্লক হয়েছে।'
              : 'অর্ডার স্ট্যাটাস আপডেট করতে ব্যর্থ হয়েছে।',
        },
      };
    }

    let internalSavedRecord: Record<string, any> | undefined;
    if (internalAdminNote && restCallbacks.saveInternalOrderNote) {
      const noteRes = await restCallbacks
        .saveInternalOrderNote({
          orderId,
          internalNote: internalAdminNote,
          adminUid: admin.uid,
          adminEmail: admin.email,
          idToken: admin.idToken,
        })
        .catch(() => ({ ok: false, record: undefined }));
      internalSavedRecord = noteRes.record;
    }

    return {
      statusCode: 200,
      payload: {
        ok: true,
        orderId,
        status: nextStatus,
        adminNote: effectiveAdminNote,
        customerUpdateNote: effectiveCustomerUpdateNote,
        cancelReason: effectiveCancelReason,
        paymentStatus: nextPaymentStatus,
        fulfillmentVerified: commitOrderFields.fulfillmentVerified,
        fulfillmentReference: commitOrderFields.fulfillmentReference,
        statusHistory: nextHistory,
        updatedAt: nowIso,
        internalNoteRecord: internalSavedRecord,
        messageBn:
          nextStatus === 'cancelled' && nextPaymentStatus === 'wallet_refunded'
            ? `অর্ডার #${orderId} বাতিল এবং ওয়ালেটে ৳${totalAmountBdt} রিফান্ড সম্পন্ন হয়েছে।`
            : `অর্ডার #${orderId} এর স্ট্যাটাস সফলভাবে "${nextStatus}" এ আপডেট হয়েছে।`,
      },
    };
  }

  // Standard REST PATCH path (manual_reference orders or intermediate transitions)
  const patchPayload = stripUndefinedFields({
    status: nextStatus,
    adminNote: effectiveAdminNote,
    customerUpdateNote: effectiveCustomerUpdateNote,
    cancelReason: effectiveCancelReason,
    ...(includeFulfillmentFields
      ? {
          fulfillmentVerified: isCompletedNow
            ? true
            : Boolean(existingOrder.fulfillmentVerified),
          fulfillmentReference:
            fulfillmentReference ||
            (typeof existingOrder.fulfillmentReference === 'string' &&
            existingOrder.fulfillmentReference
              ? existingOrder.fulfillmentReference
              : undefined),
          fulfilledAt: isCompletedNow
            ? nowIso
            : existingOrder.fulfilledAt
            ? toIsoStringSafe(existingOrder.fulfilledAt) || undefined
            : undefined,
          fulfilledByEmail: isCompletedNow
            ? admin.email
            : existingOrder.fulfilledByEmail || undefined,
        }
      : {}),
    statusHistory: nextHistory,
    updatedByEmail: admin.email,
    updatedAt: nowIso,
  });

  let patchResult: FranchisingFirestoreWriteResult;
  if (restCallbacks.patchDocDetailed) {
    patchResult = await restCallbacks.patchDocDetailed(
      'franchisingOrders',
      orderId,
      patchPayload,
      admin.idToken
    );
  } else {
    const ok = await restCallbacks.patchDoc(
      'franchisingOrders',
      orderId,
      patchPayload,
      admin.idToken
    );
    patchResult = { ok, status: ok ? 200 : 500 };
  }

  // Fallback for remote strict rules if extended fields (including customerUpdateNote/cancelReason) were rejected with 403/400
  if (!patchResult.ok && (patchResult.status === 403 || patchResult.status === 400)) {
    const hasExtendedKeys =
      'customerUpdateNote' in patchPayload ||
      'cancelReason' in patchPayload ||
      'fulfillmentVerified' in patchPayload ||
      'fulfillmentReference' in patchPayload ||
      'fulfilledAt' in patchPayload ||
      'fulfilledByEmail' in patchPayload;

    if (hasExtendedKeys) {
      console.warn('[FranchisingOrderStatusUpdate] Retrying REST PATCH without extended fields after rejection:', {
        orderId,
        status: patchResult.status,
        errorCode: patchResult.errorCode,
        errorMessage: patchResult.errorMessage,
      });

      const phase1AdminNote =
        isCompletedNow && fulfillmentReference && !effectiveAdminNote.includes(fulfillmentReference)
          ? `${effectiveAdminNote ? `${effectiveAdminNote} | ` : ''}ডেলিভারি রেফারেন্স: ${fulfillmentReference}`.slice(
              0,
              1000
            )
          : nextStatus === 'cancelled' &&
            cancelOrChangeReason &&
            !effectiveAdminNote.includes(cancelOrChangeReason)
          ? `${effectiveAdminNote ? `${effectiveAdminNote} | ` : ''}বাতিলের কারণ: ${cancelOrChangeReason}`.slice(
              0,
              1000
            )
          : effectiveAdminNote;

      // First try preserving deployed fulfillment fields while only dropping customerUpdateNote/cancelReason
      const phase2WithoutNewNoteKeys = stripUndefinedFields({
        status: nextStatus,
        adminNote: phase1AdminNote,
        ...(includeFulfillmentFields
          ? {
              fulfillmentVerified: isCompletedNow
                ? true
                : Boolean(existingOrder.fulfillmentVerified),
              fulfillmentReference:
                fulfillmentReference ||
                (typeof existingOrder.fulfillmentReference === 'string' &&
                existingOrder.fulfillmentReference
                  ? existingOrder.fulfillmentReference
                  : undefined),
              fulfilledAt: isCompletedNow
                ? nowIso
                : existingOrder.fulfilledAt
                ? toIsoStringSafe(existingOrder.fulfilledAt) || undefined
                : undefined,
              fulfilledByEmail: isCompletedNow
                ? admin.email
                : existingOrder.fulfilledByEmail || undefined,
            }
          : {}),
        statusHistory: nextHistory,
        updatedByEmail: admin.email,
        updatedAt: nowIso,
      });

      if (
        'customerUpdateNote' in patchPayload ||
        'cancelReason' in patchPayload
      ) {
        if (restCallbacks.patchDocDetailed) {
          patchResult = await restCallbacks.patchDocDetailed(
            'franchisingOrders',
            orderId,
            phase2WithoutNewNoteKeys,
            admin.idToken
          );
        } else {
          const ok = await restCallbacks.patchDoc(
            'franchisingOrders',
            orderId,
            phase2WithoutNewNoteKeys,
            admin.idToken
          );
          patchResult = { ok, status: ok ? 200 : 500 };
        }
      }

      if (!patchResult.ok && (patchResult.status === 403 || patchResult.status === 400)) {
        const phase1PatchPayload = {
          status: nextStatus,
          adminNote: phase1AdminNote,
          statusHistory: nextHistory,
          updatedByEmail: admin.email,
          updatedAt: nowIso,
        };

        if (restCallbacks.patchDocDetailed) {
          patchResult = await restCallbacks.patchDocDetailed(
            'franchisingOrders',
            orderId,
            phase1PatchPayload,
            admin.idToken
          );
        } else {
          const ok = await restCallbacks.patchDoc(
            'franchisingOrders',
            orderId,
            phase1PatchPayload,
            admin.idToken
          );
          patchResult = { ok, status: ok ? 200 : 500 };
        }
      }
    }
  }

  if (!patchResult.ok) {
    console.error('[FranchisingOrderStatusUpdate] REST PATCH failed:', {
      orderId,
      nextStatus,
      httpStatus: patchResult.status,
      errorCode: patchResult.errorCode,
      errorMessage: patchResult.errorMessage,
    });
    const outStatus =
      patchResult.status === 429
        ? 429
        : patchResult.status === 403 || patchResult.status === 401
        ? patchResult.status
        : 500;
    return {
      statusCode: outStatus,
      payload: {
        ok: false,
        errorCode:
          patchResult.status === 429
            ? 'FIRESTORE_QUOTA_EXCEEDED'
            : patchResult.status === 403 || patchResult.status === 401
            ? 'FIRESTORE_PERMISSION_DENIED'
            : 'ORDER_UPDATE_FAILED',
        detail: patchResult.errorMessage || patchResult.errorCode,
        messageBn:
          patchResult.status === 429
            ? 'Firestore কোটা সীমা অতিক্রম করায় অর্ডার স্ট্যাটাস আপডেট করা যায়নি।'
            : patchResult.status === 403 || patchResult.status === 401
            ? 'Firestore অনুমতি যাচাইয়ে অর্ডার স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।'
            : 'অর্ডার স্ট্যাটাস আপডেট করতে ব্যর্থ হয়েছে।',
      },
    };
  }

  let internalSavedRecord: Record<string, any> | undefined;
  if (internalAdminNote && restCallbacks.saveInternalOrderNote) {
    const noteRes = await restCallbacks
      .saveInternalOrderNote({
        orderId,
        internalNote: internalAdminNote,
        adminUid: admin.uid,
        adminEmail: admin.email,
        idToken: admin.idToken,
      })
      .catch(() => ({ ok: false, record: undefined }));
    internalSavedRecord = noteRes.record;
  }

  try {
    const auditOk = await restCallbacks.writeAuditLog(
      auditLogId,
      {
        logId: auditLogId,
        actionType: 'franchising_order_status_update',
        adminUid: admin.uid,
        adminEmail: admin.email,
        targetCollection: 'franchisingOrders',
        targetId: orderId,
        summaryBn: `অর্ডার #${orderId} এর স্ট্যাটাস "${prevStatus}" থেকে "${nextStatus}" এ পরিবর্তন।`.slice(
          0,
          500
        ),
        detailsJson: JSON.stringify({
          orderId,
          previousStatus: prevStatus,
          nextStatus,
          paymentStatus: nextPaymentStatus || undefined,
          fulfillmentVerified: patchPayload.fulfillmentVerified,
          fulfillmentReference: patchPayload.fulfillmentReference,
          adminNote: effectiveAdminNote,
          cancelReason: effectiveCancelReason,
          hasInternalNoteUpdated: Boolean(internalAdminNote),
          updatedAt: nowIso,
        }).slice(0, 1950),
      },
      admin.idToken
    );
    if (auditOk === false) {
      console.warn('[FranchisingOrderStatusUpdate] Audit log write returned false for', orderId);
    }
  } catch (auditErr: any) {
    console.warn('[FranchisingOrderStatusUpdate] Audit log exception for', orderId, auditErr?.message);
  }

  return {
    statusCode: 200,
    payload: {
      ok: true,
      orderId,
      status: nextStatus,
      adminNote: effectiveAdminNote,
      customerUpdateNote: effectiveCustomerUpdateNote,
      cancelReason: effectiveCancelReason,
      paymentStatus: nextPaymentStatus || undefined,
      fulfillmentVerified: patchPayload.fulfillmentVerified,
      fulfillmentReference: patchPayload.fulfillmentReference,
      statusHistory: nextHistory,
      updatedAt: nowIso,
      internalNoteRecord: internalSavedRecord,
      messageBn: `অর্ডার #${orderId} এর স্ট্যাটাস সফলভাবে "${nextStatus}" এ আপডেট হয়েছে।`,
    },
  };
}
