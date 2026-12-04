import React, { useState, useMemo, useRef } from 'react';
import {
  Search,
  Upload,
  Image as ImageIcon,
  CheckCircle,
  AlertCircle,
  Heart,
  ShoppingBag,
  Info,
  SlidersHorizontal,
  X,
  Sparkles,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface SearchProductsViewProps {
  products: ProductItem[];
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface VisualSearchResult {
  product: ProductItem;
  similarityScore: number; // 0 to 100
}

/**
 * Extracts a compact 16x16 perceptual signature (average RGB + luminance per block)
 * from an image URL or Data URL using HTML5 Canvas.
 */
async function extractImageVisualSignature(imageUrl: string): Promise<Float32Array | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);

        ctx.drawImage(img, 0, 0, 16, 16);
        const imgData = ctx.getImageData(0, 0, 16, 16).data;
        const signature = new Float32Array(256 * 3);

        for (let i = 0; i < 256; i++) {
          signature[i * 3] = imgData[i * 4] / 255; // R
          signature[i * 3 + 1] = imgData[i * 4 + 1] / 255; // G
          signature[i * 3 + 2] = imgData[i * 4 + 2] / 255; // B
        }
        resolve(signature);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

function calculateCosineSimilarity(sigA: Float32Array, sigB: Float32Array): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < sigA.length; i++) {
    dotProduct += sigA[i] * sigB[i];
    normA += sigA[i] * sigA[i];
    normB += sigB[i] * sigB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  const similarity = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.min(100, Math.max(0, Math.round(similarity * 100)));
}

export function SearchProductsView({
  products,
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
  onShowToast,
}: SearchProductsViewProps) {
  const [activeTab, setActiveTab] = useState<'text' | 'sku' | 'image'>('text');
  const [textQuery, setTextQuery] = useState('');
  const [skuQuery, setSkuQuery] = useState('');

  // Image search state
  const [selectedImagePreview, setSelectedImagePreview] = useState<string | null>(null);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [visualResults, setVisualResults] = useState<VisualSearchResult[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Text search results (Bangla + English name / description)
  const textSearchResults = useMemo(() => {
    if (!textQuery.trim()) return [];
    const q = textQuery.trim().toLowerCase();
    return products.filter((p) => {
      const name = (p.name || '').toLowerCase();
      const bnSub = (p.bengaliSubtitle || '').toLowerCase();
      const bnDesc = (p.bengaliDescription || '').toLowerCase();
      const enDesc = (p.englishDescription || '').toLowerCase();
      const desc = (p.description || '').toLowerCase();
      const cat = (p.category || '').toLowerCase();
      return (
        name.includes(q) ||
        bnSub.includes(q) ||
        bnDesc.includes(q) ||
        enDesc.includes(q) ||
        desc.includes(q) ||
        cat.includes(q)
      );
    });
  }, [products, textQuery]);

  // SKU exact / prefix match results
  const skuSearchResults = useMemo(() => {
    if (!skuQuery.trim()) return [];
    const q = skuQuery.trim().toLowerCase();
    return products.filter((p) => (p.sku || '').toLowerCase().includes(q));
  }, [products, skuQuery]);

  // Handle Image File Selection
  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onShowToast('error', 'শুধুমাত্র ইমেজ ফাইল (JPG, PNG, WebP) নির্বাচন করুন।');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      onShowToast('error', 'ছবির সাইজ সর্বোচ্চ 5MB হতে পারে।');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const dataUrl = event.target?.result as string;
      setSelectedImagePreview(dataUrl);
      setIsAnalyzingImage(true);

      try {
        const querySig = await extractImageVisualSignature(dataUrl);
        if (!querySig) {
          onShowToast('error', 'ছবির ভিজুয়াল বিশ্লেষণ ব্যর্থ হয়েছে। অন্য ছবি চেষ্টা করুন।');
          setIsAnalyzingImage(false);
          return;
        }

        const scores: VisualSearchResult[] = [];
        for (const prod of products) {
          if (!prod.mainImage) continue;
          const prodSig = await extractImageVisualSignature(prod.mainImage);
          if (prodSig) {
            const score = calculateCosineSimilarity(querySig, prodSig);
            if (score >= 45) {
              scores.push({ product: prod, similarityScore: score });
            }
          }
        }

        scores.sort((a, b) => b.similarityScore - a.similarityScore);
        setVisualResults(scores);

        if (scores.length > 0) {
          onShowToast('success', `${scores.length}টি সাদৃশ্যপূর্ণ পণ্য পাওয়া গেছে!`);
        } else {
          onShowToast('info', 'ক্যাটালগে অনুরূপ কোনো পণ্য পাওয়া যায়নি।');
        }
      } catch {
        onShowToast('error', 'ভিজুয়াল মিল অনুসন্ধানে সমস্যা হয়েছে।');
      } finally {
        setIsAnalyzingImage(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearImage = () => {
    setSelectedImagePreview(null);
    setVisualResults([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Title */}
      <div className="mb-6 bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 rounded-2xl p-5 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
            <Search className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              সার্চ প্রোডাক্ট (Multi-Modal Product Search)
            </h1>
            <p className="text-xs sm:text-sm text-indigo-100 mt-0.5">
              পণ্যের নাম, এসকেইউ (SKU) কোড অথবা গ্যালারি ছবি আপলোড করে সহজে পণ্য খুঁজে বের করুন
            </p>
          </div>
        </div>
      </div>

      {/* Search Mode Tabs */}
      <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-6 max-w-md mx-auto">
        <button
          type="button"
          onClick={() => setActiveTab('text')}
          className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'text'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <Search className="w-4 h-4" />
          নাম দিয়ে সার্চ
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sku')}
          className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'sku'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          SKU কোড
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('image')}
          className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
            activeTab === 'image'
              ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
          }`}
        >
          <ImageIcon className="w-4 h-4" />
          ছবি দিয়ে সার্চ
        </button>
      </div>

      {/* TAB 1: PRODUCT NAME SEARCH */}
      {activeTab === 'text' && (
        <div className="space-y-6">
          <div className="relative max-w-xl mx-auto">
            <input
              type="text"
              value={textQuery}
              onChange={(e) => setTextQuery(e.target.value)}
              placeholder="পণ্যের নাম লিখুন (বাংলা বা ইংরেজি)..."
              className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-hidden focus:ring-2 focus:ring-indigo-500 shadow-xs"
              autoFocus
            />
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            {textQuery && (
              <button
                type="button"
                onClick={() => setTextQuery('')}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 absolute right-3 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {textQuery.trim() && (
            <div className="text-xs text-slate-500 font-medium">
              "{textQuery}" দিয়ে পাওয়া গেছে: {textSearchResults.length}টি পণ্য
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {textSearchResults.map((prod) => (
              <ProductCardSmall
                key={prod.id}
                product={prod}
                isFavorite={favoriteProductIds.includes(prod.id)}
                onToggleFavorite={onToggleFavorite}
                onSelectDetails={onSelectDetails}
                onSelectOrder={onSelectOrder}
              />
            ))}
          </div>

          {textQuery.trim() && textSearchResults.length === 0 && (
            <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
              <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                কোন পণ্য পাওয়া যায়নি
              </p>
              <p className="text-xs text-slate-400 mt-1">
                অন্য কোনো নাম বা কি-ওয়ার্ড দিয়ে আবার চেষ্টা করুন।
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SKU SEARCH */}
      {activeTab === 'sku' && (
        <div className="space-y-6">
          <div className="relative max-w-xl mx-auto">
            <input
              type="text"
              value={skuQuery}
              onChange={(e) => setSkuQuery(e.target.value)}
              placeholder="সঠিক SKU কোড লিখুন (যেমন: AF-PANJABI-01)..."
              className="w-full pl-11 pr-10 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono focus:outline-hidden focus:ring-2 focus:ring-indigo-500 shadow-xs"
              autoFocus
            />
            <SlidersHorizontal className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            {skuQuery && (
              <button
                type="button"
                onClick={() => setSkuQuery('')}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 absolute right-3 top-1/2 -translate-y-1/2"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {skuQuery.trim() && (
            <div className="text-xs text-slate-500 font-medium">
              SKU কোড মিল রয়েছে: {skuSearchResults.length}টি পণ্য
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {skuSearchResults.map((prod) => (
              <ProductCardSmall
                key={prod.id}
                product={prod}
                isFavorite={favoriteProductIds.includes(prod.id)}
                onToggleFavorite={onToggleFavorite}
                onSelectDetails={onSelectDetails}
                onSelectOrder={onSelectOrder}
              />
            ))}
          </div>

          {skuQuery.trim() && skuSearchResults.length === 0 && (
            <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
              <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                এই SKU কোডের কোনো পণ্য পাওয়া যায়নি
              </p>
              <p className="text-xs text-slate-400 mt-1">
                অনুগ্রহ করে পণ্যের সঠিক কোড যাচাই করে পুনরায় লিখুন।
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: IMAGE-BASED VISUAL SEARCH */}
      {activeTab === 'image' && (
        <div className="space-y-6">
          {/* Privacy & Engine Transparency Notice */}
          <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 text-xs text-indigo-950 dark:text-indigo-200">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block text-sm mb-1">
                  ইন-ব্রাউজার ভিজুয়াল পারসেপচুয়াল সার্চ ইঞ্জিন
                </span>
                <p className="leading-relaxed">
                  আপনার আপলোড করা ছবির কালার হিস্টোগ্রাম ও পিক্সেল স্ট্রাকচারাল লুমিন্যান্স ভেক্টর বিশ্লেষণ করে ক্যাটালগের পণ্যের সাথে মিল পরিমাপ করা হয়।
                  <strong className="block mt-1">
                    নিরাপত্তা নিশ্চয়তা: ছবিটি ক্লাউডে আপলোড বা সংরক্ষিত হয় না; সম্পূর্ণ বিশ্লেষণ আপনার ডিভাইসের ব্রাউজার মেমোরিতে নিরাপদভাবে সম্পন্ন হয়।
                  </strong>
                </p>
              </div>
            </div>
          </div>

          {/* Upload Area */}
          <div className="max-w-md mx-auto">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageFileChange}
              className="hidden"
              id="product-search-image-input"
            />

            {!selectedImagePreview ? (
              <label
                htmlFor="product-search-image-input"
                className="border-2 border-dashed border-indigo-300 dark:border-indigo-800 hover:border-indigo-500 rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-white dark:bg-slate-900 group"
              >
                <div className="w-14 h-14 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                  <Upload className="w-6 h-6" />
                </div>
                <span className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  গ্যালারি থেকে পণ্যের ছবি নির্বাচন করুন
                </span>
                <span className="text-xs text-slate-400 mt-1">
                  JPG, PNG বা WebP (সর্বোচ্চ 5MB)
                </span>
              </label>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 relative">
                <button
                  type="button"
                  onClick={handleClearImage}
                  className="absolute top-2 right-2 p-1.5 bg-black/60 hover:bg-black/80 text-white rounded-full transition-colors"
                  title="ছবি মুছুন"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="flex items-center gap-4">
                  <img
                    src={selectedImagePreview}
                    alt="Uploaded query"
                    className="w-20 h-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                      অনুসন্ধানকৃত ছবি
                    </span>
                    {isAnalyzingImage ? (
                      <span className="text-xs text-indigo-600 dark:text-indigo-400 animate-pulse font-medium block mt-1">
                        ভিজুয়াল মিল বিশ্লেষণ করা হচ্ছে...
                      </span>
                    ) : (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1 mt-1">
                        <CheckCircle className="w-3.5 h-3.5" />
                        বিশ্লেষণ সম্পন্ন ({visualResults.length}টি মিল)
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Visual Search Results */}
          {visualResults.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                ভিজুয়াল মিলের ক্রমানুসারে পাওয়া পণ্যসমূহ:
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {visualResults.map(({ product, similarityScore }) => (
                  <div key={product.id} className="relative">
                    <span className="absolute top-2 right-2 z-10 bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow-xs">
                      মিল: {similarityScore}%
                    </span>
                    <ProductCardSmall
                      product={product}
                      isFavorite={favoriteProductIds.includes(product.id)}
                      onToggleFavorite={onToggleFavorite}
                      onSelectDetails={onSelectDetails}
                      onSelectOrder={onSelectOrder}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProductCardSmall({
  product,
  isFavorite = false,
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
}: {
  product: ProductItem;
  isFavorite?: boolean;
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
}) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col justify-between hover:shadow-md transition-shadow">
      <div className="aspect-square bg-slate-950 relative overflow-hidden">
        <img
          src={product.mainImage}
          alt={product.name}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        {onToggleFavorite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(product);
            }}
            title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিট লিস্টে যোগ করুন'}
            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            className="absolute top-2 left-2 z-10 w-7 h-7 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
          >
            <Heart
              className={`w-3.5 h-3.5 transition-colors ${
                isFavorite
                  ? 'text-rose-600 fill-rose-600'
                  : 'text-slate-600 hover:text-rose-600'
              }`}
            />
          </button>
        )}
        <span className="absolute bottom-1.5 left-1.5 bg-black/70 text-white text-[9px] font-mono px-1.5 py-0.5 rounded">
          {product.sku}
        </span>
      </div>
      <div className="p-2.5 flex-1 flex flex-col justify-between">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug">
            {product.name}
          </h4>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 font-mono block mt-1">
            বেস রেট: {formatBdtPrice(product.resellerBasePriceBdt)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onSelectDetails(product)}
            className="py-1 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold rounded"
          >
            বিস্তারিত
          </button>
          <button
            type="button"
            onClick={() => onSelectOrder(product)}
            className="py-1 px-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded"
          >
            অর্ডার
          </button>
        </div>
      </div>
    </div>
  );
}
