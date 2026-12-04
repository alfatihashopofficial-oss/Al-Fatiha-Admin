import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
} from 'lucide-react';
import heroShowcaseImg from '../../assets/images/hero_ecommerce_studio_1794982239911.jpg';
import type { WebsitePackageRecord } from '../../types/websiteManagement';
import { formatWebsitePriceBdt } from '../../services/websiteManagementService';
import { WebsitePackagePreviewImage } from './WebsitePackagePreviewImage';

interface WebsiteStoreHomepageProps {
  packages: WebsitePackageRecord[];
  isLoading: boolean;
  errorMessage: string | null;
  onRetryLoad: () => void;
  onSelectDetails: (pkg: WebsitePackageRecord) => void;
  onStartOrder: (pkg: WebsitePackageRecord) => void;
  onNavigateMyOrders: () => void;
}

export const WebsiteStoreHomepage: React.FC<WebsiteStoreHomepageProps> = ({
  packages,
  isLoading,
  errorMessage,
  onRetryLoad,
  onSelectDetails,
  onStartOrder,
  onNavigateMyOrders,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    packages.forEach((pkg) => {
      if (pkg.category && pkg.category.trim()) {
        cats.add(pkg.category.trim());
      }
    });
    return Array.from(cats);
  }, [packages]);

  const filteredPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packages.filter((pkg) => {
      if (
        selectedCategory !== 'All' &&
        (pkg.category || '').trim() !== selectedCategory
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = `${pkg.name} ${pkg.shortDescription} ${pkg.category || ''} ${pkg.features.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [packages, selectedCategory, searchQuery]);

  const scrollToPackagesSection = () => {
    const el = document.getElementById('packages');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="w-full">
      {/* 1. HERO SECTION */}
      <section className="border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <h1
                className="font-display font-bold text-slate-900 tracking-tight leading-[1.15]"
                style={{ fontSize: 'clamp(2rem, 4.2vw, 3.35rem)' }}
              >
                আপনার ব্যবসার জন্য ওয়েবসাইট কিনুন
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                ফ্যাশন, ইলেকট্রনিক্স, গ্রোসারি কিংবা নিজস্ব ব্র্যান্ডের জন্য সম্পূর্ণ
                প্রস্তুত আধুনিক ই-কমার্স ওয়েবসাইট। পছন্দের প্যাকেজ বেছে নিন, ব্যবসার তথ্য দিয়ে
                অর্ডার করুন — আমাদের টিম দ্রুত আপনার স্টোর তৈরি করে দেবে।
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={scrollToPackagesSection}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm sm:text-base font-semibold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <span>ওয়েবসাইট কিনুন</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onNavigateMyOrders}
                  className="min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm sm:text-base font-semibold transition-colors cursor-pointer"
                >
                  আমার অর্ডার দেখুন
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden shadow-xs">
                <img
                  src={heroShowcaseImg}
                  alt="আধুনিক বাংলা ই-কমার্স ওয়েবসাইট প্রিভিউ"
                  className="w-full aspect-video object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PROCESS WORKFLOW STRIP (Clean Numbered Editorial Flow) */}
      <section
        id="how-it-works"
        className="border-b border-slate-200 bg-[#FAF9F7]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                num: '01',
                title: 'প্যাকেজ নির্বাচন করুন',
                desc: 'আপনার ব্যবসার ধরন অনুযায়ী প্রস্তুত ওয়েবসাইট প্যাকেজ, ফিচার ও প্রিভিউ দেখে পছন্দ করুন।',
              },
              {
                num: '02',
                title: 'তথ্য দিয়ে অর্ডার সাবমিট',
                desc: 'আপনার নাম, মোবাইল নম্বর ও ব্যবসার নাম দিয়ে সহজেই অর্ডার কনফার্ম করুন।',
              },
              {
                num: '03',
                title: 'অ্যাডমিন যাচাই ও সেটআপ',
                desc: 'অ্যাডমিন টিম আপনার অর্ডার কনফার্ম করে সরাসরি যোগাযোগ করবে ও ওয়েবসাইট সেটআপ শুরু করবে।',
              },
              {
                num: '04',
                title: 'লাইভ স্ট্যাটাস ট্র্যাকিং',
                desc: 'Pending থেকে Completed পর্যন্ত আপনার অর্ডারের প্রতিটি ধাপ নিজের অ্যাকাউন্ট থেকেই দেখুন।',
              },
            ].map((step) => (
              <div
                key={step.num}
                className="bg-white rounded-xl border border-slate-200 p-5 space-y-2"
              >
                <span className="font-mono-price text-xs font-semibold text-blue-700 tracking-wider">
                  {step.num}
                </span>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {step.title}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. AVAILABLE WEBSITE PACKAGES SECTION */}
      <section id="packages" className="py-12 sm:py-16 bg-[#FAF9F7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display tracking-tight">
                Available Website Packages
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                অ্যাডমিন প্যানেল থেকে প্রকাশিত সর্বশেষ ওয়েবসাইট প্যাকেজসমূহ ও নির্ধারিত মূল্য।
              </p>
            </div>

            {packages.length > 0 && (
              <div className="w-full md:w-72 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="প্যাকেজ বা ক্যাটাগরি খুঁজুন..."
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}
          </div>

          {/* Dynamic Category Filter Tabs (only if packages specify categories) */}
          {availableCategories.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('All')}
                className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                  selectedCategory === 'All'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                সব প্যাকেজ ({packages.length})
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[40px] px-4 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Loading State */}
          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-pulse"
                >
                  <div className="aspect-video bg-slate-200" />
                  <div className="p-6 space-y-4">
                    <div className="h-5 w-2/3 bg-slate-200 rounded" />
                    <div className="h-4 w-full bg-slate-100 rounded" />
                    <div className="h-4 w-4/5 bg-slate-100 rounded" />
                    <div className="h-10 w-full bg-slate-200 rounded-xl mt-4" />
                  </div>
                </div>
              ))}
            </div>
          ) : errorMessage ? (
            /* Error State */
            <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center max-w-lg mx-auto space-y-4">
              <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  প্যাকেজ লোড করতে সমস্যা হয়েছে
                </h3>
                <p className="text-sm text-slate-600">{errorMessage}</p>
              </div>
              <button
                type="button"
                onClick={onRetryLoad}
                className="min-h-[44px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                পুনরায় চেষ্টা করুন
              </button>
            </div>
          ) : filteredPackages.length === 0 ? (
            /* Empty State — Strictly Zero Hardcoded Dummy Packages */
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center max-w-xl mx-auto space-y-3">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
                <LayoutGrid className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 font-display">
                {packages.length === 0
                  ? 'এখনো কোনো ওয়েবসাইট প্যাকেজ প্রকাশিত হয়নি'
                  : 'আপনার সার্চের সাথে কোনো প্যাকেজ মেলেনি'}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {packages.length === 0
                  ? 'অ্যাডমিন প্যানেল থেকে নতুন ওয়েবসাইট প্যাকেজ তৈরি ও পাবলিশ করার সাথে সাথে সেগুলো এখানে প্রদর্শিত হবে।'
                  : 'অনুগ্রহ করে অন্য কোনো কীওয়ার্ড দিয়ে খুঁজুন অথবা সব ক্যাটাগরি নির্বাচন করুন।'}
              </p>
              {packages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('All');
                    setSearchQuery('');
                  }}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  সব প্যাকেজ দেখুন
                </button>
              )}
            </div>
          ) : (
            /* Dynamic Package Grid */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredPackages.map((pkg) => (
                <article
                  key={pkg.packageId}
                  className="group bg-white rounded-2xl border border-slate-200 hover:border-slate-300 overflow-hidden flex flex-col transition-all shadow-2xs hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => onSelectDetails(pkg)}
                    className="block text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-700"
                  >
                    <WebsitePackagePreviewImage
                      src={pkg.thumbnailImage || pkg.previewImages[0]}
                      alt={`${pkg.name} প্রিভিউ`}
                      packageName={pkg.name}
                    />
                  </button>

                  <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          {pkg.category && (
                            <span className="text-xs font-medium text-blue-700 block">
                              {pkg.category}
                            </span>
                          )}
                          <h3 className="text-lg font-bold text-slate-900 font-display leading-snug">
                            {pkg.name}
                          </h3>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono-price text-lg sm:text-xl font-bold text-slate-900 block">
                            {formatWebsitePriceBdt(pkg.priceBdt)}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                        {pkg.shortDescription || pkg.description}
                      </p>

                      {pkg.features.length > 0 && (
                        <ul className="space-y-1.5 pt-1">
                          {pkg.features.slice(0, 3).map((feat, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs sm:text-sm text-slate-700"
                            >
                              <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                              <span className="line-clamp-1">{feat}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectDetails(pkg)}
                        className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Eye className="w-4 h-4 text-slate-600" />
                        <span>বিস্তারিত দেখুন</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onStartOrder(pkg)}
                        className="min-h-[44px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ShoppingBag className="w-4 h-4" />
                        <span>অর্ডার করুন</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
