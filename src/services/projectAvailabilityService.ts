import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  isQuotaCircuitOpen,
} from './firebaseClient';
import {
  DEFAULT_PLATFORM_PROJECT_AVAILABILITY,
  PlatformManagedProjectId,
  PlatformProjectAvailabilityState,
  isPlatformManagedProjectId,
  normalizePlatformProjectAvailabilityState,
} from '../shared/platformProjects';

export const PROJECT_AVAILABILITY_FIRESTORE_COLLECTION = 'stgSettings';
export const PROJECT_AVAILABILITY_DOC_ID = 'platform_project_availability';

const AVAILABILITY_LOCAL_CACHE_KEY = 'alfatiha_platform_project_availability_v1';
const AVAILABILITY_SYNC_EVENT = 'alfatiha-platform-project-availability-updated';

let memoryLatestState: PlatformProjectAvailabilityState | null = null;

function parseUpdatedAtMs(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function readCachedPlatformProjectAvailability(): PlatformProjectAvailabilityState {
  if (memoryLatestState) return memoryLatestState;
  try {
    const raw = window.localStorage.getItem(AVAILABILITY_LOCAL_CACHE_KEY);
    if (raw) {
      const normalized = normalizePlatformProjectAvailabilityState(JSON.parse(raw));
      memoryLatestState = normalized;
      return normalized;
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return DEFAULT_PLATFORM_PROJECT_AVAILABILITY;
}

function writeCachedPlatformProjectAvailability(
  next: PlatformProjectAvailabilityState
): PlatformProjectAvailabilityState {
  const normalized = normalizePlatformProjectAvailabilityState(next);
  memoryLatestState = normalized;
  try {
    window.localStorage.setItem(AVAILABILITY_LOCAL_CACHE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota or restricted frame storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<PlatformProjectAvailabilityState>(AVAILABILITY_SYNC_EVENT, {
        detail: normalized,
      })
    );
  }
  return normalized;
}

function pickNewerAvailabilityState(
  current: PlatformProjectAvailabilityState,
  incoming: PlatformProjectAvailabilityState
): PlatformProjectAvailabilityState {
  const currentTs = parseUpdatedAtMs(current.updatedAt);
  const incomingTs = parseUpdatedAtMs(incoming.updatedAt);
  if (incomingTs >= currentTs) {
    return incoming;
  }
  return current;
}

export async function fetchAuthoritativePlatformProjectAvailability(): Promise<PlatformProjectAvailabilityState | null> {
  try {
    const response = await fetch('/api/platform/project-availability', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
    });
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (!response.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = await response.json().catch(() => null);
    if (!data || data.ok !== true || !data.availability) {
      return null;
    }
    const normalized = normalizePlatformProjectAvailabilityState(data.availability);
    const merged = pickNewerAvailabilityState(readCachedPlatformProjectAvailability(), normalized);
    writeCachedPlatformProjectAvailability(merged);
    return merged;
  } catch {
    return null;
  }
}

export function subscribeToPlatformProjectAvailability(
  onUpdate: (state: PlatformProjectAvailabilityState) => void
): () => void {
  return createSharedMulticastSubscription<PlatformProjectAvailabilityState>({
    key: 'doc:stgSettings/platform_project_availability',
    getInitialValue: () => readCachedPlatformProjectAvailability(),
    onValue: onUpdate,
    startSource: (emit) => {
      let isDisposed = false;
      const emitSafely = (candidate: PlatformProjectAvailabilityState) => {
        if (isDisposed) return;
        const merged = pickNewerAvailabilityState(
          readCachedPlatformProjectAvailability(),
          candidate
        );
        writeCachedPlatformProjectAvailability(merged);
        emit(merged);
      };

      // Emit cached state immediately to avoid UI flash
      emit(readCachedPlatformProjectAvailability());

      // Fetch authoritative state from server API (survives refresh, logout/login & restarts)
      void fetchAuthoritativePlatformProjectAvailability().then((fetched) => {
        if (fetched && !isDisposed) {
          emit(fetched);
        }
      });

      const handleLocalSyncEvent = (event: Event) => {
        const custom = event as CustomEvent<PlatformProjectAvailabilityState>;
        if (custom.detail && !isDisposed) {
          emit(normalizePlatformProjectAvailabilityState(custom.detail));
        }
      };

      if (typeof window !== 'undefined') {
        window.addEventListener(AVAILABILITY_SYNC_EVENT, handleLocalSyncEvent);
      }

      let unsubFirestore = () => {};
      if (!isQuotaCircuitOpen()) {
        try {
          const docRef = doc(
            db,
            PROJECT_AVAILABILITY_FIRESTORE_COLLECTION,
            PROJECT_AVAILABILITY_DOC_ID
          );
          unsubFirestore = onSnapshot(
            docRef,
            (snap) => {
              if (!snap.exists()) return;
              const normalized = normalizePlatformProjectAvailabilityState(snap.data());
              emitSafely(normalized);
            },
            () => {
              // Server API remains authoritative if client snapshot fails or offline
            }
          );
        } catch {
          // Ignore snapshot setup failures when offline
        }
      }

      return () => {
        isDisposed = true;
        unsubFirestore();
        if (typeof window !== 'undefined') {
          window.removeEventListener(AVAILABILITY_SYNC_EVENT, handleLocalSyncEvent);
        }
      };
    },
  });
}

export interface AdminUpdateProjectAvailabilityInput {
  projectId: PlatformManagedProjectId;
  enabled: boolean;
  headingEn?: string;
  headingBn?: string;
  messageBn?: string;
  messageEn?: string;
}

export async function adminUpdatePlatformProjectAvailability(
  input: AdminUpdateProjectAvailabilityInput
): Promise<PlatformProjectAvailabilityState> {
  if (!isPlatformManagedProjectId(input.projectId)) {
    throw new Error('অবৈধ প্রজেক্ট আইডি নির্বাচন করা হয়েছে।');
  }

  const currentUser = auth.currentUser;
  const idToken = await getValidIdTokenSafe(currentUser).catch(() => null);
  if (!idToken) {
    throw new Error(
      'অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি। অনুগ্রহ করে অ্যাডমিন অ্যাকাউন্টে পুনরায় লগইন করুন।'
    );
  }

  const response = await fetch('/api/admin/platform/project-availability', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      projectId: input.projectId,
      enabled: Boolean(input.enabled),
      ...(typeof input.headingEn === 'string' ? { headingEn: input.headingEn } : {}),
      ...(typeof input.headingBn === 'string' ? { headingBn: input.headingBn } : {}),
      ...(typeof input.messageBn === 'string' ? { messageBn: input.messageBn } : {}),
      ...(typeof input.messageEn === 'string' ? { messageEn: input.messageEn } : {}),
    }),
  });

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(`সার্ভার থেকে অপ্রত্যাশিত রেসপন্স (HTTP ${response.status})।`);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true || !data.availability) {
    throw new Error(
      data?.messageBn ||
        data?.message ||
        'প্রজেক্ট অন/অফ সেটিং সংরক্ষণ ব্যর্থ হয়েছে।'
    );
  }

  const persisted = normalizePlatformProjectAvailabilityState(data.availability);

  // Best-effort client SDK Firestore mirror (enforced by firestore.rules isAdmin())
  try {
    await setDoc(
      doc(db, PROJECT_AVAILABILITY_FIRESTORE_COLLECTION, PROJECT_AVAILABILITY_DOC_ID),
      persisted
    );
  } catch {
    // Authoritative server persistence already completed
  }

  return writeCachedPlatformProjectAvailability(persisted);
}
