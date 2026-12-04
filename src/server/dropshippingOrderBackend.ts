import crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import {
  type PlatformManagedProjectId,
  type PlatformProjectAvailabilityState,
  isPlatformProjectEnabled,
} from '../shared/platformProjects.ts';

export const DROPSHIPPING_CATALOG_PROJECT_IDS = [
  'all_products',
  'new_products',
  'boosting_products',
  'search_products',
  'top_selling',
  'customizable_products',
] as const;

export type DropshippingCatalogProjectId =
  (typeof DROPSHIPPING_CATALOG_PROJECT_IDS)[number];

export function isDropshippingCatalogProjectId(
  value: unknown
): value is DropshippingCatalogProjectId {
  return (
    typeof value === 'string' &&
    (DROPSHIPPING_CATALOG_PROJECT_IDS as readonly string[]).includes(value)
  );
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getOrderSourceTokenSecret(): string {
  const configured = String(process.env.ORDER_SOURCE_TOKEN_SECRET || '').trim();
  return configured.length >= 16 ? configured : EPHEMERAL_FALLBACK_SECRET;
}

export interface OrderSourceTokenPayload {
  v: 1;
  uid: string;
  sourceProject: DropshippingCatalogProjectId;
  productIds: string[];
  iat: number;
  exp: number;
  nonce: string;
}

function normalizeProductIds(rawIds: unknown): string[] {
  if (!Array.isArray(rawIds)) return [];
  const unique = new Set<string>();
  for (const raw of rawIds) {
    const clean = String(raw || '').trim().slice(0, 128);
    if (clean && /^[a-zA-Z0-9_-]+$/.test(clean)) {
      unique.add(clean);
    }
  }
  return Array.from(unique).sort();
}

export function signOrderSourceToken(params: {
  uid: string;
  sourceProject: DropshippingCatalogProjectId;
  productIds: string[];
  ttlSeconds?: number;
}): { token: string; payload: OrderSourceTokenPayload } {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(3600, params.ttlSeconds ?? 900));
  const payload: OrderSourceTokenPayload = {
    v: 1,
    uid: String(params.uid || '').trim(),
    sourceProject: params.sourceProject,
    productIds: normalizeProductIds(params.productIds),
    iat: nowSec,
    exp: nowSec + ttl,
    nonce: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOrderSourceTokenSecret())
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    payload,
  };
}

export function verifyOrderSourceToken(params: {
  token: unknown;
  expectedUid: string;
  expectedSourceProject: DropshippingCatalogProjectId;
  requiredProductIds: string[];
}): { ok: true; payload: OrderSourceTokenPayload } | { ok: false; errorCode: string; messageBn: string } {
  const raw = typeof params.token === 'string' ? params.token.trim() : '';
  if (!raw || !raw.includes('.')) {
    return {
      ok: false,
      errorCode: 'MISSING_OR_INVALID_SOURCE_TOKEN',
      messageBn: 'অর্ডার সোর্স ভেরিফিকেশন টোকেন পাওয়া যায়নি বা অবৈধ। অনুগ্রহ করে প্রোডাক্ট পেজ থেকে পুনরায় অর্ডার শুরু করুন।',
    };
  }
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      errorCode: 'INVALID_SOURCE_TOKEN_FORMAT',
      messageBn: 'অবৈধ অর্ডার সোর্স টোকেন ফরম্যাট।',
    };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getOrderSourceTokenSecret())
    .update(encoded)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return {
      ok: false,
      errorCode: 'TAMPERED_SOURCE_TOKEN',
      messageBn: 'অর্ডার সোর্স টোকেন যাচাই ব্যর্থ হয়েছে।',
    };
  }

  let payload: OrderSourceTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return {
      ok: false,
      errorCode: 'CORRUPT_SOURCE_TOKEN',
      messageBn: 'অর্ডার সোর্স টোকেন পড়া সম্ভব হয়নি।',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !payload ||
    payload.v !== 1 ||
    payload.uid !== params.expectedUid ||
    payload.sourceProject !== params.expectedSourceProject ||
    typeof payload.exp !== 'number' ||
    payload.exp < nowSec
  ) {
    return {
      ok: false,
      errorCode: 'SOURCE_TOKEN_MISMATCH_OR_EXPIRED',
      messageBn: 'অর্ডার সোর্স টোকেনটির মেয়াদ শেষ হয়েছে অথবা প্রজেক্ট/ব্যবহারকারীর সাথে মেলেনি।',
    };
  }

  const tokenProductSet = new Set(normalizeProductIds(payload.productIds));
  const reqIds = normalizeProductIds(params.requiredProductIds);
  if (reqIds.length === 0) {
    return {
      ok: false,
      errorCode: 'EMPTY_ORDER_PRODUCTS',
      messageBn: 'অর্ডারে কোনো বৈধ প্রোডাক্ট আইডি পাওয়া যায়নি।',
    };
  }
  for (const pid of reqIds) {
    if (!tokenProductSet.has(pid)) {
      return {
        ok: false,
        errorCode: 'SOURCE_TOKEN_PRODUCT_MISMATCH',
        messageBn: 'অর্ডারের প্রোডাক্ট তালিকা ভেরিফায়েড সোর্স টোকেনের সাথে মেলেনি।',
      };
    }
  }

  return { ok: true, payload };
}

export function detectCustomOrderSignals(
  orderPayload: Record<string, any>,
  productDocs: Array<Record<string, any>>
): boolean {
  if (orderPayload.isCustomOrder === true) return true;
  if (typeof orderPayload.customText === 'string' && orderPayload.customText.trim().length > 0) {
    return true;
  }
  if (
    typeof orderPayload.customDesignDataUrl === 'string' &&
    orderPayload.customDesignDataUrl.trim().length > 0
  ) {
    return true;
  }
  if (String(orderPayload.selectedColor || '').trim().toLowerCase() === 'custom') {
    return true;
  }
  for (const imgField of [
    orderPayload.selectedVariantImage,
    orderPayload.mainImageSnapshot,
    orderPayload.productImageUrl,
  ]) {
    if (typeof imgField === 'string' && imgField.trim().toLowerCase().startsWith('data:image/')) {
      return true;
    }
  }
  if (Array.isArray(orderPayload.cartItems)) {
    for (const item of orderPayload.cartItems) {
      if (!item || typeof item !== 'object') continue;
      if (item.isCustomOrder === true) return true;
      if (String(item.selectedColor || '').trim().toLowerCase() === 'custom') return true;
      if (
        typeof item.productImageUrl === 'string' &&
        item.productImageUrl.trim().toLowerCase().startsWith('data:image/')
      ) {
        return true;
      }
    }
  }
  for (const prod of productDocs) {
    if (prod.isCustomizable === true || prod.customizableOnly === true) {
      return true;
    }
  }
  return false;
}

export interface DropshippingOrderPersistenceAdapter {
  getUserAccountStatus: (uid: string) => Promise<string>;
  getProductById: (productId: string) => Promise<Record<string, any> | null>;
  getExistingOrderById: (orderId: string) => Promise<Record<string, any> | null>;
  persistOrderAtomically: (params: {
    orderId: string;
    orderDoc: Record<string, any>;
    initialHistoryEvent: Record<string, any>;
  }) => Promise<void>;
}

export function createAdminFirestoreDropshippingOrderAdapter(
  adminFirestore: Firestore
): DropshippingOrderPersistenceAdapter {
  return {
    async getUserAccountStatus(uid: string): Promise<string> {
      const snap = await adminFirestore.collection('users').doc(uid).get();
      if (!snap.exists) return 'active';
      return String(snap.data()?.accountStatus || 'active');
    },
    async getProductById(productId: string): Promise<Record<string, any> | null> {
      const snap = await adminFirestore.collection('products').doc(productId).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    },
    async getExistingOrderById(orderId: string): Promise<Record<string, any> | null> {
      const snap = await adminFirestore.collection('orders').doc(orderId).get();
      if (!snap.exists) return null;
      return { orderId: snap.id, ...(snap.data() || {}) };
    },
    async persistOrderAtomically({ orderId, orderDoc, initialHistoryEvent }) {
      const batch = adminFirestore.batch();
      batch.set(adminFirestore.collection('orders').doc(orderId), {
        ...orderDoc,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.set(
        adminFirestore
          .collection('orders')
          .doc(orderId)
          .collection('statusHistory')
          .doc('initial'),
        {
          ...initialHistoryEvent,
          createdAt: FieldValue.serverTimestamp(),
        }
      );
      await batch.commit();
    },
  };
}

export interface CreateAuthoritativeDropshippingOrderParams {
  caller: {
    uid: string;
    email: string;
    isAdmin?: boolean;
  };
  body: Record<string, any>;
  availabilityState: PlatformProjectAvailabilityState;
  adapter: DropshippingOrderPersistenceAdapter;
}

export interface CreateAuthoritativeDropshippingOrderOutcome {
  statusCode: number;
  payload: Record<string, any>;
}

function isValidSafeId(id: unknown): id is string {
  return typeof id === 'string' && id.length >= 2 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export async function createAuthoritativeDropshippingOrder(
  params: CreateAuthoritativeDropshippingOrderParams
): Promise<CreateAuthoritativeDropshippingOrderOutcome> {
  const { caller, body, availabilityState, adapter } = params;

  const rawSourceProject = body.sourceProject;
  if (!isDropshippingCatalogProjectId(rawSourceProject)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'MISSING_OR_INVALID_SOURCE_PROJECT',
        messageBn:
          'বৈধ অর্ডার সোর্স প্রজেক্ট অনুপস্থিত। সরাসরি সোর্স ছাড়া অর্ডার তৈরি করা যাবে না।',
      },
    };
  }
  const claimedSourceProject: DropshippingCatalogProjectId = rawSourceProject;

  const orderInput =
    body.order && typeof body.order === 'object'
      ? (body.order as Record<string, any>)
      : null;
  if (!orderInput) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ORDER_PAYLOAD',
        messageBn: 'অর্ডারের তথ্য সঠিক নয়।',
      },
    };
  }

  const orderId = String(orderInput.orderId || '').trim();
  if (!isValidSafeId(orderId)) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ORDER_ID',
        messageBn: 'অবৈধ অর্ডার আইডি।',
      },
    };
  }

  // Collect all product IDs referenced by this order
  const itemProductIds: string[] = [];
  if (Array.isArray(orderInput.cartItems) && orderInput.cartItems.length > 0) {
    for (const item of orderInput.cartItems) {
      if (item && typeof item === 'object' && item.productId) {
        itemProductIds.push(String(item.productId).trim());
      }
    }
  } else if (orderInput.productId) {
    itemProductIds.push(String(orderInput.productId).trim());
  }
  const normalizedProductIds = normalizeProductIds(itemProductIds);
  if (normalizedProductIds.length === 0) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'EMPTY_ORDER_PRODUCTS',
        messageBn: 'অর্ডারে কোনো বৈধ প্রোডাক্ট নির্বাচন করা হয়নি।',
      },
    };
  }

  // 1. Verify server-signed sourceToken (mandatory for non-admin orders)
  if (!caller.isAdmin) {
    const tokenCheck = verifyOrderSourceToken({
      token: body.sourceToken,
      expectedUid: caller.uid,
      expectedSourceProject: claimedSourceProject,
      requiredProductIds: normalizedProductIds,
    });
    if (!tokenCheck.ok) {
      return {
        statusCode: 403,
        payload: {
          ok: false,
          errorCode: tokenCheck.errorCode,
          messageBn: tokenCheck.messageBn,
        },
      };
    }
  }

  // 2. Verify active account status
  const accountStatus = await adapter.getUserAccountStatus(caller.uid);
  if (accountStatus === 'suspended' || accountStatus === 'blocked') {
    return {
      statusCode: 403,
      payload: {
        ok: false,
        errorCode: 'ACCOUNT_SUSPENDED',
        messageBn: 'আপনার অ্যাকাউন্টটি বর্তমানে স্থগিত বা ব্লক করা আছে।',
      },
    };
  }

  // 3. Load authoritative product documents from Firestore for independent verification
  const loadedProducts: Array<Record<string, any>> = [];
  const productById = new Map<string, Record<string, any>>();
  for (const pid of normalizedProductIds) {
    const prod = await adapter.getProductById(pid);
    if (prod) {
      if (prod.publicationStatus && prod.publicationStatus !== 'published' && !caller.isAdmin) {
        return {
          statusCode: 403,
          payload: {
            ok: false,
            errorCode: 'PRODUCT_NOT_PUBLISHED',
            messageBn: 'নির্বাচিত পণ্যটি বর্তমানে প্রকাশিত নয়।',
          },
        };
      }
      loadedProducts.push(prod);
      productById.set(pid, prod);
    }
  }

  // 4. Independent server-side source attribution & project availability enforcement
  const requiredProjects = new Set<DropshippingCatalogProjectId>([claimedSourceProject]);

  const detectedCustomOrder = detectCustomOrderSignals(
    {
      ...orderInput,
      isCustomOrder: body.isCustomOrder ?? orderInput.isCustomOrder,
      customText: body.customText ?? orderInput.customText,
      customDesignDataUrl: body.customDesignDataUrl ?? orderInput.customDesignDataUrl,
    },
    loadedProducts
  );
  if (detectedCustomOrder) {
    requiredProjects.add('customizable_products');
  }

  for (const prod of loadedProducts) {
    const exclusive = prod.exclusiveProject || prod.restrictedProject;
    if (isDropshippingCatalogProjectId(exclusive)) {
      requiredProjects.add(exclusive);
    }
    if (prod.boostingOnly === true) {
      requiredProjects.add('boosting_products');
    }
  }

  // If claiming boosting_products, verify products actually qualify for boosting
  if (claimedSourceProject === 'boosting_products' && loadedProducts.length > 0 && !caller.isAdmin) {
    for (const prod of loadedProducts) {
      const qualifies =
        prod.isBoosting === true || (prod.isBoosting === undefined && prod.featured === true);
      if (!qualifies) {
        return {
          statusCode: 403,
          payload: {
            ok: false,
            errorCode: 'SOURCE_PROJECT_PRODUCT_MISMATCH',
            messageBn: 'নির্বাচিত পণ্যটি বুস্টিং প্রোডাক্ট ক্যাটালগের অন্তর্ভুক্ত নয়।',
          },
        };
      }
    }
  }

  // Enforce availability of ALL required projects (claimed + independently inferred)
  if (!caller.isAdmin) {
    for (const projId of requiredProjects) {
      if (!isPlatformProjectEnabled(availabilityState, projId as PlatformManagedProjectId)) {
        const entry = availabilityState.projects[projId as PlatformManagedProjectId];
        return {
          statusCode: 403,
          payload: {
            ok: false,
            errorCode: 'PROJECT_UNAVAILABLE',
            projectId: projId,
            messageBn:
              entry?.messageBn ||
              'এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে। খুব শীঘ্রই চালু করা হবে।',
          },
        };
      }
    }
  }

  // 5. Idempotency check for existing order
  const existing = await adapter.getExistingOrderById(orderId);
  if (existing) {
    if (
      existing.ownerUid === caller.uid &&
      (!orderInput.idempotencyKey || existing.idempotencyKey === orderInput.idempotencyKey)
    ) {
      return {
        statusCode: 200,
        payload: {
          ok: true,
          idempotentReplay: true,
          order: existing,
        },
      };
    }
    return {
      statusCode: 409,
      payload: {
        ok: false,
        errorCode: 'ORDER_ID_CONFLICT',
        messageBn: 'এই অর্ডার আইডি ইতিমধ্যে ব্যবহৃত হয়েছে।',
      },
    };
  }

  // 6. Validate core order fields & pricing against authoritative catalog
  const quantity = Math.round(Number(orderInput.quantity) || 0);
  const basePricePerUnitBdt = Number(orderInput.basePricePerUnitBdt);
  const sellingPricePerUnitBdt = Number(orderInput.sellingPricePerUnitBdt);
  const deliveryChargeBdt = Number(orderInput.deliveryChargeBdt);

  if (
    quantity < 1 ||
    quantity > 500 ||
    !Number.isFinite(basePricePerUnitBdt) ||
    basePricePerUnitBdt <= 0 ||
    !Number.isFinite(sellingPricePerUnitBdt) ||
    sellingPricePerUnitBdt < basePricePerUnitBdt ||
    !Number.isFinite(deliveryChargeBdt) ||
    deliveryChargeBdt < 0 ||
    deliveryChargeBdt > 5000
  ) {
    return {
      statusCode: 400,
      payload: {
        ok: false,
        errorCode: 'INVALID_ORDER_AMOUNTS',
        messageBn: 'অর্ডারের মূল্য, পরিমাণ বা ডেলিভারি চার্জ সঠিক নয়।',
      },
    };
  }

  // Verify submitted base prices are not lowered below authoritative catalog base price
  if (Array.isArray(orderInput.cartItems) && orderInput.cartItems.length > 0) {
    for (const item of orderInput.cartItems) {
      if (!item || typeof item !== 'object') continue;
      const prod = productById.get(String(item.productId || '').trim());
      if (prod && typeof prod.resellerBasePriceBdt === 'number' && prod.resellerBasePriceBdt > 0) {
        const itemBase = Number(item.basePricePerUnitBdt ?? item.resellerPrice ?? 0);
        const itemSell = Number(item.sellingPricePerUnitBdt ?? item.sellingPrice ?? item.unitPrice ?? 0);
        if (itemBase < prod.resellerBasePriceBdt || itemSell < prod.resellerBasePriceBdt) {
          return {
            statusCode: 400,
            payload: {
              ok: false,
              errorCode: 'PRICE_BELOW_CATALOG_BASE',
              messageBn: 'পণ্যের মূল্য অনুমোদিত নির্ধারিত মূল্যের চেয়ে কম হতে পারবে না।',
            },
          };
        }
      }
    }
  } else {
    const primaryProd = productById.get(normalizedProductIds[0]);
    if (
      primaryProd &&
      typeof primaryProd.resellerBasePriceBdt === 'number' &&
      primaryProd.resellerBasePriceBdt > 0 &&
      (basePricePerUnitBdt < primaryProd.resellerBasePriceBdt ||
        sellingPricePerUnitBdt < primaryProd.resellerBasePriceBdt)
    ) {
      return {
        statusCode: 400,
        payload: {
          ok: false,
          errorCode: 'PRICE_BELOW_CATALOG_BASE',
          messageBn: 'পণ্যের মূল্য অনুমোদিত নির্ধারিত মূল্যের চেয়ে কম হতে পারবে না।',
        },
      };
    }
  }

  const nowIso = new Date().toISOString();
  const authoritativeSourceProject: DropshippingCatalogProjectId = detectedCustomOrder
    ? 'customizable_products'
    : claimedSourceProject;

  const cleanOrderDoc: Record<string, any> = {
    ...orderInput,
    orderId,
    ownerUid: caller.uid,
    ownerEmail: caller.email,
    status: 'pending',
    cancelReason: '',
    cancelRequestStatus: 'none',
    returnReason: '',
    returnRequestStatus: 'none',
    sourceProject: authoritativeSourceProject,
    orderSourceVerifiedBy: 'server',
    sourceVerifiedAt: nowIso,
    isCustomOrder: detectedCustomOrder,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Never allow client to spoof admin-only settlement/delivery fields on creation
  delete cleanOrderDoc.profitCreditedToWallet;
  delete cleanOrderDoc.profitWalletTransactionId;
  delete cleanOrderDoc.deliveryRefundedToWallet;

  const initialHistoryNote =
    typeof body.initialStatusNote === 'string' && body.initialStatusNote.trim().length >= 2
      ? body.initialStatusNote.trim().slice(0, 380)
      : `রিসেলার কর্তৃক নতুন অর্ডার প্লেস করা হয়েছে (${authoritativeSourceProject})।`;

  const initialHistoryEvent = {
    eventId: 'initial',
    orderId,
    ownerUid: caller.uid,
    status: 'pending',
    note: initialHistoryNote,
    actorRole: 'customer_reseller',
    createdAt: nowIso,
  };

  await adapter.persistOrderAtomically({
    orderId,
    orderDoc: cleanOrderDoc,
    initialHistoryEvent,
  });

  return {
    statusCode: 201,
    payload: {
      ok: true,
      order: cleanOrderDoc,
    },
  };
}

export function filterProductsForCatalogProject(
  products: Array<Record<string, any>>,
  projectId: DropshippingCatalogProjectId
): Array<Record<string, any>> {
  const published = products.filter((p) => p && p.publicationStatus === 'published');
  switch (projectId) {
    case 'boosting_products':
      return published.filter(
        (p) => p.isBoosting === true || (p.isBoosting === undefined && p.featured === true)
      );
    case 'new_products':
      return [...published].sort((a, b) =>
        String(b.createdAt || b.updatedAt || '').localeCompare(
          String(a.createdAt || a.updatedAt || '')
        )
      );
    case 'all_products':
    case 'search_products':
    case 'top_selling':
    case 'customizable_products':
    default:
      return published;
  }
}
