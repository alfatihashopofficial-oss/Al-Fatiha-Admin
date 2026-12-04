export type PlatformManagedProjectId =
  | 'all_products'
  | 'new_products'
  | 'boosting_products'
  | 'search_products'
  | 'top_selling'
  | 'customizable_products'
  | 'sales_guide'
  | 'learning_videos'
  | 'digital_product'
  | 'mobile_recharge'
  | 'ecommerce_website'
  | 'passive_income'
  | 'drive_offer'
  | 'job_post'
  | 'micro_job'
  | 'ai_agents';

export const STG_EXCLUDED_PROJECT_IDS = [
  'stg_regular',
  'stg_monthly_bazar',
  'stg_wholesale',
] as const;

export type PlatformProjectCategoryGroup = 'catalog_learning' | 'services_marketplace';

export interface PlatformManagedProjectDefinition {
  id: PlatformManagedProjectId;
  nameBn: string;
  nameEn: string;
  route: string;
  group: PlatformProjectCategoryGroup;
  descriptionBn: string;
  descriptionEn: string;
  internalRouteNote?: string;
}

export const PLATFORM_MANAGED_PROJECTS: readonly PlatformManagedProjectDefinition[] = [
  {
    id: 'all_products',
    nameBn: 'সকল প্রোডাক্ট',
    nameEn: 'All Products',
    route: '/products',
    group: 'catalog_learning',
    descriptionBn: 'মূল ড্রপশিপিং প্রোডাক্ট ক্যাটালগ ও ক্যাটাগরি ব্রাউজিং',
    descriptionEn: 'Main dropshipping product catalog and category browsing',
  },
  {
    id: 'new_products',
    nameBn: 'নতুন প্রোডাক্ট',
    nameEn: 'New Products',
    route: '/new-products',
    group: 'catalog_learning',
    descriptionBn: 'সদ্য যুক্ত হওয়া নতুন ড্রপশিপিং প্রোডাক্ট ফিড',
    descriptionEn: 'Latest newly added dropshipping products feed',
  },
  {
    id: 'boosting_products',
    nameBn: 'বুস্টিং প্রোডাক্ট',
    nameEn: 'Boosting Products',
    route: '/boosting-products',
    group: 'catalog_learning',
    descriptionBn: 'বিজ্ঞাপন ও দ্রুত বিক্রির উপযোগী বুস্টিং প্রোডাক্টসমূহ',
    descriptionEn: 'High-converting products curated for paid promotion',
  },
  {
    id: 'search_products',
    nameBn: 'সার্চ প্রোডাক্ট',
    nameEn: 'Search Products',
    route: '/search-products',
    group: 'catalog_learning',
    descriptionBn: 'উন্নত সার্চ ও ম্যাচিং প্রোডাক্ট অনুসন্ধান পেজ',
    descriptionEn: 'Dedicated product search and matching experience',
  },
  {
    id: 'top_selling',
    nameBn: 'টপ সেলিং প্রোডাক্ট',
    nameEn: 'Top Selling Products',
    route: '/top-selling',
    group: 'catalog_learning',
    descriptionBn: 'সর্বোচ্চ বিক্রিত ও জনপ্রিয় প্রোডাক্টের তালিকা',
    descriptionEn: 'Best-selling and trending dropshipping products',
  },
  {
    id: 'customizable_products',
    nameBn: 'কাস্টমাইজ পিন প্রোডাক্ট',
    nameEn: 'Customizable Pin Products',
    route: '/customizable-products',
    group: 'catalog_learning',
    descriptionBn: 'কাস্টম ডিজাইন ও পার্সোনালাইজড প্রোডাক্ট অর্ডার',
    descriptionEn: 'Personalized and custom-design product ordering',
  },
  {
    id: 'sales_guide',
    nameBn: 'সেলস গাইড',
    nameEn: 'Sales Guide',
    route: '/sales-guide',
    group: 'catalog_learning',
    descriptionBn: 'রিসেলারদের জন্য লিখিত সেলস ও মার্কেটিং গাইডলাইন',
    descriptionEn: 'Written sales playbooks and reseller curriculum',
  },
  {
    id: 'learning_videos',
    nameBn: 'লার্নিং ভিডিও',
    nameEn: 'Learning Videos',
    route: '/learning-videos',
    group: 'catalog_learning',
    descriptionBn: 'রিসেলার ট্রেনিং ও ভিডিও টিউটোরিয়াল লাইব্রেরি',
    descriptionEn: 'Reseller training and video tutorials library',
  },
  {
    id: 'digital_product',
    nameBn: 'ডিজিটাল প্রোডাক্ট',
    nameEn: 'Digital Product',
    route: '/services/freelancing',
    group: 'services_marketplace',
    descriptionBn: 'AI টুলস, সাবস্ক্রিপশন ও প্রিমিয়াম ডিজিটাল প্রোডাক্ট মার্কেটপ্লেস',
    descriptionEn: 'Premium digital products, AI tools, and subscriptions marketplace',
    internalRouteNote: 'Route: /services/freelancing',
  },
  {
    id: 'mobile_recharge',
    nameBn: 'মোবাইল রিচার্জ',
    nameEn: 'Mobile Recharge',
    route: '/services/mobile-recharge',
    group: 'services_marketplace',
    descriptionBn: 'সকল অপারেটরের মোবাইল রিচার্জ ও টপ-আপ সেবা',
    descriptionEn: 'Multi-operator mobile recharge and top-up service',
  },
  {
    id: 'ecommerce_website',
    nameBn: 'ই-কমার্স ওয়েবসাইট',
    nameEn: 'E-commerce Website',
    route: '/services/ecommerce-website',
    group: 'services_marketplace',
    descriptionBn: 'রিসেলারদের নিজস্ব ব্র্যান্ডেড অনলাইন শপ সেটআপ সার্ভিস',
    descriptionEn: 'Custom reseller e-commerce store setup service',
  },
  {
    id: 'passive_income',
    nameBn: 'প্যাসিভ ইনকাম',
    nameEn: 'Passive Income',
    route: '/services/passive-income',
    group: 'services_marketplace',
    descriptionBn: 'প্যাসিভ আর্নিং ও নেটওয়ার্ক রয়্যালটি প্রোগ্রাম',
    descriptionEn: 'Passive earnings and network royalty program',
  },
  {
    id: 'drive_offer',
    nameBn: 'ড্রাইভ অফার',
    nameEn: 'Drive Offer',
    route: '/services/drive-offer',
    group: 'services_marketplace',
    descriptionBn: 'টেলিকম ড্রাইভ প্যাক ও স্পেশাল বান্ডেল অফারসমূহ',
    descriptionEn: 'Telecom drive packs and special bundle offers',
  },
  {
    id: 'job_post',
    nameBn: 'জব পোস্ট',
    nameEn: 'Job Post',
    route: '/services/job-post',
    group: 'services_marketplace',
    descriptionBn: 'মাইক্রো জব ক্যাম্পেইন পোস্ট ও প্রমাণ যাচাই ম্যানেজমেন্ট',
    descriptionEn: 'Post micro-job campaigns and review worker submissions',
  },
  {
    id: 'micro_job',
    nameBn: 'মাইক্রো জব',
    nameEn: 'Micro Job',
    route: '/services/micro-job',
    group: 'services_marketplace',
    descriptionBn: 'অনলাইন মাইক্রো টাস্ক সম্পন্ন করে রিওয়ার্ড অর্জন',
    descriptionEn: 'Complete micro tasks and submit proofs for rewards',
  },
  {
    id: 'ai_agents',
    nameBn: 'AI Agent কিনুন',
    nameEn: 'AI Agent Packages',
    route: '/ai-agents',
    group: 'services_marketplace',
    descriptionBn: 'অটোমেটেড বিজনেস AI এজেন্ট সাবস্ক্রিপশন প্যাকেজ',
    descriptionEn: 'Automated business AI agent subscription packages',
  },
] as const;

export const PLATFORM_MANAGED_PROJECT_ID_SET: ReadonlySet<string> = new Set(
  PLATFORM_MANAGED_PROJECTS.map((p) => p.id)
);

export const DEFAULT_COMING_SOON_HEADING_EN = 'Coming Soon';
export const DEFAULT_COMING_SOON_HEADING_BN = 'খুব শীঘ্রই চালু হচ্ছে!';
export const DEFAULT_COMING_SOON_MESSAGE_BN =
  'আমরা এই প্রজেক্টটি আরও সুন্দরভাবে প্রস্তুত করছি। খুব শীঘ্রই আপনাদের জন্য চালু করা হবে। আমাদের সাথেই থাকুন।';
export const DEFAULT_COMING_SOON_MESSAGE_EN =
  'We are crafting this project with care. It will be launched for you very soon. Stay with us.';

export interface PlatformProjectControlEntry {
  enabled: boolean;
  headingEn: string;
  headingBn: string;
  messageBn: string;
  messageEn: string;
  updatedAt?: string;
  updatedByEmail?: string;
}

export interface PlatformProjectAvailabilityState {
  settingId: 'platform_project_availability';
  deliveryChargeBdt: 0;
  projects: Record<PlatformManagedProjectId, PlatformProjectControlEntry>;
  updatedByUid?: string;
  updatedByEmail?: string;
  updatedAt: string;
}

export function isPlatformManagedProjectId(value: unknown): value is PlatformManagedProjectId {
  return typeof value === 'string' && PLATFORM_MANAGED_PROJECT_ID_SET.has(value);
}

export function isStgExcludedProjectId(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    (STG_EXCLUDED_PROJECT_IDS as readonly string[]).includes(value)
  );
}

export function getPlatformManagedProjectById(
  id: PlatformManagedProjectId
): PlatformManagedProjectDefinition {
  const found = PLATFORM_MANAGED_PROJECTS.find((p) => p.id === id);
  if (!found) {
    return PLATFORM_MANAGED_PROJECTS[0];
  }
  return found;
}

export function getPlatformManagedProjectByRoute(
  pathname: string
): PlatformManagedProjectDefinition | null {
  const normalized = String(pathname || '').trim().replace(/\/+$/, '') || '/';
  if (normalized === '/services/franchising') {
    return getPlatformManagedProjectById('digital_product');
  }
  return PLATFORM_MANAGED_PROJECTS.find((p) => p.route === normalized) || null;
}

function clampText(raw: unknown, maxLength: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLength);
}

export function createDefaultPlatformProjectControlEntry(): PlatformProjectControlEntry {
  return {
    enabled: true,
    headingEn: DEFAULT_COMING_SOON_HEADING_EN,
    headingBn: DEFAULT_COMING_SOON_HEADING_BN,
    messageBn: DEFAULT_COMING_SOON_MESSAGE_BN,
    messageEn: DEFAULT_COMING_SOON_MESSAGE_EN,
  };
}

export function normalizePlatformProjectControlEntry(
  raw: unknown
): PlatformProjectControlEntry {
  const entry = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: typeof entry.enabled === 'boolean' ? entry.enabled : true,
    headingEn: clampText(entry.headingEn, 120, DEFAULT_COMING_SOON_HEADING_EN),
    headingBn: clampText(entry.headingBn, 140, DEFAULT_COMING_SOON_HEADING_BN),
    messageBn: clampText(entry.messageBn, 500, DEFAULT_COMING_SOON_MESSAGE_BN),
    messageEn: clampText(entry.messageEn, 500, DEFAULT_COMING_SOON_MESSAGE_EN),
    ...(typeof entry.updatedAt === 'string' && entry.updatedAt.trim()
      ? { updatedAt: entry.updatedAt.trim().slice(0, 64) }
      : {}),
    ...(typeof entry.updatedByEmail === 'string' && entry.updatedByEmail.trim()
      ? { updatedByEmail: entry.updatedByEmail.trim().slice(0, 160) }
      : {}),
  };
}

export function normalizePlatformProjectAvailabilityState(
  raw: unknown
): PlatformProjectAvailabilityState {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawProjects = (
    source.projects && typeof source.projects === 'object' ? source.projects : {}
  ) as Record<string, unknown>;

  const projects = {} as Record<PlatformManagedProjectId, PlatformProjectControlEntry>;
  for (const def of PLATFORM_MANAGED_PROJECTS) {
    projects[def.id] = normalizePlatformProjectControlEntry(rawProjects[def.id]);
  }

  return {
    settingId: 'platform_project_availability',
    deliveryChargeBdt: 0,
    projects,
    ...(typeof source.updatedByUid === 'string' && source.updatedByUid.trim()
      ? { updatedByUid: source.updatedByUid.trim().slice(0, 128) }
      : {}),
    ...(typeof source.updatedByEmail === 'string' && source.updatedByEmail.trim()
      ? { updatedByEmail: source.updatedByEmail.trim().slice(0, 160) }
      : {}),
    updatedAt:
      typeof source.updatedAt === 'string' && source.updatedAt.trim()
        ? source.updatedAt.trim().slice(0, 64)
        : '2026-01-01T00:00:00.000Z',
  };
}

export function buildDefaultPlatformProjectAvailabilityState(): PlatformProjectAvailabilityState {
  return normalizePlatformProjectAvailabilityState(null);
}

export const DEFAULT_PLATFORM_PROJECT_AVAILABILITY: PlatformProjectAvailabilityState =
  buildDefaultPlatformProjectAvailabilityState();

export function isPlatformProjectEnabled(
  state: PlatformProjectAvailabilityState | null | undefined,
  projectId: PlatformManagedProjectId
): boolean {
  const entry = state?.projects?.[projectId];
  return entry ? entry.enabled !== false : true;
}
