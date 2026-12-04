import {
  BannerSlide,
  DeliveryEstimateConfig,
  NoticeItem,
  NotificationItem,
  ProductCategory,
  ProductItem,
  SiteContentRecord,
  StoreSettingsConfig,
} from '../types/commerce';
import { createStudioProductPhoto } from '../assets/demoArtwork';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'All',
  'Electronics',
  "Men's Fashion",
  "Women's Fashion",
  "Kids' Products",
  'Bags and Accessories',
  'Watches',
  'Beauty and Personal Care',
  'Home and Kitchen',
  'Other',
];

export const DEFAULT_STORE_SETTINGS: StoreSettingsConfig = {
  insideDhakaDeliveryFeeBdt: 80,
  outsideDhakaDeliveryFeeBdt: 130,
  includePendingInActiveOrders: false,
  allowCancellationOnPendingAndConfirmed: true,
  settlementPolicyConfigured: false,
  returnEligibilityDays: null,
  minimumWithdrawalAmountBdt: null,
  withdrawalFeeBdt: null,
  insideDhakaDaysBn: '১–২ কার্যদিবস',
  insideDhakaDaysEn: '1–2 Business Days',
  outsideDhakaDaysBn: '২–৪ কার্যদিবস',
  outsideDhakaDaysEn: '2–4 Business Days',
  deliveryDisclaimerBn:
    'প্রদর্শিত ডেলিভারি সময়সীমা সম্পূর্ণ আনুমানিক (Illustrative Estimate); গন্তব্য ও কুরিয়ার সার্ভিস ভেদে সময় পরিবর্তিত হতে পারে।',
  supportedCouriers: ['Steadfast Courier', 'Pathao Courier', 'RedX', 'Sundarban Courier', 'SA Paribahan'],
  courierTrackingUrlTemplate: 'https://steadfast.com.bd/t/{trackingNumber}',
  orderProcessingInstructionsBn:
    'অর্ডার কনফার্ম করার পূর্বে গ্রাহকের মোবাইল নম্বর ও ডেলিভারি ঠিকানা যাচাই করুন। কুরিয়ারে পার্সেল হ্যান্ডওভার করার পর ট্র্যাকিং নম্বর সংরক্ষণ করুন।',
  freeDeliveryAfterThreeOrdersEnabled: true,
  actualCourierCostInsideDhakaBdt: 55,
  actualCourierCostOutsideDhakaBdt: 110,
  updatedAt: '2026-10-29T00:00:00.000Z',
};

export const DEFAULT_SITE_CONTENT: SiteContentRecord = {
  docId: 'policies_and_about',
  siteName: 'Al Fatiha Dropshipping Platform',
  siteLogoUrl: '/assets/brand-logo.jpg',
  aboutUsTitleBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — আপনার আস্থার প্রথম ধাপ',
  aboutUsBodyBn:
    'Al Fatiha Dropshipping Platform (আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম) একটি আধুনিক বাংলাদেশি ই-কমার্স, ড্রপশিপিং এবং রিসেলিং প্ল্যাটফর্ম। Your Business. Our Support. আমাদের লক্ষ্য হলো ক্রেতাদের কাছে মানসম্মত ইলেকট্রনিক্স, পোশাক, অ্যাক্সেসরিজ ও গৃহস্থালি পণ্য সহজলভ্য করা এবং উদ্যোক্তাদের জন্য একটি নির্ভরযোগ্য অনলাইন রিসেলিং কাঠামো তৈরি করা।\n\nআমাদের প্ল্যাটফর্মে নিবন্ধিত প্রতিটি সাধারণ অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে রিসেলার সুবিধা লাভ করে এবং পণ্যের রিসেলার বেস প্রাইসের ওপর নিজস্ব বিক্রয়মূল্য নির্ধারণ করে ক্যাশ অন ডেলিভারি (COD) অর্ডার প্লেস করতে পারে।',
  deliveryPolicyBn:
    '১. ঢাকার ভেতরে ডেলিভারি: আনুমানিক ১–২ কার্যদিবস (Inside Dhaka: 1–2 Business Days)।\n২. ঢাকার বাইরে সারা বাংলাদেশে ডেলিভারি: আনুমানিক ২–৪ কার্যদিবস (Outside Dhaka: 2–4 Business Days)।\n৩. ডেলিভারি সময়সীমা সম্পূর্ণ আনুমানিক এবং আবহাওয়া, ট্রাফিক বা কুরিয়ার সার্ভিস ভেদে পরিবর্তিত হতে পারে; কোনো নির্দিষ্ট তারিখের গ্যারান্টি দেওয়া হয় না।\n৪. নতুন অর্ডারের ডেলিভারি চার্জ অর্ডার প্লেসমেন্টের সময় স্টোর সেটিংস অনুযায়ী নির্ধারিত হয় এবং পূর্ববর্তী অর্ডারের মোট মূল্য অপরিবর্তিত থাকে।',
  cancellationPolicyBn:
    '১. অর্ডারটি Pending অথবা Confirmed অবস্থায় থাকাকালীন কাস্টমার বা রিসেলার যথাযথ কারণ উল্লেখ করে অর্ডার বাতিলের অনুরোধ করতে পারবেন।\n২. পার্সেলটি কুরিয়ারে হ্যান্ডওভার (Shipped) হওয়ার পর সাধারণ বাতিল অনুরোধ প্রযোজ্য নয়।',
  returnPolicyBn:
    '১. ডেলিভারি সম্পন্ন (Delivered) হওয়ার পর ত্রুটিপূর্ণ, ক্ষতিগ্রস্ত বা ভুল পণ্য প্রাপ্তির ক্ষেত্রে আনবক্সিং প্রমাণসহ রিটার্ন অনুরোধ করা যাবে।\n২. অ্যাডমিন রিটার্ন যাচাই ও অনুমোদন করার পর অর্ডারটি Returned হিসেবে চিহ্নিত হবে। বাতির বা রিটার্নকৃত অর্ডার রিসেলারের সম্পন্ন বিক্রয় বা আয়ের মধ্যে গণ্য হয় না।',
  privacyPolicyBn:
    '১. গ্রাহক ও রিসেলারদের নাম, মোবাইল নম্বর, ইমেইল এবং ডেলিভারি ঠিকানা শুধুমাত্র অর্ডার প্রসেসিং, কুরিয়ার ডেলিভারি এবং অ্যাকাউন্ট নিরাপত্তার কাজে ব্যবহৃত হয়।\n২. ব্যবহারকারীর ব্যক্তিগত তথ্য কোনো অননুমোদিত তৃতীয় পক্ষের কাছে বিক্রি বা হস্তান্তর করা হয় না।',
  termsAndConditionsBn:
    '১. রিসেলারদের পণ্যের সঠিক বিবরণ ও প্রকৃত ছবি ব্যবহার করে অর্ডার সংগ্রহ করতে হবে; কোনো প্রকার বিভ্রান্তিকর তথ্য দেওয়া যাবে না।\n২. বিক্রয়মূল্য কখনোই রিসেলার বেস প্রাইসের নিচে নির্ধারণ করা যাবে না এবং ডেলিভারি চার্জ রিসেলার প্রফিট হিসেবে গণ্য হবে না।\n৩. প্ল্যাটফর্মের নীতিমালা লঙ্ঘন বা ভুয়া অর্ডার প্লেসমেন্টের ক্ষেত্রে কর্তৃপক্ষ অ্যাকাউন্ট সাময়িক স্থগিত (Suspend) করার অধিকার সংরক্ষণ করে।',
  reviewPolicyBn:
    '১. শুধুমাত্র নিবন্ধিত ও ইমেইল ভেরিফাইড ব্যবহারকারীগণ পণ্যের প্রকৃত অভিজ্ঞতা অনুযায়ী ১ থেকে ৫ স্টার রেটিং ও লিখিত রিভিউ জমা দিতে পারবেন।\n২. ডেলিভারি সম্পন্ন (Delivered) অর্ডারের বিপরীতে জমাকৃত রিভিউ স্বয়ংক্রিয়ভাবে "ভেরিফাইড পারচেজ (Verified Purchase)" ব্যাজ পাবে এবং একই অর্ডারের জন্য ডুপ্লিকেট রিভিউ গ্রহণ করা হয় না।\n৩. কোনো প্রকার স্প্যাম, অশালীন ভাষা, ব্যক্তিগত তথ্য বা বিভ্রান্তিকর প্রচারণামূলক রিভিউ গ্রহণযোগ্য নয়; অ্যাডমিন মডারেশনের মাধ্যমে নীতিমালা লঙ্ঘনকারী রিভিউ লুকানো বা মুছে ফেলা হতে পারে।',
  contactPhone: '',
  contactEmail: 'smhasibur01324@gmail.com',
  businessHoursBn: 'শনিবার – বৃহস্পতিবার, সকাল ১০:০০টা থেকে রাত ৮:০০টা',
  supportInstructionsBn:
    'অর্ডার, ডেলিভারি বা ওয়ালেট সেটেলমেন্ট সংক্রান্ত যেকোনো সহায়তার জন্য আপনার অ্যাকাউন্টে লগইন করে সাপোর্ট টিকিট জমা দিন এবং সংশ্লিষ্ট অর্ডার আইডি উল্লেখ করুন।',
  facebookUrl: '',
  whatsappNumber: '',
  youtubeUrl: '',
  defaultLanguage: 'bn',
  enableLanguageToggle: true,
  showHeroBanner: true,
  showScrollingNoticeBar: true,
  showCategoryBar: true,
  showFeaturedSection: true,
  enabledCategories: [
    'Electronics',
    "Men's Fashion",
    "Women's Fashion",
    "Kids' Products",
    'Bags and Accessories',
    'Watches',
    'Beauty and Personal Care',
    'Home and Kitchen',
    'Other',
  ],
  isPublished: true,
  revisionCount: 1,
  lastRevisionSummary: 'প্রাথমিক খসড়া নীতিমালা ও প্রতিষ্ঠানের তথ্য',
  revisionHistoryJson: '[]',
  updatedBy: 'system_default',
  updatedAt: '2026-10-29T00:00:00.000Z',
};

export const BANGLADESH_DISTRICTS: string[] = [
  'Dhaka',
  'Gazipur',
  'Narayanganj',
  'Chattogram',
  'Sylhet',
  'Rajshahi',
  'Khulna',
  'Barishal',
  'Rangpur',
  'Mymensingh',
  'Cumilla',
  'Bogura',
  'Coxs Bazar',
  'Jashore',
  'Dinajpur',
  'Tangail',
  'Faridpur',
  'Narsingdi',
  'Brahmanbaria',
  'Noakhali',
  'Feni',
  'Lakshmipur',
  'Chandpur',
  'Kishoreganj',
  'Netrokona',
  'Jamalpur',
  'Sherpur',
  'Munshiganj',
  'Manikganj',
  'Madaripur',
  'Gopalganj',
  'Shariatpur',
  'Rajbari',
  'Pabna',
  'Sirajganj',
  'Natore',
  'Naogaon',
  'Chapainawabganj',
  'Joypurhat',
  'Kushtia',
  'Satkhira',
  'Bagerhat',
  'Jhenaidah',
  'Magura',
  'Narail',
  'Chuadanga',
  'Meherpur',
  'Patuakhali',
  'Bhola',
  'Pirojpur',
  'Barguna',
  'Jhalokati',
  'Moulvibazar',
  'Habiganj',
  'Sunamganj',
  'Kurigram',
  'Gaibandha',
  'Nilphamari',
  'Panchagarh',
  'Thakurgaon',
  'Lalmonirhat',
  'Rangamati',
  'Bandarban',
  'Khagrachhari',
];

/**
 * Configurable illustrative delivery estimates prepared for future Admin Panel management.
 * Explicitly framed as illustrative estimates and never guaranteed delivery dates.
 */
export const DEFAULT_DELIVERY_ESTIMATE_CONFIG: DeliveryEstimateConfig = {
  insideDhakaLabelBn: 'ঢাকার ভেতরে',
  insideDhakaDaysBn: '১–৩ কার্যদিবস',
  insideDhakaDaysEn: '1–3 Business Days',
  outsideDhakaLabelBn: 'ঢাকার বাইরে',
  outsideDhakaDaysBn: '২–৫ কার্যদিবস',
  outsideDhakaDaysEn: '2–5 Business Days',
  disclaimerBn:
    '*আনুমানিক ডেলিভারি সময়সীমা (অ্যাডমিন প্যানেল থেকে পরিবর্তনযোগ্য, নিশ্চিত ডেলিভারি তারিখের গ্যারান্টি নয়)',
  isIllustrativeEstimate: true,
};

export const DEMO_HERO_BANNERS: BannerSlide[] = [
  {
    id: 'banner-01-main-shop',
    sceneType: 'marketplace-collection',
    brandTagBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম · Your Business. Our Support.',
    headlineBn: 'আপনার পছন্দের সেরা ড্রপশিপিং প্ল্যাটফর্ম',
    supportingTextBn: 'দেশজুড়ে দ্রুত ক্যাশ অন ডেলিভারি · শতভাগ বিশ্বস্ত',
    imageUrl: '/assets/aistudio/IMG-20261029-WA0005_8ae32dbe.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/IMG-20261029-WA0005_8ae32dbe.jpg',
    imageCustomClassName: 'w-full h-full object-cover object-center',
    altText:
      'ব্যানার ০১: আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — আপনার পছন্দের সেরা ড্রপশিপিং প্ল্যাটফর্ম, দেশজুড়ে দ্রুত ক্যাশ অন ডেলিভারি',
    categoryTarget: 'All',
    orderIndex: 1,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_01.jpg',
  },
  {
    id: 'banner-02-popular-categories',
    sceneType: 'marketplace-collection',
    brandTagBn: 'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
    headlineBn: 'জনপ্রিয় ক্যাটাগরি সমূহ — আপনার পছন্দের সব পণ্য এখন এক জায়গায়!',
    supportingTextBn: 'পোশাক · কসমেটিকস · ইলেকট্রনিক্স · গৃহস্থালি',
    imageUrl: '/assets/aistudio/IMG-20261029-WA0006_610515cf.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/IMG-20261029-WA0006_610515cf.jpg',
    imageCustomClassName: 'w-full h-full object-cover object-center',
    altText:
      'ব্যানার ০২: জনপ্রিয় ক্যাটাগরি সমূহ — পোশাক, কসমেটিকস, ইলেকট্রনিক্স এবং গৃহস্থালি পণ্য এক জায়গায়',
    categoryTarget: 'All',
    orderIndex: 2,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_02.jpg',
  },
  {
    id: 'banner-03-reselling-dropshipping',
    sceneType: 'seller-dropshipping',
    brandTagBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম · Your Business. Our Support.',
    headlineBn: 'ঘরে বসে রিসেলিং ও ড্রপশিপিং করুন',
    supportingTextBn:
      'Al Fatiha Dropshipping Platform-এর সাথে! বিনা পুঁজিতে ব্যবসা শুরু করুন আজই — ১. শূন্য পুঁজি, শূন্য রিস্ক ২. দেশজুড়ে হোম ডেলিভারি ৩. সহজ পেমেন্ট ও প্রফিট',
    imageUrl: '/assets/aistudio/IMG-20261029-WA0007_92491933.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/IMG-20261029-WA0007_92491933.jpg',
    imageCustomClassName:
      'absolute w-[115.2%] h-[119.2%] max-w-none -left-[11.8%] -top-[8.6%] object-fill',
    altText:
      'ব্যানার ০৩: ঘরে বসে রিসেলিং ও ড্রপশিপিং করুন Al Fatiha Dropshipping Platform-এর সাথে, বিনা পুঁজিতে ব্যবসা শুরু করুন আজই',
    categoryTarget: 'All',
    orderIndex: 3,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_03.jpg',
  },
  {
    id: 'banner-04-catalog-highlights',
    sceneType: 'marketplace-collection',
    brandTagBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম · আপনার আস্থার প্রথম ধাপ',
    headlineBn: 'পাচ্ছেন ৫০+ ক্যাটেগরির প্রায় ১০,০০০+ প্রোডাক্ট আমাদের প্লাটফর্মে',
    supportingTextBn:
      'ভেরিফাইড প্রোডাক্ট · বুস্টিং ক্যাটাগরির প্রোডাক্ট · সিজনাল ট্রেন্ডি প্রোডাক্ট · টপ সেলিং প্রোডাক্ট · ভেন্ডরজোনের প্রোডাক্ট',
    imageUrl: '/assets/aistudio/IMG-20261029-WA0008_8d9548a7.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/IMG-20261029-WA0008_8d9548a7.jpg',
    imageCustomClassName: 'w-full h-full object-cover object-center',
    altText:
      'ব্যানার ০৪: আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — ৫০+ ক্যাটেগরির প্রোডাক্ট, ভেরিফাইড, বুস্টিং ও সিজনাল ট্রেন্ডি কালেকশন',
    categoryTarget: 'All',
    orderIndex: 4,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_04.jpg',
  },
  {
    id: 'banner-05-unique-features',
    sceneType: 'order-fulfillment',
    brandTagBn: 'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
    headlineBn: 'কিছু ইউনিক ফিচার — পাচ্ছেন শুধুমাত্র আমাদের প্লাটফর্মেই',
    supportingTextBn:
      'ইনস্ট্যান্ট পেমেন্ট, ব্যাংক পেমেন্ট, ছবি দিয়ে সার্চ, নিজস্ব পেমেন্ট গেটওয়ে এবং মডারেটর প্যানেলের সুবিধা',
    imageUrl: '/assets/aistudio/IMG-20261029-WA0009_4354f8b0.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/IMG-20261029-WA0009_4354f8b0.jpg',
    imageCustomClassName: 'w-full h-full object-cover object-center',
    altText:
      'ব্যানার ০৫: কিছু ইউনিক ফিচার পাচ্ছেন শুধুমাত্র আমাদের প্লাটফর্মেই — ইনস্ট্যান্ট পেমেন্ট, ব্যাংক পেমেন্ট, মডারেটর প্যানেল ও নিজস্ব পেমেন্ট গেটওয়ে',
    categoryTarget: 'All',
    orderIndex: 5,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_05.jpg',
  },
  {
    id: 'banner-06-achievements-status',
    sceneType: 'doorstep-delivery',
    brandTagBn: 'Al Fatiha Dropshipping Platform · Your Business. Our Support.',
    headlineBn: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম-এর অর্জন ও স্ট্যাটাস',
    supportingTextBn: 'সন্তুষ্ট কাস্টমার · সফল রিসেলার · ক্যাটাগরি ও প্রোডাক্ট নেটওয়ার্ক',
    deliveryConfig: DEFAULT_DELIVERY_ESTIMATE_CONFIG,
    imageUrl: '/assets/aistudio/1792781033403_8aaae130.jpg',
    uploadedBannerImageUrl: '/assets/aistudio/1792781033403_8aaae130.jpg',
    imageCustomClassName: 'w-full h-[103.5%] object-cover object-top',
    altText: 'ব্যানার ০৬: আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম-এর অর্জন ও স্ট্যাটাস',
    categoryTarget: 'All',
    orderIndex: 6,
    active: true,
    isDemoAsset: false,
    storagePath: 'public/banners/banner_06.jpg',
  },
];

export const DEMO_SCROLLING_NOTICES: NoticeItem[] = [
  {
    id: 'notice-1',
    text: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে স্বাগতম! ফেজ-৩ প্রোডাক্ট ক্যাটালগ ও ক্যাশ অন ডেলিভারি (COD) অর্ডার ম্যানেজমেন্ট সিস্টেম সক্রিয় রয়েছে।',
    priority: 1,
    active: true,
    isDemoContent: true,
    updatedAt: '2026-10-29',
  },
  {
    id: 'notice-2',
    text: 'ডেলিভারি চার্জ: ঢাকার ভেতরে ৳৭০ এবং ঢাকার বাইরে ৳১৩০ (কনফিগারযোগ্য)। আনুমানিক ডেলিভারি সময়: ঢাকায় ১–৩ কার্যদিবস, ঢাকার বাইরে ২–৫ কার্যদিবস।',
    priority: 2,
    active: true,
    isDemoContent: true,
    updatedAt: '2026-10-29',
  },
  {
    id: 'notice-3',
    text: 'রিসেলারগণ পণ্যের রিসেলার বেস প্রাইসের (৳) ওপর নিজের বিক্রয়মূল্য নির্ধারণ করে সম্ভাব্য মার্জিনসহ অর্ডার প্লেস করতে পারবেন।',
    priority: 3,
    active: true,
    isDemoContent: true,
    updatedAt: '2026-10-29',
  },
];


/**
 * Real-Products-Only Policy:
 * Hardcoded demo products have been completely decommissioned.
 * The catalog exclusively loads genuine admin-published products from production Firestore.
 */
export const DEMO_PRODUCTS: ProductItem[] = [];

export const DEMO_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-1',
    title: 'Phase 3 Catalog & Order System Live',
    message:
      'Cloud Firestore order creation, reseller pricing calculation, Active Orders, and Order History are now connected.',
    timestamp: 'Just now · Phase 3',
    read: false,
    isDemoNotification: true,
    category: 'system',
  },
  {
    id: 'notif-2',
    title: 'Reseller Margin Calculation Active',
    message:
      'Set your intended customer selling price (>= base price) during order placement to calculate potential reseller margin.',
    timestamp: '10m ago · Phase 3',
    read: false,
    isDemoNotification: true,
    category: 'reseller',
  },
  {
    id: 'notif-3',
    title: 'Configurable Delivery Charges',
    message:
      'Inside Dhaka (৳70) and Outside Dhaka (৳130) delivery fees are calculated separately and never charged twice.',
    timestamp: '1h ago · Phase 3',
    read: true,
    isDemoNotification: true,
    category: 'promo',
  },
];

