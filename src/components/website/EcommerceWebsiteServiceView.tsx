import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ClipboardList, Globe, LayoutGrid } from 'lucide-react';
import type { AuthSessionState, KnownRoutePath } from '../../types/commerce';
import type {
  WebsiteOrderRecord,
  WebsitePackageRecord,
} from '../../types/websiteManagement';
import {
  fetchMyWebsiteOrdersFromApi,
  fetchPublishedWebsitePackagesFromApi,
  subscribeToMyWebsiteOrders,
  subscribeToPublishedWebsitePackages,
} from '../../services/websiteManagementService';
import { WebsiteStoreHomepage } from './WebsiteStoreHomepage';
import { WebsitePackageDetailsView } from './WebsitePackageDetailsView';
import { MyWebsiteOrdersView } from './MyWebsiteOrdersView';
import { WebsiteOrderModal } from './WebsiteOrderModal';

interface EcommerceWebsiteServiceViewProps {
  authSession: AuthSessionState;
  onNavigate: (path: KnownRoutePath) => void;
  onGoogleQuickSignIn: () => Promise<void>;
  onRequireLogin: () => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export const EcommerceWebsiteServiceView: React.FC<
  EcommerceWebsiteServiceViewProps
> = ({
  authSession,
  onNavigate,
  onGoogleQuickSignIn,
  onRequireLogin,
  onShowToast,
}) => {
  const [subView, setSubView] = useState<'packages' | 'details' | 'my-orders'>(
    'packages'
  );
  const [packages, setPackages] = useState<WebsitePackageRecord[]>([]);
  const [packagesLoading, setPackagesLoading] = useState<boolean>(true);
  const [packagesError, setPackagesError] = useState<string | null>(null);

  const [selectedDetailsPkg, setSelectedDetailsPkg] =
    useState<WebsitePackageRecord | null>(null);
  const [orderModalPkg, setOrderModalPkg] =
    useState<WebsitePackageRecord | null>(null);

  const [myOrders, setMyOrders] = useState<WebsiteOrderRecord[]>([]);
  const [myOrdersLoading, setMyOrdersLoading] = useState<boolean>(false);
  const [myOrdersError, setMyOrdersError] = useState<string | null>(null);

  const isSignedIn =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    Boolean(authSession.uid);

  // Subscribe to published & enabled website packages once auth initialization completes
  useEffect(() => {
    if (!authSession.isAuthReady) {
      return;
    }
    setPackagesLoading(true);
    setPackagesError(null);
    const unsub = subscribeToPublishedWebsitePackages(
      (items) => {
        setPackages(items);
        setPackagesLoading(false);
        setPackagesError(null);
      },
      (err) => {
        setPackagesLoading(false);
        setPackagesError(err.message);
      }
    );
    return () => unsub();
  }, [authSession.isAuthReady]);

  // Keep selectedDetailsPkg & orderModalPkg synced with live price/status updates from Admin
  useEffect(() => {
    if (selectedDetailsPkg) {
      const updated = packages.find(
        (p) => p.packageId === selectedDetailsPkg.packageId
      );
      if (updated) {
        setSelectedDetailsPkg(updated);
      }
    }
    if (orderModalPkg) {
      const updated = packages.find(
        (p) => p.packageId === orderModalPkg.packageId
      );
      if (updated) {
        setOrderModalPkg(updated);
      }
    }
  }, [packages, selectedDetailsPkg, orderModalPkg]);

  // Subscribe to signed-in user's own website orders once auth is ready
  useEffect(() => {
    if (!authSession.isAuthReady) {
      return;
    }
    if (!isSignedIn || !authSession.uid) {
      setMyOrders([]);
      setMyOrdersLoading(false);
      setMyOrdersError(null);
      return;
    }

    setMyOrdersLoading(true);
    setMyOrdersError(null);
    const unsub = subscribeToMyWebsiteOrders(
      authSession.uid,
      (orders) => {
        setMyOrders(orders);
        setMyOrdersLoading(false);
        setMyOrdersError(null);
      },
      (err) => {
        setMyOrdersLoading(false);
        setMyOrdersError(err.message);
      }
    );
    return () => unsub();
  }, [authSession.isAuthReady, isSignedIn, authSession.uid]);

  const handleRetryPackages = useCallback(async () => {
    setPackagesLoading(true);
    setPackagesError(null);
    try {
      const items = await fetchPublishedWebsitePackagesFromApi();
      setPackages(items);
    } catch (err) {
      setPackagesError(
        err instanceof Error
          ? err.message
          : 'প্যাকেজ তালিকা লোড করতে সমস্যা হয়েছে।'
      );
    } finally {
      setPackagesLoading(false);
    }
  }, []);

  const handleRefreshMyOrders = useCallback(async () => {
    if (!isSignedIn) return;
    setMyOrdersLoading(true);
    setMyOrdersError(null);
    try {
      const items = await fetchMyWebsiteOrdersFromApi();
      setMyOrders(items);
    } catch (err) {
      setMyOrdersError(
        err instanceof Error
          ? err.message
          : 'অর্ডার তালিকা রিফ্রেশ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setMyOrdersLoading(false);
    }
  }, [isSignedIn]);

  const handleSelectDetails = useCallback((pkg: WebsitePackageRecord) => {
    setSelectedDetailsPkg(pkg);
    setSubView('details');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleStartOrder = useCallback((pkg: WebsitePackageRecord) => {
    setOrderModalPkg(pkg);
  }, []);

  const handleOrderCreated = useCallback(
    (createdOrder: WebsiteOrderRecord) => {
      setMyOrders((prev) => [
        createdOrder,
        ...prev.filter((o) => o.orderId !== createdOrder.orderId),
      ]);
      onShowToast?.(
        'success',
        `আপনার ওয়েবসাইট অর্ডার (${createdOrder.orderId}) সফলভাবে সাবমিট হয়েছে!`
      );
    },
    [onShowToast]
  );

  return (
    <div className="min-h-[70vh] bg-[#FAF9F7] pb-12">
      {/* Contextual Service Sub-Navigation Bar inside Al Fatiha Dropshipping Platform */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>হোমে ফিরুন</span>
            </button>

            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-sm sm:text-base font-bold text-slate-900 leading-tight">
                  E-commerce Website Service
                </h1>
                <p className="text-[11px] text-slate-500">
                  অনলাইন শপ ও ই-কমার্স ওয়েবসাইট প্যাকেজ অর্ডারিং মডিউল
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSubView('packages');
                setSelectedDetailsPkg(null);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'packages' || subView === 'details'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>ওয়েবসাইট প্যাকেজসমূহ</span>
            </button>

            <button
              type="button"
              onClick={() => setSubView('my-orders')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'my-orders'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>আমার অর্ডার ({myOrders.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {subView === 'packages' && (
        <WebsiteStoreHomepage
          packages={packages}
          isLoading={packagesLoading}
          errorMessage={packagesError}
          onRetryLoad={handleRetryPackages}
          onSelectDetails={handleSelectDetails}
          onStartOrder={handleStartOrder}
          onNavigateMyOrders={() => setSubView('my-orders')}
        />
      )}

      {subView === 'details' && (
        <WebsitePackageDetailsView
          pkg={selectedDetailsPkg}
          isLoading={packagesLoading}
          onBack={() => {
            setSubView('packages');
            setSelectedDetailsPkg(null);
          }}
          onStartOrder={handleStartOrder}
        />
      )}

      {subView === 'my-orders' && (
        <MyWebsiteOrdersView
          authSession={authSession}
          orders={myOrders}
          isLoading={myOrdersLoading}
          errorMessage={myOrdersError}
          onRefresh={handleRefreshMyOrders}
          onRequireLogin={onRequireLogin}
          onBackToPackages={() => setSubView('packages')}
        />
      )}

      {/* Order Form & Pre-Submit Summary Modal */}
      {orderModalPkg && (
        <WebsiteOrderModal
          pkg={orderModalPkg}
          authSession={authSession}
          onClose={() => setOrderModalPkg(null)}
          onRequireLogin={() => {
            setOrderModalPkg(null);
            onRequireLogin();
          }}
          onGoogleQuickSignIn={onGoogleQuickSignIn}
          onOrderCreated={handleOrderCreated}
          onGoToMyOrders={() => {
            setOrderModalPkg(null);
            setSubView('my-orders');
          }}
        />
      )}
    </div>
  );
};
