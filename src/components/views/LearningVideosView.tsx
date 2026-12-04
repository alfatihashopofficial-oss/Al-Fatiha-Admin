import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderOpen,
  Play,
  Search,
  Video,
} from 'lucide-react';
import {
  KnownRoutePath,
  LearningVideoCategoryRecord,
  LearningVideoRecord,
} from '../../types/commerce';
import { SmartImage } from '../common/SmartImage';
import {
  STARTER_LEARNING_VIDEO_CATEGORIES,
  STARTER_LEARNING_VIDEOS,
  subscribeToLearningVideoCategories,
  subscribeToPublishedLearningVideos,
} from '../../services/learningVideoService';

interface LearningVideosViewProps {
  onNavigate?: (path: KnownRoutePath) => void;
}

export interface VideoTutorialItem {
  id: string;
  title: string;
  titleBn?: string;
  duration: string;
  category: string;
  description: string;
  thumbnailUrl: string;
  videoUrl?: string;
  embedUrl?: string;
  videoEmbedUrl?: string;
  embedType?: 'youtube' | 'vimeo' | 'direct_video' | 'embed_iframe';
  keyTimestamps: Array<{ time: string; label: string }>;
}

export const PLATFORM_TUTORIAL_VIDEOS: VideoTutorialItem[] = STARTER_LEARNING_VIDEOS.map(
  (vid) => ({
    id: vid.videoId,
    title: vid.title,
    titleBn: vid.title,
    duration: vid.duration || '০৫:০০ মিনিট',
    category: vid.categoryName,
    description: vid.description || '',
    thumbnailUrl:
      vid.thumbnailUrl || 'https://picsum.photos/seed/alfatiha-learning-video/800/450',
    videoUrl: vid.videoUrl,
    embedUrl: vid.embedUrl,
    videoEmbedUrl: vid.embedUrl || vid.videoUrl,
    embedType: vid.embedType,
    keyTimestamps: vid.keyTimestamps || [],
  })
);

export const LearningVideosView: React.FC<LearningVideosViewProps> = ({ onNavigate }) => {
  const [videos, setVideos] = useState<LearningVideoRecord[]>(STARTER_LEARNING_VIDEOS);
  const [categories, setCategories] = useState<LearningVideoCategoryRecord[]>(
    STARTER_LEARNING_VIDEO_CATEGORIES
  );
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeVideoId, setActiveVideoId] = useState<string>(
    STARTER_LEARNING_VIDEOS[0]?.videoId || ''
  );
  const [isPlayingEmbed, setIsPlayingEmbed] = useState<boolean>(false);

  useEffect(() => {
    const unsubCategories = subscribeToLearningVideoCategories((cats) => {
      setCategories(cats);
    });

    const unsubVideos = subscribeToPublishedLearningVideos((publishedVids) => {
      setVideos(publishedVids);
    });

    return () => {
      unsubCategories();
      unsubVideos();
    };
  }, []);

  // Only show active categories that exist
  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories]
  );

  // Filter published videos by category & search query
  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (activeCategoryId !== 'all' && v.categoryId !== activeCategoryId) {
        return false;
      }
      if (!q) return true;
      const text = `${v.title} ${v.categoryName} ${v.description || ''}`.toLowerCase();
      return text.includes(q);
    });
  }, [videos, activeCategoryId, searchQuery]);

  const activeVideo = useMemo(() => {
    return (
      filteredVideos.find((v) => v.videoId === activeVideoId) ||
      videos.find((v) => v.videoId === activeVideoId) ||
      filteredVideos[0] ||
      videos[0] ||
      null
    );
  }, [filteredVideos, videos, activeVideoId]);

  const handleSelectVideo = (video: LearningVideoRecord, autoPlay = false) => {
    setActiveVideoId(video.videoId);
    setIsPlayingEmbed(autoPlay);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-teal-900 via-teal-800 to-emerald-900 rounded-2xl p-6 sm:p-8 text-white shadow-lg mb-6 relative overflow-hidden">
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-xs font-semibold tracking-wider uppercase mb-3">
              <Video className="w-3.5 h-3.5 text-amber-300" />
              <span>রিসেলার ট্রেনিং হাব • ভিডিও টিউটোরিয়াল</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              লার্নিং ভিডিও ও প্ল্যাটফর্ম টিউটোরিয়াল
            </h1>
            <p className="text-teal-100 text-sm sm:text-base mt-1.5 max-w-2xl">
              আল ফাতিহা অনলাইন শপে সফলভাবে রিসেলিং করার জন্য প্রতিটি ফিচারের ধাপে ধাপে ভিডিও গাইডলাইন।
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="self-start sm:self-center inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-semibold transition-colors border border-white/15 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>হোমে ফিরুন</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Filter Bar & Search */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 mb-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setActiveCategoryId('all')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeCategoryId === 'all'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>সকল ভিডিও ({videos.length})</span>
            </button>

            {activeCategories.map((cat) => {
              const count = videos.filter((v) => v.categoryId === cat.categoryId).length;
              if (count === 0 && activeCategoryId !== cat.categoryId) return null;
              return (
                <button
                  key={cat.categoryId}
                  type="button"
                  onClick={() => setActiveCategoryId(cat.categoryId)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    activeCategoryId === cat.categoryId
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span>{cat.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] tabular-nums ${
                      activeCategoryId === cat.categoryId
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ভিডিও খুঁজুন..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Main Content */}
      {!activeVideo ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <Video className="w-12 h-12 text-slate-400 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-800">
            বর্তমানে এই বিভাগে কোনো প্রকাশিত ভিডিও নেই
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            অনুগ্রহ করে অন্য ক্যাটাগরি নির্বাচন করুন।
          </p>
        </div>
      ) : (
        <>
          {/* Featured / Active Video Player */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden mb-8">
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Responsive 16:9 Video Player Container */}
              <div className="lg:col-span-7 bg-slate-950 relative min-h-[240px] sm:min-h-[340px] flex items-center justify-center">
                {isPlayingEmbed && activeVideo.embedUrl ? (
                  <div className="w-full aspect-video bg-black">
                    {activeVideo.embedType === 'direct_video' ? (
                      <video
                        key={activeVideo.videoId}
                        src={activeVideo.embedUrl}
                        controls
                        autoPlay
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <iframe
                        key={activeVideo.videoId}
                        src={activeVideo.embedUrl}
                        title={activeVideo.title}
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    )}
                  </div>
                ) : (
                  <div
                    onClick={() => setIsPlayingEmbed(true)}
                    className="w-full aspect-video relative cursor-pointer group overflow-hidden"
                  >
                    <SmartImage
                      src={
                        activeVideo.thumbnailUrl ||
                        'https://picsum.photos/seed/alfatiha-learning-video/800/450'
                      }
                      alt={activeVideo.title}
                      className="w-full h-full object-cover opacity-70 group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
                    <div className="relative z-10 p-6 text-center max-w-lg mx-auto flex flex-col items-center justify-center h-full">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsPlayingEmbed(true);
                        }}
                        className="w-16 h-16 rounded-full bg-amber-500/95 hover:bg-amber-400 text-slate-950 flex items-center justify-center mx-auto mb-4 shadow-xl ring-4 ring-amber-400/30 transition-transform group-hover:scale-110 cursor-pointer"
                        aria-label="ভিডিও চালান"
                      >
                        <Play className="w-7 h-7 fill-current ml-1" />
                      </button>
                      <span className="inline-block px-2.5 py-1 rounded-md bg-teal-500/20 border border-teal-400/30 text-teal-200 text-xs font-bold mb-2">
                        {activeVideo.categoryName} • {activeVideo.duration || '০৫:০০ মিনিট'}
                      </span>
                      <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
                        {activeVideo.title}
                      </h2>
                      <p className="text-xs text-teal-200 mt-2 font-medium">
                        ভিডিওটি দেখতে Play বাটনে ক্লিক করুন
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Active Video Details & Key Timestamps */}
              <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between bg-slate-50/60">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-teal-800 bg-teal-100 px-2.5 py-1 rounded-md">
                      {activeVideo.categoryName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                      <Clock className="w-3.5 h-3.5" />
                      {activeVideo.duration || '০৫:০০ মিনিট'}
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-slate-900 mb-2 leading-snug">
                    {activeVideo.title}
                  </h3>

                  {activeVideo.description && (
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mb-4">
                      {activeVideo.description}
                    </p>
                  )}

                  {activeVideo.keyTimestamps && activeVideo.keyTimestamps.length > 0 && (
                    <>
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5">
                        এই ভিডিওর মূল বিষয়বস্তু (Key Steps)
                      </h4>
                      <div className="space-y-2">
                        {activeVideo.keyTimestamps.map((step, index) => (
                          <div
                            key={index}
                            onClick={() => setIsPlayingEmbed(true)}
                            className="flex items-start gap-3 p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs cursor-pointer hover:border-teal-300 transition-colors"
                          >
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-teal-800 font-mono text-xs font-bold shrink-0">
                              {step.time}
                            </span>
                            <span className="text-xs sm:text-sm font-medium text-slate-700">
                              {step.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="mt-5 pt-4 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-emerald-800 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>অফিসিয়াল ভেরিফাইড অপারেশনাল গাইড</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {!isPlayingEmbed && (
                      <button
                        type="button"
                        onClick={() => setIsPlayingEmbed(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>এখনই দেখুন</span>
                      </button>
                    )}
                    {activeVideo.videoUrl && (
                      <a
                        href={activeVideo.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
                      >
                        <span>মূল লিংক</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* All Video Cards Grid */}
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">
              সকল প্রশিক্ষণ ভিডিও ({filteredVideos.length}টি)
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredVideos.map((video) => {
              const isSelected = activeVideo.videoId === video.videoId;
              return (
                <div
                  key={video.videoId}
                  onClick={() => handleSelectVideo(video, true)}
                  className={`text-left rounded-2xl border transition-all overflow-hidden flex flex-col cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/70 border-teal-600 ring-2 ring-teal-500/20 shadow-md'
                      : 'bg-white border-slate-200/80 hover:border-teal-300 hover:shadow-sm'
                  }`}
                >
                  <div className="relative h-36 bg-slate-900 overflow-hidden">
                    <SmartImage
                      src={
                        video.thumbnailUrl ||
                        'https://picsum.photos/seed/alfatiha-learning-video/800/450'
                      }
                      alt={video.title}
                      className="w-full h-full object-cover opacity-85"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-slate-950/80 text-white text-[11px] font-mono font-semibold">
                      {video.duration || '০৫:০০ মিনিট'}
                    </span>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center transition-transform ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950 scale-110'
                            : 'bg-white/90 text-teal-900'
                        }`}
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                    </div>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-teal-700 uppercase tracking-wider">
                        {video.categoryName}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 mt-1 line-clamp-2 leading-snug">
                        {video.title}
                      </h3>
                    </div>
                    {video.description && (
                      <p className="text-xs text-slate-500 mt-2 line-clamp-2">
                        {video.description}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
