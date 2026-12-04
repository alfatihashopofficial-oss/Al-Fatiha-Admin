/**
 * Phase 2 — Global Firestore Read Optimization Utilities
 *
 * Pure, dependency-free primitives shared across client services:
 * - TtlReadCache<T>: strict TTL expiry (never serves expired/stale entries), scope-aware
 *   ('public' vs 'private'), prefix invalidation, and automatic purge on logout/account switch.
 * - RequestCoalescer: deduplicates concurrent in-flight async calls for the same key into 1 read.
 * - Private Cache Cleaner Registry: ensures zero cross-user / post-logout data leakage.
 * - Cursor Pagination helpers: deterministic page sizing and complete cursor traversal with zero data loss.
 */

export type CacheScope = 'public' | 'private';

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
  createdAtMs: number;
}

const privateCacheCleaners = new Set<() => void>();

/**
 * Registers a cleanup callback invoked whenever the authenticated user logs out or switches accounts.
 */
export function registerPrivateCacheCleaner(cleaner: () => void): () => void {
  privateCacheCleaners.add(cleaner);
  return () => {
    privateCacheCleaners.delete(cleaner);
  };
}

export const PRIVATE_SHARED_CHANNEL_KEY_PATTERNS: readonly string[] = [
  ':admin',
  ':user:',
  'reselleruid=',
  'owneruid=',
  'recipientuid=',
  'authoruid=',
  'userid=',
  'uid=',
  'favorites:',
  'privatesecrets',
  'internalnotes',
  'wallettransactions',
  'withdrawalrequests',
  'walletdeposits',
  'resellerwallets',
  'supporttickets',
  'adminauditlogs',
  'aiagentpayments',
  'aiagentsubscriptions',
];

/**
 * Case-insensitive classifier for private (user-scoped or admin-scoped) shared multicast channels.
 * Guarantees keys like `query:notifications:recipientUid=...`, `query:reviews:authorUid=...`,
 * and `favorites:uid=...` are always torn down on logout or account switch without touching public channels.
 */
export function isPrivateSharedChannelKey(key: string): boolean {
  const normalized = String(key || '').trim().toLowerCase();
  if (!normalized) return false;
  return PRIVATE_SHARED_CHANNEL_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

export const KNOWN_PRIVATE_LOCAL_STORAGE_CACHE_KEYS: readonly string[] = [
  'alfatiha_local_orders_cache_v1',
  'alfatiha_mobile_recharge_overview_cache_v1',
  'alfatiha_admin_audit_logs_cache_v1',
  'alfatiha_admin_users_cache_v1',
  'alfatiha_admin_withdrawals_cache_v1',
  'alfatiha_admin_wallets_cache_v1',
  'alfatiha_admin_wallet_deposits_cache_v1',
  'alfatiha_admin_transactions_cache_v1',
  'alfatiha_admin_support_tickets_cache_v1',
];

const ADMIN_PRIVATE_CACHE_KEY_REGEX = /^alfatiha_admin_[a-z0-9_]+_cache_v1$/i;

export function isKnownPrivateLocalStorageCacheKey(key: string): boolean {
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return false;
  return (
    KNOWN_PRIVATE_LOCAL_STORAGE_CACHE_KEYS.includes(cleanKey) ||
    ADMIN_PRIVATE_CACHE_KEY_REGEX.test(cleanKey)
  );
}

/**
 * Removes ONLY known user-private and admin-private localStorage cache entries on logout / account switch.
 * Never calls localStorage.clear() and never touches unrelated preferences, drafts, or public caches.
 */
export function clearPrivateLocalStorageCaches(
  storageOverride?: Pick<Storage, 'length' | 'key' | 'removeItem'> | null
): number {
  const storage =
    storageOverride !== undefined
      ? storageOverride
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!storage) return 0;

  const keysToRemove = new Set<string>(KNOWN_PRIVATE_LOCAL_STORAGE_CACHE_KEYS);
  try {
    const len = typeof storage.length === 'number' ? storage.length : 0;
    for (let i = 0; i < len; i += 1) {
      const k = storage.key(i);
      if (k && isKnownPrivateLocalStorageCacheKey(k)) {
        keysToRemove.add(k);
      }
    }
  } catch {
    // Ignore storage enumeration errors
  }

  let removedCount = 0;
  for (const key of keysToRemove) {
    try {
      storage.removeItem(key);
      removedCount += 1;
    } catch {
      // Never block auth state transitions on storage errors
    }
  }
  return removedCount;
}

/**
 * Clears every registered private/user-scoped/admin-scoped in-memory cache immediately.
 * Must be called on logout and whenever the active Firebase Auth UID changes.
 */
export function clearAllPrivateReadCaches(): void {
  privateCacheCleaners.forEach((cleaner) => {
    try {
      cleaner();
    } catch {
      // Never block auth state transitions on cache cleanup errors
    }
  });
}

export class TtlReadCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;
  private readonly scope: CacheScope;
  private readonly nowFn: () => number;

  constructor(options: {
    defaultTtlMs: number;
    maxEntries?: number;
    scope: CacheScope;
    nowFn?: () => number;
  }) {
    this.defaultTtlMs = Math.max(100, Math.floor(options.defaultTtlMs));
    this.maxEntries = Math.max(10, Math.floor(options.maxEntries ?? 250));
    this.scope = options.scope;
    this.nowFn = options.nowFn ?? (() => Date.now());

    if (this.scope === 'private') {
      registerPrivateCacheCleaner(() => this.clear());
    }
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    const now = this.nowFn();
    if (now >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  set(key: string, value: T, ttlMs?: number): void {
    const now = this.nowFn();
    const effectiveTtl =
      typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0
        ? Math.floor(ttlMs)
        : this.defaultTtlMs;

    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      createdAtMs: now,
      expiresAtMs: now + effectiveTtl,
    });
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  invalidatePrefix(prefix: string): void {
    for (const k of Array.from(this.store.keys())) {
      if (k.startsWith(prefix)) {
        this.store.delete(k);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    const now = this.nowFn();
    for (const [k, entry] of this.store.entries()) {
      if (now >= entry.expiresAtMs) {
        this.store.delete(k);
      }
    }
    return this.store.size;
  }

  getScope(): CacheScope {
    return this.scope;
  }
}

export class RequestCoalescer {
  private readonly inFlight = new Map<string, Promise<unknown>>();

  coalesce<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }
    const promise = Promise.resolve()
      .then(() => factory())
      .finally(() => {
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, promise);
    return promise;
  }

  inFlightCount(): number {
    return this.inFlight.size;
  }

  clear(): void {
    this.inFlight.clear();
  }
}

export interface CursorPageResult<T, TCursor = unknown> {
  items: T[];
  hasMore: boolean;
  nextCursor: TCursor | null;
  pageSize: number;
  fromCache: boolean;
  quotaBlocked: boolean;
}

export function normalizeSafePageSize(
  requested: number | undefined,
  defaultSize = 50,
  minSize = 10,
  maxSize = 100
): number {
  if (typeof requested !== 'number' || !Number.isFinite(requested)) {
    return defaultSize;
  }
  const rounded = Math.floor(requested);
  return Math.max(minSize, Math.min(maxSize, rounded));
}

/**
 * Splits a `limit(pageSize + 1)` Firestore QuerySnapshot's docs into an exact page + cursor,
 * guaranteeing zero overlapping items and zero silent truncation when iterating through pages.
 */
export function sliceCursorPageDocs<TDoc>(
  docs: TDoc[],
  pageSize: number
): {
  pageDocs: TDoc[];
  hasMore: boolean;
  nextCursor: TDoc | null;
} {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const hasMore = docs.length > safeSize;
  const pageDocs = hasMore ? docs.slice(0, safeSize) : docs.slice();
  const nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
  return {
    pageDocs,
    hasMore,
    nextCursor,
  };
}
