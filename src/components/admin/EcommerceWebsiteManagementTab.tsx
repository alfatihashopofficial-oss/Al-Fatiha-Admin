import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  WEBSITE_ORDER_STATUSES,
  WEBSITE_ORDER_STATUS_LABELS_BN,
  type WebsiteOrderRecord,
  type WebsiteOrderStatus,
  type WebsitePackagePublicationStatus,
  type WebsitePackageRecord,
} from '../../types/websiteManagement';
import {
  adminDeleteWebsitePackage,
  adminSaveWebsitePackage,
  adminUpdateWebsiteOrderStatus,
  fetchAllWebsiteOrdersForAdminFromApi,
  fetchAllWebsitePackagesForAdminFromApi,
  formatWebsitePriceBdt,
  subscribeToAllWebsiteOrdersForAdmin,
  subscribeToAllWebsitePackagesForAdmin,
} from '../../services/websiteManagementService';
import { uploadAdminImageAsset } from '../../services/adminService';
import { WebsitePackagePreviewImage } from '../website/WebsitePackagePreviewImage';

interface EcommerceWebsiteManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback?: (type: 'success' | 'error', text: string) => void;
}

interface PackageFormState {
  packageId: string;
  name: string;
  category: string;
  shortDescription: string;
  description: string;
  priceBdt: string;
  thumbnailImage: string;
  previewImages: string[];
  features: string[];
  demoUrl: string;
  deliveryEstimateText: string;
  publicationStatus: WebsitePackagePublicationStatus;
  isEnabled: boolean;
  sortOrder: string;
}

const INITIAL_PACKAGE_FORM: PackageFormState = {
  packageId: '',
  name: '',
  category: 'ই-কমার্স ওয়েবসাইট',
  shortDescription: '',
  description: '',
  priceBdt: '',
  thumbnailImage: '',
  previewImages: [],
  features: [
    'মোবাইল ও ডেস্কটপ রেসপনসিভ ডিজাইন',
    'প্রোডাক্ট ও অর্ডার ম্যানেজমেন্ট অ্যাডমিন প্যানেল',
    'ক্যাশ অন ডেলিভারি ও কুরিয়ার ইন্টিগ্রেশন রেডি',
  ],
  demoUrl: '',
  deliveryEstimateText: '৩-৫ কার্যদিবস',
  publicationStatus: 'published',
  isEnabled: true,
  sortOrder: '1',
};

function getOrderStatusBadgeClasses(status: WebsiteOrderStatus): string {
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

export const EcommerceWebsiteManagementTab: React.FC<
  EcommerceWebsiteManagementTabProps
> = ({ isAuthorizedAdmin, onFeedback }) => {
  const [activeSubTab, setActiveSubTab] = useState<'packages' | 'orders'>(
    'packages'
  );

  // Packages state
  const [packages, setPackages] = useState<WebsitePackageRecord[]>([]);
  const [packagesLoading, setPackagesLoading] = useState<boolean>(true);
  const [packagesError, setPackagesError] = useState<string | null>(null);

  // Orders state
  const [orders, setOrders] = useState<WebsiteOrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'All' | WebsiteOrderStatus
  >('All');
  const [orderSearchQuery, setOrderSearchQuery] = useState<string>('');

  // Package Create/Edit Modal state
  const [isPackageModalOpen, setIsPackageModalOpen] = useState<boolean>(false);
  const [pkgForm, setPkgForm] = useState<PackageFormState>(INITIAL_PACKAGE_FORM);
  const [newFeatureInput, setNewFeatureInput] = useState<string>('');
  const [newPreviewUrlInput, setNewPreviewUrlInput] = useState<string>('');
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false);
  const [isSavingPackage, setIsSavingPackage] = useState<boolean>(false);
  const [packageFormError, setPackageFormError] = useState<string | null>(null);

  // Package Safe Delete Confirmation Modal state
  const [deleteTargetPkg, setDeleteTargetPkg] =
    useState<WebsitePackageRecord | null>(null);
  const [isDeletingPkg, setIsDeletingPkg] = useState<boolean>(false);

  // Order Details & Status Update Modal state
  const [selectedOrder, setSelectedOrder] =
    useState<WebsiteOrderRecord | null>(null);
  const [editOrderStatus, setEditOrderStatus] =
    useState<WebsiteOrderStatus>('Pending');
  const [editAdminNote, setEditAdminNote] = useState<string>('');
  const [editDeveloperNote, setEditDeveloperNote] = useState<string>('');
  const [isUpdatingOrder, setIsUpdatingOrder] = useState<boolean>(false);

  const notify = useCallback(
    (type: 'success' | 'error' | 'info', text: string) => {
      onFeedback?.(type === 'error' ? 'error' : 'success', text);
    },
    [onFeedback]
  );

  // Subscribe to all packages and all orders for Admin
  useEffect(() => {
    if (!isAuthorizedAdmin) return;

    setPackagesLoading(true);
    const unsubPackages = subscribeToAllWebsitePackagesForAdmin(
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

    setOrdersLoading(true);
    const unsubOrders = subscribeToAllWebsiteOrdersForAdmin(
      (items) => {
        setOrders(items);
        setOrdersLoading(false);
        setOrdersError(null);
      },
      (err) => {
        setOrdersLoading(false);
        setOrdersError(err.message);
      }
    );

    return () => {
      unsubPackages();
      unsubOrders();
    };
  }, [isAuthorizedAdmin]);

  const handleManualRefreshPackages = async () => {
    setPackagesLoading(true);
    setPackagesError(null);
    try {
      const list = await fetchAllWebsitePackagesForAdminFromApi();
      setPackages(list);
      notify('info', 'ওয়েবসাইট প্যাকেজ তালিকা রিফ্রেশ করা হয়েছে।');
    } catch (err) {
      setPackagesError(
        err instanceof Error ? err.message : 'প্যাকেজ রিফ্রেশ করা যায়নি।'
      );
    } finally {
      setPackagesLoading(false);
    }
  };

  const handleManualRefreshOrders = async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const list = await fetchAllWebsiteOrdersForAdminFromApi();
      setOrders(list);
      notify('info', 'ওয়েবসাইট অর্ডার তালিকা রিফ্রেশ করা হয়েছে।');
    } catch (err) {
      setOrdersError(
        err instanceof Error ? err.message : 'অর্ডার তালিকা রিফ্রেশ করা যায়নি।'
      );
    } finally {
      setOrdersLoading(false);
    }
  };

  // Open Create Package Modal
  const handleOpenCreatePackage = () => {
    setPkgForm({
      ...INITIAL_PACKAGE_FORM,
      sortOrder: String(packages.length + 1),
    });
    setNewFeatureInput('');
    setNewPreviewUrlInput('');
    setPackageFormError(null);
    setIsPackageModalOpen(true);
  };

  // Open Edit Package Modal
  const handleOpenEditPackage = (pkg: WebsitePackageRecord) => {
    setPkgForm({
      packageId: pkg.packageId,
      name: pkg.name,
      category: pkg.category || 'ই-কমার্স ওয়েবসাইট',
      shortDescription: pkg.shortDescription,
      description: pkg.description,
      priceBdt: String(pkg.priceBdt),
      thumbnailImage: pkg.thumbnailImage || pkg.previewImages[0] || '',
      previewImages: [...pkg.previewImages],
      features: [...pkg.features],
      demoUrl: pkg.demoUrl || '',
      deliveryEstimateText: pkg.deliveryEstimateText || '',
      publicationStatus: pkg.publicationStatus,
      isEnabled: pkg.isEnabled,
      sortOrder: String(pkg.sortOrder || 1),
    });
    setNewFeatureInput('');
    setNewPreviewUrlInput('');
    setPackageFormError(null);
    setIsPackageModalOpen(true);
  };

  // Upload Preview Image File
  const handleUploadPreviewFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploadingImage(true);
    setPackageFormError(null);
    try {
      const uploadedUrl = await uploadAdminImageAsset({
        file,
        folder: 'products',
        targetId: pkgForm.packageId || `webpkg-${Date.now()}`,
      });
      setPkgForm((prev) => {
        const nextPreviews = prev.previewImages.includes(uploadedUrl)
          ? prev.previewImages
          : [...prev.previewImages, uploadedUrl].slice(0, 10);
        return {
          ...prev,
          thumbnailImage: prev.thumbnailImage || uploadedUrl,
          previewImages: nextPreviews,
        };
      });
      notify('success', 'প্রিভিউ ইমেজ সফলভাবে যুক্ত হয়েছে।');
    } catch (err) {
      setPackageFormError(
        err instanceof Error ? err.message : 'ইমেজ আপলোড করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsUploadingImage(false);
    }
  };

  // Add Preview Image URL manually
  const handleAddPreviewUrl = () => {
    const clean = newPreviewUrlInput.trim();
    if (!clean) return;
    setPkgForm((prev) => {
      const nextPreviews = prev.previewImages.includes(clean)
        ? prev.previewImages
        : [...prev.previewImages, clean].slice(0, 10);
      return {
        ...prev,
        thumbnailImage: prev.thumbnailImage || clean,
        previewImages: nextPreviews,
      };
    });
    setNewPreviewUrlInput('');
  };

  const handleRemovePreviewImage = (urlToRemove: string) => {
    setPkgForm((prev) => {
      const nextPreviews = prev.previewImages.filter((u) => u !== urlToRemove);
      const nextThumb =
        prev.thumbnailImage === urlToRemove
          ? nextPreviews[0] || ''
          : prev.thumbnailImage;
      return {
        ...prev,
        thumbnailImage: nextThumb,
        previewImages: nextPreviews,
      };
    });
  };

  // Feature list helpers
  const handleAddFeature = () => {
    const clean = newFeatureInput.trim();
    if (!clean) return;
    if (pkgForm.features.length >= 30) {
      setPackageFormError('সর্বোচ্চ ৩০টি ফিচার যুক্ত করা যাবে।');
      return;
    }
    setPkgForm((prev) => ({
      ...prev,
      features: [...prev.features, clean],
    }));
    setNewFeatureInput('');
  };

  const handleUpdateFeatureText = (idx: number, val: string) => {
    setPkgForm((prev) => {
      const next = [...prev.features];
      next[idx] = val;
      return { ...prev, features: next };
    });
  };

  const handleRemoveFeature = (idx: number) => {
    setPkgForm((prev) => ({
      ...prev,
      features: prev.features.filter((_, i) => i !== idx),
    }));
  };

  // Save (Create or Update) Website Package
  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPackage) return;
    setPackageFormError(null);

    const parsedPrice = Number(pkgForm.priceBdt);
    if (!pkgForm.name.trim() || pkgForm.name.trim().length < 2) {
      setPackageFormError('প্যাকেজের নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
      return;
    }
    if (
      !pkgForm.shortDescription.trim() ||
      pkgForm.shortDescription.trim().length < 2
    ) {
      setPackageFormError('প্যাকেজের সংক্ষিপ্ত বিবরণ লিখুন।');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setPackageFormError('প্যাকেজের মূল্য অবশ্যই ০ টাকার বেশি হতে হবে।');
      return;
    }

    const cleanFeatures = pkgForm.features
      .map((f) => f.trim())
      .filter(Boolean);
    const cleanPreviews = pkgForm.previewImages
      .map((u) => u.trim())
      .filter(Boolean);
    const resolvedThumb =
      pkgForm.thumbnailImage.trim() || cleanPreviews[0] || '';

    setIsSavingPackage(true);
    try {
      const res = await adminSaveWebsitePackage({
        packageId: pkgForm.packageId.trim() || undefined,
        name: pkgForm.name.trim(),
        category: pkgForm.category.trim() || 'ই-কমার্স ওয়েবসাইট',
        shortDescription: pkgForm.shortDescription.trim(),
        description:
          pkgForm.description.trim() || pkgForm.shortDescription.trim(),
        priceBdt: parsedPrice,
        thumbnailImage: resolvedThumb,
        previewImages:
          cleanPreviews.length > 0
            ? cleanPreviews
            : resolvedThumb
            ? [resolvedThumb]
            : [],
        features: cleanFeatures,
        demoUrl: pkgForm.demoUrl.trim() || undefined,
        deliveryEstimateText:
          pkgForm.deliveryEstimateText.trim() || undefined,
        publicationStatus: pkgForm.publicationStatus,
        isEnabled: pkgForm.isEnabled,
        sortOrder: Number(pkgForm.sortOrder) || 1,
      });

      if (!res.ok || !res.package) {
        setPackageFormError(
          res.messageBn || 'প্যাকেজ সংরক্ষণ করতে সমস্যা হয়েছে।'
        );
        return;
      }

      const savedPkg = res.package;
      setPackages((prev) => {
        const filtered = prev.filter(
          (p) => p.packageId !== savedPkg.packageId
        );
        return [...filtered, savedPkg].sort(
          (a, b) => a.sortOrder - b.sortOrder
        );
      });

      setIsPackageModalOpen(false);
      notify('success', res.messageBn);
    } catch (err) {
      setPackageFormError(
        err instanceof Error ? err.message : 'প্যাকেজ সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setIsSavingPackage(false);
    }
  };

  // Quick Toggle Publish / Unpublish
  const handleTogglePackagePublish = async (pkg: WebsitePackageRecord) => {
    const isCurrentlyPublished =
      pkg.publicationStatus === 'published' && pkg.isEnabled;
    const nextStatus: WebsitePackagePublicationStatus = isCurrentlyPublished
      ? 'draft'
      : 'published';
    const nextEnabled = !isCurrentlyPublished;

    const res = await adminSaveWebsitePackage({
      packageId: pkg.packageId,
      name: pkg.name,
      category: pkg.category,
      shortDescription: pkg.shortDescription,
      description: pkg.description,
      priceBdt: pkg.priceBdt,
      thumbnailImage: pkg.thumbnailImage,
      previewImages: pkg.previewImages,
      features: pkg.features,
      demoUrl: pkg.demoUrl,
      deliveryEstimateText: pkg.deliveryEstimateText,
      publicationStatus: nextStatus,
      isEnabled: nextEnabled,
      sortOrder: pkg.sortOrder,
    });

    if (res.ok && res.package) {
      const updated = res.package;
      setPackages((prev) =>
        prev.map((p) => (p.packageId === updated.packageId ? updated : p))
      );
      notify(
        'success',
        nextEnabled
          ? `প্যাকেজ "${pkg.name}" পাবলিশ করা হয়েছে।`
          : `প্যাকেজ "${pkg.name}" আনপাবলিশ (Draft) করা হয়েছে।`
      );
    } else {
      notify('error', res.messageBn || 'স্ট্যাটাস পরিবর্তন করা যায়নি।');
    }
  };

  // Safe Delete Package
  const handleConfirmDeletePackage = async () => {
    if (!deleteTargetPkg || isDeletingPkg) return;
    setIsDeletingPkg(true);
    try {
      const res = await adminDeleteWebsitePackage(deleteTargetPkg.packageId);
      if (res.ok) {
        setPackages((prev) =>
          prev.filter((p) => p.packageId !== deleteTargetPkg.packageId)
        );
        notify('success', res.messageBn);
        setDeleteTargetPkg(null);
      } else {
        notify('error', res.messageBn || 'প্যাকেজ মুছে ফেলা যায়নি।');
      }
    } finally {
      setIsDeletingPkg(false);
    }
  };

  // Open Order Details & Status Update Modal
  const handleOpenOrderModal = (order: WebsiteOrderRecord) => {
    setSelectedOrder(order);
    setEditOrderStatus(order.status);
    setEditAdminNote(order.adminNote || '');
    setEditDeveloperNote(order.assignedDeveloperNote || '');
  };

  // Save Order Status Update
  const handleSaveOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || isUpdatingOrder) return;
    setIsUpdatingOrder(true);
    try {
      const res = await adminUpdateWebsiteOrderStatus({
        orderId: selectedOrder.orderId,
        status: editOrderStatus,
        adminNote: editAdminNote.trim(),
        assignedDeveloperNote: editDeveloperNote.trim(),
      });

      if (res.ok && res.order) {
        const updated = res.order;
        setOrders((prev) =>
          prev.map((o) => (o.orderId === updated.orderId ? updated : o))
        );
        setSelectedOrder(updated);
        notify('success', res.messageBn);
      } else {
        notify('error', res.messageBn || 'অর্ডারের স্ট্যাটাস পরিবর্তন করা যায়নি।');
      }
    } finally {
      setIsUpdatingOrder(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'All' && o.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      const hay = `${o.orderId} ${o.customerName} ${o.mobileNumber} ${o.email || ''} ${o.businessName} ${o.businessType} ${o.packageNameSnapshot}`.toLowerCase();
      return hay.includes(q);
    });
  }, [orders, orderStatusFilter, orderSearchQuery]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center">
        <p className="text-sm font-semibold text-rose-700">
          শুধুমাত্র অনুমোদিত সুপার অ্যাডমিন এই সেকশনটি পরিচালনা করতে পারবেন।
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tab Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-blue-700" />
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              E-commerce Website Management
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-600">
            হোমপেজের ১৪ নম্বর শর্টকাট (`/services/ecommerce-website`)-এর সকল ওয়েবসাইট প্যাকেজ,
            মূল্য নির্ধারণ এবং গ্রাহক অর্ডার এখান থেকে নিয়ন্ত্রণ করুন।
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('packages')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'packages'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>ওয়েবসাইট প্যাকেজ ({packages.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('orders')}
            className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'orders'
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>সব ওয়েবসাইট অর্ডার ({orders.length})</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: WEBSITE PACKAGES MANAGEMENT */}
      {activeSubTab === 'packages' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                ওয়েবসাইট প্যাকেজ তালিকা
              </h3>
              <p className="text-xs text-slate-500">
                প্রকাশিত (Published) প্যাকেজগুলো সরাসরি `/services/ecommerce-website` পেজে প্রদর্শিত হবে।
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleManualRefreshPackages}
                disabled={packagesLoading}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${packagesLoading ? 'animate-spin' : ''}`}
                />
                <span>রিফ্রেশ</span>
              </button>

              <button
                type="button"
                onClick={handleOpenCreatePackage}
                className="min-h-[40px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>নতুন ওয়েবসাইট প্যাকেজ তৈরি করুন</span>
              </button>
            </div>
          </div>

          {packagesError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
              <span>{packagesError}</span>
              <button
                type="button"
                onClick={handleManualRefreshPackages}
                className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-semibold cursor-pointer"
              >
                আবার চেষ্টা করুন
              </button>
            </div>
          )}

          {packagesLoading && packages.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl border border-slate-200 p-5 animate-pulse space-y-3"
                >
                  <div className="aspect-video bg-slate-200 rounded-xl" />
                  <div className="h-5 w-2/3 bg-slate-200 rounded" />
                  <div className="h-4 w-full bg-slate-100 rounded" />
                </div>
              ))}
            </div>
          ) : packages.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <LayoutGrid className="w-8 h-8 text-slate-400 mx-auto" />
              <h4 className="text-base font-bold text-slate-900">
                এখনো কোনো ওয়েবসাইট প্যাকেজ তৈরি করা হয়নি
              </h4>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                গ্রাহকদের জন্য প্রথম ই-কমার্স ওয়েবসাইট প্যাকেজ তৈরি করতে নিচের বাটনে ক্লিক করুন।
              </p>
              <button
                type="button"
                onClick={handleOpenCreatePackage}
                className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>প্যাকেজ তৈরি করুন</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {packages.map((pkg) => {
                const isLive =
                  pkg.publicationStatus === 'published' && pkg.isEnabled;
                return (
                  <div
                    key={pkg.packageId}
                    className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      <div className="relative">
                        <WebsitePackagePreviewImage
                          src={pkg.thumbnailImage || pkg.previewImages[0]}
                          alt={pkg.name}
                          packageName={pkg.name}
                        />
                        <div className="absolute top-3 right-3">
                          <span
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold border ${
                              isLive
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isLive ? 'Published (Live)' : 'Unpublished (Draft)'}
                          </span>
                        </div>
                      </div>

                      <div className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            {pkg.category && (
                              <span className="text-[11px] font-semibold text-blue-700 block">
                                {pkg.category}
                              </span>
                            )}
                            <h4 className="text-base font-bold text-slate-900">
                              {pkg.name}
                            </h4>
                          </div>
                          <span className="font-mono-price text-lg font-bold text-slate-900 tabular-nums">
                            {formatWebsitePriceBdt(pkg.priceBdt)}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 line-clamp-2">
                          {pkg.shortDescription}
                        </p>

                        <div className="text-[11px] text-slate-500 flex items-center gap-2">
                          <span>ফিচার: {pkg.features.length}টি</span>
                          <span>·</span>
                          <span>প্রিভিউ ছবি: {pkg.previewImages.length}টি</span>
                        </div>
                      </div>
                    </div>

                    <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleTogglePackagePublish(pkg)}
                        className={`min-h-[36px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          isLive
                            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                        }`}
                      >
                        {isLive ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Unpublish</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditPackage(pkg)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>সম্পাদনা</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteTargetPkg(pkg)}
                          aria-label={`Delete ${pkg.name}`}
                          className="min-h-[36px] px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ALL WEBSITE ORDERS MANAGEMENT */}
      {activeSubTab === 'orders' && (
        <div className="space-y-5">
          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'মোট অর্ডার', count: orders.length },
              {
                label: 'Pending',
                count: orders.filter((o) => o.status === 'Pending').length,
              },
              {
                label: 'Confirmed',
                count: orders.filter((o) => o.status === 'Confirmed').length,
              },
              {
                label: 'In Progress',
                count: orders.filter((o) => o.status === 'In Progress').length,
              },
              {
                label: 'Completed',
                count: orders.filter((o) => o.status === 'Completed').length,
              },
              {
                label: 'Cancelled',
                count: orders.filter((o) => o.status === 'Cancelled').length,
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-white rounded-xl border border-slate-200 p-3.5"
              >
                <span className="text-[11px] font-medium text-slate-500 block">
                  {stat.label}
                </span>
                <span className="font-mono-price text-xl font-bold text-slate-900 tabular-nums">
                  {stat.count}
                </span>
              </div>
            ))}
          </div>

          {/* Filter & Search Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
              <button
                type="button"
                onClick={() => setOrderStatusFilter('All')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                  orderStatusFilter === 'All'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                সব ({orders.length})
              </button>
              {WEBSITE_ORDER_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setOrderStatusFilter(st)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                    orderStatusFilter === st
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st} ({orders.filter((o) => o.status === st).length})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder="অর্ডার আইডি, নাম, মোবাইল..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="button"
                onClick={handleManualRefreshOrders}
                disabled={ordersLoading}
                className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`}
                />
                <span>রিফ্রেশ</span>
              </button>
            </div>
          </div>

          {ordersError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800">
              {ordersError}
            </div>
          )}

          {ordersLoading && orders.length === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="bg-white rounded-xl border border-slate-200 p-5 animate-pulse h-24"
                />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
              <h4 className="text-sm font-bold text-slate-900">
                কোনো ওয়েবসাইট অর্ডার পাওয়া যায়নি
              </h4>
              <p className="text-xs text-slate-500">
                গ্রাহকরা `/services/ecommerce-website` থেকে অর্ডার সাবমিট করলে এখানে প্রদর্শিত হবে।
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Order ID & তারিখ</th>
                      <th className="py-3 px-4">Customer Info</th>
                      <th className="py-3 px-4">Business Info</th>
                      <th className="py-3 px-4">Selected Package</th>
                      <th className="py-3 px-4">Price</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.map((order) => (
                      <tr
                        key={order.orderId}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-4 align-top">
                          <span className="font-mono-price font-bold text-slate-900 block tabular-nums">
                            {order.orderId}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {order.createdAt
                              ? new Date(order.createdAt).toLocaleString(
                                  'bn-BD',
                                  {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  }
                                )
                              : '—'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span className="font-semibold text-slate-900 block">
                            {order.customerName}
                          </span>
                          <span className="font-mono-price text-slate-700 block tabular-nums">
                            {order.mobileNumber}
                          </span>
                          {(order.email || order.ownerEmail) && (
                            <span className="text-[11px] text-slate-500 block">
                              {order.email || order.ownerEmail}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span className="font-semibold text-slate-900 block">
                            {order.businessName}
                          </span>
                          <span className="text-[11px] text-slate-600 block">
                            {order.businessType}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span className="font-semibold text-slate-900 block">
                            {order.packageNameSnapshot}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            ID: {order.packageId}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top font-mono-price font-bold text-slate-900 tabular-nums">
                          {formatWebsitePriceBdt(order.packagePriceBdt)}
                        </td>
                        <td className="py-3.5 px-4 align-top">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md border text-[11px] font-semibold ${getOrderStatusBadgeClasses(
                              order.status
                            )}`}
                          >
                            {order.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 align-top text-right">
                          <button
                            type="button"
                            onClick={() => handleOpenOrderModal(order)}
                            className="min-h-[34px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            বিস্তারিত ও স্ট্যাটাস
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: CREATE / EDIT WEBSITE PACKAGE */}
      {isPackageModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl my-auto overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {pkgForm.packageId
                    ? 'ওয়েবসাইট প্যাকেজ সম্পাদনা করুন'
                    : 'নতুন ওয়েবসাইট প্যাকেজ তৈরি করুন'}
                </h3>
                <p className="text-xs text-slate-500">
                  প্যাকেজের নাম, বিবরণ, প্রিভিউ ছবি, ফিচার এবং মূল্য নির্ধারণ করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPackageModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSavePackage}
              className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto space-y-4 text-xs sm:text-sm"
            >
              {packageFormError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{packageFormError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Package Name (প্যাকেজের নাম) *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={pkgForm.name}
                    onChange={(e) =>
                      setPkgForm((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder="যেমন: প্রিমিয়াম ই-কমার্স ওয়েবসাইট প্যাকেজ"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Package Price in BDT (প্যাকেজ মূল্য) *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={50000000}
                    value={pkgForm.priceBdt}
                    onChange={(e) =>
                      setPkgForm((p) => ({ ...p, priceBdt: e.target.value }))
                    }
                    placeholder="যেমন: 15000"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono-price text-xs sm:text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ক্যাটাগরি
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={pkgForm.category}
                    onChange={(e) =>
                      setPkgForm((p) => ({ ...p, category: e.target.value }))
                    }
                    placeholder="যেমন: ফ্যাশন ও রিটেল"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ডেলিভারি সময়
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={pkgForm.deliveryEstimateText}
                    onChange={(e) =>
                      setPkgForm((p) => ({
                        ...p,
                        deliveryEstimateText: e.target.value,
                      }))
                    }
                    placeholder="যেমন: ৩-৫ কার্যদিবস"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    পাবলিশ স্ট্যাটাস
                  </label>
                  <select
                    value={
                      pkgForm.publicationStatus === 'published' &&
                      pkgForm.isEnabled
                        ? 'published'
                        : 'draft'
                    }
                    onChange={(e) => {
                      const publish = e.target.value === 'published';
                      setPkgForm((p) => ({
                        ...p,
                        publicationStatus: publish ? 'published' : 'draft',
                        isEnabled: publish,
                      }));
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
                  >
                    <option value="published">Published (প্রকাশিত)</option>
                    <option value="draft">Unpublished (খসড়া / নিষ্ক্রিয়)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সংক্ষিপ্ত বিবরণ (Short Description) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={400}
                  value={pkgForm.shortDescription}
                  onChange={(e) =>
                    setPkgForm((p) => ({
                      ...p,
                      shortDescription: e.target.value,
                    }))
                  }
                  placeholder="কার্ডে প্রদর্শনের জন্য ১-২ লাইনের সংক্ষিপ্ত বিবরণ"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  বিস্তারিত বিবরণ (Full Package Description) *
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={5000}
                  value={pkgForm.description}
                  onChange={(e) =>
                    setPkgForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="প্যাকেজের বিস্তারিত বিবরণ..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              {/* Preview Images Management */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-blue-700" />
                    <span>Website Preview Images (প্রিভিউ ছবি যোগ ও পরিবর্তন)</span>
                  </label>

                  <label className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    {isUploadingImage ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>ছবি আপলোড করুন</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadPreviewFile}
                      disabled={isUploadingImage}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newPreviewUrlInput}
                    onChange={(e) => setNewPreviewUrlInput(e.target.value)}
                    placeholder="অথবা প্রিভিউ ছবির URL দিন..."
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddPreviewUrl}
                    className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                  >
                    URL যোগ করুন
                  </button>
                </div>

                {pkgForm.previewImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    {pkgForm.previewImages.map((imgUrl, idx) => (
                      <div
                        key={`${imgUrl}-${idx}`}
                        className="relative rounded-lg border border-slate-200 bg-white p-1.5 space-y-1"
                      >
                        <img
                          src={imgUrl}
                          alt={`Preview ${idx + 1}`}
                          className="w-full aspect-video object-cover rounded"
                        />
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPkgForm((p) => ({
                                ...p,
                                thumbnailImage: imgUrl,
                              }))
                            }
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded cursor-pointer ${
                              pkgForm.thumbnailImage === imgUrl
                                ? 'bg-blue-700 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {pkgForm.thumbnailImage === imgUrl
                              ? 'মূল থাম্বনেইল'
                              : 'থাম্বনেইল করুন'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePreviewImage(imgUrl)}
                            className="text-rose-600 hover:text-rose-800 p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Features List Management */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
                <label className="block text-xs font-bold text-slate-800">
                  Features (প্যাকেজের সুবিধাসমূহ যোগ ও সম্পাদনা)
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newFeatureInput}
                    onChange={(e) => setNewFeatureInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddFeature();
                      }
                    }}
                    placeholder="নতুন ফিচার লিখুন..."
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddFeature}
                    className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>ফিচার যোগ করুন</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {pkgForm.features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={feat}
                        onChange={(e) =>
                          handleUpdateFeatureText(idx, e.target.value)
                        }
                        className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveFeature(idx)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsPackageModalOpen(false)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingPackage}
                  className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isSavingPackage ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>প্যাকেজ সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: SAFE PACKAGE DELETE CONFIRMATION */}
      {deleteTargetPkg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              ওয়েবসাইট প্যাকেজ মুছে ফেলতে চান?
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              আপনি কি নিশ্চিতভাবে <strong>"{deleteTargetPkg.name}"</strong> প্যাকেজটি
              ডিলিট করতে চান? এটি স্টোরফ্রন্ট থেকে মুছে যাবে, তবে ইতিমধ্যে সাবমিট হওয়া সকল
              গ্রাহকের Order History ও মূল্যের স্ন্যাপশট সম্পূর্ণ অক্ষত থাকবে।
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTargetPkg(null)}
                disabled={isDeletingPkg}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePackage}
                disabled={isDeletingPkg}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isDeletingPkg ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>নিরাপদভাবে ডিলিট করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: ORDER DETAILS & STATUS CHANGE */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full my-auto overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ওয়েবসাইট অর্ডার বিস্তারিত ও স্ট্যাটাস পরিবর্তন
                </h3>
                <p className="font-mono-price text-xs text-slate-600">
                  Order ID: <strong>{selectedOrder.orderId}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveOrderStatus}
              className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto space-y-4 text-xs sm:text-sm"
            >
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    গ্রাহকের নাম (Customer Name)
                  </span>
                  <span className="font-bold text-slate-900">
                    {selectedOrder.customerName}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    মোবাইল নম্বর (Mobile Number)
                  </span>
                  <span className="font-mono-price font-bold text-blue-700 tabular-nums">
                    {selectedOrder.mobileNumber}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    ইমেইল ঠিকানা
                  </span>
                  <span className="font-medium text-slate-800">
                    {selectedOrder.email || selectedOrder.ownerEmail || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    Customer UID
                  </span>
                  <span className="font-mono text-[11px] text-slate-600">
                    {selectedOrder.ownerUid}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    ব্যবসার নাম (Business Name)
                  </span>
                  <span className="font-semibold text-slate-900">
                    {selectedOrder.businessName}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    ব্যবসার ক্যাটাগরি (Category)
                  </span>
                  <span className="font-semibold text-slate-900">
                    {selectedOrder.businessType}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    নির্বাচিত প্যাকেজ
                  </span>
                  <span className="font-bold text-slate-900">
                    {selectedOrder.packageNameSnapshot}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block">
                    লককৃত প্যাকেজ মূল্য
                  </span>
                  <span className="font-mono-price font-bold text-emerald-700 tabular-nums">
                    {formatWebsitePriceBdt(selectedOrder.packagePriceBdt)}
                  </span>
                </div>
              </div>

              {selectedOrder.notes && (
                <div className="rounded-xl bg-amber-50/60 border border-amber-200 p-3.5 space-y-1">
                  <span className="text-[11px] font-bold text-amber-900 block">
                    ওয়েবসাইটের প্রয়োজনীয় বিবরণ ও অতিরিক্ত রিকোয়ারমেন্ট:
                  </span>
                  <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                    {selectedOrder.notes}
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  Order Status পরিবর্তন করুন *
                </label>
                <select
                  value={editOrderStatus}
                  onChange={(e) =>
                    setEditOrderStatus(e.target.value as WebsiteOrderStatus)
                  }
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                >
                  {WEBSITE_ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st} — {WEBSITE_ORDER_STATUS_LABELS_BN[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  গ্রাহকের জন্য অ্যাডমিন আপডেট নোট (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={editAdminNote}
                  onChange={(e) => setEditAdminNote(e.target.value)}
                  placeholder="গ্রাহক তার অর্ডার ট্র্যাকিং পেজে এই নোটটি দেখতে পাবেন..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ইন্টারনাল ডেভেলপার নোট (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={editDeveloperNote}
                  onChange={(e) => setEditDeveloperNote(e.target.value)}
                  placeholder="ডেভেলপার অ্যাসাইনমেন্ট বা সার্ভার সেটআপ নোট..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs sm:text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingOrder}
                  className="min-h-[40px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isUpdatingOrder ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>স্ট্যাটাস আপডেট করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
