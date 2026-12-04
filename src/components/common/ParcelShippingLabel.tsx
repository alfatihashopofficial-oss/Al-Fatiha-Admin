import React, { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Package,
  Printer,
  Share2,
  Truck,
} from 'lucide-react';
import { OrderRecord, SiteContentRecord } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import { resolveOrderItemProductImage, formatSelectedVariant } from '../../utils/orderImageResolver';

interface ParcelShippingLabelProps {
  order: OrderRecord;
  siteContent?: SiteContentRecord;
  mode?: 'shipping_label' | 'full_invoice';
  resellerShopName?: string;
  storeName?: string;
  resellerPhone?: string;
}

export const ParcelShippingLabel: React.FC<ParcelShippingLabelProps> = ({
  order,
  siteContent,
  mode = 'shipping_label',
  resellerShopName,
  storeName,
  resellerPhone,
}) => {
  const [copied, setCopied] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(false);
  const printContainerRef = useRef<HTMLDivElement>(null);

  const brandName = siteContent?.siteName || 'Al Fatiha Dropshipping Platform';
  const brandLogoUrl = siteContent?.siteLogoUrl || '/assets/brand-logo.jpg';
  const brandPhone = siteContent?.contactPhone || '01324-XXXXXX';
  const senderShop =
    resellerShopName ||
    storeName ||
    order.resellerName ||
    order.ownerName ||
    'Al Fatiha Partner Shop';

  const orderItems = (
    Array.isArray(order.cartItems) && order.cartItems.length > 0
      ? order.cartItems
      : [
          {
            productId: order.productId,
            productName: order.productNameSnapshot,
            productSku: order.productSkuSnapshot,
            mainImage: order.mainImageSnapshot || '',
            selectedColor: order.selectedColor,
            selectedSize: order.selectedSize,
            selectedVariant: order.selectedVariant,
            quantity: order.quantity,
            basePricePerUnitBdt: order.basePricePerUnitBdt,
            sellingPricePerUnitBdt: order.sellingPricePerUnitBdt,
            itemTotalBdt: order.quantitySubtotalBdt,
          },
        ]
  ).filter(Boolean);


  const advancePaid =
    order.advancePaidAmountBdt ??
    (order.paymentStatus === 'paid'
      ? order.customerPayableTotalBdt
      : order.deliveryChargePaymentStatus === 'verified'
        ? order.deliveryChargeBdt
        : 0);

  const dueCodAmount =
    order.dueAmountOnDeliveryBdt ??
    Math.max(0, order.customerPayableTotalBdt - advancePaid);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = () => {
    // Uses the browser native Print to PDF
    window.print();
  };

  const handleShare = async () => {
    const shareText = `Al Fatiha Dropshipping Platform - Order #${order.orderId}\nগ্রাহক: ${order.customerFullName}\nমোবাইল: ${order.customerMobile}\nঠিকানা: ${order.deliveryAddress}, ${order.district}\nCOD প্রদেয়: ৳${dueCodAmount}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Order #${order.orderId} Invoice`,
          text: shareText,
          url: window.location.href,
        });
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 2500);
      } catch {
        // User dismissed share
      }
    } else {
      // Fallback copy to clipboard
      try {
        await navigator.clipboard.writeText(shareText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        // Ignore clipboard failure
      }
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Action Toolbar (Hidden in Print) */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-100 rounded-xl border border-slate-200 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <Truck className="w-4 h-4 text-emerald-800" />
          <span>পার্সেল শিপিং লেবেল ও চালান (Shipping Label & Invoice)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF ডাউনলোড</span>
          </button>
          <button
            type="button"
            onClick={handleShare}
            className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
          >
            {shareSuccess ? (
              <Check className="w-3.5 h-3.5" />
            ) : copied ? (
              <Copy className="w-3.5 h-3.5" />
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'কপি হয়েছে' : shareSuccess ? 'শেয়ার হয়েছে' : 'শেয়ার করুন'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট করুন</span>
          </button>
        </div>
      </div>

      {/* Printable Parcel Shipping Label / Invoice Body */}
      <div
        ref={printContainerRef}
        id={`shipping-label-${order.orderId}`}
        className="bg-white border-2 border-slate-900 rounded-xl p-4 sm:p-5 text-slate-900 font-sans shadow-sm text-xs space-y-4 print:border-2 print:border-black print:p-4 print:shadow-none print:m-0"
      >
        {/* Header: Brand Logo & Sender Info */}
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {brandLogoUrl ? (
                <img
                  src={brandLogoUrl}
                  alt={brandName}
                  className="w-10 h-10 object-contain rounded"
                />
              ) : (
                <div className="w-9 h-9 rounded bg-[#04281E] text-amber-300 font-bold flex items-center justify-center text-base">
                  AF
                </div>
              )}
              <div>
                <h2 className="text-base font-black tracking-tight text-slate-900 leading-tight">
                  {brandName}
                </h2>
                <p className="text-[10px] text-slate-600 font-medium">
                  Official E-Commerce & Dropshipping Partner
                </p>
              </div>
            </div>
            <div className="text-[11px] text-slate-700 pt-1">
              <span className="font-semibold">রিসেলার শপ:</span>{' '}
              <strong className="text-slate-900">{senderShop}</strong>
              {resellerPhone && <span> · 📞 {resellerPhone}</span>}
            </div>
          </div>

          <div className="text-right space-y-1">
            <div className="inline-block border-2 border-slate-900 px-2.5 py-1 rounded bg-slate-50 font-mono font-black text-xs sm:text-sm">
              #{order.orderId}
            </div>
            <div className="text-[10px] text-slate-500 font-mono">
              তারিখ: {new Date(order.createdAt).toLocaleDateString('en-GB')}
            </div>
            {order.courierName && (
              <div className="text-[11px] font-bold text-emerald-800">
                কুরিয়ার: {order.courierName}
              </div>
            )}
            {order.trackingNumber && (
              <div className="text-[10px] font-mono text-slate-700">
                ট্র্যাকিং: <b>{order.trackingNumber}</b>
              </div>
            )}
          </div>
        </div>

        {/* Recipient & COD Highlight Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-b-2 border-slate-900 pb-3">
          <div className="sm:col-span-2 space-y-1">
            <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
              প্রাপক / Customer Delivery Details
            </span>
            <div className="text-sm font-black text-slate-900">
              {order.customerFullName}
            </div>
            <div className="font-mono text-sm font-black text-slate-900">
              📞 {order.customerMobile}
            </div>
            <div className="text-xs text-slate-800 leading-snug pt-0.5">
              <b>ঠিকানা:</b> {order.deliveryAddress}
            </div>
            <div className="text-[11px] text-slate-700">
              {order.villageArea && <span>গ্রাম/এলাকা: <b>{order.villageArea}</b> · </span>}
              <span>থানা/উপজেলা: <b>{order.customerThana || order.area || 'N/A'}</b> · </span>
              <span>জেলা: <b>{order.district}</b></span>
            </div>
          </div>

          <div className="border-2 border-dashed border-slate-900 rounded-lg p-2.5 bg-slate-50 flex flex-col justify-center items-center text-center space-y-1">
            <span className="text-[10px] font-bold text-slate-600 uppercase">
              ডেলিভারিতে প্রদেয় (COD)
            </span>
            <span className="text-xl sm:text-2xl font-black font-mono text-[#064E3B]">
              {formatBdtPrice(dueCodAmount)}
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              {dueCodAmount === 0 ? '✓ সম্পূর্ণ পরিশোধিত' : 'ক্যাশ অন ডেলিভারি কালেকশন'}
            </span>
          </div>
        </div>

        {/* Product Items Table with Real Thumbnail Image */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
            অর্ডারের পণ্যসমূহ (Ordered Items)
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-300 text-[10px] text-slate-500 uppercase">
                <th className="py-1.5 px-2">পণ্য</th>
                <th className="py-1.5 px-2">SKU & ভ্যারিয়েন্ট</th>
                <th className="py-1.5 px-2 text-center">পরিমাণ</th>
                <th className="py-1.5 px-2 text-right">মূল্য</th>
                <th className="py-1.5 px-2 text-right">মোট</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {orderItems.map((item, idx) => {
                const resolved = resolveOrderItemProductImage({ item, order });
                const variantText = formatSelectedVariant(item);
                const unitAdminPrice =
                  item.unitAdminPriceBdt ??
                  item.basePricePerUnitBdt ??
                  item.resellerPrice ??
                  order.basePricePerUnitBdt;
                const unitPrice =
                  item.sellingPricePerUnitBdt ||
                  item.sellingPrice ||
                  item.unitPrice ||
                  order.sellingPricePerUnitBdt;
                const lineTotal =
                  item.lineTotalBdt || item.itemTotalBdt || unitPrice * item.quantity;

                return (
                  <tr key={`${item.productId}-${idx}`} className="align-middle">
                    <td className="py-2 px-2 flex items-center gap-2">
                      <div className="w-10 h-10 rounded border border-slate-200 overflow-hidden bg-slate-50 shrink-0">
                        {resolved.source !== 'unavailable' ? (
                          <img
                            src={resolved.url}
                            alt={`${item.productName} - ${item.selectedColor || ''}`}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              // Fallback on image error
                              (e.target as HTMLElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
                            <Package className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 leading-tight">
                          {item.productName}
                        </div>
                        {item.selectedColor && (
                          <div className="text-[10px] font-semibold text-emerald-800">
                            রঙ: {item.selectedColor} · সাইজ: {item.selectedSize || 'Standard'}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-700">
                      <div>{item.productSku || order.productSkuSnapshot}</div>
                      <div className="text-[10px] text-slate-500">
                        {variantText}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-center font-bold font-mono">
                      {item.quantity}টি
                    </td>
                    <td className="py-2 px-2 text-right font-mono">
                      <div>{formatBdtPrice(unitPrice)}</div>
                      {unitAdminPrice > 0 && (
                        <div className="text-[9.5px] text-slate-400">
                          বেস: {formatBdtPrice(unitAdminPrice)}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-bold">
                      {formatBdtPrice(lineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pricing Summary */}
        <div className="border-t-2 border-slate-900 pt-2 flex justify-end">
          <div className="w-full sm:w-64 space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>পণ্য সাবটোটাল:</span>
              <span className="font-mono">{formatBdtPrice(order.quantitySubtotalBdt)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>
                ডেলিভারি চার্জ (
                {order.deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে'}
                ):
              </span>
              <span className="font-mono">
                {order.freeDeliveryApplied ? '৳০ (ফ্রি)' : formatBdtPrice(order.deliveryChargeBdt)}
              </span>
            </div>
            <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-200">
              <span>সর্বমোট অর্ডার মূল্য:</span>
              <span className="font-mono">{formatBdtPrice(order.customerPayableTotalBdt)}</span>
            </div>
            <div className="flex justify-between text-emerald-800 font-semibold">
              <span>পরিশোধিত অগ্রিম:</span>
              <span className="font-mono">{formatBdtPrice(advancePaid)}</span>
            </div>
            <div className="flex justify-between font-black text-sm text-slate-900 pt-1 border-t-2 border-slate-900">
              <span>ডেলিভারির সময় প্রদেয় (COD):</span>
              <span className="font-mono text-[#064E3B]">{formatBdtPrice(dueCodAmount)}</span>
            </div>
          </div>
        </div>

        {/* Footer Notes & Return Instructions */}
        <div className="border-t border-slate-300 pt-2 text-[10px] text-slate-600 space-y-1">
          <div className="flex items-center justify-between">
            <span>
              <b>হেল্পলাইন:</b> {brandPhone} · ওয়েবসাইট: alfatiha.shop
            </span>
            <span className="font-mono">
              Generated: {new Date().toLocaleDateString('en-GB')}
            </span>
          </div>
          <p className="italic">
            * ডেলিভারি ম্যান দাঁড়িয়ে থাকা অবস্থায় পণ্যটি চেক করে নিন। কোনো সমস্যা হলে সাথে সাথে ডেলিভারি ম্যানকে জানান।
          </p>
        </div>
      </div>
    </div>
  );
};
