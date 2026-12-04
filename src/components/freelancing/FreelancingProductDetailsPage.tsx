import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Heart,
  Loader2,
  Star,
  Zap,
} from 'lucide-react';
import {
  AuthSessionState,
  FreelancingItem,
  KnownRoutePath,
  ProductItem,
  ReviewRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import { getEffectiveFreelancingItemPrices } from '../../services/freelancingService';
import { submitCustomerReview } from '../../services/adminService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface FreelancingProductDetailsPageProps {
  item: FreelancingItem;
  selectedPackageId: string;
  onSelectPackage: (packageId: string) => void;
  isFavorite: boolean;
  isTogglingFavorite: boolean;
  onToggleFavorite: (item: FreelancingItem) => void;
  onOrderNow: (item: FreelancingItem, packageId: string) => void;
  onBackToCatalog: () => void;
  reviews: ReviewRecord[];
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

function getShortProductCode(itemId: string): string {
  const cleaned = itemId.replace(/^(flcitem-|flc-|frn-)/i, '').trim();
  if (!cleaned) return itemId.toUpperCase();
  return cleaned.length > 10 ? cleaned.slice(-8).toUpperCase() : cleaned.toUpperCase();
}

function formatReviewDateBn(isoDate: string): string {
  try {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const FreelancingProductDetailsPage: React.FC<FreelancingProductDetailsPageProps> = ({
  item,
  selectedPackageId,
  onSelectPackage,
  isFavorite,
  isTogglingFavorite,
  onToggleFavorite,
  onOrderNow,
  onBackToCatalog,
  reviews,
  authSession,
  userProfile,
  onShowToast,
  onNavigate,
}) => {
  const allImages = useMemo(
    () =>
      Array.from(
        new Set(
          [item.imageUrl, ...(item.galleryUrls || [])]
            .map((u) => (u || '').trim())
            .filter(Boolean)
        )
      ),
    [item.imageUrl, item.galleryUrls]
  );

  const [activeImageUrl, setActiveImageUrl] = useState<string>(allImages[0] || '');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [copiedDescription, setCopiedDescription] = useState(false);

  // Customer Review Submission State
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  useEffect(() => {
    setActiveImageUrl(allImages[0] || '');
    setCopiedDescription(false);
    setReviewRating(5);
    setReviewComment('');
  }, [item.itemId, allImages]);

  const enabledPackages = useMemo(
    () =>
      (item.packages || []).filter(
        (p) => p && p.enabled !== false && p.resellerPriceBdt > 0
      ),
    [item.packages]
  );

  const effectivePricing = useMemo(
    () => getEffectiveFreelancingItemPrices(item, selectedPackageId || undefined),
    [item, selectedPackageId]
  );

  const isUnavailable = item.availabilityStatus === 'unavailable';
  const shortCode = getShortProductCode(item.itemId);

  const deliveryTimeLabel = useMemo(() => {
    if (effectivePricing.selectedPackage?.durationLabel?.trim()) {
      return effectivePricing.selectedPackage.durationLabel.trim();
    }
    if (item.deliveryNote?.trim()) {
      return item.deliveryNote.trim();
    }
    if (item.categoryId === 'flc-cat-digital-products') {
      return '৫-৩০ মিনিট';
    }
    return 'দ্রুত ও নির্ধারিত সময়ের মধ্যে ডেলিভারি';
  }, [effectivePricing.selectedPackage, item.deliveryNote, item.categoryId]);

  const ratingStats = useMemo(() => {
    const total = reviews.length;
    const counts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    for (const r of reviews) {
      const clamped = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5)));
      counts[clamped] = (counts[clamped] || 0) + 1;
      sum += clamped;
    }
    const avg = total > 0 ? sum / total : 0;
    const avgLabel =
      total === 0 ? '0' : Number.isInteger(avg) ? String(avg) : avg.toFixed(1);
    return { total, counts, avg, avgLabel };
  }, [reviews]);

  const handleCopyDescription = async () => {
    const textToCopy = [
      item.name,
      '',
      item.description,
      item.fulfillmentInstructions ? `\nডেলিভারি প্রক্রিয়া:\n${item.fulfillmentInstructions}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedDescription(true);
      onShowToast('success', 'প্রোডাক্টের বিবরণ কপি করা হয়েছে!');
      setTimeout(() => setCopiedDescription(false), 2000);
    } catch {
      onShowToast('error', 'বিবরণ কপি করা যায়নি।');
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingReview) return;

    if (!authSession.isAuthenticated || authSession.isTemporaryDemoState || !authSession.uid) {
      onShowToast('info', 'রিভিউ জমা দিতে অনুগ্রহ করে আগে লগইন করুন।');
      onNavigate('/login');
      return;
    }

    const trimmed = reviewComment.trim();
    if (trimmed.length > 0 && trimmed.length < 5) {
      onShowToast('error', 'মন্তব্য লিখলে কমপক্ষে ৫ অক্ষরের বিস্তারিত লিখুন।');
      return;
    }

    const finalComment =
      trimmed.length >= 5
        ? trimmed
        : `${reviewRating} স্টার রেটিং দিয়েছেন (${item.name})।`;

    setIsSubmittingReview(true);
    try {
      await submitCustomerReview({
        rating: reviewRating,
        comment: finalComment,
        product: {
          id: item.itemId,
          name: item.name,
        } as ProductItem,
        authorName: userProfile?.name || authSession.displayName || 'ভেরিফাইড সদস্য',
        authorEmail: authSession.email || userProfile?.email || '',
      });
      setReviewComment('');
      setReviewRating(5);
      onShowToast('success', 'আপনার রিভিউ সফলভাবে জমা হয়েছে!');
    } catch (err) {
      onShowToast(
        'error',
        err instanceof Error ? err.message : 'রিভিউ জমা দিতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const displayedImage = activeImageUrl || allImages[0] || '';
  const hasValidMainImage = Boolean(displayedImage) && !brokenImages[displayedImage];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Return Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackToCatalog}
          className="min-h-[40px] inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#EA580C] px-3.5 py-1.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>ক্যাটালগে ফিরুন</span>
        </button>

        <span className="text-xs font-semibold text-slate-500">
          ফ্রিল্যান্সিং হাব / {item.categoryName}
        </span>
      </div>

      {/* CARD 1: HERO PRODUCT DETAILS (Matches IMG_20261114_154557) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_14px_rgba(15,23,42,0.04)] p-4 sm:p-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-7 items-start">
          {/* Left: Product Image Poster & Thumbnails */}
          <div className="md:col-span-5 space-y-3">
            <div className="aspect-square rounded-2xl border-2 border-amber-300/75 bg-slate-950 overflow-hidden shadow-xs relative">
              {hasValidMainImage ? (
                <img
                  src={displayedImage}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setBrokenImages((prev) => ({ ...prev, [displayedImage]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center p-6 text-center bg-gradient-to-br from-slate-900 to-slate-950 text-white text-sm font-bold">
                  {item.name}
                </div>
              )}

              {isUnavailable && (
                <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold shadow-xs">
                  স্টক আউট
                </span>
              )}
            </div>

            {allImages.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {allImages.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => setActiveImageUrl(url)}
                    className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                      displayedImage === url
                        ? 'border-[#F59E0B] ring-2 ring-amber-400/30'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`${item.name} ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Title, Price, Package Picker, Info Box & CTA Buttons */}
          <div className="md:col-span-7 space-y-4">
            <div className="space-y-2 border-b border-slate-100 pb-4">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug">
                {item.name}
              </h1>
              <div className="flex flex-wrap items-baseline gap-3 tabular-nums">
                <span className="text-2xl sm:text-3xl font-extrabold text-[#F59E0B]">
                  ৳{effectivePricing.resellerPriceBdt.toFixed(2)}
                </span>
                {effectivePricing.regularPriceBdt > effectivePricing.resellerPriceBdt && (
                  <span className="text-sm font-semibold text-slate-400 line-through">
                    ৳{effectivePricing.regularPriceBdt.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            {/* Package Options (if configured for this item) */}
            {enabledPackages.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  প্যাকেজ নির্বাচন করুন:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {enabledPackages.map((pkg) => {
                    const isSelected = selectedPackageId === pkg.packageId;
                    return (
                      <button
                        key={pkg.packageId}
                        type="button"
                        onClick={() => onSelectPackage(pkg.packageId)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-amber-50/70 border-[#F59E0B] ring-1 ring-[#F59E0B]'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {pkg.label}
                          </div>
                          {pkg.durationLabel && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {pkg.durationLabel}
                            </div>
                          )}
                        </div>
                        <div className="text-xs font-extrabold text-[#F59E0B] tabular-nums shrink-0">
                          {formatBdtPrice(pkg.resellerPriceBdt)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Metadata Box (Product Code, Stock, Category, Delivery Time) */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/40 p-3.5 sm:p-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">প্রোডাক্ট কোড:</span>
                <span className="font-mono font-bold text-slate-800">#{shortCode}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">স্টক:</span>
                <span
                  className={`font-bold ${
                    isUnavailable ? 'text-rose-600' : 'text-slate-800'
                  }`}
                >
                  {isUnavailable ? 'স্টক আউট' : 'স্টকে আছে (সক্রিয়)'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">ক্যাটাগরি:</span>
                <span className="font-semibold text-slate-800">{item.categoryName}</span>
              </div>

              <div className="mt-1 rounded-lg bg-emerald-50 border border-emerald-200/90 px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-800 font-bold">
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>ডেলিভারি সময়:</span>
                </span>
                <span className="text-right">{deliveryTimeLabel}</span>
              </div>
            </div>

            {/* Order Now & Favorite Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                disabled={isUnavailable}
                onClick={() => onOrderNow(item, selectedPackageId)}
                className="min-h-[48px] flex-1 px-6 py-3 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-extrabold shadow-xs transition-colors cursor-pointer text-center"
              >
                {isUnavailable ? 'বর্তমানে স্টক নেই' : 'অর্ডার করুন'}
              </button>

              <button
                type="button"
                disabled={isTogglingFavorite}
                onClick={() => onToggleFavorite(item)}
                className={`min-h-[48px] px-5 py-3 rounded-xl border text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
                  isFavorite
                    ? 'bg-rose-50 border-rose-300 text-rose-700'
                    : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${
                    isFavorite ? 'fill-rose-500 text-rose-500' : 'text-slate-400'
                  }`}
                />
                <span>{isFavorite ? 'ফেভারিট করা হয়েছে' : 'ফেভারিট'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* CARD 2: PRODUCT DESCRIPTION (Matches IMG_20261114_154557) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_14px_rgba(15,23,42,0.04)] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
            প্রোডাক্ট বিবরণ:
          </h2>
          <button
            type="button"
            onClick={handleCopyDescription}
            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedDescription ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>কপি হয়েছে</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>বিবরণ কপি করুন</span>
              </>
            )}
          </button>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">
          <p>{item.description}</p>
          {item.fulfillmentInstructions && (
            <div className="p-3.5 rounded-xl bg-emerald-50/75 border border-emerald-200/80 text-emerald-950 space-y-1">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
                <span>ডেলিভারি ও অ্যাক্টিভেশন প্রক্রিয়া:</span>
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                {item.fulfillmentInstructions}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* CARD 3: CUSTOMER REVIEWS & RATING (Matches IMG_20261114_154630) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_14px_rgba(15,23,42,0.04)] p-4 sm:p-6 space-y-5">
        <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
          গ্রাহক রিভিউ ও রেটিং:
        </h2>

        {/* Rating Breakdown Card */}
        <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 sm:p-5 space-y-4">
          <div className="text-center space-y-1">
            <div className="text-3xl sm:text-4xl font-black text-slate-900 tabular-nums">
              {ratingStats.avgLabel}
            </div>
            <div className="flex items-center justify-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  className={`w-4 h-4 ${
                    n <= Math.round(ratingStats.avg || (ratingStats.total === 0 ? 0 : 5))
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-300'
                  }`}
                />
              ))}
            </div>
            <div className="text-xs text-slate-500 font-medium tabular-nums">
              {ratingStats.total} টি রিভিউ
            </div>
          </div>

          <div className="space-y-1.5 max-w-2xl mx-auto">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = ratingStats.counts[star] || 0;
              const pct =
                ratingStats.total > 0
                  ? Math.round((count / ratingStats.total) * 100)
                  : 0;
              return (
                <div
                  key={star}
                  className="flex items-center gap-3 text-xs text-slate-600 tabular-nums"
                >
                  <span className="w-10 shrink-0 font-medium">{star} স্টার</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#F59E0B] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-6 text-right font-semibold text-slate-700 shrink-0">
                    {count}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Reviews List */}
        <div className="space-y-3">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
            রিভিউ সমূহ ({ratingStats.total})
          </h3>

          {reviews.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
              এই প্রোডাক্টে এখনো কোনো রিভিউ দেওয়া হয়নি। অর্ডার করার পর আপনার অভিজ্ঞতা শেয়ার করুন!
            </div>
          ) : (
            <div className="space-y-2.5">
              {reviews.map((rev) => (
                <div
                  key={rev.reviewId}
                  className="rounded-xl border border-slate-200/80 p-3.5 sm:p-4 space-y-2"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-extrabold text-slate-700 shrink-0 uppercase">
                      {(rev.authorName || 'U').trim().charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {rev.authorName}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`w-3.5 h-3.5 ${
                                n <= rev.rating
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {formatReviewDateBn(rev.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>
                  {rev.comment && (
                    <p className="text-xs text-slate-700 leading-relaxed pl-12 break-words">
                      {rev.comment}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Write a Review Form */}
        <form
          onSubmit={handleSubmitReview}
          className="rounded-xl border border-slate-200/90 p-4 sm:p-5 space-y-3.5 bg-slate-50/30"
        >
          <h3 className="text-sm font-extrabold text-slate-900">রিভিউ লিখুন</h3>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              আপনার রেটিং দিন:
            </label>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  aria-label={`${n} স্টার রেটিং`}
                  className="p-1 cursor-pointer transition-transform hover:scale-110"
                >
                  <Star
                    className={`w-6 h-6 ${
                      n <= reviewRating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              আপনার মূল্যবান মন্তব্য (ঐচ্ছিক):
            </label>
            <textarea
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="প্রোডাক্টটি কেমন লেগেছে? আপনার মতামত শেয়ার করুন..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#F59E0B] focus:ring-2 focus:ring-amber-500/15"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmittingReview}
            className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            {isSubmittingReview ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>সাবমিট হচ্ছে...</span>
              </>
            ) : (
              <span>রিভিউ সাবমিট করুন</span>
            )}
          </button>
        </form>
      </section>
    </div>
  );
};
