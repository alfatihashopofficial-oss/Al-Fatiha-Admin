import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Filter,
  Flag,
  HelpCircle,
  LogIn,
  MessageSquare,
  Package,
  ShieldCheck,
  Sparkles,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  OrderRecord,
  ProductItem,
  ReviewRecord,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  deleteOwnCustomerReview,
  reportCustomerReview,
  submitCustomerReview,
  subscribeToApprovedReviews,
  subscribeToUserOwnReviews,
  updateOwnCustomerReview,
} from '../../services/adminService';
import {
  SAMPLE_DEMO_REVIEWS,
  SampleDemoReview,
} from '../../services/sampleReviewsData';

interface ReviewsViewProps {
  onNavigate: (path: KnownRoutePath) => void;
  authSession: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  userOrders?: OrderRecord[];
  products?: ProductItem[];
}

type TabMode = 'genuine' | 'demo';
type SentimentFilter = 'all' | 'positive' | 'negative';
type DemoCategoryFilter = 'all' | 'product_quality' | 'delivery' | 'support' | 'packaging' | 'shopping_experience';

const ITEMS_PER_PAGE = 12;

export const ReviewsView: React.FC<ReviewsViewProps> = ({
  onNavigate,
  authSession,
  userProfile,
  userOrders = [],
  products = [],
}) => {
  // Navigation active tab: 'genuine' (Real Customer Reviews) or 'demo' (100 Sample Reviews)
  const [activeTab, setActiveTab] = useState<TabMode>('genuine');

  // Genuine Firestore reviews state
  const [genuineApprovedReviews, setGenuineApprovedReviews] = useState<ReviewRecord[]>([]);
  const [userOwnReviews, setUserOwnReviews] = useState<ReviewRecord[]>([]);
  const [isLoadingGenuine, setIsLoadingGenuine] = useState(true);

  // Filters for Genuine Reviews
  const [genuineSentiment, setGenuineSentiment] = useState<SentimentFilter>('all');
  const [genuineProductFilter, setGenuineProductFilter] = useState<string>('ALL');
  const [genuineCurrentPage, setGenuineCurrentPage] = useState(1);

  // Filters for Demo Reviews
  const [demoSentiment, setDemoSentiment] = useState<SentimentFilter>('all');
  const [demoCategory, setDemoCategory] = useState<DemoCategoryFilter>('all');
  const [demoCurrentPage, setDemoCurrentPage] = useState(1);

  // Review submission state (Only for eligible delivered orders)
  const [submitRating, setSubmitRating] = useState<number>(5);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [reviewComment, setReviewComment] = useState<string>('');
  const [allowDisplayName, setAllowDisplayName] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Report review state
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReasonText, setReportReasonText] = useState<string>('');
  const [isReporting, setIsReporting] = useState<boolean>(false);

  // Subscribe to real genuine approved reviews from Firestore
  useEffect(() => {
    setIsLoadingGenuine(true);
    const unsub = subscribeToApprovedReviews((list) => {
      setGenuineApprovedReviews(list);
      setIsLoadingGenuine(false);
    });
    return () => unsub();
  }, []);

  const isAuthenticated =
    Boolean(authSession?.isAuthenticated) &&
    !authSession?.isTemporaryDemoState &&
    Boolean(authSession?.uid);

  // Subscribe to current user's own reviews (including pending/approved)
  useEffect(() => {
    if (!isAuthenticated || !authSession?.uid) {
      setUserOwnReviews([]);
      return;
    }
    const unsub = subscribeToUserOwnReviews(authSession.uid, (list) => {
      setUserOwnReviews(list);
    });
    return () => unsub();
  }, [isAuthenticated, authSession?.uid]);

  // Delivered orders list for eligible customers
  const deliveredOrders = useMemo(
    () => userOrders.filter((o) => o.status === 'delivered'),
    [userOrders]
  );

  // Orders that haven't been reviewed yet (1 review per eligible order)
  const unreviewedDeliveredOrders = useMemo(() => {
    const reviewedOrderIds = new Set(
      userOwnReviews.map((r) => r.orderId).filter(Boolean)
    );
    return deliveredOrders.filter((o) => !reviewedOrderIds.has(o.orderId));
  }, [deliveredOrders, userOwnReviews]);

  // Genuine Statistics: Calculated strictly from real approved reviews only (DEMO NEVER AFFECTS STATS)
  const genuineStats = useMemo(() => {
    const totalCount = genuineApprovedReviews.length;
    if (totalCount === 0) {
      return {
        totalCount: 0,
        averageRating: null,
        starsBreakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
        positiveCount: 0,
        negativeCount: 0,
      };
    }

    let sum = 0;
    const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let positive = 0;
    let negative = 0;

    genuineApprovedReviews.forEach((r) => {
      const star = Math.max(1, Math.min(5, Math.round(r.rating || 5))) as 1 | 2 | 3 | 4 | 5;
      sum += star;
      breakdown[star] += 1;
      if (star >= 4) {
        positive += 1;
      } else {
        negative += 1;
      }
    });

    return {
      totalCount,
      averageRating: (sum / totalCount).toFixed(1),
      starsBreakdown: breakdown,
      positiveCount: positive,
      negativeCount: negative,
    };
  }, [genuineApprovedReviews]);

  // Filter genuine reviews
  const filteredGenuineReviews = useMemo(() => {
    return genuineApprovedReviews.filter((r) => {
      if (genuineSentiment === 'positive' && r.rating < 4) return false;
      if (genuineSentiment === 'negative' && r.rating >= 4) return false;
      if (genuineProductFilter !== 'ALL' && r.productId !== genuineProductFilter) return false;
      return true;
    });
  }, [genuineApprovedReviews, genuineSentiment, genuineProductFilter]);

  // Paginate genuine reviews
  const totalGenuinePages = Math.max(1, Math.ceil(filteredGenuineReviews.length / ITEMS_PER_PAGE));
  const paginatedGenuineReviews = useMemo(() => {
    const start = (genuineCurrentPage - 1) * ITEMS_PER_PAGE;
    return filteredGenuineReviews.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredGenuineReviews, genuineCurrentPage]);

  // Filter demo reviews (100 sample records)
  const filteredDemoReviews = useMemo(() => {
    return SAMPLE_DEMO_REVIEWS.filter((demo) => {
      if (demoSentiment === 'positive' && !demo.isPositive) return false;
      if (demoSentiment === 'negative' && demo.isPositive) return false;
      if (demoCategory !== 'all' && demo.category !== demoCategory) return false;
      return true;
    });
  }, [demoSentiment, demoCategory]);

  // Paginate demo reviews
  const totalDemoPages = Math.max(1, Math.ceil(filteredDemoReviews.length / ITEMS_PER_PAGE));
  const paginatedDemoReviews = useMemo(() => {
    const start = (demoCurrentPage - 1) * ITEMS_PER_PAGE;
    return filteredDemoReviews.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredDemoReviews, demoCurrentPage]);

  // Handle Review Submission
  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (!isAuthenticated || !authSession?.uid) {
      setStatusMessage({
        type: 'error',
        text: 'রিভিউ দিতে অনুগ্রহ করে আগে আপনার অ্যাকাউন্টে লগইন করুন।',
      });
      return;
    }

    if (!editingReviewId && !selectedOrderId) {
      setStatusMessage({
        type: 'error',
        text: 'অনুগ্রহ করে যে ডেলিভারিকৃত অর্ডারের জন্য রিভিউ দিতে চান তা নির্বাচন করুন।',
      });
      return;
    }

    if (!reviewComment.trim() || reviewComment.trim().length < 5) {
      setStatusMessage({
        type: 'error',
        text: 'অনুগ্রহ করে কমপক্ষে ৫ অক্ষরের বিস্তারিত রিভিউ লিখুন।',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingReviewId) {
        const targetOwn = userOwnReviews.find((r) => r.reviewId === editingReviewId);
        if (!targetOwn) {
          throw new Error('সম্পাদনা করার জন্য রিভিউটি খুঁজে পাওয়া যায়নি।');
        }
        await updateOwnCustomerReview({
          review: targetOwn,
          rating: submitRating,
          comment: reviewComment.trim(),
        });
        setStatusMessage({
          type: 'success',
          text: 'আপনার রিভিউটি সফলভাবে আপডেট করা হয়েছে!',
        });
        setEditingReviewId(null);
        setReviewComment('');
      } else {
        const linkedOrder = deliveredOrders.find((o) => o.orderId === selectedOrderId);
        if (!linkedOrder) {
          throw new Error('নির্বাচিত ডেলিভারিকৃত অর্ডারটি পাওয়া যায়নি।');
        }

        const authorDisplayName = allowDisplayName
          ? userProfile?.name || authSession.displayName || 'ভেরিফাইড ক্রেতা'
          : 'যাচাইকৃত ক্রেতা (Verified Customer)';

        await submitCustomerReview({
          rating: submitRating,
          comment: reviewComment.trim(),
          order: linkedOrder,
          product: null,
          userDeliveredOrders: deliveredOrders,
          authorName: authorDisplayName,
          authorEmail: authSession.email || '',
        });

        setStatusMessage({
          type: 'success',
          text: 'ধন্যবাদ! আপনার প্রকৃত রিভিউটি সফলভাবে জমা হয়েছে।',
        });
        setSelectedOrderId('');
        setReviewComment('');
        setSubmitRating(5);
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'রিভিউ জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle reporting a review
  const handleReportSubmit = async (review: ReviewRecord) => {
    if (!reportReasonText.trim()) return;
    setIsReporting(true);
    try {
      await reportCustomerReview({
        review,
        reason: reportReasonText.trim(),
      });
      setReportingReviewId(null);
      setReportReasonText('');
      setStatusMessage({
        type: 'success',
        text: 'রিভিউটি সফলভাবে রিপোর্ট করা হয়েছে। অ্যাডমিন টিম এটি পর্যালোচনা করবেন।',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'রিপোর্ট জমা দিতে ব্যর্থ হয়েছে।',
      });
    } finally {
      setIsReporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/60 pb-16">
      {/* Top Banner & Heading */}
      <section className="bg-gradient-to-b from-[#04281E] via-[#064E3B] to-[#04281E] text-white py-10 px-4 sm:px-6 shadow-md border-b border-amber-400/30">
        <div className="max-w-5xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-200 text-xs font-semibold">
            <ShieldCheck className="w-4 h-4 text-amber-300" />
            <span>ভেরিফাইড কাস্টমার এক্সপেরিয়েন্স & অ্যাডমিন মডারেশন</span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-[#FFFBEB]">
            Al Fatiha Dropshipping Platform – Customer Reviews
          </h1>
          <p className="text-xs sm:text-sm text-amber-100/90 max-w-2xl leading-relaxed">
            আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের সম্মানিত গ্রাহক ও রিসেলারদের প্রকৃত অভিজ্ঞতা। শুধুমাত্র সফলভাবে ডেলিভারিকৃত অর্ডারের বিপরীতে যাচাইকৃত রিভিউ প্রদর্শিত হয়।
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-3 text-[11px] text-amber-200/90">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              <span>১০০% বাস্তব ক্রয়াদেশ ভেরিফিকেশন</span>
            </span>
            <span>·</span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
              <span>প্রতি অর্ডারে সর্বোচ্চ ১টি রিভিউ</span>
            </span>
            <span>·</span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-orange-300" />
              <span>স্বচ্ছ ও নিরাপদ কেনাকাটার নিশ্চয়তা</span>
            </span>
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Live Genuine Statistics Card (EXCLUSIVELY CALCULATED FROM REAL FIRESTORE REVIEWS) */}
        <section
          aria-labelledby="genuine-stats-heading"
          className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
        >
          <div className="p-5 sm:p-6 bg-gradient-to-r from-amber-50/70 via-white to-emerald-50/50 border-b border-slate-200">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              {/* Average Rating Box */}
              <div className="flex items-center gap-5">
                <div className="w-20 h-20 rounded-2xl bg-[#FFFBEB] border-2 border-amber-300 flex flex-col items-center justify-center shrink-0 shadow-xs">
                  <span className="font-mono-price text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                    {genuineStats.averageRating || '—'}
                  </span>
                  <div className="flex items-center gap-0.5 mt-1 text-amber-500">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3 h-3 ${
                          genuineStats.averageRating && i < Math.round(Number(genuineStats.averageRating))
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-slate-300'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] text-amber-900 font-bold mt-0.5">
                    {genuineStats.averageRating ? `${genuineStats.averageRating} / 5.0` : 'রেটিং নেই'}
                  </span>
                </div>

                <div className="space-y-1">
                  <h2 id="genuine-stats-heading" className="text-base sm:text-lg font-bold text-slate-900">
                    প্রকৃত অনুমোদিত গ্রাহক রেটিং
                  </h2>
                  <p className="text-xs text-slate-600">
                    মোট যাচাইকৃত রিভিউ:{' '}
                    <strong className="text-slate-900 font-bold">
                      {genuineStats.totalCount}টি
                    </strong>
                    {genuineStats.totalCount === 0 && (
                      <span className="text-slate-500 ml-1.5">(এখনো কোনো অনুমোদিত রিভিউ নেই)</span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 inline shrink-0" />
                    <span>
                      ডেমো বা নমুনা রিভিউ কোনোভাবেই এই রেটিং বা পরিসংখ্যানে অন্তর্ভুক্ত নয়।
                    </span>
                  </p>
                </div>
              </div>

              {/* Star Rating Breakdown Bar */}
              <div className="w-full md:w-64 space-y-1.5 text-xs">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const count = genuineStats.starsBreakdown[star];
                  const percentage =
                    genuineStats.totalCount > 0
                      ? Math.round((count / genuineStats.totalCount) * 100)
                      : 0;

                  return (
                    <div key={star} className="flex items-center gap-2">
                      <span className="w-8 text-[11px] font-semibold text-slate-600 flex items-center gap-0.5">
                        {star} <Star className="w-3 h-3 text-amber-400 fill-amber-400 inline" />
                      </span>
                      <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden border border-slate-200">
                        <div
                          className="h-full bg-amber-400 rounded-full transition-all duration-300"
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                      <span className="w-10 text-[10px] text-right font-mono text-slate-500">
                        {count}টি
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Quick Metrics Footer */}
          <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">পজিটিভ রিভিউ (৪-৫★)</span>
              <span className="font-bold text-emerald-800 text-sm">{genuineStats.positiveCount}টি</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">নেগেটিভ / কনস্ট্রাক্টিভ (১-৩★)</span>
              <span className="font-bold text-rose-700 text-sm">{genuineStats.negativeCount}টি</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">ভেরিফিকেশন মেথড</span>
              <span className="font-bold text-slate-800 text-xs">Delivered Order Match</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">মডারেশন পলিসি</span>
              <span className="font-bold text-slate-800 text-xs">অ্যাডমিন কর্তৃক যাচাইকৃত</span>
            </div>
          </div>
        </section>

        {/* Customer Review Submission Section (Strictly restricted to delivered orders) */}
        <section
          aria-labelledby="submit-review-heading"
          className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
            <div>
              <h2 id="submit-review-heading" className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#064E3B]" />
                <span>
                  {editingReviewId
                    ? 'আপনার রিভিউ সম্পাদনা করুন (Edit Review)'
                    : 'আপনার অর্ডারের অভিজ্ঞতা শেয়ার করুন (Write a Review)'}
                </span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                শুধুমাত্র সফলভাবে ডেলিভারিকৃত (Delivered) অর্ডারের বিপরীতে প্রকৃত রিভিউ প্রদান করা যাবে। প্রতি অর্ডারে ১টি রিভিউ।
              </p>
            </div>

            {editingReviewId && (
              <button
                type="button"
                onClick={() => {
                  setEditingReviewId(null);
                  setReviewComment('');
                  setSubmitRating(5);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                বাতিল করুন
              </button>
            )}
          </div>

          {statusMessage && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : statusMessage.type === 'info'
                    ? 'bg-blue-50 border-blue-200 text-blue-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {statusMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!isAuthenticated ? (
            /* Logged-out state */
            <div className="p-6 rounded-xl bg-[#FFFBEB] border border-amber-200 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
                <LogIn className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                রিভিউ দিতে আপনার অ্যাকাউন্টে লগইন করুন
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে ফেক রিভিউ প্রতিরোধে শুধুমাত্র যাচাইকৃত অর্ডারের অধিকারীদের রিভিউ দেওয়ার সুযোগ রাখা হয়েছে।
              </p>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-emerald-950 text-white text-xs font-bold transition-colors inline-flex items-center gap-2 shadow-xs"
              >
                <LogIn className="w-4 h-4" />
                <span>লগইন / রেজিস্ট্রেশন করুন</span>
              </button>
            </div>
          ) : deliveredOrders.length === 0 ? (
            /* Logged-in but has no delivered orders */
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-xs space-y-2">
              <div className="flex items-start gap-2.5">
                <Package className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-slate-900 text-sm font-bold">
                    আপনার অ্যাকাউন্টে এখনো কোনো ডেলিভারিকৃত অর্ডার নেই
                  </strong>
                  <p className="text-slate-600 text-xs mt-1 leading-relaxed">
                    সততা ও স্বচ্ছতার জন্য শুধুমাত্র যেসকল অর্ডারের ডেলিভারি সফলভাবে সম্পন্ন হয়েছে (Delivered Status), সেই অর্ডারের বিপরীতেই গ্রাহক বা রিসেলার রিভিউ দিতে পারেন। আপনার কোনো অর্ডার ডেলিভারি সম্পন্ন হলে এখানে স্বয়ংক্রিয়ভাবে রিভিউ ফরম উন্মুক্ত হবে।
                  </p>
                </div>
              </div>
              <div className="pt-1 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('/products')}
                  className="px-3.5 py-1.5 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-emerald-950 transition-colors"
                >
                  পণ্য ব্রাউজ করুন
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/active-orders')}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-white transition-colors"
                >
                  অ্যাক্টিভ অর্ডার দেখুন
                </button>
              </div>
            </div>
          ) : (
            /* Logged in and has delivered orders: Form */
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Order Selector */}
                {!editingReviewId && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      ডেলিভারিকৃত অর্ডার নির্বাচন করুন <span className="text-rose-600">*</span>
                    </label>
                    {unreviewedDeliveredOrders.length > 0 ? (
                      <select
                        required
                        value={selectedOrderId}
                        onChange={(e) => setSelectedOrderId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white text-slate-800 focus:outline-emerald-700"
                      >
                        <option value="">-- ডেলিভারিকৃত অর্ডার বাছাই করুন --</option>
                        {unreviewedDeliveredOrders.map((o) => (
                          <option key={o.orderId} value={o.orderId}>
                            #{o.orderId} · {o.productNameSnapshot} (ক্যাশ: ৳{o.customerPayableTotalBdt})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                        আপনার সকল ডেলিভারিকৃত অর্ডারে ইতিমধ্যে রিভিউ জমা দেওয়া হয়েছে। আপনি চাইলে নিচে আপনার পূর্বের রিভিউ সম্পাদনা (Edit) করতে পারেন।
                      </div>
                    )}
                  </div>
                )}

                {/* Rating Stars Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    আপনার স্টার রেটিং <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex items-center gap-1.5 pt-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setSubmitRating(star)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1 transition-colors ${
                          submitRating === star
                            ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-amber-400'
                        }`}
                      >
                        <span>{star}</span>
                        <Star
                          className={`w-3.5 h-3.5 ${
                            submitRating >= star
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-slate-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Review Comment Textarea */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  আপনার অভিজ্ঞতা ও মতামত লিখুন <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="পণ্যের কোয়ালিটি, ফেব্রিক্স, প্যাকেজিং, ডেলিভারি গতি ও কাস্টমার সার্ভিস সম্পর্কে আপনার সঠিক অভিজ্ঞতা লিখুন..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-700/20 focus:border-[#064E3B] outline-hidden"
                />
              </div>

              {/* Display Name Permission Checkbox */}
              <div className="flex items-center justify-between gap-4 flex-wrap pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDisplayName}
                    onChange={(e) => setAllowDisplayName(e.target.checked)}
                    className="rounded text-emerald-800 focus:ring-emerald-700"
                  />
                  <span>
                    আমার নাম ({userProfile?.name || authSession.displayName || 'নাম'}) রিভিউতে প্রদর্শন করুন
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={isSubmitting || (!editingReviewId && unreviewedDeliveredOrders.length === 0)}
                  className="px-6 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-950 text-white text-xs font-bold shadow-xs transition-colors disabled:opacity-50 inline-flex items-center gap-2"
                >
                  {isSubmitting ? (
                    <span>সংরক্ষণ হচ্ছে...</span>
                  ) : editingReviewId ? (
                    <span>রিভিউ আপডেট করুন</span>
                  ) : (
                    <span>রিভিউ প্রকাশ করুন</span>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* User's Own Submitted Reviews Section */}
          {isAuthenticated && userOwnReviews.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <span className="text-xs font-bold text-slate-900 block">
                আপনার দেওয়া রিভিউসমূহ ({userOwnReviews.length}টি)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {userOwnReviews.map((own) => (
                  <div
                    key={own.reviewId}
                    className="p-3 rounded-xl border border-amber-200/80 bg-[#FFFBEB]/60 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 text-amber-500">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star
                            key={idx}
                            className={`w-3 h-3 ${
                              idx < own.rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {new Date(own.createdAt).toLocaleDateString('bn-BD')}
                      </span>
                    </div>

                    <p className="text-slate-800 line-clamp-2">{own.comment}</p>

                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                      <span className="text-slate-500 truncate">
                        অর্ডার: #{own.orderId || own.productName}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReviewId(own.reviewId);
                            setSubmitRating(own.rating);
                            setReviewComment(own.comment);
                            setSelectedOrderId(own.orderId || '');
                          }}
                          className="inline-flex items-center gap-1 text-emerald-800 hover:underline font-semibold"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>এডিট</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteOwnCustomerReview(own.reviewId);
                              setStatusMessage({
                                type: 'success',
                                text: 'আপনার রিভিউটি মুছে ফেলা হয়েছে।',
                              });
                            } catch (err) {
                              setStatusMessage({
                                type: 'error',
                                text: err instanceof Error ? err.message : 'রিভিউ মুছতে সমস্যা হয়েছে।',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 text-rose-700 hover:underline font-semibold"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>মুছুন</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Tab & Review Explorer: Genuine Customer Reviews vs 100 Demo Reviews */}
        <section aria-labelledby="reviews-explorer-heading" className="space-y-5">
          {/* Main Tab Navigation */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('genuine');
                  setGenuineCurrentPage(1);
                }}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center gap-2 ${
                  activeTab === 'genuine'
                    ? 'bg-[#064E3B] text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                <span>প্রকৃত গ্রাহক রিভিউ ({genuineApprovedReviews.length}টি)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('demo');
                  setDemoCurrentPage(1);
                }}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center gap-2 ${
                  activeTab === 'demo'
                    ? 'bg-[#064E3B] text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>নমুনা ডেমো রিভিউ (১০০টি)</span>
              </button>
            </div>

            <span className="text-xs text-slate-500 font-medium">
              {activeTab === 'genuine'
                ? `প্রদর্শিত হচ্ছে: ${filteredGenuineReviews.length}টি প্রকৃত রিভিউ`
                : `প্রদর্শিত হচ্ছে: ${filteredDemoReviews.length}টি ডেমো রিভিউ`}
            </span>
          </div>

          {/* TAB 1: GENUINE REVIEWS */}
          {activeTab === 'genuine' && (
            <div className="space-y-4">
              {/* Genuine Filter Toolbar */}
              <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-2xs">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-slate-600 mr-1 flex items-center gap-1">
                    <Filter className="w-3.5 h-3.5" />
                    <span>ফিল্টার:</span>
                  </span>
                  {(
                    [
                      ['all', 'সকল রিভিউ'],
                      ['positive', 'পজিটিভ (৪-৫★)'],
                      ['negative', 'নেগেটিভ (১-৩★)'],
                    ] as const
                  ).map(([filterVal, label]) => (
                    <button
                      key={filterVal}
                      type="button"
                      onClick={() => {
                        setGenuineSentiment(filterVal);
                        setGenuineCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                        genuineSentiment === filterVal
                          ? 'bg-[#064E3B] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="w-full sm:w-60">
                  <select
                    value={genuineProductFilter}
                    onChange={(e) => {
                      setGenuineProductFilter(e.target.value);
                      setGenuineCurrentPage(1);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-800"
                  >
                    <option value="ALL">সকল পণ্য ({genuineApprovedReviews.length})</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Genuine Reviews List */}
              {isLoadingGenuine ? (
                <div className="p-12 text-center text-xs text-slate-500 bg-white rounded-2xl border border-slate-200">
                  অনুমোদিত রিভিউ লোড হচ্ছে...
                </div>
              ) : filteredGenuineReviews.length === 0 ? (
                <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 space-y-2">
                  <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <MessageSquare className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800">কোনো প্রকৃত রিভিউ পাওয়া যায়নি</h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    বর্তমান ফিল্টারে কোনো অনুমোদিত কাস্টমার রিভিউ নেই। আপনি যদি অর্ডার পেয়ে থাকেন তবে উপরে আপনার রিভিউ জমা দিন!
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {paginatedGenuineReviews.map((rev) => {
                    const isOwn = isAuthenticated && rev.authorUid === authSession?.uid;
                    return (
                      <div
                        key={rev.reviewId}
                        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between space-y-3"
                      >
                        <div className="space-y-2">
                          {/* Header: Star Rating & Verified Purchase badge */}
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <div className="flex items-center gap-0.5 text-amber-500">
                                {Array.from({ length: 5 }).map((_, i) => (
                                  <Star
                                    key={i}
                                    className={`w-3.5 h-3.5 ${
                                      i < rev.rating
                                        ? 'fill-amber-400 text-amber-500'
                                        : 'text-slate-200'
                                    }`}
                                  />
                                ))}
                              </div>
                              <span className="font-mono-price text-xs font-bold text-slate-800">
                                {rev.rating}.0
                              </span>
                            </div>

                            {rev.isVerifiedPurchase && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                <span>Verified Purchase</span>
                              </span>
                            )}
                          </div>

                          {/* Review Comment Text */}
                          <p className="text-xs text-slate-800 leading-relaxed font-normal">
                            {rev.comment}
                          </p>
                        </div>

                        {/* Footer: Author Name, Order/Product Reference & Date */}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">
                          <div className="space-y-0.5">
                            <span className="block font-bold text-slate-800">
                              {rev.authorName || 'যাচাইকৃত ক্রেতা'}
                            </span>
                            {rev.productName && (
                              <span className="block text-slate-600 truncate max-w-[200px]">
                                পণ্য: {rev.productName}
                              </span>
                            )}
                            {rev.orderId && (
                              <span className="block text-[10px] font-mono text-slate-400">
                                অর্ডার: #{rev.orderId}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            <span className="text-[10px] text-slate-400 font-mono">
                              {new Date(rev.createdAt).toLocaleDateString('bn-BD')}
                            </span>
                            {isOwn ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingReviewId(rev.reviewId);
                                    setSubmitRating(rev.rating);
                                    setReviewComment(rev.comment);
                                    window.scrollTo({ top: 300, behavior: 'smooth' });
                                  }}
                                  className="text-emerald-800 hover:underline font-semibold"
                                >
                                  সম্পাদনা
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await deleteOwnCustomerReview(rev.reviewId);
                                    } catch (err) {
                                      setStatusMessage({
                                        type: 'error',
                                        text: err instanceof Error ? err.message : 'ত্রুটি',
                                      });
                                    }
                                  }}
                                  className="text-rose-700 hover:underline font-semibold"
                                >
                                  মুছুন
                                </button>
                              </div>
                            ) : (
                              isAuthenticated && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReportingReviewId(rev.reviewId);
                                    setReportReasonText('');
                                  }}
                                  className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-rose-700"
                                >
                                  <Flag className="w-2.5 h-2.5" />
                                  <span>রিপোর্ট</span>
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        {/* Inline Report Input Modal */}
                        {reportingReviewId === rev.reviewId && (
                          <div className="mt-2 p-3 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2">
                            <label className="block text-[11px] font-bold text-rose-950">
                              রিপোর্ট করার কারণ লিখুন:
                            </label>
                            <input
                              type="text"
                              value={reportReasonText}
                              onChange={(e) => setReportReasonText(e.target.value)}
                              placeholder="যেমন: স্প্যাম, অশ্লীল ভাষা বা অপ্রাসঙ্গিক..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 text-xs bg-white"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setReportingReviewId(null)}
                                className="px-2.5 py-1 rounded text-xs text-slate-600 hover:bg-slate-200"
                              >
                                বাতিল
                              </button>
                              <button
                                type="button"
                                disabled={isReporting}
                                onClick={() => handleReportSubmit(rev)}
                                className="px-3 py-1 rounded bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold"
                              >
                                {isReporting ? 'পাঠানো হচ্ছে...' : 'রিপোর্ট পাঠান'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination Controls for Genuine Reviews */}
              {totalGenuinePages > 1 && (
                <div className="flex items-center justify-between gap-2 pt-4 border-t border-slate-200 text-xs">
                  <button
                    type="button"
                    disabled={genuineCurrentPage <= 1}
                    onClick={() => setGenuineCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>পূর্ববর্তী</span>
                  </button>

                  <span className="font-mono text-slate-600 font-semibold">
                    পৃষ্ঠা {genuineCurrentPage} / {totalGenuinePages}
                  </span>

                  <button
                    type="button"
                    disabled={genuineCurrentPage >= totalGenuinePages}
                    onClick={() => setGenuineCurrentPage((p) => Math.min(totalGenuinePages, p + 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold inline-flex items-center gap-1"
                  >
                    <span>পরবর্তী</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: 100 SAMPLE DEMO REVIEWS (STRICTLY LABELED AND SEPARATED) */}
          {activeTab === 'demo' && (
            <div className="space-y-4">
              {/* Explicit Mandatory Labeling Notice */}
              <div className="p-4 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-xs space-y-1 shadow-2xs">
                <div className="flex items-center gap-2 font-bold text-sm text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>ডেমো রিভিউ কালেকশন (১০০টি নমুনা রিভিউ)</span>
                </div>
                <p className="leading-relaxed">
                  এই বিভাগে প্রদর্শিত সকল ১০০টি রিভিউ নমুনা/টেস্টিং ডেটা হিসেবে সংরক্ষিত। প্রতিটি রিভিউতে স্পষ্টভাবে{' '}
                  <strong className="text-amber-900 underline">"ডেমো রিভিউ – প্রকৃত ক্রেতার রিভিউ নয়"</strong>{' '}
                  লেবেল যুক্ত রয়েছে। এই ডেমো রিভিউগুলো লাইভ গড় রেটিং বা প্রকৃত কাস্টমার পরিসংখ্যানে কোনো প্রভাব ফেলে না।
                </p>
              </div>

              {/* Demo Filter Toolbar */}
              <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-3 text-xs shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Sentiment Filter: All vs Positive (97) vs Negative (3) */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-slate-600 mr-1">ধরন:</span>
                    {(
                      [
                        ['all', 'সকল ডেমো (১০০টি)'],
                        ['positive', 'পজিটিভ ডেমো (৯৭টি · ৪-৫★)'],
                        ['negative', 'নেগেটিভ/পরামর্শমূলক (৩টি · ১-৩★)'],
                      ] as const
                    ).map(([filterVal, label]) => (
                      <button
                        key={filterVal}
                        type="button"
                        onClick={() => {
                          setDemoSentiment(filterVal);
                          setDemoCurrentPage(1);
                        }}
                        className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                          demoSentiment === filterVal
                            ? 'bg-[#064E3B] text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <span className="text-slate-500 font-mono">
                    ফলাফল: {filteredDemoReviews.length}টি
                  </span>
                </div>

                {/* Category Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px]">
                  <span className="font-semibold text-slate-600 mr-1 shrink-0">ক্যাটাগরি:</span>
                  {(
                    [
                      ['all', 'সকল বিষয়'],
                      ['product_quality', 'পণ্যের মান'],
                      ['delivery', 'ডেলিভারি অভিজ্ঞতা'],
                      ['support', 'কাস্টমার সাপোর্ট'],
                      ['packaging', 'প্যাকেজিং'],
                      ['shopping_experience', 'কেনাকাটার অভিজ্ঞতা'],
                    ] as const
                  ).map(([catVal, label]) => (
                    <button
                      key={catVal}
                      type="button"
                      onClick={() => {
                        setDemoCategory(catVal);
                        setDemoCurrentPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-full whitespace-nowrap font-medium transition-colors border ${
                        demoCategory === catVal
                          ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Demo Reviews Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {paginatedDemoReviews.map((demo) => (
                  <div
                    key={demo.id}
                    className="bg-white rounded-2xl border-2 border-amber-200/90 p-4 sm:p-5 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between space-y-3 relative overflow-hidden"
                  >
                    {/* Top Prominent Demo Badge */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {/* MANDATORY PROMPT REQUIREMENT: Explicitly and clearly label every sample review with: "ডেমো রিভিউ – প্রকৃত ক্রেতার রিভিউ নয়" */}
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold tracking-tight">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>ডেমো রিভিউ – প্রকৃত ক্রেতার রিভিউ নয়</span>
                        </span>

                        <span className="text-[10px] font-mono text-slate-400">
                          {demo.id}
                        </span>
                      </div>

                      {/* Stars & Category */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1.5">
                          <div className="flex items-center gap-0.5 text-amber-500">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <Star
                                key={i}
                                className={`w-3.5 h-3.5 ${
                                  i < demo.rating
                                    ? 'fill-amber-400 text-amber-500'
                                    : 'text-slate-200'
                                }`}
                              />
                            ))}
                          </div>
                          <span className="font-mono-price text-xs font-bold text-slate-800">
                            {demo.rating}.0
                          </span>
                        </div>

                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium">
                          {demo.category === 'product_quality'
                            ? 'পণ্যের মান'
                            : demo.category === 'delivery'
                              ? 'ডেলিভারি'
                              : demo.category === 'support'
                                ? 'সাপোর্ট'
                                : demo.category === 'packaging'
                                  ? 'প্যাকেজিং'
                                  : 'কেনাকাটা'}
                        </span>
                      </div>

                      {/* Review Comment */}
                      <p className="text-xs text-slate-800 leading-relaxed font-normal pt-1">
                        {demo.commentBn}
                      </p>
                    </div>

                    {/* Footer */}
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {demo.reviewerLabelBn}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {demo.dateStr}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination Controls for Demo Reviews */}
              {totalDemoPages > 1 && (
                <div className="flex items-center justify-between gap-2 pt-4 border-t border-slate-200 text-xs">
                  <button
                    type="button"
                    disabled={demoCurrentPage <= 1}
                    onClick={() => {
                      setDemoCurrentPage((p) => Math.max(1, p - 1));
                      window.scrollTo({ top: 600, behavior: 'smooth' });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>পূর্ববর্তী</span>
                  </button>

                  <span className="font-mono text-slate-600 font-semibold">
                    পৃষ্ঠা {demoCurrentPage} / {totalDemoPages}
                  </span>

                  <button
                    type="button"
                    disabled={demoCurrentPage >= totalDemoPages}
                    onClick={() => {
                      setDemoCurrentPage((p) => Math.min(totalDemoPages, p + 1));
                      window.scrollTo({ top: 600, behavior: 'smooth' });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold inline-flex items-center gap-1"
                  >
                    <span>পরবর্তী</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
