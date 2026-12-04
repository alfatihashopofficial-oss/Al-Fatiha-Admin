import React, { useEffect, useMemo, useState } from 'react';
import { SALES_GUIDE_CATEGORIES } from '../../data/salesGuideStarterContent';
import {
  getCategoryInfoById,
  getDefaultProgressRecord,
  saveUserSalesGuideProgress,
  subscribeToPublishedSalesGuideLessons,
  subscribeToSalesGuideCategories,
  subscribeToUserSalesGuideProgress,
} from '../../services/salesGuideService';
import {
  AuthSessionState,
  SalesGuideCategoryId,
  SalesGuideCategoryInfo,
  SalesGuideConversationTurn,
  SalesGuideLearningProgressRecord,
  SalesGuideLessonRecord,
} from '../../types/commerce';

interface SalesGuideViewProps {
  authSession?: AuthSessionState | null;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const CATEGORY_PAGE_STORAGE_KEY = 'alfatiha_sales_guide_category_pages_v1';

function toBanglaNumber(num: number | string): string {
  return String(num).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] ?? d);
}

type CategoryPageMap = Record<SalesGuideCategoryId, number>;

const DEFAULT_CATEGORY_PAGE_MAP: CategoryPageMap = {
  'organic-marketing': 0,
  'facebook-page': 0,
  'facebook-group': 0,
  'paid-marketing': 0,
  'facebook-ads': 0,
  'boosting-strategy': 0,
  'content-caption': 0,
  'customer-communication': 0,
  'order-conversion': 0,
  'increasing-sales': 0,
};

function readSavedCategoryPages(): CategoryPageMap {
  if (typeof window === 'undefined') return { ...DEFAULT_CATEGORY_PAGE_MAP };
  try {
    const raw = window.localStorage.getItem(CATEGORY_PAGE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CATEGORY_PAGE_MAP };
    const parsed = JSON.parse(raw) as Partial<Record<SalesGuideCategoryId, number>>;
    const next: CategoryPageMap = { ...DEFAULT_CATEGORY_PAGE_MAP };
    (Object.keys(DEFAULT_CATEGORY_PAGE_MAP) as SalesGuideCategoryId[]).forEach((catId) => {
      const val = Number(parsed?.[catId]);
      next[catId] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
    });
    return next;
  } catch {
    return { ...DEFAULT_CATEGORY_PAGE_MAP };
  }
}

function writeSavedCategoryPages(map: CategoryPageMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CATEGORY_PAGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export const SalesGuideView: React.FC<SalesGuideViewProps> = ({
  authSession,
  onShowToast,
}) => {
  const [categories, setCategories] = useState<SalesGuideCategoryInfo[]>([
    ...SALES_GUIDE_CATEGORIES,
  ]);
  const [lessons, setLessons] = useState<SalesGuideLessonRecord[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] =
    useState<SalesGuideCategoryId>('organic-marketing');
  const [pageByCategory, setPageByCategory] = useState<CategoryPageMap>(() =>
    readSavedCategoryPages()
  );
  const [progress, setProgress] = useState<SalesGuideLearningProgressRecord>(() =>
    getDefaultProgressRecord(authSession?.uid || '')
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeToSalesGuideCategories((cats) => {
      if (cats.length > 0) {
        setCategories(cats);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToPublishedSalesGuideLessons(
      (items) => {
        setLessons(items);
      },
      (err) => {
        if (onShowToast && err?.message) {
          onShowToast('info', err.message);
        }
      }
    );
    return () => unsub();
  }, [onShowToast]);

  useEffect(() => {
    const unsub = subscribeToUserSalesGuideProgress(authSession?.uid, (next) => {
      setProgress(next);
    });
    return () => unsub();
  }, [authSession?.uid]);

  const orderedLessons = useMemo(() => {
    const orderLookup = categories.reduce((acc, cat, idx) => {
      acc[cat.id] = idx;
      return acc;
    }, {} as Record<SalesGuideCategoryId, number>);
    return [...lessons].sort((a, b) => {
      const catDiff = (orderLookup[a.categoryId] ?? 99) - (orderLookup[b.categoryId] ?? 99);
      if (catDiff !== 0) return catDiff;
      if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [lessons, categories]);

  const lessonsInSelectedCategory = useMemo(() => {
    return orderedLessons.filter((l) => l.categoryId === selectedCategoryId);
  }, [orderedLessons, selectedCategoryId]);

  const totalPagesInCategory = lessonsInSelectedCategory.length;

  const currentPageIndex = useMemo(() => {
    if (totalPagesInCategory === 0) return 0;
    const savedIndex = pageByCategory[selectedCategoryId] ?? 0;
    return Math.min(Math.max(0, savedIndex), totalPagesInCategory - 1);
  }, [pageByCategory, selectedCategoryId, totalPagesInCategory]);

  const activeLesson = useMemo<SalesGuideLessonRecord | null>(() => {
    if (lessonsInSelectedCategory.length === 0) return null;
    return lessonsInSelectedCategory[currentPageIndex] || lessonsInSelectedCategory[0];
  }, [lessonsInSelectedCategory, currentPageIndex]);

  const activeCategoryInfo = useMemo(
    () => getCategoryInfoById(selectedCategoryId, categories),
    [selectedCategoryId, categories]
  );

  const persistProgressLesson = async (lesson: SalesGuideLessonRecord) => {
    const next: SalesGuideLearningProgressRecord = {
      ...progress,
      lastLessonId: lesson.lessonId,
      lastCategoryId: lesson.categoryId,
      updatedAt: new Date().toISOString(),
    };
    setProgress(next);
    try {
      await saveUserSalesGuideProgress(authSession?.uid, next);
    } catch {
      // Cached locally
    }
  };

  const scrollToReaderTop = () => {
    if (typeof window !== 'undefined') {
      const readerEl = document.getElementById('sales-guide-book-page');
      if (readerEl) {
        readerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handleSelectCategory = (catId: SalesGuideCategoryId) => {
    setSelectedCategoryId(catId);
    setCopiedKey(null);
    const catLessons = orderedLessons.filter((l) => l.categoryId === catId);
    const targetIdx = Math.min(
      Math.max(0, pageByCategory[catId] ?? 0),
      Math.max(0, catLessons.length - 1)
    );
    const targetLesson = catLessons[targetIdx];
    if (targetLesson) {
      void persistProgressLesson(targetLesson);
    }
  };

  const handleGoToPage = (nextPageIndex: number) => {
    if (totalPagesInCategory === 0) return;
    const clamped = Math.min(Math.max(0, nextPageIndex), totalPagesInCategory - 1);
    setCopiedKey(null);
    setPageByCategory((prev) => {
      const updated: CategoryPageMap = {
        ...prev,
        [selectedCategoryId]: clamped,
      };
      writeSavedCategoryPages(updated);
      return updated;
    });

    const targetLesson = lessonsInSelectedCategory[clamped];
    if (targetLesson) {
      void persistProgressLesson(targetLesson);
    }
    scrollToReaderTop();
  };

  const handleCopyText = async (textToCopy: string, key: string) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedKey(key);
      if (onShowToast) {
        onShowToast('success', 'মেসেজটি কপি করা হয়েছে।');
      }
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      if (onShowToast) {
        onShowToast('error', 'কপি করা যায়নি।');
      }
    }
  };

  const isCustomerCommunicationCategory = selectedCategoryId === 'customer-communication';
  const isFirstPage = currentPageIndex === 0;
  const isLastPage = totalPagesInCategory === 0 || currentPageIndex >= totalPagesInCategory - 1;

  // Build conversation turns for Category 8 (Customer Communication)
  const customerCommTurns = useMemo<SalesGuideConversationTurn[]>(() => {
    if (!activeLesson || !isCustomerCommunicationCategory) return [];
    const fromConversations: SalesGuideConversationTurn[] = [];
    if (Array.isArray(activeLesson.conversations) && activeLesson.conversations.length > 0) {
      for (const scenario of activeLesson.conversations) {
        for (const turn of scenario.turns) {
          if (turn.message && turn.message.trim()) {
            fromConversations.push(turn);
          }
        }
      }
    }
    if (fromConversations.length > 0) {
      return fromConversations;
    }

    // Fallback: build customer/reseller turns from templates if conversations array is empty
    const fallbackTurns: SalesGuideConversationTurn[] = [];
    for (const tpl of activeLesson.templates) {
      if (tpl.customerPrompt && tpl.customerPrompt.trim()) {
        fallbackTurns.push({
          speaker: 'customer',
          message: tpl.customerPrompt.trim(),
        });
      }
      if (tpl.content && tpl.content.trim()) {
        fallbackTurns.push({
          speaker: 'reseller',
          message: tpl.content.trim(),
        });
      }
    }
    return fallbackTurns;
  }, [activeLesson, isCustomerCommunicationCategory]);

  return (
    <div className="w-full min-h-screen bg-white text-slate-900">
      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-8">
        {/* Book Title & 10 Categories Table of Contents */}
        <header className="border-b border-slate-200 pb-6 space-y-4">
          <div className="text-center space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
              সেলস গাইড
            </h1>
            <p className="text-sm sm:text-base text-slate-600">
              রিসেলার প্রশিক্ষণ পুস্তিকা
            </p>
          </div>

          <nav aria-label="সেলস গাইড ১০টি ক্যাটাগরি" className="pt-2">
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {categories.map((category, idx) => {
                const isSelected = category.id === selectedCategoryId;
                return (
                  <li key={category.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectCategory(category.id)}
                      className={`w-full text-left px-3.5 py-2.5 border text-sm leading-snug transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-slate-900 bg-slate-900 text-white font-semibold'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                      }`}
                    >
                      <span>{toBanglaNumber(idx + 1)}. </span>
                      <span>{category.titleBn}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </header>

        {/* Centered White Book Page */}
        <main id="sales-guide-book-page" className="bg-white space-y-8">
          {!activeLesson ? (
            <div className="py-12 text-center text-base text-slate-600">
              এই ক্যাটাগরিতে কোনো পৃষ্ঠা পাওয়া যায়নি।
            </div>
          ) : (
            <article className="space-y-6 text-slate-900">
              {/* Category Header & Page Heading */}
              <div className="border-b border-slate-200 pb-4 space-y-2">
                <p className="text-xs sm:text-sm text-slate-600 font-medium">
                  {toBanglaNumber(Number(activeCategoryInfo.orderNumber))}. {activeCategoryInfo.titleBn}
                </p>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
                  {activeLesson.title}
                </h2>
              </div>

              {/* CATEGORY 8: ONLY CUSTOMER & RESELLER CONVERSATION */}
              {isCustomerCommunicationCategory ? (
                <div className="space-y-5 pt-1">
                  {customerCommTurns.map((turn, tIdx) => {
                    const isCustomer = turn.speaker === 'customer';
                    const copyKey = `comm-turn-${activeLesson.lessonId}-${tIdx}`;
                    const isCopied = copiedKey === copyKey;

                    return (
                      <div
                        key={tIdx}
                        className="border-b border-slate-100 pb-4 last:border-b-0 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <p className="text-base sm:text-[17px] leading-[1.9] text-slate-900 whitespace-pre-line flex-1">
                            <strong className="font-bold text-slate-900">
                              {isCustomer ? 'কাস্টমার: ' : 'রিসেলার: '}
                            </strong>
                            <span>{turn.message}</span>
                          </p>

                          {!isCustomer && (
                            <button
                              type="button"
                              onClick={() => handleCopyText(turn.message, copyKey)}
                              className="shrink-0 px-3 py-1.5 border border-slate-300 bg-white hover:border-slate-900 text-xs sm:text-sm font-medium text-slate-900 cursor-pointer transition-colors"
                            >
                              {isCopied ? 'কপি হয়েছে' : 'কপি করুন'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* CATEGORIES 1-7, 9, 10: DIRECT PRACTICAL BOOK CONTENT WITHOUT BOILERPLATE LABELS */
                <div className="space-y-6 text-base sm:text-[17px] leading-[1.9] text-slate-900">
                  {/* Direct Subject Prose */}
                  <div className="space-y-3">
                    {activeLesson.introduction && (
                      <p className="whitespace-pre-line">{activeLesson.introduction}</p>
                    )}
                    {activeLesson.whyImportant && (
                      <p className="whitespace-pre-line">{activeLesson.whyImportant}</p>
                    )}
                  </div>

                  {/* Step-by-Step Practical Instructions */}
                  {activeLesson.steps.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">
                        করণীয় নিয়মাবলি:
                      </h3>
                      <ol className="space-y-2.5">
                        {activeLesson.steps.map((step, sIdx) => (
                          <li key={sIdx} className="flex items-baseline gap-2.5">
                            <span className="font-bold shrink-0">
                              {toBanglaNumber(sIdx + 1)}.
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Optional Table if present */}
                  {activeLesson.comparisonTable &&
                    activeLesson.comparisonTable.headers.length > 0 &&
                    activeLesson.comparisonTable.rows.length > 0 && (
                      <div className="space-y-2">
                        {activeLesson.comparisonTable.caption && (
                          <h3 className="text-base font-bold text-slate-900">
                            {activeLesson.comparisonTable.caption}
                          </h3>
                        )}
                        <div className="overflow-x-auto border border-slate-200">
                          <table className="w-full text-left border-collapse text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-white">
                                {activeLesson.comparisonTable.headers.map((header, hIdx) => (
                                  <th key={hIdx} className="px-3.5 py-2.5 font-bold text-slate-900">
                                    {header}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {activeLesson.comparisonTable.rows.map((row, rIdx) => (
                                <tr key={rIdx}>
                                  {row.cells.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="px-3.5 py-2.5 text-slate-800 leading-[1.8] align-top"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                  {/* Copyable Messages / Templates (for Order Conversion, Caption Writing, Retention, etc.) */}
                  {activeLesson.templates.length > 0 && (
                    <div className="space-y-4">
                      {activeLesson.templates.map((tpl, tIdx) => {
                        const copyKey = `tpl-${activeLesson.lessonId}-${tIdx}`;
                        const isCopied = copiedKey === copyKey;
                        return (
                          <div
                            key={tIdx}
                            className="border border-slate-200 p-4 sm:p-5 space-y-3 bg-white"
                          >
                            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
                              <h4 className="text-sm sm:text-base font-bold text-slate-900">
                                {tpl.label}
                              </h4>
                              <button
                                type="button"
                                onClick={() => handleCopyText(tpl.content, copyKey)}
                                className="shrink-0 px-3 py-1.5 border border-slate-300 bg-white hover:border-slate-900 text-xs sm:text-sm font-medium text-slate-900 cursor-pointer transition-colors"
                              >
                                {isCopied ? 'কপি হয়েছে' : 'কপি করুন'}
                              </button>
                            </div>
                            <p className="text-sm sm:text-base text-slate-900 whitespace-pre-line leading-[1.9]">
                              {tpl.content}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Brief Real Example */}
                  {activeLesson.examples.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">
                        বাস্তব উদাহরণ:
                      </h3>
                      {activeLesson.examples.map((ex, eIdx) => (
                        <div key={eIdx} className="space-y-1.5">
                          {ex.scenario && (
                            <p className="text-slate-800">{ex.scenario}</p>
                          )}
                          <p className="text-slate-900 whitespace-pre-line">{ex.breakdown}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Mistakes to Avoid */}
                  {activeLesson.commonMistakes.length > 0 && (
                    <div className="space-y-2.5">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">
                        যে ভুলগুলো করা যাবে না:
                      </h3>
                      <ul className="space-y-2">
                        {activeLesson.commonMistakes.map((item, mIdx) => (
                          <li key={mIdx} className="space-y-0.5">
                            <p className="text-slate-900">
                              <strong className="font-semibold">ভুল: </strong>
                              {item.mistake}
                            </p>
                            <p className="text-slate-800">
                              <strong className="font-semibold">সঠিক নিয়ম: </strong>
                              {item.solution}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Strict Category-Scoped Book Pagination Bar */}
              <footer
                aria-label="পৃষ্ঠা পরিবর্তন"
                className="pt-8 mt-8 border-t border-slate-200 flex items-center justify-between gap-4"
              >
                {/* Left: আগের পৃষ্ঠা (Disabled on Page 1) */}
                <button
                  type="button"
                  disabled={isFirstPage}
                  onClick={() => handleGoToPage(currentPageIndex - 1)}
                  className={`px-4 py-2 border text-sm font-medium transition-colors ${
                    isFirstPage
                      ? 'border-slate-200 text-slate-400 bg-white cursor-not-allowed'
                      : 'border-slate-900 text-slate-900 bg-white hover:bg-slate-900 hover:text-white cursor-pointer'
                  }`}
                >
                  আগের পৃষ্ঠা
                </button>

                {/* Center: পৃষ্ঠা ১ / ৫ */}
                <div className="text-sm sm:text-base font-medium text-slate-900 text-center">
                  পৃষ্ঠা {toBanglaNumber(currentPageIndex + 1)} / {toBanglaNumber(totalPagesInCategory)}
                </div>

                {/* Right: পরের পৃষ্ঠা (Hidden on the Last Page) */}
                {!isLastPage ? (
                  <button
                    type="button"
                    onClick={() => handleGoToPage(currentPageIndex + 1)}
                    className="px-4 py-2 border border-slate-900 bg-slate-900 text-white hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer"
                  >
                    পরের পৃষ্ঠা
                  </button>
                ) : (
                  <div className="w-[96px]" aria-hidden="true" />
                )}
              </footer>
            </article>
          )}
        </main>
      </div>
    </div>
  );
};
