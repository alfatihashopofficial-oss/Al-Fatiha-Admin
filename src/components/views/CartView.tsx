import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  FreeDeliveryEligibilityStatus,
  KnownRoutePath,
  OrderCartItem,
  OrderRecord,
  PendingOrderIntent,
  ProductItem,
  StoreSettingsConfig,
  UserDeliveryProfile,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  clearCart,
  getCartItems,
  removeFromCart,
  subscribeToCart,
  updateCartItemQuantity,
  updateCartItemVariant,
} from '../../services/cartService';
import { getResellerFreeDeliveryStatus } from '../../services/orderSystemService';
import { SmartImage } from '../common/SmartImage';
import { ResellerOrderingFlow } from '../orders/ResellerOrderingFlow';

interface CartViewProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  storeSettings: StoreSettingsConfig;
  products?: ProductItem[];
  orders?: OrderRecord[];
  onNavigate: (path: KnownRoutePath) => void;
  onRequireLogin: (intent: PendingOrderIntent) => void;
  onOrderCreated: (order: OrderRecord) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const CartView: React.FC<CartViewProps> = ({
  authSession,
  userProfile,
  storeSettings,
  products = [],
  orders = [],
  onNavigate,
  onRequireLogin,
  onOrderCreated,
  onShowToast,
}) => {
  const [cartItems, setCartItems] = useState<OrderCartItem[]>(() => getCartItems());
  const [selectedZone, setSelectedZone] = useState<'inside_dhaka' | 'outside_dhaka'>('inside_dhaka');
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const [eligibility, setEligibility] = useState<FreeDeliveryEligibilityStatus>({
    qualifyingDeliveredCount: 0,
    requiredOrdersCount: 3,
    isEligibleForFreeDelivery: false,
    remainingOrdersNeeded: 3,
    policyEnabled: true,
  });

  useEffect(() => {
    if (!showCheckoutModal) {
      document.body.style.overflow = '';
    }
  }, [showCheckoutModal]);

  useEffect(() => {
    const unsub = subscribeToCart((items) => {
      setCartItems(items);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let isMounted = true;
    if (authSession.uid) {
      getResellerFreeDeliveryStatus(authSession.uid, storeSettings)
        .then((res) => {
          if (isMounted) setEligibility(res);
        })
        .catch(() => {});
    }
    return () => {
      isMounted = false;
    };
  }, [authSession.uid, storeSettings]);

  const hasRealFirestoreProducts = useMemo(
    () => products.some((p) => !p.isSampleDemo),
    [products]
  );

  const summary = useMemo(() => {
    let totalItemsCount = 0;
    let totalQuantity = 0;
    let subtotalBdt = 0;
    let baseTotalBdt = 0;
    let unavailableItemsCount = 0;

    cartItems.forEach((item) => {
      const catalogMatch = products.find(
        (p) =>
          p.id === item.productId ||
          p.id === item.variantProductId ||
          p.id === item.parentProductId
      );
      const isItemUnavailable = Boolean(
        item.isOutOfStock ||
          (catalogMatch &&
            ((hasRealFirestoreProducts && catalogMatch.isSampleDemo) ||
              catalogMatch.stockStatus === 'out_of_stock' ||
              (typeof catalogMatch.stockQuantity === 'number' &&
                catalogMatch.stockQuantity < item.quantity)))
      );
      if (isItemUnavailable) {
        unavailableItemsCount++;
      }

      totalItemsCount++;
      totalQuantity += item.quantity;
      subtotalBdt += item.sellingPricePerUnitBdt * item.quantity;
      baseTotalBdt += item.basePricePerUnitBdt * item.quantity;
    });

    const totalProfitBdt = subtotalBdt - baseTotalBdt;
    const baseFee = selectedZone === 'inside_dhaka' ? 80 : 130;
    const deliveryFeeBdt = baseFee;
    const grandTotalBdt = subtotalBdt + deliveryFeeBdt;
    const isCodUnlocked = Boolean(eligibility.qualifyingDeliveredCount >= 3);

    return {
      totalItemsCount,
      totalQuantity,
      subtotalBdt,
      baseTotalBdt,
      totalProfitBdt,
      baseFee,
      deliveryFeeBdt,
      grandTotalBdt,
      isCodUnlocked,
      unavailableItemsCount,
    };
  }, [cartItems, selectedZone, eligibility, products, hasRealFirestoreProducts]);

  const handleCloseCartPage = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setShowCheckoutModal(false);
    document.body.style.overflow = '';
    onNavigate('/');
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs relative">
        <div>
          <div className="flex items-center gap-2 pr-10 sm:pr-0">
            <ShoppingBag className="w-6 h-6 text-[#064E3B]" />
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              অর্ডার লিস্ট ও কার্ট (Multi-Product Order Cart)
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            একাধিক পণ্য একসাথে যাচাই ও সংশোধন করে পরবর্তী ধাপে অর্ডার সম্পন্ন করুন।
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-4 py-2.5 rounded-xl border-2 border-[#064E3B] text-[#064E3B] hover:bg-emerald-50 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            আরও প্রোডাক্ট যোগ করুন
          </button>
          {cartItems.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDiscardConfirm(true)}
              className="px-3 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              সব মুছুন
            </button>
          )}
          <button
            type="button"
            onClick={handleCloseCartPage}
            aria-label="Close Order List"
            title="অর্ডার লিস্ট বন্ধ করুন (কার্ট সংরক্ষিত থাকবে)"
            className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-100 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-slate-700 flex items-center justify-center transition-colors cursor-pointer ml-auto sm:ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Separate Discard Confirmation Banner */}
      {showDiscardConfirm && cartItems.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-bold text-rose-900">
            আপনি কি নিশ্চিতভাবে অর্ডার লিস্টের সকল নির্বাচিত পণ্য মুছে ফেলতে চান?
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDiscardConfirm(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
            >
              না, সংরক্ষিত রাখুন
            </button>
            <button
              type="button"
              onClick={() => {
                clearCart();
                setShowDiscardConfirm(false);
                onShowToast?.('info', 'অর্ডার লিস্ট খালি করা হয়েছে।');
              }}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              হ্যাঁ, সব মুছুন
            </button>
          </div>
        </div>
      )}

      {/* Delivery Charge & Qualification Progress Banner (Never Free) */}
      <div
        className={`p-4 rounded-2xl border ${
          summary.isCodUnlocked
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        {summary.isCodUnlocked ? (
          <div className="flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-bold text-emerald-900 leading-relaxed">
                ৩টি সফল ডেলিভারি সম্পন্ন হয়েছে! এখন থেকে আপনি ক্যাশ অন ডেলিভারি (COD) সুবিধায় অর্ডার করতে পারবেন। প্রযোজ্য ডেলিভারি চার্জের দায়িত্ব আপনার থাকবে (নির্ধারিত মূল্যে অর্ডারে অগ্রিম ডেলিভারি চার্জ বাধ্যতামূলক; বেশি বিক্রয়মূল্যে অগ্রিম ঐচ্ছিক)।
              </p>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-900">
                <Truck className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  COD সুবিধা পেতে বাকি: {eligibility.remainingOrdersNeeded}টি ডেলিভারি
                </span>
              </div>
              <p className="text-xs text-amber-800">
                প্রথম ৩টি সফল ডেলিভারি সম্পন্ন হওয়ার পর ক্যাশ অন ডেলিভারি (COD) যোগ্যতা আনলক হবে। নির্ধারিত মূল্যে অর্ডারে ডেলিভারি চার্জ অগ্রিম পরিশোধ বাধ্যতামূলক, তবে বেশি বিক্রয়মূল্যে অগ্রিম ডেলিভারি চার্জ ঐচ্ছিক (ডেলিভারির পর লাভ থেকে সমন্বয়যোগ্য)। ডেলিভারি চার্জ কখনো ফ্রি হয় না।
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-amber-900">
                ঢাকার ভেতরে: ৳৮০
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-xs font-bold text-amber-900">
                ঢাকার বাইরে: ৳১৩০
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Stock Out Warning Banner when any cart item became Out of Stock */}
      {summary.unavailableItemsCount > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-black text-rose-900">
              ⚠️ আপনার কার্টে থাকা {summary.unavailableItemsCount}টি পণ্য বর্তমানে স্টক আউট বা অপর্যাপ্ত স্টকে রয়েছে!
            </p>
            <p className="text-xs text-rose-800">
              পণ্যটি কার্টে সংরক্ষিত রাখা হয়েছে। চেকআউট সম্পন্ন করতে অনুগ্রহ করে স্টক আউট পণ্যটি কার্ট থেকে সরান অথবা স্টকে ফেরার অপেক্ষা করুন।
            </p>
          </div>
        </div>
      )}

      {cartItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">আপনার অর্ডার লিস্ট বর্তমানে খালি</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              ক্যাটালগ থেকে আপনার পছন্দের পণ্য নির্বাচন করে &quot;অর্ডার লিস্টে যুক্ত করুন&quot; বাটনে ক্লিক করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-6 py-3 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            আরও প্রোডাক্ট যোগ করুন
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Cart Items */}
          <div className="lg:col-span-2 space-y-3">
            {cartItems.map((item, idx) => {
              const catalogMatch = products.find(
                (p) =>
                  p.id === item.productId ||
                  p.id === item.variantProductId ||
                  p.id === item.parentProductId
              );
              const isItemOutOfStock = Boolean(
                item.isOutOfStock ||
                  (catalogMatch &&
                    ((hasRealFirestoreProducts && catalogMatch.isSampleDemo) ||
                      catalogMatch.stockStatus === 'out_of_stock' ||
                      (typeof catalogMatch.stockQuantity === 'number' &&
                        catalogMatch.stockQuantity <= 0)))
              );
              const isExceedingStock = Boolean(
                !isItemOutOfStock &&
                  catalogMatch &&
                  typeof catalogMatch.stockQuantity === 'number' &&
                  catalogMatch.stockQuantity > 0 &&
                  item.quantity > catalogMatch.stockQuantity
              );

              const sizeOptions = Array.from(
                new Set([
                  item.selectedSize,
                  ...(catalogMatch?.availableSizes || ['Standard', 'M', 'L', 'XL', 'XXL']),
                ])
              ).filter(Boolean);
              const colorOptions = Array.from(
                new Set([
                  item.selectedColor,
                  ...(catalogMatch?.availableColors || ['Default']),
                ])
              ).filter(Boolean);

              return (
              <div
                key={`${item.productId}-${item.selectedColor}-${item.selectedSize}-${idx}`}
                className={`p-4 bg-white rounded-2xl border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  isItemOutOfStock || isExceedingStock
                    ? 'border-rose-300 bg-rose-50/30'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0 relative">
                    <SmartImage
                      src={item.colorImage || item.productImageUrl || item.mainImage}
                      alt={`${item.productName} - ${item.selectedColor}`}
                      className="w-full h-full object-cover"
                    />
                    {isItemOutOfStock && (
                      <span className="absolute inset-x-0 bottom-0 bg-rose-600/95 text-white text-[9px] font-extrabold text-center py-0.5">
                        স্টক আউট
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900">{item.productName}</h3>
                      {isItemOutOfStock && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-extrabold">
                          স্টক আউট — বর্তমানে অর্ডার করা যাবে না
                        </span>
                      )}
                      {isExceedingStock && catalogMatch && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                          সর্বোচ্চ স্টক উপলব্ধ: {catalogMatch.stockQuantity} পিস
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-mono bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                        SKU: {item.productSku}
                      </span>
                      <span className="font-mono bg-slate-100 px-2 py-0.5 rounded text-[10px] text-slate-500">
                        ID: {item.productId}
                      </span>
                      <label className="inline-flex items-center gap-1">
                        <span>সাইজ:</span>
                        <select
                          value={item.selectedSize}
                          onChange={(e) =>
                            updateCartItemVariant(
                              idx,
                              { selectedSize: e.target.value },
                              catalogMatch
                            )
                          }
                          className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 font-bold text-slate-900 text-xs"
                        >
                          {sizeOptions.map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <span>রঙ:</span>
                        <select
                          value={item.selectedColor}
                          onChange={(e) =>
                            updateCartItemVariant(
                              idx,
                              { selectedColor: e.target.value },
                              catalogMatch
                            )
                          }
                          className="px-2 py-0.5 rounded border border-slate-300 bg-slate-50 font-bold text-slate-900 text-xs"
                        >
                          {colorOptions.map((clr) => (
                            <option key={clr} value={clr}>
                              {clr}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-slate-500">
                        মূল্য: <b>৳{item.basePricePerUnitBdt}</b>
                      </span>
                      <span className="text-slate-300">|</span>
                      <label className="text-xs text-slate-700 font-semibold flex items-center gap-1">
                        বিক্রয়মূল্য (৳):
                        <input
                          type="number"
                          min={item.basePricePerUnitBdt}
                          value={item.sellingPricePerUnitBdt}
                          onChange={(e) => {
                            const val = Math.max(
                              item.basePricePerUnitBdt,
                              Number(e.target.value) || item.basePricePerUnitBdt
                            );
                            updateCartItemVariant(
                              idx,
                              { sellingPricePerUnitBdt: val },
                              catalogMatch
                            );
                          }}
                          className="w-20 px-2 py-1 rounded border border-slate-300 font-mono font-bold text-xs text-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-3 sm:pt-0">
                  {/* Quantity Stepper */}
                  <div className="flex items-center border border-slate-200 rounded-xl bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => updateCartItemQuantity(idx, item.quantity - 1)}
                      disabled={item.quantity <= 1}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-9 text-center font-mono font-bold text-xs text-slate-900">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartItemQuantity(idx, item.quantity + 1)}
                      className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Subtotal & Profit */}
                  <div className="text-right min-w-[95px]">
                    <span className="text-[11px] text-slate-400 block">সাবটোটাল</span>
                    <span className="text-sm font-black text-slate-900 font-mono-price">
                      {formatBdtPrice(item.itemTotalBdt)}
                    </span>
                    <span className="text-[11px] text-emerald-700 font-bold block">
                      লাভ: +৳{(item.sellingPricePerUnitBdt - item.basePricePerUnitBdt) * item.quantity}
                    </span>
                  </div>

                  {/* Remove Item Button */}
                  <button
                    type="button"
                    onClick={() => removeFromCart(idx)}
                    className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    title="পণ্যটি সরান"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          {/* Right Column: Order Summary */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 sticky top-20">
            <h2 className="text-base font-bold text-slate-900 border-b border-slate-200 pb-3">
              অর্ডার সামারি (Order Summary)
            </h2>

            {/* Delivery Zone Preview Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                ডেলিভারি এরিয়া নির্বাচন:
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedZone('inside_dhaka')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    selectedZone === 'inside_dhaka'
                      ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  ঢাকার ভেতরে (৳৮০)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedZone('outside_dhaka')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    selectedZone === 'outside_dhaka'
                      ? 'border-[#064E3B] bg-emerald-50 text-[#064E3B]'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  ঢাকার বাইরে (৳১৩০)
                </button>
              </div>
            </div>

            <div className="space-y-2.5 text-xs pt-2">
              <div className="flex justify-between text-slate-600">
                <span>মোট পণ্য আইটেম:</span>
                <b className="text-slate-900">{summary.totalItemsCount}টি পণ্য</b>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>মোট পরিমাণ (Quantity):</span>
                <b className="text-slate-900">{summary.totalQuantity} পিস</b>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>পণ্যের সাবটোটাল:</span>
                <b className="text-slate-900 font-mono-price">
                  {formatBdtPrice(summary.subtotalBdt)}
                </b>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>ডেলিভারি চার্জ:</span>
                <b className="text-slate-900">৳{summary.deliveryFeeBdt}</b>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-between items-center text-sm">
                <span className="font-bold text-slate-900">সর্বমোট বিল (Grand Total):</span>
                <span className="text-lg font-black text-orange-600 font-mono-price">
                  {formatBdtPrice(summary.grandTotalBdt)}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex justify-between items-center text-xs font-bold text-emerald-900">
                <span>আপনার মোট সম্ভাব্য লাভ:</span>
                <span className="text-sm font-black text-emerald-700">
                  +{formatBdtPrice(summary.totalProfitBdt)}
                </span>
              </div>
            </div>

            {/* Bottom Two Buttons */}
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={summary.unavailableItemsCount > 0}
                onClick={() => {
                  if (summary.unavailableItemsCount > 0) {
                    onShowToast?.(
                      'error',
                      'কার্টে স্টক আউট বা অপর্যাপ্ত স্টকের পণ্য রয়েছে। চেকআউট করতে অনুগ্রহ করে সেটি সরান।'
                    );
                    return;
                  }
                  setShowCheckoutModal(true);
                }}
                className="w-full py-3.5 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>পরবর্তী ধাপে যান</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="w-full py-3 px-4 rounded-xl border-2 border-[#064E3B] bg-white hover:bg-emerald-50 text-[#064E3B] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>আরও প্রোডাক্ট যোগ করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Modal Flow starting at Step 3 (Terms -> Courier Report -> Delivery -> Confirm) */}
      {showCheckoutModal && (
        <ResellerOrderingFlow
          orderIntent={null}
          authSession={authSession}
          userProfile={userProfile}
          storeSettings={storeSettings}
          products={products}
          orders={orders}
          initialStep={3}
          onClose={() => setShowCheckoutModal(false)}
          onRequireLogin={onRequireLogin}
          onOrderCreated={(order) => {
            onOrderCreated(order);
          }}
          onNavigate={onNavigate}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
