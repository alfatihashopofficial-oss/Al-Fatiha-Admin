import React, { useState } from 'react';
import { Download, CheckCircle2, Loader2, X, Image as ImageIcon } from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { downloadSingleImage, downloadAllProductImages, sanitizeFilename } from '../../services/marketingTools';
import { SmartImage } from '../common/SmartImage';

interface ImageDownloadModalProps {
  product: ProductItem | null;
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const ImageDownloadModal: React.FC<ImageDownloadModalProps> = ({
  product,
  isOpen,
  onClose,
  onShowToast,
}) => {
  const [downloadingIdx, setDownloadingIdx] = useState<number | null>(null);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [progressText, setProgressText] = useState('');

  if (!isOpen || !product) return null;

  const images = [
    product.mainImage || product.imageUrl,
    ...(product.additionalImages || []),
  ].filter(Boolean);
  const uniqueImages = Array.from(new Set(images));

  const handleDownloadSingle = async (url: string, index: number) => {
    setDownloadingIdx(index);
    const filename = `${sanitizeFilename(product.sku || 'product')}_image_${index + 1}.jpg`;
    const res = await downloadSingleImage(url, filename);
    setDownloadingIdx(null);

    if (res.success) {
      onShowToast('success', `ছবি #${index + 1} সফলভাবে ডাউনলোড হয়েছে!`);
    } else {
      onShowToast('error', res.error || 'ছবি ডাউনলোড ব্যর্থ হয়েছে।');
    }
  };

  const handleDownloadAll = async () => {
    if (isDownloadingAll) return;
    setIsDownloadingAll(true);
    setProgressText(`১/${uniqueImages.length} ডাউনলোড হচ্ছে...`);

    const result = await downloadAllProductImages(product, (current, total) => {
      setProgressText(`${current}/${total} ডাউনলোড হচ্ছে...`);
    });

    setIsDownloadingAll(false);
    setProgressText('');

    if (result.successfulCount > 0) {
      onShowToast(
        'success',
        `মোট ${result.successfulCount}টি ছবি সফলভাবে ডাউনলোড হয়েছে!`
      );
      onClose();
    } else {
      onShowToast('error', 'ছবিগুলো ডাউনলোড করা সম্ভব হয়নি।');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-emerald-50 border-b border-emerald-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#064E3B] text-white flex items-center justify-center">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                প্রোডাক্ট ছবি ডাউনলোড (Download Images)
              </h3>
              <p className="text-[11px] text-slate-500">
                {product.name} (মোট {uniqueImages.length}টি ছবি)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <span>
              ফেসবুক ও হোয়াটসঅ্যাপে মার্কেটিং করতে আসল হাই-রেজ্যুলেশন ছবি ডাউনলোড করুন।
            </span>
          </div>

          {/* Download All Button */}
          <button
            type="button"
            disabled={isDownloadingAll}
            onClick={handleDownloadAll}
            className="w-full py-2.5 px-4 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:bg-slate-300 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-all"
          >
            {isDownloadingAll ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{progressText || 'ডাউনলোড হচ্ছে...'}</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>সবগুলো ছবি একসাথে ডাউনলোড করুন ({uniqueImages.length}টি)</span>
              </>
            )}
          </button>

          {/* Individual Images Grid */}
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              আলাদাভাবে ডাউনলোড করুন:
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {uniqueImages.map((imgUrl, idx) => {
                const isThisDownloading = downloadingIdx === idx;
                return (
                  <div
                    key={idx}
                    className="group border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 relative">
                      <SmartImage
                        src={imgUrl}
                        alt={`Image ${idx + 1}`}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        containerClassName="w-full h-full"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-semibold">
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="p-2">
                      <button
                        type="button"
                        disabled={isThisDownloading || isDownloadingAll}
                        onClick={() => handleDownloadSingle(imgUrl, idx)}
                        className="w-full py-1.5 px-2 rounded-lg border border-slate-200 hover:border-emerald-600 bg-white hover:bg-emerald-50 text-[11px] font-semibold text-slate-700 hover:text-emerald-900 flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                      >
                        {isThisDownloading ? (
                          <Loader2 className="w-3 h-3 animate-spin text-emerald-700" />
                        ) : (
                          <Download className="w-3 h-3 text-emerald-700" />
                        )}
                        <span>ডাউনলোড</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            বন্ধ করুন (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
