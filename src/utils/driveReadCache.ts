/**
 * Lightweight In-Memory TTL Cache, In-Flight Request Coalescer, and Cursor Utilities
 * for Drive Offer & Drive Management Firestore Read Optimization.
 *
 * Security & Correctness Guarantees:
 * - Strictly in-memory (NEVER writes user PII to localStorage/sessionStorage).
 * - Expired entries are immediately evicted and NEVER returned as fresh data.
 * - Supports namespace/prefix invalidation on mutations and user sign-out.
 * - Coalesces concurrent identical requests into a single underlying read.
 */

export interface CacheEntryMeta<T> {
  value: T;
  createdAtMs: number;
  expiresAtMs: number;
  fetchedAt: string;
}

export interface CacheLookupResult<T> {
  hit: boolean;
  value?: T;
  ageMs?: number;
  fetchedAt?: string;
}

export class TtlMemoryCache<T = unknown> {
  private readonly store = new Map<string, CacheEntryMeta<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;
  private readonly nowFn: () => number;

  constructor(options?: {
    defaultTtlMs?: number;
    maxEntries?: number;
    nowFn?: () => number;
  }) {
    this.defaultTtlMs = Math.max(1000, options?.defaultTtlMs ?? 60_000);
    this.maxEntries = Math.max(10, options?.maxEntries ?? 120);
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  get(key: string): CacheLookupResult<T> {
    const entry = this.store.get(key);
    if (!entry) return { hit: false };
    const now = this.nowFn();
    if (now >= entry.expiresAtMs) {
      this.store.delete(key);
      return { hit: false };
    }
    return {
      hit: true,
      value: entry.value,
      ageMs: Math.max(0, now - entry.createdAtMs),
      fetchedAt: entry.fetchedAt,
    };
  }

  set(key: string, value: T, ttlMs?: number): CacheEntryMeta<T> {
    const now = this.nowFn();
    const effectiveTtl = Math.max(500, ttlMs ?? this.defaultTtlMs);
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      this.pruneExpired();
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }
    const meta: CacheEntryMeta<T> = {
      value,
      createdAtMs: now,
      expiresAtMs: now + effectiveTtl,
      fetchedAt: new Date(now).toISOString(),
    };
    this.store.set(key, meta);
    return meta;
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  invalidateByPrefix(prefix: string): number {
    let removed = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  pruneExpired(): number {
    const now = this.nowFn();
    let removed = 0;
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (now >= entry.expiresAtMs) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    this.pruneExpired();
    return this.store.size;
  }
}

export class InFlightRequestCoalescer {
  private readonly pending = new Map<string, Promise<unknown>>();

  run<T>(key: string, factory: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }

    const promise = Promise.resolve()
      .then(() => factory())
      .finally(() => {
        if (this.pending.get(key) === promise) {
          this.pending.delete(key);
        }
      });

    this.pending.set(key, promise);
    return promise;
  }

  has(key: string): boolean {
    return this.pending.has(key);
  }

  activeCount(): number {
    return this.pending.size;
  }

  clear(): void {
    this.pending.clear();
  }
}

export interface DrivePaginationCursorPayload {
  /** Sort field value (createdAt ISO string or sortOrder number or docId) */
  v: string | number;
  /** Document ID tie-breaker */
  id: string;
  /** Optional sort field name for validation */
  f?: 'createdAt' | 'sortOrder' | '__name__';
}

function toBase64Url(str: string): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(token: string): string {
  const padded =
    token.replace(/-/g, '+').replace(/_/g, '/') +
    '==='.slice((token.length + 3) % 4);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf8');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeDriveCursor(payload: DrivePaginationCursorPayload): string {
  return toBase64Url(JSON.stringify(payload));
}

export function decodeDriveCursor(
  cursor: string | null | undefined
): DrivePaginationCursorPayload | null {
  const raw = String(cursor || '').trim();
  if (!raw || raw.length > 512) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(raw)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
    const v = parsed.v;
    if (!id || (typeof v !== 'string' && typeof v !== 'number')) {
      return null;
    }
    const f =
      parsed.f === 'createdAt' ||
      parsed.f === 'sortOrder' ||
      parsed.f === '__name__'
        ? parsed.f
        : undefined;
    return { v, id, ...(f ? { f } : {}) };
  } catch {
    return null;
  }
}

export function clampDrivePageSize(
  raw: unknown,
  defaultSize = 15,
  minSize = 10,
  maxSize = 20
): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return defaultSize;
  return Math.max(minSize, Math.min(maxSize, Math.round(num)));
}
