import React, { useState } from 'react';
import {
  Printer,
  Download,
  FileText,
  Truck,
  CheckCircle2,
  Clock,
  Package,
  XCircle,
  ExternalLink,
} from 'lucide-react';
import { StgOrderRecord, StgOrderStatus } from '../../types/commerce';
import {
  STG_PROJECT_CONFIGS,
  formatStgAmount,
  getStgOrderMemoSerialNumber,
  getStgOrderTypeSystemLabel,
  getStgPaymentStatusLabelBn,
  toStgBanglaDigits,
  validateStgCourierTrackingUrl,
} from '../../services/stgService';

export function formatStgMemoDateTimeBn(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function getStgOrderLifecycleMeta(status: StgOrderStatus): {
  labelEn: string;
  labelBn: string;
  badgeText: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'pending':
      return {
        labelEn: 'Pending',
        labelBn: 'পেন্ডিং (অর্ডার গ্রহণ করা হয়েছে)',
        badgeText: 'Pending • পেন্ডিং',
        badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
        dotClass: 'bg-amber-500',
      };
    case 'confirmed':
    case 'processing':
      return {
        labelEn: 'Processing',
        labelBn: 'প্রক্রিয়াধীন (প্যাকেজিং চলছে)',
        badgeText: 'Processing • প্রক্রিয়াধীন',
        badgeClass: 'bg-blue-50 text-blue-900 border-blue-300',
        dotClass: 'bg-blue-600',
      };
    case 'shipped':
      return {
        labelEn: 'Shipped',
        labelBn: 'কুরিয়ারে পাঠানো হয়েছে (Shipped)',
        badgeText: 'Shipped • কুরিয়ারে প্রেরিত',
        badgeClass: 'bg-purple-50 text-purple-900 border-purple-300',
        dotClass: 'bg-purple-600',
      };
    case 'delivered':
      return {
        labelEn: 'Delivered / Completed',
        labelBn: 'সম্পন্ন (ডেলিভারি সম্পন্ন)',
        badgeText: 'Completed • সম্পন্ন',
        badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-300',
        dotClass: 'bg-emerald-600',
      };
    case 'cancelled':
      return {
        labelEn: 'Cancelled',
        labelBn: 'বাতিল',
        badgeText: 'Cancelled • বাতিল',
        badgeClass: 'bg-rose-50 text-rose-900 border-rose-300',
        dotClass: 'bg-rose-600',
      };
    default:
      return {
        labelEn: 'Pending',
        labelBn: 'পেন্ডিং',
        badgeText: 'Pending • পেন্ডিং',
        badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
        dotClass: 'bg-slate-500',
      };
  }
}

/**
 * Generates a self-contained printable HTML document for the Shop Order Memo
 * and triggers printing via a hidden iframe (safe inside sandboxed iframes).
 */
export function printStgOrderMemo(order: StgOrderRecord, serialIndex?: number): void {
  if (typeof document === 'undefined') return;

  const memoSerial = getStgOrderMemoSerialNumber(order, serialIndex);
  const orderTypeSystem = getStgOrderTypeSystemLabel(order.projectId);
  const statusMeta = getStgOrderLifecycleMeta(order.status);
  const dateTimeStr = formatStgMemoDateTimeBn(order.createdAt);
  const deliveryCharge = Number(order.deliveryChargeBdt || 0);
  const grandTotalPayable = order.finalPayableAmountBdt + deliveryCharge;
  const resellerName = order.resellerName || order.customerName;
  const resellerPhone = order.resellerPhone || order.customerPhone;
  const hasPaymentTracking =
    Boolean(order.paymentOption) ||
    Boolean(order.paymentMethod) ||
    Boolean(order.paymentStatus) ||
    typeof order.advancePaidBdt === 'number' ||
    typeof order.remainingCollectionBdt === 'number';
  const paymentOptionLabel =
    order.paymentOption === 'advance_10'
      ? '১০% অ্যাডভান্স পেমেন্ট'
      : order.paymentOption === 'full_payment'
        ? 'ফুল পেমেন্ট'
        : 'নির্ধারিত নয়';
  const paymentStatusLabel = getStgPaymentStatusLabelBn(order.paymentStatus, order.paymentOption);
  const paymentMethodText =
    order.paymentMethodLabelBn ||
    (order.paymentMethod === 'zinipay'
      ? 'অনলাইন গেটওয়ে (ZiniPay)'
      : order.paymentMethod === 'reseller_wallet'
        ? 'অ্যাকাউন্ট ব্যালেন্স (Wallet)'
        : order.paymentMethod === 'legacy_cod'
          ? 'ক্যাশ অন ডেলিভারি'
          : 'নির্ধারিত নয়');
  const paidNow = Number(order.advancePaidBdt ?? 0);
  const courierDue = Number(order.remainingCollectionBdt ?? 0);
  const paymentSourcesSummary =
    order.paymentSources && order.paymentSources.length > 0
      ? order.paymentSources
          .map((src) => `${src.labelBn}: ৳${formatStgAmount(src.amountBdt)}`)
          .join(' • ')
      : '';

  const rowsHtml = order.items
    .map((item, idx) => {
      const serialBn = toStgBanglaDigits(idx + 1);
      const qtyBn = toStgBanglaDigits(item.quantity);
      const weightInfo = item.weightOrQuantity ? ` (${item.weightOrQuantity})` : '';
      return `
        <tr>
          <td style="border:1px solid #334155;padding:8px 10px;text-align:center;font-weight:700;">${serialBn}</td>
          <td style="border:1px solid #334155;padding:8px 10px;text-align:left;font-weight:600;">${escapeHtml(
            item.productName
          )}${escapeHtml(weightInfo)}</td>
          <td style="border:1px solid #334155;padding:8px 10px;text-align:center;font-weight:700;">${qtyBn} পিস</td>
          <td style="border:1px solid #334155;padding:8px 10px;text-align:right;font-family:monospace;">৳${formatStgAmount(
            item.unitMainPriceBdt
          )}</td>
          <td style="border:1px solid #334155;padding:8px 10px;text-align:right;font-weight:700;font-family:monospace;">৳${formatStgAmount(
            item.lineMainPriceTotalBdt
          )}</td>
        </tr>
      `;
    })
    .join('');

  const discountOrBonusHtml =
    order.projectId === 'stg_wholesale'
      ? `
        <tr>
          <td style="padding:5px 0;color:#334155;">হোলসেল অতিরিক্ত পণ্যের মূল্য (+${toStgBanglaDigits(
            order.wholesaleBonusRatePercent
          )}% পণ্য বোনাস):</td>
          <td style="padding:5px 0;text-align:right;font-weight:700;color:#b45309;">+৳${formatStgAmount(
            order.wholesaleBonusProductValueBdt
          )} (অতিরিক্ত পণ্য)</td>
        </tr>
        <tr>
          <td style="padding:5px 0;color:#065f46;font-weight:700;">মোট প্রাপ্য পণ্যের মূল্য:</td>
          <td style="padding:5px 0;text-align:right;font-weight:800;color:#065f46;">৳${formatStgAmount(
            order.totalReceivableProductValueBdt
          )}</td>
        </tr>
      `
      : `
        <tr>
          <td style="padding:5px 0;color:#334155;">প্রযোজ্য Discount (${toStgBanglaDigits(
            order.discountRatePercent
          )}% সাশ্রয়):</td>
          <td style="padding:5px 0;text-align:right;font-weight:700;color:#047857;">−৳${formatStgAmount(
            order.discountAmountBdt
          )}</td>
        </tr>
      `;

  const courierHtml = order.courierName
    ? `
      <div style="margin-top:14px;padding:10px 12px;border:1px dashed #475569;border-radius:6px;background:#f8fafc;font-size:12px;">
        <strong>কুরিয়ার তথ্য:</strong> ${escapeHtml(order.courierName)}
        ${order.courierTrackingId ? ` | <strong>Tracking ID:</strong> ${escapeHtml(order.courierTrackingId)}` : ''}
        ${order.courierBookingDate ? ` | <strong>বুকিং তারিখ:</strong> ${escapeHtml(order.courierBookingDate)}` : ''}
        ${order.courierStatus ? ` | <strong>কুরিয়ার স্ট্যাটাস:</strong> ${escapeHtml(order.courierStatus)}` : ''}
      </div>
    `
    : '';

  const htmlContent = `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>Order Memo - ${escapeHtml(memoSerial)} (${escapeHtml(order.orderId)})</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body {
      font-family: 'Hind Siliguri', 'Noto Sans Bengali', Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      line-height: 1.45;
    }
    .memo-box {
      border: 2px solid #0f172a;
      padding: 20px 24px;
      max-width: 780px;
      margin: 0 auto;
      background: #ffffff;
    }
    .memo-header {
      border-bottom: 2px solid #0f172a;
      padding-bottom: 12px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
      font-size: 13px;
      border: 1px solid #cbd5e1;
      padding: 12px;
      border-radius: 6px;
    }
    table.items-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin-bottom: 16px;
    }
    .summary-wrap {
      display: flex;
      justify-content: flex-end;
    }
    .summary-table {
      width: 340px;
      border-collapse: collapse;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="memo-box">
    <div class="memo-header">
      <div>
        <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#475569;">AL FATIHA DROPSHIPPING PLATFORM • OFFICIAL SHOP ORDER MEMO</div>
        <h1 style="margin:4px 0;font-size:22px;font-weight:800;color:#0f172a;">অর্ডার মেমো খাতা (Order Memo)</h1>
        <div style="font-size:13px;font-weight:700;color:#b91c1c;">প্রজেক্ট: ${escapeHtml(
          order.projectNameBn
        )} (${escapeHtml(orderTypeSystem)})</div>
      </div>
      <div style="text-align:right;font-size:12.5px;">
        <div style="font-size:14px;font-weight:800;border:1.5px solid #0f172a;padding:3px 10px;display:inline-block;margin-bottom:4px;">মেমো নং: ${escapeHtml(
          memoSerial
        )}</div>
        <div><strong>Order ID:</strong> ${escapeHtml(order.orderId)}</div>
        <div><strong>তারিখ ও সময়:</strong> ${escapeHtml(dateTimeStr)}</div>
        <div><strong>অর্ডার স্ট্যাটাস:</strong> ${escapeHtml(statusMeta.labelEn)} (${escapeHtml(
    statusMeta.labelBn
  )})</div>
      </div>
    </div>

    <div class="info-grid">
      <div>
        <div style="font-weight:800;color:#0f172a;margin-bottom:4px;border-bottom:1px solid #e2e8f0;padding-bottom:2px;">রিসেলারের তথ্য (Reseller Info)</div>
        <div><strong>রিসেলার নাম:</strong> ${escapeHtml(resellerName)}</div>
        <div><strong>মোবাইল নাম্বার:</strong> ${escapeHtml(resellerPhone)}</div>
        <div><strong>প্রজেক্টের নাম:</strong> ${escapeHtml(order.projectNameBn)}</div>
      </div>
      <div>
        <div style="font-weight:800;color:#0f172a;margin-bottom:4px;border-bottom:1px solid #e2e8f0;padding-bottom:2px;">গ্রাহক ও ডেলিভারি ঠিকানা (Customer & Delivery)</div>
        <div><strong>গ্রাহকের নাম:</strong> ${escapeHtml(order.customerName || 'প্রযোজ্য নয়')}</div>
        <div><strong>মোবাইল:</strong> ${escapeHtml(order.customerPhone || 'প্রযোজ্য নয়')}</div>
        <div><strong>ডেলিভারি ঠিকানা:</strong> ${escapeHtml(order.deliveryAddress || 'প্রযোজ্য নয়')}${
    order.district ? `, ${escapeHtml(order.district)}` : ''
  }</div>
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="border:1px solid #334155;padding:8px 10px;text-align:center;width:60px;">ক্রমিক</th>
          <th style="border:1px solid #334155;padding:8px 10px;text-align:left;">পণ্যের নাম</th>
          <th style="border:1px solid #334155;padding:8px 10px;text-align:center;width:95px;">পরিমাণ</th>
          <th style="border:1px solid #334155;padding:8px 10px;text-align:right;width:110px;">একক মূল্য</th>
          <th style="border:1px solid #334155;padding:8px 10px;text-align:right;width:120px;">মোট মূল্য</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="summary-wrap">
      <table class="summary-table">
        <tbody>
          <tr>
            <td style="padding:5px 0;color:#334155;">মোট পণ্য সংখ্যা:</td>
            <td style="padding:5px 0;text-align:right;font-weight:700;">${toStgBanglaDigits(
              order.totalQuantity
            )} পিস</td>
          </tr>
          <tr>
            <td style="padding:5px 0;color:#334155;">মোট পণ্যমূল্য (Main Price):</td>
            <td style="padding:5px 0;text-align:right;font-weight:700;font-family:monospace;">৳${formatStgAmount(
              order.totalMainPriceBdt
            )}</td>
          </tr>
          ${discountOrBonusHtml}
          <tr>
            <td style="padding:5px 0;color:#334155;">ডেলিভারি চার্জ (Delivery Charge):</td>
            <td style="padding:5px 0;text-align:right;font-weight:700;font-family:monospace;">${
              deliveryCharge > 0 ? `৳${formatStgAmount(deliveryCharge)}` : '৳০ (প্রযোজ্য নয়)'
            }</td>
          </tr>
          <tr style="border-top:2px solid #0f172a;">
            <td style="padding:8px 0 4px 0;font-size:15px;font-weight:800;color:#0f172a;">সর্বমোট হিসাব (প্রদেয়):</td>
            <td style="padding:8px 0 4px 0;text-align:right;font-size:16px;font-weight:800;color:#0f172a;font-family:monospace;">৳${formatStgAmount(
              grandTotalPayable
            )}</td>
          </tr>
          ${
            hasPaymentTracking
              ? `
          <tr style="border-top:1px dashed #cbd5e1;">
            <td style="padding:6px 0 3px 0;color:#334155;">পেমেন্ট অপশন:</td>
            <td style="padding:6px 0 3px 0;text-align:right;font-weight:700;">${escapeHtml(paymentOptionLabel)}</td>
          </tr>
          <tr>
            <td style="padding:3px 0;color:#334155;">পেমেন্ট মাধ্যম:</td>
            <td style="padding:3px 0;text-align:right;font-weight:700;">${escapeHtml(paymentMethodText)}</td>
          </tr>
          ${
            paymentSourcesSummary
              ? `<tr><td colspan="2" style="padding:2px 0;text-align:right;font-size:11.5px;color:#475569;">${escapeHtml(paymentSourcesSummary)}</td></tr>`
              : ''
          }
          <tr>
            <td style="padding:3px 0;color:#047857;font-weight:700;">এখন পরিশোধিত (Paid Now):</td>
            <td style="padding:3px 0;text-align:right;font-weight:800;color:#047857;font-family:monospace;">৳${formatStgAmount(paidNow)}</td>
          </tr>
          <tr>
            <td style="padding:3px 0;color:${courierDue > 0 ? '#b45309' : '#334155'};font-weight:700;">কুরিয়ারে বকেয়া (Courier Due):</td>
            <td style="padding:3px 0;text-align:right;font-weight:800;color:${courierDue > 0 ? '#b45309' : '#334155'};font-family:monospace;">৳${formatStgAmount(courierDue)}</td>
          </tr>
          <tr>
            <td style="padding:3px 0;color:#334155;">পেমেন্ট স্ট্যাটাস:</td>
            <td style="padding:3px 0;text-align:right;font-weight:800;">${escapeHtml(paymentStatusLabel)}</td>
          </tr>
          `
              : ''
          }
        </tbody>
      </table>
    </div>

    ${courierHtml}

    <div style="margin-top:28px;padding-top:12px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;font-size:11.5px;color:#475569;">
      <div>ক্রেতা / রিসেলার স্বাক্ষর</div>
      <div>অফিসিয়াল অর্ডার মেমো • আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম</div>
      <div>কর্তৃপক্ষের স্বাক্ষর</div>
    </div>
  </div>
</body>
</html>`;

  const existingIframe = document.getElementById('stg-memo-print-iframe');
  if (existingIframe && existingIframe.parentNode) {
    existingIframe.parentNode.removeChild(existingIframe);
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'stg-memo-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(htmlContent);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // fallback ignored
      }
    }, 250);
  }
}

/**
 * Renders the Shop Order Memo onto a high-resolution A4 canvas (supporting Bangla Unicode text)
 * and packages it into a genuine single-page A4 PDF binary download.
 */
export async function downloadStgOrderMemoPdf(
  order: StgOrderRecord,
  serialIndex?: number
): Promise<void> {
  if (typeof document === 'undefined') return;

  const memoSerial = getStgOrderMemoSerialNumber(order, serialIndex);
  const orderTypeSystem = getStgOrderTypeSystemLabel(order.projectId);
  const statusMeta = getStgOrderLifecycleMeta(order.status);
  const dateTimeStr = formatStgMemoDateTimeBn(order.createdAt);
  const deliveryCharge = Number(order.deliveryChargeBdt || 0);
  const grandTotalPayable = order.finalPayableAmountBdt + deliveryCharge;
  const resellerName = order.resellerName || order.customerName;
  const resellerPhone = order.resellerPhone || order.customerPhone;
  const hasPaymentTracking =
    Boolean(order.paymentOption) ||
    Boolean(order.paymentMethod) ||
    Boolean(order.paymentStatus) ||
    typeof order.advancePaidBdt === 'number' ||
    typeof order.remainingCollectionBdt === 'number';
  const paymentOptionLabel =
    order.paymentOption === 'advance_10'
      ? '১০% অ্যাডভান্স পেমেন্ট'
      : order.paymentOption === 'full_payment'
        ? 'ফুল পেমেন্ট'
        : 'নির্ধারিত নয়';
  const paymentStatusLabel = getStgPaymentStatusLabelBn(order.paymentStatus, order.paymentOption);
  const paymentMethodText =
    order.paymentMethodLabelBn ||
    (order.paymentMethod === 'zinipay'
      ? 'অনলাইন গেটওয়ে (ZiniPay)'
      : order.paymentMethod === 'reseller_wallet'
        ? 'অ্যাকাউন্ট ব্যালেন্স (Wallet)'
        : order.paymentMethod === 'legacy_cod'
          ? 'ক্যাশ অন ডেলিভারি'
          : 'নির্ধারিত নয়');
  const paidNow = Number(order.advancePaidBdt ?? 0);
  const courierDue = Number(order.remainingCollectionBdt ?? 0);

  // High-DPI A4 Canvas (1240 x 1754 px at ~150 DPI)
  const width = 1240;
  const minHeight = 1754 + (hasPaymentTracking ? 200 : 0);
  const dynamicRowsHeight = Math.max(0, order.items.length - 8) * 52;
  const height = minHeight + dynamicRowsHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    printStgOrderMemo(order, serialIndex);
    return;
  }

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Outer Shop Memo Frame
  const margin = 56;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.strokeRect(margin, margin, width - margin * 2, height - margin * 2);

  let y = margin + 48;
  const leftX = margin + 40;
  const rightX = width - margin - 40;

  // Top Header
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('AL FATIHA DROPSHIPPING PLATFORM • OFFICIAL SHOP ORDER MEMO', leftX, y);

  // Memo Serial Badge on Right
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`মেমো নং: ${memoSerial}`, rightX, y + 6);

  y += 38;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('অর্ডার মেমো খাতা (Order Memo)', leftX, y);

  ctx.font = 'bold 19px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`Order ID: ${order.orderId}`, rightX, y - 4);

  y += 32;
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`প্রজেক্ট: ${order.projectNameBn} (${orderTypeSystem})`, leftX, y);

  ctx.fillStyle = '#334155';
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`তারিখ ও সময়: ${dateTimeStr}`, rightX, y);

  y += 28;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`স্ট্যাটাস: ${statusMeta.labelEn} (${statusMeta.labelBn})`, rightX, y);

  y += 22;
  ctx.beginPath();
  ctx.moveTo(leftX, y);
  ctx.lineTo(rightX, y);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Reseller & Customer Info Box
  y += 24;
  const infoBoxHeight = 148;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(leftX, y, rightX - leftX, infoBoxHeight);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(leftX, y, rightX - leftX, infoBoxHeight);

  const midX = Math.floor((leftX + rightX) / 2);
  ctx.beginPath();
  ctx.moveTo(midX, y + 12);
  ctx.lineTo(midX, y + infoBoxHeight - 12);
  ctx.stroke();

  // Left Column: Reseller Info
  let infoY = y + 32;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('রিসেলারের তথ্য (Reseller Info)', leftX + 20, infoY);

  infoY += 30;
  ctx.fillStyle = '#1e293b';
  ctx.font = '18px sans-serif';
  ctx.fillText(`রিসেলার নাম: ${resellerName}`, leftX + 20, infoY);

  infoY += 28;
  ctx.fillText(`মোবাইল নাম্বার: ${resellerPhone}`, leftX + 20, infoY);

  infoY += 28;
  ctx.fillText(`প্রজেক্ট: ${order.projectNameBn}`, leftX + 20, infoY);

  // Right Column: Customer & Delivery Info
  let custY = y + 32;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('গ্রাহক ও ডেলিভারি তথ্য (Delivery Address)', midX + 20, custY);

  custY += 30;
  ctx.fillStyle = '#1e293b';
  ctx.font = '18px sans-serif';
  ctx.fillText(`গ্রাহকের নাম: ${order.customerName || 'প্রযোজ্য নয়'}`, midX + 20, custY);

  custY += 28;
  ctx.fillText(`মোবাইল: ${order.customerPhone || 'প্রযোজ্য নয়'}`, midX + 20, custY);

  custY += 28;
  const fullAddr = `${order.deliveryAddress || ''}${order.district ? `, ${order.district}` : ''}`;
  ctx.fillText(
    `ঠিকানা: ${fullAddr.length > 42 ? `${fullAddr.slice(0, 42)}...` : fullAddr}`,
    midX + 20,
    custY
  );

  y += infoBoxHeight + 30;

  // Product Table Header
  const col1W = 90; // ক্রমিক
  const col3W = 140; // পরিমাণ
  const col4W = 180; // একক মূল্য
  const col5W = 200; // মোট মূল্য
  const tableW = rightX - leftX;
  const col2W = tableW - (col1W + col3W + col4W + col5W);

  const c1X = leftX;
  const c2X = c1X + col1W;
  const c3X = c2X + col2W;
  const c4X = c3X + col3W;
  const c5X = c4X + col4W;

  const thHeight = 48;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(leftX, y, tableW, thHeight);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(leftX, y, tableW, thHeight);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ক্রমিক', c1X + col1W / 2, y + 31);
  ctx.textAlign = 'left';
  ctx.fillText('পণ্যের নাম', c2X + 14, y + 31);
  ctx.textAlign = 'center';
  ctx.fillText('পরিমাণ', c3X + col3W / 2, y + 31);
  ctx.textAlign = 'right';
  ctx.fillText('একক মূল্য', c4X + col4W - 14, y + 31);
  ctx.fillText('মোট মূল্য', c5X + col5W - 14, y + 31);

  y += thHeight;

  // Product Rows
  const rowH = 48;
  order.items.forEach((item, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(leftX, y, tableW, rowH);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.strokeRect(leftX, y, tableW, rowH);

    // Column dividers
    [c2X, c3X, c4X, c5X].forEach((divX) => {
      ctx.beginPath();
      ctx.moveTo(divX, y);
      ctx.lineTo(divX, y + rowH);
      ctx.stroke();
    });

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(toStgBanglaDigits(idx + 1), c1X + col1W / 2, y + 30);

    ctx.font = '18px sans-serif';
    ctx.textAlign = 'left';
    const itemLabel = `${item.productName}${item.weightOrQuantity ? ` (${item.weightOrQuantity})` : ''}`;
    ctx.fillText(
      itemLabel.length > 42 ? `${itemLabel.slice(0, 42)}...` : itemLabel,
      c2X + 14,
      y + 30
    );

    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${toStgBanglaDigits(item.quantity)} পিস`, c3X + col3W / 2, y + 30);

    ctx.font = '18px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`৳${formatStgAmount(item.unitMainPriceBdt)}`, c4X + col4W - 14, y + 30);

    ctx.font = 'bold 18px monospace';
    ctx.fillText(`৳${formatStgAmount(item.lineMainPriceTotalBdt)}`, c5X + col5W - 14, y + 30);

    y += rowH;
  });

  // Header column dividers
  [c2X, c3X, c4X, c5X].forEach((divX) => {
    ctx.beginPath();
    ctx.moveTo(divX, y - order.items.length * rowH - thHeight);
    ctx.lineTo(divX, y - order.items.length * rowH);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Summary Block on Right
  y += 32;
  const sumLeftX = rightX - 480;

  const drawSummaryLine = (label: string, val: string, isBold = false, color = '#0f172a') => {
    ctx.fillStyle = color;
    ctx.font = `${isBold ? 'bold ' : ''}19px sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(label, sumLeftX, y);
    ctx.font = `${isBold ? 'bold ' : ''}20px monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(val, rightX, y);
    y += 34;
  };

  drawSummaryLine('মোট পণ্য সংখ্যা:', `${toStgBanglaDigits(order.totalQuantity)} পিস`, true);
  drawSummaryLine('মোট পণ্যমূল্য (Main Price):', `৳${formatStgAmount(order.totalMainPriceBdt)}`, true);

  if (order.projectId === 'stg_wholesale') {
    drawSummaryLine(
      `অতিরিক্ত পণ্যের মূল্য (+${toStgBanglaDigits(order.wholesaleBonusRatePercent)}% বোনাস):`,
      `+৳${formatStgAmount(order.wholesaleBonusProductValueBdt)}`,
      true,
      '#b45309'
    );
    drawSummaryLine(
      'মোট প্রাপ্য পণ্যের মূল্য:',
      `৳${formatStgAmount(order.totalReceivableProductValueBdt)}`,
      true,
      '#065f46'
    );
  } else {
    drawSummaryLine(
      `প্রযোজ্য Discount (${toStgBanglaDigits(order.discountRatePercent)}% সাশ্রয়):`,
      `−৳${formatStgAmount(order.discountAmountBdt)}`,
      true,
      '#047857'
    );
  }

  drawSummaryLine(
    'ডেলিভারি চার্জ (Delivery Charge):',
    deliveryCharge > 0 ? `৳${formatStgAmount(deliveryCharge)}` : '৳০ (প্রযোজ্য নয়)',
    false,
    '#334155'
  );

  ctx.beginPath();
  ctx.moveTo(sumLeftX, y - 16);
  ctx.lineTo(rightX, y - 16);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  y += 10;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 23px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('সর্বমোট হিসাব (চূড়ান্ত প্রদেয়):', sumLeftX, y);
  ctx.font = 'bold 25px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`৳${formatStgAmount(grandTotalPayable)}`, rightX, y);

  if (hasPaymentTracking) {
    y += 38;
    drawSummaryLine('পেমেন্ট অপশন:', paymentOptionLabel, false, '#334155');
    drawSummaryLine('পেমেন্ট মাধ্যম:', paymentMethodText, false, '#334155');
    drawSummaryLine('এখন পরিশোধিত (Paid Now):', `৳${formatStgAmount(paidNow)}`, true, '#047857');
    drawSummaryLine(
      'কুরিয়ারে বকেয়া (Courier Due):',
      `৳${formatStgAmount(courierDue)}`,
      true,
      courierDue > 0 ? '#b45309' : '#334155'
    );
    drawSummaryLine('পেমেন্ট স্ট্যাটাস:', paymentStatusLabel, true, '#0f172a');
  }

  // Courier Info Box if present
  if (order.courierName) {
    y += 46;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(leftX, y, tableW, 56);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(leftX, y, tableW, 56);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'left';
    const courierLine = `কুরিয়ার: ${order.courierName}${
      order.courierTrackingId ? `  |  Tracking ID: ${order.courierTrackingId}` : ''
    }${order.courierBookingDate ? `  |  বুকিং তারিখ: ${order.courierBookingDate}` : ''}`;
    ctx.fillText(courierLine, leftX + 18, y + 35);
  }

  // Footer Signatures
  const footerY = height - margin - 32;
  ctx.beginPath();
  ctx.moveTo(leftX, footerY - 28);
  ctx.lineTo(rightX, footerY - 28);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = '16px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('রিসেলার / ক্রেতার স্বাক্ষর', leftX, footerY);
  ctx.textAlign = 'center';
  ctx.fillText('আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম • অফিসিয়াল অর্ডার মেমো', width / 2, footerY);
  ctx.textAlign = 'right';
  ctx.fillText('কর্তৃপক্ষের স্বাক্ষর', rightX, footerY);

  // Convert Canvas JPEG into a valid single-page A4 PDF binary blob
  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const pdfBlob = createSinglePageJpegPdfBlob(jpegDataUrl, width, height);
  const downloadUrl = URL.createObjectURL(pdfBlob);

  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `${memoSerial}-${order.orderId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000);
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createSinglePageJpegPdfBlob(
  jpegDataUrl: string,
  imgWidthPx: number,
  imgHeightPx: number
): Blob {
  const base64 = jpegDataUrl.split(',')[1] || '';
  const binaryStr = atob(base64);
  const jpegBytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    jpegBytes[i] = binaryStr.charCodeAt(i);
  }

  // Standard A4 width in PDF points = 595.28
  const pageWidthPt = 595;
  const pageHeightPt = Math.round((imgHeightPx / imgWidthPx) * pageWidthPt);

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let currentOffset = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    currentOffset += bytes.length;
  };

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    currentOffset += b.length;
  };

  const startObj = (id: number) => {
    offsets[id] = currentOffset;
    pushStr(`${id} 0 obj\n`);
  };

  const endObj = () => {
    pushStr('\nendobj\n');
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  // 3: Page
  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Contents 5 0 R >>`
  );
  endObj();

  // 4: Image XObject
  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${imgWidthPx} /Height ${imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream');
  endObj();

  // 5: Page Content Stream
  const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream`);
  endObj();

  // XRef table
  const xrefOffset = currentOffset;
  pushStr('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) {
    const offStr = String(offsets[i] || 0).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export interface StgOrderMemoSheetProps {
  order: StgOrderRecord;
  serialIndex?: number;
  /**
   * Strictly false for Reseller Order History views so Admin Note is NEVER visible to resellers.
   * Only set to true inside the authorized Admin Panel.
   */
  isAdminView?: boolean;
  compact?: boolean;
  children?: React.ReactNode;
}

export const StgOrderMemoSheet: React.FC<StgOrderMemoSheetProps> = ({
  order,
  serialIndex,
  isAdminView = false,
  compact = false,
  children,
}) => {
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const memoSerial = getStgOrderMemoSerialNumber(order, serialIndex);
  const orderTypeSystem = getStgOrderTypeSystemLabel(order.projectId);
  const statusMeta = getStgOrderLifecycleMeta(order.status);
  const dateTimeStr = formatStgMemoDateTimeBn(order.createdAt);
  const deliveryCharge = Number(order.deliveryChargeBdt || 0);
  const grandTotalPayable = order.finalPayableAmountBdt + deliveryCharge;
  const resellerName = order.resellerName || order.customerName;
  const resellerPhone = order.resellerPhone || order.customerPhone;
  const hasPaymentTracking =
    Boolean(order.paymentOption) ||
    Boolean(order.paymentMethod) ||
    Boolean(order.paymentStatus) ||
    typeof order.advancePaidBdt === 'number' ||
    typeof order.remainingCollectionBdt === 'number';
  const paymentOptionLabel =
    order.paymentOption === 'advance_10'
      ? '১০% অ্যাডভান্স পেমেন্ট'
      : order.paymentOption === 'full_payment'
        ? 'ফুল পেমেন্ট'
        : 'নির্ধারিত নয়';
  const paymentStatusLabel = getStgPaymentStatusLabelBn(order.paymentStatus, order.paymentOption);
  const paymentMethodText =
    order.paymentMethodLabelBn ||
    (order.paymentMethod === 'zinipay'
      ? 'অনলাইন গেটওয়ে (ZiniPay)'
      : order.paymentMethod === 'reseller_wallet'
        ? 'অ্যাকাউন্ট ব্যালেন্স (Wallet)'
        : order.paymentMethod === 'legacy_cod'
          ? 'ক্যাশ অন ডেলিভারি'
          : 'নির্ধারিত নয়');
  const paidNow = Number(order.advancePaidBdt ?? 0);
  const courierDue = Number(order.remainingCollectionBdt ?? 0);
  const trackingValidation = validateStgCourierTrackingUrl(order.courierTrackingUrl);
  const hasValidTrackingUrl = Boolean(
    trackingValidation.valid && trackingValidation.normalizedUrl
  );

  const projectBadgeColor =
    order.projectId === 'stg_regular'
      ? 'bg-red-50 text-red-900 border-red-300'
      : order.projectId === 'stg_monthly_bazar'
      ? 'bg-purple-50 text-purple-900 border-purple-300'
      : 'bg-amber-50 text-amber-900 border-amber-300';

  const handleDownloadPdf = async () => {
    setIsDownloadingPdf(true);
    try {
      await downloadStgOrderMemoPdf(order, serialIndex);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="bg-white text-slate-900 rounded-xl border-2 border-slate-800 shadow-xs overflow-hidden">
      {/* Top Action & Order Type Bar */}
      <div className="bg-slate-900 text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white text-slate-950 font-mono text-xs sm:text-sm font-extrabold tracking-tight">
            <FileText className="w-3.5 h-3.5 text-slate-700" />
            <span>মেমো নং: {memoSerial}</span>
          </span>
          <span
            className={`px-2.5 py-1 rounded-md text-xs font-extrabold border ${projectBadgeColor}`}
          >
            {orderTypeSystem}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold border ${statusMeta.badgeClass}`}
          >
            <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
            <span>{statusMeta.badgeText}</span>
          </span>
        </div>

        {/* Print Memo & Download PDF Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => printStgOrderMemo(order, serialIndex)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs transition-colors cursor-pointer shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5 text-slate-700" />
            <span>Print Memo (প্রিন্ট)</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isDownloadingPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-xs transition-colors cursor-pointer shadow-2xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isDownloadingPdf ? 'PDF তৈরি হচ্ছে...' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {/* White Shop Memo Ledger Sheet */}
      <div className={`${compact ? 'p-4' : 'p-4 sm:p-6'} bg-white space-y-5`}>
        {/* A. Order Memo Header */}
        <div className="border-b-2 border-slate-900 pb-4 flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম • দোকানের অর্ডার মেমো খাতা
            </p>
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-950">
              {order.projectNameBn} — অফিসিয়াল অর্ডার মেমো
            </h3>
            <p className="text-xs sm:text-sm font-bold text-slate-700">
              অর্ডার টাইপ:{' '}
              <span className="text-red-700 font-extrabold">{orderTypeSystem}</span>
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 text-xs sm:text-sm space-y-1 md:text-right shrink-0">
            <div className="font-extrabold text-slate-950">
              Memo Serial Number:{' '}
              <span className="font-mono text-red-700">{memoSerial}</span>
            </div>
            <div className="text-slate-800">
              <span className="font-semibold text-slate-600">Order ID:</span>{' '}
              <span className="font-mono font-bold text-slate-950">{order.orderId}</span>
            </div>
            <div className="text-slate-800">
              <span className="font-semibold text-slate-600">Order Date ও Time:</span>{' '}
              <span className="font-bold">{dateTimeStr}</span>
            </div>
          </div>
        </div>

        {/* Reseller & Customer / Delivery Information Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs sm:text-sm">
          <div className="p-3.5 rounded-lg border border-slate-300 bg-white space-y-1.5">
            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1">
              রিসেলার ও প্রজেক্ট তথ্য (Reseller Info)
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600 font-medium">Project Name:</span>
              <span className="font-extrabold text-slate-950 text-right">
                {order.projectNameBn}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600 font-medium">Reseller Name:</span>
              <span className="font-bold text-slate-900 text-right">{resellerName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600 font-medium">Reseller Mobile Number:</span>
              <span className="font-mono font-bold text-slate-900 text-right">
                {resellerPhone}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-lg border border-slate-300 bg-white space-y-1.5">
            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1 mb-1">
              গ্রাহক ও ডেলিভারি ঠিকানা (Customer & Delivery)
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600 font-medium">Customer Name:</span>
              <span className="font-bold text-slate-900 text-right">
                {order.customerName || 'উল্লেখ নেই'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600 font-medium">Customer Mobile:</span>
              <span className="font-mono font-bold text-slate-900 text-right">
                {order.customerPhone || 'উল্লেখ নেই'}
              </span>
            </div>
            <div className="flex justify-between gap-2 items-start">
              <span className="text-slate-600 font-medium shrink-0">Delivery Address:</span>
              <span className="font-semibold text-slate-900 text-right">
                {order.deliveryAddress || 'উল্লেখ নেই'}
                {order.district ? `, ${order.district}` : ''}
              </span>
            </div>
            {order.notes && (
              <div className="pt-1 border-t border-slate-200 text-slate-700">
                <span className="font-bold">অর্ডার নোট:</span> {order.notes}
              </div>
            )}
          </div>
        </div>

        {/* B. Product Details Table (Bangla Serial Numbers) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs sm:text-sm font-extrabold text-slate-950 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-slate-800" />
              <span>পণ্যের বিস্তারিত তালিকা (Product Details Table)</span>
            </h4>
            <span className="text-xs font-bold text-slate-700">
              মোট আইটেম: {toStgBanglaDigits(order.items.length)}টি ({toStgBanglaDigits(order.totalQuantity)} পিস)
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border-2 border-slate-800">
            <table className="w-full border-collapse text-xs sm:text-sm bg-white">
              <thead>
                <tr className="bg-slate-100 text-slate-950 border-b-2 border-slate-800">
                  <th className="py-2.5 px-3 text-center font-extrabold border-r border-slate-400 w-16">
                    ক্রমিক
                  </th>
                  <th className="py-2.5 px-3 text-left font-extrabold border-r border-slate-400">
                    পণ্যের নাম
                  </th>
                  <th className="py-2.5 px-3 text-center font-extrabold border-r border-slate-400 w-28">
                    পরিমাণ
                  </th>
                  <th className="py-2.5 px-3 text-right font-extrabold border-r border-slate-400 w-32">
                    একক মূল্য
                  </th>
                  <th className="py-2.5 px-3 text-right font-extrabold w-36">
                    মোট মূল্য
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {order.items.map((item, idx) => (
                  <tr
                    key={`${order.orderId}-item-${idx}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-2.5 px-3 text-center font-extrabold text-slate-900 border-r border-slate-300">
                      {toStgBanglaDigits(idx + 1)}
                    </td>
                    <td className="py-2.5 px-3 text-left border-r border-slate-300">
                      <div className="font-bold text-slate-950">{item.productName}</div>
                      {item.weightOrQuantity && (
                        <div className="text-[11px] text-slate-600 font-medium">
                          প্যাক/ওজন: {item.weightOrQuantity}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-slate-900 border-r border-slate-300">
                      {toStgBanglaDigits(item.quantity)} পিস
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 border-r border-slate-300 tabular-nums">
                      ৳{formatStgAmount(item.unitMainPriceBdt)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-extrabold text-slate-950 tabular-nums">
                      ৳{formatStgAmount(item.lineMainPriceTotalBdt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* C. Memo Summary & Courier Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pt-1">
          {/* Left 6 cols: Order Lifecycle & Courier Summary */}
          <div className="lg:col-span-6 space-y-3">
            {/* Lifecycle Steps Indicator */}
            <div className="p-3.5 rounded-lg border border-slate-300 bg-slate-50/70 space-y-2">
              <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                অর্ডার প্রসেসিং ধাপ (Order Lifecycle)
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-[11px] font-bold text-center">
                {[
                  { key: 'pending', label: '1. Pending', bn: 'পেন্ডিং' },
                  { key: 'processing', label: '2. Processing', bn: 'প্রক্রিয়াধীন' },
                  { key: 'shipped', label: '3. Shipped', bn: 'কুরিয়ারে' },
                  { key: 'delivered', label: '4. Completed', bn: 'সম্পন্ন' },
                ].map((step) => {
                  const statusOrder = ['pending', 'processing', 'shipped', 'delivered'];
                  const normalizedCurrent =
                    order.status === 'confirmed' ? 'processing' : order.status;
                  const currentIdx = statusOrder.indexOf(normalizedCurrent);
                  const stepIdx = statusOrder.indexOf(step.key);
                  const isActive =
                    order.status !== 'cancelled' && currentIdx >= stepIdx && currentIdx !== -1;
                  const isCurrent = normalizedCurrent === step.key;

                  return (
                    <div
                      key={step.key}
                      className={`p-2 rounded-md border ${
                        isCurrent
                          ? 'bg-slate-900 text-white border-slate-900'
                          : isActive
                          ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                          : 'bg-white text-slate-400 border-slate-200'
                      }`}
                    >
                      <div>{step.label}</div>
                      <div className="text-[10px] opacity-90">{step.bn}</div>
                    </div>
                  );
                })}
              </div>
              {order.status === 'cancelled' && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-md">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>এই অর্ডারটি বাতিল (Cancelled) করা হয়েছে।</span>
                </div>
              )}
            </div>

            {/* Courier Summary on Memo */}
            <div className="p-3.5 rounded-lg border border-slate-300 bg-white space-y-1.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-slate-800" />
                  <span>কুরিয়ার ও পার্সেল ট্র্যাকিং তথ্য</span>
                </span>
                {order.courierStatus && (
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[11px] border border-slate-300">
                    {order.courierStatus}
                  </span>
                )}
              </div>

              {order.courierName || hasValidTrackingUrl ? (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Courier Company:</span>
                    <span className="font-extrabold text-slate-950">
                      {order.courierName || 'নির্ধারিত কুরিয়ার'}
                    </span>
                  </div>
                  {order.courierTrackingId && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Tracking / Consignment ID:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {order.courierTrackingId}
                      </span>
                    </div>
                  )}
                  {order.courierBookingDate && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Courier Booking Date:</span>
                      <span className="font-semibold text-slate-900">
                        {order.courierBookingDate}
                      </span>
                    </div>
                  )}
                  {hasValidTrackingUrl ? (
                    <div className="pt-2">
                      <a
                        href={trackingValidation.normalizedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 w-full px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow-2xs transition-colors"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Track Your Parcel (পার্সেল ট্র্যাক করুন)</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic pt-1">
                      কুরিয়ার তথ্য এখনো যুক্ত করা হয়নি
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 font-medium py-1">
                  কুরিয়ার তথ্য এখনো যুক্ত করা হয়নি
                </p>
              )}

              {/* Admin Note is STRICTLY rendered ONLY when isAdminView === true */}
              {isAdminView && order.adminNote && (
                <div className="mt-2 pt-2 border-t border-amber-200 bg-amber-50/80 px-2.5 py-2 rounded text-xs text-amber-950">
                  <span className="font-extrabold">Admin Note (শুধু অ্যাডমিনের জন্য):</span>{' '}
                  {order.adminNote}
                </div>
              )}
            </div>
          </div>

          {/* Right 6 cols: C. Memo Summary Table */}
          <div className="lg:col-span-6">
            <div className="rounded-lg border-2 border-slate-900 bg-white p-4 space-y-2 text-xs sm:text-sm">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200 pb-1.5">
                মেমো সারসংক্ষেপ (Memo Summary)
              </div>

              <div className="flex justify-between items-center py-1 border-b border-slate-100">
                <span className="text-slate-700 font-semibold">মোট পণ্য সংখ্যা:</span>
                <span className="font-extrabold text-slate-950">
                  {toStgBanglaDigits(order.totalQuantity)} পিস
                </span>
              </div>

              <div className="flex justify-between items-center py-1 border-b border-slate-100">
                <span className="text-slate-700 font-semibold">মোট পণ্যমূল্য (Main Price):</span>
                <span className="font-mono font-bold text-slate-950 tabular-nums">
                  ৳{formatStgAmount(order.totalMainPriceBdt)}
                </span>
              </div>

              {order.projectId === 'stg_wholesale' ? (
                <>
                  <div className="flex justify-between items-center py-1 border-b border-slate-100 text-amber-900">
                    <span className="font-bold">
                      হোলসেল অতিরিক্ত পণ্যের মূল্য (+{toStgBanglaDigits(order.wholesaleBonusRatePercent)}% পণ্য বোনাস):
                    </span>
                    <span className="font-mono font-extrabold tabular-nums">
                      +৳{formatStgAmount(order.wholesaleBonusProductValueBdt)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-slate-100 text-emerald-800">
                    <span className="font-extrabold">মোট প্রাপ্য পণ্যের মূল্য:</span>
                    <span className="font-mono font-extrabold tabular-nums">
                      ৳{formatStgAmount(order.totalReceivableProductValueBdt)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between items-center py-1 border-b border-slate-100 text-emerald-800">
                  <span className="font-bold">
                    প্রযোজ্য Discount ({toStgBanglaDigits(order.discountRatePercent)}% সাশ্রয়):
                  </span>
                  <span className="font-mono font-extrabold tabular-nums">
                    −৳{formatStgAmount(order.discountAmountBdt)}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center py-1 border-b border-slate-200">
                <span className="text-slate-700 font-semibold">
                  ডেলিভারি চার্জ (Delivery Charge):
                </span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {deliveryCharge > 0 ? `৳${formatStgAmount(deliveryCharge)}` : '৳০'}
                </span>
              </div>

              <div className="flex justify-between items-center pt-2 text-sm sm:text-base font-extrabold text-slate-950">
                <span>সর্বমোট হিসাব (চূড়ান্ত প্রদেয়):</span>
                <span className="font-mono text-base sm:text-lg text-red-700 tabular-nums">
                  ৳{formatStgAmount(grandTotalPayable)}
                </span>
              </div>

              {hasPaymentTracking && (
                <div className="mt-2 pt-2.5 border-t border-dashed border-slate-300 space-y-1.5 text-xs">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600 font-semibold">পেমেন্ট অপশন:</span>
                    <span className="font-bold text-slate-900">{paymentOptionLabel}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-slate-600 font-semibold">পেমেন্ট মাধ্যম:</span>
                    <span className="font-bold text-slate-900 text-right">{paymentMethodText}</span>
                  </div>
                  {order.paymentSources && order.paymentSources.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {order.paymentSources.map((src, idx) => (
                        <span
                          key={`${src.method}-${idx}`}
                          className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]"
                        >
                          {src.labelBn}: ৳{formatStgAmount(src.amountBdt)}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5">
                      <div className="text-[11px] font-bold text-emerald-800">এখন পরিশোধিত</div>
                      <div className="font-mono font-extrabold text-emerald-950 tabular-nums">
                        ৳{formatStgAmount(paidNow)}
                      </div>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-1.5 ${
                        courierDue > 0
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-bold ${
                          courierDue > 0 ? 'text-amber-800' : 'text-slate-600'
                        }`}
                      >
                        কুরিয়ারে বকেয়া
                      </div>
                      <div
                        className={`font-mono font-extrabold tabular-nums ${
                          courierDue > 0 ? 'text-amber-950' : 'text-slate-900'
                        }`}
                      >
                        ৳{formatStgAmount(courierDue)}
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-between items-center gap-2 pt-0.5">
                    <span className="text-slate-600 font-semibold">পেমেন্ট স্ট্যাটাস:</span>
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-[11px]">
                      {paymentStatusLabel}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Admin Slot (Status & Courier Form inside Admin Panel) */}
        {children && <div className="pt-3 border-t-2 border-slate-200">{children}</div>}
      </div>
    </div>
  );
};
