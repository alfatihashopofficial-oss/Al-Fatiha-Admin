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
  SALES_GUIDE_CATEGORIES,
  STARTER_SALES_GUIDE_LESSONS,
} from '../data/salesGuideStarterContent';
import {
  SalesGuideCategoryId,
  SalesGuideCategoryInfo,
  SalesGuideConversationScenario,
  SalesGuideConversationTurn,
  SalesGuideDifficulty,
  SalesGuideExampleItem,
  SalesGuideLearningProgressRecord,
  SalesGuideLessonRecord,
  SalesGuideMistakeItem,
  SalesGuideTableData,
  SalesGuideTemplateItem,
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

export const SALES_GUIDE_LESSONS_COLLECTION = 'salesGuideLessons';
export const SALES_GUIDE_CATEGORIES_COLLECTION = 'salesGuideCategories';
export const SALES_GUIDE_META_REGISTRY_DOC_ID = 'sg-meta-registry';
export const SALES_GUIDE_PROGRESS_SUBCOLLECTION = 'salesGuideProgress';
export const SALES_GUIDE_PROGRESS_DOC_ID = 'state';

const LESSONS_CACHE_KEY = 'alfatiha_sales_guide_lessons_cache_v3';
const CATEGORIES_CACHE_KEY = 'alfatiha_sales_guide_categories_cache_v3';
const DELETED_STARTER_CACHE_KEY = 'alfatiha_sales_guide_deleted_starters_v1';
const PROGRESS_CACHE_PREFIX = 'alfatiha_sales_guide_progress_v1_';

const salesGuideUserProgressPrivateCache = new TtlReadCache<SalesGuideLearningProgressRecord>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const salesGuideLessonsPagePublicCache = new TtlReadCache<
  CursorPageResult<SalesGuideLessonRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 60_000,
  scope: 'public',
});
const salesGuideReadCoalescer = new RequestCoalescer();

export function invalidateSalesGuideReadCaches(): void {
  salesGuideUserProgressPrivateCache.clear();
  salesGuideLessonsPagePublicCache.clear();
}

export const CATEGORY_ORDER_MAP: Record<SalesGuideCategoryId, number> = SALES_GUIDE_CATEGORIES.reduce(
  (acc, cat, idx) => {
    acc[cat.id] = idx;
    return acc;
  },
  {} as Record<SalesGuideCategoryId, number>
);

const VALID_CATEGORY_IDS = new Set<string>(SALES_GUIDE_CATEGORIES.map((c) => c.id));
const VALID_DIFFICULTIES = new Set<string>(['beginner', 'intermediate', 'advanced']);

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

export function normalizeCategoryId(raw: unknown): SalesGuideCategoryId {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (VALID_CATEGORY_IDS.has(s)) {
    return s as SalesGuideCategoryId;
  }
  return 'organic-marketing';
}

export function normalizeDifficulty(raw: unknown): SalesGuideDifficulty {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_DIFFICULTIES.has(s)) {
    return s as SalesGuideDifficulty;
  }
  return 'beginner';
}

export function sanitizeSalesGuideDocId(prefix: 'sg' | 'sgcustom', title: string): string {
  const slug = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${slug || 'lesson'}-${Date.now().toString(36)}-${rand}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '-'
  );
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function sanitizeSteps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => clampString(s, 800))
    .filter((s) => s.length > 0)
    .slice(0, 25);
}

function sanitizeChecklist(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => clampString(s, 400))
    .filter((s) => s.length > 0)
    .slice(0, 20);
}

function sanitizeExamples(raw: unknown): SalesGuideExampleItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((ex) => {
      const obj = (ex && typeof ex === 'object' ? ex : {}) as Record<string, unknown>;
      return {
        title: clampString(obj.title, 200),
        scenario: clampString(obj.scenario, 600),
        breakdown: clampString(obj.breakdown, 1200),
      };
    })
    .filter((ex) => ex.title.length > 0 || ex.breakdown.length > 0)
    .slice(0, 10);
}

function sanitizeMistakes(raw: unknown): SalesGuideMistakeItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((m) => {
      const obj = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
      return {
        mistake: clampString(obj.mistake, 500),
        solution: clampString(obj.solution, 600),
      };
    })
    .filter((m) => m.mistake.length > 0 && m.solution.length > 0)
    .slice(0, 12);
}

function sanitizeTemplates(raw: unknown): SalesGuideTemplateItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t) => {
      const obj = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
      const item: SalesGuideTemplateItem = {
        label: clampString(obj.label, 200),
        content: clampString(obj.content, 3000),
      };
      const situationName = clampString(obj.situationName, 200);
      const whenToUse = clampString(obj.whenToUse, 400);
      const customerPrompt = clampString(obj.customerPrompt, 400);
      const afterSending = clampString(obj.afterSending, 400);
      const ifPositive = clampString(obj.ifPositive, 400);
      const ifObjection = clampString(obj.ifObjection, 400);
      if (situationName) item.situationName = situationName;
      if (whenToUse) item.whenToUse = whenToUse;
      if (customerPrompt) item.customerPrompt = customerPrompt;
      if (afterSending) item.afterSending = afterSending;
      if (ifPositive) item.ifPositive = ifPositive;
      if (ifObjection) item.ifObjection = ifObjection;
      return item;
    })
    .filter((t) => t.label.length > 0 && t.content.length > 0)
    .slice(0, 10);
}

function sanitizeConversations(raw: unknown): SalesGuideConversationScenario[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c) => {
      const obj = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const turns: SalesGuideConversationTurn[] = Array.isArray(obj.turns)
        ? obj.turns
            .map((turnRaw) => {
              const tObj = (turnRaw && typeof turnRaw === 'object' ? turnRaw : {}) as Record<
                string,
                unknown
              >;
              const turn: SalesGuideConversationTurn = {
                speaker: tObj.speaker === 'customer' ? 'customer' : 'reseller',
                message: clampString(tObj.message, 1200),
              };
              const note = clampString(tObj.note, 300);
              if (note) turn.note = note;
              return turn;
            })
            .filter((t) => t.message.length > 0)
            .slice(0, 12)
        : [];

      const scenario: SalesGuideConversationScenario = {
        scenarioTitle: clampString(obj.scenarioTitle, 200),
        turns,
      };
      const context = clampString(obj.context, 400);
      const outcomeNote = clampString(obj.outcomeNote, 400);
      if (context) scenario.context = context;
      if (outcomeNote) scenario.outcomeNote = outcomeNote;
      return scenario;
    })
    .filter((c) => c.scenarioTitle.length > 0 && c.turns.length > 0)
    .slice(0, 6);
}

function sanitizeComparisonTable(raw: unknown): SalesGuideTableData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const headers = Array.isArray(obj.headers)
    ? obj.headers.map((h) => clampString(h, 120)).filter(Boolean).slice(0, 6)
    : [];
  const rows = Array.isArray(obj.rows)
    ? obj.rows
        .map((r) => {
          const cellsRaw =
            r && typeof r === 'object' && Array.isArray((r as { cells?: unknown[] }).cells)
              ? (r as { cells: unknown[] }).cells
              : Array.isArray(r)
              ? r
              : [];
          return {
            cells: cellsRaw.map((c) => clampString(c, 300)).slice(0, 6),
          };
        })
        .filter((row) => row.cells.some((c) => c.length > 0))
        .slice(0, 15)
    : [];
  if (headers.length === 0 || rows.length === 0) return null;
  return {
    caption: clampString(obj.caption, 200),
    headers,
    rows,
  };
}

export function mapDocToSalesGuideLesson(
  docId: string,
  data: Record<string, unknown>
): SalesGuideLessonRecord {
  const starterMatch = STARTER_SALES_GUIDE_LESSONS.find((l) => l.lessonId === docId);
  const createdIso = toIsoStringSafe(data.createdAt, starterMatch?.createdAt || new Date().toISOString());
  const updatedIso = toIsoStringSafe(data.updatedAt, createdIso);
  const readingRaw = Number(data.readingTimeMinutes ?? starterMatch?.readingTimeMinutes ?? 6);
  const orderRaw = Number(data.orderIndex ?? starterMatch?.orderIndex ?? 1);
  const steps = sanitizeSteps(data.steps ?? starterMatch?.steps);
  const actionChecklist = sanitizeChecklist(data.actionChecklist ?? starterMatch?.actionChecklist);

  const record: SalesGuideLessonRecord = {
    lessonId: docId,
    categoryId: normalizeCategoryId(data.categoryId ?? starterMatch?.categoryId),
    title: clampString(data.title ?? starterMatch?.title, 240) || 'শিরোনামহীন পাঠ',
    learningObjective: clampString(
      data.learningObjective ?? starterMatch?.learningObjective,
      600
    ),
    difficulty: normalizeDifficulty(data.difficulty ?? starterMatch?.difficulty),
    readingTimeMinutes: Number.isFinite(readingRaw)
      ? Math.min(60, Math.max(1, Math.round(readingRaw)))
      : 6,
    orderIndex: Number.isFinite(orderRaw)
      ? Math.min(1000, Math.max(1, Math.round(orderRaw)))
      : 1,
    publicationStatus: data.publicationStatus === 'draft' ? 'draft' : 'published',
    featured: Boolean(data.featured),
    introduction: clampString(data.introduction ?? starterMatch?.introduction, 2500),
    whyImportant: clampString(data.whyImportant ?? starterMatch?.whyImportant, 2500),
    steps,
    examples: sanitizeExamples(data.examples ?? starterMatch?.examples),
    commonMistakes: sanitizeMistakes(data.commonMistakes ?? starterMatch?.commonMistakes),
    templates: sanitizeTemplates(
      Array.isArray(data.templates) && data.templates.length > 0
        ? data.templates
        : starterMatch?.templates
    ),
    conversations: sanitizeConversations(
      Array.isArray(data.conversations) && data.conversations.length > 0
        ? data.conversations
        : starterMatch?.conversations
    ),
    comparisonTable:
      data.comparisonTable === null
        ? null
        : sanitizeComparisonTable(data.comparisonTable ?? starterMatch?.comparisonTable),
    practicalTips: sanitizeSteps(data.practicalTips ?? starterMatch?.practicalTips),
    summary: clampString(data.summary ?? starterMatch?.summary, 1500),
    actionChecklist,
    actionTask: clampString(data.actionTask ?? starterMatch?.actionTask, 1200) || actionChecklist[0] || steps[0] || '',
    isStarterSeed: Boolean(data.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };

  return record;
}

export function mergeSalesGuideCategories(
  firestoreCategories: Partial<SalesGuideCategoryInfo>[] = []
): SalesGuideCategoryInfo[] {
  const byId = new Map<SalesGuideCategoryId, SalesGuideCategoryInfo>();

  SALES_GUIDE_CATEGORIES.forEach((base, idx) => {
    byId.set(base.id, {
      ...base,
      sortOrder: base.sortOrder ?? idx + 1,
      shortTitleBn: base.shortTitleBn || base.titleBn,
    });
  });

  for (const override of firestoreCategories) {
    if (!override || typeof override.id !== 'string' || !VALID_CATEGORY_IDS.has(override.id)) {
      continue;
    }
    const id = override.id as SalesGuideCategoryId;
    const base = byId.get(id);
    if (!base) continue;

    const rawSort = Number(override.sortOrder);
    const rawTitleBn = clampString(override.titleBn, 200);
    const cleanedTitleBn = rawTitleBn.replace(/\s*\([A-Za-z0-9\s&-]+\)\s*$/, '').trim();
    const shouldUseCanonicalTitle =
      !cleanedTitleBn ||
      !cleanedTitleBn.startsWith('কীভাবে করব —') ||
      cleanedTitleBn.includes('কাস্টমার ধরে রাখা');

    byId.set(id, {
      ...base,
      sortOrder: Number.isFinite(rawSort) && rawSort >= 1 ? Math.min(50, Math.round(rawSort)) : base.sortOrder,
      titleBn: shouldUseCanonicalTitle ? base.titleBn : cleanedTitleBn,
      shortTitleBn: shouldUseCanonicalTitle
        ? base.shortTitleBn
        : clampString(override.shortTitleBn, 120) || cleanedTitleBn,
      titleEn: clampString(override.titleEn, 120) || base.titleEn,
      taglineBn: clampString(override.taglineBn, 400) || base.taglineBn,
      updatedByEmail:
        typeof override.updatedByEmail === 'string' ? override.updatedByEmail : base.updatedByEmail,
      updatedAt: override.updatedAt ? toIsoStringSafe(override.updatedAt) : base.updatedAt,
    });
  }

  const sorted = Array.from(byId.values()).sort(
    (a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)
  );

  return sorted.map((cat, index) => ({
    ...cat,
    orderNumber: String(index + 1).padStart(2, '0'),
    sortOrder: index + 1,
  }));
}

export function mergeSalesGuideLessons(
  firestoreDocs: SalesGuideLessonRecord[],
  includeDrafts: boolean,
  deletedStarterIds: string[] = [],
  orderedCategories?: SalesGuideCategoryInfo[]
): SalesGuideLessonRecord[] {
  const deletedSet = new Set(deletedStarterIds);
  const byId = new Map<string, SalesGuideLessonRecord>();

  for (const starter of STARTER_SALES_GUIDE_LESSONS) {
    if (!deletedSet.has(starter.lessonId)) {
      byId.set(starter.lessonId, starter);
    }
  }

  for (const docItem of firestoreDocs) {
    if (!docItem || !docItem.lessonId || docItem.lessonId === SALES_GUIDE_META_REGISTRY_DOC_ID) {
      continue;
    }
    if (deletedSet.has(docItem.lessonId) && docItem.isStarterSeed) {
      continue;
    }
    byId.set(docItem.lessonId, docItem);
  }

  const orderLookup =
    orderedCategories && orderedCategories.length > 0
      ? orderedCategories.reduce((acc, cat, idx) => {
          acc[cat.id] = idx;
          return acc;
        }, {} as Record<SalesGuideCategoryId, number>)
      : CATEGORY_ORDER_MAP;

  const combined = Array.from(byId.values()).filter((lesson) =>
    includeDrafts ? true : lesson.publicationStatus === 'published'
  );

  combined.sort((a, b) => {
    const catDiff = (orderLookup[a.categoryId] ?? 99) - (orderLookup[b.categoryId] ?? 99);
    if (catDiff !== 0) return catDiff;
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    return a.createdAt.localeCompare(b.createdAt);
  });

  return combined;
}

export function filterSalesGuideLessons(
  lessons: SalesGuideLessonRecord[],
  options: {
    searchQuery?: string;
    categoryId?: SalesGuideCategoryId | 'all';
    savedOnly?: boolean;
    savedLessonIds?: string[];
  },
  categories: SalesGuideCategoryInfo[] = [...SALES_GUIDE_CATEGORIES]
): SalesGuideLessonRecord[] {
  const q = (options.searchQuery || '').trim().toLowerCase();
  const savedSet = new Set(options.savedLessonIds || []);

  return lessons.filter((lesson) => {
    if (options.categoryId && options.categoryId !== 'all' && lesson.categoryId !== options.categoryId) {
      return false;
    }
    if (options.savedOnly && !savedSet.has(lesson.lessonId)) {
      return false;
    }
    if (!q) return true;

    const catInfo = categories.find((c) => c.id === lesson.categoryId);
    const searchable = [
      lesson.title,
      lesson.learningObjective || '',
      lesson.introduction,
      lesson.whyImportant,
      lesson.summary,
      lesson.actionTask,
      catInfo?.titleBn || '',
      catInfo?.shortTitleBn || '',
      catInfo?.titleEn || '',
      catInfo?.taglineBn || '',
      ...lesson.steps,
      ...lesson.practicalTips,
      ...(lesson.actionChecklist || []),
      ...lesson.examples.flatMap((e) => [e.title, e.scenario, e.breakdown]),
      ...lesson.commonMistakes.flatMap((m) => [m.mistake, m.solution]),
      ...lesson.templates.flatMap((t) => [
        t.label,
        t.content,
        t.situationName || '',
        t.whenToUse || '',
        t.customerPrompt || '',
      ]),
      ...(lesson.conversations || []).flatMap((c) => [
        c.scenarioTitle,
        c.context || '',
        ...c.turns.map((turn) => turn.message),
      ]),
    ]
      .join(' ')
      .toLowerCase();

    return searchable.includes(q);
  });
}

export function getAdjacentLessons(
  orderedLessons: SalesGuideLessonRecord[],
  currentLessonId: string
): {
  previousLesson: SalesGuideLessonRecord | null;
  nextLesson: SalesGuideLessonRecord | null;
  currentIndex: number;
} {
  const idx = orderedLessons.findIndex((l) => l.lessonId === currentLessonId);
  if (idx === -1) {
    return { previousLesson: null, nextLesson: null, currentIndex: -1 };
  }
  return {
    previousLesson: idx > 0 ? orderedLessons[idx - 1] : null,
    nextLesson: idx < orderedLessons.length - 1 ? orderedLessons[idx + 1] : null,
    currentIndex: idx,
  };
}

export function getCategoryInfoById(
  categoryId: SalesGuideCategoryId,
  categories: SalesGuideCategoryInfo[] = [...SALES_GUIDE_CATEGORIES]
): SalesGuideCategoryInfo {
  return categories.find((c) => c.id === categoryId) || categories[0] || SALES_GUIDE_CATEGORIES[0];
}

// ============================================================================
// LOCAL CACHE HELPERS (QUOTA & OFFLINE RESILIENCE)
// ============================================================================

function readCachedLessons(): SalesGuideLessonRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LESSONS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((d) => mapDocToSalesGuideLesson(String(d?.lessonId || ''), d || {}));
  } catch {
    return [];
  }
}

function writeCachedLessons(lessons: SalesGuideLessonRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Store custom lessons and modified starter overrides cleanly
    window.localStorage.setItem(LESSONS_CACHE_KEY, JSON.stringify(lessons));
  } catch {
    // Ignore storage quota error cleanly (starter lessons remain bundled in app code)
  }
}

function readCachedCategories(): SalesGuideCategoryInfo[] {
  if (typeof window === 'undefined') return mergeSalesGuideCategories([]);
  try {
    const raw = window.localStorage.getItem(CATEGORIES_CACHE_KEY);
    if (!raw) return mergeSalesGuideCategories([]);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return mergeSalesGuideCategories([]);
    return mergeSalesGuideCategories(parsed);
  } catch {
    return mergeSalesGuideCategories([]);
  }
}

function writeCachedCategories(categories: SalesGuideCategoryInfo[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CATEGORIES_CACHE_KEY, JSON.stringify(categories));
  } catch {
    // Ignore storage quota error
  }
}

function readCachedDeletedStarters(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STARTER_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function writeCachedDeletedStarters(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DELETED_STARTER_CACHE_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // Ignore storage quota error
  }
}

export function getDefaultProgressRecord(uid = ''): SalesGuideLearningProgressRecord {
  return {
    uid,
    completedLessonIds: [],
    savedLessonIds: [],
    lastLessonId: '',
    lastCategoryId: '',
    updatedAt: new Date().toISOString(),
  };
}

export function readCachedSalesGuideProgress(uid: string): SalesGuideLearningProgressRecord {
  const key = `${PROGRESS_CACHE_PREFIX}${uid || 'guest'}`;
  if (typeof window === 'undefined') return getDefaultProgressRecord(uid);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return getDefaultProgressRecord(uid);
    const parsed = JSON.parse(raw) as Partial<SalesGuideLearningProgressRecord>;
    return {
      uid,
      completedLessonIds: Array.isArray(parsed.completedLessonIds)
        ? Array.from(new Set(parsed.completedLessonIds.filter((s): s is string => typeof s === 'string')))
        : [],
      savedLessonIds: Array.isArray(parsed.savedLessonIds)
        ? Array.from(new Set(parsed.savedLessonIds.filter((s): s is string => typeof s === 'string')))
        : [],
      lastLessonId: typeof parsed.lastLessonId === 'string' ? parsed.lastLessonId : '',
      lastCategoryId:
        typeof parsed.lastCategoryId === 'string' && VALID_CATEGORY_IDS.has(parsed.lastCategoryId)
          ? (parsed.lastCategoryId as SalesGuideCategoryId)
          : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return getDefaultProgressRecord(uid);
  }
}

export function writeCachedSalesGuideProgress(
  uid: string,
  progress: SalesGuideLearningProgressRecord
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${PROGRESS_CACHE_PREFIX}${uid || 'guest'}`;
    window.localStorage.setItem(key, JSON.stringify(progress));
  } catch {
    // Ignore quota error
  }
}

// ============================================================================
// REAL-TIME FIRESTORE SUBSCRIPTIONS (CATEGORIES + LESSONS + USER PROGRESS)
// ============================================================================

export function subscribeToSalesGuideCategories(
  onData: (categories: SalesGuideCategoryInfo[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestMerged = readCachedCategories();

  return createSharedMulticastSubscription<SalesGuideCategoryInfo[]>({
    key: 'salesGuide:categories:all',
    getInitialValue: () => latestMerged,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(latestMerged);
        return () => {};
      }

      const unsub = onSnapshot(
        collection(db, SALES_GUIDE_CATEGORIES_COLLECTION),
        (snapshot) => {
          const docs = snapshot.docs.map((d) => ({
            ...(d.data() as Partial<SalesGuideCategoryInfo>),
            id: d.id as SalesGuideCategoryId,
          }));
          latestMerged = mergeSalesGuideCategories(docs);
          writeCachedCategories(latestMerged);
          emit(latestMerged);
        },
        (error) => {
          emit(latestMerged);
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

export function subscribeToPublishedSalesGuideLessons(
  onData: (lessons: SalesGuideLessonRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: SalesGuideLessonRecord[] = readCachedLessons();
  let deletedStarterIds: string[] = readCachedDeletedStarters();

  const compute = () => mergeSalesGuideLessons(latestDocs, false, deletedStarterIds);

  return createSharedMulticastSubscription<SalesGuideLessonRecord[]>({
    key: 'salesGuide:lessons:published',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const q = query(
        collection(db, SALES_GUIDE_LESSONS_COLLECTION),
        where('publicationStatus', '==', 'published')
      );

      const unsub = onSnapshot(
        q,
        (snapshot) => {
          const docs: SalesGuideLessonRecord[] = [];
          let nextDeleted = [...deletedStarterIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === SALES_GUIDE_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterIds)
                ? raw.deletedStarterIds.filter((x): x is string => typeof x === 'string')
                : [];
              writeCachedDeletedStarters(nextDeleted);
              continue;
            }
            docs.push(mapDocToSalesGuideLesson(d.id, raw));
          }
          deletedStarterIds = nextDeleted;
          latestDocs = docs;
          writeCachedLessons(docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('সেলস গাইড পাঠ লোড করতে সাময়িক সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => unsub();
    },
  });
}

export function subscribeToAllSalesGuideLessonsForAdmin(
  onData: (lessons: SalesGuideLessonRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: SalesGuideLessonRecord[] = readCachedLessons();
  let deletedStarterIds: string[] = readCachedDeletedStarters();

  const compute = () => mergeSalesGuideLessons(latestDocs, true, deletedStarterIds);

  return createSharedMulticastSubscription<SalesGuideLessonRecord[]>({
    key: 'salesGuide:lessons:admin',
    getInitialValue: () => compute(),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(compute());
        return () => {};
      }

      const colRef = collection(db, SALES_GUIDE_LESSONS_COLLECTION);
      const unsub = onSnapshot(
        colRef,
        (snapshot) => {
          const docs: SalesGuideLessonRecord[] = [];
          let nextDeleted = [...deletedStarterIds];
          for (const d of snapshot.docs) {
            const raw = d.data() as Record<string, unknown>;
            if (d.id === SALES_GUIDE_META_REGISTRY_DOC_ID) {
              nextDeleted = Array.isArray(raw.deletedStarterIds)
                ? raw.deletedStarterIds.filter((x): x is string => typeof x === 'string')
                : [];
              writeCachedDeletedStarters(nextDeleted);
              continue;
            }
            docs.push(mapDocToSalesGuideLesson(d.id, raw));
          }
          deletedStarterIds = nextDeleted;
          latestDocs = docs;
          writeCachedLessons(docs);
          emit(compute());
        },
        (error) => {
          emit(compute());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('অ্যাডমিন সেলস গাইড ডাটা লোড করতে সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => unsub();
    },
  });
}

// ============================================================================
// UID-ISOLATED USER LEARNING PROGRESS SUBSCRIPTION & UPDATES
// ============================================================================

export function subscribeToUserSalesGuideProgress(
  uid: string | null | undefined,
  onData: (progress: SalesGuideLearningProgressRecord) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    onData(readCachedSalesGuideProgress(''));
    return () => {};
  }

  return createSharedMulticastSubscription<SalesGuideLearningProgressRecord>({
    key: `salesGuide:progress:user:${cleanUid}`,
    getInitialValue: () =>
      salesGuideUserProgressPrivateCache.get(cleanUid) || readCachedSalesGuideProgress(cleanUid),
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(
          salesGuideUserProgressPrivateCache.get(cleanUid) || readCachedSalesGuideProgress(cleanUid)
        );
        return () => {};
      }

      const ref = doc(
        db,
        'users',
        cleanUid,
        SALES_GUIDE_PROGRESS_SUBCOLLECTION,
        SALES_GUIDE_PROGRESS_DOC_ID
      );

      return onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            const cached = { ...readCachedSalesGuideProgress(cleanUid), uid: cleanUid };
            salesGuideUserProgressPrivateCache.set(cleanUid, cached);
            emit(cached);
            return;
          }
          const raw = snap.data() as Record<string, unknown>;
          const mapped: SalesGuideLearningProgressRecord = {
            uid: cleanUid,
            completedLessonIds: Array.isArray(raw.completedLessonIds)
              ? Array.from(
                  new Set(raw.completedLessonIds.filter((s): s is string => typeof s === 'string'))
                ).slice(0, 500)
              : [],
            savedLessonIds: Array.isArray(raw.savedLessonIds)
              ? Array.from(
                  new Set(raw.savedLessonIds.filter((s): s is string => typeof s === 'string'))
                ).slice(0, 500)
              : [],
            lastLessonId: typeof raw.lastLessonId === 'string' ? raw.lastLessonId.slice(0, 128) : '',
            lastCategoryId:
              typeof raw.lastCategoryId === 'string' && VALID_CATEGORY_IDS.has(raw.lastCategoryId)
                ? (raw.lastCategoryId as SalesGuideCategoryId)
                : '',
            updatedAt: toIsoStringSafe(raw.updatedAt),
          };
          salesGuideUserProgressPrivateCache.set(cleanUid, mapped);
          writeCachedSalesGuideProgress(cleanUid, mapped);
          emit(mapped);
        },
        (error) => {
          emit(
            salesGuideUserProgressPrivateCache.get(cleanUid) || readCachedSalesGuideProgress(cleanUid)
          );
          if (!isFirestoreQuotaError(error) && !isOfflineOrTokenServiceError(error)) {
            emitError(error instanceof Error ? error : new Error(String(error)));
          }
        }
      );
    },
  });
}

/**
 * Safe cursor-paginated Sales Guide Lessons loader (0 data loss, 0 composite index changes).
 */
export async function fetchSalesGuideLessonsPage(params?: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  publishedOnly?: boolean;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<SalesGuideLessonRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params?.pageSize, 50, 10, 100);
  const cursorDoc = params?.cursorDoc ?? null;
  const publishedOnly = params?.publishedOnly !== false;
  const cacheKey = `salesGuide:lessons:${publishedOnly ? 'pub' : 'all'}:${safePageSize}:${cursorDoc?.id || 'first'}`;

  if (params?.forceRefresh) {
    salesGuideLessonsPagePublicCache.invalidatePrefix('salesGuide:lessons:');
  } else {
    const cached = salesGuideLessonsPagePublicCache.get(cacheKey);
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

  return salesGuideReadCoalescer.coalesce(cacheKey, async () => {
    const colRef = collection(db, SALES_GUIDE_LESSONS_COLLECTION);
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
          if (docSnap.id === SALES_GUIDE_META_REGISTRY_DOC_ID) return null;
          return mapDocToSalesGuideLesson(docSnap.id, docSnap.data() as Record<string, unknown>);
        })
        .filter((x): x is SalesGuideLessonRecord => x !== null);
      const result: CursorPageResult<SalesGuideLessonRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        nextCursor,
        hasMore,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      salesGuideLessonsPagePublicCache.set(cacheKey, result);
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

export async function saveUserSalesGuideProgress(
  uid: string | null | undefined,
  nextProgress: SalesGuideLearningProgressRecord
): Promise<void> {
  const sanitized: SalesGuideLearningProgressRecord = {
    uid: uid || '',
    completedLessonIds: Array.from(new Set(nextProgress.completedLessonIds)).slice(0, 500),
    savedLessonIds: Array.from(new Set(nextProgress.savedLessonIds)).slice(0, 500),
    lastLessonId: clampString(nextProgress.lastLessonId, 128),
    lastCategoryId: nextProgress.lastCategoryId
      ? normalizeCategoryId(nextProgress.lastCategoryId)
      : '',
    updatedAt: new Date().toISOString(),
  };

  writeCachedSalesGuideProgress(uid || '', sanitized);

  if (!uid) {
    return;
  }

  const ref = doc(
    db,
    'users',
    uid,
    SALES_GUIDE_PROGRESS_SUBCOLLECTION,
    SALES_GUIDE_PROGRESS_DOC_ID
  );
  await setDoc(ref, sanitized, { merge: true });
}

// ============================================================================
// ADMIN CATEGORY MANAGEMENT (EDIT DESCRIPTIONS & REORDER 10 CATEGORIES)
// ============================================================================

export async function adminSaveSalesGuideCategories(
  categories: SalesGuideCategoryInfo[]
): Promise<SalesGuideCategoryInfo[]> {
  const user = auth.currentUser;
  const actorEmail = clampString(user?.email || 'smhasibur01324@gmail.com', 180);
  const nowIso = new Date().toISOString();

  const normalized = mergeSalesGuideCategories(categories).map((cat, idx) => ({
    id: cat.id,
    orderNumber: String(idx + 1).padStart(2, '0'),
    sortOrder: idx + 1,
    titleBn: clampString(cat.titleBn, 200),
    shortTitleBn: clampString(cat.shortTitleBn || cat.titleBn, 120),
    titleEn: clampString(cat.titleEn, 120),
    taglineBn: clampString(cat.taglineBn, 400),
    updatedByEmail: actorEmail,
    updatedAt: nowIso,
  }));

  const batch = writeBatch(db);
  for (const item of normalized) {
    batch.set(doc(db, SALES_GUIDE_CATEGORIES_COLLECTION, item.id), item);
  }

  try {
    await batch.commit();
    writeCachedCategories(normalized);
    return normalized;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch('/api/admin/sales-guide/categories', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ categories: normalized }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'অধ্যায়ের তথ্য সংরক্ষণ ব্যর্থ হয়েছে।');
    }
    writeCachedCategories(normalized);
    return normalized;
  }
}

// ============================================================================
// ADMIN LESSON CONTENT MANAGEMENT (CRUD, REORDER, PUBLISH, FEATURE, DELETE)
// ============================================================================

export interface AdminSaveSalesGuideLessonInput {
  lessonId?: string;
  categoryId: SalesGuideCategoryId;
  title: string;
  learningObjective?: string;
  difficulty: SalesGuideDifficulty;
  readingTimeMinutes: number;
  orderIndex: number;
  publicationStatus: 'published' | 'draft';
  featured: boolean;
  introduction: string;
  whyImportant: string;
  steps: string[];
  examples: SalesGuideExampleItem[];
  commonMistakes: SalesGuideMistakeItem[];
  templates: SalesGuideTemplateItem[];
  conversations?: SalesGuideConversationScenario[];
  comparisonTable?: SalesGuideTableData | null;
  practicalTips: string[];
  summary: string;
  actionChecklist?: string[];
  actionTask: string;
  isStarterSeed?: boolean;
  createdAt?: string;
}

function buildLessonFirestorePayload(
  input: AdminSaveSalesGuideLessonInput,
  actor: { uid: string; email: string }
): SalesGuideLessonRecord {
  const nowIso = new Date().toISOString();
  const lessonId =
    input.lessonId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.lessonId)
      ? input.lessonId
      : sanitizeSalesGuideDocId('sgcustom', input.title);

  const starterMatch = STARTER_SALES_GUIDE_LESSONS.find((l) => l.lessonId === lessonId);
  const readingMin = Number(input.readingTimeMinutes);
  const orderIdx = Number(input.orderIndex);
  const steps = sanitizeSteps(input.steps);
  const actionChecklist = sanitizeChecklist(input.actionChecklist);

  return {
    lessonId,
    categoryId: normalizeCategoryId(input.categoryId),
    title: clampString(input.title, 240) || 'শিরোনামহীন পাঠ',
    learningObjective: clampString(input.learningObjective, 600),
    difficulty: normalizeDifficulty(input.difficulty),
    readingTimeMinutes: Number.isFinite(readingMin)
      ? Math.min(60, Math.max(1, Math.round(readingMin)))
      : 6,
    orderIndex: Number.isFinite(orderIdx) ? Math.min(1000, Math.max(1, Math.round(orderIdx))) : 1,
    publicationStatus: input.publicationStatus === 'draft' ? 'draft' : 'published',
    featured: Boolean(input.featured),
    introduction: clampString(input.introduction, 2500),
    whyImportant: clampString(input.whyImportant, 2500),
    steps,
    examples: sanitizeExamples(input.examples),
    commonMistakes: sanitizeMistakes(input.commonMistakes),
    templates: sanitizeTemplates(input.templates),
    conversations: sanitizeConversations(input.conversations),
    comparisonTable: sanitizeComparisonTable(input.comparisonTable),
    practicalTips: sanitizeSteps(input.practicalTips),
    summary: clampString(input.summary, 1500),
    actionChecklist,
    actionTask: clampString(input.actionTask, 1200) || actionChecklist[0] || steps[0] || '',
    isStarterSeed: Boolean(input.isStarterSeed ?? starterMatch?.isStarterSeed),
    updatedByUid: clampString(actor.uid, 128),
    updatedByEmail: clampString(actor.email, 180),
    createdAt: input.createdAt || starterMatch?.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

export async function adminSaveSalesGuideLesson(
  input: AdminSaveSalesGuideLessonInput
): Promise<SalesGuideLessonRecord> {
  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };
  const payload = buildLessonFirestorePayload(input, actor);

  const docRef = doc(db, SALES_GUIDE_LESSONS_COLLECTION, payload.lessonId);
  try {
    await setDoc(docRef, payload);
    if (payload.isStarterSeed) {
      const deleted = readCachedDeletedStarters().filter((id) => id !== payload.lessonId);
      writeCachedDeletedStarters(deleted);
    }
    return payload;
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch('/api/admin/sales-guide/lessons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ lesson: payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'পাঠ সংরক্ষণ করতে ব্যর্থ হয়েছে।');
    }
    return payload;
  }
}

export async function adminToggleSalesGuideLessonPublication(
  lesson: SalesGuideLessonRecord
): Promise<SalesGuideLessonRecord> {
  const nextStatus = lesson.publicationStatus === 'published' ? 'draft' : 'published';
  return adminSaveSalesGuideLesson({
    ...lesson,
    publicationStatus: nextStatus,
  });
}

export async function adminToggleSalesGuideLessonFeatured(
  lesson: SalesGuideLessonRecord
): Promise<SalesGuideLessonRecord> {
  return adminSaveSalesGuideLesson({
    ...lesson,
    featured: !lesson.featured,
  });
}

export async function adminReorderSalesGuideLessons(
  reorderedLessons: SalesGuideLessonRecord[]
): Promise<void> {
  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };
  const nowIso = new Date().toISOString();

  const payloads: SalesGuideLessonRecord[] = reorderedLessons.map((lesson, index) => ({
    ...lesson,
    orderIndex: index + 1,
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    updatedAt: nowIso,
  }));

  try {
    const CHUNK = 25;
    for (let i = 0; i < payloads.length; i += CHUNK) {
      const batch = writeBatch(db);
      payloads.slice(i, i + CHUNK).forEach((updated) => {
        batch.set(doc(db, SALES_GUIDE_LESSONS_COLLECTION, updated.lessonId), updated);
      });
      await batch.commit();
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;
    for (const item of payloads) {
      const res = await fetch('/api/admin/sales-guide/lessons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ lesson: item }),
      });
      if (!res.ok) {
        throw new Error('পাঠের ক্রম (Order) সংরক্ষণ ব্যর্থ হয়েছে।');
      }
    }
  }
}

export async function adminDeleteSalesGuideLesson(lesson: SalesGuideLessonRecord): Promise<void> {
  const isStarter = STARTER_SALES_GUIDE_LESSONS.some((s) => s.lessonId === lesson.lessonId);
  const user = auth.currentUser;
  const actorEmail = user?.email || 'smhasibur01324@gmail.com';
  const nowIso = new Date().toISOString();

  try {
    if (isStarter) {
      const nextDeleted = Array.from(
        new Set([...readCachedDeletedStarters(), lesson.lessonId])
      );
      writeCachedDeletedStarters(nextDeleted);
      await setDoc(doc(db, SALES_GUIDE_LESSONS_COLLECTION, SALES_GUIDE_META_REGISTRY_DOC_ID), {
        lessonId: SALES_GUIDE_META_REGISTRY_DOC_ID,
        categoryId: 'organic-marketing',
        title: 'Sales Guide Registry',
        learningObjective: 'System registry',
        difficulty: 'beginner',
        readingTimeMinutes: 1,
        orderIndex: 999,
        publicationStatus: 'published',
        featured: false,
        introduction: 'System registry for starter curriculum state.',
        whyImportant: 'System registry',
        steps: ['Registry'],
        examples: [],
        commonMistakes: [],
        templates: [],
        conversations: [],
        practicalTips: [],
        summary: 'System registry',
        actionChecklist: [],
        actionTask: 'Registry',
        deletedStarterIds: nextDeleted,
        updatedByUid: user?.uid || 'admin',
        updatedByEmail: actorEmail,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      await deleteDoc(doc(db, SALES_GUIDE_LESSONS_COLLECTION, lesson.lessonId));
    }
  } catch (clientErr) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (!token) throw clientErr;

    const res = await fetch(`/api/admin/sales-guide/lessons/${encodeURIComponent(lesson.lessonId)}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isStarter }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.messageBn || 'পাঠ মুছে ফেলতে ব্যর্থ হয়েছে।');
    }
  }
}

export async function adminSeedStarterSalesGuideCurriculum(): Promise<{ count: number }> {
  const user = auth.currentUser;
  const actor = {
    uid: user?.uid || 'admin',
    email: user?.email || 'smhasibur01324@gmail.com',
  };
  const nowIso = new Date().toISOString();

  writeCachedDeletedStarters([]);

  // 1. Seed categories + meta registry doc in first batch
  const metaBatch = writeBatch(db);
  metaBatch.set(doc(db, SALES_GUIDE_LESSONS_COLLECTION, SALES_GUIDE_META_REGISTRY_DOC_ID), {
    lessonId: SALES_GUIDE_META_REGISTRY_DOC_ID,
    categoryId: 'organic-marketing',
    title: 'Sales Guide Registry',
    learningObjective: 'System registry',
    difficulty: 'beginner',
    readingTimeMinutes: 1,
    orderIndex: 999,
    publicationStatus: 'published',
    featured: false,
    introduction: 'System registry for starter curriculum state.',
    whyImportant: 'System registry',
    steps: ['Registry'],
    examples: [],
    commonMistakes: [],
    templates: [],
    conversations: [],
    practicalTips: [],
    summary: 'System registry',
    actionChecklist: [],
    actionTask: 'Registry',
    deletedStarterIds: [],
    updatedByUid: actor.uid,
    updatedByEmail: actor.email,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  SALES_GUIDE_CATEGORIES.forEach((cat, idx) => {
    metaBatch.set(doc(db, SALES_GUIDE_CATEGORIES_COLLECTION, cat.id), {
      id: cat.id,
      orderNumber: cat.orderNumber,
      sortOrder: idx + 1,
      titleBn: cat.titleBn,
      shortTitleBn: cat.shortTitleBn || cat.titleBn,
      titleEn: cat.titleEn,
      taglineBn: cat.taglineBn,
      updatedByEmail: actor.email,
      updatedAt: nowIso,
    });
  });

  await metaBatch.commit();

  // 2. Chunk starter lessons into safe batches of 25 writes
  const CHUNK_SIZE = 25;
  for (let i = 0; i < STARTER_SALES_GUIDE_LESSONS.length; i += CHUNK_SIZE) {
    const slice = STARTER_SALES_GUIDE_LESSONS.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const starter of slice) {
      const payload: SalesGuideLessonRecord = {
        ...starter,
        learningObjective: starter.learningObjective || '',
        conversations: starter.conversations || [],
        actionChecklist: starter.actionChecklist || [],
        updatedByUid: actor.uid,
        updatedByEmail: actor.email,
        updatedAt: nowIso,
      };
      batch.set(doc(db, SALES_GUIDE_LESSONS_COLLECTION, starter.lessonId), payload);
    }
    await batch.commit();
  }

  return { count: STARTER_SALES_GUIDE_LESSONS.length };
}
