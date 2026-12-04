/**
 * Central API Base URL utility.
 *
 * - Default (same-origin Express + Vite / Cloud Run): `VITE_API_BASE_URL` is empty,
 *   so relative `/api/...` URLs are preserved verbatim with zero behavior change.
 * - Split Frontend / Cloud Run Backend deployment: set `VITE_API_BASE_URL`
 *   (e.g. `https://your-service.run.app`) so all `/api/*` requests automatically
 *   target the configured backend origin without modifying individual services.
 */

let fetchRouterInstalled = false;

export function getConfiguredApiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, unknown> }).env?.VITE_API_BASE_URL
      ? String((import.meta as { env?: Record<string, unknown> }).env?.VITE_API_BASE_URL).trim()
      : '';
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

export function resolveApiUrl(pathOrUrl: string): string {
  const base = getConfiguredApiBaseUrl();
  if (!base) return pathOrUrl;
  if (typeof pathOrUrl === 'string' && pathOrUrl.startsWith('/api/')) {
    return `${base}${pathOrUrl}`;
  }
  if (pathOrUrl === '/api') {
    return `${base}/api`;
  }
  return pathOrUrl;
}

export function installApiBaseFetchRouter(): void {
  if (fetchRouterInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  const base = getConfiguredApiBaseUrl();
  if (!base) {
    fetchRouterInstalled = true;
    return;
  }

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string' && (input.startsWith('/api/') || input === '/api')) {
      return nativeFetch(`${base}${input}`, init);
    }
    if (input instanceof URL && input.origin === window.location.origin && input.pathname.startsWith('/api')) {
      return nativeFetch(`${base}${input.pathname}${input.search}`, init);
    }
    if (input instanceof Request) {
      try {
        const parsed = new URL(input.url);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api')) {
          const rewritten = new Request(`${base}${parsed.pathname}${parsed.search}`, input);
          return nativeFetch(rewritten, init);
        }
      } catch {
        // Fall through to native fetch
      }
    }
    return nativeFetch(input, init);
  };
  fetchRouterInstalled = true;
}
