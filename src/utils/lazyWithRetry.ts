import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_STORAGE_PREFIX = 'alfatiha_chunk_reload_at:';
const RELOAD_COOLDOWN_MS = 20_000;

export function hasSplitViteReactDepVersions(): boolean {
  if (typeof window === 'undefined' || typeof performance === 'undefined') {
    return false;
  }
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const reactDepVersions = new Set<string>();
    for (const entry of entries) {
      const rawName = entry?.name;
      if (!rawName || !rawName.includes('/node_modules/.vite/deps/react')) {
        continue;
      }
      const parsed = new URL(rawName, window.location.origin);
      if (!/\/node_modules\/\.vite\/deps\/react(?:[^/]*)\.js$/.test(parsed.pathname)) {
        continue;
      }
      const v = parsed.searchParams.get('v');
      if (v) {
        reactDepVersions.add(v);
        if (reactDepVersions.size > 1) {
          return true;
        }
      }
    }
  } catch {
    // Ignore PerformanceResourceTiming / URL parsing errors
  }
  return false;
}

export function isReactDispatcherMismatchError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : String(error || '');
  return (
    message.includes('Invalid hook call') ||
    /Cannot read properties of null \(reading '(?:useState|useEffect|useMemo|useCallback|useRef|useContext|useReducer|useLayoutEffect)'\)/.test(
      message
    )
  );
}

export function trySingleCooldownReload(storageKeySuffix: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const storageKey = `${RELOAD_STORAGE_PREFIX}${storageKeySuffix}`;
    const prevReloadAt = Number(window.sessionStorage.getItem(storageKey) || '0');
    const now = Date.now();
    if (!Number.isFinite(prevReloadAt) || now - prevReloadAt > RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(storageKey, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore storage restrictions in private browsing / iframes
  }
  return false;
}

function isDynamicImportFetchError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : String(error || '');
  return (
    message.includes('Failed to fetch dynamically imported module') ||
    message.includes('error loading dynamically imported module') ||
    message.includes('Importing a module script failed') ||
    message.includes('Loading chunk') ||
    message.includes('Outdated Optimize Dep') ||
    message.includes('ChunkLoadError')
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  moduleName = 'route'
): LazyExoticComponent<T> {
  return lazy(async () => {
    const retryDelaysMs = [250, 700, 1400];
    let lastError: unknown;

    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        const loaded = await importer();
        if (hasSplitViteReactDepVersions() && trySingleCooldownReload(`react-hash:${moduleName}`)) {
          return await new Promise<{ default: T }>(() => {
            // Keep Suspense pending while browser reloads cleanly with aligned React dep hashes
          });
        }
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem(`${RELOAD_STORAGE_PREFIX}${moduleName}`);
          } catch {
            // Ignore storage restrictions in private browsing / iframes
          }
        }
        return loaded;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportFetchError(err)) {
          throw err;
        }
        if (attempt < retryDelaysMs.length) {
          await wait(retryDelaysMs[attempt]);
          continue;
        }
      }
    }

    // All direct import retries failed (e.g., stale Vite pre-bundled dep hash after server restart).
    // Perform at most one automatic hard reload per cooldown window to refresh stale module URLs.
    if (isDynamicImportFetchError(lastError) && trySingleCooldownReload(moduleName)) {
      return await new Promise<{ default: T }>(() => {
        // Keep Suspense pending while browser reloads cleanly
      });
    }

    throw lastError;
  });
}
