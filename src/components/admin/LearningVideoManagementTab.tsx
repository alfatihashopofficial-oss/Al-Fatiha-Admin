import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  ExternalLink,
  Play,
  Plus,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  LearningVideoCategoryRecord,
  LearningVideoRecord,
} from '../../types/commerce';
import {
  adminDeleteLearningVideo,
  adminDeleteLearningVideoCategory,
  adminReorderLearningVideos,
  adminSaveLearningVideo,
  adminSaveLearningVideoCategory,
  adminToggleLearningVideoCategoryActive,
  adminToggleLearningVideoPublishStatus,
  computeLearningVideoDashboardMetrics,
  resolveVideoEmbedInfo,
  STARTER_LEARNING_VIDEO_CATEGORIES,
  STARTER_LEARNING_VIDEOS,
  subscribeToAllLearningVideosForAdmin,
  subscribeToLearningVideoCategories,
  validateThumbnailUrlSafe,
} from '../../services/learningVideoService';

interface VideoFormState {
  videoId?: string;
  title: string;
  categoryId: string;
  videoUrl: string;
  thumbnailUrl: string;
  description: string;
  duration: string;
  displayOrder: number;
  publicationStatus: 'published' | 'unpublished';
  isStarterSeed?: boolean;
  createdAt?: string;
}

interface CategoryFormState {
  categoryId?: string;
  name: string;
  description: string;
  displayOrder: number;
  isActive: boolean;
  isStarterSeed?: boolean;
  createdAt?: string;
}

export const LearningVideoManagementTab: React.FC = () => {
  const [videos, setVideos] = useState<LearningVideoRecord[]>(STARTER_LEARNING_VIDEOS);
  const [categories, setCategories] = useState<LearningVideoCategoryRecord[]>(
    STARTER_LEARNING_VIDEO_CATEGORIES
  );
  const [activeSubView, setActiveSubView] = useState<'videos' | 'categories'>('videos');

  // Filters for video list
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<
    'all' | 'published' | 'unpublished'
  >('all');

  // Feedback banner
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Video Add/Edit Modal State
  const [isVideoFormOpen, setIsVideoFormOpen] = useState(false);
  const [videoForm, setVideoForm] = useState<VideoFormState>({
    title: '',
    categoryId: STARTER_LEARNING_VIDEO_CATEGORIES[0]?.categoryId || 'cat-wallet-finance',
    videoUrl: '',
    thumbnailUrl: '',
    description: '',
    duration: '০৫:০০ মিনিট',
    displayOrder: 1,
    publicationStatus: 'published',
  });
  const [videoFormError, setVideoFormError] = useState<string | null>(null);

  // Category Add/Edit Modal State
  const [isCategoryFormOpen, setIsCategoryFormOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState>({
    name: '',
    description: '',
    displayOrder: 1,
    isActive: true,
  });
  const [categoryFormError, setCategoryFormError] = useState<string | null>(null);

  // Video Preview Modal State
  const [previewVideo, setPreviewVideo] = useState<LearningVideoRecord | null>(null);

  // Delete Confirmation Modals
  const [videoToDelete, setVideoToDelete] = useState<LearningVideoRecord | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<LearningVideoCategoryRecord | null>(
    null
  );
  const [reassignCategoryId, setReassignCategoryId] = useState<string>('');

  useEffect(() => {
    const unsubCategories = subscribeToLearningVideoCategories(
      (cats) => {
        setCategories(cats);
      },
      (err) => {
        setFeedback({ type: 'error', message: err.message });
      }
    );

    const unsubVideos = subscribeToAllLearningVideosForAdmin(
      (vids) => {
        setVideos(vids);
      },
      (err) => {
        setFeedback({ type: 'error', message: err.message });
      }
    );

    return () => {
      unsubCategories();
      unsubVideos();
    };
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  // Dashboard Metrics computed from real Firestore data
  const metrics = useMemo(
    () => computeLearningVideoDashboardMetrics(videos, categories),
    [videos, categories]
  );

  // Count videos per category
  const videoCountByCategoryId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const v of videos) {
      map[v.categoryId] = (map[v.categoryId] || 0) + 1;
    }
    return map;
  }, [videos]);

  // Filtered videos for table
  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (selectedCategoryFilter !== 'all' && v.categoryId !== selectedCategoryFilter) {
        return false;
      }
      if (selectedStatusFilter !== 'all' && v.publicationStatus !== selectedStatusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${v.title} ${v.categoryName} ${v.description || ''} ${v.videoUrl}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [videos, searchQuery, selectedCategoryFilter, selectedStatusFilter]);

  // Live URL check inside Video Form
  const liveUrlPreview = useMemo(() => {
    if (!videoForm.videoUrl.trim()) return null;
    return resolveVideoEmbedInfo(videoForm.videoUrl);
  }, [videoForm.videoUrl]);

  // ============================================================================
  // VIDEO HANDLERS
  // ============================================================================

  const openAddVideoModal = () => {
    const nextOrder =
      videos.length > 0 ? Math.max(...videos.map((v) => v.displayOrder || 1)) + 1 : 1;
    const defaultCat =
      categories.find((c) => c.isActive)?.categoryId ||
      categories[0]?.categoryId ||
      'cat-wallet-finance';

    setVideoForm({
      videoId: undefined,
      title: '',
      categoryId: defaultCat,
      videoUrl: '',
      thumbnailUrl: '',
      description: '',
      duration: '০৫:০০ মিনিট',
      displayOrder: nextOrder,
      publicationStatus: 'published',
      isStarterSeed: false,
    });
    setVideoFormError(null);
    setIsVideoFormOpen(true);
  };

  const openEditVideoModal = (video: LearningVideoRecord) => {
    setVideoForm({
      videoId: video.videoId,
      title: video.title,
      categoryId: video.categoryId,
      videoUrl: video.videoUrl,
      thumbnailUrl: video.thumbnailUrl || '',
      description: video.description || '',
      duration: video.duration || '০৫:০০ মিনিট',
      displayOrder: video.displayOrder,
      publicationStatus: video.publicationStatus,
      isStarterSeed: video.isStarterSeed,
      createdAt: video.createdAt,
    });
    setVideoFormError(null);
    setIsVideoFormOpen(true);
  };

  const handleSaveVideoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVideoFormError(null);

    if (videoForm.title.trim().length < 2) {
      setVideoFormError('ভিডিওর শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।');
      return;
    }

    const urlInfo = resolveVideoEmbedInfo(videoForm.videoUrl);
    if (!urlInfo.isValid) {
      setVideoFormError(urlInfo.errorMessageBn || 'ভিডিওর URL সঠিক নয়।');
      return;
    }

    const thumbCheck = validateThumbnailUrlSafe(videoForm.thumbnailUrl);
    if (!thumbCheck.isValid) {
      setVideoFormError(thumbCheck.errorMessageBn || 'Thumbnail URL সঠিক নয়।');
      return;
    }

    const matchedCategory = categories.find((c) => c.categoryId === videoForm.categoryId);
    const categoryName = matchedCategory?.name || 'সাধারণ ক্যাটাগরি';

    setIsBusy(true);
    try {
      const saved = await adminSaveLearningVideo({
        videoId: videoForm.videoId,
        title: videoForm.title,
        categoryId: videoForm.categoryId,
        categoryName,
        videoUrl: videoForm.videoUrl,
        thumbnailUrl: videoForm.thumbnailUrl,
        description: videoForm.description,
        duration: videoForm.duration,
        displayOrder: Number(videoForm.displayOrder) || 1,
        publicationStatus: videoForm.publicationStatus,
        isStarterSeed: videoForm.isStarterSeed,
        createdAt: videoForm.createdAt,
      });

      setVideos((prev) => {
        const exists = prev.some((v) => v.videoId === saved.videoId);
        const next = exists
          ? prev.map((v) => (v.videoId === saved.videoId ? saved : v))
          : [...prev, saved];
        return [...next].sort((a, b) => a.displayOrder - b.displayOrder);
      });

      setIsVideoFormOpen(false);
      showBanner(
        'success',
        videoForm.videoId
          ? 'ভিডিওর তথ্য সফলভাবে আপডেট করা হয়েছে।'
          : 'নতুন লার্নিং ভিডিও সফলভাবে যুক্ত করা হয়েছে।'
      );
    } catch (err) {
      setVideoFormError(
        err instanceof Error ? err.message : 'ভিডিও সংরক্ষণ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleVideoPublish = async (video: LearningVideoRecord) => {
    setIsBusy(true);
    try {
      const updated = await adminToggleLearningVideoPublishStatus(video);
      setVideos((prev) =>
        prev.map((v) => (v.videoId === updated.videoId ? updated : v))
      );
      showBanner(
        'success',
        updated.publicationStatus === 'published'
          ? `"${updated.title}" ভিডিওটি প্রকাশিত (Published) করা হয়েছে।`
          : `"${updated.title}" ভিডিওটি অপ্রকাশিত (Unpublished) করা হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'স্ট্যাটাস পরিবর্তন করা যায়নি।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleMoveVideoOrder = async (indexInFullList: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? indexInFullList - 1 : indexInFullList + 1;
    if (targetIndex < 0 || targetIndex >= videos.length) return;

    const reordered = [...videos];
    const [moved] = reordered.splice(indexInFullList, 1);
    reordered.splice(targetIndex, 0, moved);

    const normalized = reordered.map((v, idx) => ({
      ...v,
      displayOrder: idx + 1,
    }));

    setVideos(normalized);
    setIsBusy(true);
    try {
      await adminReorderLearningVideos(normalized);
      showBanner('success', 'ভিডিওর প্রদর্শনের ক্রম (Order) আপডেট করা হয়েছে।');
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'ক্রম পরিবর্তন সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmDeleteVideo = async () => {
    if (!videoToDelete) return;
    const target = videoToDelete;
    setIsBusy(true);
    try {
      await adminDeleteLearningVideo(target);
      setVideos((prev) => prev.filter((v) => v.videoId !== target.videoId));
      setVideoToDelete(null);
      showBanner('success', `"${target.title}" ভিডিওটি সফলভাবে মুছে ফেলা হয়েছে।`);
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'ভিডিও মুছে ফেলতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // ============================================================================
  // CATEGORY HANDLERS
  // ============================================================================

  const openAddCategoryModal = () => {
    const nextOrder =
      categories.length > 0
        ? Math.max(...categories.map((c) => c.displayOrder || 1)) + 1
        : 1;
    setCategoryForm({
      categoryId: undefined,
      name: '',
      description: '',
      displayOrder: nextOrder,
      isActive: true,
      isStarterSeed: false,
    });
    setCategoryFormError(null);
    setIsCategoryFormOpen(true);
  };

  const openEditCategoryModal = (cat: LearningVideoCategoryRecord) => {
    setCategoryForm({
      categoryId: cat.categoryId,
      name: cat.name,
      description: cat.description || '',
      displayOrder: cat.displayOrder,
      isActive: cat.isActive,
      isStarterSeed: cat.isStarterSeed,
      createdAt: cat.createdAt,
    });
    setCategoryFormError(null);
    setIsCategoryFormOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCategoryFormError(null);

    if (categoryForm.name.trim().length < 2) {
      setCategoryFormError('ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
      return;
    }

    setIsBusy(true);
    try {
      const saved = await adminSaveLearningVideoCategory({
        categoryId: categoryForm.categoryId,
        name: categoryForm.name,
        description: categoryForm.description,
        displayOrder: Number(categoryForm.displayOrder) || 1,
        isActive: categoryForm.isActive,
        isStarterSeed: categoryForm.isStarterSeed,
        createdAt: categoryForm.createdAt,
      });

      setCategories((prev) => {
        const exists = prev.some((c) => c.categoryId === saved.categoryId);
        const next = exists
          ? prev.map((c) => (c.categoryId === saved.categoryId ? saved : c))
          : [...prev, saved];
        return [...next].sort((a, b) => a.displayOrder - b.displayOrder);
      });

      setIsCategoryFormOpen(false);
      showBanner(
        'success',
        categoryForm.categoryId
          ? 'ক্যাটাগরির তথ্য সফলভাবে আপডেট করা হয়েছে।'
          : 'নতুন ক্যাটাগরি সফলভাবে তৈরি করা হয়েছে।'
      );
    } catch (err) {
      setCategoryFormError(
        err instanceof Error ? err.message : 'ক্যাটাগরি সংরক্ষণ করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleCategoryActive = async (cat: LearningVideoCategoryRecord) => {
    setIsBusy(true);
    try {
      const updated = await adminToggleLearningVideoCategoryActive(cat);
      setCategories((prev) =>
        prev.map((c) => (c.categoryId === updated.categoryId ? updated : c))
      );
      showBanner(
        'success',
        updated.isActive
          ? `"${updated.name}" ক্যাটাগরি সক্রিয় (Active) করা হয়েছে।`
          : `"${updated.name}" ক্যাটাগরি নিষ্ক্রিয় (Inactive) করা হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'ক্যাটাগরির স্ট্যাটাস পরিবর্তন করা যায়নি।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const openDeleteCategoryConfirmation = (cat: LearningVideoCategoryRecord) => {
    const fallbackCat = categories.find((c) => c.categoryId !== cat.categoryId);
    setReassignCategoryId(fallbackCat?.categoryId || '');
    setCategoryToDelete(cat);
  };

  const handleConfirmDeleteCategory = async () => {
    if (!categoryToDelete) return;
    const targetCat = categoryToDelete;
    const associatedVideos = videos.filter((v) => v.categoryId === targetCat.categoryId);
    const fallbackCategory =
      categories.find(
        (c) => c.categoryId === reassignCategoryId && c.categoryId !== targetCat.categoryId
      ) || null;

    setIsBusy(true);
    try {
      await adminDeleteLearningVideoCategory(targetCat, associatedVideos, {
        confirmedByAdmin: true,
        reassignToCategory: fallbackCategory,
      });

      setCategories((prev) => prev.filter((c) => c.categoryId !== targetCat.categoryId));
      if (associatedVideos.length > 0 && fallbackCategory) {
        setVideos((prev) =>
          prev.map((v) =>
            v.categoryId === targetCat.categoryId
              ? {
                  ...v,
                  categoryId: fallbackCategory.categoryId,
                  categoryName: fallbackCategory.name,
                }
              : v
          )
        );
      }

      setCategoryToDelete(null);
      showBanner(
        'success',
        associatedVideos.length > 0 && fallbackCategory
          ? `"${targetCat.name}" ক্যাটাগরি মুছে ফেলা হয়েছে এবং এর ${associatedVideos.length}টি ভিডিও "${fallbackCategory.name}" ক্যাটাগরিতে নিরাপদে স্থানান্তরিত হয়েছে।`
          : `"${targetCat.name}" ক্যাটাগরি সফলভাবে মুছে ফেলা হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'ক্যাটাগরি মুছে ফেলতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
                <Video className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  লার্নিং ভিডিও ম্যানেজমেন্ট (Learning Video Management)
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  User Website-এর রিসেলার লার্নিং ভিডিও ও ক্যাটাগরি রিয়েল-টাইমে নিয়ন্ত্রণ করুন
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={openAddCategoryModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-teal-700" />
              <span>নতুন ক্যাটাগরি</span>
            </button>
            <button
              type="button"
              onClick={openAddVideoModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন ভিডিও যুক্ত করুন</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-md hover:bg-black/5 text-current"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Dashboard Metrics Row (মোট ভিডিও, প্রকাশিত ভিডিও, অপ্রকাশিত ভিডিও, মোট ক্যাটাগরি) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1.5">
            <span>মোট ভিডিও</span>
            <Video className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
            {metrics.totalVideos}
          </div>
          <p className="text-xs text-slate-500 mt-1">সকল লার্নিং টিউটোরিয়াল</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 mb-1.5">
            <span>প্রকাশিত ভিডিও</span>
            <Eye className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums">
            {metrics.publishedVideos}
          </div>
          <p className="text-xs text-slate-500 mt-1">User Website-এ প্রদর্শিত হচ্ছে</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-700 mb-1.5">
            <span>অপ্রকাশিত ভিডিও</span>
            <EyeOff className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-amber-700 tabular-nums">
            {metrics.unpublishedVideos}
          </div>
          <p className="text-xs text-slate-500 mt-1">User Website-এ লুকানো আছে</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-teal-700 mb-1.5">
            <span>মোট ক্যাটাগরি</span>
            <Layers className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-teal-700 tabular-nums">
            {metrics.totalCategories}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            সক্রিয়: {metrics.activeCategories} | নিষ্ক্রিয়: {metrics.inactiveCategories}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="border-b border-slate-200 px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSubView('videos')}
              className={`inline-flex items-center gap-2 px-4 py-3.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                activeSubView === 'videos'
                  ? 'border-teal-700 text-teal-800 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>ভিডিও তালিকা ও ম্যানেজমেন্ট ({videos.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubView('categories')}
              className={`inline-flex items-center gap-2 px-4 py-3.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                activeSubView === 'categories'
                  ? 'border-teal-700 text-teal-800 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              <span>ক্যাটাগরি ম্যানেজমেন্ট ({categories.length})</span>
            </button>
          </div>
        </div>

        {/* ====================================================================
            SUB-VIEW 1: VIDEO MANAGEMENT
           ==================================================================== */}
        {activeSubView === 'videos' && (
          <div className="p-4 sm:p-6 space-y-4">
            {/* Search & Filters */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ভিডিওর শিরোনাম, বিবরণ বা URL দিয়ে খুঁজুন..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="md:col-span-4">
                <select
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="all">সকল ক্যাটাগরি ({categories.length})</option>
                  {categories.map((cat) => (
                    <option key={cat.categoryId} value={cat.categoryId}>
                      {cat.name} {!cat.isActive ? '(Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  value={selectedStatusFilter}
                  onChange={(e) =>
                    setSelectedStatusFilter(
                      e.target.value as 'all' | 'published' | 'unpublished'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="all">সকল স্ট্যাটাস</option>
                  <option value="published">প্রকাশিত (Published)</option>
                  <option value="unpublished">অপ্রকাশিত (Unpublished)</option>
                </select>
              </div>
            </div>

            {/* Video Table / List */}
            {filteredVideos.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                <Video className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700">
                  কোনো লার্নিং ভিডিও পাওয়া যায়নি
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-4">
                  নতুন ভিডিও যুক্ত করতে উপরের &ldquo;নতুন ভিডিও যুক্ত করুন&rdquo; বাটনে ক্লিক করুন।
                </p>
                <button
                  type="button"
                  onClick={openAddVideoModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন ভিডিও যুক্ত করুন</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] sm:text-xs font-bold text-slate-600 uppercase">
                      <th className="py-3 px-3 w-20">ক্রম (Order)</th>
                      <th className="py-3 px-3">ভিডিও ও বিবরণ</th>
                      <th className="py-3 px-3 w-40">ক্যাটাগরি</th>
                      <th className="py-3 px-3 w-32">স্ট্যাটাস</th>
                      <th className="py-3 px-3 w-56 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                    {filteredVideos.map((video) => {
                      const fullIndex = videos.findIndex((v) => v.videoId === video.videoId);
                      const matchedCat = categories.find(
                        (c) => c.categoryId === video.categoryId
                      );
                      const isCatInactive = matchedCat ? !matchedCat.isActive : false;

                      return (
                        <tr
                          key={video.videoId}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          {/* Order Column */}
                          <td className="py-3.5 px-3 align-middle">
                            <div className="flex items-center gap-1">
                              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-100 text-slate-800 font-bold text-xs tabular-nums">
                                {video.displayOrder}
                              </span>
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  disabled={isBusy || fullIndex <= 0}
                                  onClick={() => handleMoveVideoOrder(fullIndex, 'up')}
                                  title="উপরে নিন"
                                  className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || fullIndex >= videos.length - 1}
                                  onClick={() => handleMoveVideoOrder(fullIndex, 'down')}
                                  title="নিচে নিন"
                                  className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </td>

                          {/* Thumbnail & Title */}
                          <td className="py-3.5 px-3 align-middle">
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                onClick={() => setPreviewVideo(video)}
                                className="relative w-24 sm:w-28 aspect-video rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-slate-200 group cursor-pointer"
                                title="ভিডিও প্রিভিউ দেখুন"
                              >
                                {video.thumbnailUrl ? (
                                  <img
                                    src={video.thumbnailUrl}
                                    alt={video.title}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-white/70">
                                    <Video className="w-6 h-6" />
                                  </div>
                                )}
                                <div className="absolute inset-0 bg-black/35 flex items-center justify-center group-hover:bg-black/50 transition-colors">
                                  <div className="w-7 h-7 rounded-full bg-white/95 text-teal-800 flex items-center justify-center shadow-xs">
                                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                                  </div>
                                </div>
                              </button>

                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-slate-900 leading-snug line-clamp-2">
                                  {video.title}
                                </div>
                                {video.description && (
                                  <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                                    {video.description}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-500">
                                  {video.duration && <span>সময়: {video.duration}</span>}
                                  <span>•</span>
                                  <a
                                    href={video.videoUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                                  >
                                    <span>মূল লিংক</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Category */}
                          <td className="py-3.5 px-3 align-middle">
                            <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 text-xs font-semibold">
                              {matchedCat?.name || video.categoryName}
                            </span>
                            {isCatInactive && (
                              <div className="text-[11px] text-amber-700 font-medium mt-1">
                                ক্যাটাগরি নিষ্ক্রিয় (Inactive)
                              </div>
                            )}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-3 align-middle">
                            {video.publicationStatus === 'published' ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                প্রকাশিত
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                অপ্রকাশিত
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-3 align-middle text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewVideo(video)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                                title="প্রিভিউ দেখুন"
                              >
                                <Play className="w-3.5 h-3.5 text-teal-700" />
                                <span>Preview</span>
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleVideoPublish(video)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                  video.publicationStatus === 'published'
                                    ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                                    : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {video.publicationStatus === 'published' ? (
                                  <>
                                    <EyeOff className="w-3.5 h-3.5" />
                                    <span>Unpublish</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Publish</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditVideoModal(video)}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                                title="সম্পাদনা (Edit)"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setVideoToDelete(video)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                title="মুছে ফেলুন (Delete)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            SUB-VIEW 2: CATEGORY MANAGEMENT
           ==================================================================== */}
        {activeSubView === 'categories' && (
          <div className="p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  লার্নিং ভিডিও ক্যাটাগরি তালিকা
                </h3>
                <p className="text-xs text-slate-500">
                  ক্যাটাগরির নাম, সংক্ষিপ্ত বিবরণ, প্রদর্শনের ক্রম এবং Active/Inactive অবস্থা নিয়ন্ত্রণ করুন
                </p>
              </div>
              <button
                type="button"
                onClick={openAddCategoryModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer self-start"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন ক্যাটাগরি তৈরি করুন</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] sm:text-xs font-bold text-slate-600 uppercase">
                    <th className="py-3 px-3 w-24">ক্রম (Order)</th>
                    <th className="py-3 px-3">ক্যাটাগরির নাম ও সংক্ষিপ্ত বিবরণ</th>
                    <th className="py-3 px-3 w-32">মোট ভিডিও</th>
                    <th className="py-3 px-3 w-36">অবস্থা (Status)</th>
                    <th className="py-3 px-3 w-48 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                  {categories.map((cat) => {
                    const count = videoCountByCategoryId[cat.categoryId] || 0;
                    return (
                      <tr
                        key={cat.categoryId}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-3 align-middle">
                          <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-slate-100 text-slate-800 font-bold text-xs tabular-nums">
                            {cat.displayOrder}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 align-middle">
                          <div className="font-bold text-slate-900">{cat.name}</div>
                          {cat.description && (
                            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                              {cat.description}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 align-middle">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 text-xs font-bold tabular-nums">
                            {count}টি ভিডিও
                          </span>
                        </td>
                        <td className="py-3.5 px-3 align-middle">
                          {cat.isActive ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                              Active (সক্রিয়)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                              Inactive (নিষ্ক্রিয়)
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleCategoryActive(cat)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                                cat.isActive
                                  ? 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                                  : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {cat.isActive ? 'Inactive করুন' : 'Active করুন'}
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditCategoryModal(cat)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                              title="সম্পাদনা (Edit)"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => openDeleteCategoryConfirmation(cat)}
                              className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="মুছে ফেলুন (Delete)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MODAL 1: ADD / EDIT VIDEO FORM
         ==================================================================== */}
      {isVideoFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full overflow-hidden shadow-xl my-8">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Video className="w-5 h-5 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">
                  {videoForm.videoId
                    ? 'লার্নিং ভিডিও সম্পাদনা করুন (Edit Video)'
                    : 'নতুন লার্নিং ভিডিও যুক্ত করুন (Add New Video)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsVideoFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200/60 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVideoSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {videoFormError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{videoFormError}</span>
                </div>
              )}

              {/* 1. ভিডিওর শিরোনাম */}
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                  ১. ভিডিওর শিরোনাম (Video Title) <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={videoForm.title}
                  onChange={(e) => setVideoForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="যেমন: কীভাবে কাস্টমার অর্ডার সাবমিট করবেন"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              {/* 2. ক্যাটাগরি নির্বাচন & 6. প্রদর্শনের ক্রম */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    ২. ক্যাটাগরি নির্বাচন <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={videoForm.categoryId}
                    onChange={(e) =>
                      setVideoForm((p) => ({ ...p, categoryId: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:border-teal-600"
                  >
                    {categories.map((cat) => (
                      <option key={cat.categoryId} value={cat.categoryId}>
                        {cat.name} {!cat.isActive ? '(Inactive)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    ৬. প্রদর্শনের ক্রম (Order) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={videoForm.displayOrder}
                    onChange={(e) =>
                      setVideoForm((p) => ({
                        ...p,
                        displayOrder: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* 3. ভিডিওর URL */}
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                  ৩. ভিডিওর URL (YouTube / Vimeo / Video Link){' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={videoForm.videoUrl}
                  onChange={(e) =>
                    setVideoForm((p) => ({ ...p, videoUrl: e.target.value }))
                  }
                  placeholder="https://www.youtube.com/watch?v=... অথবা https://youtu.be/..."
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  সমর্থিত লিংক: YouTube সাধারণ লিংক, YouTube Share লিংক (youtu.be), YouTube Embed লিংক, Vimeo বা সরাসরি .mp4 লিংক।
                </p>

                {/* Live URL validation status & mini preview */}
                {liveUrlPreview && (
                  <div
                    className={`mt-2 p-2.5 rounded-lg border text-xs ${
                      liveUrlPreview.isValid
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {liveUrlPreview.isValid ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          ✓ বৈধ ভিডিও লিংক শনাক্ত হয়েছে ({liveUrlPreview.embedType.toUpperCase()})
                        </span>
                        <span className="text-[11px] text-emerald-700 truncate max-w-xs">
                          Embed: {liveUrlPreview.embedUrl}
                        </span>
                      </div>
                    ) : (
                      <span>✕ {liveUrlPreview.errorMessageBn}</span>
                    )}
                  </div>
                )}
              </div>

              {/* 4. ভিডিওর Thumbnail URL (ঐচ্ছিক) & সময়কাল */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    ৪. ভিডিওর Thumbnail URL (ঐচ্ছিক)
                  </label>
                  <input
                    type="url"
                    value={videoForm.thumbnailUrl}
                    onChange={(e) =>
                      setVideoForm((p) => ({ ...p, thumbnailUrl: e.target.value }))
                    }
                    placeholder="খালি রাখলে YouTube থেকে স্বয়ংক্রিয়ভাবে Thumbnail যুক্ত হবে"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    ভিডিওর সময়কাল (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={videoForm.duration}
                    onChange={(e) =>
                      setVideoForm((p) => ({ ...p, duration: e.target.value }))
                    }
                    placeholder="০৫:০০ মিনিট"
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              {/* 5. ভিডিওর বিবরণ (ঐচ্ছিক) */}
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                  ৫. ভিডিওর বিবরণ (Description — ঐচ্ছিক)
                </label>
                <textarea
                  rows={3}
                  value={videoForm.description}
                  onChange={(e) =>
                    setVideoForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="এই ভিডিওতে রিসেলাররা কী কী শিখতে পারবেন তার সংক্ষিপ্ত বিবরণ..."
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              {/* 7. Publish / Unpublish Status */}
              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1.5">
                  ৭. প্রকাশনা স্ট্যাটাস (Publish / Unpublish Status)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setVideoForm((p) => ({ ...p, publicationStatus: 'published' }))
                    }
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold cursor-pointer ${
                      videoForm.publicationStatus === 'published'
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-900'
                        : 'bg-white border-slate-300 text-slate-600'
                    }`}
                  >
                    <Eye className="w-4 h-4" />
                    <span>প্রকাশিত (Published)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setVideoForm((p) => ({ ...p, publicationStatus: 'unpublished' }))
                    }
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold cursor-pointer ${
                      videoForm.publicationStatus === 'unpublished'
                        ? 'bg-amber-50 border-amber-600 text-amber-900'
                        : 'bg-white border-slate-300 text-slate-600'
                    }`}
                  >
                    <EyeOff className="w-4 h-4" />
                    <span>অপ্রকাশিত (Unpublished)</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsVideoFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল করুন
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {isBusy
                    ? 'সংরক্ষণ হচ্ছে...'
                    : videoForm.videoId
                    ? 'আপডেট সংরক্ষণ করুন'
                    : 'ভিডিও যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: ADD / EDIT CATEGORY FORM
         ==================================================================== */}
      {isCategoryFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-teal-700" />
                <h3 className="text-base font-bold text-slate-900">
                  {categoryForm.categoryId
                    ? 'ক্যাটাগরি সম্পাদনা করুন (Edit Category)'
                    : 'নতুন ক্যাটাগরি তৈরি করুন (Add Category)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoryFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200/60 text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategorySubmit} className="p-5 space-y-4">
              {categoryFormError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium">
                  {categoryFormError}
                </div>
              )}

              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                  ক্যাটাগরির নাম <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={categoryForm.name}
                  onChange={(e) =>
                    setCategoryForm((p) => ({ ...p, name: e.target.value }))
                  }
                  placeholder="যেমন: Order Management বা ওয়ালেট ও পেমেন্ট"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                  ক্যাটাগরির সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  value={categoryForm.description}
                  onChange={(e) =>
                    setCategoryForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="এই ক্যাটাগরির ভিডিওগুলোর সংক্ষিপ্ত বিবরণ..."
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    প্রদর্শনের ক্রম (Order)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={categoryForm.displayOrder}
                    onChange={(e) =>
                      setCategoryForm((p) => ({
                        ...p,
                        displayOrder: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm tabular-nums focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                    Active / Inactive অবস্থা
                  </label>
                  <select
                    value={categoryForm.isActive ? 'active' : 'inactive'}
                    onChange={(e) =>
                      setCategoryForm((p) => ({
                        ...p,
                        isActive: e.target.value === 'active',
                      }))
                    }
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="active">Active (সক্রিয়)</option>
                    <option value="inactive">Inactive (নিষ্ক্রিয়)</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsCategoryFormOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল করুন
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  {isBusy ? 'সংরক্ষণ হচ্ছে...' : 'ক্যাটাগরি সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: IN-PANEL VIDEO PREVIEW PLAYER (RESPONSIVE 16:9)
         ==================================================================== */}
      {previewVideo && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-900 text-white">
              <div className="min-w-0 pr-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-teal-300">
                  Admin Video Preview • {previewVideo.categoryName}
                </span>
                <h3 className="text-sm sm:text-base font-bold truncate">
                  {previewVideo.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideo(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="w-full aspect-video bg-black">
              {previewVideo.embedType === 'direct_video' ? (
                <video
                  src={previewVideo.embedUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              ) : (
                <iframe
                  src={previewVideo.embedUrl}
                  title={previewVideo.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              )}
            </div>

            <div className="p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs text-slate-600 line-clamp-2">
                {previewVideo.description || 'কোনো বিবরণ যুক্ত করা হয়নি।'}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewVideo.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
                >
                  <span>মূল লিংকে খুলুন</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewVideo(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 4: VIDEO DELETE CONFIRMATION
         ==================================================================== */}
      {videoToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ভিডিও মুছে ফেলার নিশ্চিতকরণ
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  আপনি কি নিশ্চিতভাবে{' '}
                  <span className="font-bold text-slate-900">
                    &ldquo;{videoToDelete.title}&rdquo;
                  </span>{' '}
                  ভিডিওটি মুছে ফেলতে চান? মুছে ফেললে এটি User Website থেকেও সরে যাবে।
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setVideoToDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleConfirmDeleteVideo}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {isBusy ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, ভিডিও মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 5: CATEGORY DELETE CONFIRMATION & VIDEO DATA SAFEGUARD
         ==================================================================== */}
      {categoryToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ক্যাটাগরি মুছে ফেলার সতর্কবার্তা
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  আপনি{' '}
                  <span className="font-bold text-slate-900">
                    &ldquo;{categoryToDelete.name}&rdquo;
                  </span>{' '}
                  ক্যাটাগরিটি মুছে ফেলতে চাচ্ছেন।
                </p>
              </div>
            </div>

            {(videoCountByCategoryId[categoryToDelete.categoryId] || 0) > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-950 space-y-2.5">
                <p className="font-bold">
                  সতর্কতা: এই ক্যাটাগরির অধীনে বর্তমানে{' '}
                  {videoCountByCategoryId[categoryToDelete.categoryId]}টি ভিডিও রয়েছে!
                </p>
                <p>
                  ভুলবশত যাতে কোনো ভিডিও ডেটা হারিয়ে না যায়, সেজন্য ভিডিওগুলোকে নিচের যেকোনো একটি ক্যাটাগরিতে নিরাপদে স্থানান্তর করা হবে:
                </p>
                {categories.filter((c) => c.categoryId !== categoryToDelete.categoryId)
                  .length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-amber-900 mb-1">
                      ভিডিওগুলো কোন ক্যাটাগরিতে স্থানান্তর করবেন?
                    </label>
                    <select
                      value={reassignCategoryId}
                      onChange={(e) => setReassignCategoryId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-slate-900 text-xs sm:text-sm font-semibold"
                    >
                      {categories
                        .filter((c) => c.categoryId !== categoryToDelete.categoryId)
                        .map((c) => (
                          <option key={c.categoryId} value={c.categoryId}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setCategoryToDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleConfirmDeleteCategory}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                {isBusy ? 'প্রসেস হচ্ছে...' : 'সুরক্ষিত রেখে ক্যাটাগরি মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
