import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import type { WebsitePackageRecord } from '../../types/websiteManagement';
import { formatWebsitePriceBdt } from '../../services/websiteManagementService';
import { WebsitePackagePreviewImage } from './WebsitePackagePreviewImage';

interface WebsitePackageDetailsViewProps {
  pkg: WebsitePackageRecord | null;
  isLoading: boolean;
  onBack: () => void;
  onStartOrder: (pkg: WebsitePackageRecord) => void;
}

export const WebsitePackageDetailsView: React.FC<WebsitePackageDetailsViewProps> = ({
  pkg,
  isLoading,
  onBack,
  onStartOrder,
}) => {
  const galleryImages = useMemo(() => {
    if (!pkg) return [];
    const list: string[] = [];
    if (pkg.thumbnailImage && pkg.thumbnailImage.trim()) {
      list.push(pkg.thumbnailImage.trim());
    }
    pkg.previewImages.forEach((img) => {
      const clean = String(img || '').trim();
      if (clean && !list.includes(clean)) {
        list.push(clean);
      }
    });
    return list;
  }, [pkg]);

  const [selectedIndex, setSelectedIndex] = useState(0);

  if (isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="h-5 w-44 bg-slate-200 rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 aspect-video bg-slate-200 rounded-2xl" />
          <div className="lg:col-span-5 space-y-4">
            <div className="h-8 w-3/4 bg-slate-200 rounded" />
            <div className="h-10 w-1/3 bg-slate-200 rounded" />
            <div className="h-24 w-full bg-slate-100 rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!pkg) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900 font-display">
          ওয়েবসাইট প্যাকেজটি পাওয়া যায়নি
        </h1>
        <p className="text-sm text-slate-600">
          প্যাকেজটি বর্তমানে অপ্রকাশিত বা বন্ধ থাকতে পারে। অনুগ্রহ করে চলমান প্যাকেজ তালিকা দেখুন।
        </p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          সকল প্যাকেজ দেখুন
        </button>
      </div>
    );
  }

  const isOrderable = pkg.publicationStatus === 'published' && pkg.isEnabled;
  const activeImage = galleryImages[selectedIndex] || galleryImages[0] || '';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        সকল ওয়েবসাইট প্যাকেজে ফিরে যান
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column: Preview Gallery */}
        <div className="lg:col-span-7 space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
            <WebsitePackagePreviewImage
              src={activeImage}
              alt={`${pkg.name} প্রিভিউ ছবি`}
              packageName={pkg.name}
            />
          </div>

          {galleryImages.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
              {galleryImages.map((imgUrl, idx) => (
                <button
                  key={`${imgUrl}-${idx}`}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={`rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                    idx === selectedIndex
                      ? 'border-blue-700 ring-2 ring-blue-700/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <WebsitePackagePreviewImage
                    src={imgUrl}
                    alt={`${pkg.name} থাম্বনেইল ${idx + 1}`}
                    packageName={pkg.name}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Package Info, Price & Order Action */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            {pkg.category && (
              <span className="text-xs font-semibold text-blue-700 block">
                {pkg.category}
              </span>
            )}
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display tracking-tight">
              {pkg.name}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {pkg.shortDescription}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF9F7] border border-slate-200 flex items-center justify-between gap-4">
            <div>
              <span className="text-xs text-slate-500 block">প্যাকেজ মূল্য (অ্যাডমিন নির্ধারিত)</span>
              <span className="font-mono-price text-2xl sm:text-3xl font-bold text-slate-900">
                {formatWebsitePriceBdt(pkg.priceBdt)}
              </span>
            </div>
            {pkg.deliveryEstimateText && (
              <div className="text-right">
                <span className="text-xs text-slate-500 block">প্রস্তুত সময়</span>
                <span className="text-xs sm:text-sm font-semibold text-slate-800 inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-blue-700" />
                  {pkg.deliveryEstimateText}
                </span>
              </div>
            )}
          </div>

          {!isOrderable && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs sm:text-sm text-amber-900">
              এই প্যাকেজটি বর্তমানে নিষ্ক্রিয় বা অপ্রকাশিত রয়েছে। তাই এই মুহূর্তে নতুন অর্ডার নেওয়া হচ্ছে না।
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={!isOrderable}
              onClick={() => onStartOrder(pkg)}
              className="w-full min-h-[48px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>অর্ডার করুন</span>
            </button>

            {pkg.demoUrl && (
              <a
                href={pkg.demoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <ExternalLink className="w-4 h-4 text-slate-600" />
                <span>লাইভ ডেমো প্রিভিউ</span>
              </a>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              অর্ডার সাবমিটের সময় কোনো অগ্রিম অনলাইন পেমেন্ট প্রয়োজন নেই। অ্যাডমিন আপনার অর্ডার
              যাচাই করে সরাসরি যোগাযোগ করবেন।
            </span>
          </div>
        </div>
      </div>

      {/* Full Description & Complete Features Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-3">
          <h2 className="text-lg font-bold text-slate-900 font-display">
            বিস্তারিত বিবরণ
          </h2>
          <p className="text-sm sm:text-base text-slate-700 leading-relaxed whitespace-pre-line">
            {pkg.description || pkg.shortDescription}
          </p>
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 font-display">
            প্যাকেজের অন্তর্ভুক্ত সুবিধাসমূহ
          </h2>
          {pkg.features.length === 0 ? (
            <p className="text-sm text-slate-500">
              বিস্তারিত ফিচারের তথ্য অ্যাডমিন প্যানেল থেকে যুক্ত করা হবে।
            </p>
          ) : (
            <ul className="space-y-2.5">
              {pkg.features.map((feature, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-sm text-slate-800"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
