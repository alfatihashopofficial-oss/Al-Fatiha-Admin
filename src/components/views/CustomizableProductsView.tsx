import React, { useState, useRef, useMemo } from 'react';
import {
  Palette,
  Upload,
  CheckCircle,
  AlertTriangle,
  CreditCard,
  Heart,
  ShoppingBag,
  Type,
  Image as ImageIcon,
  Sparkles,
  Info,
  ShieldAlert,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface CustomizableProductsViewProps {
  products: ProductItem[];
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onStartCustomOrder: (customOrderPayload: {
    product: ProductItem;
    customText: string;
    customDesignDataUrl?: string;
    totalAmountBdt: number;
    advanceRequiredBdt: number;
  }) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function CustomizableProductsView({
  products,
  favoriteProductIds = [],
  onToggleFavorite,
  onStartCustomOrder,
  onShowToast,
}: CustomizableProductsViewProps) {
  // Use published products
  const availableProducts = useMemo(() => {
    return products.filter((p) => p.publicationStatus === 'published');
  }, [products]);

  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(() => {
    return availableProducts.length > 0 ? availableProducts[0] : null;
  });

  const [customText, setCustomText] = useState('');
  const [textColor, setTextColor] = useState('#ffffff');
  const [designDataUrl, setDesignDataUrl] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState('L');
  const [quantity, setQuantity] = useState(1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pricing calculation
  const baseCost = selectedProduct ? selectedProduct.resellerBasePriceBdt : 0;
  const customizationFeePerUnit = 150; // Custom printing & branding fee
  const sellingPricePerUnit = (selectedProduct ? selectedProduct.suggestedCustomerPriceBdt : 0) + customizationFeePerUnit;
  const subtotalBdt = sellingPricePerUnit * quantity;
  const deliveryFeeBdt = 70; // Standard inside Dhaka estimate
  const finalPayableTotalBdt = subtotalBdt + deliveryFeeBdt;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onShowToast('error', 'শুধুমাত্র ইমেজ ফরম্যাট (PNG/JPG/SVG) আপলোড করুন।');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      onShowToast('error', 'ডিজাইন ফাইলের সাইজ সর্বোচ্চ 5MB হতে পারে।');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      setDesignDataUrl(event.target?.result as string);
      onShowToast('success', 'কাস্টম ডিজাইন ইমেজ সফলভাবে যুক্ত হয়েছে!');
    };
    reader.readAsDataURL(file);
  };

  const handleProceedToOrder = () => {
    if (!selectedProduct) {
      onShowToast('error', 'অনুগ্রহ করে প্রথমে একটি পণ্য নির্বাচন করুন।');
      return;
    }

    if (!customText.trim() && !designDataUrl) {
      onShowToast('error', 'কাস্টম নাম/টেক্সট অথবা ডিজাইন ফাইল আপলোড করা আবশ্যক।');
      return;
    }

    onStartCustomOrder({
      product: selectedProduct,
      customText: customText.trim(),
      customDesignDataUrl: designDataUrl || undefined,
      totalAmountBdt: finalPayableTotalBdt,
      advanceRequiredBdt: finalPayableTotalBdt, // 100% advance mandatory
    });
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Header Banner */}
      <div className="mb-6 bg-gradient-to-r from-purple-700 via-indigo-700 to-emerald-700 rounded-2xl p-5 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
            <Palette className="w-7 h-7 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              কাস্টমাইজ পিন ও প্রিন্টিং প্রোডাক্ট হাব
            </h1>
            <p className="text-xs sm:text-sm text-purple-100 mt-1 max-w-2xl leading-relaxed">
              পছন্দের পণ্যে গ্রাহকের নাম, ব্র্যান্ড লোগো বা নিজস্ব ডিজাইন কাস্টমাইজ করে প্রিন্ট করার বিশেষ প্ল্যাটফর্ম।
            </p>
          </div>
        </div>

        {/* Mandatory 100% Advance Notice */}
        <div className="mt-4 p-3.5 bg-amber-500/20 border border-amber-300/40 rounded-xl flex items-start gap-2.5 text-xs text-amber-100">
          <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-amber-200 block text-sm">
              জরুরি নীতিমালা: ১০০% ফুল অ্যাডভান্স পেমেন্ট বাধ্যতামূলক
            </span>
            <p className="mt-0.5 leading-relaxed">
              যেহেতু এটি গ্রাহকের নিজস্ব নাম ও ডিজাইনে কাস্টমাইজডভাবে তৈরি হয়, তাই কোনো অবস্থাতেই ক্যাশ অন ডেলিভারি (COD) প্রযোজ্য নয়। সম্পূর্ণ মূল্য অগ্রিম পরিশোধ ও ভেরিফিকেশনের পরই পণ্যটি কারখানায় উৎপাদনে যাবে।
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Customization Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Select Product */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 text-xs flex items-center justify-center font-bold">1</span>
              কাস্টমাইজেশনের জন্য পণ্য নির্বাচন করুন
            </h2>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {availableProducts.slice(0, 8).map((prod) => {
                const isSelected = selectedProduct?.id === prod.id;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => setSelectedProduct(prod)}
                    className={`relative p-2 rounded-xl border text-center transition-all ${
                      isSelected
                        ? 'border-purple-600 bg-purple-50/50 dark:bg-purple-950/40 shadow-xs ring-2 ring-purple-500/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <img
                      src={prod.mainImage}
                      alt={prod.name}
                      className="w-full aspect-square object-cover rounded-lg mb-1"
                    />
                    <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200 line-clamp-1 block">
                      {prod.name}
                    </span>
                    <span className="text-[10px] font-mono text-purple-600 dark:text-purple-400 font-bold block">
                      ৳{prod.suggestedCustomerPriceBdt}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Custom Text Input */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 text-xs flex items-center justify-center font-bold">2</span>
              কাস্টম নাম বা টেক্সট লিখুন (Custom Printing Text)
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                প্রিন্ট করার নাম বা লেখা:
              </label>
              <input
                type="text"
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
                maxLength={40}
                placeholder="যেমন: Hasibul Islam / Al Fatiha / নিজের নাম"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-purple-500 shadow-xs"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">
                সর্বোচ্চ ৪০ অক্ষর (বাংলা বা ইংরেজি)
              </span>
            </div>

            {/* Text Color Picker */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                লেখার কালার নির্বাচন:
              </label>
              <div className="flex items-center gap-2">
                {[
                  { name: 'সাদা', color: '#ffffff' },
                  { name: 'কালো', color: '#0f172a' },
                  { name: 'গোল্ডেন', color: '#eab308' },
                  { name: 'লাল', color: '#ef4444' },
                  { name: 'নীল', color: '#3b82f6' },
                  { name: 'সবুজ', color: '#10b981' },
                ].map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    onClick={() => setTextColor(c.color)}
                    style={{ backgroundColor: c.color }}
                    className={`w-7 h-7 rounded-full border-2 transition-transform ${
                      textColor === c.color ? 'scale-115 border-purple-600 shadow-sm' : 'border-slate-300'
                    }`}
                    title={c.name}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* 3. Custom Logo / Artwork Upload */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 text-xs flex items-center justify-center font-bold">3</span>
              কাস্টম লোগো বা ডিজাইন আপলোড (ঐচ্ছিক)
            </h2>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleFileUpload}
              className="hidden"
              id="custom-design-upload"
            />

            {!designDataUrl ? (
              <label
                htmlFor="custom-design-upload"
                className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-purple-500 rounded-xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors group bg-slate-50/50 dark:bg-slate-800/40"
              >
                <div className="w-10 h-10 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-600 flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  ডিজাইন ফাইল নির্বাচন করুন
                </span>
                <span className="text-[10px] text-slate-400 mt-0.5">
                  PNG বা স্বচ্ছ ব্যাকগ্রাউন্ড লোগো উপযুক্ত (সর্বোচ্চ 5MB)
                </span>
              </label>
            ) : (
              <div className="flex items-center justify-between p-3 bg-purple-50/60 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 rounded-xl">
                <div className="flex items-center gap-3">
                  <img
                    src={designDataUrl}
                    alt="Custom design"
                    className="w-14 h-14 rounded-lg object-contain bg-white p-1 border border-purple-200"
                  />
                  <div>
                    <span className="text-xs font-bold text-purple-950 dark:text-purple-200 block">
                      ডিজাইন সংযুক্ত হয়েছে
                    </span>
                    <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5">
                      <CheckCircle className="w-3 h-3" />
                      লাইভ মকআপে প্রদর্শিত হচ্ছে
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDesignDataUrl(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="text-xs text-rose-600 hover:text-rose-700 font-bold px-3 py-1.5 rounded-lg hover:bg-rose-50"
                >
                  মুছুন
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Mockup & Financial Summary (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Live Mockup Canvas Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-purple-600" />
                লাইভ কাস্টমাইজেশন প্রিভিউ (Mockup)
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                রিয়েলটাইম রেন্ডার
              </span>
            </div>

            {/* Visual Canvas Overlay */}
            <div className="relative aspect-square bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center border border-slate-200 dark:border-slate-800">
              {selectedProduct ? (
                <>
                  <img
                    src={selectedProduct.mainImage}
                    alt={selectedProduct.name}
                    className="w-full h-full object-contain"
                  />

                  {/* Overlaid Custom Text & Design */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none p-6 text-center">
                    {designDataUrl && (
                      <img
                        src={designDataUrl}
                        alt="Overlaid design"
                        className="w-16 h-16 sm:w-20 sm:h-20 object-contain drop-shadow-md mb-2"
                      />
                    )}
                    {customText && (
                      <span
                        style={{ color: textColor }}
                        className="text-xs sm:text-sm font-black px-2.5 py-1 rounded bg-black/40 backdrop-blur-xs shadow-md tracking-wider uppercase"
                      >
                        {customText}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <span className="text-xs text-slate-400">একটি পণ্য নির্বাচন করুন</span>
              )}
            </div>

            {/* Selected Product Specs */}
            {selectedProduct && (
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="min-w-0">
                  <span className="font-bold text-slate-900 dark:text-white block truncate">
                    {selectedProduct.name}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">
                    SKU: {selectedProduct.sku}
                  </span>
                </div>
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(selectedProduct)}
                    aria-label={
                      favoriteProductIds.includes(selectedProduct.id)
                        ? 'Remove from favorites'
                        : 'Add to favorites'
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                      favoriteProductIds.includes(selectedProduct.id)
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        favoriteProductIds.includes(selectedProduct.id)
                          ? 'text-rose-600 fill-rose-600'
                          : 'text-slate-500'
                      }`}
                    />
                    <span>ফেভারিট</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Pricing & Advance Payment Checkout Card */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-purple-200 dark:border-purple-900/60 shadow-xs space-y-4">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              খরচ ও পেমেন্ট বিবরণী
            </h3>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>পণ্যের মূল্য:</span>
                <span className="font-mono">{formatBdtPrice(selectedProduct?.suggestedCustomerPriceBdt || 0)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>কাস্টম প্রিন্টিং ও ফিনিশিং ফি:</span>
                <span className="font-mono">{formatBdtPrice(customizationFeePerUnit)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>ডেলিভারি চার্জ (ঢাকা ভিতরে):</span>
                <span className="font-mono">{formatBdtPrice(deliveryFeeBdt)}</span>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between font-bold text-sm text-slate-900 dark:text-white">
                <span>সর্বমোট প্রদেয় বিল:</span>
                <span className="text-purple-600 dark:text-purple-400 font-mono">
                  {formatBdtPrice(finalPayableTotalBdt)}
                </span>
              </div>
            </div>

            {/* Advance payment badge */}
            <div className="p-3 bg-purple-50 dark:bg-purple-950/40 rounded-xl border border-purple-200 dark:border-purple-800 text-[11px] text-purple-900 dark:text-purple-200 leading-snug">
              <span className="font-bold block mb-0.5">🔒 ১০০% অগ্রিম পরিশোধ শর্ত:</span>
              অর্ডার চূড়ান্ত হওয়ার জন্য পুরো <strong>{formatBdtPrice(finalPayableTotalBdt)}</strong> বিকাশ, নগদ বা ব্যাংক মাধ্যমে অগ্রিম পরিশোধ করতে হবে। পেমেন্ট যাচাই ছাড়া প্রোডাকশন শুরু হবে না।
            </div>

            {/* Action button */}
            <button
              type="button"
              onClick={handleProceedToOrder}
              className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2"
            >
              <CreditCard className="w-4 h-4" />
              কাস্টম অর্ডার প্লেস ও অগ্রিম পরিশোধ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
