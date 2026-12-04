import type {
  FreelancingCategoryBanner,
  FreelancingPackageOption,
} from '../types/commerce.ts';

export const FREELANCING_STARTER_REGISTRY_DOC_ID = 'flccat-meta-registry';

// ============================================================================
// 4 CORE MANAGEABLE FREELANCING HUB CATEGORIES
// ============================================================================

export const STARTER_FREELANCING_CATEGORIES: ReadonlyArray<{
  categoryId: string;
  nameBn: string;
  nameEn: string;
  slug: string;
  description: string;
  orderIndex: number;
  banner: FreelancingCategoryBanner;
}> = [
  {
    categoryId: 'flc-cat-digital-products',
    nameBn: 'ডিজিটাল প্রোডাক্টস',
    nameEn: 'Digital Products',
    slug: 'digital-products',
    description:
      'ChatGPT Plus, Claude Pro, Canva Pro, Google Gemini, AI Tools এবং প্রিমিয়াম Software Subscriptions।',
    orderIndex: 1,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'প্রিমিয়াম AI টুলস ও ডিজিটাল প্রোডাক্টস সাবস্ক্রিপশন',
      titleEn: 'Digital Products & AI Subscriptions',
      subtitleBn:
        'ChatGPT Plus, Claude Pro, Canva Pro, Google Gemini ও অফিসিয়াল সফটওয়্যার সাবস্ক্রিপশন তাৎক্ষণিক ডেলিভারিতে',
      ctaLabelBn: 'সাবস্ক্রিপশন প্যাক দেখুন',
      actionType: 'none',
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'flc-cat-smm-services',
    nameBn: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    nameEn: 'Social Media Marketing (SMM)',
    slug: 'social-media-marketing-smm',
    description:
      'Facebook Page Followers, Facebook Page Likes, Instagram Followers, YouTube Subscribers, YouTube Views ও অন্যান্য SMM সার্ভিস।',
    orderIndex: 2,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM) ও পেইজ গ্রোথ সার্ভিস',
      titleEn: 'Social Media Marketing (SMM)',
      subtitleBn:
        'Facebook Page Followers, Page Likes, Instagram Followers, YouTube Subscribers ও Video Views ভেরিফায়েড গ্রোথ প্যাক',
      ctaLabelBn: 'SMM প্যাকেজ দেখুন',
      actionType: 'none',
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'flc-cat-page-design',
    nameBn: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস',
    nameEn: 'Page Design & Creative Services',
    slug: 'page-design-creative-services',
    description:
      'Facebook Page Design, Facebook Cover Design, Logo Design, Social Media Post Design, Business Banner Design ও পোস্ট ডিজাইন বান্ডেল।',
    orderIndex: 3,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1626785774573-4b799315345d?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'পেইজ ডিজাইন, লোগো ও ক্রিয়েটিভ ব্র্যান্ডিং সার্ভিস',
      titleEn: 'Page Design & Creative Services',
      subtitleBn:
        'আপনার অনলাইন বিজনেসের জন্য প্রফেশনাল Facebook Page Design, Cover, Logo, Social Post ও Business Banner ডিজাইন',
      ctaLabelBn: 'ক্রিয়েটিভ সার্ভিস দেখুন',
      actionType: 'none',
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'flc-cat-other-digital',
    nameBn: 'অন্যান্য ডিজিটাল সার্ভিস',
    nameEn: 'Other Digital Services',
    slug: 'other-digital-services',
    description:
      'Domain Verification, E-commerce Pixel Setup, Technical Consultation এবং অ্যাডমিন কর্তৃক যুক্ত সকল টেকনিক্যাল ডিজিটাল সার্ভিস।',
    orderIndex: 4,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'ডোমেইন ভেরিফিকেশন, পিক্সেল সেটআপ ও টেকনিক্যাল কনসালটেশন',
      titleEn: 'Other Digital Services',
      subtitleBn:
        'ই-কমার্স ও ড্রপশিপিং ব্যবসার জন্য Domain Verification, Meta Pixel Setup ও এক্সপার্ট টেকনিক্যাল সহায়তা',
      ctaLabelBn: 'টেকনিক্যাল সার্ভিস দেখুন',
      actionType: 'none',
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
] as const;

// ============================================================================
// STARTER FREELANCING HUB DIGITAL PRODUCTS & SERVICES CATALOG (ALL 4 CATEGORIES)
// ============================================================================

function buildDigitalProductPosterDataUri(config: {
  topTitle: string;
  brandTitle: string;
  subBadge: string;
  accentHex: string;
  secondaryHex: string;
  bgStyle?: 'dark' | 'light';
  iconText: string;
  footerLeft?: string;
  footerRight?: string;
}): string {
  const isLight = config.bgStyle === 'light';
  const bgStart = isLight ? '#FFFFFF' : '#050816';
  const bgEnd = isLight ? '#FFF7ED' : '#0B132B';
  const textPrimary = isLight ? '#1E293B' : '#FFFFFF';
  const textSecondary = isLight ? '#EA580C' : config.accentHex;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bgStart}" />
        <stop offset="100%" stop-color="${bgEnd}" />
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="42%" r="48%">
        <stop offset="0%" stop-color="${config.accentHex}" stop-opacity="${isLight ? '0.22' : '0.45'}" />
        <stop offset="60%" stop-color="${config.secondaryHex}" stop-opacity="${isLight ? '0.08' : '0.18'}" />
        <stop offset="100%" stop-color="${bgEnd}" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="badgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${config.accentHex}" />
        <stop offset="100%" stop-color="${config.secondaryHex}" />
      </linearGradient>
    </defs>
    <rect width="600" height="600" fill="url(#bg)" />
    <circle cx="300" cy="255" r="260" fill="url(#glow)" />
    <rect x="24" y="24" width="552" height="552" rx="28" fill="none" stroke="${config.accentHex}" stroke-opacity="0.28" stroke-width="2" />
    <text x="300" y="76" text-anchor="middle" fill="${textPrimary}" font-family="system-ui, sans-serif" font-size="28" font-weight="900" letter-spacing="1.5">${config.topTitle}</text>
    <rect x="135" y="96" width="330" height="34" rx="17" fill="${config.accentHex}" fill-opacity="0.18" stroke="${config.accentHex}" stroke-opacity="0.5" />
    <text x="300" y="119" text-anchor="middle" fill="${textSecondary}" font-family="system-ui, sans-serif" font-size="16" font-weight="800">${config.subBadge}</text>
    <rect x="195" y="158" width="210" height="190" rx="42" fill="url(#badgeGrad)" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="3" />
    <text x="300" y="268" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, sans-serif" font-size="54" font-weight="900">${config.iconText}</text>
    <text x="300" y="396" text-anchor="middle" fill="${textPrimary}" font-family="system-ui, sans-serif" font-size="30" font-weight="900">${config.brandTitle}</text>
    <rect x="44" y="432" width="244" height="68" rx="14" fill="${isLight ? '#0F172A' : '#111827'}" fill-opacity="0.9" stroke="${config.accentHex}" stroke-opacity="0.4" />
    <text x="166" y="463" text-anchor="middle" fill="#FBBF24" font-family="system-ui, sans-serif" font-size="16" font-weight="800">${config.footerLeft || '100% OFFICIAL'}</text>
    <text x="166" y="486" text-anchor="middle" fill="#E2E8F0" font-family="system-ui, sans-serif" font-size="13" font-weight="600">VERIFIED ACCESS</text>
    <rect x="312" y="432" width="244" height="68" rx="14" fill="${isLight ? '#0F172A' : '#111827'}" fill-opacity="0.9" stroke="${config.accentHex}" stroke-opacity="0.4" />
    <text x="434" y="463" text-anchor="middle" fill="#38BDF8" font-family="system-ui, sans-serif" font-size="16" font-weight="800">${config.footerRight || 'INSTANT DELIVERY'}</text>
    <text x="434" y="486" text-anchor="middle" fill="#E2E8F0" font-family="system-ui, sans-serif" font-size="13" font-weight="600">FULL WARRANTY</text>
    <rect x="44" y="520" width="512" height="36" rx="10" fill="${config.accentHex}" />
    <text x="300" y="544" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, sans-serif" font-size="16" font-weight="900" letter-spacing="1">PREMIUM DIGITAL PRODUCT · AL FATIHA</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const STARTER_FREELANCING_ITEMS: ReadonlyArray<{
  itemId: string;
  categoryId: string;
  categoryName: string;
  name: string;
  shortDescription: string;
  description: string;
  imageUrl: string;
  galleryUrls?: string[];
  regularPriceBdt: number;
  sellingPriceBdt: number;
  resellerPriceBdt: number;
  displayOrder: number;
  featured: boolean;
  deliveryNote: string;
  fulfillmentInstructions: string;
  packages: FreelancingPackageOption[];
}> = [
  // SCREENSHOT SHOWCASE ITEMS (1 TO 12)
  {
    itemId: 'flc-google-ai-pro-18m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'GOOGLE AI PRO + 18 Months personal',
    shortDescription: 'Google Gemini Advanced + 2TB Cloud Storage + Google AI Pro ১৮ মাসের পার্সোনাল সাবস্ক্রিপশন।',
    description:
      'আপনার নিজস্ব পার্সোনাল জিমেইলে Google AI Pro (Gemini Advanced + 2TB Google One Cloud Storage + NotebookLM Plus + Workspace AI) ১৮ মাসের পূর্ণাঙ্গ অফিসিয়াল সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'GOOGLE AI PRO',
      brandTitle: 'Gemini Advanced',
      subBadge: '18 MONTHS PERSONAL',
      accentHex: '#3B82F6',
      secondaryHex: '#8B5CF6',
      iconText: '✦ AI',
      footerLeft: '2TB STORAGE',
      footerRight: '18 MONTHS PRO',
    }),
    regularPriceBdt: 1800,
    sellingPriceBdt: 1350,
    resellerPriceBdt: 1350,
    displayOrder: 1,
    featured: true,
    deliveryNote: 'আপনার পার্সোনাল Gmail ঠিকানা প্রদান করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্ম হওয়ার ৩০-৬০ মিনিটের মধ্যে আপনার জিমেইলে ১৮ মাসের Google AI Pro অ্যাক্টিভেশন সম্পন্ন হবে।',
    packages: [
      {
        packageId: 'pkg-gaipro-18m',
        label: '১৮ মাস পার্সোনাল অ্যাক্সেস (18 Months Personal)',
        durationLabel: '18 Months',
        regularPriceBdt: 1800,
        sellingPriceBdt: 1350,
        resellerPriceBdt: 1350,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-google-ai-antigravity',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'GOOGLE AI PRO + ANTIGRAVITY...',
    shortDescription: 'Google AI Pro + Antigravity Coding & Research Agent প্রিমিয়াম পার্সোনাল সাবস্ক্রিপশন।',
    description:
      'Google AI Pro, Gemini 2.5 Pro, Deep Research এবং Antigravity AI কোডিং ও অটোমেশন টুলসের অফিসিয়াল পার্সোনাল অ্যাক্সেস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'ANTIGRAVITY',
      brandTitle: 'Gemini + AI Pro',
      subBadge: 'PERSONAL ACCESS',
      accentHex: '#6366F1',
      secondaryHex: '#EC4899',
      iconText: '✦ PRO',
      footerLeft: 'GEMINI PRO',
      footerRight: 'ANTIGRAVITY',
    }),
    regularPriceBdt: 900,
    sellingPriceBdt: 600,
    resellerPriceBdt: 600,
    displayOrder: 2,
    featured: true,
    deliveryNote: 'আপনার জিমেইল ঠিকানা প্রদান করুন।',
    fulfillmentInstructions: '৩০-৬০ মিনিটের মধ্যে সরাসরি আপনার অ্যাকাউন্টে অ্যাক্টিভেশন দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-antigravity-1m',
        label: '১ মাস পার্সোনাল প্রো (1 Month Personal)',
        durationLabel: '1 Month',
        regularPriceBdt: 900,
        sellingPriceBdt: 600,
        resellerPriceBdt: 600,
        enabled: true,
      },
      {
        packageId: 'pkg-antigravity-18m',
        label: '১৮ মাস পার্সোনাল প্রো (18 Months Personal)',
        durationLabel: '18 Months',
        regularPriceBdt: 1800,
        sellingPriceBdt: 1350,
        resellerPriceBdt: 1350,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-claude-ai-personal-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Claude ai Pro Personal (1months)',
    shortDescription: 'Anthropic Claude AI Pro (Claude 3.7 Sonnet & Opus) ১ মাসের অফিসিয়াল পার্সোনাল সাবস্ক্রিপশন।',
    description:
      'আপনার নিজস্ব ইমেইলে ১০০% প্রাইভেট ও অফিসিয়াল Claude AI Pro Personal (1 Month) সাবস্ক্রিপশন—কোডিং, কপিরাইটিং এবং অ্যাডভান্সড রিসার্চের সেরা প্রিমিয়াম টুল।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CLAUDE AI',
      brandTitle: 'Claude AI Pro',
      subBadge: 'PERSONAL 1 MONTH',
      accentHex: '#EA580C',
      secondaryHex: '#D97706',
      bgStyle: 'light',
      iconText: '✺ AI',
      footerLeft: 'PRIVATE EMAIL',
      footerRight: '5X MORE USAGE',
    }),
    regularPriceBdt: 3800,
    sellingPriceBdt: 3400,
    resellerPriceBdt: 3400,
    displayOrder: 3,
    featured: true,
    deliveryNote: 'আপনার পার্সোনাল ইমেইল ঠিকানা দিন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০-৬০ মিনিটের মধ্যে পার্সোনাল অ্যাকাউন্ট অ্যাক্টিভেট করে দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-claude-pers-1m',
        label: '১ মাস পার্সোনাল অ্যাক্সেস (1 Month Personal)',
        durationLabel: '1 Month',
        regularPriceBdt: 3800,
        sellingPriceBdt: 3400,
        resellerPriceBdt: 3400,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-freepik-premium',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Freepik Premium',
    shortDescription: 'গ্রাফিক ডিজাইনারদের জন্য আনলিমিটেড PSD, Vector, AI Image ও প্রিমিয়াম অ্যাসেট ডাউনলোড সাবস্ক্রিপশন।',
    description:
      'Freepik Premium সাবস্ক্রিপশনের মাধ্যমে লক্ষ লক্ষ প্রিমিয়াম ভেক্টর, PSD ফাইল, স্টক ফটো, আইকন এবং AI ইমেজ জেনারেটর আনলিমিটেড ব্যবহার করুন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'FREEPIK',
      brandTitle: 'Freepik Premium',
      subBadge: 'UNLIMITED ASSETS',
      accentHex: '#2563EB',
      secondaryHex: '#06B6D4',
      iconText: 'FP',
      footerLeft: 'PSD & VECTORS',
      footerRight: 'AI GENERATOR',
    }),
    regularPriceBdt: 900,
    sellingPriceBdt: 650,
    resellerPriceBdt: 650,
    displayOrder: 4,
    featured: true,
    deliveryNote: 'আপনার ইমেইল ঠিকানা অথবা হোয়াটসঅ্যাপ নম্বর প্রদান করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০ মিনিটের মধ্যে প্রিমিয়াম অ্যাক্সেস প্রদান করা হবে।',
    packages: [
      {
        packageId: 'pkg-freepik-1m',
        label: '১ মাস প্রিমিয়াম অ্যাক্সেস (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 900,
        sellingPriceBdt: 650,
        resellerPriceBdt: 650,
        enabled: true,
      },
      {
        packageId: 'pkg-freepik-1y',
        label: '১ বছর প্রিমিয়াম অ্যাক্সেস (12 Months)',
        durationLabel: '12 Months',
        regularPriceBdt: 4200,
        sellingPriceBdt: 3200,
        resellerPriceBdt: 3200,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-spotify-premium-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Spotify Premium Personal (1months)',
    shortDescription: 'অ্যাড-ফ্রি মিউজিক, অফলাইন ডাউনলোড ও হাই-কোয়ালিটি অডিও স্ট্রিমিংয়ের জন্য Spotify Premium পার্সোনাল প্যাক।',
    description:
      'আপনার নিজস্ব ইমেইলে Spotify Premium Personal (1 Month) সাবস্ক্রিপশন—বিজ্ঞাপনমুক্ত গান, অফলাইন ডাউনলোড এবং আনলিমিটেড স্কিপ সুবিধা।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'SPOTIFY',
      brandTitle: 'Spotify Premium',
      subBadge: 'PERSONAL 1 MONTH',
      accentHex: '#10B981',
      secondaryHex: '#059669',
      iconText: '♫',
      footerLeft: 'AD-FREE MUSIC',
      footerRight: 'OFFLINE PLAY',
    }),
    regularPriceBdt: 600,
    sellingPriceBdt: 450,
    resellerPriceBdt: 450,
    displayOrder: 5,
    featured: false,
    deliveryNote: 'আপনার Spotify অ্যাকাউন্টের ইমেইল দিন।',
    fulfillmentInstructions: '৩০ মিনিটের মধ্যে আপনার পার্সোনাল অ্যাকাউন্টে প্রিমিয়াম চালু করে দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-spotify-1m',
        label: '১ মাস পার্সোনাল প্রিমিয়াম (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 600,
        sellingPriceBdt: 450,
        resellerPriceBdt: 450,
        enabled: true,
      },
      {
        packageId: 'pkg-spotify-3m',
        label: '৩ মাস পার্সোনাল প্রিমিয়াম (3 Months)',
        durationLabel: '3 Months',
        regularPriceBdt: 1500,
        sellingPriceBdt: 1200,
        resellerPriceBdt: 1200,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-google-meet-premium-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Google Meet Premium Personal (1months)',
    shortDescription: 'দীর্ঘ সময়ের গ্রুপ মিটিং, রেকর্ডিং ও নয়েজ ক্যান্সেলেশন সুবিধাসহ Google Meet Premium প্যাক।',
    description:
      'অনলাইন ক্লাস, ক্লায়েন্ট মিটিং ও টিম কনফারেন্সের জন্য ২৪ ঘণ্টা একটানা মিটিং, ক্লাউড রেকর্ডিং এবং ১০০+ অংশগ্রহণকারী সুবিধাসহ Google Meet Premium Personal সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'GOOGLE MEET',
      brandTitle: 'Meet Premium',
      subBadge: 'PERSONAL 1 MONTH',
      accentHex: '#10B981',
      secondaryHex: '#3B82F6',
      iconText: '🎥',
      footerLeft: 'HD RECORDING',
      footerRight: 'NO TIME LIMIT',
    }),
    regularPriceBdt: 950,
    sellingPriceBdt: 750,
    resellerPriceBdt: 750,
    displayOrder: 6,
    featured: false,
    deliveryNote: 'আপনার জিমেইল ঠিকানা প্রদান করুন।',
    fulfillmentInstructions: '৩০-৬০ মিনিটের মধ্যে আপনার জিমেইলে Google Meet Premium ফিচার চালু হবে।',
    packages: [
      {
        packageId: 'pkg-gmeet-1m',
        label: '১ মাস পার্সোনাল প্রিমিয়াম (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 950,
        sellingPriceBdt: 750,
        resellerPriceBdt: 750,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-prime-video-12m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Amazon Prime Video (12month)',
    shortDescription: '4K Ultra HD স্ট্রিমিং ও অফলাইন ডাউনলোডসহ ১২ মাসের অফিসিয়াল Amazon Prime Video সাবস্ক্রিপশন।',
    description:
      'টিভিতে, মোবাইলে বা ল্যাপটপে 4K Ultra HD মুভি ও ওয়েব সিরিজ দেখার জন্য ১২ মাসের সম্পূর্ণ ওয়ারেন্টিযুক্ত Amazon Prime Video সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'PRIME VIDEO',
      brandTitle: 'prime video',
      subBadge: '12 MONTHS PACK',
      accentHex: '#0EA5E9',
      secondaryHex: '#2563EB',
      iconText: '▶ 4K',
      footerLeft: '12 MONTHS',
      footerRight: 'FULL WARRANTY',
    }),
    regularPriceBdt: 2400,
    sellingPriceBdt: 1850,
    resellerPriceBdt: 1850,
    displayOrder: 7,
    featured: true,
    deliveryNote: 'আপনার ইমেইল বা হোয়াটসঅ্যাপ নম্বর দিন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০ মিনিটের মধ্যে লগইন অ্যাক্সেস প্রদান করা হবে।',
    packages: [
      {
        packageId: 'pkg-prime-12m',
        label: '১২ মাস ফুল ওয়ারেন্টি প্যাক (12 Months)',
        durationLabel: '12 Months',
        regularPriceBdt: 2400,
        sellingPriceBdt: 1850,
        resellerPriceBdt: 1850,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-prime-video-6m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Amazon Prime Video (6month)',
    shortDescription: '4K Ultra HD স্ট্রিমিং সুবিধাসহ ৬ মাসের অফিসিয়াল Amazon Prime Video সাবস্ক্রিপশন।',
    description:
      'স্মার্ট টিভি, পিসি ও স্মার্টফোনে নির্বিঘ্নে স্ট্রিমিংয়ের জন্য ৬ মাসের গ্যারান্টিযুক্ত Amazon Prime Video সাবস্ক্রিপশন প্যাক।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'PRIME VIDEO',
      brandTitle: 'prime video',
      subBadge: '6 MONTHS PACK',
      accentHex: '#0284C7',
      secondaryHex: '#1D4ED8',
      iconText: '▶ HD',
      footerLeft: '6 MONTHS',
      footerRight: '4K STREAMING',
    }),
    regularPriceBdt: 1600,
    sellingPriceBdt: 1250,
    resellerPriceBdt: 1250,
    displayOrder: 8,
    featured: false,
    deliveryNote: 'আপনার ইমেইল বা হোয়াটসঅ্যাপ নম্বর দিন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০ মিনিটের মধ্যে ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-prime-6m',
        label: '৬ মাস ওয়ারেন্টি প্যাক (6 Months)',
        durationLabel: '6 Months',
        regularPriceBdt: 1600,
        sellingPriceBdt: 1250,
        resellerPriceBdt: 1250,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-prime-video-3m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Amazon Prime Video (3month)',
    shortDescription: '৩ মাসের অফিসিয়াল Amazon Prime Video 4K Ultra HD সাবস্ক্রিপশন প্যাক।',
    description:
      'সব ডিভাইসে সাপোর্টসহ ৩ মাসের অফিসিয়াল Amazon Prime Video প্রিমিয়াম স্ট্রিমিং অ্যাক্সেস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'PRIME VIDEO',
      brandTitle: 'prime video',
      subBadge: '3 MONTHS PACK',
      accentHex: '#38BDF8',
      secondaryHex: '#2563EB',
      iconText: '▶ 3M',
      footerLeft: '3 MONTHS',
      footerRight: 'ALL DEVICES',
    }),
    regularPriceBdt: 950,
    sellingPriceBdt: 750,
    resellerPriceBdt: 750,
    displayOrder: 9,
    featured: false,
    deliveryNote: 'আপনার ইমেইল বা হোয়াটসঅ্যাপ নম্বর দিন।',
    fulfillmentInstructions: '৩০ মিনিটের মধ্যে অ্যাক্সেস ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-prime-3m',
        label: '৩ মাস প্রিমিয়াম প্যাক (3 Months)',
        durationLabel: '3 Months',
        regularPriceBdt: 950,
        sellingPriceBdt: 750,
        resellerPriceBdt: 750,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-prime-video-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Amazon Prime Video (1months)',
    shortDescription: '১ মাসের অফিসিয়াল Amazon Prime Video 4K Ultra HD সাবস্ক্রিপশন প্যাক।',
    description:
      'সাশ্রয়ী মূল্যে ১ মাসের অফিসিয়াল Amazon Prime Video প্রিমিয়াম সাবস্ক্রিপশন ও তাৎক্ষণিক ডেলিভারি।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'PRIME VIDEO',
      brandTitle: 'prime video',
      subBadge: '1 MONTH PACK',
      accentHex: '#0EA5E9',
      secondaryHex: '#1E40AF',
      iconText: '▶ 1M',
      footerLeft: '1 MONTH',
      footerRight: 'INSTANT ACCESS',
    }),
    regularPriceBdt: 500,
    sellingPriceBdt: 350,
    resellerPriceBdt: 350,
    displayOrder: 10,
    featured: false,
    deliveryNote: 'আপনার ইমেইল বা হোয়াটসঅ্যাপ নম্বর দিন।',
    fulfillmentInstructions: '৩০ মিনিটের মধ্যে অ্যাক্সেস ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-prime-1m',
        label: '১ মাস প্রিমিয়াম প্যাক (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 500,
        sellingPriceBdt: 350,
        resellerPriceBdt: 350,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-hoichoi-premium-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Hoichoi Premium Personal (1month)',
    shortDescription: 'জনপ্রিয় বাংলা ওয়েব সিরিজ ও মুভি দেখার জন্য ১ মাসের Hoichoi Premium Personal সাবস্ক্রিপশন।',
    description:
      'সকল এক্সক্লুসিভ বাংলা ওয়েব সিরিজ ও অরিজিনাল ফিল্ম HD কোয়ালিটিতে উপভোগ করতে ১ মাসের Hoichoi Premium Personal প্যাক।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'HOICHOI',
      brandTitle: 'hoichoi',
      subBadge: 'PERSONAL 1 MONTH',
      accentHex: '#EF4444',
      secondaryHex: '#B91C1C',
      iconText: 'h!',
      footerLeft: 'BANGLA ORIGINALS',
      footerRight: 'FULL HD 4K',
    }),
    regularPriceBdt: 500,
    sellingPriceBdt: 350,
    resellerPriceBdt: 350,
    displayOrder: 11,
    featured: false,
    deliveryNote: 'আপনার মোবাইল নম্বর অথবা ইমেইল দিন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০ মিনিটের মধ্যে ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-hoichoi-1m',
        label: '১ মাস পার্সোনাল প্যাক (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 500,
        sellingPriceBdt: 350,
        resellerPriceBdt: 350,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-sonyliv-premium-1m',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Sony LIV Premium Personal (1months)',
    shortDescription: 'লাইভ স্পোর্টস, UEFA Champions League, ক্রিকেট ও ওয়েব সিরিজের জন্য Sony LIV Premium সাবস্ক্রিপশন।',
    description:
      'লাইভ ফুটবল, ক্রিকেট, WWE এবং জনপ্রিয় সিরিজ দেখার জন্য ১ মাসের অফিসিয়াল Sony LIV Premium Personal সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'SONY LIV',
      brandTitle: 'SONY LIV',
      subBadge: 'PERSONAL 1 MONTH',
      accentHex: '#A855F7',
      secondaryHex: '#EC4899',
      iconText: 'LIV',
      footerLeft: 'LIVE SPORTS',
      footerRight: 'ORIGINALS HD',
    }),
    regularPriceBdt: 500,
    sellingPriceBdt: 350,
    resellerPriceBdt: 350,
    displayOrder: 12,
    featured: false,
    deliveryNote: 'আপনার ইমেইল বা হোয়াটসঅ্যাপ নম্বর প্রদান করুন।',
    fulfillmentInstructions: '৩০ মিনিটের মধ্যে Sony LIV প্রিমিয়াম অ্যাক্সেস ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-sonyliv-1m',
        label: '১ মাস পার্সোনাল প্যাক (1 Month)',
        durationLabel: '1 Month',
        regularPriceBdt: 500,
        sellingPriceBdt: 350,
        resellerPriceBdt: 350,
        enabled: true,
      },
    ],
  },

  // ADDITIONAL CORE DIGITAL PRODUCTS, AI TOOLS, SOFTWARE, SMM, PAGE DESIGN & OTHER DIGITAL SERVICES
  {
    itemId: 'flc-chatgpt-plus',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'ChatGPT Plus',
    shortDescription: 'GPT-4o, রিসার্চ, কপি-রাইটিং, ইমেজ জেনারেশন ও বিজনেস অটোমেশনের জন্য অফিসিয়াল ChatGPT Plus সাবস্ক্রিপশন।',
    description:
      'ড্রপশিপিং প্রোডাক্ট ডেসক্রিপশন, ফেসবুক অ্যাড কপি, কাস্টমার সাপোর্ট স্ক্রিপ্ট এবং ডেটা অ্যানালাইসিসের জন্য প্রিমিয়াম ChatGPT Plus অ্যাক্সেস। শেয়ার্ড এবং পার্সোনাল ইমেইল—উভয় প্যাকেজেই সার্বক্ষণিক সাপোর্ট ও গ্যারান্টিযুক্ত মেয়াদ।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CHATGPT PLUS',
      brandTitle: 'ChatGPT Plus',
      subBadge: 'OFFICIAL GPT-4o',
      accentHex: '#10B981',
      secondaryHex: '#047857',
      iconText: 'GPT',
      footerLeft: 'SHARED & PERSONAL',
      footerRight: '24/7 WARRANTY',
    }),
    galleryUrls: [
      'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1000&q=80',
      'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1000&q=80',
    ],
    regularPriceBdt: 950,
    sellingPriceBdt: 750,
    resellerPriceBdt: 550,
    displayOrder: 13,
    featured: true,
    deliveryNote: 'আপনার সক্রিয় ইমেইল ঠিকানা বা হোয়াটসঅ্যাপ নম্বর প্রদান করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্ম হওয়ার ৩০-৬০ মিনিটের মধ্যে অ্যাকাউন্ট অ্যাক্সেস ও ব্যবহারের নির্দেশনা প্রদান করা হবে।',
    packages: [
      {
        packageId: 'pkg-shared-1m',
        label: '১ মাস শেয়ার্ড অ্যাক্সেস (Shared Plus)',
        durationLabel: '1 Month',
        regularPriceBdt: 950,
        sellingPriceBdt: 750,
        resellerPriceBdt: 550,
        enabled: true,
      },
      {
        packageId: 'pkg-personal-1m',
        label: '১ মাস পার্সোনাল ইমেইল (Personal Plus)',
        durationLabel: '1 Month',
        regularPriceBdt: 2500,
        sellingPriceBdt: 2200,
        resellerPriceBdt: 1850,
        enabled: true,
      },
      {
        packageId: 'pkg-personal-3m',
        label: '৩ মাস পার্সোনাল বান্ডেল (Quarterly)',
        durationLabel: '3 Months',
        regularPriceBdt: 7200,
        sellingPriceBdt: 6300,
        resellerPriceBdt: 5250,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-claude-pro',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Claude Pro',
    shortDescription: 'উন্নত বাংলা-ইংরেজি কনটেন্ট রাইটিং, কোডিং ও প্রফেশনাল ডকুমেন্ট বিশ্লেষণের জন্য Claude Pro সাবস্ক্রিপশন।',
    description:
      'Anthropic Claude Pro (Claude 3.7 Sonnet ও Opus) সাবস্ক্রিপশন—প্রফেশনাল আর্টিকেল রাইটিং, ই-কমার্স মার্কেটিং প্ল্যান, কোডিং এবং বড় পিডিএফ বিশ্লেষণের জন্য সবচেয়ে জনপ্রিয় প্রিমিয়াম AI টুল।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CLAUDE PRO',
      brandTitle: 'Claude 3.7 Pro',
      subBadge: 'SHARED & PRIVATE',
      accentHex: '#F97316',
      secondaryHex: '#EA580C',
      iconText: '✺ PRO',
      footerLeft: 'SONNET & OPUS',
      footerRight: 'INSTANT ACCESS',
    }),
    regularPriceBdt: 1050,
    sellingPriceBdt: 850,
    resellerPriceBdt: 650,
    displayOrder: 14,
    featured: true,
    deliveryNote: 'ডেলিভারির জন্য আপনার ইমেইল ঠিকানা বা যোগাযোগের নম্বর লিখুন।',
    fulfillmentInstructions: 'অর্ডার যাচাইয়ের পর ১ ঘণ্টার মধ্যে অ্যাক্টিভেশন সম্পন্ন করা হয়।',
    packages: [
      {
        packageId: 'pkg-claude-shared-1m',
        label: '১ মাস শেয়ার্ড প্রো (Shared Pro)',
        durationLabel: '1 Month',
        regularPriceBdt: 1050,
        sellingPriceBdt: 850,
        resellerPriceBdt: 650,
        enabled: true,
      },
      {
        packageId: 'pkg-claude-personal-1m',
        label: '১ মাস প্রাইভেট অ্যাকাউন্ট (Private Pro)',
        durationLabel: '1 Month',
        regularPriceBdt: 2600,
        sellingPriceBdt: 2300,
        resellerPriceBdt: 1950,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-canva-pro',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Canva Pro',
    shortDescription: 'নিজস্ব ইমেইলে অফিসিয়াল Canva Pro প্রিমিয়াম টেমপ্লেট, ব্যাকগ্রাউন্ড রিমুভার ও ব্র্যান্ড কিট অ্যাক্সেস।',
    description:
      'সোশ্যাল মিডিয়া পোস্টার, প্রোডাক্ট ব্যানার, লোগো ও ভিডিও এডিটিংয়ের জন্য আপনার নিজস্ব ইমেইলে Canva Pro অ্যাক্টিভেশন। ১০০ মিলিয়নের বেশি প্রিমিয়াম স্টক ফটো, ফন্ট, ম্যাজিক রিসাইজ ও ব্যাকগ্রাউন্ড রিমুভার আনলক থাকবে।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CANVA PRO',
      brandTitle: 'Canva Pro',
      subBadge: 'BRAND KIT & AI TOOLS',
      accentHex: '#8B5CF6',
      secondaryHex: '#06B6D4',
      iconText: 'Canva',
      footerLeft: '100M+ ASSETS',
      footerRight: 'TEAM INVITE',
    }),
    regularPriceBdt: 250,
    sellingPriceBdt: 180,
    resellerPriceBdt: 99,
    displayOrder: 15,
    featured: true,
    deliveryNote: 'যে ইমেইলে Canva অ্যাকাউন্ট খোলা আছে সেই ইমেইল ঠিকানাটি লিখুন।',
    fulfillmentInstructions: 'আপনার ইমেইলে টিম ইনভাইটেশন লিংক পাঠানো হবে; ক্লিক করলেই সাথে সাথে Canva Pro চালু হবে।',
    packages: [
      {
        packageId: 'pkg-canva-1m',
        label: '১ মাস মেয়াদ (Monthly Pro)',
        durationLabel: '30 Days',
        regularPriceBdt: 250,
        sellingPriceBdt: 180,
        resellerPriceBdt: 99,
        enabled: true,
      },
      {
        packageId: 'pkg-canva-1y',
        label: '১ বছর মেয়াদ (Annual Pro Warranty)',
        durationLabel: '365 Days',
        regularPriceBdt: 499,
        sellingPriceBdt: 380,
        resellerPriceBdt: 199,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-google-gemini',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Google Gemini',
    shortDescription: 'Google Gemini Advanced + Google Workspace AI ও ক্লাউড প্রোডাক্টিভিটি সাবস্ক্রিপশন।',
    description:
      'গুগলের সর্বাধুনিক Gemini Advanced AI মডেল, ডকুমেন্ট ও স্প্রেডশিট অটোমেশন, ডিপ রিসার্চ এবং ২ টেরাবাইট ক্লাউড স্টোরেজ সুবিধাসহ প্রিমিয়াম সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'GEMINI ADVANCED',
      brandTitle: 'Google Gemini',
      subBadge: 'WORKSPACE AI + 2TB',
      accentHex: '#3B82F6',
      secondaryHex: '#6366F1',
      iconText: '✦ AI',
      footerLeft: '2TB STORAGE',
      footerRight: 'OFFICIAL PRO',
    }),
    regularPriceBdt: 2200,
    sellingPriceBdt: 1850,
    resellerPriceBdt: 1450,
    displayOrder: 16,
    featured: true,
    deliveryNote: 'আপনার জিমেইল ঠিকানা ও পছন্দের প্যাকেজ নোট করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০-৯০ মিনিটের মধ্যে অ্যাক্টিভেশন সম্পন্ন হবে।',
    packages: [
      {
        packageId: 'pkg-gemini-1m',
        label: '১ মাস Gemini Advanced',
        durationLabel: '1 Month',
        regularPriceBdt: 2200,
        sellingPriceBdt: 1850,
        resellerPriceBdt: 1450,
        enabled: true,
      },
      {
        packageId: 'pkg-gemini-3m',
        label: '৩ মাস প্রো বান্ডেল (3 Months)',
        durationLabel: '3 Months',
        regularPriceBdt: 6200,
        sellingPriceBdt: 5200,
        resellerPriceBdt: 4100,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-ai-tools',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'AI Tools',
    shortDescription: 'Midjourney Pro, Perplexity Pro, Cursor AI ও ElevenLabs সহ শীর্ষ AI টুলস সাবস্ক্রিপশন।',
    description:
      'ই-কমার্স প্রোডাক্ট ফটোগ্রাফি, রিসার্চ, ভয়েসওভার ও কোডিংয়ের জন্য প্রিমিয়াম AI Tools সাবস্ক্রিপশন—Midjourney Pro, Perplexity AI Pro এবং Cursor Pro আপনার প্রয়োজন অনুযায়ী বেছে নিন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'PREMIUM AI SUITE',
      brandTitle: 'AI Tools Pro',
      subBadge: 'MIDJOURNEY • CURSOR',
      accentHex: '#EC4899',
      secondaryHex: '#8B5CF6',
      iconText: 'AI+',
      footerLeft: 'PERPLEXITY PRO',
      footerRight: 'ALL-IN-ONE',
    }),
    regularPriceBdt: 1200,
    sellingPriceBdt: 990,
    resellerPriceBdt: 790,
    displayOrder: 17,
    featured: false,
    deliveryNote: 'কোন AI টুল এবং কোন ইমেইলে অ্যাক্সেস নিতে চান তা উল্লেখ করুন।',
    fulfillmentInstructions: 'নির্বাচিত প্যাকেজ অনুযায়ী ১-২ ঘণ্টার মধ্যে অ্যাকাউন্ট ক্রেডেনশিয়াল বা ইনভাইট পাঠানো হবে।',
    packages: [
      {
        packageId: 'pkg-perplexity-1m',
        label: 'Perplexity AI Pro (১ মাস)',
        durationLabel: '1 Month',
        regularPriceBdt: 1200,
        sellingPriceBdt: 990,
        resellerPriceBdt: 790,
        enabled: true,
      },
      {
        packageId: 'pkg-midjourney-1m',
        label: 'Midjourney Pro Image Gen (১ মাস)',
        durationLabel: '1 Month',
        regularPriceBdt: 1800,
        sellingPriceBdt: 1550,
        resellerPriceBdt: 1250,
        enabled: true,
      },
      {
        packageId: 'pkg-cursor-1m',
        label: 'Cursor AI Pro (১ মাস)',
        durationLabel: '1 Month',
        regularPriceBdt: 2400,
        sellingPriceBdt: 2100,
        resellerPriceBdt: 1690,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-software-subscriptions',
    categoryId: 'flc-cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Software Subscriptions',
    shortDescription: 'Microsoft 365, CapCut Pro, Adobe Creative Cloud ও Zoom Pro অফিসিয়াল সফটওয়্যার সাবস্ক্রিপশন।',
    description:
      'ব্যবসায়িক ভিডিও এডিটিং, অফিস ডকুমেন্ট ও গ্রাফিক ডিজাইনের জন্য লাইসেন্সকৃত CapCut Pro, Microsoft 365 (1TB OneDrive সহ) এবং Adobe Creative Cloud সাবস্ক্রিপশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'OFFICIAL SOFTWARE',
      brandTitle: 'CapCut & MS 365',
      subBadge: 'ADOBE CC • ZOOM PRO',
      accentHex: '#0EA5E9',
      secondaryHex: '#2563EB',
      iconText: 'PRO',
      footerLeft: 'LICENSED APPS',
      footerRight: 'PC / MAC / APP',
    }),
    regularPriceBdt: 550,
    sellingPriceBdt: 450,
    resellerPriceBdt: 350,
    displayOrder: 18,
    featured: false,
    deliveryNote: 'আপনার ইমেইল ঠিকানা ও ডিভাইসের ধরন (PC / Mobile / Mac) উল্লেখ করুন।',
    fulfillmentInstructions: 'অফিসিয়াল অ্যাক্টিভেশন বা অ্যাকাউন্ট অ্যাক্সেস ১-৩ ঘণ্টার মধ্যে ডেলিভারি দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-capcut-1m',
        label: 'CapCut Pro Video Editor (১ মাস)',
        durationLabel: '1 Month',
        regularPriceBdt: 550,
        sellingPriceBdt: 450,
        resellerPriceBdt: 350,
        enabled: true,
      },
      {
        packageId: 'pkg-ms365-1y',
        label: 'Microsoft 365 Official + 1TB (১ বছর)',
        durationLabel: '1 Year',
        regularPriceBdt: 1200,
        sellingPriceBdt: 950,
        resellerPriceBdt: 690,
        enabled: true,
      },
      {
        packageId: 'pkg-adobe-cc-1m',
        label: 'Adobe Creative Cloud All Apps (১ মাস)',
        durationLabel: '1 Month',
        regularPriceBdt: 2200,
        sellingPriceBdt: 1850,
        resellerPriceBdt: 1490,
        enabled: true,
      },
    ],
  },

  // 2. SOCIAL MEDIA MARKETING (SMM)
  {
    itemId: 'flc-fb-page-followers',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'Facebook Page Followers',
    shortDescription: 'আপনার বিজনেস ফেসবুক পেইজের বিশ্বাসযোগ্যতা ও রিচ বাড়াতে নন-ড্রপ Facebook Page Followers সার্ভিস।',
    description:
      'নতুন বা চলমান ই-কমার্স ও ড্রপশিপিং ফেসবুক পেইজের ব্র্যান্ড ভ্যালু ও গ্রাহকের আস্থা বৃদ্ধির জন্য নিরাপদ এবং স্থায়ী Facebook Page Followers প্যাকেজ। কোনো পাসওয়ার্ড বা অ্যাডমিন অ্যাক্সেসের প্রয়োজন নেই।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'FACEBOOK GROWTH',
      brandTitle: 'FB Page Followers',
      subBadge: 'NON-DROP • REFILL',
      accentHex: '#2563EB',
      secondaryHex: '#1D4ED8',
      iconText: 'FB+',
      footerLeft: 'NO PASSWORD',
      footerRight: 'ORGANIC LOOK',
    }),
    regularPriceBdt: 650,
    sellingPriceBdt: 550,
    resellerPriceBdt: 420,
    displayOrder: 19,
    featured: true,
    deliveryNote: 'আপনার Facebook Page-এর সঠিক পাবলিক URL লিংক দিন (পাসওয়ার্ড প্রয়োজন নেই)।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের পর ১২-২৪ ঘণ্টার মধ্যে ফলোয়ার বৃদ্ধি শুরু হবে এবং রিফিল গ্যারান্টি থাকবে।',
    packages: [
      {
        packageId: 'pkg-fb-fol-1k',
        label: '১,০০০ পেইজ ফলোয়ার (1K Followers)',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 650,
        sellingPriceBdt: 550,
        resellerPriceBdt: 420,
        enabled: true,
      },
      {
        packageId: 'pkg-fb-fol-5k',
        label: '৫,০০০ পেইজ ফলোয়ার (5K Followers)',
        durationLabel: '2-4 Days',
        regularPriceBdt: 2800,
        sellingPriceBdt: 2300,
        resellerPriceBdt: 1850,
        enabled: true,
      },
      {
        packageId: 'pkg-fb-fol-10k',
        label: '১০,০০০ পেইজ ফলোয়ার (10K Followers)',
        durationLabel: '4-7 Days',
        regularPriceBdt: 5200,
        sellingPriceBdt: 4300,
        resellerPriceBdt: 3500,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-fb-page-likes',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'Facebook Page Likes',
    shortDescription: 'ফেসবুক বিজনেস পেইজের লাইক ও সোশ্যাল প্রুফ দ্রুত বৃদ্ধির ভেরিফায়েড সার্ভিস।',
    description:
      'আপনার ফেসবুক পেইজে অর্গানিক লুক ও কাস্টমার ট্রাস্ট তৈরি করতে হাই-কোয়ালিটি Facebook Page Likes প্যাকেজ। পেইজের কোনো অ্যাক্সেস ছাড়াই শুধুমাত্র পেইজ লিংকের মাধ্যমে ডেলিভারি।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'SOCIAL PROOF',
      brandTitle: 'FB Page Likes',
      subBadge: '1K TO 5K PACKAGES',
      accentHex: '#3B82F6',
      secondaryHex: '#0284C7',
      iconText: '👍 1K+',
      footerLeft: 'SAFE DELIVERY',
      footerRight: '30D WARRANTY',
    }),
    regularPriceBdt: 700,
    sellingPriceBdt: 580,
    resellerPriceBdt: 450,
    displayOrder: 20,
    featured: false,
    deliveryNote: 'আপনার পাবলিক ফেসবুক পেইজের লিংক প্রদান করুন।',
    fulfillmentInstructions: '২৪-৭২ ঘণ্টার মধ্যে ধাপে ধাপে পেইজ লাইক সম্পন্ন করা হবে।',
    packages: [
      {
        packageId: 'pkg-fb-like-1k',
        label: '১,০০০ পেইজ লাইক (1K Likes)',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 700,
        sellingPriceBdt: 580,
        resellerPriceBdt: 450,
        enabled: true,
      },
      {
        packageId: 'pkg-fb-like-3k',
        label: '৩,০০০ পেইজ লাইক (3K Likes)',
        durationLabel: '2-4 Days',
        regularPriceBdt: 1950,
        sellingPriceBdt: 1600,
        resellerPriceBdt: 1250,
        enabled: true,
      },
      {
        packageId: 'pkg-fb-like-5k',
        label: '৫,০০০ পেইজ লাইক (5K Likes)',
        durationLabel: '3-5 Days',
        regularPriceBdt: 3100,
        sellingPriceBdt: 2550,
        resellerPriceBdt: 1990,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-instagram-followers',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'Instagram Followers',
    shortDescription: 'ব্র্যান্ড ও ফ্যাশন স্টোরের জন্য হাই-কোয়ালিটি Instagram Followers গ্রোথ সার্ভিস।',
    description:
      'আপনার ইনস্টাগ্রাম বিজনেস প্রোফাইলকে আকর্ষণীয় ও বিশ্বাসযোগ্য করে তুলতে স্থায়ী Instagram Followers প্যাকেজ। অর্ডার চলাকালীন প্রোফাইলটি Public রাখতে হবে।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'INSTAGRAM GROWTH',
      brandTitle: 'IG Followers',
      subBadge: 'BRAND & STORE BOOST',
      accentHex: '#EC4899',
      secondaryHex: '#F97316',
      iconText: 'IG+',
      footerLeft: 'REALISTIC PROFILES',
      footerRight: 'REFILL SUPPORT',
    }),
    regularPriceBdt: 800,
    sellingPriceBdt: 680,
    resellerPriceBdt: 520,
    displayOrder: 21,
    featured: true,
    deliveryNote: 'আপনার Public Instagram Profile Link বা Username দিন।',
    fulfillmentInstructions: '১২-৪৮ ঘণ্টার মধ্যে ডেলিভারি সম্পন্ন হয় (৩০ দিনের রিফিল সাপোর্ট)।',
    packages: [
      {
        packageId: 'pkg-ig-1k',
        label: '১,০০০ Instagram Followers',
        durationLabel: '1-2 Days',
        regularPriceBdt: 800,
        sellingPriceBdt: 680,
        resellerPriceBdt: 520,
        enabled: true,
      },
      {
        packageId: 'pkg-ig-2500',
        label: '২,৫০০ Instagram Followers',
        durationLabel: '2-3 Days',
        regularPriceBdt: 1850,
        sellingPriceBdt: 1550,
        resellerPriceBdt: 1200,
        enabled: true,
      },
      {
        packageId: 'pkg-ig-5k',
        label: '৫,০০০ Instagram Followers',
        durationLabel: '3-5 Days',
        regularPriceBdt: 3500,
        sellingPriceBdt: 2900,
        resellerPriceBdt: 2250,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-youtube-subscribers',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'YouTube Subscribers',
    shortDescription: 'ইউটিউব চ্যানেল গ্রোথ ও মনিটাইজেশন লক্ষ্য পূরণের জন্য নিরাপদ YouTube Subscribers সার্ভিস।',
    description:
      'আপনার ব্র্যান্ড বা কনটেন্ট চ্যানেলের জন্য নন-ড্রপ ও নিরাপদ YouTube Channel Subscribers প্যাকেজ। চ্যানেলে কমপক্ষে ১-২টি পাবলিক ভিডিও থাকা বাঞ্ছনীয়।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'YOUTUBE CHANNEL',
      brandTitle: 'YT Subscribers',
      subBadge: 'MONETIZATION READY',
      accentHex: '#EF4444',
      secondaryHex: '#B91C1C',
      iconText: '▶ SUB',
      footerLeft: 'SAFE DRIP FEED',
      footerRight: 'NON-DROP',
    }),
    regularPriceBdt: 1350,
    sellingPriceBdt: 1150,
    resellerPriceBdt: 890,
    displayOrder: 22,
    featured: false,
    deliveryNote: 'আপনার YouTube চ্যানেলের পাবলিক লিংক দিন (সাবস্ক্রাইবার কাউন্ট ভিজিবল রাখুন)।',
    fulfillmentInstructions: 'নিরাপদ গতিতে প্রতিদিন ১৫০-৩০০ সাবস্ক্রাইবার যুক্ত হয়ে প্যাকেজ সম্পন্ন হবে।',
    packages: [
      {
        packageId: 'pkg-yt-sub-500',
        label: '৫০০ YouTube Subscribers',
        durationLabel: '2-4 Days',
        regularPriceBdt: 1350,
        sellingPriceBdt: 1150,
        resellerPriceBdt: 890,
        enabled: true,
      },
      {
        packageId: 'pkg-yt-sub-1k',
        label: '১,০০০ YouTube Subscribers (1K)',
        durationLabel: '4-7 Days',
        regularPriceBdt: 2500,
        sellingPriceBdt: 2100,
        resellerPriceBdt: 1690,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-youtube-views',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'YouTube Views',
    shortDescription: 'প্রোডাক্ট রিভিউ ও ব্র্যান্ড ভিডিওর জন্য হাই-রিটেনশন YouTube Video Views প্যাকেজ।',
    description:
      'আপনার ইউটিউব ভিডিওর র‍্যাংকিং, এনগেজমেন্ট ও দর্শক আকর্ষণ বাড়াতে হাই-রিটেনশন YouTube Views সার্ভিস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'HIGH RETENTION',
      brandTitle: 'YouTube Views',
      subBadge: 'VIDEO RANKING BOOST',
      accentHex: '#F97316',
      secondaryHex: '#DC2626',
      iconText: '▶ 10K',
      footerLeft: 'HIGH WATCHTIME',
      footerRight: 'FAST START',
    }),
    regularPriceBdt: 950,
    sellingPriceBdt: 780,
    resellerPriceBdt: 590,
    displayOrder: 23,
    featured: false,
    deliveryNote: 'যে ইউটিউব ভিডিওতে ভিউ নিতে চান তার সরাসরি লিংক দিন।',
    fulfillmentInstructions: '১২-২৪ ঘণ্টার মধ্যে ভিউ গণনা শুরু হবে।',
    packages: [
      {
        packageId: 'pkg-yt-view-2k',
        label: '২,০০০ হাই-রিটেনশন ভিউ (2K Views)',
        durationLabel: '1-2 Days',
        regularPriceBdt: 950,
        sellingPriceBdt: 780,
        resellerPriceBdt: 590,
        enabled: true,
      },
      {
        packageId: 'pkg-yt-view-5k',
        label: '৫,০০০ হাই-রিটেনশন ভিউ (5K Views)',
        durationLabel: '2-3 Days',
        regularPriceBdt: 2100,
        sellingPriceBdt: 1750,
        resellerPriceBdt: 1350,
        enabled: true,
      },
      {
        packageId: 'pkg-yt-view-10k',
        label: '১০,০০০ হাই-রিটেনশন ভিউ (10K Views)',
        durationLabel: '3-5 Days',
        regularPriceBdt: 3900,
        sellingPriceBdt: 3250,
        resellerPriceBdt: 2550,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-other-smm-services',
    categoryId: 'flc-cat-smm-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং (SMM)',
    name: 'Other SMM Services',
    shortDescription: 'TikTok Followers, Facebook Video Views, Post Reactions ও মাল্টি-প্ল্যাটফর্ম SMM সার্ভিস।',
    description:
      'TikTok প্রোফাইল ফলোয়ার, ভাইরাল ভিডিও ভিউ, ফেসবুক পোস্ট রিয়েকশন ও কমেন্ট এনগেজমেন্ট বৃদ্ধির অল-ইন-ওয়ান সোশ্যাল মিডিয়া মার্কেটিং সার্ভিস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'MULTI-PLATFORM',
      brandTitle: 'TikTok & Reels',
      subBadge: 'VIEWS • LIKES • FOLLOW',
      accentHex: '#06B6D4',
      secondaryHex: '#EC4899',
      iconText: 'SMM',
      footerLeft: 'VIRAL BOOST',
      footerRight: 'INSTANT START',
    }),
    regularPriceBdt: 650,
    sellingPriceBdt: 520,
    resellerPriceBdt: 390,
    displayOrder: 24,
    featured: false,
    deliveryNote: 'আপনার পাবলিক পোস্ট বা প্রোফাইল লিংক প্রদান করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৬-২৪ ঘণ্টার মধ্যে ডেলিভারি শুরু হয়।',
    packages: [
      {
        packageId: 'pkg-tiktok-views-10k',
        label: '১০,০০০ TikTok / Reels Video Views',
        durationLabel: '24 Hours',
        regularPriceBdt: 650,
        sellingPriceBdt: 520,
        resellerPriceBdt: 390,
        enabled: true,
      },
      {
        packageId: 'pkg-tiktok-fol-1k',
        label: '১,০০০ TikTok Followers',
        durationLabel: '1-2 Days',
        regularPriceBdt: 780,
        sellingPriceBdt: 640,
        resellerPriceBdt: 480,
        enabled: true,
      },
      {
        packageId: 'pkg-fb-post-react-1k',
        label: '১,০০০ Facebook Post Likes & Love Reactions',
        durationLabel: '24 Hours',
        regularPriceBdt: 590,
        sellingPriceBdt: 490,
        resellerPriceBdt: 360,
        enabled: true,
      },
    ],
  },

  // 3. PAGE DESIGN & CREATIVE SERVICES
  {
    itemId: 'flc-fb-page-design',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Facebook Page Design',
    shortDescription: 'প্রফেশনাল ফেসবুক বিজনেস পেইজ তৈরি, লোগো-কভার সেটআপ, অটো-রিপ্লাই ও পূর্ণাঙ্গ ব্র্যান্ডিং।',
    description:
      'আপনার ড্রপশিপিং বা অনলাইন শপের জন্য একটি ১০০% প্রফেশনাল Facebook Business Page সেটআপ—কাস্টম প্রোফাইল লোগো, প্রিমিয়াম কভার ব্যানার, অটোমেটেড মেসেঞ্জার গ্রিটিং, বিজনেস ইনফো, হোয়াটসঅ্যাপ CTA বাটন ও SEO অপ্টিমাইজড ডেসক্রিপশনসহ।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'BUSINESS BRANDING',
      brandTitle: 'FB Page Setup',
      subBadge: 'LOGO + COVER + AUTO BOT',
      accentHex: '#8B5CF6',
      secondaryHex: '#4F46E5',
      iconText: 'PRO',
      footerLeft: 'SEO OPTIMIZED',
      footerRight: 'FULL READY',
    }),
    regularPriceBdt: 1500,
    sellingPriceBdt: 1250,
    resellerPriceBdt: 950,
    displayOrder: 25,
    featured: true,
    deliveryNote: 'আপনার পেইজের নাম, ব্যবসার ধরন, লোগো/রঙের পছন্দ ও যোগাযোগের নম্বর নোট করুন।',
    fulfillmentInstructions: 'ডিজাইন প্রিভিউ ও রিভিশনসহ ২৪-৪৮ ঘণ্টার মধ্যে সম্পূর্ণ পেইজ রেডি করে বুঝিয়ে দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-page-standard',
        label: 'স্ট্যান্ডার্ড পেইজ ডিজাইন (Logo + Cover + Setup)',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 1500,
        sellingPriceBdt: 1250,
        resellerPriceBdt: 950,
        enabled: true,
      },
      {
        packageId: 'pkg-page-premium',
        label: 'প্রিমিয়াম বিজনেস পেইজ + ৩টি লঞ্চ পোস্ট ডিজাইন',
        durationLabel: '48 Hours',
        regularPriceBdt: 2500,
        sellingPriceBdt: 2100,
        resellerPriceBdt: 1650,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-fb-cover-design',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Facebook Cover Design',
    shortDescription: 'মোবাইল ও ডেস্কটপ রেসপনসিভ হাই-রেজোলিউশন Facebook Page Cover ডিজাইন।',
    description:
      'মোবাইল এবং কম্পিউটার উভয় স্ক্রিনেই নিখুঁত ফিট হয় এমন প্রিমিয়াম Facebook Cover Design—আপনার ব্র্যান্ডের অফার, হটলাইন নম্বর ও ইউনিক ভ্যালু প্রপোজিশনসহ।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CREATIVE STUDIO',
      brandTitle: 'FB Cover Design',
      subBadge: 'MOBILE & DESKTOP FIT',
      accentHex: '#EC4899',
      secondaryHex: '#9333EA',
      iconText: 'HD',
      footerLeft: 'SOURCE FILE',
      footerRight: '24H DELIVERY',
    }),
    regularPriceBdt: 650,
    sellingPriceBdt: 520,
    resellerPriceBdt: 390,
    displayOrder: 26,
    featured: false,
    deliveryNote: 'আপনার পেইজের নাম, ট্যাগলাইন, ফোন নম্বর ও পছন্দের থিম উল্লেখ করুন।',
    fulfillmentInstructions: 'হাই-রেজোলিউশন PNG/JPG ও এডিটেবল সোর্স ফাইল ২৪ ঘণ্টার মধ্যে ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-cover-single',
        label: '১টি প্রিমিয়াম Facebook Cover Design',
        durationLabel: '24 Hours',
        regularPriceBdt: 650,
        sellingPriceBdt: 520,
        resellerPriceBdt: 390,
        enabled: true,
      },
      {
        packageId: 'pkg-cover-profile-combo',
        label: 'Facebook Cover + Matching Profile Frame Combo',
        durationLabel: '24-36 Hours',
        regularPriceBdt: 950,
        sellingPriceBdt: 780,
        resellerPriceBdt: 590,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-logo-design',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Logo Design',
    shortDescription: 'আপনার ই-কমার্স ব্র্যান্ড বা পেইজের জন্য ইউনিক ও মডার্ন Business Logo Design।',
    description:
      'অভিজ্ঞ গ্রাফিক ডিজাইনারের মাধ্যমে আপনার ব্যবসার নামের সাথে মানানসই প্রফেশনাল লোগো ডিজাইন। ট্রান্সপারেন্ট PNG, ভেক্টর সোর্স ফাইল (AI/EPS/SVG) এবং সোশ্যাল মিডিয়া প্রোফাইল সাইজসহ পূর্ণাঙ্গ ডেলিভারি।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'BRAND IDENTITY',
      brandTitle: 'Logo Design',
      subBadge: 'VECTOR + PNG + MOCKUP',
      accentHex: '#F59E0B',
      secondaryHex: '#D97706',
      iconText: '✦ LOGO',
      footerLeft: '2 CONCEPTS',
      footerRight: 'FULL RIGHTS',
    }),
    regularPriceBdt: 1000,
    sellingPriceBdt: 850,
    resellerPriceBdt: 650,
    displayOrder: 27,
    featured: true,
    deliveryNote: 'ব্র্যান্ডের নাম, ব্যবসার ক্যাটাগরি ও পছন্দের কালার স্কিম নোট করুন।',
    fulfillmentInstructions: '২টি ভিন্ন কনসেপ্ট ও রিভিশন সুবিধাসহ ২৪-৪৮ ঘণ্টার মধ্যে ফাইনাল ফাইল প্রদান।',
    packages: [
      {
        packageId: 'pkg-logo-starter',
        label: 'স্ট্যান্ডার্ড লোগো ডিজাইন (২টি কনসেপ্ট + PNG/Vector)',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 1000,
        sellingPriceBdt: 850,
        resellerPriceBdt: 650,
        enabled: true,
      },
      {
        packageId: 'pkg-logo-brand-kit',
        label: 'প্রিমিয়াম লোগো + ফুল ব্র্যান্ড গাইডলাইন কিট',
        durationLabel: '2-3 Days',
        regularPriceBdt: 1950,
        sellingPriceBdt: 1650,
        resellerPriceBdt: 1250,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-social-post-design',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Social Media Post Design',
    shortDescription: 'ফেসবুক ও ইনস্টাগ্রাম বুস্টিং এবং প্রোডাক্ট প্রমোশনের জন্য আকর্ষণীয় Social Media Post Design।',
    description:
      'সেলস ও ক্লিক-থ্রু রেট (CTR) বাড়াতে হাই-কনভার্টিং প্রোডাক্ট অ্যাড ক্রিয়েটিভ ও সোশ্যাল মিডিয়া পোস্ট ডিজাইন। প্রতিটি পোস্টে প্রোডাক্টের মূল ফিচার, মূল্য ও কল-টু-অ্যাকশন নিখুঁতভাবে তুলে ধরা হয়।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'AD CREATIVES',
      brandTitle: 'Social Post Design',
      subBadge: 'HIGH CTR BOOST READY',
      accentHex: '#10B981',
      secondaryHex: '#059669',
      iconText: 'POST',
      footerLeft: '1080x1080 HD',
      footerRight: 'SALES FOCUS',
    }),
    regularPriceBdt: 500,
    sellingPriceBdt: 420,
    resellerPriceBdt: 290,
    displayOrder: 28,
    featured: false,
    deliveryNote: 'প্রোডাক্টের ছবি, দাম, অফার টেক্সট ও পেইজের লোগো প্রদান করুন।',
    fulfillmentInstructions: 'প্রতিটি পোস্ট ১০৮০×১০৮০ / ১০৮০×১৩৫০ হাই-রেজোলিউশন ফরম্যাটে ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-post-1',
        label: '১টি প্রিমিয়াম প্রোডাক্ট পোস্ট ডিজাইন',
        durationLabel: '24 Hours',
        regularPriceBdt: 500,
        sellingPriceBdt: 420,
        resellerPriceBdt: 290,
        enabled: true,
      },
      {
        packageId: 'pkg-post-3',
        label: '৩টি প্রোমোশনাল পোস্ট বান্ডেল',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 1200,
        sellingPriceBdt: 990,
        resellerPriceBdt: 750,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-business-banner-design',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Business Banner Design',
    shortDescription: 'ওয়েবসাইট হিরো স্লাইডার, ক্যাম্পেইন ব্যানার ও কর্পোরেট প্রমোশনাল ব্যানার ডিজাইন।',
    description:
      'ই-কমার্স ওয়েবসাইটের হিরো ব্যানার, ঈদ/উৎসব ডিসকাউন্ট ক্যাম্পেইন ব্যানার এবং ফেসবুক অ্যাড ক্যাম্পেইনের জন্য কাস্টম Business Banner Design।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'CAMPAIGN BANNERS',
      brandTitle: 'Business Banner',
      subBadge: 'WEB SLIDER & AD PACK',
      accentHex: '#0EA5E9',
      secondaryHex: '#4F46E5',
      iconText: 'WEB',
      footerLeft: 'CUSTOM SIZES',
      footerRight: 'PRINT & WEB',
    }),
    regularPriceBdt: 850,
    sellingPriceBdt: 700,
    resellerPriceBdt: 550,
    displayOrder: 29,
    featured: false,
    deliveryNote: 'ব্যানারের সাইজ, অফার টেক্সট ও ব্র্যান্ড কালার উল্লেখ করুন।',
    fulfillmentInstructions: '২৪-৪৮ ঘণ্টার মধ্যে ওয়েব-অপ্টিমাইজড ও হাই-রেজোলিউশন ব্যানার ডেলিভারি।',
    packages: [
      {
        packageId: 'pkg-banner-2',
        label: '২টি ওয়েবসাইট / ক্যাম্পেইন ব্যানার ডিজাইন',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 850,
        sellingPriceBdt: 700,
        resellerPriceBdt: 550,
        enabled: true,
      },
      {
        packageId: 'pkg-banner-5',
        label: '৫টি ফুল ক্যাম্পেইন ব্যানার প্যাক',
        durationLabel: '2-3 Days',
        regularPriceBdt: 1850,
        sellingPriceBdt: 1550,
        resellerPriceBdt: 1190,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-social-post-bundle-services',
    categoryId: 'flc-cat-page-design',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design & Creative Services)',
    name: 'Social Media Post Design Services',
    shortDescription: 'মাসিক রিসেলার ও ব্র্যান্ড পেইজের জন্য ১০ থেকে ২০টি ধারাবাহিক Social Media Post Design প্যাকেজ।',
    description:
      'আপনার পেইজকে পুরো মাসজুড়ে সক্রিয় ও আকর্ষণীয় রাখতে ডেডিকেটেড ডিজাইনারের মাধ্যমে ১০টি বা ২০টি কাস্টম সোশ্যাল মিডিয়া পোস্ট ও অ্যাড ক্রিয়েটিভ ডিজাইন সার্ভিস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'MONTHLY RETAINER',
      brandTitle: '10-20 Post Bundle',
      subBadge: 'DEDICATED DESIGN TEAM',
      accentHex: '#A855F7',
      secondaryHex: '#EC4899',
      iconText: '10X',
      footerLeft: 'BRAND CONSISTENCY',
      footerRight: 'AGENCY PACK',
    }),
    regularPriceBdt: 2800,
    sellingPriceBdt: 2300,
    resellerPriceBdt: 1790,
    displayOrder: 30,
    featured: false,
    deliveryNote: 'আপনার পেইজের লিংক ও প্রোডাক্টের তালিকা প্রদান করুন।',
    fulfillmentInstructions: 'ব্র্যান্ড থিম বজায় রেখে নির্ধারিত শিডিউল অনুযায়ী পোস্ট ডিজাইন সরবরাহ করা হবে।',
    packages: [
      {
        packageId: 'pkg-monthly-10-posts',
        label: '১০টি সোশ্যাল মিডিয়া পোস্ট ডিজাইন প্যাক',
        durationLabel: '7-10 Days',
        regularPriceBdt: 2800,
        sellingPriceBdt: 2300,
        resellerPriceBdt: 1790,
        enabled: true,
      },
      {
        packageId: 'pkg-monthly-20-posts',
        label: '২০টি মাসিক এজেন্সি পোস্ট ডিজাইন বান্ডেল',
        durationLabel: 'Monthly Retainer',
        regularPriceBdt: 5200,
        sellingPriceBdt: 4200,
        resellerPriceBdt: 3290,
        enabled: true,
      },
    ],
  },

  // 4. OTHER DIGITAL SERVICES
  {
    itemId: 'flc-domain-verification',
    categoryId: 'flc-cat-other-digital',
    categoryName: 'অন্যান্য ডিজিটাল সার্ভিস (Other Digital Services)',
    name: 'Domain Verification',
    shortDescription: 'Facebook Business Manager-এ আপনার ডোমেইন ভেরিফিকেশন, DNS TXT রেকর্ড ও ব্র্যান্ড সেফটি কনফিগারেশন।',
    description:
      'ফেসবুক অ্যাড ক্যাম্পেইন নির্বিঘ্নে চালানো এবং অ্যাগ্রিগেটেড ইভেন্ট মেজারমেন্ট সক্রিয় করার জন্য আপনার কাস্টম ডোমেইন Meta Business Suite-এ অফিসিয়ালভাবে ভেরিফাই ও DNS কনফিগারেশন সার্ভিস।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'META BUSINESS SUITE',
      brandTitle: 'Domain Verify',
      subBadge: 'DNS TXT & BRAND SAFETY',
      accentHex: '#14B8A6',
      secondaryHex: '#0D9488',
      iconText: 'DNS',
      footerLeft: 'META VERIFIED',
      footerRight: '24H SETUP',
    }),
    regularPriceBdt: 950,
    sellingPriceBdt: 790,
    resellerPriceBdt: 590,
    displayOrder: 31,
    featured: false,
    deliveryNote: 'আপনার ডোমেইন নেম ও বিজনেস ম্যানেজার তথ্য নোট করুন।',
    fulfillmentInstructions: 'Google Meet / AnyDesk সেশনের মাধ্যমে ১২-২৪ ঘণ্টার মধ্যে ডোমেইন ভেরিফিকেশন সম্পন্ন করা হবে।',
    packages: [
      {
        packageId: 'pkg-domain-verify-std',
        label: 'কমপ্লিট Meta Domain Verification ও DNS সেটআপ',
        durationLabel: '24 Hours',
        regularPriceBdt: 950,
        sellingPriceBdt: 790,
        resellerPriceBdt: 590,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-ecommerce-pixel-setup',
    categoryId: 'flc-cat-other-digital',
    categoryName: 'অন্যান্য ডিজিটাল সার্ভিস (Other Digital Services)',
    name: 'E-commerce Pixel Setup',
    shortDescription: 'ই-কমার্স ও ড্রপশিপিং ওয়েবসাইটে Meta Pixel, Conversion API (CAPI) ও Purchase Event ট্র্যাকিং সেটআপ।',
    description:
      'আপনার ফেসবুক অ্যাডের সঠিক ROAS ট্র্যাকিং ও রিটার্গেটিং অডিয়েন্স তৈরির জন্য PageView, AddToCart, InitiateCheckout এবং Purchase ইভেন্টসহ পূর্ণাঙ্গ Meta Pixel ও Server-Side CAPI সেটআপ।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: 'SERVER-SIDE CAPI',
      brandTitle: 'Meta Pixel Setup',
      subBadge: 'PURCHASE & ROAS TRACKING',
      accentHex: '#06B6D4',
      secondaryHex: '#2563EB',
      iconText: 'CAPI',
      footerLeft: 'EVENT DEDUP',
      footerRight: 'EXPERT SETUP',
    }),
    regularPriceBdt: 1800,
    sellingPriceBdt: 1490,
    resellerPriceBdt: 1150,
    displayOrder: 32,
    featured: true,
    deliveryNote: 'আপনার ওয়েবসাইট লিংক ও বিজনেস ম্যানেজার পিক্সেল আইডি উল্লেখ করুন।',
    fulfillmentInstructions: 'টেকনিক্যাল এক্সপার্ট টিম ২৪ ঘণ্টার মধ্যে পিক্সেল সেটআপ ও টেস্ট ইভেন্ট ভেরিফিকেশন সম্পন্ন করবে।',
    packages: [
      {
        packageId: 'pkg-pixel-browser',
        label: 'Meta Pixel + Standard E-commerce Events Setup',
        durationLabel: '24 Hours',
        regularPriceBdt: 1800,
        sellingPriceBdt: 1490,
        resellerPriceBdt: 1150,
        enabled: true,
      },
      {
        packageId: 'pkg-pixel-capi-pro',
        label: 'Meta Pixel + Server-Side Conversion API (CAPI) Full Setup',
        durationLabel: '24-48 Hours',
        regularPriceBdt: 3200,
        sellingPriceBdt: 2650,
        resellerPriceBdt: 2150,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'flc-technical-consultation',
    categoryId: 'flc-cat-other-digital',
    categoryName: 'অন্যান্য ডিজিটাল সার্ভিস (Other Digital Services)',
    name: 'Technical Consultation',
    shortDescription: 'অ্যাড অ্যাকাউন্ট রেস্ট্রিকশন সমাধান, পেমেন্ট গেটওয়ে, কুরিয়ার ইন্টিগ্রেশন ও ১-অন-১ টেকনিক্যাল কনসালটেশন।',
    description:
      'আপনার অনলাইন বিজনেসের যেকোনো টেকনিক্যাল সমস্যা—ফেসবুক অ্যাড অ্যাকাউন্ট সেটআপ, পেইজ রেস্ট্রিকশন রিভিউ, ওয়েবসাইট অপ্টিমাইজেশন বা ড্রপশিপিং অটোমেশন বিষয়ে অভিজ্ঞ সিনিয়র কনসালটেন্টের সাথে সরাসরি ওয়ান-টু-ওয়ান সেশন।',
    imageUrl: buildDigitalProductPosterDataUri({
      topTitle: '1-ON-1 LIVE SESSION',
      brandTitle: 'Tech Consultation',
      subBadge: 'ADS • PIXEL • AUTOMATION',
      accentHex: '#F59E0B',
      secondaryHex: '#0EA5E9',
      iconText: '1:1',
      footerLeft: 'GOOGLE MEET',
      footerRight: 'SENIOR EXPERT',
    }),
    regularPriceBdt: 1200,
    sellingPriceBdt: 950,
    resellerPriceBdt: 690,
    displayOrder: 33,
    featured: false,
    deliveryNote: 'আপনার সমস্যার সংক্ষিপ্ত বিবরণ ও সুবিধাজনক সময় উল্লেখ করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের পর নির্ধারিত সময়ে Google Meet / WhatsApp কলের মাধ্যমে সেশন পরিচালিত হবে।',
    packages: [
      {
        packageId: 'pkg-consult-45m',
        label: '৪৫ মিনিট ১-অন-১ টেকনিক্যাল সেশন + অ্যাকশন প্ল্যান',
        durationLabel: '45 Mins Live',
        regularPriceBdt: 1200,
        sellingPriceBdt: 950,
        resellerPriceBdt: 690,
        enabled: true,
      },
      {
        packageId: 'pkg-consult-priority',
        label: '৭ দিন প্রায়োরিটি টেকনিক্যাল সাপোর্ট ও ট্রাবলশুটিং',
        durationLabel: '7 Days Support',
        regularPriceBdt: 2800,
        sellingPriceBdt: 2300,
        resellerPriceBdt: 1750,
        enabled: true,
      },
    ],
  },
];

export interface FreelancingStarterRegistryState {
  h: string[];
  d: string[];
  hc: string[];
  dc: string[];
}

export const STARTER_FREELANCING_CATEGORY_ID_SET = new Set(
  STARTER_FREELANCING_CATEGORIES.map((c) => c.categoryId)
);
export const STARTER_FREELANCING_ITEM_ID_SET = new Set(
  STARTER_FREELANCING_ITEMS.map((i) => i.itemId)
);

function normalizeIdList(raw: unknown, allowedSet: Set<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    const id = String(v || '').trim();
    if (id && allowedSet.has(id) && !out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}

export function parseFreelancingStarterRegistryDoc(
  raw: Record<string, unknown> | null | undefined
): FreelancingStarterRegistryState {
  const empty: FreelancingStarterRegistryState = { h: [], d: [], hc: [], dc: [] };
  if (!raw || typeof raw !== 'object') return empty;
  const rawDesc = typeof raw.description === 'string' ? raw.description.trim() : '';
  if (!rawDesc || !rawDesc.startsWith('{')) return empty;
  try {
    const parsed = JSON.parse(rawDesc) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return empty;
    const d = normalizeIdList(parsed.d, STARTER_FREELANCING_ITEM_ID_SET);
    const h = normalizeIdList(parsed.h, STARTER_FREELANCING_ITEM_ID_SET).filter(
      (id) => !d.includes(id)
    );
    const dc = normalizeIdList(parsed.dc, STARTER_FREELANCING_CATEGORY_ID_SET);
    const hc = normalizeIdList(parsed.hc, STARTER_FREELANCING_CATEGORY_ID_SET).filter(
      (id) => !dc.includes(id)
    );
    return { h, d, hc, dc };
  } catch {
    return empty;
  }
}
