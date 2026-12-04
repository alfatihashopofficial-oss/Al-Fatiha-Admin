import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  setDoc,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CursorPageResult,
  normalizeSafePageSize,
  RequestCoalescer,
  sliceCursorPageDocs,
  TtlReadCache,
} from '../utils/firestoreReadOptimizer';
import {
  LearningVideoCategoryRecord,
  LearningVideoRecord,
  LearningVideoTimestampItem,
} from '../types/commerce';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';

export const LEARNING_VIDEOS_COLLECTION = 'learningVideos';
export const LEARNING_VIDEO_CATEGORIES_COLLECTION = 'learningVideoCategories';
export const LEARNING_VIDEO_META_REGISTRY_DOC_ID = 'lv-meta-registry';

const VIDEOS_CACHE_KEY = 'alfatiha_learning_videos_cache_v1';
const CATEGORIES_CACHE_KEY = 'alfatiha_learning_video_categories_cache_v1';
const DELETED_STARTER_VIDEOS_CACHE_KEY = 'alfatiha_learning_videos_deleted_starters_v1';
const DELETED_STARTER_CATEGORIES_CACHE_KEY = 'alfatiha_learning_video_cats_deleted_starters_v1';

const learningVideosPagePublicCache = new TtlReadCache<
  CursorPageResult<LearningVideoRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 60_000,
  scope: 'public',
});
const learningVideosReadCoalescer = new RequestCoalescer();

export function invalidateLearningVideoReadCaches(): void {
  learningVideosPagePublicCache.clear();
}

const STARTER_CREATED_AT = '2025-01-15T06:00:00.000Z';

export const STARTER_LEARNING_VIDEO_CATEGORIES: LearningVideoCategoryRecord[] = [
  {
    categoryId: 'cat-wallet-finance',
    name: 'Wallet & Finance',
    description: 'ক্যাশব্যাক ওয়ালেট ডিপোজিট, ব্যালেন্স ভেরিফিকেশন ও পেমেন্ট ব্যবস্থাপনা।',
    displayOrder: 1,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-order-management',
    name: 'Order Management',
    description: 'কাস্টমার অর্ডার সাবমিট, প্রফিট মার্জিন নির্ধারণ ও ইনভয়েস ব্যবস্থাপনা।',
    displayOrder: 2,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-cart-checkout',
    name: 'Cart & Checkout',
    description: 'মাল্টি-প্রোডাক্ট কার্ট, সাইজ-কালার ভ্যারিয়েন্ট ও চেকআউট উইজার্ড গাইড।',
    displayOrder: 3,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-reseller-analytics',
    name: 'Reseller Analytics',
    description: 'রিসেলার ড্যাশবোর্ড, লাইভ আর্নিংস ও পারফরম্যান্স অ্যানালিটিক্স।',
    displayOrder: 4,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-courier-tracking',
    name: 'Courier & Tracking',
    description: 'কুরিয়ার ট্র্যাকিং কোড, ডেলিভারি স্ট্যাটাস ও কাস্টমার আপডেট।',
    displayOrder: 5,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-wallet-withdrawals',
    name: 'Wallet & Withdrawals',
    description: 'বিকাশ ও নগদে রিসেলার প্রফিট উত্তোলন ও পেআউট ভেরিফিকেশন।',
    displayOrder: 6,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-operations',
    name: 'Operations',
    description: 'রিটার্ন পলিসি, ভেরিফাইড ডেলিভারি ও কমিশন সেটেলমেন্ট প্রক্রিয়া।',
    displayOrder: 7,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    categoryId: 'cat-rules-policies',
    name: 'Rules & Policies',
    description: 'প্ল্যাটফর্মের নীতিমালা, অ্যাকাউন্ট নিরাপত্তা ও রিসেলার আচরণবিধি।',
    displayOrder: 8,
    isActive: true,
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
];

export const STARTER_LEARNING_VIDEOS: LearningVideoRecord[] = [
  {
    videoId: 'vid-1-deposit',
    title: '১. কীভাবে ক্যাশব্যাক ওয়ালেটে ডিপোজিট করবেন',
    categoryId: 'cat-wallet-finance',
    categoryName: 'Wallet & Finance',
    videoUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    embedUrl: 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-deposit/800/450',
    description:
      'বিকাশ বা নগদের মাধ্যমে অফিসিয়াল মার্চেন্ট নাম্বারে ক্যাশব্যাক ওয়ালেটে টাকা অ্যাড করা, ট্রানজেকশন আইডি ও স্ক্রিনশট সাবমিট করার সম্পূর্ণ ধাপ।',
    duration: '০৪:২০ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'ক্যাশব্যাক ওয়ালেট পরিচিতি ও সুবিধা' },
      { time: '01:15', label: 'অফিসিয়াল বিকাশ/নগদ নাম্বার কপি ও সেন্ড মানি' },
      { time: '02:30', label: 'Transaction ID ও পেমেন্ট স্ক্রিনশট আপলোড' },
      { time: '03:40', label: 'অ্যাডমিন ভেরিফিকেশন ও ব্যালেন্স আপডেট' },
    ],
    displayOrder: 1,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-2-order-submit',
    title: '২. সঠিক নিয়মে কাস্টমার অর্ডার সাবমিট ও প্রফিট সেটআপ',
    categoryId: 'cat-order-management',
    categoryName: 'Order Management',
    videoUrl: 'https://www.youtube.com/watch?v=ysz5S6PUM-U',
    embedUrl: 'https://www.youtube.com/embed/ysz5S6PUM-U?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-order/800/450',
    description:
      'পণ্য নির্বাচন থেকে শুরু করে রিসেলার বিক্রয়মূল্য নির্ধারণ, কাস্টমারের সঠিক ঠিকানা প্রদান এবং ৩-ধাপের চেকআউট সম্পন্ন করার গাইড।',
    duration: '০৬:১৫ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'পণ্য নির্বাচন এবং সাইজ/কালার ভ্যারিয়েন্ট যাচাই' },
      { time: '01:45', label: 'রিসেলার প্রফিট মার্জিন ক্যালকুলেটর ব্যবহার' },
      { time: '03:20', label: 'কাস্টমারের নাম, ১১ ডিজিট মোবাইল ও পূর্ণাঙ্গ ঠিকানা' },
      { time: '04:50', label: 'ডেলিভারি চার্জ পেমেন্ট ও অর্ডার কনফার্মেশন' },
    ],
    displayOrder: 2,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-3-cart-checkout',
    title: '৩. কার্ট ম্যানেজমেন্ট ও মাল্টি-প্রোডাক্ট চেকআউট গাইড',
    categoryId: 'cat-cart-checkout',
    categoryName: 'Cart & Checkout',
    videoUrl: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
    embedUrl: 'https://www.youtube.com/embed/jNQXAC9IVRw?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-cart/800/450',
    description:
      'একই কাস্টমারের জন্য একাধিক পণ্য কার্টে যুক্ত করা, কোয়ান্টিটি আপডেট এবং একসাথে অর্ডার সাবমিট করার নিয়মাবলী।',
    duration: '০৩:৫০ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'একাধিক প্রোডাক্ট কার্টে যোগ করার নিয়ম' },
      { time: '01:10', label: 'কার্ট ড্রয়ার থেকে কোয়ান্টিটি ও ভ্যারিয়েন্ট চেক' },
      { time: '02:25', label: 'সম্মিলিত প্রফিট মার্জিন হিসাব ও চেকআউট' },
    ],
    displayOrder: 3,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-4-dashboard-analytics',
    title: '৪. রিসেলার ড্যাশবোর্ড ও লাইভ আর্নিংস অ্যানালিটিক্স',
    categoryId: 'cat-reseller-analytics',
    categoryName: 'Reseller Analytics',
    videoUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    embedUrl: 'https://www.youtube.com/embed/aqz-KE-bpKQ?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-dashboard/800/450',
    description:
      'রিসেলার ড্যাশবোর্ডে মোট অর্ডার, পেন্ডিং প্রফিট, ভেরিফাইড ডেলিভারি ও রেফারেল বোনাসের লাইভ হিসাব বোঝার সম্পূর্ণ টিউটোরিয়াল।',
    duration: '০৫:১০ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'ড্যাশবোর্ড মেট্রিক্স ও ওয়ালেট সামারি পরিচিতি' },
      { time: '01:40', label: 'পেন্ডিং প্রফিট বনাম উত্তোলনযোগ্য ব্যালেন্স' },
      { time: '03:15', label: 'অর্ডার সাকসেস রেট ও ফ্রি ডেলিভারি প্রগ্রেস ট্র্যাকার' },
    ],
    displayOrder: 4,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-5-courier-tracking',
    title: '৫. কুরিয়ার ট্র্যাকিং ও ডেলিভারি স্ট্যাটাস মনিটরিং',
    categoryId: 'cat-courier-tracking',
    categoryName: 'Courier & Tracking',
    videoUrl: 'https://www.youtube.com/watch?v=ScMzIvxBSi4',
    embedUrl: 'https://www.youtube.com/embed/ScMzIvxBSi4?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-tracking/800/450',
    description:
      'অর্ডার শিপড হওয়ার পর কুরিয়ার ট্র্যাকিং কোড চেক করা এবং কাস্টমারকে পার্সেলের বর্তমান অবস্থান জানানোর প্রক্রিয়া।',
    duration: '০৪:০৫ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'আমার অর্ডার পেজ থেকে কুরিয়ার স্ট্যাটাস দেখা' },
      { time: '01:30', label: 'ট্র্যাকিং আইডি কপি ও কুরিয়ার পোর্টালে যাচাই' },
      { time: '02:50', label: 'ডেলিভারির সময় কাস্টমার ফলো-আপ টিপস' },
    ],
    displayOrder: 5,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-6-withdrawal-request',
    title: '৬. বিকাশ ও নগদে প্রফিট উত্তোলনের (Withdrawal) নিয়ম',
    categoryId: 'cat-wallet-withdrawals',
    categoryName: 'Wallet & Withdrawals',
    videoUrl: 'https://www.youtube.com/watch?v=LXb3EKWsInQ',
    embedUrl: 'https://www.youtube.com/embed/LXb3EKWsInQ?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-withdraw/800/450',
    description:
      'ভেরিফাইড ডেলিভারি শেষে ওয়ালেটে জমা হওয়া রিসেলার মুনাফা বিকাশ বা নগদ পার্সোনাল নাম্বারে উত্তোলনের আবেদন করার নিয়ম।',
    duration: '০৪:৪৫ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'উত্তোলনযোগ্য ব্যালেন্স ও সর্বনিম্ন লিমিট যাচাই' },
      { time: '01:35', label: 'বিকাশ বা নগদ পার্সোনাল নাম্বার সঠিকভাবে প্রদান' },
      { time: '03:00', label: 'উইথড্রয়াল রিকোয়েস্ট স্ট্যাটাস ও পেআউট টাইমলাইন' },
    ],
    displayOrder: 6,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-7-return-settlement',
    title: '৭. রিটার্ন পলিসি ও ভেরিফাইড ডেলিভারি সেটেলমেন্ট',
    categoryId: 'cat-operations',
    categoryName: 'Operations',
    videoUrl: 'https://www.youtube.com/watch?v=tgbNymZ7vqY',
    embedUrl: 'https://www.youtube.com/embed/tgbNymZ7vqY?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-return/800/450',
    description:
      'কাস্টমার পার্সেল রিসিভ করার পর কীভাবে মুনাফা সেটেল হয় এবং পার্সেল রিটার্ন আসলে কীভাবে তা হ্যান্ডেল করা হয়।',
    duration: '০৫:৩০ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'ভেরিফাইড ডেলিভারি ও সেটেলমেন্ট সময়সীমা' },
      { time: '02:00', label: 'ত্রুটিপূর্ণ বা ভুল পণ্যের ক্ষেত্রে রিটার্ন প্রসেস' },
      { time: '03:45', label: 'ফেক অর্ডার ও রিটার্ন কমানোর কার্যকর কৌশল' },
    ],
    displayOrder: 7,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
  {
    videoId: 'vid-8-platform-rules',
    title: '৮. আল ফাতিহা প্ল্যাটফর্মের নীতিমালা ও অ্যাকাউন্ট নিরাপত্তা',
    categoryId: 'cat-rules-policies',
    categoryName: 'Rules & Policies',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0',
    embedType: 'youtube',
    thumbnailUrl: 'https://picsum.photos/seed/alfatiha-vid-rules/800/450',
    description:
      'দীর্ঘমেয়াদে নিরাপদে রিসেলিং ব্যবসা পরিচালনার জন্য প্ল্যাটফর্মের জরুরি নিয়মাবলী, প্রাইসিং গাইডলাইন এবং অ্যাকাউন্ট সুরক্ষা।',
    duration: '০৪:১৫ মিনিট',
    keyTimestamps: [
      { time: '00:00', label: 'সঠিক প্রোডাক্ট তথ্য ও স্বচ্ছ প্রাইসিং নীতিমালা' },
      { time: '01:50', label: 'ডুপ্লিকেট বা ভুয়া অর্ডার থেকে বিরত থাকার নিয়ম' },
      { time: '03:10', label: 'সাপোর্ট টিকেট ও অফিসিয়াল হেল্পডেস্ক ব্যবহার' },
    ],
    displayOrder: 8,
    publicationStatus: 'published',
    isStarterSeed: true,
    createdAt: STARTER_CREATED_AT,
    updatedAt: STARTER_CREATED_AT,
  },
];

// ============================================================================
// VIDEO URL VALIDATION & SAFE EMBED CONVERSION
// ============================================================================

export interface ResolvedVideoEmbedResult {
  isValid: boolean;
  cleanVideoUrl: string;
  embedUrl: string;
  embedType: 'youtube' | 'vimeo' | 'direct_video' | 'embed_iframe';
  autoThumbnailUrl: string;
  youtubeVideoId?: string;
  errorMessageBn?: string;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }

    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
        return vParam;
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v')
      ) {
        const candidate = parts[1];
        return /^[a-zA-Z0-9_-]{6,20}$/.test(candidate) ? candidate : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function extractVimeoVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (host === 'vimeo.com' && parts.length >= 1) {
      const candidate = parts[parts.length - 1];
      return /^\d{5,15}$/.test(candidate) ? candidate : null;
    }
    if (host === 'player.vimeo.com' && parts[0] === 'video' && parts[1]) {
      return /^\d{5,15}$/.test(parts[1]) ? parts[1] : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveVideoEmbedInfo(rawInputUrl: string): ResolvedVideoEmbedResult {
  const trimmed = String(rawInputUrl || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      cleanVideoUrl: '',
      embedUrl: '',
      embedType: 'youtube',
      autoThumbnailUrl: '',
      errorMessageBn: 'ভিডিওর URL প্রদান করা আবশ্যক।',
    };
  }

  if (trimmed.toLowerCase().startsWith('data:') || trimmed.toLowerCase().startsWith('blob:')) {
    return {
      isValid: false,
      cleanVideoUrl: '',
      embedUrl: '',
      embedType: 'youtube',
      autoThumbnailUrl: '',
      errorMessageBn:
        'Firestore-এ বড় ভিডিও ফাইল বা Base64 ডেটা সংরক্ষণ করা যাবে না। অনুগ্রহ করে YouTube বা অনুমোদিত ভিডিওর URL দিন।',
    };
  }

  if (trimmed.length > 1000) {
    return {
      isValid: false,
      cleanVideoUrl: '',
      embedUrl: '',
      embedType: 'youtube',
      autoThumbnailUrl: '',
      errorMessageBn: 'ভিডিওর URL অত্যধিক বড়। অনুগ্রহ করে সঠিক ভিডিও লিংক দিন।',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      isValid: false,
      cleanVideoUrl: '',
      embedUrl: '',
      embedType: 'youtube',
      autoThumbnailUrl: '',
      errorMessageBn:
        'ভিডিওর URL সঠিক নয়। অনুগ্রহ করে https:// সহ পূর্ণাঙ্গ YouTube বা অনুমোদিত ভিডিও লিংক দিন।',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      isValid: false,
      cleanVideoUrl: '',
      embedUrl: '',
      embedType: 'youtube',
      autoThumbnailUrl: '',
      errorMessageBn: 'শুধুমাত্র নিরাপদ http:// বা https:// ভিডিও লিংক সমর্থিত।',
    };
  }

  // 1. Check YouTube
  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    return {
      isValid: true,
      cleanVideoUrl: trimmed,
      embedUrl: `https://www.youtube.com/embed/${ytId}?rel=0`,
      embedType: 'youtube',
      autoThumbnailUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
      youtubeVideoId: ytId,
    };
  }

  // 2. Check Vimeo
  const vimeoId = extractVimeoVideoId(trimmed);
  if (vimeoId) {
    return {
      isValid: true,
      cleanVideoUrl: trimmed,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
      embedType: 'vimeo',
      autoThumbnailUrl: '',
    };
  }

  // 3. Check direct video file (.mp4, .webm, .ogg)
  const lowerPath = parsed.pathname.toLowerCase();
  if (lowerPath.endsWith('.mp4') || lowerPath.endsWith('.webm') || lowerPath.endsWith('.ogg')) {
    return {
      isValid: true,
      cleanVideoUrl: trimmed,
      embedUrl: trimmed,
      embedType: 'direct_video',
      autoThumbnailUrl: '',
    };
  }

  // 4. Check Google Drive video preview or standard embed URLs
  const host = parsed.hostname.toLowerCase();
  if (host === 'drive.google.com' && lowerPath.includes('/file/d/')) {
    const match = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
      return {
        isValid: true,
        cleanVideoUrl: trimmed,
        embedUrl: `https://drive.google.com/file/d/${match[1]}/preview`,
        embedType: 'embed_iframe',
        autoThumbnailUrl: '',
      };
    }
  }

  if (
    lowerPath.includes('/embed/') ||
    lowerPath.endsWith('/preview') ||
    host.includes('loom.com') ||
    host.includes('dailymotion.com') ||
    host.includes('wistia.com')
  ) {
    const embedHref =
      host.includes('loom.com') && lowerPath.startsWith('/share/')
        ? trimmed.replace('/share/', '/embed/')
        : trimmed;
    return {
      isValid: true,
      cleanVideoUrl: trimmed,
      embedUrl: embedHref,
      embedType: 'embed_iframe',
      autoThumbnailUrl: '',
    };
  }

  return {
    isValid: false,
    cleanVideoUrl: '',
    embedUrl: '',
    embedType: 'youtube',
    autoThumbnailUrl: '',
    errorMessageBn:
      'অসমর্থিত ভিডিও লিংক। অনুগ্রহ করে YouTube (watch?v=..., youtu.be/..., embed/...), Vimeo, Google Drive বা সরাসরি .mp4 ভিডিওর URL দিন।',
  };
}

export function validateThumbnailUrlSafe(rawThumbUrl?: string): {
  isValid: boolean;
  cleanThumbnailUrl: string;
  errorMessageBn?: string;
} {
  const trimmed = String(rawThumbUrl || '').trim();
  if (!trimmed) {
    return { isValid: true, cleanThumbnailUrl: '' };
  }
  if (trimmed.toLowerCase().startsWith('data:') || trimmed.toLowerCase().startsWith('blob:')) {
    return {
      isValid: false,
      cleanThumbnailUrl: '',
      errorMessageBn: 'Thumbnail হিসেবে Base64 ডেটা গ্রহণযোগ্য নয়। অনুগ্রহ করে ছবির সরাসরি URL দিন।',
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        isValid: false,
        cleanThumbnailUrl: '',
        errorMessageBn: 'Thumbnail URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।',
      };
    }
    return { isValid: true, cleanThumbnailUrl: trimmed.slice(0, 1000) };
  } catch {
    return {
      isValid: false,
      cleanThumbnailUrl: '',
      errorMessageBn: 'Thumbnail URL সঠিক নয়। অনুগ্রহ করে বৈধ ছবির লিংক দিন অথবা ঘরটি খালি রাখুন।',
    };
  }
}

// ============================================================================
// NORMALIZATION & MAPPING HELPERS
// ============================================================================

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toIsoStringSafe(value: unknown, fallback = new Date().toISOString()): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

export function sanitizeLearningVideoDocId(prefix: 'lv' | 'lvcat', nameOrTitle: string): string {
  const slug = String(nameOrTitle || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${slug || 'item'}-${Date.now().toString(36)}-${rand}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '-'
  );
}

function sanitizeKeyTimestamps(raw: unknown): LearningVideoTimestampItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        time: clampString(obj.time, 30),
        label: clampString(obj.label, 200),
      };
    })
    .filter((t) => t.time.length > 0 && t.label.length > 0)
    .slice(0, 20);
}

export function mapDocToLearningVideoCategory(
  docId: string,
  data: Record<string, unknown>
): LearningVideoCategoryRecord {
  const starterMatch = STARTER_LEARNING_VIDEO_CATEGORIES.find((c) => c.categoryId === docId);
  const createdIso = toIsoStringSafe(
    data.createdAt,
    starterMatch?.createdAt || new Date().toISOString()
  );
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const orderRaw = Number(data.displayOrder ?? starterMatch?.displayOrder ?? 1);

  return {
    categoryId: docId,
    name: clampString(data.name ?? starterMatch?.name, 160) || 'সাধারণ ক্যাটাগরি',
    description: clampString(data.description ?? starterMatch?.description, 500),
    displayOrder: Number.isFinite(orderRaw)
      ? Math.min(1000, Math.max(1, Math.round(orderRaw)))
      : 1,
    isActive: typeof data.isActive === 'boolean' ? data.isActive : (starterMatch?.isActive ?? true),
    isStarterSeed: Boolean(data.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

export function mapDocToLearningVideo(
  docId: string,
  data: Record<string, unknown>
): LearningVideoRecord {
  const starterMatch = STARTER_LEARNING_VIDEOS.find((v) => v.videoId === docId);
  const createdIso = toIsoStringSafe(
    data.createdAt,
    starterMatch?.createdAt || new Date().toISOString()
  );
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const orderRaw = Number(data.displayOrder ?? starterMatch?.displayOrder ?? 1);

  const rawVideoUrl = clampString(data.videoUrl ?? starterMatch?.videoUrl, 1000);
  const embedInfo = resolveVideoEmbedInfo(rawVideoUrl);

  const fallbackEmbedUrl = clampString(data.embedUrl ?? starterMatch?.embedUrl, 1000);
  const resolvedEmbedUrl = embedInfo.isValid
    ? embedInfo.embedUrl
    : fallbackEmbedUrl || 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0';
  const resolvedEmbedType = embedInfo.isValid
    ? embedInfo.embedType
    : (data.embedType as LearningVideoRecord['embedType']) || starterMatch?.embedType || 'youtube';

  const customThumb = clampString(data.thumbnailUrl ?? starterMatch?.thumbnailUrl, 1000);
  const resolvedThumb =
    customThumb ||
    embedInfo.autoThumbnailUrl ||
    'https://picsum.photos/seed/alfatiha-learning-video/800/450';

  const catId = clampString(data.categoryId ?? starterMatch?.categoryId, 128) || 'cat-operations';
  const starterCat = STARTER_LEARNING_VIDEO_CATEGORIES.find((c) => c.categoryId === catId);
  const catName =
    clampString(data.categoryName ?? starterMatch?.categoryName ?? starterCat?.name, 160) ||
    'Operations';

  const pubStatus =
    data.publicationStatus === 'unpublished' || data.publicationStatus === 'draft'
      ? 'unpublished'
      : 'published';

  const timestamps = sanitizeKeyTimestamps(data.keyTimestamps ?? starterMatch?.keyTimestamps);

  return {
    videoId: docId,
    title: clampString(data.title ?? starterMatch?.title, 240) || 'শিরোনামহীন ভিডিও',
    categoryId: catId,
    categoryName: catName,
    videoUrl: rawVideoUrl || 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
    embedUrl: resolvedEmbedUrl,
    embedType: resolvedEmbedType,
    thumbnailUrl: resolvedThumb,
    description: clampString(data.description ?? starterMatch?.description, 2000),
    duration: clampString(data.duration ?? starterMatch?.duration, 60) || '০৫:০০ মিনিট',
    keyTimestamps: timestamps,
    displayOrder: Number.isFinite(orderRaw)
      ? Math.min(1000, Math.max(1, Math.round(orderRaw)))
      : 1,
    publicationStatus: pubStatus,
    isStarterSeed: Boolean(data.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

// ============================================================================
// MERGE & SORTING LOGIC (STARTER SEED + FIRESTORE LIVE DATA)
// ============================================================================

export function mergeLearningVideoCategories(
  firestoreCategories: LearningVideoCategoryRecord[] = [],
  deletedStarterCategoryIds: string[] = []
): LearningVideoCategoryRecord[] {
  const deletedSet = new Set(deletedStarterCategoryIds);
  const byId = new Map<string, LearningVideoCategoryRecord>();

  for (const starter of STARTER_LEARNING_VIDEO_CATEGORIES) {
    if (!deletedSet.has(starter.categoryId)) {
      byId.set(starter.categoryId, { ...starter });
    }
  }

  for (const docItem of firestoreCategories) {
    if (
      !docItem ||
      !docItem.categoryId ||
      docItem.categoryId === LEARNING_VIDEO_META_REGISTRY_DOC_ID
    ) {
      continue;
    }
    if (deletedSet.has(docItem.categoryId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.categoryId, docItem);
  }

  const combined = Array.from(byId.values());
  combined.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }
    return a.name.localeCompare(b.name);
  });

  return combined;
}

export function mergeLearningVideos(
  firestoreVideos: LearningVideoRecord[],
  includeUnpublished: boolean,
  deletedStarterVideoIds: string[] = [],
  categories: LearningVideoCategoryRecord[] = STARTER_LEARNING_VIDEO_CATEGORIES
): LearningVideoRecord[] {
  const deletedSet = new Set(deletedStarterVideoIds);
  const byId = new Map<string, LearningVideoRecord>();

  for (const starter of STARTER_LEARNING_VIDEOS) {
    if (!deletedSet.has(starter.videoId)) {
      byId.set(starter.videoId, { ...starter });
    }
  }

  for (const docItem of firestoreVideos) {
    if (!docItem || !docItem.videoId || docItem.videoId === LEARNING_VIDEO_META_REGISTRY_DOC_ID) {
      continue;
    }
    if (deletedSet.has(docItem.videoId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.videoId, docItem);
  }

  const categoryById = new Map<string, LearningVideoCategoryRecord>();
  const categoryOrderMap = new Map<string, number>();
  categories.forEach((cat, idx) => {
    categoryById.set(cat.categoryId, cat);
    categoryOrderMap.set(cat.categoryId, cat.displayOrder ?? idx + 1);
  });

  const combined = Array.from(byId.values())
    .map((video) => {
      const matchedCat = categoryById.get(video.categoryId);
      return {
        ...video,
        categoryName: matchedCat ? matchedCat.name : video.categoryName,
      };
    })
    .filter((video) => {
      if (includeUnpublished) {
        return true;
      }
      if (video.publicationStatus !== 'published') {
        return false;
      }
      const matchedCat = categoryById.get(video.categoryId);
      if (matchedCat && !matchedCat.isActive) {
        return false;
      }
      return true;
    });

  combined.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) {
      return a.displayOrder - b.displayOrder;
    }
    const catOrderA = categoryOrderMap.get(a.categoryId) ?? 999;
    const catOrderB = categoryOrderMap.get(b.categoryId) ?? 999;
    if (catOrderA !== catOrderB) {
      return catOrderA - catOrderB;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });

  return combined;
}

export interface LearningVideoDashboardMetrics {
  totalVideos: number;
  publishedVideos: number;
  unpublishedVideos: number;
  totalCategories: number;
  activeCategories: number;
  inactiveCategories: number;
}

export function computeLearningVideoDashboardMetrics(
  videos: LearningVideoRecord[],
  categories: LearningVideoCategoryRecord[]
): LearningVideoDashboardMetrics {
  const totalVideos = videos.length;
  const publishedVideos = videos.filter((v) => v.publicationStatus === 'published').length;
  const unpublishedVideos = totalVideos - publishedVideos;
  const totalCategories = categories.length;
  const activeCategories = categories.filter((c) => c.isActive).length;
  const inactiveCategories = totalCategories - activeCategories;

  return {
    totalVideos,
    publishedVideos,
    unpublishedVideos,
    totalCategories,
    activeCategories,
    inactiveCategories,
  };
}

// ============================================================================
// LOCAL CACHE HELPERS
// ============================================================================

function readCachedVideos(): LearningVideoRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIDEOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((d) => mapDocToLearningVideo(String(d?.videoId || ''), d || {}));
  } catch {
    return [];
  }
}

function writeCachedVideos(videos: LearningVideoRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIDEOS_CACHE_KEY, JSON.stringify(videos));
  } catch {
    // ignore storage quota errors
  }
}

function readCachedCategories(): LearningVideoCategoryRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CATEGORIES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((d) => mapDocToLearningVideoCategory(String(d?.categoryId || ''), d || {}));
  } catch {
    return [];
  }
}

function writeCachedCategories(categories: LearningVideoCategoryRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CATEGORIES_CACHE_KEY, JSON.stringify(categories));
  } catch {
    // ignore storage quota errors
  }
}

function readCachedDeletedStarterVideos(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STARTER_VIDEOS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function writeCachedDeletedStarterVideos(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DELETED_STARTER_VIDEOS_CACHE_KEY,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore
  }
}

function readCachedDeletedStarterCategories(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STARTER_CATEGORIES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function writeCachedDeletedStarterCategories(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      DELETED_STARTER_CATEGORIES_CACHE_KEY,
      JSON.stringify(Array.from(new Set(ids)))
    );
  } catch {
    // ignore
  }
}

// ============================================================================
// REAL-TIME FIRESTORE SUBSCRIPTIONS
// ============================================================================

export function subscribeToLearningVideoCategories(
  onData: (categories: LearningVideoCategoryRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: LearningVideoCategoryRecord[] = readCachedCategories();
  let deletedStarterIds: string[] = readCachedDeletedStarterCategories();

  const compute = () => mergeLearningVideoCategories(latestDocs, deletedStarterIds);

  return createSharedMulticastSubscription<LearningVideoCategoryRecord[]>({
    key: 'learningVideos:categories:all',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const unsub = onSnapshot(
        collection(db, LEARNING_VIDEO_CATEGORIES_COLLECTION),
        (snapshot) => {
          const docs: LearningVideoCategoryRecord[] = [];
          let nextDeleted = [...deletedStarterIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === LEARNING_VIDEO_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterCategoryIds)
                ? raw.deletedStarterCategoryIds.filter((x): x is string => typeof x === 'string')
                : [];
              writeCachedDeletedStarterCategories(nextDeleted);
              continue;
            }
            docs.push(mapDocToLearningVideoCategory(d.id, raw));
          }
          deletedStarterIds = nextDeleted;
          latestDocs = docs;
          writeCachedCategories(docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => unsub();
    },
  });
}

export function subscribeToPublishedLearningVideos(
  onData: (videos: LearningVideoRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: LearningVideoRecord[] = readCachedVideos();
  let deletedStarterIds: string[] = readCachedDeletedStarterVideos();
  let latestCategories: LearningVideoCategoryRecord[] = mergeLearningVideoCategories(
    readCachedCategories(),
    readCachedDeletedStarterCategories()
  );

  const compute = () => mergeLearningVideos(latestDocs, false, deletedStarterIds, latestCategories);

  return createSharedMulticastSubscription<LearningVideoRecord[]>({
    key: 'learningVideos:items:published',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const unsubCats = subscribeToLearningVideoCategories((cats) => {
        latestCategories = cats;
        emit(compute());
      });

      const q = query(
        collection(db, LEARNING_VIDEOS_COLLECTION),
        where('publicationStatus', '==', 'published')
      );

      const unsubVideos = onSnapshot(
        q,
        (snapshot) => {
          const docs: LearningVideoRecord[] = [];
          let nextDeleted = [...deletedStarterIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === LEARNING_VIDEO_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterVideoIds)
                ? raw.deletedStarterVideoIds.filter((x): x is string => typeof x === 'string')
                : [];
              writeCachedDeletedStarterVideos(nextDeleted);
              continue;
            }
            docs.push(mapDocToLearningVideo(d.id, raw));
          }
          deletedStarterIds = nextDeleted;
          latestDocs = docs;
          writeCachedVideos(docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('লার্নিং ভিডিও লোড করতে সাময়িক সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => {
        unsubCats();
        unsubVideos();
      };
    },
  });
}

export function subscribeToAllLearningVideosForAdmin(
  onData: (videos: LearningVideoRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: LearningVideoRecord[] = readCachedVideos();
  let deletedStarterIds: string[] = readCachedDeletedStarterVideos();
  let latestCategories: LearningVideoCategoryRecord[] = mergeLearningVideoCategories(
    readCachedCategories(),
    readCachedDeletedStarterCategories()
  );

  const compute = () => mergeLearningVideos(latestDocs, true, deletedStarterIds, latestCategories);

  return createSharedMulticastSubscription<LearningVideoRecord[]>({
    key: 'learningVideos:items:admin',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const unsubCats = subscribeToLearningVideoCategories((cats) => {
        latestCategories = cats;
        emit(compute());
      });

      const unsubVideos = onSnapshot(
        collection(db, LEARNING_VIDEOS_COLLECTION),
        (snapshot) => {
          const docs: LearningVideoRecord[] = [];
          let nextDeleted = [...deletedStarterIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === LEARNING_VIDEO_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterVideoIds)
                ? raw.deletedStarterVideoIds.filter((x): x is string => typeof x === 'string')
                : [];
              writeCachedDeletedStarterVideos(nextDeleted);
              continue;
            }
            docs.push(mapDocToLearningVideo(d.id, raw));
          }
          deletedStarterIds = nextDeleted;
          latestDocs = docs;
          writeCachedVideos(docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('অ্যাডমিন লার্নিং ভিডিও ডেটা লোড করতে সাময়িক সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => {
        unsubCats();
        unsubVideos();
      };
    },
  });
}

/**
 * Safe cursor-paginated Learning Videos loader (0 data loss, 0 composite index changes).
 */
export async function fetchLearningVideosPage(params?: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  publishedOnly?: boolean;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<LearningVideoRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params?.pageSize, 50, 10, 100);
  const cursorDoc = params?.cursorDoc ?? null;
  const publishedOnly = params?.publishedOnly !== false;
  const cacheKey = `learningVideos:page:${publishedOnly ? 'pub' : 'all'}:${safePageSize}:${cursorDoc?.id || 'first'}`;

  if (params?.forceRefresh) {
    learningVideosPagePublicCache.invalidatePrefix('learningVideos:page:');
  } else {
    const cached = learningVideosPagePublicCache.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  if (isQuotaCircuitOpen()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: true,
    };
  }

  return learningVideosReadCoalescer.coalesce(cacheKey, async () => {
    const colRef = collection(db, LEARNING_VIDEOS_COLLECTION);
    const q = publishedOnly
      ? cursorDoc
        ? query(
            colRef,
            where('publicationStatus', '==', 'published'),
            startAfter(cursorDoc),
            limit(safePageSize + 1)
          )
        : query(colRef, where('publicationStatus', '==', 'published'), limit(safePageSize + 1))
      : cursorDoc
        ? query(colRef, orderBy('createdAt', 'desc'), startAfter(cursorDoc), limit(safePageSize + 1))
        : query(colRef, orderBy('createdAt', 'desc'), limit(safePageSize + 1));

    try {
      const snap = await getDocs(q);
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snap.docs, safePageSize);
      const items = pageDocs
        .map((docSnap) => {
          if (docSnap.id === LEARNING_VIDEO_META_REGISTRY_DOC_ID) return null;
          return mapDocToLearningVideo(docSnap.id, docSnap.data() as Record<string, unknown>);
        })
        .filter((x): x is LearningVideoRecord => x !== null);
      const result: CursorPageResult<LearningVideoRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        nextCursor,
        hasMore,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      learningVideosPagePublicCache.set(cacheKey, result);
      return result;
    } catch (error) {
      if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
        return {
          items: [],
          nextCursor: null,
          hasMore: false,
          pageSize: safePageSize,
          fromCache: false,
          quotaBlocked: true,
        };
      }
      throw error;
    }
  });
}

// ============================================================================
// ADMIN CATEGORY CRUD OPERATIONS
// ============================================================================

export interface AdminSaveLearningVideoCategoryInput {
  categoryId?: string;
  name: string;
  description?: string;
  displayOrder: number;
  isActive: boolean;
  isStarterSeed?: boolean;
  createdAt?: string;
}

export async function adminSaveLearningVideoCategory(
  input: AdminSaveLearningVideoCategoryInput
): Promise<LearningVideoCategoryRecord> {
  const cleanName = clampString(input.name, 160);
  if (cleanName.length < 2) {
    throw new Error('ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }

  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };
  const nowIso = new Date().toISOString();

  const categoryId =
    input.categoryId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.categoryId)
      ? input.categoryId
      : sanitizeLearningVideoDocId('lvcat', cleanName);

  const starterMatch = STARTER_LEARNING_VIDEO_CATEGORIES.find((c) => c.categoryId === categoryId);
  const orderVal = Number(input.displayOrder);

  const payload: LearningVideoCategoryRecord = {
    categoryId,
    name: cleanName,
    description: clampString(input.description, 500),
    displayOrder: Number.isFinite(orderVal) ? Math.min(1000, Math.max(1, Math.round(orderVal))) : 1,
    isActive: Boolean(input.isActive),
    isStarterSeed: Boolean(input.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: clampString(actor.uid, 128),
    updatedByEmail: clampString(actor.email, 180),
    createdAt: input.createdAt || starterMatch?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, LEARNING_VIDEO_CATEGORIES_COLLECTION, categoryId), payload);
    if (payload.isStarterSeed) {
      const nextDeleted = readCachedDeletedStarterCategories().filter((id) => id !== categoryId);
      writeCachedDeletedStarterCategories(nextDeleted);
    }
    return payload;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch('/api/admin/learning-videos/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ category: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ক্যাটাগরি সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
    return payload;
  }
}

export async function adminToggleLearningVideoCategoryActive(
  category: LearningVideoCategoryRecord
): Promise<LearningVideoCategoryRecord> {
  return adminSaveLearningVideoCategory({
    ...category,
    isActive: !category.isActive,
  });
}

export async function adminDeleteLearningVideoCategory(
  category: LearningVideoCategoryRecord,
  videosInThisCategory: LearningVideoRecord[],
  options?: {
    confirmedByAdmin?: boolean;
    reassignToCategory?: LearningVideoCategoryRecord | null;
  }
): Promise<void> {
  if (videosInThisCategory.length > 0 && !options?.confirmedByAdmin) {
    throw new Error(
      `এই ক্যাটাগরির অধীনে ${videosInThisCategory.length}টি ভিডিও রয়েছে। ভিডিওগুলোর নিরাপত্তা নিশ্চিত করতে অনুগ্রহ করে নিশ্চিতকরণ ডায়ালগ থেকে অনুমোদন দিন।`
    );
  }

  // Reassign videos safely if a fallback category is provided so zero video data is ever lost
  if (videosInThisCategory.length > 0 && options?.reassignToCategory) {
    const targetCat = options.reassignToCategory;
    for (const vid of videosInThisCategory) {
      await adminSaveLearningVideo({
        ...vid,
        categoryId: targetCat.categoryId,
        categoryName: targetCat.name,
      });
    }
  }

  const isStarter = STARTER_LEARNING_VIDEO_CATEGORIES.some(
    (c) => c.categoryId === category.categoryId
  );
  const user = auth.currentUser;
  const actorEmail = user?.email || 'smhasibur01324@gmail.com';
  const nowIso = new Date().toISOString();

  try {
    if (isStarter) {
      const nextDeleted = Array.from(
        new Set([...readCachedDeletedStarterCategories(), category.categoryId])
      );
      writeCachedDeletedStarterCategories(nextDeleted);
      await setDoc(
        doc(db, LEARNING_VIDEO_CATEGORIES_COLLECTION, LEARNING_VIDEO_META_REGISTRY_DOC_ID),
        {
          categoryId: LEARNING_VIDEO_META_REGISTRY_DOC_ID,
          name: 'System Category Registry',
          description: 'System registry for starter categories state.',
          displayOrder: 999,
          isActive: false,
          deletedStarterCategoryIds: nextDeleted,
          updatedByUid: user?.uid || 'admin',
          updatedByEmail: actorEmail,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );
    } else {
      await deleteDoc(doc(db, LEARNING_VIDEO_CATEGORIES_COLLECTION, category.categoryId));
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch(
      `/api/admin/learning-videos/categories/${encodeURIComponent(category.categoryId)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isStarter }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ক্যাটাগরি মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
  }
}

// ============================================================================
// ADMIN VIDEO CRUD, PUBLISH/UNPUBLISH & REORDER OPERATIONS
// ============================================================================

export interface AdminSaveLearningVideoInput {
  videoId?: string;
  title: string;
  categoryId: string;
  categoryName: string;
  videoUrl: string;
  thumbnailUrl?: string;
  description?: string;
  duration?: string;
  keyTimestamps?: LearningVideoTimestampItem[];
  displayOrder: number;
  publicationStatus: 'published' | 'unpublished';
  isStarterSeed?: boolean;
  createdAt?: string;
}

export function buildLearningVideoFirestorePayload(
  input: AdminSaveLearningVideoInput,
  actor: { uid: string; email: string }
): LearningVideoRecord {
  const cleanTitle = clampString(input.title, 240);
  if (cleanTitle.length < 2) {
    throw new Error('ভিডিওর শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }

  const cleanCatId = clampString(input.categoryId, 128);
  if (!cleanCatId) {
    throw new Error('ভিডিওর জন্য একটি ক্যাটাগরি নির্বাচন করা আবশ্যক।');
  }

  const embedInfo = resolveVideoEmbedInfo(input.videoUrl);
  if (!embedInfo.isValid) {
    throw new Error(embedInfo.errorMessageBn || 'ভিডিওর URL সঠিক নয়।');
  }

  const thumbValidation = validateThumbnailUrlSafe(input.thumbnailUrl);
  if (!thumbValidation.isValid) {
    throw new Error(thumbValidation.errorMessageBn || 'Thumbnail URL সঠিক নয়।');
  }

  const nowIso = new Date().toISOString();
  const videoId =
    input.videoId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.videoId)
      ? input.videoId
      : sanitizeLearningVideoDocId('lv', cleanTitle);

  const starterMatch = STARTER_LEARNING_VIDEOS.find((v) => v.videoId === videoId);
  const orderVal = Number(input.displayOrder);

  const finalThumbnail =
    thumbValidation.cleanThumbnailUrl ||
    embedInfo.autoThumbnailUrl ||
    starterMatch?.thumbnailUrl ||
    'https://picsum.photos/seed/alfatiha-learning-video/800/450';

  return {
    videoId,
    title: cleanTitle,
    categoryId: cleanCatId,
    categoryName: clampString(input.categoryName, 160) || 'সাধারণ ক্যাটাগরি',
    videoUrl: embedInfo.cleanVideoUrl,
    embedUrl: embedInfo.embedUrl,
    embedType: embedInfo.embedType,
    thumbnailUrl: finalThumbnail,
    description: clampString(input.description, 2000),
    duration:
      clampString(input.duration ?? starterMatch?.duration, 60) || '০৫:০০ মিনিট',
    keyTimestamps: sanitizeKeyTimestamps(input.keyTimestamps ?? starterMatch?.keyTimestamps),
    displayOrder: Number.isFinite(orderVal) ? Math.min(1000, Math.max(1, Math.round(orderVal))) : 1,
    publicationStatus: input.publicationStatus === 'unpublished' ? 'unpublished' : 'published',
    isStarterSeed: Boolean(input.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: clampString(actor.uid, 128),
    updatedByEmail: clampString(actor.email, 180),
    createdAt: input.createdAt || starterMatch?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

export async function adminSaveLearningVideo(
  input: AdminSaveLearningVideoInput
): Promise<LearningVideoRecord> {
  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };

  const payload = buildLearningVideoFirestorePayload(input, actor);

  try {
    await setDoc(doc(db, LEARNING_VIDEOS_COLLECTION, payload.videoId), payload);
    if (payload.isStarterSeed) {
      const nextDeleted = readCachedDeletedStarterVideos().filter((id) => id !== payload.videoId);
      writeCachedDeletedStarterVideos(nextDeleted);
    }
    return payload;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch('/api/admin/learning-videos/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ video: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ভিডিও সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
    return payload;
  }
}

export async function adminToggleLearningVideoPublishStatus(
  video: LearningVideoRecord
): Promise<LearningVideoRecord> {
  const nextStatus = video.publicationStatus === 'published' ? 'unpublished' : 'published';
  return adminSaveLearningVideo({
    ...video,
    publicationStatus: nextStatus,
  });
}

export async function adminReorderLearningVideos(
  reorderedVideos: LearningVideoRecord[]
): Promise<void> {
  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };
  const nowIso = new Date().toISOString();

  const payloads: LearningVideoRecord[] = reorderedVideos.map((video, index) => ({
    ...video,
    displayOrder: index + 1,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    updatedAt: nowIso,
  }));

  try {
    const CHUNK = 25;
    for (let i = 0; i < payloads.length; i += CHUNK) {
      const batch = writeBatch(db);
      payloads.slice(i, i + CHUNK).forEach((updated) => {
        batch.set(doc(db, LEARNING_VIDEOS_COLLECTION, updated.videoId), updated);
      });
      await batch.commit();
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    for (const item of payloads) {
      const res = await fetch('/api/admin/learning-videos/items', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ video: item }),
      });
      if (!res.ok) {
        throw new Error('ভিডিওর ক্রম (Order) সংরক্ষণ করতে ব্যর্থ হয়েছে।');
      }
    }
  }
}

export async function adminDeleteLearningVideo(video: LearningVideoRecord): Promise<void> {
  const isStarter = STARTER_LEARNING_VIDEOS.some((v) => v.videoId === video.videoId);
  const user = auth.currentUser;
  const actorEmail = user?.email || 'smhasibur01324@gmail.com';
  const nowIso = new Date().toISOString();

  try {
    if (isStarter) {
      const nextDeleted = Array.from(
        new Set([...readCachedDeletedStarterVideos(), video.videoId])
      );
      writeCachedDeletedStarterVideos(nextDeleted);
      await setDoc(doc(db, LEARNING_VIDEOS_COLLECTION, LEARNING_VIDEO_META_REGISTRY_DOC_ID), {
        videoId: LEARNING_VIDEO_META_REGISTRY_DOC_ID,
        title: 'Learning Video Registry',
        categoryId: 'cat-operations',
        categoryName: 'Operations',
        videoUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
        embedUrl: 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0',
        embedType: 'youtube',
        thumbnailUrl: 'https://picsum.photos/seed/alfatiha-registry/800/450',
        description: 'System registry for starter learning videos.',
        duration: '01:00',
        keyTimestamps: [],
        displayOrder: 999,
        publicationStatus: 'published',
        deletedStarterVideoIds: nextDeleted,
        updatedByUid: user?.uid || 'admin',
        updatedByEmail: actorEmail,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      await deleteDoc(doc(db, LEARNING_VIDEOS_COLLECTION, video.videoId));
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch(
      `/api/admin/learning-videos/items/${encodeURIComponent(video.videoId)}`,
      {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isStarter }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'ভিডিও মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
  }
}
