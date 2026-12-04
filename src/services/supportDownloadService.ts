/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';

export interface SupportDownloadSettings {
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
  updatedAt?: any;
}

export const DEFAULT_SUPPORT_DOWNLOAD_SETTINGS: SupportDownloadSettings = {
  docId: 'global',
  whatsappSupportEnabled: true,
  whatsappNumber: '+8801700000000',
  whatsappSupportDescription: 'যেকোনো প্রয়োজনে আমাদের WhatsApp নম্বরে যোগাযোগ করুন।',
  aiBotDownloadEnabled: true,
  aiBotDownloadTitle: 'AI বটটি ডাউনলোড করুন',
  aiBotDownloadDescription: 'আপনার AI বটটি ডাউনলোড করে ব্যবহার শুরু করুন।',
  aiBotDownloadUrl: '',
  aiBotDownloadButtonText: 'ডাউনলোড করুন',
};

/**
 * Access rule check:
 * Show WhatsApp Support and AI Bot Download only when ALL required conditions are satisfied:
 * 1. Authenticated
 * 2. Subscription exists and is active (status === 'active')
 * 3. Subscription has not expired (expiresAt > now)
 * 4. Payment has been verified & approved by an authorized admin (lastApprovedPaymentId or approved payment record)
 * 5. Relevant admin setting is enabled and configured
 */
export function isUserEligibleForSupportAndDownloads(params: {
  isAuthenticated: boolean;
  userSubscription: {
    status?: string;
    expiresAt?: string;
    lastApprovedPaymentId?: string;
  } | null;
  userPayments?: Array<{ status?: string }>;
}): boolean {
  if (!params.isAuthenticated || !params.userSubscription) {
    return false;
  }

  const sub = params.userSubscription;
  if (sub.status !== 'active') {
    return false;
  }

  // Check expiration
  if (sub.expiresAt) {
    const expTime = new Date(sub.expiresAt).getTime();
    if (!Number.isNaN(expTime) && expTime <= Date.now()) {
      return false;
    }
  }

  // Check approval
  const hasApprovedPayment = Boolean(
    sub.lastApprovedPaymentId ||
      params.userPayments?.some((p) => p.status === 'approved')
  );

  return hasApprovedPayment;
}

const SETTINGS_CACHE_KEY = 'alfatiha_support_download_settings_cache_v1';
const SETTINGS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes TTL

let memorySupportSettingsCache: {
  settings: SupportDownloadSettings;
  cachedAtMs: number;
} | null = null;

export function getCachedSupportDownloadSettings(): SupportDownloadSettings {
  if (memorySupportSettingsCache) {
    return memorySupportSettingsCache.settings;
  }
  if (typeof window === 'undefined') return DEFAULT_SUPPORT_DOWNLOAD_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return DEFAULT_SUPPORT_DOWNLOAD_SETTINGS;
    const parsed = JSON.parse(raw);
    const merged: SupportDownloadSettings = {
      ...DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
      ...parsed,
      docId: 'global',
    };
    memorySupportSettingsCache = {
      settings: merged,
      cachedAtMs: Date.now(),
    };
    return merged;
  } catch {
    return DEFAULT_SUPPORT_DOWNLOAD_SETTINGS;
  }
}

export function cacheSupportDownloadSettings(settings: SupportDownloadSettings): void {
  const merged: SupportDownloadSettings = {
    ...DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
    ...settings,
    docId: 'global',
  };
  memorySupportSettingsCache = {
    settings: merged,
    cachedAtMs: Date.now(),
  };
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota
  }
}

/**
 * Validates and formats a WhatsApp phone number.
 * Supports Bangladeshi domestic (01XXXXXXXXX) and international (+880XXXXXXXXXX) formats.
 */
export function validateWhatsAppNumber(phone: string): {
  isValid: boolean;
  cleanDigits: string;
  displayFormatted: string;
  error?: string;
} {
  const trimmed = (phone || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      cleanDigits: '',
      displayFormatted: '',
      error: 'WhatsApp নম্বর খালি রাখা যাবে না।',
    };
  }

  // Remove non-digit characters except leading +
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (digitsOnly.length < 8 || digitsOnly.length > 15) {
    return {
      isValid: false,
      cleanDigits: digitsOnly,
      displayFormatted: trimmed,
      error: 'একটি বৈধ আন্তর্জাতিক WhatsApp নম্বর দিন (১০-১৫ ডিজিট)।',
    };
  }

  // Handle Bangladeshi numbers
  let internationalDigits = digitsOnly;
  if (digitsOnly.startsWith('01') && digitsOnly.length === 11) {
    internationalDigits = `880${digitsOnly.slice(1)}`;
  } else if (digitsOnly.startsWith('8801') && digitsOnly.length === 13) {
    internationalDigits = digitsOnly;
  }

  const display = `+${internationalDigits}`;

  return {
    isValid: true,
    cleanDigits: internationalDigits,
    displayFormatted: display,
  };
}

/**
 * Builds a direct wa.me link with international country code.
 */
export function buildWhatsAppChatUrl(
  phone: string,
  prefilledText = 'হ্যালো, আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম সাপোর্ট প্রয়োজন।'
): string | null {
  const validation = validateWhatsAppNumber(phone);
  if (!validation.isValid || !validation.cleanDigits) {
    return null;
  }

  const encodedText = encodeURIComponent(prefilledText);
  return `https://wa.me/${validation.cleanDigits}?text=${encodedText}`;
}

/**
 * Validates a download URL (Google Drive or external storage).
 */
export function validateDownloadUrl(url: string): {
  isValid: boolean;
  isGoogleDrive: boolean;
  error?: string;
} {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      isGoogleDrive: false,
      error: 'ডাউনলোড URL প্রদান করুন।',
    };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        isValid: false,
        isGoogleDrive: false,
        error: 'URL অবশ্যই http:// অথবা https:// দিয়ে শুরু হতে হবে।',
      };
    }

    const host = parsed.hostname.toLowerCase();
    const isGoogleDrive =
      host.includes('drive.google.com') ||
      host.includes('docs.google.com') ||
      host.includes('googleusercontent.com');

    return {
      isValid: true,
      isGoogleDrive,
    };
  } catch {
    return {
      isValid: false,
      isGoogleDrive: false,
      error: 'একটি বৈধ URL প্রদান করুন (যেমন: https://drive.google.com/...)।',
    };
  }
}

/**
 * Normalizes Google Drive link for download accessibility.
 * Converts /file/d/{id}/view share links to direct or preview links.
 */
export function normalizeGoogleDriveUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';

  const driveMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch && driveMatch[1]) {
    const fileId = driveMatch[1];
    return `https://drive.google.com/uc?export=download&id=${fileId}`;
  }

  return trimmed;
}

/**
 * Subscribes to real-time Support & Download settings using a shared singleton listener.
 * Avoids duplicate Firestore subscriptions across components, serves cached data immediately,
 * cleanly unsubscribes when the last subscriber unmounts, and never loops on quota errors.
 */
export function subscribeToSupportDownloadSettings(
  onUpdate: (settings: SupportDownloadSettings) => void,
  onError?: (error: Error) => void
): () => void {
  return createSharedMulticastSubscription<SupportDownloadSettings>({
    key: 'doc:supportDownloadSettings/global',
    getInitialCachedValue: () => getCachedSupportDownloadSettings(),
    onValue: onUpdate,
    onError,
    startSource: (emit, emitErr) => {
      const docRef = doc(db, 'supportDownloadSettings', 'global');
      try {
        return onSnapshot(
          docRef,
          (snapshot) => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              const merged: SupportDownloadSettings = {
                ...DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
                ...data,
                docId: 'global',
              };
              cacheSupportDownloadSettings(merged);
              emit(merged);
            } else {
              emit(getCachedSupportDownloadSettings());
            }
          },
          (error) => {
            // Trip quota circuit breaker if RESOURCE_EXHAUSTED and serve safe cached settings without console spam
            const isQuota = isFirestoreQuotaError(error);
            const isOffline = isOfflineOrTokenServiceError(error);
            emit(getCachedSupportDownloadSettings());
            if (!isQuota && !isOffline && onError) {
              emitErr(error);
            }
          }
        );
      } catch {
        emit(getCachedSupportDownloadSettings());
        return () => {};
      }
    },
  });
}

/**
 * Fetches current Support & Download settings.
 * Uses fresh cached settings first to prevent repeated fetching of unchanged configuration data,
 * and respects the quota circuit-breaker so no network read is attempted when daily quota is exhausted.
 */
export async function fetchSupportDownloadSettings(
  options?: { forceRefresh?: boolean }
): Promise<SupportDownloadSettings> {
  const forceRefresh = Boolean(options?.forceRefresh);

  if (
    !forceRefresh &&
    memorySupportSettingsCache &&
    Date.now() - memorySupportSettingsCache.cachedAtMs < SETTINGS_CACHE_TTL_MS
  ) {
    return memorySupportSettingsCache.settings;
  }

  if (isQuotaCircuitOpen()) {
    return getCachedSupportDownloadSettings();
  }

  try {
    const docRef = doc(db, 'supportDownloadSettings', 'global');
    const snapshot = await getDoc(docRef);
    if (snapshot.exists()) {
      const data = snapshot.data();
      const merged: SupportDownloadSettings = {
        ...DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
        ...data,
        docId: 'global',
      };
      cacheSupportDownloadSettings(merged);
      return merged;
    }
  } catch (error) {
    if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
      return getCachedSupportDownloadSettings();
    }
  }

  // REST fallback
  try {
    const res = await fetch('/api/support-download-settings');
    if (res.ok) {
      const json = await res.json();
      if (json.settings) {
        cacheSupportDownloadSettings(json.settings);
        return json.settings;
      }
    }
  } catch {
    // Ignore fallback failure
  }

  return getCachedSupportDownloadSettings();
}

/**
 * Saves Support & Download settings persistently in Firebase Firestore.
 * Uses cached settings for merging instead of performing an extra Firestore read before saving,
 * and never silently reports failed Firestore writes as successful when quota or permissions fail.
 */
export async function saveSupportDownloadSettings(
  updates: Partial<SupportDownloadSettings>,
  adminEmail: string
): Promise<{ ok: boolean; messageBn: string; settings?: SupportDownloadSettings }> {
  const existing = getCachedSupportDownloadSettings();

  const merged: SupportDownloadSettings = {
    ...existing,
    ...updates,
    docId: 'global',
    updatedBy: adminEmail || auth.currentUser?.email || 'admin@alfatiha.shop',
    updatedAt: new Date().toISOString(),
  };

  // Validate fields
  if (merged.whatsappSupportEnabled) {
    const phoneVal = validateWhatsAppNumber(merged.whatsappNumber);
    if (!phoneVal.isValid) {
      return { ok: false, messageBn: phoneVal.error || 'ভুল WhatsApp নম্বর।' };
    }
    merged.whatsappNumber = phoneVal.displayFormatted;
  }

  if (merged.aiBotDownloadEnabled && merged.aiBotDownloadUrl) {
    const urlVal = validateDownloadUrl(merged.aiBotDownloadUrl);
    if (!urlVal.isValid) {
      return { ok: false, messageBn: urlVal.error || 'ভুল ডাউনলোড URL।' };
    }
  }

  // 1. Write to Firestore Client SDK
  let firestoreSaved = false;
  let firestoreQuotaError = false;
  try {
    const docRef = doc(db, 'supportDownloadSettings', 'global');
    await setDoc(
      docRef,
      {
        ...merged,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    firestoreSaved = true;
  } catch (fsErr) {
    if (isFirestoreQuotaError(fsErr)) {
      firestoreQuotaError = true;
    }
  }

  // If Firestore write failed due to quota exhaustion, do not silently claim success
  if (firestoreQuotaError && !firestoreSaved) {
    return {
      ok: false,
      messageBn:
        'সার্ভারের দৈনিক ফ্রি ডাটা কোটা পূর্ণ হওয়ায় বর্তমানে সেটিংস ডাটাবেসে সংরক্ষণ করা সম্ভব হয়নি। কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।',
    };
  }

  // 2. Sync to Server/Backend API (authoritative cache & disk persistence + server fallback)
  try {
    const idToken = (await getValidIdTokenSafe(auth.currentUser)) || '';
    const apiRes = await fetch('/api/admin/support-download-settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        settings: merged,
        adminEmail,
      }),
    });
    if (firestoreSaved || apiRes.ok) {
      cacheSupportDownloadSettings(merged);
      return {
        ok: true,
        messageBn: 'সাপোর্ট ও অ্যাপ ডাউনলোড সেটিংস সফলভাবে সংরক্ষিত হয়েছে।',
        settings: merged,
      };
    }
  } catch {
    if (firestoreSaved) {
      cacheSupportDownloadSettings(merged);
      return {
        ok: true,
        messageBn: 'সাপোর্ট ও অ্যাপ ডাউনলোড সেটিংস সফলভাবে সংরক্ষিত হয়েছে।',
        settings: merged,
      };
    }
  }

  return {
    ok: false,
    messageBn: 'সেটিংস সংরক্ষণে ব্যর্থ হয়েছে। অনুগ্রহ করে ইন্টারনেট ও অ্যাডমিন সেশন যাচাই করুন।',
  };
}
