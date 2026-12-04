import React from 'react';
import {
  Laptop,
  Globe,
  Store,
  ShoppingCart,
  Boxes,
  Monitor,
  Coins,
  Tag,
  Briefcase,
  CheckSquare,
  Clock,
  ArrowLeft,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { KnownRoutePath } from '../../types/commerce';

interface ServiceDetailConfig {
  titleBn: string;
  titleEn: string;
  categoryBn: string;
  descriptionBn: string;
  icon: React.ComponentType<{ className?: string }>;
  plannedFeatures: string[];
  estimatedPhase: string;
}

const SERVICE_CONFIGS: Record<string, ServiceDetailConfig> = {
  '/services/freelancing': {
    titleBn: 'ফ্রিল্যান্সিং হাব (Freelancing)',
    titleEn: 'Freelancing Hub',
    categoryBn: 'ডিজিটাল সার্ভিস ও স্কিলস',
    descriptionBn: 'রিসেলারদের জন্য সোশ্যাল মিডিয়া মার্কেটিং, গ্রাফিক ডিজাইন, কনটেন্ট রাইটিং ও ডিজিটাল স্কিল মনিটাইজেশনের একটি সমন্বিত মার্কেটপ্লেস।',
    icon: Laptop,
    plannedFeatures: [
      'ডিজিটাল মার্কেটিং সার্ভিস গিগ লিস্টিং',
      'সার্টিফাইড স্কিল টেস্ট ও ব্যাজ',
      'ক্লায়েন্ট অর্ডার ও এসক্রো সিকিউর পেমেন্ট সিস্টেম',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/mobile-recharge': {
    titleBn: 'মোবাইল রিচার্জ (Mobile Recharge)',
    titleEn: 'Mobile Recharge & Top-Up',
    categoryBn: 'ডিজিটাল রিচার্জ ও টেলিকম',
    descriptionBn: 'সকল মোবাইল অপারেটরে তাৎক্ষণিক প্রিপেইড ও পোস্টপেইড মোবাইল রিচার্জ এবং রিসেলার কমিশন সুবিধা।',
    icon: Globe,
    plannedFeatures: [
      'সকল মোবাইল অপারেটরে তাৎক্ষণিক অটো-রিচার্জ গেটওয়ে',
      'রিসেলারদের জন্য প্রতি রিচার্জে ইনস্ট্যান্ট কমিশন',
      'রিচার্জ হিস্ট্রি ও ক্যাশব্যাক ট্র্যাকিং ড্যাশবোর্ড',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/stg-regular': {
    titleBn: 'এসটিজি রেগুলার (STG Regular)',
    titleEn: 'STG Regular Grocery & Daily Goods',
    categoryBn: 'নিত্যপ্রয়োজনীয় পণ্য',
    descriptionBn: 'দৈনন্দিন গৃহস্থালি ও প্রয়োজনীয় গ্রোসারি আইটেম সরাসরি সোর্স করে সাশ্রয়ী মূল্যে গ্রাহকের দরজায় পৌঁছে দেওয়ার হাব।',
    icon: Store,
    plannedFeatures: [
      'নিত্যপ্রয়োজনীয় খাদ্য ও কনজিউমার গুডস ক্যাটালগ',
      'এক্সপ্রেস ২৪-ঘণ্টা লোকাল ডেলিভারি চ্যানেল',
      'গ্রাহক সাবস্ক্রিপশন ও উইকলি রিপিট অর্ডার সুবিধা',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/stg-monthly-bazar': {
    titleBn: 'এসটিজি মাসের বাজার (STG Monthly Bazar)',
    titleEn: 'STG Monthly Grocery Package',
    categoryBn: 'প্যাকেজ গ্রোসারি বাজার',
    descriptionBn: 'মধ্যবিত্ত ও চাকরিজীবী পরিবারের পুরো মাসের চাল, ডাল, তেলসহ সম্পূর্ণ নিত্যপণ্যের প্রি-প্যাকড সাশ্রয়ী বাজেট প্যাকেজ।',
    icon: ShoppingCart,
    plannedFeatures: [
      'মাসিক পারিবারিক কম্বো প্যাকেজ ও বাজেট ট্র্যাকার',
      'মাসিক অটো-ডেলিভারি ক্যালেন্ডার শিডিউলিং',
      'প্যাকেজ অর্ডারে স্পেশাল রিসেলার কমিশন রেট',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/stg-wholesale': {
    titleBn: 'এসটিজি হোলসেল (STG Wholesale)',
    titleEn: 'Bulk Wholesale B2B',
    categoryBn: 'পাইকারি বা বাল্ক অর্ডার',
    descriptionBn: 'দোকানদার ও বড় রিসেলারদের জন্য সরাসরি কারখানা থেকে বাল্ক কোয়ান্টিটি এবং পাইকারি রেটে পণ্য সোর্সিং সুবিধা।',
    icon: Boxes,
    plannedFeatures: [
      'বাল্ক কোয়ান্টিটি টিয়ার প্রাইসিং ও ভলিউম ডিসকাউন্ট',
      'কাস্টম ফ্যাক্টরি ইনভয়েস ও চালানের ব্যবস্থা',
      'অনলাইন এলসি ও ব্যাংক ট্রান্সফার ফ্যাসিলিটেশন',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/ecommerce-website': {
    titleBn: 'ই-কমার্স ওয়েবসাইট (E-commerce Website)',
    titleEn: 'Reseller Independent Online Store',
    categoryBn: 'ব্যক্তিগত অনলাইন শপ',
    descriptionBn: 'প্রতিটি রিসেলারের জন্য নিজস্ব ডোমেইন বা সাব-ডোমেইনে রেডিমেড প্রফেশনাল ই-কমার্স শপ তৈরির অটোমেটেড সার্ভিস।',
    icon: Monitor,
    plannedFeatures: [
      '১-ক্লিকে রিসেলারের নিজস্ব অনলাইন স্টোর লঞ্চ',
      'স্বয়ংক্রিয় প্রোডাক্ট ক্যাটালগ ও ইনভেন্টরি সিঙ্ক',
      'নিজস্ব কাস্টমার ডাটাবেস ও ফেসবুক পিক্সেল সেটআপ',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/passive-income': {
    titleBn: 'প্যাসিভ ইনকাম প্রোগ্রাম (Passive Income)',
    titleEn: 'Affiliate Network & Royalty Earnings',
    categoryBn: 'রয়্যালটি ও অ্যাফিলিয়েট নেটওয়ার্ক',
    descriptionBn: '৫-টিয়ার অ্যাফিলিয়েট নেটওয়ার্ক কমিশন ও আজীবন সক্রিয় রিসেলার রয়্যালটি আর্নিং মডেলের পূর্ণাঙ্গ রিয়েল-টাইম হিসাব।',
    icon: Coins,
    plannedFeatures: [
      '৫-স্তরের অ্যাফিলিয়েট কমিশন অটোমেশন ও জেনারেশন হিসেব',
      'টিম ভলিউম বোনাস ও লিডারবোর্ড পুরস্কার',
      'মাসিক রয়্যালটি পে-আউট ও অটোমেটেড স্টেটমেন্ট',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/drive-offer': {
    titleBn: 'ড্রাইভ অফার (Drive Offer)',
    titleEn: 'Drive Offer & Special Bundles',
    categoryBn: 'বিশেষ ডিসকাউন্ট অফার',
    descriptionBn: 'রিসেলারদের জন্য এক্সক্লুসিভ ড্রাইভ প্যাক, ব্র্যান্ড বান্ডেল ও আকর্ষণীয় স্পেশাল অফার সংগ্রহশালা।',
    icon: Tag,
    plannedFeatures: [
      'এক্সক্লুসিভ ড্রাইভ বান্ডেল ও পার্টনারশিপ অফার লিস্টিং',
      'রিসেলারদের জন্য বিশেষ মার্জিন ও ক্যাশব্যাক ভাউচার',
      'ফ্ল্যাশ ডিল ও লিমিটেড স্টক মেগা ক্যাম্পেইন',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/job-post': {
    titleBn: 'জব পোস্ট ও ক্যারিয়ার (Job Post)',
    titleEn: 'Job Postings & Career Opportunities',
    categoryBn: 'কর্মসংস্থান ও ক্যারিয়ার',
    descriptionBn: 'ই-কমার্স হাব, কুরিয়ার হাব, ওয়্যারহাউস ও ডিজিটাল মার্কেটিং এজেন্সির অনুমোদিত জব সার্কুলার ও আবেদন পোর্টাল।',
    icon: Briefcase,
    plannedFeatures: [
      'যাচাইকৃত পার্ট-টাইম ও ফুল-টাইম ই-কমার্স জব সার্কুলার',
      'রিসেলার রিজিউমে বিল্ডার ও ১-ক্লিক আবেদন',
      'ভেরিফায়েড এমপ্লয়ার প্রোফাইল ও ইন্টারভিউ শিডিউলার',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
  '/services/micro-job': {
    titleBn: 'মাইক্রো জব ও টাস্ক (Micro Job)',
    titleEn: 'Micro Tasks & Daily Earnings',
    categoryBn: 'ছোট ছোট অনলাইন টাস্ক',
    descriptionBn: 'সোশ্যাল মিডিয়া রিভিউ, প্রোডাক্ট প্রমোশন ও কনটেন্ট শেয়ারিংয়ের ছোট ছোট টাস্ক সম্পন্ন করে তাৎক্ষণিক ওয়ালেট রিওয়ার্ড অর্জনের সুযোগ।',
    icon: CheckSquare,
    plannedFeatures: [
      'দৈনন্দিন প্রমোশনাল ও ফিডব্যাক মাইক্রো টাস্ক',
      'টাস্ক প্রুফ সাবমিশন ও স্বয়ংক্রিয় অ্যাডমিন ভেরিফিকেশন',
      'ইনস্ট্যান্ট ওয়ালেট ক্রেডিট ও বোনাস পয়েন্ট সিস্টেম',
    ],
    estimatedPhase: 'পরবর্তী ডেভেলপমেন্ট ফেজ',
  },
};

interface UnderDevelopmentServiceViewProps {
  currentPath: string;
  onNavigate: (route: KnownRoutePath) => void;
}

export function UnderDevelopmentServiceView({
  currentPath,
  onNavigate,
}: UnderDevelopmentServiceViewProps) {
  const config: ServiceDetailConfig = SERVICE_CONFIGS[currentPath] || {
    titleBn: 'সার্ভিস বিস্তারিত',
    titleEn: 'Service Details',
    categoryBn: 'প্ল্যাটফর্ম সার্ভিস',
    descriptionBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের ভবিষ্যৎ সম্প্রসারণের অংশ হিসেবে এই সেবাটি বর্তমানে ডেভেলপমেন্ট পর্যায়ে রয়েছে।',
    icon: Sparkles,
    plannedFeatures: ['সিস্টেম ইন্টিগ্রেশন ও ডেভেলপমেন্ট চলছে'],
    estimatedPhase: 'আসছে শীঘ্রই',
  };

  const Icon = config.icon;

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-10">
      {/* Return to Home button */}
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="mb-4 inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-600 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        হোম পেজে ফিরে যান
      </button>

      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xs space-y-6">
        {/* Header with Icon */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-md">
            <Icon className="w-9 h-9" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950 px-2.5 py-0.5 rounded-full font-mono">
                {config.categoryBn}
              </span>
              <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {config.estimatedPhase}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {config.titleBn}
            </h1>
            <span className="text-xs text-slate-400 font-medium">
              {config.titleEn}
            </span>
          </div>
        </div>

        {/* Honest Under Development Notice */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
                সততা ও স্বচ্ছতার নিশ্চয়তা:
              </span>
              <p>
                {config.descriptionBn}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                এই ফিচারটির ব্যাকএন্ড ইন্টিগ্রেশন ও ব্যবসায়িক পার্টনারশিপ চূড়ান্ত হওয়ার পূর্বে কোনোপ্রকার কাল্পনিক তথ্য বা ফেক লেনদেন তৈরি করা হয়নি। সম্পূর্ণ ডেভেলপমেন্ট ও নিরাপত্তা যাচাই শেষ হলে ফিচারটি সরাসরি উন্মুক্ত করা হবে।
              </p>
            </div>
          </div>
        </div>

        {/* Planned Features Roadmap */}
        <div>
          <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3">
            আসন্ন ফিচারের তালিকা (Roadmap Preview)
          </h2>
          <div className="space-y-2">
            {config.plannedFeatures.map((feat, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 p-3 rounded-xl bg-slate-50/50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-medium"
              >
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 text-xs flex items-center justify-center font-bold shrink-0">
                  {idx + 1}
                </span>
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Action Button */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/products')}
            className="py-2.5 px-5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-colors shadow-xs"
          >
            ক্যাটালগের সকল প্রোডাক্ট দেখুন
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="py-2.5 px-5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm rounded-xl transition-colors"
          >
            হোম পেজে ফিরে যান
          </button>
        </div>
      </div>
    </div>
  );
}
