import React, { useEffect, useRef, useState } from 'react';
import { ImageOff, RefreshCw } from 'lucide-react';
import { isValidOrderImageUrl } from '../../utils/orderImageResolver';

// Module-level in-memory cache of successfully loaded URLs across component life-cycles
const globalLoadedImageUrls = new Set<string>();

export interface SmartImageProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  containerClassName?: string;
  fallbackLabel?: string;
  unavailableBadgeText?: string;
  priority?: boolean;
  loading?: 'lazy' | 'eager';
  fetchPriority?: 'high' | 'low' | 'auto';
  decoding?: 'async' | 'sync' | 'auto';
}

/**
 * High-performance reusable image component:
 * 1. Checks global URL memory cache and image.complete synchronously on mount to eliminate
 *    the "stuck on লোড হচ্ছে... until clicked" bug.
 * 2. Prevents re-renders from blindly resetting isLoaded when the image URL hasn't changed.
 * 3. Supports priority/eager loading with high fetch priority for above-the-fold cards.
 * 4. Preserves secondary fallback images and user-friendly error recovery.
 */
export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  fallbackSrc,
  alt,
  className = 'w-full h-full object-cover',
  containerClassName = 'relative w-full h-full overflow-hidden bg-slate-100',
  fallbackLabel,
  unavailableBadgeText,
  priority = false,
  loading,
  fetchPriority,
  decoding,
}) => {
  const validPrimary = isValidOrderImageUrl(src) ? src.trim() : '';
  const validSecondary =
    isValidOrderImageUrl(fallbackSrc) && fallbackSrc.trim() !== validPrimary
      ? fallbackSrc.trim()
      : '';

  const initialTargetSrc = validPrimary || validSecondary || '';

  const isInitiallyCached = Boolean(
    initialTargetSrc &&
      (globalLoadedImageUrls.has(initialTargetSrc) || initialTargetSrc.startsWith('data:'))
  );

  const [activeSrc, setActiveSrc] = useState<string>(initialTargetSrc);
  const [isLoaded, setIsLoaded] = useState<boolean>(isInitiallyCached);
  const [hasError, setHasError] = useState<boolean>(!initialTargetSrc);
  const [retryCount, setRetryCount] = useState<number>(0);

  const currentTargetRef = useRef<string>(initialTargetSrc);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Synchronous completeness check for cached/hydrated images
  const checkComplete = (img: HTMLImageElement | null) => {
    if (!img) return;
    if (img.complete && img.naturalWidth > 0) {
      setIsLoaded(true);
      setHasError(false);
      if (activeSrc) {
        globalLoadedImageUrls.add(activeSrc);
      }
    }
  };

  // Sync state only when URL props genuinely change
  useEffect(() => {
    const nextPrimary = isValidOrderImageUrl(src) ? src.trim() : '';
    const nextSecondary =
      isValidOrderImageUrl(fallbackSrc) && fallbackSrc.trim() !== nextPrimary
        ? fallbackSrc.trim()
        : '';
    const nextTarget = nextPrimary || nextSecondary || '';

    // If target has not changed, DO NOT wipe loaded state
    if (nextTarget === currentTargetRef.current) {
      if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
        setIsLoaded(true);
      }
      return;
    }

    currentTargetRef.current = nextTarget;
    setActiveSrc(nextTarget);
    setRetryCount(0);

    if (!nextTarget) {
      setHasError(true);
      setIsLoaded(true);
    } else {
      setHasError(false);
      const isCached =
        globalLoadedImageUrls.has(nextTarget) || nextTarget.startsWith('data:');
      setIsLoaded(isCached);
    }
  }, [src, fallbackSrc]);

  // Check complete when activeSrc changes or on mount
  useEffect(() => {
    if (imgRef.current) {
      checkComplete(imgRef.current);
    }
  }, [activeSrc]);

  const handleImageError = () => {
    // 1. If primary failed and we have a valid secondary fallback for the same product, switch to it immediately
    if (activeSrc === validPrimary && validSecondary) {
      setActiveSrc(validSecondary);
      setIsLoaded(globalLoadedImageUrls.has(validSecondary));
      setHasError(false);
      return;
    }

    // 2. Retry once automatically for transient network glitches
    if (
      retryCount < 1 &&
      activeSrc &&
      (activeSrc.startsWith('https://') || activeSrc.startsWith('http://'))
    ) {
      setRetryCount((prev) => prev + 1);
      setTimeout(() => {
        // Toggle src to trigger re-fetch without destroying signed token query parameters
        setActiveSrc(activeSrc);
        setHasError(false);
      }, 350);
      return;
    }

    setHasError(true);
    setIsLoaded(true);
  };

  const handleManualRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    const target = validPrimary || validSecondary;
    if (!target) return;
    setRetryCount(0);
    setActiveSrc(target);
    setHasError(false);
    setIsLoaded(false);
  };

  const effectiveLoading = loading || (priority ? 'eager' : 'lazy');
  const effectiveFetchPriority =
    fetchPriority || (priority ? 'high' : 'auto');
  const effectiveDecoding = decoding || 'async';

  return (
    <div className={containerClassName}>
      {!isLoaded && !hasError && activeSrc && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-100 animate-pulse flex items-center justify-center p-1 z-[1]"
        >
          <span className="text-[10px] sm:text-xs font-medium text-slate-400 truncate">
            লোড হচ্ছে...
          </span>
        </div>
      )}

      {!hasError && activeSrc ? (
        <img
          ref={(el) => {
            imgRef.current = el;
            checkComplete(el);
          }}
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={effectiveLoading}
          {...({ fetchPriority: effectiveFetchPriority } as Record<string, unknown>)}
          decoding={effectiveDecoding}
          onLoad={() => {
            setIsLoaded(true);
            setHasError(false);
            if (activeSrc) {
              globalLoadedImageUrls.add(activeSrc);
            }
          }}
          onError={handleImageError}
          className={`${className} transition-opacity duration-200 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-100 text-slate-500 flex flex-col items-center justify-center p-1.5 sm:p-3 text-center border border-slate-200/60">
          <ImageOff className="w-4 h-4 sm:w-6 sm:h-6 text-slate-400 mb-0.5 sm:mb-1 opacity-80 shrink-0" />
          <p className="text-[9px] sm:text-[11px] font-medium tracking-tight line-clamp-1 leading-tight text-slate-500">
            {unavailableBadgeText || 'ছবি পাওয়া যাচ্ছে না'}
          </p>
          {(validPrimary || validSecondary) && (
            <button
              type="button"
              onClick={handleManualRetry}
              title="ছবি পুনরায় লোড করুন"
              className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-[8px] sm:text-[9px] text-slate-700 font-medium transition-colors cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              <span>পুনরায় চেষ্টা</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

