/**
 * Job Post + Micro Job Integration — Client API Service
 *
 * - Strictly routes all reads and mutations through server-authoritative Express APIs.
 * - ZERO client-side wallet writes or balance modifications.
 * - Strictly RAM-only TTL caching + in-flight request coalescing (never persisted to localStorage).
 * - Automatic quota circuit-breaker awareness.
 */

import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type FirebaseStorage,
} from 'firebase/storage';
import {
  getConfiguredStorageBucket,
  getValidIdTokenSafe,
  isQuotaCircuitOpen,
  storage as defaultFirebaseStorage,
  tripQuotaCircuitBreaker,
} from './firebaseClient';
import {
  InFlightRequestCoalescer,
  TtlMemoryCache,
} from '../utils/driveReadCache';
import type {
  AdminMicroJobClaimSubmissionView,
  MicroJobAdminEditInput,
  MicroJobAdminSummary,
  MicroJobBudgetBreakdown,
  MicroJobClaimRecord,
  MicroJobClaimVerificationSummary,
  MicroJobImageAssetMetadata,
  MicroJobNotificationRecord,
  MicroJobRecord,
  MicroJobStatus,
  MicroJobSubmitInput,
  OwnerMicroJobSubmissionView,
  PublicMicroJobItem,
  WorkerMicroJobHistoryItem,
} from '../types/microJob';

const microJobClientCache = new TtlMemoryCache<any>({
  defaultTtlMs: 30_000,
  maxEntries: 100,
});
const microJobClientCoalescer = new InFlightRequestCoalescer();

export function clearPrivateMicroJobCache(): void {
  microJobClientCache.invalidateByPrefix('my:');
  microJobClientCache.invalidateByPrefix('owner:');
  microJobClientCache.invalidateByPrefix('notif:');
  microJobClientCache.invalidateByPrefix('admin:');
  clearMicroJobUploadedImageCache();
}

export function invalidateMicroJobClientCaches(scopes: {
  publicFeed?: boolean;
  myJobs?: boolean;
  ownerSubmissions?: boolean;
  notifications?: boolean;
  adminList?: boolean;
  adminClaims?: boolean;
} = {
  publicFeed: true,
  myJobs: true,
  ownerSubmissions: true,
  notifications: true,
  adminList: true,
  adminClaims: true,
}): void {
  if (scopes.publicFeed) microJobClientCache.invalidateByPrefix('public:');
  if (scopes.myJobs) microJobClientCache.invalidateByPrefix('my:');
  if (scopes.ownerSubmissions) microJobClientCache.invalidateByPrefix('owner:');
  if (scopes.notifications) microJobClientCache.invalidateByPrefix('notif:');
  if (scopes.adminList) microJobClientCache.invalidateByPrefix('admin:');
  else if (scopes.adminClaims) microJobClientCache.invalidateByPrefix('admin:claims:');
}

function checkQuotaTrip(status: number, body: any): void {
  const errText = `${body?.errorCode || ''} ${body?.messageBn || ''}`.toLowerCase();
  if (
    status === 429 ||
    errText.includes('resource_exhausted') ||
    errText.includes('quota_exceeded') ||
    errText.includes('http_429') ||
    errText.includes('দৈনিক রিড সীমা শেষ')
  ) {
    tripQuotaCircuitBreaker(new Error(body?.messageBn || 'Quota exceeded'));
  }
}

export function generateMicroJobIdempotencyKey(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `mj_${randomPart}`.slice(0, 64);
}

const ALLOWED_MICRO_JOB_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const MAX_MICRO_JOB_RAW_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB (matches storage.rules)
const MAX_MICRO_JOB_INLINE_FALLBACK_CHARS = 140_000; // Keeps <=3 inline images well under Firestore 700 KB guard
const IMAGE_COMPRESSION_TIMEOUT_MS = 12_000;
const DEFAULT_STORAGE_STALL_TIMEOUT_MS = 10_000;
const DEFAULT_INITIAL_CONNECT_STALL_TIMEOUT_MS = 3_000;
const DEFAULT_STORAGE_MAX_UPLOAD_TIMEOUT_MS = 45_000;
const DEFAULT_STORAGE_DOWNLOAD_URL_TIMEOUT_MS = 10_000;
const DEFAULT_SERVER_UPLOAD_TIMEOUT_MS = 20_000;
const FIREBASE_STORAGE_UNAVAILABLE_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_UPLOADED_IMAGE_CACHE_ENTRIES = 80;

export interface MicroJobImageUploadResult {
  ok: boolean;
  asset?: MicroJobImageAssetMetadata;
  fallbackDataUrl?: string;
  storageUnavailable?: boolean;
  deduplicated?: boolean;
  retryable?: boolean;
  errorCode?: string;
  errorBn?: string;
}

const uploadedMicroJobImageCache = new Map<string, MicroJobImageAssetMetadata>();
const inFlightMicroJobImageUploads = new Map<string, Promise<MicroJobImageUploadResult>>();
let firebaseStorageUnavailableUntil = 0;

export function clearMicroJobUploadedImageCache(): void {
  uploadedMicroJobImageCache.clear();
}

export function resetFirebaseStorageAvailabilityCache(): void {
  firebaseStorageUnavailableUntil = 0;
}

function cacheUploadedMicroJobAsset(
  dedupKey: string,
  asset: MicroJobImageAssetMetadata
): void {
  if (uploadedMicroJobImageCache.size >= MAX_UPLOADED_IMAGE_CACHE_ENTRIES) {
    const oldestKey = uploadedMicroJobImageCache.keys().next().value;
    if (oldestKey) uploadedMicroJobImageCache.delete(oldestKey);
  }
  uploadedMicroJobImageCache.set(dedupKey, asset);
}

function evictUploadedMicroJobAssetByPath(storagePath: string): void {
  const cleanPath = String(storagePath || '').trim();
  if (!cleanPath) return;
  for (const [key, asset] of uploadedMicroJobImageCache.entries()) {
    if (asset.storagePath === cleanPath) {
      uploadedMicroJobImageCache.delete(key);
    }
  }
}

function sanitizeStorageSegment(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 96);
}

function resolveAllowedImageMimeType(file: File | Blob & { name?: string }): string | null {
  const normalizedType = String(file.type || '').trim().toLowerCase();
  if (ALLOWED_MICRO_JOB_IMAGE_MIME_TYPES.has(normalizedType)) {
    return normalizedType === 'image/jpg' ? 'image/jpeg' : normalizedType;
  }
  // Fallback for mobile gallery pickers that omit file.type on valid image extensions
  if (!normalizedType || normalizedType === 'application/octet-stream') {
    const name = String((file as { name?: string }).name || '').trim().toLowerCase();
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.webp')) return 'image/webp';
  }
  return null;
}

async function computeBlobFingerprint(blob: Blob, contentType: string): Promise<string> {
  try {
    const buf =
      typeof blob.arrayBuffer === 'function'
        ? await blob.arrayBuffer()
        : await new Response(blob).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
    // Deterministic FNV-1a fallback when SubtleCrypto is unavailable
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < bytes.length; i += 1) {
      h1 ^= bytes[i];
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= bytes[i] ^ (i & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}_${bytes.length}_${contentType.replace(/[^a-z0-9]/g, '')}`;
  } catch {
    return `sz_${blob.size}_${contentType.replace(/[^a-z0-9]/g, '')}`;
  }
}

function classifyFirebaseStorageError(
  err: unknown,
  fallbackBucket: string
): {
  errorCode: string;
  errorBn: string;
  retryable: boolean;
  storageUnavailable: boolean;
} {
  const errObj = err as { code?: string; message?: string } | null;
  const rawCode = String(errObj?.code || '').trim().toLowerCase();
  const rawMessage = String(errObj?.message || (err instanceof Error ? err.message : '')).trim();
  const lowerMsg = rawMessage.toLowerCase();

  if (rawCode === 'storage/canceled' || lowerMsg.includes('storage/canceled') || lowerMsg.includes('abort')) {
    return {
      errorCode: 'STORAGE_UPLOAD_CANCELED',
      errorBn: 'ছবি আপলোড বাতিল করা হয়েছে। প্রয়োজন হলে আবার ছবি নির্বাচন করুন।',
      retryable: true,
      storageUnavailable: false,
    };
  }

  if (
    rawCode === 'storage/upload-timeout' ||
    rawCode === 'storage/download-url-timeout' ||
    rawCode === 'storage/retry-limit-exceeded' ||
    lowerMsg.includes('timeout')
  ) {
    return {
      errorCode: 'STORAGE_UPLOAD_TIMEOUT',
      errorBn:
        'ছবি আপলোড হতে অতিরিক্ত সময় লাগছে (Timeout)। আপনার ইন্টারনেট সংযোগ বা Firebase Storage স্ট্যাটাস পরীক্ষা করে পুনরায় চেষ্টা করুন।',
      retryable: true,
      storageUnavailable: true,
    };
  }

  if (
    rawCode === 'storage/unauthorized' ||
    rawCode === 'storage/unauthenticated' ||
    lowerMsg.includes('permission') ||
    lowerMsg.includes('unauthorized') ||
    lowerMsg.includes('403')
  ) {
    return {
      errorCode: 'STORAGE_PERMISSION_DENIED',
      errorBn:
        'ছবি আপলোডের অনুমতি নেই (Permission Denied)। অনুগ্রহ করে পুনরায় লগইন করুন অথবা অ্যাডমিনের অনুমতি চালু আছে কি না যাচাই করুন।',
      retryable: true,
      storageUnavailable: true,
    };
  }

  if (
    rawCode === 'storage/bucket-not-found' ||
    rawCode === 'storage/project-not-found' ||
    rawCode === 'storage/object-not-found' ||
    lowerMsg.includes('bucket') ||
    lowerMsg.includes('404')
  ) {
    return {
      errorCode: 'STORAGE_BUCKET_UNAVAILABLE',
      errorBn: fallbackBucket
        ? `Firebase Storage বাকেট (${fallbackBucket}) সক্রিয় পাওয়া যায়নি। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন অথবা পরে পুনরায় চেষ্টা করুন।`
        : 'Firebase Storage বাকেট কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।',
      retryable: true,
      storageUnavailable: true,
    };
  }

  if (rawCode === 'storage/quota-exceeded') {
    return {
      errorCode: 'STORAGE_QUOTA_EXCEEDED',
      errorBn: 'Firebase Storage-এর কোটা সীমা পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      retryable: false,
      storageUnavailable: true,
    };
  }

  if (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false
  ) {
    return {
      errorCode: 'STORAGE_NETWORK_OFFLINE',
      errorBn: 'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। নেটওয়ার্ক সংযোগ চালু করে পুনরায় চেষ্টা করুন।',
      retryable: true,
      storageUnavailable: false,
    };
  }

  if (rawCode === 'storage/unknown') {
    return {
      errorCode: 'STORAGE_UNKNOWN_ERROR',
      errorBn:
        'Firebase Storage সার্ভারে সংযোগ স্থাপন করা যায়নি (নেটওয়ার্ক, CORS বা বাকেট কনফিগারেশন সমস্যা)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
      retryable: true,
      storageUnavailable: true,
    };
  }

  return {
    errorCode: rawCode ? rawCode.toUpperCase().replace(/[^A-Z0-9_]/g, '_') : 'STORAGE_UPLOAD_FAILED',
    errorBn: 'ছবি আপলোড সম্পন্ন করা যায়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।',
    retryable: true,
    storageUnavailable: false,
  };
}

/**
 * Compresses a mobile gallery / device image file (JPG/PNG/WebP) to a lightweight Data URL
 * & Blob. Enforces strict 5 MB raw limit, JPG/PNG/WebP MIME allowlist, and non-hanging timeout.
 */
export async function compressMicroJobImageFile(
  file: File
): Promise<{
  ok: boolean;
  dataUrl?: string;
  blob?: Blob;
  contentType?: string;
  sizeBytes?: number;
  fingerprint?: string;
  errorBn?: string;
}> {
  const resolvedMime = resolveAllowedImageMimeType(file);
  if (!resolvedMime) {
    return {
      ok: false,
      errorBn: 'শুধুমাত্র JPG, PNG অথবা WebP ফরম্যাটের ছবি আপলোড করা যাবে।',
    };
  }
  if (file.size <= 0 || file.size > MAX_MICRO_JOB_RAW_IMAGE_BYTES) {
    return {
      ok: false,
      errorBn: 'ছবির সাইজ ৫ MB-এর কম হতে হবে।',
    };
  }

  // Non-DOM runtime fallback (e.g. Node.js integration / Storage Emulator test runner)
  if (
    typeof FileReader === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof document === 'undefined'
  ) {
    try {
      const buf =
        typeof file.arrayBuffer === 'function'
          ? await file.arrayBuffer()
          : await new Response(file).arrayBuffer();
      const bytes = new Uint8Array(buf);
      const blob = new Blob([bytes], { type: resolvedMime });
      const fingerprint = await computeBlobFingerprint(blob, resolvedMime);
      let dataUrl: string | undefined;
      if (bytes.length <= 240_000 && typeof Buffer !== 'undefined') {
        dataUrl = `data:${resolvedMime};base64,${Buffer.from(bytes).toString('base64')}`;
      }
      return {
        ok: true,
        dataUrl,
        blob,
        contentType: resolvedMime,
        sizeBytes: blob.size,
        fingerprint,
      };
    } catch {
      return { ok: false, errorBn: 'ছবিটি পড়া যায়নি। অনুগ্রহ করে অন্য একটি ছবি নির্বাচন করুন।' };
    }
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: {
      ok: boolean;
      dataUrl?: string;
      blob?: Blob;
      contentType?: string;
      sizeBytes?: number;
      fingerprint?: string;
      errorBn?: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(compressionTimer);
      resolve(result);
    };

    const reader = new FileReader();
    const compressionTimer = setTimeout(() => {
      try {
        reader.abort();
      } catch {
        // ignore abort error
      }
      finish({
        ok: false,
        errorBn: 'ছবি প্রসেস করতে অতিরিক্ত সময় লাগছে। অনুগ্রহ করে ছোট আকারের JPG/PNG/WebP ছবি নির্বাচন করুন।',
      });
    }, IMAGE_COMPRESSION_TIMEOUT_MS);

    reader.onabort = () =>
      finish({ ok: false, errorBn: 'ছবি প্রসেসিং বাতিল হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' });
    reader.onerror = () =>
      finish({ ok: false, errorBn: 'ছবিটি পড়া যায়নি। অনুগ্রহ করে অন্য একটি ছবি নির্বাচন করুন।' });
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        finish({ ok: false, errorBn: 'ছবির ডেটা খালি পাওয়া গেছে।' });
        return;
      }
      const img = new Image();
      img.onabort = () =>
        finish({ ok: false, errorBn: 'ছবি লোড হওয়া বাতিল হয়েছে। আবার চেষ্টা করুন।' });
      img.onerror = () =>
        finish({ ok: false, errorBn: 'ছবিটি প্রসেস করা যায়নি। সঠিক ইমেজ ফাইল দিন।' });
      img.onload = async () => {
        try {
          const maxDim = 900;
          let targetW = img.naturalWidth || img.width || 600;
          let targetH = img.naturalHeight || img.height || 600;
          if (targetW > maxDim || targetH > maxDim) {
            const ratio = Math.min(maxDim / targetW, maxDim / targetH);
            targetW = Math.max(1, Math.round(targetW * ratio));
            targetH = Math.max(1, Math.round(targetH * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish({ ok: false, errorBn: 'ব্রাউজারে ছবি কম্প্রেস করা যায়নি।' });
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          let outType = 'image/webp';
          let out = canvas.toDataURL('image/webp', 0.76);
          if (!out.startsWith('data:image/webp')) {
            outType = 'image/jpeg';
            out = canvas.toDataURL('image/jpeg', 0.76);
          }
          if (out.length > MAX_MICRO_JOB_INLINE_FALLBACK_CHARS) {
            outType = 'image/jpeg';
            out = canvas.toDataURL('image/jpeg', 0.58);
          }
          if (out.length > MAX_MICRO_JOB_INLINE_FALLBACK_CHARS) {
            const smallCanvas = document.createElement('canvas');
            smallCanvas.width = Math.max(1, Math.round(targetW * 0.72));
            smallCanvas.height = Math.max(1, Math.round(targetH * 0.72));
            const sctx = smallCanvas.getContext('2d');
            if (sctx) {
              sctx.fillStyle = '#FFFFFF';
              sctx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
              sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
              outType = 'image/jpeg';
              out = smallCanvas.toDataURL('image/jpeg', 0.55);
            }
          }
          if (out.length > 340_000) {
            finish({
              ok: false,
              errorBn: 'ছবিটি কম্প্রেস করার পরও অনেক বড়। অনুগ্রহ করে ছোট রেজল্যুশনের ছবি দিন।',
            });
            return;
          }
          const commaIdx = out.indexOf(',');
          const b64 = commaIdx >= 0 ? out.slice(commaIdx + 1) : '';
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) {
            bytes[i] = bin.charCodeAt(i);
          }
          const blob = new Blob([bytes], { type: outType });
          const fingerprint = await computeBlobFingerprint(blob, outType);
          finish({
            ok: true,
            dataUrl: out,
            blob,
            contentType: outType,
            sizeBytes: blob.size,
            fingerprint,
          });
        } catch {
          finish({ ok: false, errorBn: 'ছবি কম্প্রেস করতে সমস্যা হয়েছে।' });
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

async function blobToBase64DataUrl(
  blob: Blob,
  contentType: string,
  existingDataUrl?: string
): Promise<string> {
  if (existingDataUrl && /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(existingDataUrl)) {
    return existingDataUrl;
  }
  const buf =
    typeof blob.arrayBuffer === 'function'
      ? await blob.arrayBuffer()
      : await new Response(blob).arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return `data:${contentType};base64,${b64}`;
}

async function uploadMicroJobImageViaServerApi(params: {
  blob: Blob;
  contentType: string;
  existingDataUrl?: string;
  scope: 'proof' | 'cover';
  jobId?: string;
  dedupKey: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
  serverBaseUrl?: string;
  idTokenOverride?: string;
}): Promise<MicroJobImageUploadResult> {
  if (params.signal?.aborted) {
    return {
      ok: false,
      retryable: true,
      errorCode: 'STORAGE_UPLOAD_CANCELED',
      errorBn: 'ছবি আপলোড বাতিল করা হয়েছে।',
    };
  }

  const token = params.idTokenOverride || (await getValidIdTokenSafe());
  if (!token) {
    return {
      ok: false,
      retryable: false,
      errorCode: 'AUTH_REQUIRED',
      errorBn: 'ছবি আপলোড করতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  params.onProgress?.(55);
  const base64Data = await blobToBase64DataUrl(
    params.blob,
    params.contentType,
    params.existingDataUrl
  );
  params.onProgress?.(70);

  const timeoutController = new AbortController();
  const onOuterAbort = () => timeoutController.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      return {
        ok: false,
        retryable: true,
        errorCode: 'STORAGE_UPLOAD_CANCELED',
        errorBn: 'ছবি আপলোড বাতিল করা হয়েছে।',
      };
    }
    params.signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, DEFAULT_SERVER_UPLOAD_TIMEOUT_MS);

  try {
    const endpoint = `${(params.serverBaseUrl || '').replace(/\/+$/, '')}/api/micro-jobs/upload-image`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        scope: params.scope,
        jobId: params.jobId || '',
        mimeType: params.contentType,
        base64Data,
      }),
      signal: timeoutController.signal,
    });

    let payload: any = null;
    try {
      payload = await resp.json();
    } catch {
      payload = null;
    }

    if (
      resp.ok &&
      payload?.ok === true &&
      payload?.asset &&
      typeof payload.asset.url === 'string' &&
      /^https?:\/\//i.test(payload.asset.url) &&
      typeof payload.asset.storagePath === 'string' &&
      payload.asset.storagePath.length >= 5
    ) {
      const asset: MicroJobImageAssetMetadata = {
        url: payload.asset.url,
        storagePath: payload.asset.storagePath,
        contentType: String(payload.asset.contentType || params.contentType),
        sizeBytes: Number(payload.asset.sizeBytes || params.blob.size),
      };
      cacheUploadedMicroJobAsset(params.dedupKey, asset);
      params.onProgress?.(100);
      return {
        ok: true,
        asset,
        deduplicated: Boolean(payload.deduplicated),
      };
    }

    return {
      ok: false,
      retryable: resp.status >= 500 || resp.status === 429 || resp.status === 408,
      storageUnavailable: resp.status >= 500,
      errorCode: String(payload?.errorCode || `HTTP_${resp.status}`),
      errorBn:
        String(payload?.messageBn || '').trim() ||
        'সার্ভারে ছবি আপলোড করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
    };
  } catch (err: unknown) {
    if (params.signal?.aborted) {
      return {
        ok: false,
        retryable: true,
        errorCode: 'STORAGE_UPLOAD_CANCELED',
        errorBn: 'ছবি আপলোড বাতিল করা হয়েছে।',
      };
    }
    if (timedOut) {
      return {
        ok: false,
        retryable: true,
        storageUnavailable: true,
        errorCode: 'SERVER_UPLOAD_TIMEOUT',
        errorBn: 'ছবি আপলোড হতে অতিরিক্ত সময় লাগছে (Timeout)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
      };
    }
    return {
      ok: false,
      retryable: true,
      storageUnavailable: true,
      errorCode: 'SERVER_UPLOAD_NETWORK_ERROR',
      errorBn:
        err instanceof Error && err.message
          ? `সার্ভারে ছবি আপলোড ব্যর্থ হয়েছে: ${err.message}`
          : 'নেটওয়ার্ক ত্রুটির কারণে ছবি আপলোড করা যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
    };
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onOuterAbort);
    }
  }
}

/**
 * Uploads a Micro Job proof screenshot or Job Post cover image to Firebase Storage under the
 * rules-protected path (`/micro_job_proofs/{jobId}/{workerUid}/{file}` or `/micro_job_covers/{resellerUid}/{file}`).
 *
 * When the Firebase Storage bucket is not provisioned/available in the hosted environment,
 * automatically fails over to the authenticated server endpoint (`POST /api/micro-jobs/upload-image`)
 * which enforces the same Auth, Admin project ON/OFF, active account, MIME magic-byte, <=5 MB, and SHA-256 dedup checks.
 */
export async function uploadMicroJobImageToStorage(
  file: File,
  options: {
    scope: 'proof' | 'cover';
    uid: string;
    jobId?: string;
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
    stallTimeoutMs?: number;
    maxTimeoutMs?: number;
    downloadUrlTimeoutMs?: number;
    storageInstance?: FirebaseStorage;
    forceReupload?: boolean;
    allowServerFallback?: boolean;
    serverBaseUrl?: string;
    idTokenOverride?: string;
  }
): Promise<MicroJobImageUploadResult> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      retryable: true,
      errorCode: 'STORAGE_UPLOAD_CANCELED',
      errorBn: 'ছবি আপলোড বাতিল করা হয়েছে।',
    };
  }

  const safeUid = sanitizeStorageSegment(options.uid);
  if (!safeUid) {
    return {
      ok: false,
      retryable: false,
      errorCode: 'AUTH_REQUIRED',
      errorBn: 'ছবি আপলোড করতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      retryable: true,
      errorCode: 'STORAGE_NETWORK_OFFLINE',
      errorBn: 'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। নেটওয়ার্ক সংযোগ চালু করে পুনরায় চেষ্টা করুন।',
    };
  }

  options.onProgress?.(5);
  const compressed = await compressMicroJobImageFile(file);
  if (!compressed.ok || !compressed.blob || !compressed.contentType) {
    return {
      ok: false,
      retryable: false,
      errorCode: 'INVALID_IMAGE_FILE',
      errorBn: compressed.errorBn || 'ছবিটি প্রসেস করা যায়নি।',
    };
  }

  if (options.signal?.aborted) {
    return {
      ok: false,
      retryable: true,
      errorCode: 'STORAGE_UPLOAD_CANCELED',
      errorBn: 'ছবি আপলোড বাতিল করা হয়েছে।',
    };
  }

  const configuredBucket = getConfiguredStorageBucket();
  const storageClient = options.storageInstance || defaultFirebaseStorage;
  const allowServerFallback =
    options.allowServerFallback !== false &&
    !options.storageInstance &&
    (typeof window !== 'undefined' || Boolean(options.serverBaseUrl));

  const safeJobSegment =
    options.scope === 'proof' ? sanitizeStorageSegment(options.jobId || 'general') : 'cover';
  const fingerprint =
    compressed.fingerprint ||
    (await computeBlobFingerprint(compressed.blob, compressed.contentType));
  const dedupKey = `${options.scope}:${safeUid}:${safeJobSegment}:${fingerprint}`;

  if (!options.forceReupload) {
    const cachedAsset = uploadedMicroJobImageCache.get(dedupKey);
    if (cachedAsset?.url) {
      options.onProgress?.(100);
      return {
        ok: true,
        asset: cachedAsset,
        deduplicated: true,
      };
    }

    const existingInFlight = inFlightMicroJobImageUploads.get(dedupKey);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  if (!options.storageInstance && !configuredBucket && !allowServerFallback) {
    return {
      ok: false,
      retryable: false,
      storageUnavailable: true,
      fallbackDataUrl: compressed.dataUrl,
      errorCode: 'STORAGE_BUCKET_MISSING',
      errorBn: 'Firebase Storage বাকেট কনফিগার করা নেই। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  const ext =
    compressed.contentType === 'image/webp'
      ? 'webp'
      : compressed.contentType === 'image/png'
        ? 'png'
        : 'jpg';
  const hashPrefix = sanitizeStorageSegment(fingerprint).slice(0, 16) || 'img';
  const fileName = `${hashPrefix}_${Date.now()}.${ext}`;
  const storagePath =
    options.scope === 'proof'
      ? `micro_job_proofs/${safeJobSegment}/${safeUid}/${fileName}`
      : `micro_job_covers/${safeUid}/${fileName}`;

  const stallTimeoutMs = Math.max(
    1_500,
    Number(options.stallTimeoutMs || DEFAULT_STORAGE_STALL_TIMEOUT_MS)
  );
  const initialConnectTimeoutMs = allowServerFallback
    ? Math.min(stallTimeoutMs, DEFAULT_INITIAL_CONNECT_STALL_TIMEOUT_MS)
    : stallTimeoutMs;
  const maxTimeoutMs = Math.max(
    stallTimeoutMs,
    Number(options.maxTimeoutMs || DEFAULT_STORAGE_MAX_UPLOAD_TIMEOUT_MS)
  );
  const downloadUrlTimeoutMs = Math.max(
    2_000,
    Number(options.downloadUrlTimeoutMs || DEFAULT_STORAGE_DOWNLOAD_URL_TIMEOUT_MS)
  );

  const runUpload = async (): Promise<MicroJobImageUploadResult> => {
    // Fast-path: if Firebase Storage bucket was already detected unavailable in this session,
    // upload directly via our authenticated server endpoint with zero stall delay.
    if (
      allowServerFallback &&
      (!configuredBucket || firebaseStorageUnavailableUntil > Date.now())
    ) {
      try {
        const serverRes = await uploadMicroJobImageViaServerApi({
          blob: compressed.blob!,
          contentType: compressed.contentType!,
          existingDataUrl: compressed.dataUrl,
          scope: options.scope,
          jobId: options.jobId,
          dedupKey,
          onProgress: options.onProgress,
          signal: options.signal,
          serverBaseUrl: options.serverBaseUrl,
          idTokenOverride: options.idTokenOverride,
        });
        if (!serverRes.ok && serverRes.errorCode !== 'STORAGE_UPLOAD_CANCELED') {
          try {
            console.error('[MicroJobImageUpload]', {
              transport: 'server_api',
              errorCode: serverRes.errorCode,
              scope: options.scope,
              sizeBytes: compressed.blob?.size || 0,
              message: serverRes.errorBn,
            });
          } catch {
            // Ignore console errors in restricted environments
          }
        }
        return serverRes;
      } finally {
        inFlightMicroJobImageUploads.delete(dedupKey);
      }
    }

    let anyBytesTransferred = false;
    try {
      options.onProgress?.(15);
      const storageRef = ref(storageClient, storagePath);
      const uploadTask = uploadBytesResumable(storageRef, compressed.blob!, {
        contentType: compressed.contentType,
        cacheControl: 'public, max-age=31536000',
      });

      const completedRef = await new Promise<typeof storageRef>((resolve, reject) => {
        let settled = false;
        let lastBytesTransferred = -1;
        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        let maxTimer: ReturnType<typeof setTimeout> | null = null;

        const cleanup = () => {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          if (maxTimer) {
            clearTimeout(maxTimer);
            maxTimer = null;
          }
          if (options.signal) {
            options.signal.removeEventListener('abort', onAbort);
          }
        };

        const failWith = (error: Error & { code?: string }, shouldCancelTask = false) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (shouldCancelTask) {
            try {
              uploadTask.cancel();
            } catch {
              // Ignore cancel errors if task already terminated
            }
          }
          reject(error);
        };

        const armStallTimer = (durationMs: number) => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            const timeoutErr = Object.assign(
              new Error(
                `Firebase Storage upload stalled for ${durationMs}ms (bucket=${configuredBucket || 'custom'}, path=${storagePath})`
              ),
              { code: 'storage/upload-timeout' }
            );
            failWith(timeoutErr, true);
          }, durationMs);
        };

        const onAbort = () => {
          const abortErr = Object.assign(new Error('Upload aborted by user'), {
            code: 'storage/canceled',
          });
          failWith(abortErr, true);
        };

        if (options.signal) {
          if (options.signal.aborted) {
            onAbort();
            return;
          }
          options.signal.addEventListener('abort', onAbort, { once: true });
        }

        armStallTimer(initialConnectTimeoutMs);
        maxTimer = setTimeout(() => {
          const maxErr = Object.assign(
            new Error(
              `Firebase Storage upload exceeded max timeout (${maxTimeoutMs}ms)`
            ),
            { code: 'storage/upload-timeout' }
          );
          failWith(maxErr, true);
        }, maxTimeoutMs);

        uploadTask.on(
          'state_changed',
          (snap) => {
            if (settled) return;
            if (snap.bytesTransferred > lastBytesTransferred) {
              lastBytesTransferred = snap.bytesTransferred;
              // Only reset stall timer once actual bytes start moving (>0)
              if (snap.bytesTransferred > 0) {
                anyBytesTransferred = true;
                armStallTimer(stallTimeoutMs);
              }
            }
            if (options.onProgress && snap.totalBytes > 0) {
              const transferPct = Math.round(
                15 + (snap.bytesTransferred / snap.totalBytes) * 80
              );
              options.onProgress(Math.min(95, Math.max(15, transferPct)));
            }
          },
          (err) => {
            failWith(err as Error & { code?: string }, false);
          },
          () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(uploadTask.snapshot.ref);
          }
        );
      });

      const downloadUrl = await new Promise<string>((resolve, reject) => {
        let done = false;
        const urlTimer = setTimeout(() => {
          if (done) return;
          done = true;
          reject(
            Object.assign(new Error('Timed out fetching Firebase Storage download URL'), {
              code: 'storage/download-url-timeout',
            })
          );
        }, downloadUrlTimeoutMs);

        getDownloadURL(completedRef)
          .then((url) => {
            if (done) return;
            done = true;
            clearTimeout(urlTimer);
            resolve(url);
          })
          .catch((urlErr) => {
            if (done) return;
            done = true;
            clearTimeout(urlTimer);
            reject(urlErr);
          });
      });

      const cleanUrl = String(downloadUrl || '').trim();
      if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
        throw Object.assign(new Error('Invalid download URL returned from Firebase Storage'), {
          code: 'storage/invalid-url',
        });
      }

      const asset: MicroJobImageAssetMetadata = {
        url: cleanUrl,
        storagePath,
        contentType: compressed.contentType!,
        sizeBytes: compressed.blob!.size,
      };
      cacheUploadedMicroJobAsset(dedupKey, asset);
      options.onProgress?.(100);
      return {
        ok: true,
        asset,
        deduplicated: false,
      };
    } catch (err: unknown) {
      const classified = classifyFirebaseStorageError(err, configuredBucket);
      const shouldFallbackToServer =
        allowServerFallback &&
        !options.signal?.aborted &&
        (classified.errorCode === 'STORAGE_BUCKET_UNAVAILABLE' ||
          classified.errorCode === 'STORAGE_BUCKET_MISSING' ||
          classified.errorCode === 'STORAGE_UNKNOWN_ERROR' ||
          (classified.errorCode === 'STORAGE_UPLOAD_TIMEOUT' && !anyBytesTransferred));

      if (shouldFallbackToServer) {
        firebaseStorageUnavailableUntil =
          Date.now() + FIREBASE_STORAGE_UNAVAILABLE_COOLDOWN_MS;
        const serverRes = await uploadMicroJobImageViaServerApi({
          blob: compressed.blob!,
          contentType: compressed.contentType!,
          existingDataUrl: compressed.dataUrl,
          scope: options.scope,
          jobId: options.jobId,
          dedupKey,
          onProgress: options.onProgress,
          signal: options.signal,
          serverBaseUrl: options.serverBaseUrl,
          idTokenOverride: options.idTokenOverride,
        });
        if (serverRes.ok) {
          return serverRes;
        }
        try {
          console.error('[MicroJobImageUpload]', {
            transport: 'server_api_fallback',
            errorCode: serverRes.errorCode,
            scope: options.scope,
            sizeBytes: compressed.blob?.size || 0,
            message: serverRes.errorBn,
          });
        } catch {
          // Ignore console errors in restricted environments
        }
        return serverRes;
      }

      try {
        console.error('[MicroJobImageUpload]', {
          errorCode: classified.errorCode,
          firebaseCode: (err as { code?: string } | null)?.code || '',
          bucket: configuredBucket || storageClient?.app?.options?.storageBucket || '',
          storagePath,
          scope: options.scope,
          sizeBytes: compressed.blob?.size || 0,
          message: err instanceof Error ? err.message : String(err || ''),
        });
      } catch {
        // Ignore console errors in restricted environments
      }
      return {
        ok: false,
        storageUnavailable: classified.storageUnavailable,
        retryable: classified.retryable,
        errorCode: classified.errorCode,
        fallbackDataUrl: compressed.dataUrl,
        errorBn: classified.errorBn,
      };
    } finally {
      inFlightMicroJobImageUploads.delete(dedupKey);
    }
  };

  const uploadPromise = runUpload();
  inFlightMicroJobImageUploads.set(dedupKey, uploadPromise);
  return uploadPromise;
}

/**
 * Best-effort orphan file cleanup in Firebase Storage or authenticated server uploads when
 * a form submission fails or an uploaded image is removed/replaced before persistence.
 */
export async function deleteMicroJobStorageFiles(
  storagePaths: string[],
  storageInstance?: FirebaseStorage
): Promise<void> {
  const uniquePaths = Array.from(
    new Set(
      (storagePaths || [])
        .map((p) => String(p || '').trim())
        .filter((p) => p.startsWith('micro_job_proofs/') || p.startsWith('micro_job_covers/'))
    )
  );
  if (uniquePaths.length === 0) return;
  for (const p of uniquePaths) {
    evictUploadedMicroJobAssetByPath(p);
  }
  try {
    if (
      !storageInstance &&
      firebaseStorageUnavailableUntil > Date.now() &&
      typeof window !== 'undefined'
    ) {
      const token = await getValidIdTokenSafe();
      if (!token) return;
      await Promise.allSettled(
        uniquePaths.map((storagePath) =>
          fetch('/api/micro-jobs/upload-image', {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ storagePath }),
          })
        )
      );
      return;
    }
    const storageClient = storageInstance || defaultFirebaseStorage;
    await Promise.allSettled(uniquePaths.map((p) => deleteObject(ref(storageClient, p))));
  } catch {
    // Best-effort cleanup only; never block user recovery flow
  }
}

export interface MicroJobParsedApiResult {
  status: number;
  contentType: string;
  body: { ok: boolean; [key: string]: any };
}

function defaultErrorCodeForHttpStatus(status: number): string {
  if (status === 400) return 'BAD_REQUEST';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'API_ROUTE_NOT_FOUND';
  if (status === 429) return 'QUOTA_EXCEEDED';
  if (status === 503) return 'SERVICE_UNAVAILABLE';
  if (status >= 500) return 'INTERNAL_SERVER_ERROR';
  return `HTTP_${status}`;
}

function defaultMessageBnForHttpStatus(status: number): string {
  if (status === 401) {
    return 'আপনার লগইন সেশন মেয়াদোত্তীর্ণ বা পাওয়া যায়নি (HTTP 401)। অনুগ্রহ করে পুনরায় লগইন করুন।';
  }
  if (status === 403) {
    return 'এই মাইক্রো জব অ্যাক্সেসের অনুমতি নেই (HTTP 403)। অনুগ্রহ করে অ্যাকাউন্টের অনুমতি বা সেশন যাচাই করুন।';
  }
  if (status === 404) {
    return 'মাইক্রো জব API এন্ডপয়েন্ট খুঁজে পাওয়া যায়নি (HTTP 404)।';
  }
  if (status === 429) {
    return 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।';
  }
  if (status === 503) {
    return 'মাইক্রো জব ব্যাকএন্ড সার্ভিস সাময়িকভাবে অনুপলব্ধ (HTTP 503)। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  return `সার্ভার অনুরোধ সম্পন্ন করতে পারেনি (HTTP ${status})।`;
}

/**
 * Strictly parses a Micro Job HTTP response without ever blindly trusting HTTP 200.
 * Explicitly distinguishes:
 * - HTML / SPA / proxy fallback responses (`NON_JSON_HTML_RESPONSE`)
 * - Empty response bodies (`EMPTY_RESPONSE_BODY` or status-mapped error)
 * - Malformed JSON (`MALFORMED_JSON_RESPONSE`)
 * - Non-object JSON or missing boolean `ok` (`UNEXPECTED_RESPONSE_SCHEMA`)
 * - HTTP 401 / 403 / 429 / 503 status contracts
 */
export async function parseMicroJobApiResponse(
  res: Response,
  endpoint: string,
  parseOptions?: { allowMissingOk?: boolean }
): Promise<MicroJobParsedApiResult> {
  const status = Number(res.status || 0);
  const contentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      status,
      contentType,
      body: {
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: 'RESPONSE_READ_ERROR',
        messageBn: `সার্ভারের রেসপন্স পড়া যায়নি (HTTP ${status})।`,
      },
    };
  }

  const trimmed = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    /^<!doctype\b/i.test(trimmed) ||
    /^<html\b/i.test(trimmed) ||
    (trimmed.startsWith('<') && !trimmed.startsWith('{"'));

  if (looksLikeHtml) {
    return {
      status,
      contentType,
      body: {
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: 'NON_JSON_HTML_RESPONSE',
        messageBn: `মাইক্রো জব API (${endpoint}) থেকে JSON-এর পরিবর্তে HTML রেসপন্স এসেছে (HTTP ${status})। অনুগ্রহ করে পেজ রিলোড করুন অথবা ব্যাকএন্ড সার্ভার সচল আছে কি না যাচাই করুন।`,
      },
    };
  }

  if (!trimmed) {
    const isErrorStatus = status < 200 || status >= 300;
    return {
      status,
      contentType,
      body: {
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: isErrorStatus ? defaultErrorCodeForHttpStatus(status) : 'EMPTY_RESPONSE_BODY',
        messageBn: isErrorStatus
          ? defaultMessageBnForHttpStatus(status)
          : `মাইক্রো জব API (${endpoint}) থেকে খালি রেসপন্স এসেছে (HTTP ${status})।`,
      },
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const isErrorStatus = status < 200 || status >= 300;
    return {
      status,
      contentType,
      body: {
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: isErrorStatus ? defaultErrorCodeForHttpStatus(status) : 'MALFORMED_JSON_RESPONSE',
        messageBn: isErrorStatus
          ? defaultMessageBnForHttpStatus(status)
          : `মাইক্রো জব API (${endpoint}) থেকে অবৈধ JSON রেসপন্স পাওয়া গেছে (HTTP ${status})।`,
      },
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      status,
      contentType,
      body: {
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
        messageBn: `মাইক্রো জব API (${endpoint}) থেকে অপ্রত্যাশিত JSON কাঠামো পাওয়া গেছে (HTTP ${status})।`,
      },
    };
  }

  const isSuccessStatus = status >= 200 && status < 300;
  if (!isSuccessStatus) {
    return {
      status,
      contentType,
      body: {
        ...parsed,
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: String(parsed.errorCode || defaultErrorCodeForHttpStatus(status)),
        messageBn: String(parsed.messageBn || defaultMessageBnForHttpStatus(status)),
      },
    };
  }

  const hasBooleanOk = typeof parsed.ok === 'boolean';
  const hasBooleanSuccess = typeof parsed.success === 'boolean';
  if (!parseOptions?.allowMissingOk && !hasBooleanOk && !hasBooleanSuccess) {
    return {
      status,
      contentType,
      body: {
        ...parsed,
        ok: false,
        httpStatus: status,
        endpoint,
        errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
        messageBn: `মাইক্রো জব API (${endpoint}) রেসপন্সে প্রত্যাশিত 'ok' বা 'success' স্ট্যাটাস পাওয়া যায়নি (HTTP ${status})।`,
      },
    };
  }

  const normalizedOk = hasBooleanOk
    ? parsed.ok
    : hasBooleanSuccess
      ? parsed.success
      : true;

  return {
    status,
    contentType,
    body: {
      ...parsed,
      ok: normalizedOk,
      httpStatus: status,
    },
  };
}

export async function fetchMicroJobJsonSafe(
  url: string,
  options: RequestInit = {},
  parseOptions?: { allowMissingOk?: boolean; retryHtmlGet?: boolean }
): Promise<MicroJobParsedApiResult> {
  const method = String(options.method || 'GET').toUpperCase();
  const mergedOptions: RequestInit = {
    ...options,
    credentials: options.credentials ?? 'include',
    cache: options.cache ?? 'no-store',
  };

  let res = await fetch(url, mergedOptions);
  const firstContentType = String(res.headers?.get?.('content-type') || '').toLowerCase();
  const allowRetry = parseOptions?.retryHtmlGet !== false && method === 'GET';
  if (allowRetry && firstContentType.includes('text/html')) {
    // Preview/reverse-proxy warmup or cookie check may serve transient HTTP 200 HTML; retry GET once with cache-buster.
    await new Promise((r) => setTimeout(r, 200));
    const sep = url.includes('?') ? '&' : '?';
    res = await fetch(`${url}${sep}_rt=${Date.now()}`, mergedOptions);
  }

  const parsed = await parseMicroJobApiResponse(res, url, parseOptions);
  checkQuotaTrip(parsed.status, parsed.body);
  return parsed;
}

async function fetchJsonSafe(
  url: string,
  options: RequestInit = {},
  parseOptions?: { allowMissingOk?: boolean; retryHtmlGet?: boolean }
): Promise<MicroJobParsedApiResult> {
  return fetchMicroJobJsonSafe(url, options, parseOptions);
}

export async function fetchPublicMicroJobs(options?: {
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  jobs: PublicMicroJobItem[];
  nextCursor: string;
  hasMore: boolean;
  fromCache?: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  if (isQuotaCircuitOpen()) {
    return {
      ok: false,
      jobs: [],
      nextCursor: '',
      hasMore: false,
      errorCode: 'QUOTA_CIRCUIT_OPEN',
      messageBn:
        'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।',
    };
  }

  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam ? `public:list:l${limitParam || ''}:c${cursorParam}` : 'public:list';
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value && Array.isArray(cached.value.jobs)) {
      return {
        ok: true,
        jobs: cached.value.jobs as PublicMicroJobItem[],
        nextCursor: String(cached.value.nextCursor || ''),
        hasMore: Boolean(cached.value.hasMore),
        fromCache: true,
      };
    }
  }

  const loadKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return microJobClientCoalescer.run(loadKey, async () => {
    try {
      const idToken = await getValidIdTokenSafe();
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const qs = new URLSearchParams();
      if (options?.forceRefresh) qs.set('refresh', '1');
      if (limitParam) qs.set('limit', String(limitParam));
      if (cursorParam) qs.set('cursor', cursorParam);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const { status, body } = await fetchJsonSafe(`/api/micro-jobs/public${queryStr}`, {
        method: 'GET',
        headers,
      });
      if (!body?.ok) {
        return {
          ok: false,
          jobs: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: body?.errorCode || 'PUBLIC_JOBS_FAILED',
          messageBn: body?.messageBn || 'মাইক্রো জব তালিকা লোড করা যায়নি।',
        };
      }
      if (!Array.isArray(body.jobs)) {
        return {
          ok: false,
          jobs: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
          messageBn: 'মাইক্রো জব তালিকা রেসপন্সে সঠিক jobs ডেটা পাওয়া যায়নি।',
        };
      }
      const payload = {
        jobs: body.jobs as PublicMicroJobItem[],
        nextCursor: String(body.nextCursor || ''),
        hasMore: Boolean(body.hasMore),
      };
      microJobClientCache.set(cacheKey, payload, 45_000);
      return { ok: true, ...payload, httpStatus: status, fromCache: Boolean(body.fromCache) };
    } catch {
      return {
        ok: false,
        jobs: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'NETWORK_ERROR',
        messageBn: 'নেটওয়ার্ক ত্রুটির কারণে মাইক্রো জব লোড করা যায়নি।',
      };
    }
  });
}

export async function fetchMyMicroJobsAndClaims(options?: {
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  jobs: MicroJobRecord[];
  claims: WorkerMicroJobHistoryItem[];
  jobsNextCursor: string;
  jobsHasMore: boolean;
  claimsNextCursor: string;
  claimsHasMore: boolean;
  fromCache?: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  if (isQuotaCircuitOpen()) {
    return {
      ok: false,
      jobs: [],
      claims: [],
      jobsNextCursor: '',
      jobsHasMore: false,
      claimsNextCursor: '',
      claimsHasMore: false,
      errorCode: 'QUOTA_CIRCUIT_OPEN',
      messageBn:
        'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।',
    };
  }

  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      jobs: [],
      claims: [],
      jobsNextCursor: '',
      jobsHasMore: false,
      claimsNextCursor: '',
      claimsHasMore: false,
      httpStatus: 401,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'আপনার জব পোস্ট দেখতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam
      ? `my:jobs_and_claims:l${limitParam || ''}:c${cursorParam}`
      : 'my:jobs_and_claims';
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ok: true,
        jobs: cached.value.jobs,
        claims: cached.value.claims,
        jobsNextCursor: String(cached.value.jobsNextCursor || ''),
        jobsHasMore: Boolean(cached.value.jobsHasMore),
        claimsNextCursor: String(cached.value.claimsNextCursor || ''),
        claimsHasMore: Boolean(cached.value.claimsHasMore),
        fromCache: true,
      };
    }
  }

  const loadKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return microJobClientCoalescer.run(loadKey, async () => {
    try {
      const qs = new URLSearchParams();
      if (options?.forceRefresh) qs.set('refresh', '1');
      if (limitParam) qs.set('limit', String(limitParam));
      if (cursorParam) qs.set('cursor', cursorParam);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const { status, body } = await fetchJsonSafe(`/api/micro-jobs/my${queryStr}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (!body?.ok) {
        return {
          ok: false,
          jobs: [],
          claims: [],
          jobsNextCursor: '',
          jobsHasMore: false,
          claimsNextCursor: '',
          claimsHasMore: false,
          httpStatus: status,
          errorCode: body?.errorCode || 'MY_JOBS_FAILED',
          messageBn: body?.messageBn || 'আপনার জব পোস্ট তালিকা লোড করা যায়নি।',
        };
      }
      if (!Array.isArray(body.jobs) || !Array.isArray(body.claims)) {
        return {
          ok: false,
          jobs: [],
          claims: [],
          jobsNextCursor: '',
          jobsHasMore: false,
          claimsNextCursor: '',
          claimsHasMore: false,
          httpStatus: status,
          errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
          messageBn: 'আপনার মাইক্রো জব রেসপন্সে প্রত্যাশিত ডেটা কাঠামো পাওয়া যায়নি।',
        };
      }
      const payload = {
        jobs: body.jobs as MicroJobRecord[],
        claims: body.claims as WorkerMicroJobHistoryItem[],
        jobsNextCursor: String(body.jobsNextCursor || ''),
        jobsHasMore: Boolean(body.jobsHasMore),
        claimsNextCursor: String(body.claimsNextCursor || ''),
        claimsHasMore: Boolean(body.claimsHasMore),
      };
      microJobClientCache.set(cacheKey, payload, 25_000);
      return { ok: true, ...payload, httpStatus: status, fromCache: Boolean(body.fromCache) };
    } catch {
      return {
        ok: false,
        jobs: [],
        claims: [],
        jobsNextCursor: '',
        jobsHasMore: false,
        claimsNextCursor: '',
        claimsHasMore: false,
        errorCode: 'NETWORK_ERROR',
        messageBn: 'নেটওয়ার্ক ত্রুটির কারণে আপনার জব পোস্ট লোড করা যায়নি।',
      };
    }
  });
}

export async function submitResellerJobPost(
  input: MicroJobSubmitInput & { resellerName?: string }
): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  duplicate?: boolean;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'জব পোস্ট জমা দিতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  try {
    const { body } = await fetchJsonSafe('/api/micro-jobs/submit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });

    if (body?.ok) {
      invalidateMicroJobClientCaches({ myJobs: true, adminList: true });
    }
    return {
      ok: Boolean(body?.ok),
      job: body?.job,
      duplicate: Boolean(body?.alreadySubmitted || body?.duplicate),
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে জব পোস্ট জমা দেওয়া যায়নি।',
    };
  }
}

export async function claimMicroJobTask(
  jobId: string,
  workerName?: string
): Promise<{
  ok: boolean;
  alreadyClaimed?: boolean;
  claim?: MicroJobClaimRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'কাজ শুরু করতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  try {
    const { body } = await fetchJsonSafe(`/api/micro-jobs/${encodeURIComponent(jobId)}/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ workerName: workerName || '' }),
    });

    if (body?.ok) {
      invalidateMicroJobClientCaches({ publicFeed: true, myJobs: true, adminList: true });
    }
    return {
      ok: Boolean(body?.ok),
      alreadyClaimed: Boolean(body?.alreadyClaimed),
      claim: body?.claim,
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'কাজটি ক্লেইম করতে নেটওয়ার্ক সমস্যা হয়েছে।',
    };
  }
}

export async function submitMicroJobProof(
  jobId: string,
  payload: {
    proofText: string;
    proofUrl?: string;
    proofImageUrl?: string;
    proofImages?: string[];
    proofAttachments?: MicroJobImageAssetMetadata[];
  }
): Promise<{
  ok: boolean;
  claim?: MicroJobClaimRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'প্রমাণ জমা দিতে অনুগ্রহ করে লগইন করুন।',
    };
  }

  try {
    const { body } = await fetchJsonSafe(
      `/api/micro-jobs/${encodeURIComponent(jobId)}/submit-proof`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    );

    if (body?.ok) {
      invalidateMicroJobClientCaches({ myJobs: true, adminClaims: true });
    }
    return {
      ok: Boolean(body?.ok),
      claim: body?.claim,
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'প্রমাণ জমা দিতে নেটওয়ার্ক সমস্যা হয়েছে।',
    };
  }
}

export async function fetchAdminMicroJobs(options?: {
  status?: MicroJobStatus | 'all';
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  jobs: MicroJobRecord[];
  summary?: MicroJobAdminSummary;
  nextCursor: string;
  hasMore: boolean;
  fromCache?: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  if (isQuotaCircuitOpen()) {
    return {
      ok: false,
      jobs: [],
      nextCursor: '',
      hasMore: false,
      errorCode: 'QUOTA_CIRCUIT_OPEN',
      messageBn:
        'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।',
    };
  }

  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      jobs: [],
      nextCursor: '',
      hasMore: false,
      httpStatus: 401,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।',
    };
  }

  const statusParam = options?.status || 'all';
  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam
      ? `admin:list:${statusParam}:l${limitParam || ''}:c${cursorParam}`
      : `admin:list:${statusParam}`;
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ok: true,
        jobs: cached.value.jobs,
        summary: cached.value.summary,
        nextCursor: String(cached.value.nextCursor || ''),
        hasMore: Boolean(cached.value.hasMore),
        fromCache: true,
      };
    }
  }

  const loadKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return microJobClientCoalescer.run(loadKey, async () => {
    try {
      const qs = new URLSearchParams();
      if (statusParam !== 'all') qs.set('status', statusParam);
      if (options?.forceRefresh) qs.set('refresh', '1');
      if (limitParam) qs.set('limit', String(limitParam));
      if (cursorParam) qs.set('cursor', cursorParam);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const { status, body } = await fetchJsonSafe(`/api/admin/micro-jobs${queryStr}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (!body?.ok) {
        return {
          ok: false,
          jobs: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: body?.errorCode || 'ADMIN_JOBS_FAILED',
          messageBn: body?.messageBn || 'জব পোস্ট তালিকা লোড করা যায়নি।',
        };
      }
      if (!Array.isArray(body.jobs)) {
        return {
          ok: false,
          jobs: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
          messageBn: 'অ্যাডমিন জব পোস্ট রেসপন্সে সঠিক jobs ডেটা পাওয়া যায়নি।',
        };
      }
      const payload = {
        jobs: body.jobs as MicroJobRecord[],
        summary: body.summary as MicroJobAdminSummary | undefined,
        nextCursor: String(body.nextCursor || ''),
        hasMore: Boolean(body.hasMore),
      };
      microJobClientCache.set(cacheKey, payload, 25_000);
      return { ok: true, ...payload, httpStatus: status, fromCache: Boolean(body.fromCache) };
    } catch {
      return {
        ok: false,
        jobs: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'NETWORK_ERROR',
        messageBn: 'নেটওয়ার্ক ত্রুটির কারণে জব পোস্ট লোড করা যায়নি।',
      };
    }
  });
}

export async function adminApproveMicroJob(jobId: string): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  alreadyApproved?: boolean;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  const { body } = await fetchJsonSafe(`/api/admin/micro-jobs/${encodeURIComponent(jobId)}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${idToken}` },
  });
  if (body?.ok) invalidateMicroJobClientCaches();
  return body;
}

export async function adminRejectMicroJob(jobId: string, reason: string): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  const { body } = await fetchJsonSafe(`/api/admin/micro-jobs/${encodeURIComponent(jobId)}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ reason }),
  });
  if (body?.ok) invalidateMicroJobClientCaches();
  return body;
}

export async function adminToggleMicroJobPause(
  jobId: string,
  action: 'pause' | 'resume',
  note = ''
): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  const { body } = await fetchJsonSafe(
    `/api/admin/micro-jobs/${encodeURIComponent(jobId)}/${action}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ note }),
    }
  );
  if (body?.ok) invalidateMicroJobClientCaches();
  return body;
}

export async function adminEditMicroJob(
  jobId: string,
  input: MicroJobAdminEditInput
): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  const { body } = await fetchJsonSafe(`/api/admin/micro-jobs/${encodeURIComponent(jobId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify(input),
  });
  if (body?.ok) invalidateMicroJobClientCaches();
  return body;
}

export async function adminDeleteMicroJob(jobId: string): Promise<{
  ok: boolean;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  const { body } = await fetchJsonSafe(`/api/admin/micro-jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json', Authorization: `Bearer ${idToken}` },
  });
  if (body?.ok) invalidateMicroJobClientCaches();
  return body;
}

// ============================================================================
// Phase 2.2 — Admin Micro Job Task Proof Verification API Helpers
// (Verification ONLY — ZERO wallet payouts or balance modifications)
// ============================================================================

export type AdminMicroJobClaimFilter =
  | 'pending'
  | 'approved'
  | 'paid'
  | 'payout_failed'
  | 'auto_approved'
  | 'rejected'
  | 'all';

export async function fetchAdminMicroJobClaims(options?: {
  status?: AdminMicroJobClaimFilter;
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  submissions: AdminMicroJobClaimSubmissionView[];
  summary?: MicroJobClaimVerificationSummary;
  nextCursor: string;
  hasMore: boolean;
  fromCache?: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  if (isQuotaCircuitOpen()) {
    return {
      ok: false,
      submissions: [],
      nextCursor: '',
      hasMore: false,
      errorCode: 'QUOTA_CIRCUIT_OPEN',
      messageBn:
        'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।',
    };
  }

  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      submissions: [],
      nextCursor: '',
      hasMore: false,
      httpStatus: 401,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।',
    };
  }

  const statusParam: AdminMicroJobClaimFilter = options?.status || 'all';
  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam
      ? `admin:claims:${statusParam}:l${limitParam || ''}:c${cursorParam}`
      : `admin:claims:${statusParam}`;
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ok: true,
        submissions: cached.value.submissions,
        summary: cached.value.summary,
        nextCursor: String(cached.value.nextCursor || ''),
        hasMore: Boolean(cached.value.hasMore),
        fromCache: true,
      };
    }
  }

  const loadKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return microJobClientCoalescer.run(loadKey, async () => {
    try {
      const qs = new URLSearchParams();
      if (statusParam !== 'all') qs.set('status', statusParam);
      if (options?.forceRefresh) qs.set('refresh', '1');
      if (limitParam) qs.set('limit', String(limitParam));
      if (cursorParam) qs.set('cursor', cursorParam);
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const { status, body } = await fetchJsonSafe(`/api/admin/micro-job-claims${queryStr}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (!body?.ok) {
        return {
          ok: false,
          submissions: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: body?.errorCode || 'ADMIN_CLAIMS_FAILED',
          messageBn: body?.messageBn || 'টাস্ক প্রমাণের তালিকা লোড করা যায়নি।',
        };
      }
      if (!Array.isArray(body.submissions)) {
        return {
          ok: false,
          submissions: [],
          nextCursor: '',
          hasMore: false,
          httpStatus: status,
          errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
          messageBn: 'টাস্ক প্রমাণ রেসপন্সে সঠিক submissions ডেটা পাওয়া যায়নি।',
        };
      }
      const payload = {
        submissions: body.submissions as AdminMicroJobClaimSubmissionView[],
        summary: body.summary as MicroJobClaimVerificationSummary | undefined,
        nextCursor: String(body.nextCursor || ''),
        hasMore: Boolean(body.hasMore),
      };
      microJobClientCache.set(cacheKey, payload, 20_000);
      return { ok: true, ...payload, httpStatus: status, fromCache: Boolean(body.fromCache) };
    } catch {
      return {
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        errorCode: 'NETWORK_ERROR',
        messageBn: 'নেটওয়ার্ক ত্রুটির কারণে টাস্ক প্রমাণের তালিকা লোড করা যায়নি।',
      };
    }
  });
}

export async function adminApproveMicroJobClaim(
  claimId: string,
  reviewNote = ''
): Promise<{
  ok: boolean;
  alreadyApproved?: boolean;
  claim?: MicroJobClaimRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/admin/micro-job-claims/${encodeURIComponent(claimId)}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ reviewNote }),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({ adminList: true, adminClaims: true, myJobs: true });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে টাস্ক প্রমাণ অনুমোদন করা যায়নি।',
    };
  }
}

export async function adminRejectMicroJobClaim(
  claimId: string,
  rejectionReason: string
): Promise<{
  ok: boolean;
  alreadyRejected?: boolean;
  claim?: MicroJobClaimRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/admin/micro-job-claims/${encodeURIComponent(claimId)}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ rejectionReason }),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({ adminClaims: true, myJobs: true });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে টাস্ক প্রমাণ বাতিল করা যায়নি।',
    };
  }
}

// ============================================================================
// Complete Job Post & Micro Job Upgrade — Payment, Atomic Proof, Owner Review,
// Notifications, 24h Auto-Approval & Exceptional Admin Payout Retry
// ============================================================================

export async function fetchMicroJobPaymentGatewayStatus(): Promise<{
  enabled: boolean;
  mode: 'sandbox' | 'live';
  enabledMethods: string[];
}> {
  try {
    const { body } = await fetchJsonSafe(
      '/api/zinipay/public-config',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
      { allowMissingOk: true }
    );
    const cfg =
      body && typeof body.config === 'object' && body.config !== null
        ? (body.config as Record<string, unknown>)
        : ((body || {}) as Record<string, unknown>);
    return {
      enabled: Boolean(cfg.enabled),
      mode: cfg.mode === 'live' ? 'live' : 'sandbox',
      enabledMethods: Array.isArray(cfg.enabledMethods)
        ? (cfg.enabledMethods as string[])
        : ['bkash', 'nagad'],
    };
  } catch {
    return { enabled: false, mode: 'sandbox', enabledMethods: ['bkash', 'nagad'] };
  }
}

export async function createMicroJobPaymentInvoice(
  input: MicroJobSubmitInput & { resellerName?: string; preferredMethod?: string }
): Promise<{
  ok: boolean;
  invoiceId?: string;
  paymentRef?: string;
  amountBdt?: number;
  mode?: 'sandbox' | 'live';
  paymentUrl?: string;
  breakdown?: MicroJobBudgetBreakdown;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'পেমেন্ট শুরু করতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  try {
    const { body } = await fetchJsonSafe('/api/micro-jobs/payment/create-invoice', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    return {
      ok: Boolean(body?.ok),
      invoiceId: body?.invoiceId,
      paymentRef: body?.paymentRef,
      amountBdt: body?.amountBdt,
      mode: body?.mode,
      paymentUrl: body?.paymentUrl,
      breakdown: body?.breakdown,
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'পেমেন্ট ইনভয়েস তৈরিতে নেটওয়ার্ক সমস্যা হয়েছে।',
    };
  }
}

export async function verifyAndSubmitPaidMicroJob(
  input: Partial<MicroJobSubmitInput> & { invoiceId: string; resellerName?: string }
): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  alreadySubmitted?: boolean;
  paymentStatus?: string;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'পেমেন্ট যাচাই করতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  try {
    const { body } = await fetchJsonSafe('/api/micro-jobs/payment/verify-and-submit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    if (body?.ok) {
      invalidateMicroJobClientCaches({ myJobs: true, adminList: true, notifications: true });
    }
    return {
      ok: Boolean(body?.ok),
      job: body?.job,
      alreadySubmitted: Boolean(body?.alreadySubmitted),
      paymentStatus: body?.paymentStatus,
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'পেমেন্ট যাচাই ও জব জমা দিতে নেটওয়ার্ক সমস্যা হয়েছে।',
    };
  }
}

export async function claimAndSubmitMicroJobProof(
  jobId: string,
  payload: {
    workerName?: string;
    proofText: string;
    proofUrl?: string;
    proofImageUrl?: string;
    proofImages?: string[];
    proofAttachments?: MicroJobImageAssetMetadata[];
  }
): Promise<{
  ok: boolean;
  claim?: MicroJobClaimRecord;
  job?: PublicMicroJobItem | null;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'কাজের প্রমাণ জমা দিতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/micro-jobs/${encodeURIComponent(jobId)}/claim-and-submit-proof`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({
        publicFeed: true,
        myJobs: true,
        ownerSubmissions: true,
        notifications: true,
        adminList: true,
        adminClaims: true,
      });
    }
    return {
      ok: Boolean(body?.ok),
      claim: body?.claim,
      job: body?.job,
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'কাজের প্রমাণ জমা দিতে নেটওয়ার্ক সমস্যা হয়েছে। আপনার লেখা ও ছবি সংরক্ষিত আছে।',
    };
  }
}

export type OwnerSubmissionFilter = 'all' | 'pending' | 'approved' | 'rejected';

export async function fetchOwnerSubmittedProofs(options?: {
  status?: OwnerSubmissionFilter;
  jobId?: string;
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  submissions: OwnerMicroJobSubmissionView[];
  summary?: MicroJobClaimVerificationSummary;
  nextCursor: string;
  hasMore: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      submissions: [],
      nextCursor: '',
      hasMore: false,
      httpStatus: 401,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'জমা দেওয়া কাজের তালিকা দেখতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  const statusParam = options?.status || 'all';
  const jobIdParam = options?.jobId || '';
  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam
      ? `owner:submissions:${statusParam}:${jobIdParam}:l${limitParam || ''}:c${cursorParam}`
      : `owner:submissions:${statusParam}:${jobIdParam}`;
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ok: true,
        submissions: cached.value.submissions,
        summary: cached.value.summary,
        nextCursor: String(cached.value.nextCursor || ''),
        hasMore: Boolean(cached.value.hasMore),
      };
    }
  }
  try {
    const qs = new URLSearchParams();
    if (statusParam !== 'all') qs.set('status', statusParam);
    if (jobIdParam) qs.set('jobId', jobIdParam);
    if (limitParam) qs.set('limit', String(limitParam));
    if (cursorParam) qs.set('cursor', cursorParam);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';
    const { status, body } = await fetchJsonSafe(`/api/micro-jobs/owner/submissions${queryStr}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!body?.ok) {
      return {
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        httpStatus: status,
        errorCode: body?.errorCode || 'OWNER_SUBMISSIONS_FAILED',
        messageBn: body?.messageBn || 'জমা দেওয়া কাজের তালিকা লোড করা যায়নি।',
      };
    }
    if (!Array.isArray(body.submissions)) {
      return {
        ok: false,
        submissions: [],
        nextCursor: '',
        hasMore: false,
        httpStatus: status,
        errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
        messageBn: 'জমা দেওয়া কাজের তালিকা রেসপন্সে সঠিক submissions ডেটা পাওয়া যায়নি।',
      };
    }
    const payload = {
      submissions: body.submissions as OwnerMicroJobSubmissionView[],
      summary: body.summary as MicroJobClaimVerificationSummary | undefined,
      nextCursor: String(body.nextCursor || ''),
      hasMore: Boolean(body.hasMore),
    };
    microJobClientCache.set(cacheKey, payload, 20_000);
    return { ok: true, ...payload, httpStatus: status };
  } catch {
    return {
      ok: false,
      submissions: [],
      nextCursor: '',
      hasMore: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে জমা দেওয়া কাজের তালিকা লোড করা যায়নি।',
    };
  }
}

export async function ownerApproveSubmission(
  claimId: string,
  reviewNote = ''
): Promise<{
  ok: boolean;
  alreadyApproved?: boolean;
  submission?: OwnerMicroJobSubmissionView;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অনুমোদন করতে লগইন করুন।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/micro-jobs/owner/submissions/${encodeURIComponent(claimId)}/approve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ reviewNote }),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({
        myJobs: true,
        ownerSubmissions: true,
        notifications: true,
        adminClaims: true,
      });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে প্রমাণ অনুমোদন করা যায়নি।',
    };
  }
}

export async function ownerRejectSubmission(
  claimId: string,
  rejectionReason: string
): Promise<{
  ok: boolean;
  alreadyRejected?: boolean;
  submission?: OwnerMicroJobSubmissionView;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'বাতিল করতে লগইন করুন।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/micro-jobs/owner/submissions/${encodeURIComponent(claimId)}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ rejectionReason }),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({
        myJobs: true,
        ownerSubmissions: true,
        notifications: true,
        adminClaims: true,
      });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে প্রমাণ বাতিল করা যায়নি।',
    };
  }
}

export async function fetchMicroJobNotifications(options?: {
  forceRefresh?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<{
  ok: boolean;
  notifications: MicroJobNotificationRecord[];
  unreadCount: number;
  nextCursor: string;
  hasMore: boolean;
  httpStatus?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      notifications: [],
      unreadCount: 0,
      nextCursor: '',
      hasMore: false,
      httpStatus: 401,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'নোটিফিকেশন দেখতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  const limitParam =
    typeof options?.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? Math.trunc(options.limit)
      : undefined;
  const cursorParam = String(options?.cursor || '').trim();
  const cacheKey =
    limitParam || cursorParam ? `notif:list:l${limitParam || ''}:c${cursorParam}` : 'notif:list';
  if (!options?.forceRefresh) {
    const cached = microJobClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ok: true,
        notifications: cached.value.notifications,
        unreadCount: cached.value.unreadCount,
        nextCursor: String(cached.value.nextCursor || ''),
        hasMore: Boolean(cached.value.hasMore),
      };
    }
  }
  try {
    const qs = new URLSearchParams();
    if (limitParam) qs.set('limit', String(limitParam));
    if (cursorParam) qs.set('cursor', cursorParam);
    const queryStr = qs.toString() ? `?${qs.toString()}` : '';
    const { status, body } = await fetchJsonSafe(`/api/micro-jobs/notifications${queryStr}`, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${idToken}` },
    });
    if (!body?.ok) {
      return {
        ok: false,
        notifications: [],
        unreadCount: 0,
        nextCursor: '',
        hasMore: false,
        httpStatus: status,
        errorCode: body?.errorCode || 'NOTIFICATIONS_FAILED',
        messageBn: body?.messageBn || 'মাইক্রো জব নোটিফিকেশন লোড করা যায়নি।',
      };
    }
    if (!Array.isArray(body.notifications)) {
      return {
        ok: false,
        notifications: [],
        unreadCount: 0,
        nextCursor: '',
        hasMore: false,
        httpStatus: status,
        errorCode: 'UNEXPECTED_RESPONSE_SCHEMA',
        messageBn: 'নোটিফিকেশন রেসপন্সে সঠিক notifications ডেটা পাওয়া যায়নি।',
      };
    }
    const notifications = body.notifications as MicroJobNotificationRecord[];
    const unreadCount = Number(body.unreadCount ?? notifications.filter((n) => !n.read).length);
    const payload = {
      notifications,
      unreadCount,
      nextCursor: String(body.nextCursor || ''),
      hasMore: Boolean(body.hasMore),
    };
    microJobClientCache.set(cacheKey, payload, 15_000);
    return { ok: true, ...payload, httpStatus: status };
  } catch {
    return {
      ok: false,
      notifications: [],
      unreadCount: 0,
      nextCursor: '',
      hasMore: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে নোটিফিকেশন লোড করা যায়নি।',
    };
  }
}

export async function markMicroJobNotificationRead(notifId: string): Promise<boolean> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return false;
  try {
    const { body } = await fetchJsonSafe(
      `/api/micro-jobs/notifications/${encodeURIComponent(notifId)}/read`,
      {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${idToken}` },
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({ notifications: true });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export interface AdminMicroJobSystemStatus {
  adminFirestoreReady: boolean;
  zinipayEnabled: boolean;
  zinipayMode: 'sandbox' | 'live';
  autoApprovalPolicyHours: number;
  autoApprovalUnconditional: boolean;
  autoPayoutsEnabled: boolean;
  autoPayoutSafetyLockActive: boolean;
}

export async function fetchAdminMicroJobSystemStatus(): Promise<{
  ok: boolean;
  status?: AdminMicroJobSystemStatus;
  errorCode?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) return { ok: false, errorCode: 'UNAUTHORIZED' };
  try {
    const { body } = await fetchJsonSafe('/api/admin/micro-jobs/system-status', {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${idToken}` },
    });
    if (!body?.ok) return { ok: false, errorCode: body?.errorCode };
    return {
      ok: true,
      status: {
        adminFirestoreReady: Boolean(body.adminFirestoreReady),
        zinipayEnabled: Boolean(body.zinipayEnabled),
        zinipayMode: body.zinipayMode === 'live' ? 'live' : 'sandbox',
        autoApprovalPolicyHours: Number(body.autoApprovalPolicyHours || 24),
        autoApprovalUnconditional: Boolean(body.autoApprovalUnconditional),
        autoPayoutsEnabled: Boolean(body.autoPayoutsEnabled),
        autoPayoutSafetyLockActive: Boolean(body.autoPayoutSafetyLockActive),
      },
    };
  } catch {
    return { ok: false, errorCode: 'NETWORK_ERROR' };
  }
}

export async function adminRunMicroJobAutoApprovalSweep(limit = 100): Promise<{
  ok: boolean;
  scannedCount?: number;
  approvedCount?: number;
  paidCount?: number;
  skippedCount?: number;
  failedPayoutCount?: number;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  }
  try {
    const { body } = await fetchJsonSafe('/api/admin/micro-jobs/run-auto-approval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ limit }),
    });
    if (body?.ok) {
      invalidateMicroJobClientCaches();
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে ২৪ ঘণ্টার অটো-অ্যাপ্রুভাল চালানো যায়নি।',
    };
  }
}

export async function adminResolveMicroJobClaimPayout(claimId: string): Promise<{
  ok: boolean;
  alreadyPaid?: boolean;
  claim?: MicroJobClaimRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/admin/micro-job-claims/${encodeURIComponent(claimId)}/resolve-payout`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({ adminClaims: true, myJobs: true });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে পেআউট রিট্রাই করা যায়নি।',
    };
  }
}

export async function submitManualPaymentJobPost(
  input: MicroJobSubmitInput & { resellerName?: string }
): Promise<{
  ok: boolean;
  job?: MicroJobRecord;
  alreadySubmitted?: boolean;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHORIZED',
      messageBn: 'ম্যানুয়াল পেমেন্টসহ জব পোস্ট জমা দিতে অনুগ্রহ করে লগইন করুন।',
    };
  }
  try {
    const { body } = await fetchJsonSafe('/api/micro-jobs/payment/manual-submit', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        ...input,
        paymentMode: 'manual',
      }),
    });
    if (body?.ok) {
      invalidateMicroJobClientCaches({ myJobs: true, adminList: true });
    }
    return {
      ok: Boolean(body?.ok),
      job: body?.job,
      alreadySubmitted: Boolean(body?.alreadySubmitted),
      errorCode: body?.errorCode,
      messageBn: body?.messageBn,
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে ম্যানুয়াল পেমেন্ট জমা দেওয়া যায়নি।',
    };
  }
}

export async function adminVerifyManualJobPayment(
  jobId: string,
  decision: 'approve' | 'reject',
  reason = ''
): Promise<{
  ok: boolean;
  alreadyVerified?: boolean;
  job?: MicroJobRecord;
  errorCode?: string;
  messageBn?: string;
}> {
  const idToken = await getValidIdTokenSafe();
  if (!idToken) {
    return { ok: false, errorCode: 'UNAUTHORIZED', messageBn: 'অ্যাডমিন সেশন পাওয়া যায়নি।' };
  }
  try {
    const { body } = await fetchJsonSafe(
      `/api/admin/micro-jobs/${encodeURIComponent(jobId)}/verify-manual-payment`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ decision, reason }),
      }
    );
    if (body?.ok) {
      invalidateMicroJobClientCaches({ adminList: true, myJobs: true });
    }
    return body;
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      messageBn: 'নেটওয়ার্ক ত্রুটির কারণে ম্যানুয়াল পেমেন্ট যাচাই করা যায়নি।',
    };
  }
}

