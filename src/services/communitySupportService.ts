import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CommunityOptionId,
  CommunitySupportOptionConfig,
  CommunitySupportSettings,
} from '../types/commerce';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';

export const COMMUNITY_SUPPORT_DOC_ID = 'community_support_config';
const COMMUNITY_SUPPORT_CACHE_KEY = 'alfatiha_community_support_settings_v1';
const COMMUNITY_SUPPORT_SYNC_EVENT = 'alfatiha-community-support-updated';
const BOOTSTRAPPED_ADMIN_EMAIL = 'smhasibur01324@gmail.com';

export const CANONICAL_COMMUNITY_OPTIONS: readonly CommunitySupportOptionConfig[] = [
  {
    id: 'telegram',
    labelBn: 'টেলিগ্রাম চ্যানেল',
    labelEn: 'Telegram Channel',
    enabled: true,
    order: 1,
    url: '',
    phoneNumber: '',
  },
  {
    id: 'facebook',
    labelBn: 'ফেসবুক গ্রুপ',
    labelEn: 'Facebook Group',
    enabled: true,
    order: 2,
    url: '',
    phoneNumber: '',
  },
  {
    id: 'whatsapp',
    labelBn: 'হোয়াটসঅ্যাপ',
    labelEn: 'WhatsApp',
    enabled: true,
    order: 3,
    url: '',
    phoneNumber: '',
  },
  {
    id: 'youtube',
    labelBn: 'ইউটিউব চ্যানেল',
    labelEn: 'YouTube Channel',
    enabled: true,
    order: 4,
    url: '',
    phoneNumber: '',
  },
  {
    id: 'official_support',
    labelBn: 'অফিসিয়াল সাপোর্ট সেন্টার',
    labelEn: 'Official Support Center',
    enabled: true,
    order: 5,
    url: '',
    phoneNumber: '',
  },
] as const;

export const DEFAULT_COMMUNITY_SUPPORT_SETTINGS: CommunitySupportSettings = {
  docId: COMMUNITY_SUPPORT_DOC_ID,
  items: CANONICAL_COMMUNITY_OPTIONS.map((item) => ({ ...item })),
  updatedBy: 'system',
  updatedAt: '',
};

export function sanitizeExternalCommunityUrl(
  rawUrl: string,
  optionId?: CommunityOptionId
): { valid: boolean; normalized: string; errorBn?: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:')
  ) {
    return {
      valid: false,
      normalized: '',
      errorBn: 'নিরাপত্তার কারণে এই ধরনের URL গ্রহণযোগ্য নয়। সঠিক https:// লিংক দিন।',
    };
  }

  // Allow plain WhatsApp phone numbers to automatically resolve cleanly to https://wa.me/
  if (optionId === 'whatsapp' && /^[+\d\s\-()]{8,20}$/.test(trimmed)) {
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length >= 8 && digitsOnly.length <= 16) {
      const normalizedDigits =
        digitsOnly.startsWith('01') && digitsOnly.length === 11
          ? `88${digitsOnly}`
          : digitsOnly;
      return {
        valid: true,
        normalized: `https://wa.me/${normalizedDigits}`,
      };
    }
  }

  const candidate =
    lower.startsWith('https://') || lower.startsWith('http://')
      ? trimmed
      : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        normalized: '',
        errorBn: 'অনুগ্রহ করে সঠিক http:// বা https:// লিংক ব্যবহার করুন।',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        valid: false,
        normalized: '',
        errorBn: 'সঠিক ডোমেইনসহ পূর্ণ লিংক লিখুন (যেমন https://t.me/...)।',
      };
    }
    return {
      valid: true,
      normalized: parsed.toString().slice(0, 300),
    };
  } catch {
    return {
      valid: false,
      normalized: '',
      errorBn: 'লিংকের ফরম্যাট সঠিক নয়। অনুগ্রহ করে https:// দিয়ে সঠিক URL দিন।',
    };
  }
}

export function sanitizeSupportPhoneNumber(rawPhone: string): {
  valid: boolean;
  display: string;
  telHref: string | null;
  errorBn?: string;
} {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    return { valid: true, display: '', telHref: null };
  }

  // Strip spaces, dashes, parentheses while preserving a single leading +
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 18) {
    return {
      valid: false,
      display: trimmed,
      telHref: null,
      errorBn: 'সঠিক অফিসিয়াল ফোন নম্বর দিন (যেমন +8801XXXXXXXXX অথবা 01XXXXXXXXX)।',
    };
  }

  const normalizedTel = `${hasPlus ? '+' : ''}${digits}`;
  return {
    valid: true,
    display: trimmed.slice(0, 40),
    telHref: `tel:${normalizedTel}`,
  };
}

export function normalizeCommunitySupportItems(
  inputItems: Partial<CommunitySupportOptionConfig>[] | undefined | null
): CommunitySupportOptionConfig[] {
  const byId = new Map<CommunityOptionId, Partial<CommunitySupportOptionConfig>>();
  if (Array.isArray(inputItems)) {
    inputItems.forEach((item) => {
      if (
        item &&
        item.id &&
        CANONICAL_COMMUNITY_OPTIONS.some((canon) => canon.id === item.id)
      ) {
        byId.set(item.id, item);
      }
    });
  }

  const merged = CANONICAL_COMMUNITY_OPTIONS.map((canon) => {
    const existing = byId.get(canon.id);
    return {
      id: canon.id,
      labelBn: canon.labelBn,
      labelEn: canon.labelEn,
      enabled: typeof existing?.enabled === 'boolean' ? existing.enabled : true,
      order:
        typeof existing?.order === 'number' && Number.isFinite(existing.order)
          ? existing.order
          : canon.order,
      url:
        canon.id === 'official_support'
          ? ''
          : String(existing?.url ?? '').trim().slice(0, 300),
      phoneNumber:
        canon.id === 'official_support'
          ? String(existing?.phoneNumber ?? '').trim().slice(0, 40)
          : '',
    };
  });

  merged.sort((a, b) => a.order - b.order);
  return merged.map((item, idx) => ({
    ...item,
    order: idx + 1,
  }));
}

export function getOrderedCommunityOptions(
  settings: CommunitySupportSettings,
  includeDisabled = false
): CommunitySupportOptionConfig[] {
  const normalized = normalizeCommunitySupportItems(settings?.items);
  return includeDisabled
    ? normalized
    : normalized.filter((item) => item.enabled !== false);
}

function mapRawDocToCommunitySupportSettings(
  raw: Record<string, unknown> | null | undefined
): CommunitySupportSettings {
  if (!raw) {
    return DEFAULT_COMMUNITY_SUPPORT_SETTINGS;
  }

  let parsedItems: Partial<CommunitySupportOptionConfig>[] = [];
  if (typeof raw.revisionHistoryJson === 'string' && raw.revisionHistoryJson.trim()) {
    try {
      const parsed = JSON.parse(raw.revisionHistoryJson);
      if (Array.isArray(parsed)) {
        parsedItems = parsed;
      } else if (parsed && Array.isArray(parsed.items)) {
        parsedItems = parsed.items;
      }
    } catch {
      parsedItems = [];
    }
  }

  const byId = new Map<CommunityOptionId, Partial<CommunitySupportOptionConfig>>();
  parsedItems.forEach((item) => {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  });

  const hydratedItems: Partial<CommunitySupportOptionConfig>[] =
    CANONICAL_COMMUNITY_OPTIONS.map((canon) => {
      const parsedEntry = byId.get(canon.id);
      if (canon.id === 'telegram') {
        return {
          ...canon,
          ...parsedEntry,
          url: String(
            parsedEntry?.url ?? raw.supportInstructionsBn ?? ''
          ).trim(),
        };
      }
      if (canon.id === 'facebook') {
        return {
          ...canon,
          ...parsedEntry,
          url: String(parsedEntry?.url ?? raw.facebookUrl ?? '').trim(),
        };
      }
      if (canon.id === 'whatsapp') {
        return {
          ...canon,
          ...parsedEntry,
          url: String(parsedEntry?.url ?? raw.whatsappNumber ?? '').trim(),
        };
      }
      if (canon.id === 'youtube') {
        return {
          ...canon,
          ...parsedEntry,
          url: String(parsedEntry?.url ?? raw.youtubeUrl ?? '').trim(),
        };
      }
      return {
        ...canon,
        ...parsedEntry,
        phoneNumber: String(
          parsedEntry?.phoneNumber ?? raw.contactPhone ?? ''
        ).trim(),
      };
    });

  const rawUpdatedAt = raw.updatedAt as
    | { toDate?: () => Date }
    | string
    | undefined;
  const updatedAtIso =
    typeof rawUpdatedAt === 'object' &&
    rawUpdatedAt &&
    typeof rawUpdatedAt.toDate === 'function'
      ? rawUpdatedAt.toDate().toISOString()
      : String(rawUpdatedAt || '');

  return {
    docId: COMMUNITY_SUPPORT_DOC_ID,
    items: normalizeCommunitySupportItems(hydratedItems),
    updatedBy: String(raw.updatedBy || 'system'),
    updatedAt: updatedAtIso,
  };
}

function readCachedCommunitySupportSettings(): CommunitySupportSettings {
  if (typeof window === 'undefined') {
    return DEFAULT_COMMUNITY_SUPPORT_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(COMMUNITY_SUPPORT_CACHE_KEY);
    if (!raw) return DEFAULT_COMMUNITY_SUPPORT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CommunitySupportSettings>;
    return {
      docId: COMMUNITY_SUPPORT_DOC_ID,
      items: normalizeCommunitySupportItems(parsed?.items),
      updatedBy: String(parsed?.updatedBy || 'system'),
      updatedAt: String(parsed?.updatedAt || ''),
    };
  } catch {
    return DEFAULT_COMMUNITY_SUPPORT_SETTINGS;
  }
}

function writeCachedCommunitySupportSettings(
  settings: CommunitySupportSettings
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      COMMUNITY_SUPPORT_CACHE_KEY,
      JSON.stringify({
        docId: COMMUNITY_SUPPORT_DOC_ID,
        items: normalizeCommunitySupportItems(settings.items),
        updatedBy: settings.updatedBy,
        updatedAt: settings.updatedAt,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeToCommunitySupportSettings(
  onSettings: (settings: CommunitySupportSettings) => void,
  onError?: (err: Error) => void
): () => void {
  const initialCached = readCachedCommunitySupportSettings();
  if (isQuotaCircuitOpen()) {
    onSettings(initialCached);
    return () => {};
  }

  return createSharedMulticastSubscription<CommunitySupportSettings>({
    key: `doc:siteContent/${COMMUNITY_SUPPORT_DOC_ID}`,
    getInitialValue: readCachedCommunitySupportSettings,
    onData: onSettings,
    onError,
    startListener: (emit) => {
      if (isQuotaCircuitOpen()) {
        emit(readCachedCommunitySupportSettings());
        return () => {};
      }

      const handleLocalUpdate = () => {
        emit(readCachedCommunitySupportSettings());
      };

      if (typeof window !== 'undefined') {
        window.addEventListener(COMMUNITY_SUPPORT_SYNC_EVENT, handleLocalUpdate);
      }

      const docRef = doc(db, 'siteContent', COMMUNITY_SUPPORT_DOC_ID);
      const unsubSnapshot = onSnapshot(
        docRef,
        (snapshot) => {
          if (!snapshot.exists()) {
            const current = readCachedCommunitySupportSettings();
            emit(current);
            return;
          }
          const mapped = mapRawDocToCommunitySupportSettings(
            snapshot.data() as Record<string, unknown>
          );
          writeCachedCommunitySupportSettings(mapped);
          emit(mapped);
        },
        (err) => {
          isFirestoreQuotaError(err);
          isOfflineOrTokenServiceError(err);
          emit(readCachedCommunitySupportSettings());
        }
      );

      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener(
            COMMUNITY_SUPPORT_SYNC_EVENT,
            handleLocalUpdate
          );
        }
        unsubSnapshot();
      };
    },
  });
}

async function verifyAdminIdentityForCommunitySave(): Promise<{
  uid: string;
  email: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error(
      'কমিউনিটি সেটিংস সংরক্ষণের জন্য অনুগ্রহ করে অ্যাডমিন অ্যাকাউন্টে লগইন করুন।'
    );
  }
  const emailLower = (user.email || '').trim().toLowerCase();
  if (emailLower === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified) {
    return { uid: user.uid, email: user.email || BOOTSTRAPPED_ADMIN_EMAIL };
  }
  const adminSnap = await getDoc(doc(db, 'admins', user.uid));
  if (adminSnap.exists()) {
    return { uid: user.uid, email: user.email || '' };
  }
  throw new Error(
    'এই সেটিংস পরিবর্তনের জন্য অনুমোদিত অ্যাডমিন অনুমতি প্রয়োজন।'
  );
}

export async function adminSaveCommunitySupportSettings(
  itemsInput: CommunitySupportOptionConfig[]
): Promise<{
  ok: boolean;
  settings: CommunitySupportSettings;
  messageBn: string;
}> {
  const admin = await verifyAdminIdentityForCommunitySave();
  const ordered = normalizeCommunitySupportItems(itemsInput);

  // Validate all social URLs and the support phone number before saving
  const validatedItems: CommunitySupportOptionConfig[] = [];
  for (const item of ordered) {
    if (item.id === 'official_support') {
      const phoneCheck = sanitizeSupportPhoneNumber(item.phoneNumber);
      if (!phoneCheck.valid) {
        throw new Error(
          phoneCheck.errorBn || 'অফিসিয়াল সাপোর্ট ফোন নম্বর সঠিক নয়।'
        );
      }
      validatedItems.push({
        ...item,
        url: '',
        phoneNumber: phoneCheck.display,
      });
    } else {
      const urlCheck = sanitizeExternalCommunityUrl(item.url, item.id);
      if (!urlCheck.valid) {
        throw new Error(
          `${item.labelBn}: ${urlCheck.errorBn || 'সঠিক URL দিন।'}`
        );
      }
      validatedItems.push({
        ...item,
        url: urlCheck.normalized,
        phoneNumber: '',
      });
    }
  }

  const getField = (id: CommunityOptionId) =>
    validatedItems.find((i) => i.id === id);

  const compactPayload = validatedItems.map((i) => ({
    id: i.id,
    enabled: i.enabled,
    order: i.order,
    url: i.url,
    phoneNumber: i.phoneNumber,
  }));

  const serializedJson = JSON.stringify({
    version: 1,
    items: compactPayload,
  }).slice(0, 9800);

  // Strictly adheres to existing live firestore.rules isValidSiteContent allowlist
  await setDoc(doc(db, 'siteContent', COMMUNITY_SUPPORT_DOC_ID), {
    docId: COMMUNITY_SUPPORT_DOC_ID,
    isPublished: true,
    supportInstructionsBn: (getField('telegram')?.url || '').slice(0, 300),
    facebookUrl: (getField('facebook')?.url || '').slice(0, 300),
    whatsappNumber: (getField('whatsapp')?.url || '').slice(0, 300),
    youtubeUrl: (getField('youtube')?.url || '').slice(0, 300),
    contactPhone: (getField('official_support')?.phoneNumber || '').slice(0, 40),
    revisionHistoryJson: serializedJson,
    updatedBy: admin.uid,
    updatedAt: serverTimestamp(),
  });

  const nextSettings: CommunitySupportSettings = {
    docId: COMMUNITY_SUPPORT_DOC_ID,
    items: validatedItems,
    updatedBy: admin.uid,
    updatedAt: new Date().toISOString(),
  };

  writeCachedCommunitySupportSettings(nextSettings);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(COMMUNITY_SUPPORT_SYNC_EVENT));
  }

  return {
    ok: true,
    settings: nextSettings,
    messageBn: 'কমিউনিটি ও অফিসিয়াল সাপোর্ট সেটিংস সফলভাবে সংরক্ষিত হয়েছে!',
  };
}
