import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react';
import { BannerSlide, DeliveryEstimateConfig } from '../../types/commerce';
import { SmartImage } from '../common/SmartImage';

interface HeroBannerCarouselProps {
  banners: BannerSlide[];
  deliveryEstimateConfig?: DeliveryEstimateConfig;
  autoSlideIntervalMs?: number;
}

/**
 * Hero Banner Carousel (6 Uploaded Al Fatiha Dropshipping Platform Banners)
 * ---------------------------------------------------------------
 * - Displays all 6 uploaded promotional banners (01 to 06) in their native
 *   panoramic aspect ratio (1024:360 / ~2.84:1) so no text or artwork is cropped or distorted.
 * - Automatically slides from right to left in a smooth, continuous loop.
 * - Supports manual prev/next navigation, touch swipe gestures, and subtle slide indicators.
 * - Retains fallback composite layout support for future admin-created banners.
 */
export const HeroBannerCarousel: React.FC<HeroBannerCarouselProps> = ({
  banners,
  deliveryEstimateConfig,
  autoSlideIntervalMs = 4500,
}) => {
  const activeBanners = banners
    .filter((b) => b.active)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const count = activeBanners.length;

  // Extended track includes a trailing clone of the first slide for seamless right-to-left loop
  const extendedSlides = count > 1 ? [...activeBanners, activeBanners[0]] : activeBanners;

  const [trackIndex, setTrackIndex] = useState(0);
  const [enableTransition, setEnableTransition] = useState(true);
  const [isPaused, setIsPaused] = useState(false);

  const touchStartX = useRef<number | null>(null);
  const resetTimeoutRef = useRef<number | null>(null);

  const activeLogicalIndex = count > 0 ? trackIndex % count : 0;

  const stepNextRightToLeft = useCallback(() => {
    if (count <= 1) return;
    setEnableTransition(true);
    setTrackIndex((prev) => prev + 1);
  }, [count]);

  const stepPrev = useCallback(() => {
    if (count <= 1) return;
    setEnableTransition(true);
    setTrackIndex((prev) => (prev <= 0 ? count - 1 : prev - 1));
  }, [count]);

  const goToSlide = (index: number) => {
    setEnableTransition(true);
    setTrackIndex(index);
  };

  // Seamless snap back from trailing clone (index === count) to 0 without visual jump
  useEffect(() => {
    if (count <= 1) return;
    if (trackIndex === count) {
      resetTimeoutRef.current = window.setTimeout(() => {
        setEnableTransition(false);
        setTrackIndex(0);
      }, 650);
    }
    return () => {
      if (resetTimeoutRef.current) {
        window.clearTimeout(resetTimeoutRef.current);
      }
    };
  }, [trackIndex, count]);

  // Re-enable CSS transition after instant snap to 0
  useEffect(() => {
    if (!enableTransition && trackIndex === 0) {
      const raf = window.requestAnimationFrame(() => {
        const raf2 = window.requestAnimationFrame(() => {
          setEnableTransition(true);
        });
        return () => window.cancelAnimationFrame(raf2);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [enableTransition, trackIndex]);

  // Automatic right-to-left continuous loop timer
  useEffect(() => {
    if (count <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      stepNextRightToLeft();
    }, autoSlideIntervalMs);
    return () => window.clearInterval(timer);
  }, [count, isPaused, autoSlideIntervalMs, stepNextRightToLeft]);

  if (count === 0) {
    return null;
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    setIsPaused(true);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current !== null) {
      const deltaX = e.changedTouches[0].clientX - touchStartX.current;
      if (deltaX < -40) {
        stepNextRightToLeft();
      } else if (deltaX > 40) {
        stepPrev();
      }
    }
    touchStartX.current = null;
    setIsPaused(false);
  };

  return (
    <section
      aria-label="Al Fatiha Dropshipping Platform promotional banner carousel"
      className="w-full bg-[#04241C] overflow-hidden select-none border-b border-amber-500/25"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="max-w-7xl mx-auto relative group">
        {/* Exact 1024:360 native aspect-ratio lock so all 6 uploaded banners display edge-to-edge without cropping or distortion */}
        <div className="relative w-full aspect-[1024/360] overflow-hidden bg-[#04241C]">
          <div
            className={`flex w-full h-full ${
              enableTransition ? 'transition-transform duration-650 ease-out' : ''
            }`}
            style={{
              transform: `translate3d(-${trackIndex * 100}%, 0, 0)`,
            }}
          >
            {extendedSlides.map((slide, idx) => {
              const effectiveDelivery: DeliveryEstimateConfig | undefined =
                slide.deliveryConfig ||
                (slide.sceneType === 'doorstep-delivery' ? deliveryEstimateConfig : undefined);

              // Render complete uploaded banner artwork directly at native 1024:360 aspect ratio
              if (slide.uploadedBannerImageUrl) {
                return (
                  <div
                    key={`${slide.id}-${idx}`}
                    className="w-full h-full shrink-0 relative overflow-hidden bg-[#04241C]"
                    aria-hidden={idx !== activeLogicalIndex}
                  >
                    <SmartImage
                      src={slide.uploadedBannerImageUrl}
                      alt={slide.altText}
                      priority={idx === 0}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      fetchPriority={idx === 0 ? 'high' : 'low'}
                      className={
                        slide.imageCustomClassName || 'w-full h-full object-cover object-center'
                      }
                      containerClassName="relative w-full h-full overflow-hidden bg-[#04241C]"
                      fallbackLabel={slide.headlineBn}
                    />
                  </div>
                );
              }

              return (
                <div
                  key={`${slide.id}-${idx}`}
                  aria-hidden={idx !== activeLogicalIndex}
                  className="w-full h-full shrink-0 relative bg-gradient-to-br from-[#04281E] via-[#064E3B] to-[#1C1917] flex items-stretch overflow-hidden"
                >
                  <div className="relative z-10 w-full grid grid-cols-12 items-center gap-3 sm:gap-6 px-4 sm:px-8 md:px-12 py-4 sm:py-6">
                    <div className="col-span-7 sm:col-span-7 lg:col-span-6 flex flex-col justify-center space-y-2 sm:space-y-3 pr-1">
                      <div className="inline-flex items-center gap-1.5 sm:gap-2 self-start px-2.5 py-1 rounded-md bg-[#FFFBEB]/95 text-[#052E23] shadow-xs border border-amber-400/60">
                        <img
                          src="/assets/brand-logo.jpg"
                          alt="Al Fatiha Dropshipping Platform"
                          className="w-4 h-4 sm:w-5 sm:h-5 rounded-full object-cover shrink-0"
                        />
                        <span className="text-[10px] sm:text-xs font-bold tracking-tight whitespace-nowrap">
                          Al Fatiha Dropshipping Platform
                        </span>
                      </div>

                      <h2 className="font-display text-base sm:text-2xl md:text-3xl font-bold text-[#FFFBEB] leading-tight tracking-tight">
                        {slide.headlineBn}
                      </h2>

                      <p className="text-xs sm:text-sm text-amber-200 leading-snug">
                        {slide.supportingTextBn}
                      </p>

                      {effectiveDelivery && (
                        <div className="flex items-center gap-2 text-[11px] text-[#FFFBEB]/90">
                          <span>
                            {effectiveDelivery.insideDhakaLabelBn}:{' '}
                            {effectiveDelivery.insideDhakaDaysBn}
                          </span>
                          <span>·</span>
                          <span>
                            {effectiveDelivery.outsideDhakaLabelBn}:{' '}
                            {effectiveDelivery.outsideDhakaDaysBn}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="col-span-5 sm:col-span-5 lg:col-span-6 flex items-center justify-end h-full">
                      <div className="relative w-full h-full rounded-xl overflow-hidden border border-amber-400/60">
                        <SmartImage
                          src={slide.imageUrl}
                          alt={slide.altText}
                          className="w-full h-full object-cover object-center"
                          containerClassName="w-full h-full bg-slate-900"
                          fallbackLabel={slide.headlineBn}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Manual Navigation Arrows */}
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={stepPrev}
                aria-label="Previous promotional banner"
                className="absolute left-1.5 sm:left-3.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-[#052E23]/75 hover:bg-orange-600 text-[#FFFBEB] border border-amber-400/50 backdrop-blur-xs flex items-center justify-center transition-all opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              <button
                type="button"
                onClick={stepNextRightToLeft}
                aria-label="Next promotional banner"
                className="absolute right-1.5 sm:right-3.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-[#052E23]/75 hover:bg-orange-600 text-[#FFFBEB] border border-amber-400/50 backdrop-blur-xs flex items-center justify-center transition-all opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </>
          )}

          {/* Subtle 6-Slide Indicators */}
          {count > 1 && (
            <div
              role="tablist"
              aria-label="Slide indicators"
              className="absolute bottom-1.5 sm:bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#052E23]/75 border border-amber-400/40 backdrop-blur-xs"
            >
              {activeBanners.map((banner, index) => {
                const isSelected = index === activeLogicalIndex;
                return (
                  <button
                    key={banner.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-label={`ব্যানার ০${index + 1}: ${banner.headlineBn}`}
                    onClick={() => goToSlide(index)}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      isSelected
                        ? 'w-6 sm:w-7 bg-amber-400'
                        : 'w-1.5 sm:w-2 bg-[#FFFBEB]/60 hover:bg-[#FFFBEB]'
                    }`}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
