import React, { useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Heart,
  ShoppingBag,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import { SmartImage } from '../common/SmartImage';
import {
  copyProductDescription,
  copyProductTitle,
  downloadSingleImage,
  sanitizeFilename,
} from '../../services/marketingTools';

interface ProductCardProps {
  product: ProductItem;
  sequenceNumber?: number;
  compactMobile?: boolean;
  hideImage?: boolean;
  isFavorite?: boolean;
  isPriority?: boolean;
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
  onRequestImageDownload?: (product: ProductItem) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  sequenceNumber,
  compactMobile = true,
  hideImage = false,
  isFavorite = false,
  isPriority = false,
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
  onRequestImageDownload,
  onShowToast,
}) => {
  const [copiedTitle, setCopiedTitle] = useState(false);
  const [copiedDesc, setCopiedDesc] = useState(false);

  const isOutOfStock =
    product.stockStatus === 'out_of_stock' || product.stockQuantity <= 0;
  const isLowStock =
    !isOutOfStock &&
    (product.stockStatus === 'low_stock' || product.stockQuantity <= 5);

  const imagesCount = [
    product.mainImage || product.imageUrl,
    ...(product.additionalImages || []),
  ].filter(Boolean).length;

  const handleCopyTitle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await copyProductTitle(product);
    if (res.success) {
      setCopiedTitle(true);
      setTimeout(() => setCopiedTitle(false), 2000);
      onShowToast?.('success', '✓ প্রোডাক্টের পূর্ণ টাইটেল কপি হয়েছে!');
    } else {
      onShowToast?.('error', 'টাইটেল কপি করতে সমস্যা হয়েছে।');
    }
  };

  const handleCopyDesc = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await copyProductDescription(product);
    if (res.success) {
      setCopiedDesc(true);
      setTimeout(() => setCopiedDesc(false), 2000);
      onShowToast?.('success', '✓ প্রোডাক্টের সম্পূর্ণ বিবরণ কপি হয়েছে!');
    } else {
      onShowToast?.('error', 'বিবরণ কপি করতে সমস্যা হয়েছে।');
    }
  };

  const handleDownloadClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onRequestImageDownload) {
      onRequestImageDownload(product);
    } else {
      const targetUrl = product.mainImage || product.imageUrl;
      const filename = `${sanitizeFilename(product.sku || 'product')}.jpg`;
      const res = await downloadSingleImage(targetUrl, filename);
      if (res.success) {
        onShowToast?.('success', 'ছবি ডাউনলোড শুরু হয়েছে!');
      } else {
        onShowToast?.('error', res.error || 'ছবি ডাউনলোড করা যায়নি।');
      }
    }
  };

  return (
    <article className="group min-w-0 w-full h-full bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md relative">
      {hideImage ? (
        /* Image-Free Top Header Bar (Preserves index, stock status & favorite button without rendering product thumbnail) */
        <div className="px-2 pt-2 sm:px-3.5 sm:pt-3 flex items-center justify-between gap-1 shrink-0">
          <div className="flex items-center gap-1 min-w-0">
            {typeof sequenceNumber === 'number' && sequenceNumber > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[9px] sm:text-[10px] font-mono font-bold shrink-0">
                #{sequenceNumber}
              </span>
            )}
            {isOutOfStock && (
              <span className="rounded bg-rose-900/90 text-white font-semibold px-1.5 py-0.5 text-[8.5px] sm:text-[10px] truncate">
                স্টক আউট
              </span>
            )}
            {!isOutOfStock && isLowStock && (
              <span className="rounded bg-amber-900/90 text-amber-100 font-semibold px-1.5 py-0.5 text-[8.5px] sm:text-[10px] truncate">
                স্টক {product.stockQuantity}
              </span>
            )}
          </div>

          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(product);
              }}
              title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিট লিস্টে যোগ করুন'}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-100 hover:bg-slate-200/80 flex items-center justify-center transition-all hover:scale-105 active:scale-95 shrink-0"
            >
              <Heart
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-colors ${
                  isFavorite
                    ? 'text-rose-600 fill-rose-600'
                    : 'text-slate-600 hover:text-rose-600'
                }`}
              />
            </button>
          )}
        </div>
      ) : (
        /* Product Image Area */
        <div
          onClick={() => onSelectDetails(product)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelectDetails(product);
            }
          }}
          aria-label={`View details for ${product.name}`}
          className={`w-full ${
            compactMobile ? 'aspect-square sm:aspect-[4/3]' : 'aspect-[4/3]'
          } cursor-pointer overflow-hidden bg-slate-100 relative shrink-0`}
        >
          <SmartImage
            src={product.mainImage || product.imageUrl}
            fallbackSrc={product.additionalImages?.[0]}
            alt={product.name}
            priority={isPriority}
            className={`w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300 ${
              isOutOfStock ? 'opacity-70 grayscale-[25%]' : ''
            }`}
            containerClassName="w-full h-full"
            fallbackLabel={product.name}
          />

          {/* Sequential Index Badge */}
          {typeof sequenceNumber === 'number' && sequenceNumber > 0 && (
            <span className="absolute bottom-1.5 left-1.5 sm:bottom-2 sm:left-2 z-10 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9px] sm:text-[10px] font-mono font-bold pointer-events-none">
              #{sequenceNumber}
            </span>
          )}

          {/* Favorite Heart Toggle Button (Top-Left) */}
          {onToggleFavorite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(product);
              }}
              title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিট লিস্টে যোগ করুন'}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className="absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 z-10 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95"
            >
              <Heart
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-colors ${
                  isFavorite
                    ? 'text-rose-600 fill-rose-600'
                    : 'text-slate-600 hover:text-rose-600'
                }`}
              />
            </button>
          )}

          {/* Stock Badges (Top-Right) */}
          {isOutOfStock && (
            <div className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 z-10 rounded-md bg-rose-900/90 text-white font-semibold px-1.5 py-0.5 text-[9px] sm:px-2.5 sm:py-1 sm:text-[11px]">
              <span className="sm:hidden">আউট</span>
              <span className="hidden sm:inline">স্টক আউট</span>
            </div>
          )}
          {!isOutOfStock && isLowStock && (
            <div className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 z-10 rounded-md bg-amber-900/90 text-amber-100 font-semibold px-1.5 py-0.5 text-[8.5px] sm:px-2 sm:py-0.5 sm:text-[10px]">
              <span className="sm:hidden">স্টক {product.stockQuantity}</span>
              <span className="hidden sm:inline">সীমিত স্টক ({product.stockQuantity}টি)</span>
            </div>
          )}
        </div>
      )}

      {/* Card Content */}
      <div className="p-2 sm:p-3.5 gap-1.5 sm:gap-2.5 flex-1 flex flex-col justify-between min-w-0">
        <div className="min-w-0">
          {/* Metadata Line */}
          <div
            className={`${
              hideImage ? 'flex' : 'hidden sm:flex'
            } items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 mb-0.5`}
          >
            <span className="font-medium text-slate-600 truncate">
              {product.category}
            </span>
            <span className="font-mono text-[9.5px] sm:text-[10px] text-slate-400 shrink-0">
              স্টক: {product.stockQuantity}
            </span>
          </div>

          {/* Product Name */}
          <h3 className="text-[11px] leading-[1.3] sm:text-sm sm:leading-snug font-semibold text-slate-900 line-clamp-2 min-h-[2.2rem] sm:min-h-[2.5rem] min-w-0 break-words">
            <button
              type="button"
              onClick={() => onSelectDetails(product)}
              className="text-left hover:text-emerald-800 transition-colors w-full line-clamp-2"
              title={product.name}
            >
              {product.name}
            </button>
          </h3>
        </div>

        {/* Bottom Pricing + Marketing Tools + Order Actions */}
        <div className="space-y-1.5 sm:space-y-2 pt-1.5 border-t border-slate-100 min-w-0">
          {/* Pricing Row */}
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-0.5 sm:gap-1 min-w-0">
            <div className="min-w-0 flex items-baseline justify-between sm:block">
              <span className="hidden sm:block text-[10px] text-slate-500">
                রিসেলার প্রাইস
              </span>
              <span className="font-mono-price text-xs sm:text-base font-bold text-[#064E3B] sm:text-slate-900 truncate">
                ৳{product.resellerBasePriceBdt}
              </span>
              {product.suggestedCustomerPriceBdt > 0 && (
                <span className="sm:hidden font-mono-price text-[9.5px] font-medium text-slate-500 truncate">
                  খুচরা ৳{product.suggestedCustomerPriceBdt}
                </span>
              )}
            </div>
            <div className="hidden sm:block text-right shrink-0">
              <span className="block text-[10px] text-slate-500">খুচরা মূল্য</span>
              <span className="font-mono-price text-xs font-semibold text-emerald-800">
                {formatBdtPrice(product.suggestedCustomerPriceBdt)}
              </span>
            </div>
          </div>

          {/* Reseller Marketing Tools Bar (Download Images, Copy Title, Copy Description) */}
          <div className="bg-emerald-50/80 rounded-lg border border-emerald-100/80 flex items-center justify-between p-1 sm:p-1.5 gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={handleDownloadClick}
              title="প্রোডাক্টের ছবি ডাউনলোড করুন"
              aria-label="প্রোডাক্টের ছবি ডাউনলোড করুন"
              className="flex-1 py-1 px-1 sm:px-1.5 rounded hover:bg-white text-[9px] sm:text-[11px] font-medium text-emerald-900 flex items-center justify-center gap-0.5 sm:gap-1 transition-colors min-w-0"
            >
              <Download className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-700 shrink-0" />
              <span className="hidden sm:inline truncate">
                ছবি ({imagesCount})
              </span>
            </button>

            <span className="text-emerald-200 text-[9px]" aria-hidden="true">
              |
            </span>

            <button
              type="button"
              onClick={handleCopyTitle}
              title="পণ্যের টাইটেল কপি করুন"
              aria-label="পণ্যের টাইটেল কপি করুন"
              className="flex-1 py-1 px-1 sm:px-1.5 rounded hover:bg-white text-[9px] sm:text-[11px] font-medium text-emerald-900 flex items-center justify-center gap-0.5 sm:gap-1 transition-colors min-w-0"
            >
              {copiedTitle ? (
                <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-700 shrink-0" />
              )}
              <span className="hidden sm:inline truncate">টাইটেল</span>
            </button>

            <span className="text-emerald-200 text-[9px]" aria-hidden="true">
              |
            </span>

            <button
              type="button"
              onClick={handleCopyDesc}
              title="পণ্যের পূর্ণ বিবরণ কপি করুন"
              aria-label="পণ্যের পূর্ণ বিবরণ কপি করুন"
              className="flex-1 py-1 px-1 sm:px-1.5 rounded hover:bg-white text-[9px] sm:text-[11px] font-medium text-emerald-900 flex items-center justify-center gap-0.5 sm:gap-1 transition-colors min-w-0"
            >
              {copiedDesc ? (
                <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <FileText className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-700 shrink-0" />
              )}
              <span className="hidden sm:inline truncate">বিবরণ</span>
            </button>
          </div>

          {/* Primary Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => onSelectDetails(product)}
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold items-center justify-center gap-1 transition-colors whitespace-nowrap min-w-0"
            >
              <Eye className="w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="truncate">বিস্তারিত</span>
            </button>

            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                if (!isOutOfStock) onSelectOrder(product);
              }}
              className={`min-h-[32px] sm:min-h-[36px] py-1.5 px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap min-w-0 cursor-pointer ${
                isOutOfStock
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-[#064E3B] hover:bg-[#04281E] active:scale-[0.98] text-white shadow-2xs'
              }`}
            >
              {isOutOfStock ? (
                <>
                  <Ban className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="truncate">স্টক আউট</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="truncate">অর্ডার</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};

