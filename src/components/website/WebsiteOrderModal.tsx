import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Loader2,
  Lock,
  LogIn,
  X,
} from 'lucide-react';
import type { AuthSessionState } from '../../types/commerce';
import type {
  WebsiteOrderRecord,
  WebsitePackageRecord,
} from '../../types/websiteManagement';
import {
  formatWebsitePriceBdt,
  generateWebsiteOrderIdempotencyKey,
  isValidWebsiteBdMobile,
  normalizeWebsiteMobileInput,
  submitWebsitePackageOrder,
} from '../../services/websiteManagementService';

const BUSINESS_CATEGORY_PRESETS = [
  'ফ্যাশন ও ক্লোথিং',
  'ইলেকট্রনিক্স ও গ্যাজেট',
  'গ্রোসারি ও সুপারশপ',
  'কসমেটিকস ও বিউটি',
  'জুতা ও লেদার',
  'বই ও স্টেশনারি',
  'অর্গানিক ফুড ও স্বাস্থ্যপণ্য',
  'ড্রপশিপিং ও রিসেলিং স্টোর',
  'অন্যান্য',
] as const;

interface WebsiteOrderModalProps {
  pkg: WebsitePackageRecord | null;
  authSession: AuthSessionState;
  onClose: () => void;
  onRequireLogin: (pkg: WebsitePackageRecord) => void;
  onGoogleQuickSignIn: () => Promise<void>;
  onOrderCreated: (order: WebsiteOrderRecord) => void;
  onGoToMyOrders: () => void;
}

export const WebsiteOrderModal: React.FC<WebsiteOrderModalProps> = ({
  pkg,
  authSession,
  onClose,
  onRequireLogin,
  onGoogleQuickSignIn,
  onOrderCreated,
  onGoToMyOrders,
}) => {
  const isSignedIn =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    Boolean(authSession.uid);

  const [step, setStep] = useState<'form' | 'summary' | 'success'>('form');
  const [customerName, setCustomerName] = useState(authSession.displayName || '');
  const [mobileNumber, setMobileNumber] = useState(authSession.mobileNumber || '');
  const [email, setEmail] = useState(authSession.email || '');
  const [businessName, setBusinessName] = useState('');
  const [businessCategoryPreset, setBusinessCategoryPreset] = useState<string>(
    BUSINESS_CATEGORY_PRESETS[0]
  );
  const [customBusinessCategory, setCustomBusinessCategory] = useState('');
  const [websiteDescription, setWebsiteDescription] = useState('');
  const [additionalRequirements, setAdditionalRequirements] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateWebsiteOrderIdempotencyKey(
      authSession.uid || 'guest',
      pkg?.packageId || 'pkg'
    )
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<WebsiteOrderRecord | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState(false);

  // Sync user defaults once auth session populates
  useEffect(() => {
    if (authSession.displayName && !customerName) {
      setCustomerName(authSession.displayName);
    }
    if (authSession.email && !email) {
      setEmail(authSession.email);
    }
    if (authSession.mobileNumber && !mobileNumber) {
      setMobileNumber(authSession.mobileNumber);
    }
  }, [
    authSession.displayName,
    authSession.email,
    authSession.mobileNumber,
    customerName,
    email,
    mobileNumber,
  ]);

  // Regenerate idempotency key cleanly when selected package or UID changes
  useEffect(() => {
    if (pkg && authSession.uid) {
      setIdempotencyKey(
        generateWebsiteOrderIdempotencyKey(authSession.uid, pkg.packageId)
      );
    }
  }, [pkg?.packageId, authSession.uid]);

  if (!pkg) return null;

  const resolvedBusinessCategory =
    businessCategoryPreset === 'অন্যান্য'
      ? customBusinessCategory.trim()
      : businessCategoryPreset;

  const isPackageOrderable =
    pkg.publicationStatus === 'published' && pkg.isEnabled;

  const handleReviewSummary = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setSubmitError(null);

    if (!isPackageOrderable) {
      setValidationError(
        'দুঃখিত, এই প্যাকেজটি বর্তমানে নিষ্ক্রিয় বা অপ্রকাশিত রয়েছে। তাই নতুন অর্ডার নেওয়া যাচ্ছে না।'
      );
      return;
    }

    if (customerName.trim().length < 2) {
      setValidationError(
        'অনুগ্রহ করে গ্রাহকের পূর্ণ নাম লিখুন (সর্বনিম্ন ২ অক্ষর)।'
      );
      return;
    }

    if (!isValidWebsiteBdMobile(mobileNumber)) {
      setValidationError(
        'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
      );
      return;
    }

    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setValidationError('ইমেইল ঠিকানা সঠিক ফরম্যাটে দিন অথবা খালি রাখুন।');
      return;
    }

    if (businessName.trim().length < 2) {
      setValidationError('আপনার ব্যবসার বা অনলাইন শপের নাম লিখুন।');
      return;
    }

    if (resolvedBusinessCategory.length < 2) {
      setValidationError('আপনার ব্যবসার ধরন বা ক্যাটাগরি উল্লেখ করুন।');
      return;
    }

    if (websiteDescription.trim().length < 3) {
      setValidationError(
        'আপনার ওয়েবসাইটের প্রয়োজনীয় বিবরণ লিখুন (যেমন: কী ধরনের পণ্য বিক্রি করবেন বা কীরকম ওয়েবসাইট চান)।'
      );
      return;
    }

    setStep('summary');
  };

  const handleConfirmOrder = async () => {
    if (isSubmitting) return;
    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const response = await submitWebsitePackageOrder({
        customerName: customerName.trim(),
        mobileNumber: normalizeWebsiteMobileInput(mobileNumber),
        email: email.trim(),
        businessName: businessName.trim(),
        businessType: resolvedBusinessCategory,
        websiteDescription: websiteDescription.trim(),
        packageId: pkg.packageId,
        expectedPriceBdt: pkg.priceBdt,
        notes: additionalRequirements.trim(),
        idempotencyKey,
      });

      if (!response.ok || !response.order) {
        setSubmitError(
          response.messageBn ||
            'অর্ডার সাবমিট করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
        );
        return;
      }

      setCreatedOrder(response.order);
      setStep('success');
      onOrderCreated(response.order);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'নেটওয়ার্ক ত্রুটির কারণে অর্ডার সাবমিট করা যায়নি।'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyOrderId = async () => {
    if (!createdOrder?.orderId) return;
    try {
      await navigator.clipboard.writeText(createdOrder.orderId);
      setCopiedOrderId(true);
      setTimeout(() => setCopiedOrderId(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleQuickGoogle = async () => {
    setIsGoogleLoading(true);
    setValidationError(null);
    try {
      await onGoogleQuickSignIn();
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Google লগইন সম্পন্ন করা যায়নি।'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="website-order-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl my-auto overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-[#FAF9F7]">
          <div>
            <h2
              id="website-order-modal-title"
              className="text-base sm:text-lg font-bold text-slate-900 font-display"
            >
              {step === 'form' && 'ই-কমার্স ওয়েবসাইট অর্ডার ফর্ম'}
              {step === 'summary' && 'অর্ডার সারাংশ যাচাই করুন (Order Summary)'}
              {step === 'success' && 'অর্ডার সফলভাবে গৃহীত হয়েছে'}
            </h2>
            <p className="text-xs text-slate-500">
              নির্বাচিত প্যাকেজ: <strong className="text-slate-800">{pkg.name}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-10 h-10 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto">
          {!isSignedIn ? (
            /* Auth Gate so orders are strictly tied to ownerUid and tracked securely */
            <div className="py-4 text-center space-y-5">
              <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 mx-auto flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-900 font-display">
                  অর্ডার সম্পন্ন করতে লগইন করুন
                </h3>
                <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
                  নিরাপদ অর্ডার ট্র্যাকিং ও কেবল আপনার নিজস্ব অর্ডারের লাইভ স্ট্যাটাস দেখার জন্য
                  লগইন করা প্রয়োজন।
                </p>
              </div>

              {validationError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                  {validationError}
                </div>
              )}

              <div className="space-y-2.5 max-w-xs mx-auto">
                <button
                  type="button"
                  onClick={handleQuickGoogle}
                  disabled={isGoogleLoading}
                  className="w-full min-h-[46px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isGoogleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>Google দিয়ে লগইন করুন</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRequireLogin(pkg)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold cursor-pointer"
                >
                  ইমেইল ও পাসওয়ার্ড দিয়ে লগইন
                </button>
              </div>
            </div>
          ) : step === 'form' ? (
            /* STEP 1: CUSTOMER & BUSINESS DETAILS FORM */
            <form onSubmit={handleReviewSummary} className="space-y-4">
              {validationError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-rose-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{validationError}</span>
                </div>
              )}

              {/* Read-Only Locked Selected Package & Admin Price Summary */}
              <div className="rounded-xl bg-[#FAF9F7] border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] font-medium text-slate-500 block">
                    Selected Package (নির্বাচিত প্যাকেজ)
                  </span>
                  <span className="text-sm font-bold text-slate-900">{pkg.name}</span>
                </div>
                <div className="sm:text-right">
                  <span className="text-[11px] font-medium text-slate-500 block">
                    Package Price (অ্যাডমিন নির্ধারিত মূল্য)
                  </span>
                  <span className="font-mono-price text-base font-bold text-blue-700 tabular-nums">
                    {formatWebsitePriceBdt(pkg.priceBdt)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Customer Name (গ্রাহকের নাম) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="আপনার পূর্ণ নাম"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Mobile Number (মোবাইল নম্বর) *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={20}
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono-price focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address (ইমেইল ঠিকানা — ঐচ্ছিক)
                </label>
                <input
                  type="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Business Name (ব্যবসার নাম) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="যেমন: স্বপ্নকুটিরের অনলাইন শপ"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Business Category (ব্যবসার ক্যাটাগরি) *
                  </label>
                  <select
                    value={businessCategoryPreset}
                    onChange={(e) => setBusinessCategoryPreset(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  >
                    {BUSINESS_CATEGORY_PRESETS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {businessCategoryPreset === 'অন্যান্য' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    কাস্টম ব্যবসার ক্যাটাগরি লিখুন *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={customBusinessCategory}
                    onChange={(e) => setCustomBusinessCategory(e.target.value)}
                    placeholder="যেমন: অর্গানিক মধু ও মসলা"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Website-এর প্রয়োজনীয় বিবরণ (Website Description) *
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={700}
                  value={websiteDescription}
                  onChange={(e) => setWebsiteDescription(e.target.value)}
                  placeholder="আপনার ওয়েবসাইটে কী কী পণ্য বা ক্যাটাগরি থাকবে এবং মূল প্রয়োজনীয়তা সংক্ষেপে লিখুন..."
                  className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Additional Requirements (অতিরিক্ত রিকোয়ারমেন্ট — ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={700}
                  value={additionalRequirements}
                  onChange={(e) => setAdditionalRequirements(e.target.value)}
                  placeholder="ডোমেইন নাম পছন্দ, ব্র্যান্ড কালার বা বিশেষ কোনো ফিচার রিকোয়ারমেন্ট থাকলে লিখুন..."
                  className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <span>অর্ডার সারাংশ দেখুন</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          ) : step === 'summary' ? (
            /* STEP 2: PRE-SUBMIT ORDER SUMMARY & CONFIRMATION */
            <div className="space-y-5">
              {submitError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-rose-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                <div className="p-4 bg-[#FAF9F7] flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs text-slate-500 block">Selected Package</span>
                    <span className="text-sm font-bold text-slate-900">{pkg.name}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-slate-500 block">Package Price</span>
                    <span className="font-mono-price text-lg font-bold text-blue-700 tabular-nums">
                      {formatWebsitePriceBdt(pkg.priceBdt)}
                    </span>
                  </div>
                </div>

                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                  <div>
                    <span className="text-slate-500 block text-xs">Customer Name</span>
                    <span className="font-semibold text-slate-900">{customerName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">Mobile Number</span>
                    <span className="font-mono-price font-semibold text-slate-900 tabular-nums">
                      {normalizeWebsiteMobileInput(mobileNumber)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">Business Name</span>
                    <span className="font-semibold text-slate-900">{businessName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">Business Category</span>
                    <span className="font-semibold text-slate-900">{resolvedBusinessCategory}</span>
                  </div>
                  {email.trim() && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block text-xs">Email Address</span>
                      <span className="font-medium text-slate-800">{email.trim()}</span>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <span className="text-slate-500 block text-xs">
                      Website-এর প্রয়োজনীয় বিবরণ
                    </span>
                    <span className="text-slate-800 whitespace-pre-line">
                      {websiteDescription.trim()}
                    </span>
                  </div>
                  {additionalRequirements.trim() && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 block text-xs">
                        Additional Requirements (অতিরিক্ত রিকোয়ারমেন্ট)
                      </span>
                      <span className="text-slate-700 whitespace-pre-line">
                        {additionalRequirements.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-blue-50/70 border border-blue-200 p-3.5 text-xs sm:text-sm text-blue-950 leading-relaxed">
                <strong>অর্ডার প্রক্রিয়া:</strong> এই ধাপে কোনো অনলাইন পেমেন্ট বা ওয়ালেট চার্জ প্রযোজ্য
                নয়। অর্ডার সাবমিট করলে ইউনিক অর্ডার আইডি তৈরি হবে এবং অ্যাডমিন অর্ডার যাচাই করে আপনার
                সঙ্গে সরাসরি যোগাযোগ করবেন।
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setStep('form')}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>তথ্য সম্পাদনা করুন</span>
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleConfirmOrder}
                  className="min-h-[46px] px-6 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>সাবমিট হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCheck className="w-4 h-4" />
                      <span>অর্ডার কনফার্ম করুন</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* STEP 3: ORDER CONFIRMED RECEIPT WITH UNIQUE ORDER ID */
            <div className="py-4 text-center space-y-5">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-700 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-xl font-bold text-slate-900 font-display">
                  আপনার অর্ডার সফলভাবে সাবমিট হয়েছে!
                </h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  অ্যাডমিন টিম আপনার অর্ডার যাচাই করে প্রদত্ত মোবাইল নম্বরে যোগাযোগ করবেন। আপনার
                  ইউনিক অর্ডার আইডি সংরক্ষণ করে রাখুন।
                </p>
              </div>

              {createdOrder && (
                <div className="rounded-xl bg-[#FAF9F7] border border-slate-200 p-4 text-left space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <span className="text-xs text-slate-500 block">ইউনিক অর্ডার আইডি</span>
                      <span className="font-mono-price text-base font-bold text-slate-900 tabular-nums">
                        {createdOrder.orderId}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyOrderId}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {copiedOrderId ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          <span>কপি হয়েছে</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>কপি করুন</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div>
                      <span className="text-slate-500 block text-xs">প্যাকেজ</span>
                      <span className="font-semibold text-slate-900">
                        {createdOrder.packageNameSnapshot}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-xs">নির্ধারিত মূল্য</span>
                      <span className="font-mono-price font-bold text-slate-900 tabular-nums">
                        {formatWebsitePriceBdt(createdOrder.packagePriceBdt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-xs">ব্যবসার নাম</span>
                      <span className="font-semibold text-slate-900">
                        {createdOrder.businessName}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-xs">বর্তমান স্ট্যাটাস</span>
                      <span className="inline-block font-semibold text-amber-800">
                        {createdOrder.status}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onGoToMyOrders}
                  className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  আমার অর্ডার স্ট্যাটাস দেখুন
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer whitespace-nowrap"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
