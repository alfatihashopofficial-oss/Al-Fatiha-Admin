import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FolderKanban,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { SALES_GUIDE_CATEGORIES } from '../../data/salesGuideStarterContent';
import {
  adminDeleteSalesGuideLesson,
  adminReorderSalesGuideLessons,
  adminSaveSalesGuideCategories,
  adminSaveSalesGuideLesson,
  adminSeedStarterSalesGuideCurriculum,
  adminToggleSalesGuideLessonFeatured,
  adminToggleSalesGuideLessonPublication,
  getCategoryInfoById,
  mergeSalesGuideCategories,
  subscribeToAllSalesGuideLessonsForAdmin,
  subscribeToSalesGuideCategories,
} from '../../services/salesGuideService';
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

interface SalesGuideManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

interface LessonEditorState {
  lessonId?: string;
  categoryId: SalesGuideCategoryId;
  title: string;
  learningObjective: string;
  difficulty: SalesGuideDifficulty;
  readingTimeMinutes: string;
  orderIndex: string;
  publicationStatus: 'published' | 'draft';
  featured: boolean;
  introduction: string;
  whyImportant: string;
  stepsText: string;
  practicalTipsText: string;
  examples: SalesGuideExampleItem[];
  commonMistakes: SalesGuideMistakeItem[];
  templates: SalesGuideTemplateItem[];
  conversations: SalesGuideConversationScenario[];
  hasTable: boolean;
  tableCaption: string;
  tableHeadersText: string;
  tableRowsText: string;
  summary: string;
  actionChecklistText: string;
  actionTask: string;
  isStarterSeed?: boolean;
  createdAt?: string;
}

function createEmptyEditor(
  defaultCategory: SalesGuideCategoryId,
  nextOrderIndex: number
): LessonEditorState {
  return {
    categoryId: defaultCategory,
    title: '',
    learningObjective: '',
    difficulty: 'beginner',
    readingTimeMinutes: '6',
    orderIndex: String(nextOrderIndex),
    publicationStatus: 'published',
    featured: false,
    introduction: '',
    whyImportant: '',
    stepsText: '',
    practicalTipsText: '',
    examples: [{ title: '', scenario: '', breakdown: '' }],
    commonMistakes: [{ mistake: '', solution: '' }],
    templates: [{ label: '', content: '' }],
    conversations: [],
    hasTable: false,
    tableCaption: '',
    tableHeadersText: '',
    tableRowsText: '',
    summary: '',
    actionChecklistText: '',
    actionTask: '',
  };
}

function lessonToEditorState(lesson: SalesGuideLessonRecord): LessonEditorState {
  const table = lesson.comparisonTable || null;
  const checklist =
    lesson.actionChecklist && lesson.actionChecklist.length > 0
      ? lesson.actionChecklist
      : lesson.actionTask
      ? [lesson.actionTask]
      : [];

  return {
    lessonId: lesson.lessonId,
    categoryId: lesson.categoryId,
    title: lesson.title,
    learningObjective: lesson.learningObjective || '',
    difficulty: lesson.difficulty,
    readingTimeMinutes: String(lesson.readingTimeMinutes),
    orderIndex: String(lesson.orderIndex),
    publicationStatus: lesson.publicationStatus,
    featured: lesson.featured,
    introduction: lesson.introduction,
    whyImportant: lesson.whyImportant,
    stepsText: lesson.steps.join('\n'),
    practicalTipsText: lesson.practicalTips.join('\n'),
    examples:
      lesson.examples.length > 0
        ? lesson.examples.map((e) => ({ ...e }))
        : [{ title: '', scenario: '', breakdown: '' }],
    commonMistakes:
      lesson.commonMistakes.length > 0
        ? lesson.commonMistakes.map((m) => ({ ...m }))
        : [{ mistake: '', solution: '' }],
    templates:
      lesson.templates.length > 0
        ? lesson.templates.map((t) => ({ ...t }))
        : [{ label: '', content: '' }],
    conversations:
      lesson.conversations && lesson.conversations.length > 0
        ? lesson.conversations.map((c) => ({
            ...c,
            turns: c.turns.map((turn) => ({ ...turn })),
          }))
        : [],
    hasTable: Boolean(table && table.headers.length > 0 && table.rows.length > 0),
    tableCaption: table?.caption || '',
    tableHeadersText: table ? table.headers.join(' | ') : '',
    tableRowsText: table ? table.rows.map((r) => r.cells.join(' | ')).join('\n') : '',
    summary: lesson.summary,
    actionChecklistText: checklist.join('\n'),
    actionTask: lesson.actionTask,
    isStarterSeed: lesson.isStarterSeed,
    createdAt: lesson.createdAt,
  };
}

export const SalesGuideManagementTab: React.FC<SalesGuideManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const [subTab, setSubTab] = useState<'lessons' | 'categories'>('lessons');
  const [rawLessons, setRawLessons] = useState<SalesGuideLessonRecord[]>([]);
  const [liveCategories, setLiveCategories] = useState<SalesGuideCategoryInfo[]>(() =>
    mergeSalesGuideCategories([])
  );
  const [categoryDrafts, setCategoryDrafts] = useState<SalesGuideCategoryInfo[]>(() =>
    mergeSalesGuideCategories([])
  );
  const [categoryDirty, setCategoryDirty] = useState(false);
  const [savingCategories, setSavingCategories] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<SalesGuideCategoryId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');

  const [editorModal, setEditorModal] = useState<LessonEditorState | null>(null);
  const [expandedTemplateMetaIdx, setExpandedTemplateMetaIdx] = useState<Record<number, boolean>>(
    {}
  );
  const [deleteTarget, setDeleteTarget] = useState<SalesGuideLessonRecord | null>(null);
  const [busyActionId, setBusyActionId] = useState<string>('');
  const [savingLesson, setSavingLesson] = useState(false);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    const unsubLessons = subscribeToAllSalesGuideLessonsForAdmin(
      (list) => setRawLessons(list),
      (err) => onFeedback('error', err.message)
    );
    const unsubCats = subscribeToSalesGuideCategories(
      (cats) => {
        setLiveCategories(cats);
        setCategoryDrafts((prev) => (categoryDirty ? prev : cats));
      },
      (err) => onFeedback('error', err.message)
    );
    return () => {
      unsubLessons();
      unsubCats();
    };
  }, [isAuthorizedAdmin, onFeedback, categoryDirty]);

  const lessons = useMemo(() => {
    const orderLookup = liveCategories.reduce((acc, cat, idx) => {
      acc[cat.id] = idx;
      return acc;
    }, {} as Record<SalesGuideCategoryId, number>);
    return [...rawLessons].sort((a, b) => {
      const catDiff = (orderLookup[a.categoryId] ?? 99) - (orderLookup[b.categoryId] ?? 99);
      if (catDiff !== 0) return catDiff;
      if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [rawLessons, liveCategories]);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lessons.filter((l) => {
      if (categoryFilter !== 'all' && l.categoryId !== categoryFilter) return false;
      if (statusFilter !== 'all' && l.publicationStatus !== statusFilter) return false;
      if (!q) return true;
      const cat = getCategoryInfoById(l.categoryId, liveCategories);
      return (
        l.title.toLowerCase().includes(q) ||
        (l.learningObjective || '').toLowerCase().includes(q) ||
        l.introduction.toLowerCase().includes(q) ||
        cat.titleBn.toLowerCase().includes(q) ||
        cat.titleEn.toLowerCase().includes(q)
      );
    });
  }, [lessons, liveCategories, searchQuery, categoryFilter, statusFilter]);

  const stats = useMemo(() => {
    const published = lessons.filter((l) => l.publicationStatus === 'published').length;
    const draft = lessons.filter((l) => l.publicationStatus === 'draft').length;
    const featured = lessons.filter((l) => l.featured).length;
    return { total: lessons.length, published, draft, featured };
  }, [lessons]);

  const openCreateModal = () => {
    const defaultCat: SalesGuideCategoryId =
      categoryFilter !== 'all' ? categoryFilter : liveCategories[0]?.id || 'organic-marketing';
    const nextOrder = lessons.filter((l) => l.categoryId === defaultCat).length + 1;
    setExpandedTemplateMetaIdx({});
    setEditorModal(createEmptyEditor(defaultCat, nextOrder));
  };

  const openEditModal = (lesson: SalesGuideLessonRecord) => {
    const metaOpen: Record<number, boolean> = {};
    lesson.templates.forEach((t, idx) => {
      if (
        t.situationName ||
        t.whenToUse ||
        t.customerPrompt ||
        t.afterSending ||
        t.ifPositive ||
        t.ifObjection
      ) {
        metaOpen[idx] = true;
      }
    });
    setExpandedTemplateMetaIdx(metaOpen);
    setEditorModal(lessonToEditorState(lesson));
  };

  const handleMoveCategoryDraft = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= categoryDrafts.length) return;
    const next = [...categoryDrafts];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setCategoryDrafts(
      next.map((c, idx) => ({
        ...c,
        sortOrder: idx + 1,
        orderNumber: String(idx + 1).padStart(2, '0'),
      }))
    );
    setCategoryDirty(true);
  };

  const handleUpdateCategoryField = (
    index: number,
    field: 'titleBn' | 'shortTitleBn' | 'titleEn' | 'taglineBn',
    value: string
  ) => {
    const next = [...categoryDrafts];
    next[index] = { ...next[index], [field]: value };
    setCategoryDrafts(next);
    setCategoryDirty(true);
  };

  const handleResetCategoriesToDefault = () => {
    const defaults = mergeSalesGuideCategories([...SALES_GUIDE_CATEGORIES]);
    setCategoryDrafts(defaults);
    setCategoryDirty(true);
  };

  const handleSaveCategories = async () => {
    for (const cat of categoryDrafts) {
      if (
        cat.titleBn.trim().length < 2 ||
        cat.titleEn.trim().length < 2 ||
        cat.taglineBn.trim().length < 2
      ) {
        onFeedback(
          'error',
          `অধ্যায় "${cat.orderNumber}"-এর বাংলা শিরোনাম, ইংরেজি নাম এবং বিবরণ সঠিকভাবে পূরণ করুন।`
        );
        return;
      }
    }

    setSavingCategories(true);
    try {
      const saved = await adminSaveSalesGuideCategories(categoryDrafts);
      setLiveCategories(saved);
      setCategoryDrafts(saved);
      setCategoryDirty(false);
      onFeedback('success', '১০টি অধ্যায়ের ক্রম ও বিবরণ সফলভাবে Firestore-এ সংরক্ষিত হয়েছে।');
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'অধ্যায়ের তথ্য সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setSavingCategories(false);
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorModal) return;

    const title = editorModal.title.trim();
    const intro = editorModal.introduction.trim();
    const whyImp = editorModal.whyImportant.trim();
    const steps = editorModal.stepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const practicalTips = editorModal.practicalTipsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const actionChecklist = editorModal.actionChecklistText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (title.length < 2 || intro.length < 5 || whyImp.length < 5 || steps.length === 0) {
      onFeedback(
        'error',
        'অনুগ্রহ করে পাঠের শিরোনাম, ভূমিকা, গুরুত্ব এবং অন্তত ১টি ধাপ সঠিকভাবে পূরণ করুন।'
      );
      return;
    }

    let comparisonTable: SalesGuideTableData | null = null;
    if (editorModal.hasTable) {
      const headers = editorModal.tableHeadersText
        .split('|')
        .map((h) => h.trim())
        .filter(Boolean);
      const rows = editorModal.tableRowsText
        .split('\n')
        .map((line) => ({
          cells: line.split('|').map((c) => c.trim()),
        }))
        .filter((row) => row.cells.some(Boolean));

      if (headers.length > 0 && rows.length > 0) {
        comparisonTable = {
          caption: editorModal.tableCaption.trim(),
          headers,
          rows,
        };
      }
    }

    const cleanedTemplates: SalesGuideTemplateItem[] = editorModal.templates
      .filter((t) => t.label.trim() && t.content.trim())
      .map((t) => {
        const out: SalesGuideTemplateItem = {
          label: t.label.trim(),
          content: t.content.trim(),
        };
        if (t.situationName?.trim()) out.situationName = t.situationName.trim();
        if (t.whenToUse?.trim()) out.whenToUse = t.whenToUse.trim();
        if (t.customerPrompt?.trim()) out.customerPrompt = t.customerPrompt.trim();
        if (t.afterSending?.trim()) out.afterSending = t.afterSending.trim();
        if (t.ifPositive?.trim()) out.ifPositive = t.ifPositive.trim();
        if (t.ifObjection?.trim()) out.ifObjection = t.ifObjection.trim();
        return out;
      });

    const cleanedConversations: SalesGuideConversationScenario[] = editorModal.conversations
      .map((conv) => ({
        scenarioTitle: conv.scenarioTitle.trim(),
        context: conv.context?.trim() || undefined,
        outcomeNote: conv.outcomeNote?.trim() || undefined,
        turns: conv.turns
          .filter((turn) => turn.message.trim().length > 0)
          .map((turn) => ({
            speaker: turn.speaker,
            message: turn.message.trim(),
            note: turn.note?.trim() || undefined,
          })),
      }))
      .filter((conv) => conv.scenarioTitle.length > 0 && conv.turns.length > 0);

    setSavingLesson(true);
    try {
      await adminSaveSalesGuideLesson({
        lessonId: editorModal.lessonId,
        categoryId: editorModal.categoryId,
        title,
        learningObjective: editorModal.learningObjective.trim(),
        difficulty: editorModal.difficulty,
        readingTimeMinutes: Number(editorModal.readingTimeMinutes) || 6,
        orderIndex: Number(editorModal.orderIndex) || 1,
        publicationStatus: editorModal.publicationStatus,
        featured: editorModal.featured,
        introduction: intro,
        whyImportant: whyImp,
        steps,
        examples: editorModal.examples.filter((ex) => ex.title.trim() || ex.breakdown.trim()),
        commonMistakes: editorModal.commonMistakes.filter(
          (m) => m.mistake.trim() && m.solution.trim()
        ),
        templates: cleanedTemplates,
        conversations: cleanedConversations,
        comparisonTable,
        practicalTips,
        summary: editorModal.summary.trim() || intro.slice(0, 240),
        actionChecklist,
        actionTask: editorModal.actionTask.trim() || actionChecklist[0] || steps[0],
        isStarterSeed: editorModal.isStarterSeed,
        createdAt: editorModal.createdAt,
      });
      onFeedback('success', 'সেলস গাইড পাঠ সফলভাবে Firestore-এ সংরক্ষিত হয়েছে।');
      setEditorModal(null);
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'পাঠ সংরক্ষণ করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setSavingLesson(false);
    }
  };

  const handleTogglePublication = async (lesson: SalesGuideLessonRecord) => {
    setBusyActionId(lesson.lessonId);
    try {
      await adminToggleSalesGuideLessonPublication(lesson);
      onFeedback(
        'success',
        lesson.publicationStatus === 'published'
          ? 'পাঠটি ড্রাফট (অপ্রকাশিত) করা হয়েছে।'
          : 'পাঠটি ইউজারদের জন্য প্রকাশিত হয়েছে।'
      );
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।'
      );
    } finally {
      setBusyActionId('');
    }
  };

  const handleToggleFeatured = async (lesson: SalesGuideLessonRecord) => {
    setBusyActionId(lesson.lessonId);
    try {
      await adminToggleSalesGuideLessonFeatured(lesson);
      onFeedback(
        'success',
        lesson.featured ? 'ফিচার্ড তালিকা থেকে সরানো হয়েছে।' : 'পাঠটি ফিচার্ড করা হয়েছে।'
      );
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'ফিচার্ড আপডেট ব্যর্থ হয়েছে।'
      );
    } finally {
      setBusyActionId('');
    }
  };

  const handleMoveLesson = async (
    lesson: SalesGuideLessonRecord,
    direction: 'up' | 'down'
  ) => {
    const sameCategory = lessons.filter((l) => l.categoryId === lesson.categoryId);
    const idx = sameCategory.findIndex((l) => l.lessonId === lesson.lessonId);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || targetIdx < 0 || targetIdx >= sameCategory.length) return;

    const reordered = [...sameCategory];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    setBusyActionId(lesson.lessonId);
    try {
      await adminReorderSalesGuideLessons(reordered);
      onFeedback('success', 'পাঠের ক্রম (Order) আপডেট হয়েছে।');
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'ক্রম পরিবর্তন ব্যর্থ হয়েছে।'
      );
    } finally {
      setBusyActionId('');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyActionId(deleteTarget.lessonId);
    try {
      await adminDeleteSalesGuideLesson(deleteTarget);
      onFeedback('success', 'পাঠটি সফলভাবে মুছে ফেলা হয়েছে।');
      setDeleteTarget(null);
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'পাঠ মুছে ফেলা যায়নি।'
      );
    } finally {
      setBusyActionId('');
    }
  };

  const handleSeedStarterCurriculum = async () => {
    setSeeding(true);
    try {
      const res = await adminSeedStarterSalesGuideCurriculum();
      onFeedback(
        'success',
        `${res.count}টি পূর্ণাঙ্গ লিখিত পাঠ এবং ১০টি অধ্যায় Firestore-এ সিঙ্ক হয়েছে।`
      );
    } catch (err: unknown) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'কারিকুলাম সিঙ্ক করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-teal-700 uppercase tracking-wide">
            <BookOpen className="w-4 h-4" />
            <span>লিখিত সেলস গাইড সিএমএস (Text-Only Curriculum CMS)</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">
            সেলস গাইড ম্যানেজমেন্ট (১০টি অধ্যায় ও ১১৫+ পাঠ)
          </h2>
          <p className="text-xs text-slate-600 max-w-2xl">
            এখান থেকে ১০টি নির্ধারিত অধ্যায়ের ক্রম ও বিবরণ পরিবর্তন করুন এবং সম্পূর্ণ টেক্সট-ভিত্তিক বাংলা পাঠ, বাস্তব কথোপকথন, কপিযোগ্য স্ক্রিপ্ট ও অ্যাকশন চেকলিস্ট পরিচালনা করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeedStarterCurriculum}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {seeding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Database className="w-3.5 h-3.5 text-teal-700" />
            )}
            <span>স্টার্টার কারিকুলাম সিঙ্ক</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন লিখিত পাঠ যোগ করুন</span>
          </button>
        </div>
      </div>

      {/* Sub-Tab Switcher: Lessons vs Categories */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('lessons')}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            subTab === 'lessons'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span className="tabular-nums">পাঠ পরিচালনা ({lessons.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('categories')}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            subTab === 'categories'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FolderKanban className="w-4 h-4" />
          <span>অধ্যায় ও বিবরণ (১০টি ক্যাটাগরি)</span>
          {categoryDirty && (
            <span className="w-2 h-2 rounded-full bg-amber-400" aria-label="অসংরক্ষিত পরিবর্তন" />
          )}
        </button>
      </div>

      {subTab === 'categories' ? (
        /* Category Management Sub-Tab */
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-slate-900">
                ১০টি অধ্যায়ের ক্রম, শিরোনাম ও বিবরণ সম্পাদনা
              </h3>
              <p className="text-xs text-slate-600">
                তীর চিহ্ন ব্যবহার করে অধ্যায়ের ক্রম (`01`–`10`) পরিবর্তন করুন এবং হাব কার্ডের শিরোনাম ও বিবরণ হালনাগাদ করুন।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={savingCategories}
                onClick={handleResetCategoriesToDefault}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ডিফল্ট ক্রম রিসেট</span>
              </button>
              <button
                type="button"
                disabled={savingCategories}
                onClick={handleSaveCategories}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {savingCategories ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>অধ্যায়ের ক্রম ও বিবরণ সংরক্ষণ করুন</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {categoryDrafts.map((cat, idx) => {
              const catLessonCount = lessons.filter((l) => l.categoryId === cat.id).length;
              return (
                <div
                  key={cat.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-mono text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {cat.shortTitleBn || cat.titleBn}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          ID: {cat.id} · মোট পাঠ: {catLessonCount}টি
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveCategoryDraft(idx, 'up')}
                        title="উপরে তুলুন"
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === categoryDrafts.length - 1}
                        onClick={() => handleMoveCategoryDraft(idx, 'down')}
                        title="নিচে নামান"
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        বাংলা পূর্ণ শিরোনাম (সর্বোচ্চ ২০০ অক্ষর)
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={cat.titleBn}
                        onChange={(e) => handleUpdateCategoryField(idx, 'titleBn', e.target.value)}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        হাব কার্ডের সংক্ষিপ্ত শিরোনাম (সর্বোচ্চ ১২০ অক্ষর)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={cat.shortTitleBn || ''}
                        onChange={(e) =>
                          handleUpdateCategoryField(idx, 'shortTitleBn', e.target.value)
                        }
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ইংরেজি সাবটাইটেল (সর্বোচ্চ ১২০ অক্ষর)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={cat.titleEn}
                        onChange={(e) => handleUpdateCategoryField(idx, 'titleEn', e.target.value)}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="text-xs">
                    <label className="block font-semibold text-slate-700 mb-1">
                      অধ্যায়ের বিবরণ (সর্বোচ্চ ৪০০ অক্ষর)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={cat.taglineBn}
                      onChange={(e) => handleUpdateCategoryField(idx, 'taglineBn', e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Lessons Management Sub-Tab */
        <>
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <span className="text-xs text-slate-500 block">মোট লিখিত পাঠ</span>
              <span className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                {stats.total}
              </span>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <span className="text-xs text-slate-500 block">প্রকাশিত পাঠ</span>
              <span className="text-xl font-bold font-mono text-emerald-700 tabular-nums">
                {stats.published}
              </span>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <span className="text-xs text-slate-500 block">ড্রাফট / অপ্রকাশিত</span>
              <span className="text-xl font-bold font-mono text-amber-700 tabular-nums">
                {stats.draft}
              </span>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <span className="text-xs text-slate-500 block">বিশেষ নির্বাচিত (Featured)</span>
              <span className="text-xl font-bold font-mono text-teal-700 tabular-nums">
                {stats.featured}
              </span>
            </div>
          </div>

          {/* Search & Category / Publication Filters */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="পাঠের শিরোনাম, শেখার উদ্দেশ্য বা বিষয়বস্তু দিয়ে খুঁজুন..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as SalesGuideCategoryId | 'all')
              }
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="all">সব ১০টি অধ্যায় দেখান</option>
              {liveCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.orderNumber}. {c.shortTitleBn || c.titleBn}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'published' | 'draft')
              }
              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="all">সব স্ট্যাটাস</option>
              <option value="published">প্রকাশিত (Published)</option>
              <option value="draft">ড্রাফট (Draft)</option>
            </select>
          </div>

          {/* Lessons List */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            {filteredLessons.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                কোনো পাঠ পাওয়া যায়নি। নতুন পাঠ যোগ করুন বা ফিল্টার পরিবর্তন করুন।
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredLessons.map((lesson) => {
                  const catInfo = getCategoryInfoById(lesson.categoryId, liveCategories);
                  const isBusy = busyActionId === lesson.lessonId;
                  const sameCat = lessons.filter((l) => l.categoryId === lesson.categoryId);
                  const catIdx = sameCat.findIndex((l) => l.lessonId === lesson.lessonId);

                  return (
                    <div
                      key={lesson.lessonId}
                      className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold">
                          <span className="font-mono text-teal-800 tabular-nums">
                            অধ্যায় {catInfo.orderNumber}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-600 truncate max-w-sm">
                            {catInfo.shortTitleBn || catInfo.titleBn}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            ক্রম #{lesson.orderIndex} · {lesson.readingTimeMinutes} মিনিট
                          </span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={
                              lesson.publicationStatus === 'published'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }
                          >
                            {lesson.publicationStatus === 'published' ? 'প্রকাশিত' : 'ড্রাফট'}
                          </span>
                          {lesson.featured && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-amber-700 flex items-center gap-0.5">
                                <Sparkles className="w-3 h-3" />
                                <span>ফিচার্ড</span>
                              </span>
                            </>
                          )}
                          {(lesson.conversations?.length || 0) > 0 && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-600 font-mono tabular-nums">
                                কথোপকথন {lesson.conversations?.length}টি
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 leading-snug">
                          {lesson.title}
                        </h3>

                        <p className="text-xs text-slate-600 line-clamp-1">
                          {lesson.learningObjective || lesson.introduction}
                        </p>
                      </div>

                      {/* Admin Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || catIdx <= 0}
                          onClick={() => handleMoveLesson(lesson, 'up')}
                          title="উপরে তুলুন"
                          className="min-h-[36px] min-w-[36px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || catIdx >= sameCat.length - 1}
                          onClick={() => handleMoveLesson(lesson, 'down')}
                          title="নিচে নামান"
                          className="min-h-[36px] min-w-[36px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleFeatured(lesson)}
                          title={lesson.featured ? 'ফিচার্ড সরান' : 'ফিচার্ড করুন'}
                          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                            lesson.featured
                              ? 'bg-amber-50 border-amber-300 text-amber-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              lesson.featured ? 'fill-amber-500 text-amber-500' : ''
                            }`}
                          />
                          <span>ফিচার্ড</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleTogglePublication(lesson)}
                          className={`min-h-[36px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                            lesson.publicationStatus === 'published'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                          }`}
                        >
                          {lesson.publicationStatus === 'published' ? (
                            <>
                              <Eye className="w-3.5 h-3.5" />
                              <span>প্রকাশিত</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>ড্রাফট</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openEditModal(lesson)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>সম্পাদনা</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(lesson)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>মুছুন</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Lesson Modal (Strictly Text-Only Fields) */}
      {editorModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto shadow-xl border border-slate-200">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editorModal.lessonId
                    ? 'সেলস গাইড পাঠ সম্পাদনা'
                    : 'নতুন লিখিত সেলস গাইড পাঠ যুক্ত করুন'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  সম্পূর্ণ টেক্সট-ভিত্তিক বাংলা পাঠ (কোনো ভিডিও বা অপ্রয়োজনীয় মিডিয়া অনুমোদিত নয়)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorModal(null)}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditor} className="p-5 space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    ১. অধ্যায় / ক্যাটাগরি *
                  </label>
                  <select
                    value={editorModal.categoryId}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        categoryId: e.target.value as SalesGuideCategoryId,
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  >
                    {liveCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.orderNumber}. {c.titleBn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    ২. পাঠের শিরোনাম *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={240}
                    value={editorModal.title}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, title: e.target.value })
                    }
                    placeholder="উদা: বিনা খরচে সোশ্যাল মিডিয়া থেকে প্রতিদিন অর্গানিক কাস্টমার পাওয়ার কৌশল"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  শেখার উদ্দেশ্য (Learning Objective)
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={editorModal.learningObjective}
                  onChange={(e) =>
                    setEditorModal({
                      ...editorModal,
                      learningObjective: e.target.value,
                    })
                  }
                  placeholder="এই পাঠ শেষ করার পর রিসেলার কী করতে পারবেন তা ১–২ বাক্যে লিখুন..."
                  className="w-full p-2.5 rounded-xl border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">স্তর</label>
                  <select
                    value={editorModal.difficulty}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        difficulty: e.target.value as SalesGuideDifficulty,
                      })
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="beginner">বেসিক (Beginner)</option>
                    <option value="intermediate">মাঝারি (Intermediate)</option>
                    <option value="advanced">অ্যাডভান্সড (Advanced)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    পঠন সময় (মিনিট)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={editorModal.readingTimeMinutes}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        readingTimeMinutes: e.target.value,
                      })
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    ক্রম নম্বর (Order)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={editorModal.orderIndex}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, orderIndex: e.target.value })
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">স্ট্যাটাস</label>
                  <select
                    value={editorModal.publicationStatus}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        publicationStatus: e.target.value as 'published' | 'draft',
                      })
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="published">প্রকাশিত (Published)</option>
                    <option value="draft">ড্রাফট (Draft)</option>
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editorModal.featured}
                  onChange={(e) =>
                    setEditorModal({ ...editorModal, featured: e.target.checked })
                  }
                  className="w-4 h-4 accent-teal-700"
                />
                <span>বিশেষ নির্বাচিত (Featured) হিসেবে হাইলাইট করুন</span>
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    ভূমিকা (Introduction) *
                  </label>
                  <textarea
                    rows={4}
                    required
                    maxLength={2500}
                    value={editorModal.introduction}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, introduction: e.target.value })
                    }
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    রিসেলারের জন্য কেন গুরুত্বপূর্ণ *
                  </label>
                  <textarea
                    rows={4}
                    required
                    maxLength={2500}
                    value={editorModal.whyImportant}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, whyImportant: e.target.value })
                    }
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    ধাপে ধাপে নির্দেশিকা (প্রতি লাইনে ১টি ধাপ) *
                  </label>
                  <textarea
                    rows={5}
                    required
                    value={editorModal.stepsText}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, stepsText: e.target.value })
                    }
                    placeholder="ধাপ ১&#10;ধাপ ২&#10;ধাপ ৩"
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    প্র্যাকটিক্যাল টিপস (প্রতি লাইনে ১টি টিপ)
                  </label>
                  <textarea
                    rows={5}
                    value={editorModal.practicalTipsText}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        practicalTipsText: e.target.value,
                      })
                    }
                    placeholder="টিপ ১&#10;টিপ ২"
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              {/* Practical Examples Builder */}
              <div className="space-y-2 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    বাংলাদেশভিত্তিক বাস্তব উদাহরণসমূহ
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditorModal({
                        ...editorModal,
                        examples: [
                          ...editorModal.examples,
                          { title: '', scenario: '', breakdown: '' },
                        ],
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-teal-800 font-bold cursor-pointer"
                  >
                    + উদাহরণ যোগ
                  </button>
                </div>
                {editorModal.examples.map((ex, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-white border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="উদাহরণের শিরোনাম"
                        value={ex.title}
                        onChange={(e) => {
                          const next = [...editorModal.examples];
                          next[idx] = { ...next[idx], title: e.target.value };
                          setEditorModal({ ...editorModal, examples: next });
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = editorModal.examples.filter((_, i) => i !== idx);
                          setEditorModal({ ...editorModal, examples: next });
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="প্রেক্ষাপট (Scenario)"
                      value={ex.scenario}
                      onChange={(e) => {
                        const next = [...editorModal.examples];
                        next[idx] = { ...next[idx], scenario: e.target.value };
                        setEditorModal({ ...editorModal, examples: next });
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300"
                    />
                    <textarea
                      rows={2}
                      placeholder="বিস্তারিত উদাহরণ ও ফলাফল"
                      value={ex.breakdown}
                      onChange={(e) => {
                        const next = [...editorModal.examples];
                        next[idx] = { ...next[idx], breakdown: e.target.value };
                        setEditorModal({ ...editorModal, examples: next });
                      }}
                      className="w-full p-2.5 rounded-lg border border-slate-300"
                    />
                  </div>
                ))}
              </div>

              {/* Common Mistakes Builder */}
              <div className="space-y-2 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">সাধারণ ভুল ও সমাধান</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditorModal({
                        ...editorModal,
                        commonMistakes: [
                          ...editorModal.commonMistakes,
                          { mistake: '', solution: '' },
                        ],
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-teal-800 font-bold cursor-pointer"
                  >
                    + ভুল-সমাধান যোগ
                  </button>
                </div>
                {editorModal.commonMistakes.map((m, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-white border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-2"
                  >
                    <input
                      type="text"
                      placeholder="সাধারণ ভুল"
                      value={m.mistake}
                      onChange={(e) => {
                        const next = [...editorModal.commonMistakes];
                        next[idx] = { ...next[idx], mistake: e.target.value };
                        setEditorModal({ ...editorModal, commonMistakes: next });
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300"
                    />
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="সঠিক সমাধান"
                        value={m.solution}
                        onChange={(e) => {
                          const next = [...editorModal.commonMistakes];
                          next[idx] = { ...next[idx], solution: e.target.value };
                          setEditorModal({ ...editorModal, commonMistakes: next });
                        }}
                        className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = editorModal.commonMistakes.filter((_, i) => i !== idx);
                          setEditorModal({ ...editorModal, commonMistakes: next });
                        }}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Copyable Bangla Templates Builder + Part 3B Structured Metadata */}
              <div className="space-y-2 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    কপি করার মতো বাংলা মেসেজ টেমপ্লেট / স্ক্রিপ্ট (Part 3B)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditorModal({
                        ...editorModal,
                        templates: [...editorModal.templates, { label: '', content: '' }],
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-teal-800 font-bold cursor-pointer"
                  >
                    + টেমপ্লেট যোগ
                  </button>
                </div>
                {editorModal.templates.map((tpl, idx) => {
                  const isMetaOpen = Boolean(expandedTemplateMetaIdx[idx]);
                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-white border border-slate-200 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="টেমপ্লেটের নাম (উদা: প্রথম মেসেজ রিপ্লাই)"
                          value={tpl.label}
                          onChange={(e) => {
                            const next = [...editorModal.templates];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setEditorModal({ ...editorModal, templates: next });
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTemplateMetaIdx((prev) => ({
                              ...prev,
                              [idx]: !prev[idx],
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <span>নির্দেশিকা ফিল্ড</span>
                          {isMetaOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = editorModal.templates.filter((_, i) => i !== idx);
                            setEditorModal({ ...editorModal, templates: next });
                          }}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        placeholder="কপি করার মূল মেসেজ টেক্সট (ইউজার 'মেসেজ কপি করুন' ক্লিক করলে শুধু এই অংশ কপি হবে)..."
                        value={tpl.content}
                        onChange={(e) => {
                          const next = [...editorModal.templates];
                          next[idx] = { ...next[idx], content: e.target.value };
                          setEditorModal({ ...editorModal, templates: next });
                        }}
                        className="w-full p-2.5 rounded-lg border border-slate-300"
                      />

                      {isMetaOpen && (
                        <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="পরিস্থিতির নাম (Situation Name)"
                            value={tpl.situationName || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], situationName: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                          <input
                            type="text"
                            placeholder="কখন ব্যবহার করবেন (When to use)"
                            value={tpl.whenToUse || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], whenToUse: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                          <input
                            type="text"
                            placeholder="ক্রেতা সাধারণত কী বলেন (Customer Prompt)"
                            value={tpl.customerPrompt || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], customerPrompt: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                          <input
                            type="text"
                            placeholder="মেসেজ পাঠানোর পর করণীয় (After sending)"
                            value={tpl.afterSending || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], afterSending: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                          <input
                            type="text"
                            placeholder="ক্রেতা ইতিবাচক হলে পরবর্তী উত্তর (If positive)"
                            value={tpl.ifPositive || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], ifPositive: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                          <input
                            type="text"
                            placeholder="ক্রেতা দাম/বিশ্বাস নিয়ে আপত্তি করলে (If objection)"
                            value={tpl.ifObjection || ''}
                            onChange={(e) => {
                              const next = [...editorModal.templates];
                              next[idx] = { ...next[idx], ifObjection: e.target.value };
                              setEditorModal({ ...editorModal, templates: next });
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/50"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Conversation Scenario Builder (Part 3C) */}
              <div className="space-y-3 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-teal-700" />
                    <span className="font-bold text-slate-900">
                      পূর্ণাঙ্গ কথোপকথন দৃশ্যপট (Customer ↔ Reseller Dialogue — ঐচ্ছিক)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditorModal({
                        ...editorModal,
                        conversations: [
                          ...editorModal.conversations,
                          {
                            scenarioTitle: '',
                            context: '',
                            outcomeNote: '',
                            turns: [
                              { speaker: 'customer', message: '', note: '' },
                              { speaker: 'reseller', message: '', note: '' },
                            ],
                          },
                        ],
                      })
                    }
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-teal-800 font-bold cursor-pointer"
                  >
                    + দৃশ্যপট যোগ
                  </button>
                </div>

                {editorModal.conversations.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    কাস্টমার কমিউনিকেশন বা অর্ডার কনভার্সন পাঠের জন্য ক্রেতা–বিক্রেতা ধারাবাহিক চ্যাট উদাহরণ যুক্ত করতে পারেন।
                  </p>
                ) : (
                  editorModal.conversations.map((conv, cIdx) => (
                    <div
                      key={cIdx}
                      className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="দৃশ্যপটের শিরোনাম (উদা: দাম বেশি বলা ক্রেতাকে অর্ডারে কনভার্সন)"
                          value={conv.scenarioTitle}
                          onChange={(e) => {
                            const next = [...editorModal.conversations];
                            next[cIdx] = { ...next[cIdx], scenarioTitle: e.target.value };
                            setEditorModal({ ...editorModal, conversations: next });
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = editorModal.conversations.filter((_, i) => i !== cIdx);
                            setEditorModal({ ...editorModal, conversations: next });
                          }}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        <input
                          type="text"
                          placeholder="প্রেক্ষাপট (ঐচ্ছিক)"
                          value={conv.context || ''}
                          onChange={(e) => {
                            const next = [...editorModal.conversations];
                            next[cIdx] = { ...next[cIdx], context: e.target.value };
                            setEditorModal({ ...editorModal, conversations: next });
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-200"
                        />
                        <input
                          type="text"
                          placeholder="ফলাফল নোট (Outcome Note — ঐচ্ছিক)"
                          value={conv.outcomeNote || ''}
                          onChange={(e) => {
                            const next = [...editorModal.conversations];
                            next[cIdx] = { ...next[cIdx], outcomeNote: e.target.value };
                            setEditorModal({ ...editorModal, conversations: next });
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-200"
                        />
                      </div>

                      <div className="space-y-2 pt-1">
                        {conv.turns.map((turn, tIdx) => (
                          <div
                            key={tIdx}
                            className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5"
                          >
                            <div className="flex items-center gap-2">
                              <select
                                value={turn.speaker}
                                onChange={(e) => {
                                  const nextConvs = [...editorModal.conversations];
                                  const nextTurns = [...nextConvs[cIdx].turns];
                                  nextTurns[tIdx] = {
                                    ...nextTurns[tIdx],
                                    speaker: e.target.value as 'customer' | 'reseller',
                                  };
                                  nextConvs[cIdx] = { ...nextConvs[cIdx], turns: nextTurns };
                                  setEditorModal({ ...editorModal, conversations: nextConvs });
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                              >
                                <option value="customer">ক্রেতা (Customer)</option>
                                <option value="reseller">রিসেলার (Reseller)</option>
                              </select>
                              <input
                                type="text"
                                placeholder="কেন এভাবে বলবেন / নোট (ঐচ্ছিক)"
                                value={turn.note || ''}
                                onChange={(e) => {
                                  const nextConvs = [...editorModal.conversations];
                                  const nextTurns = [...nextConvs[cIdx].turns];
                                  nextTurns[tIdx] = { ...nextTurns[tIdx], note: e.target.value };
                                  nextConvs[cIdx] = { ...nextConvs[cIdx], turns: nextTurns };
                                  setEditorModal({ ...editorModal, conversations: nextConvs });
                                }}
                                className="flex-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextConvs = [...editorModal.conversations];
                                  nextConvs[cIdx] = {
                                    ...nextConvs[cIdx],
                                    turns: nextConvs[cIdx].turns.filter((_, i) => i !== tIdx),
                                  };
                                  setEditorModal({ ...editorModal, conversations: nextConvs });
                                }}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              placeholder="মেসেজ লিখুন..."
                              value={turn.message}
                              onChange={(e) => {
                                const nextConvs = [...editorModal.conversations];
                                const nextTurns = [...nextConvs[cIdx].turns];
                                nextTurns[tIdx] = { ...nextTurns[tIdx], message: e.target.value };
                                nextConvs[cIdx] = { ...nextConvs[cIdx], turns: nextTurns };
                                setEditorModal({ ...editorModal, conversations: nextConvs });
                              }}
                              className="w-full p-2 rounded-lg border border-slate-200 bg-white"
                            />
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => {
                            const nextConvs = [...editorModal.conversations];
                            const lastSpeaker =
                              nextConvs[cIdx].turns[nextConvs[cIdx].turns.length - 1]?.speaker;
                            nextConvs[cIdx] = {
                              ...nextConvs[cIdx],
                              turns: [
                                ...nextConvs[cIdx].turns,
                                {
                                  speaker: lastSpeaker === 'customer' ? 'reseller' : 'customer',
                                  message: '',
                                  note: '',
                                },
                              ],
                            };
                            setEditorModal({ ...editorModal, conversations: nextConvs });
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-teal-800 font-semibold cursor-pointer"
                        >
                          + কথোপকথন লাইন যোগ
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Optional Comparison Table */}
              <div className="space-y-2 border border-slate-200 rounded-xl p-4 bg-slate-50/50">
                <label className="inline-flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editorModal.hasTable}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, hasTable: e.target.checked })
                    }
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>তুলনামূলক টেবিল যুক্ত করুন (ঐচ্ছিক)</span>
                </label>

                {editorModal.hasTable && (
                  <div className="space-y-2 pt-2">
                    <input
                      type="text"
                      placeholder="টেবিলের শিরোনাম"
                      value={editorModal.tableCaption}
                      onChange={(e) =>
                        setEditorModal({ ...editorModal, tableCaption: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="text"
                      placeholder="কলাম হেডারসমূহ ( | দিয়ে আলাদা করুন, যেমন: বিষয় | ঢাকা | ঢাকার বাইরে)"
                      value={editorModal.tableHeadersText}
                      onChange={(e) =>
                        setEditorModal({
                          ...editorModal,
                          tableHeadersText: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                    <textarea
                      rows={3}
                      placeholder="সারি ডেটা (প্রতি লাইনে ১ সারি, প্রতিটি কলাম | দিয়ে আলাদা করুন)"
                      value={editorModal.tableRowsText}
                      onChange={(e) =>
                        setEditorModal({ ...editorModal, tableRowsText: e.target.value })
                      }
                      className="w-full p-2.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    সংক্ষিপ্ত সারমর্ম (Summary)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={editorModal.summary}
                    onChange={(e) =>
                      setEditorModal({ ...editorModal, summary: e.target.value })
                    }
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    অ্যাকশন চেকলিস্ট (প্রতি লাইনে ১টি করণীয় পয়েন্ট)
                  </label>
                  <textarea
                    rows={3}
                    value={editorModal.actionChecklistText}
                    onChange={(e) =>
                      setEditorModal({
                        ...editorModal,
                        actionChecklistText: e.target.value,
                      })
                    }
                    placeholder="চেকলিস্ট আইটেম ১&#10;চেকলিস্ট আইটেম ২"
                    className="w-full p-3 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  আজকের মূল অ্যাকশন টাস্ক (Action Task)
                </label>
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={editorModal.actionTask}
                  onChange={(e) =>
                    setEditorModal({ ...editorModal, actionTask: e.target.value })
                  }
                  placeholder="আজই রিসেলার কী কাজটি সম্পন্ন করবেন..."
                  className="w-full p-3 rounded-xl border border-slate-300"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditorModal(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingLesson}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {savingLesson ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>পাঠ সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 shadow-lg">
            <h3 className="text-base font-bold text-slate-900">
              পাঠ মুছে ফেলার নিশ্চিতকরণ
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              আপনি কি নিশ্চিতভাবে <strong>"{deleteTarget.title}"</strong> পাঠটি মুছে ফেলতে চান? এটি ইউজার সেলস গাইড থেকে সরিয়ে দেওয়া হবে।
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={busyActionId === deleteTarget.lessonId}
                onClick={handleConfirmDelete}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyActionId === deleteTarget.lessonId && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>হ্যাঁ, মুছে ফেলুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
