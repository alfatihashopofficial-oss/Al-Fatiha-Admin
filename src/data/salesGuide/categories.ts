import {
  SalesGuideCategoryId,
  SalesGuideCategoryInfo,
  SalesGuideConversationScenario,
  SalesGuideDifficulty,
  SalesGuideExampleItem,
  SalesGuideLessonRecord,
  SalesGuideMistakeItem,
  SalesGuideTableData,
  SalesGuideTemplateItem,
} from '../../types/commerce';

export const SALES_GUIDE_CATEGORIES: ReadonlyArray<SalesGuideCategoryInfo> = [
  {
    id: 'organic-marketing',
    orderNumber: '01',
    sortOrder: 1,
    titleBn: 'কীভাবে করব — অর্গানিক মার্কেটিং',
    shortTitleBn: 'কীভাবে করব — অর্গানিক মার্কেটিং',
    titleEn: 'Organic Marketing',
    taglineBn:
      'বিজ্ঞাপনের খরচ ছাড়াই নিয়মিত পোস্ট, সঠিক পণ্যের তথ্য ও বিশ্বাসের মাধ্যমে ক্রেতা তৈরি করার নিয়ম।',
  },
  {
    id: 'facebook-page',
    orderNumber: '02',
    sortOrder: 2,
    titleBn: 'কীভাবে করব — ফেসবুক পেজ মার্কেটিং',
    shortTitleBn: 'কীভাবে করব — ফেসবুক পেজ মার্কেটিং',
    titleEn: 'Facebook Page Marketing',
    taglineBn:
      'পেশাদার ফেসবুক পেজ তৈরি, পরিচিতি সাজানো, নিয়মিত পণ্য উপস্থাপন এবং ক্রেতার আস্থা অর্জন।',
  },
  {
    id: 'facebook-group',
    orderNumber: '03',
    sortOrder: 3,
    titleBn: 'কীভাবে করব — ফেসবুক গ্রুপ মার্কেটিং',
    shortTitleBn: 'কীভাবে করব — ফেসবুক গ্রুপ মার্কেটিং',
    titleEn: 'Facebook Group Marketing',
    taglineBn:
      'গ্রুপের নিয়ম মেনে প্রাসঙ্গিক কমিউনিটিতে অংশগ্রহণ, উপকারী পোস্ট লেখা এবং ক্রেতা সংগ্রহ।',
  },
  {
    id: 'paid-marketing',
    orderNumber: '04',
    sortOrder: 4,
    titleBn: 'কীভাবে করব — পেইড মার্কেটিং',
    shortTitleBn: 'কীভাবে করব — পেইড মার্কেটিং',
    titleEn: 'Paid Marketing',
    taglineBn:
      'বিজ্ঞাপনের বাজেট পরিকল্পনা, লাভ-ক্ষতির হিসাব, বিজ্ঞাপনের ফলাফল মূল্যায়ন ও ঝুঁকি নিয়ন্ত্রণ।',
  },
  {
    id: 'facebook-ads',
    orderNumber: '05',
    sortOrder: 5,
    titleBn: 'কীভাবে করব — ফেসবুক অ্যাডস কৌশল',
    shortTitleBn: 'কীভাবে করব — ফেসবুক অ্যাডস কৌশল',
    titleEn: 'Facebook Ads',
    taglineBn:
      'অ্যাডস ম্যানেজার ব্যবহারের নিয়ম, সঠিক ক্রেতা নির্বাচন, বিজ্ঞাপন তৈরি ও ফলাফল বিশ্লেষণ।',
  },
  {
    id: 'boosting-strategy',
    orderNumber: '06',
    sortOrder: 6,
    titleBn: 'কীভাবে করব — বুস্টিং স্ট্র্যাটেজি',
    shortTitleBn: 'কীভাবে করব — বুস্টিং স্ট্র্যাটেজি',
    titleEn: 'Boosting Strategy',
    taglineBn:
      'বুস্ট করার উপযুক্ত পোস্ট নির্বাচন, নমুনা বাজেট, এলাকা নির্ধারণ এবং কখন বুস্ট চালাবেন বা থামাবেন।',
  },
  {
    id: 'content-caption',
    orderNumber: '07',
    sortOrder: 7,
    titleBn: 'কীভাবে করব — প্রোডাক্ট কনটেন্ট ও ক্যাপশন রাইটিং',
    shortTitleBn: 'কীভাবে করব — প্রোডাক্ট কনটেন্ট ও ক্যাপশন রাইটিং',
    titleEn: 'Caption Writing',
    taglineBn:
      'সহজ ও আকর্ষণীয় ভাষায় পণ্যের শিরোনাম, উপকারিতা, বিবরণ, মূল্য ও অর্ডার করার নির্দেশনা লেখা।',
  },
  {
    id: 'customer-communication',
    orderNumber: '08',
    sortOrder: 8,
    titleBn: 'কীভাবে করব — কাস্টমার কমিউনিকেশন',
    shortTitleBn: 'কীভাবে করব — কাস্টমার কমিউনিকেশন',
    titleEn: 'Customer Communication',
    taglineBn:
      'ক্রেতার প্রথম মেসেজ থেকে শুরু করে দাম, ডেলিভারি, আপত্তি ও অর্ডার নিশ্চিতকরণ পর্যন্ত সম্পূর্ণ কথোপকথন।',
  },
  {
    id: 'order-conversion',
    orderNumber: '09',
    sortOrder: 9,
    titleBn: 'কীভাবে করব — অর্ডার কনভার্সন',
    shortTitleBn: 'কীভাবে করব — অর্ডার কনভার্সন',
    titleEn: 'Order Conversion',
    taglineBn:
      'আগ্রহী ক্রেতার দ্বিধা দূর করা, সঠিক তথ্য সংগ্রহ করা এবং অপ্রয়োজনীয় অর্ডার বাতিল রোধ করা।',
  },
  {
    id: 'increasing-sales',
    orderNumber: '10',
    sortOrder: 10,
    titleBn: 'কীভাবে করব — বিক্রয় বৃদ্ধি ও রিটেনশন',
    shortTitleBn: 'কীভাবে করব — বিক্রয় বৃদ্ধি ও রিটেনশন',
    titleEn: 'Increasing Sales & Retention',
    taglineBn:
      'উন্নত সেবার মাধ্যমে ক্রেতাকে সন্তুষ্ট রাখা, পুনরায় কেনাকাটায় উৎসাহিত করা এবং বিক্রয়ের পরিমাণ বাড়ানো।',
  },
];

export const SEED_TIMESTAMP = '2026-11-01T00:00:00.000Z';

export interface LessonDraftInput {
  lessonId: string;
  categoryId: SalesGuideCategoryId;
  title: string;
  learningObjective: string;
  difficulty: SalesGuideDifficulty;
  readingTimeMinutes: number;
  orderIndex: number;
  featured?: boolean;
  introduction: string;
  whyImportant: string;
  steps: string[];
  examples: SalesGuideExampleItem[];
  templates: SalesGuideTemplateItem[];
  commonMistakes: SalesGuideMistakeItem[];
  practicalTips: string[];
  actionChecklist: string[];
  actionTask?: string;
  summary: string;
  comparisonTable?: SalesGuideTableData | null;
  conversations?: SalesGuideConversationScenario[];
}

export function buildLesson(input: LessonDraftInput): SalesGuideLessonRecord {
  return {
    lessonId: input.lessonId,
    categoryId: input.categoryId,
    title: input.title,
    learningObjective: input.learningObjective,
    difficulty: input.difficulty,
    readingTimeMinutes: input.readingTimeMinutes,
    orderIndex: input.orderIndex,
    publicationStatus: 'published',
    featured: Boolean(input.featured),
    introduction: input.introduction,
    whyImportant: input.whyImportant,
    steps: input.steps,
    examples: input.examples,
    commonMistakes: input.commonMistakes,
    templates: input.templates,
    conversations: input.conversations || [],
    comparisonTable: input.comparisonTable || null,
    practicalTips: input.practicalTips,
    summary: input.summary,
    actionChecklist: input.actionChecklist,
    actionTask: input.actionTask || input.actionChecklist[0] || input.steps[0],
    isStarterSeed: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  };
}
