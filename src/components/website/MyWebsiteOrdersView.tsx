import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  Lock,
  LogIn,
  RefreshCw,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { AuthSessionState } from '../../types/commerce';
import {
  WEBSITE_ORDER_STATUSES,
  WEBSITE_ORDER_STATUS_LABELS_BN,
  type WebsiteOrderRecord,
  type WebsiteOrderStatus,
} from '../../types/websiteManagement';
import { formatWebsitePriceBdt } from '../../services/websiteManagementService';

interface MyWebsiteOrdersViewProps {
  authSession: AuthSessionState;
  orders: WebsiteOrderRecord[];
  isLoading: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  onRequireLogin: () => void;
  onBackToPackages: () => void;
}

const PROGRESS_STAGES: readonly WebsiteOrderStatus[] = [
  'Pending',
  'Confirmed',
  'In Progress',
  'Completed',
];

function getStatusBadgeStyle(status: WebsiteOrderStatus): string {
  switch (status) {
    case 'Pending':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Confirmed':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'In Progress':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'Completed':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Cancelled':
      return 'bg-rose-50 text-rose-800 border-rose-200';
  }
}

function getStatusIcon(status: WebsiteOrderStatus) {
  switch (status) {
    case 'Pending':
      return <Clock className="w-4 h-4" />;
    case 'Confirmed':
      return <CheckCircle2 className="w-4 h-4" />;
    case 'In Progress':
      return <Wrench className="w-4 h-4" />;
    case 'Completed':
      return <CheckCircle2 className="w-4 h-4" />;
    case 'Cancelled':
      return <XCircle className="w-4 h-4" />;
  }
}

export const MyWebsiteOrdersView: React.FC<MyWebsiteOrdersViewProps> = ({
  authSession,
  orders,
  isLoading,
  errorMessage,
  onRefresh,
  onRequireLogin,
  onBackToPackages,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | WebsiteOrderStatus>('All');

  const isSignedIn =
    authSession.isAuthenticated && !authSession.isTemporaryDemoState && Boolean(authSession.uid);

  // Strict client-side defensive filter matching server/rules ownerUid == authSession.uid
  const ownOrders = useMemo(() => {
    if (!isSignedIn || !authSession.uid) return [];
    return orders.filter((o) => o.ownerUid === authSession.uid);
  }, [orders, isSignedIn, authSession.uid]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'All') return ownOrders;
    return ownOrders.filter((o) => o.status === statusFilter);
  }, [ownOrders, statusFilter]);

  if (!isSignedIn) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 mx-auto flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900 font-display">
              আপনার অর্ডার দেখতে লগইন করুন
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              নিরাপত্তার স্বার্থে প্রত্যেক ব্যবহারকারী কেবল নিজের সাবমিট করা ওয়েবসাইট অর্ডার ও
              বর্তমান স্ট্যাটাস দেখতে পারবেন।
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRequireLogin}
              className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              লগইন করুন
            </button>
            <button
              type="button"
              onClick={onBackToPackages}
              className="min-h-[44px] px-5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-semibold cursor-pointer"
            >
              প্যাকেজসমূহ দেখুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToPackages}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900 mb-1 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            ওয়েবসাইট প্যাকেজসমূহে ফিরে যান
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 font-display tracking-tight">
            আমার ওয়েবসাইট অর্ডার
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            আপনার অর্ডারের স্ট্যাটাস কেবল অ্যাডমিন প্যানেল থেকে আপডেট হয় এবং এখানে রিয়েল-টাইমে
            দেখা যায়।
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          রিফ্রেশ করুন
        </button>
      </div>

      {/* Status Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setStatusFilter('All')}
          className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
            statusFilter === 'All'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
          }`}
        >
          সব ({ownOrders.length})
        </button>
        {WEBSITE_ORDER_STATUSES.map((st) => {
          const count = ownOrders.filter((o) => o.status === st).length;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                statusFilter === st
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {st} ({count})
            </button>
          );
        })}
      </div>

      {/* Loading / Error / Empty / List */}
      {isLoading && ownOrders.length === 0 ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-3"
            >
              <div className="h-5 w-48 bg-slate-200 rounded" />
              <div className="h-4 w-72 bg-slate-100 rounded" />
              <div className="h-12 w-full bg-slate-100 rounded-xl" />
            </div>
          ))}
        </div>
      ) : errorMessage ? (
        <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
          <p className="text-sm text-slate-700">{errorMessage}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 mx-auto flex items-center justify-center">
            <ClipboardList className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900 font-display">
            {ownOrders.length === 0
              ? 'আপনি এখনো কোনো ওয়েবসাইট প্যাকেজ অর্ডার করেননি'
              : `${statusFilter} স্ট্যাটাসে কোনো অর্ডার নেই`}
          </h2>
          <p className="text-sm text-slate-600">
            নতুন ওয়েবসাইট অর্ডার করতে হোমপেজ থেকে পছন্দের প্যাকেজ নির্বাচন করুন।
          </p>
          {ownOrders.length === 0 && (
            <button
              type="button"
              onClick={onBackToPackages}
              className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              প্যাকেজসমূহ দেখুন
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const stageIdx = PROGRESS_STAGES.indexOf(order.status);
            const createdFormatted = order.createdAt
              ? new Date(order.createdAt).toLocaleString('bn-BD', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            return (
              <article
                key={order.orderId}
                className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono-price text-sm font-bold text-slate-900">
                        {order.orderId}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold ${getStatusBadgeStyle(
                          order.status
                        )}`}
                      >
                        {getStatusIcon(order.status)}
                        <span>{WEBSITE_ORDER_STATUS_LABELS_BN[order.status]}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">সাবমিটের সময়: {createdFormatted}</p>
                  </div>

                  <div className="sm:text-right">
                    <span className="text-xs text-slate-500 block">অ্যাডমিন যাচাইকৃত মূল্য</span>
                    <span className="font-mono-price text-lg font-bold text-slate-900">
                      {formatWebsitePriceBdt(order.packagePriceBdt)}
                    </span>
                  </div>
                </div>

                {/* Order Details Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs sm:text-sm">
                  <div>
                    <span className="text-slate-500 block text-xs">প্যাকেজ</span>
                    <span className="font-bold text-slate-900">{order.packageNameSnapshot}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">ব্যবসার নাম ও ধরন</span>
                    <span className="font-semibold text-slate-900">
                      {order.businessName} ({order.businessType})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">গ্রাহকের নাম</span>
                    <span className="font-medium text-slate-800">{order.customerName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-xs">মোবাইল নম্বর</span>
                    <span className="font-mono-price font-medium text-slate-800">
                      {order.mobileNumber}
                    </span>
                  </div>
                </div>

                {/* Progress Milestones (unless Cancelled) */}
                {order.status !== 'Cancelled' ? (
                  <div className="pt-2">
                    <div className="grid grid-cols-4 gap-2">
                      {PROGRESS_STAGES.map((stage, idx) => {
                        const completed = stageIdx >= idx;
                        return (
                          <div key={stage} className="space-y-1.5">
                            <div
                              className={`h-1.5 rounded-full ${
                                completed ? 'bg-blue-700' : 'bg-slate-200'
                              }`}
                            />
                            <span
                              className={`block text-[11px] font-semibold ${
                                completed ? 'text-slate-900' : 'text-slate-400'
                              }`}
                            >
                              {stage}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">
                    এই অর্ডারটি অ্যাডমিন প্যানেল থেকে বাতিল (Cancelled) করা হয়েছে।
                  </div>
                )}

                {order.notes && (
                  <div className="text-xs text-slate-600 bg-[#FAF9F7] rounded-xl px-3.5 py-2.5 border border-slate-200/80">
                    <strong className="text-slate-800">আপনার নোট:</strong> {order.notes}
                  </div>
                )}

                {order.adminNote && (
                  <div className="text-xs text-blue-950 bg-blue-50 rounded-xl px-3.5 py-2.5 border border-blue-200">
                    <strong>অ্যাডমিন আপডেট:</strong> {order.adminNote}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
