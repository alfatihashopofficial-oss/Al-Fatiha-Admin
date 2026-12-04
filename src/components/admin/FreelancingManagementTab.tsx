import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  FolderKanban,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Monitor,
  PackageCheck,
  Plus,
  Power,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  FreelancingCategory,
  FreelancingCategoryBanner,
  FreelancingCategoryBannerActionType,
  FreelancingItem,
  FreelancingItemAvailability,
  FreelancingOrderInternalNoteRecord,
  FreelancingOrderRecord,
  FreelancingOrderStatus,
  FreelancingPackageOption,
  FreelancingPrivateSecret,
  FreelancingPublicationStatus,
} from '../../types/commerce';
import {
  adminDeleteFreelancingCategory,
  adminDeleteFreelancingCategoryBanner,
  adminDeleteFreelancingItem,
  adminSaveFreelancingCategory,
  adminSaveFreelancingCategoryBanner,
  adminSaveFreelancingItem,
  adminSaveFreelancingOrderInternalNote,
  adminSaveFreelancingPrivateSecret,
  adminSeedStarterFreelancingCatalog,
  adminToggleFreelancingCategoryBannerEnabled,
  adminToggleFreelancingCategoryEnabled,
  adminToggleFreelancingItemEnabled,
  adminToggleFreelancingItemFeatured,
  adminToggleFreelancingItemPublication,
  adminUpdateFreelancingItemAvailability,
  adminUpdateFreelancingItemDisplayOrder,
  adminUpdateFreelancingOrderStatus,
  formatFreelancingOrderDateTime,
  mergeWithCoreFreelancingCategories,
  resolveFreelancingOrderProductImage,
  subscribeToAllFreelancingCategoriesForAdmin,
  subscribeToAllFreelancingItemsForAdmin,
  subscribeToAllFreelancingOrderInternalNotesForAdmin,
  subscribeToAllFreelancingOrdersForAdmin,
  subscribeToAllFreelancingPrivateSecretsForAdmin,
} from '../../services/freelancingService';
import { sanitizeFranchisingSlug } from '../../services/franchisingService';
import { uploadAdminImageAsset } from '../../services/adminService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface FreelancingManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

type FreelancingAdminSubTab = 'items' | 'categories' | 'orders';

const ORDER_STATUS_LABELS: Record<
  FreelancingOrderStatus,
  { labelBn: string; className: string }
> = {
  pending: {
    labelBn: 'Pending (অপেক্ষমাণ)',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    labelBn: 'Confirmed (নিশ্চিত)',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  processing: {
    labelBn: 'Processing (চলমান)',
    className: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  completed: {
    labelBn: 'Completed (সম্পন্ন)',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  cancelled: {
    labelBn: 'Cancelled (বাতিল)',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

const AVAILABILITY_LABELS: Record<
  FreelancingItemAvailability,
  { labelBn: string; className: string }
> = {
  available: {
    labelBn: 'Available',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  limited: {
    labelBn: 'Limited',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  unavailable: {
    labelBn: 'Unavailable',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export const FreelancingManagementTab: React.FC<FreelancingManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const [subTab, setSubTab] = useState<FreelancingAdminSubTab>('items');
  const [categories, setCategories] = useState<FreelancingCategory[]>(() =>
    mergeWithCoreFreelancingCategories([], true)
  );
  const [items, setItems] = useState<FreelancingItem[]>([]);
  const [orders, setOrders] = useState<FreelancingOrderRecord[]>([]);
  const [privateSecretsMap, setPrivateSecretsMap] = useState<
    Record<string, FreelancingPrivateSecret>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);

  // Filters
  const [itemSearch, setItemSearch] = useState('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState<string>('all');
  const [itemPubFilter, setItemPubFilter] = useState<
    'all' | 'published' | 'draft' | 'disabled' | 'featured'
  >('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | FreelancingOrderStatus>('all');
  const [orderProductFilter, setOrderProductFilter] = useState<string>('all');
  const [orderPaymentStatusFilter, setOrderPaymentStatusFilter] = useState<string>('all');
  const [orderDatePreset, setOrderDatePreset] = useState<
    'all' | 'today' | 'last_7_days' | 'last_30_days' | 'custom'
  >('all');
  const [orderCustomDate, setOrderCustomDate] = useState('');
  const [internalOrderNotesMap, setInternalOrderNotesMap] = useState<
    Record<string, FreelancingOrderInternalNoteRecord>
  >({});

  // Item Modal State
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FreelancingItem | null>(null);
  const [itemForm, setItemForm] = useState<{
    categoryId: string;
    name: string;
    shortDescription: string;
    description: string;
    imageUrl: string;
    galleryUrls: string[];
    regularPriceBdt: string;
    sellingPriceBdt: string;
    resellerPriceBdt: string;
    availabilityStatus: FreelancingItemAvailability;
    publicationStatus: FreelancingPublicationStatus;
    enabled: boolean;
    featured: boolean;
    displayOrder: string;
    deliveryNote: string;
    fulfillmentInstructions: string;
    packages: FreelancingPackageOption[];
    // Admin-only private secrets (never exposed to customers/resellers)
    purchasePriceBdt: string;
    supplierName: string;
    supplierCredentialsNote: string;
    internalFulfillmentNote: string;
  }>({
    categoryId: 'flc-cat-digital-products',
    name: '',
    shortDescription: '',
    description: '',
    imageUrl: '',
    galleryUrls: [],
    regularPriceBdt: '',
    sellingPriceBdt: '',
    resellerPriceBdt: '',
    availabilityStatus: 'available',
    publicationStatus: 'published',
    enabled: true,
    featured: false,
    displayOrder: '0',
    deliveryNote: '',
    fulfillmentInstructions: '',
    packages: [],
    purchasePriceBdt: '0',
    supplierName: '',
    supplierCredentialsNote: '',
    internalFulfillmentNote: '',
  });
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [galleryUploadProgress, setGalleryUploadProgress] = useState<number | null>(null);

  // Category Modal State
  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<FreelancingCategory | null>(null);
  const [catForm, setCatForm] = useState({
    nameBn: '',
    nameEn: '',
    slug: '',
    description: '',
    orderIndex: '1',
    enabled: true,
  });
  const [isSavingCat, setIsSavingCat] = useState(false);

  // Category Banner Modal State (Separate Independent Banner per Category)
  const [bannerTargetCat, setBannerTargetCat] = useState<FreelancingCategory | null>(null);
  const [bannerForm, setBannerForm] = useState<{
    imageUrl: string;
    enabled: boolean;
    titleBn: string;
    subtitleBn: string;
    ctaLabelBn: string;
    actionType: FreelancingCategoryBannerActionType;
    actionTarget: string;
  }>({
    imageUrl: '',
    enabled: true,
    titleBn: '',
    subtitleBn: '',
    ctaLabelBn: '',
    actionType: 'none',
    actionTarget: '',
  });
  const [bannerUploadProgress, setBannerUploadProgress] = useState<number | null>(null);
  const [isSavingBanner, setIsSavingBanner] = useState(false);
  const [isDeletingBanner, setIsDeletingBanner] = useState(false);
  const [bannerPreviewViewport, setBannerPreviewViewport] = useState<'desktop' | 'mobile'>(
    'desktop'
  );

  // Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'item'; item: FreelancingItem }
    | { type: 'category'; category: FreelancingCategory }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Order Status Modal State
  const [selectedOrder, setSelectedOrder] = useState<FreelancingOrderRecord | null>(null);
  const [orderNextStatus, setOrderNextStatus] = useState<FreelancingOrderStatus>('pending');
  const [orderCustomerUpdateNote, setOrderCustomerUpdateNote] = useState('');
  const [orderCancelReason, setOrderCancelReason] = useState('');
  const [orderInternalNoteInput, setOrderInternalNoteInput] = useState('');
  const [orderFulfillmentRef, setOrderFulfillmentRef] = useState('');
  const [orderFulfillmentVerified, setOrderFulfillmentVerified] = useState(false);
  const [isUpdatingOrder, setIsUpdatingOrder] = useState(false);
  const [isSavingInternalNoteOnly, setIsSavingInternalNoteOnly] = useState(false);

  const onFeedbackRef = useRef(onFeedback);
  useEffect(() => {
    onFeedbackRef.current = onFeedback;
  }, [onFeedback]);

  useEffect(() => {
    if (!isAuthorizedAdmin) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    let catsDone = false;
    let itemsDone = false;
    const markReady = () => {
      if (catsDone && itemsDone) setIsLoading(false);
    };

    const unsubCats = subscribeToAllFreelancingCategoriesForAdmin(
      (list) => {
        setCategories(list);
        catsDone = true;
        markReady();
      },
      (err) => {
        onFeedbackRef.current('error', err.message);
        catsDone = true;
        markReady();
      }
    );

    const unsubItems = subscribeToAllFreelancingItemsForAdmin(
      (list) => {
        setItems(list);
        itemsDone = true;
        markReady();
      },
      (err) => {
        onFeedbackRef.current('error', err.message);
        itemsDone = true;
        markReady();
      }
    );

    const unsubOrders = subscribeToAllFreelancingOrdersForAdmin(
      (list) => {
        setOrders(list);
      },
      (err) => {
        onFeedbackRef.current('error', err.message);
      }
    );

    const unsubSecrets = subscribeToAllFreelancingPrivateSecretsForAdmin(
      (map) => {
        setPrivateSecretsMap(map);
      },
      () => {
        // Non-blocking if collection is empty
      }
    );

    const unsubOrderInternalNotes = subscribeToAllFreelancingOrderInternalNotesForAdmin(
      (map) => {
        setInternalOrderNotesMap(map);
      },
      () => {
        // Non-blocking if collection is empty or offline
      }
    );

    return () => {
      unsubCats();
      unsubItems();
      unsubOrders();
      unsubSecrets();
      unsubOrderInternalNotes();
    };
  }, [isAuthorizedAdmin]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, FreelancingCategory>();
    for (const c of categories) map.set(c.categoryId, c);
    return map;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (itemCategoryFilter !== 'all' && item.categoryId !== itemCategoryFilter) return false;
      if (
        itemPubFilter === 'published' &&
        (item.publicationStatus !== 'published' || !item.enabled)
      ) {
        return false;
      }
      if (itemPubFilter === 'draft' && item.publicationStatus !== 'draft') return false;
      if (itemPubFilter === 'disabled' && item.enabled !== false) return false;
      if (itemPubFilter === 'featured' && !item.featured) return false;
      if (q) {
        const hay = `${item.name} ${item.categoryName} ${item.shortDescription} ${item.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, itemSearch, itemCategoryFilter, itemPubFilter]);

  const orderFilterProducts = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      map.set(item.itemId, item.name);
    }
    for (const o of orders) {
      if (o.itemId && !map.has(o.itemId)) {
        map.set(o.itemId, o.itemName);
      }
    }
    return Array.from(map.entries()).map(([itemId, name]) => ({ itemId, name }));
  }, [items, orders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    return orders.filter((order) => {
      if (orderStatusFilter !== 'all' && order.status !== orderStatusFilter) return false;
      if (orderProductFilter !== 'all' && order.itemId !== orderProductFilter) return false;
      if (orderPaymentStatusFilter !== 'all') {
        const effectivePayStatus = order.paymentStatus || 'pending_verification';
        if (effectivePayStatus !== orderPaymentStatusFilter) return false;
      }
      if (orderDatePreset !== 'all') {
        const createdMs = new Date(order.createdAt).getTime();
        if (Number.isNaN(createdMs)) return false;
        if (orderDatePreset === 'today' && createdMs < startOfToday) return false;
        if (orderDatePreset === 'last_7_days' && createdMs < startOfToday - 6 * dayMs) return false;
        if (orderDatePreset === 'last_30_days' && createdMs < startOfToday - 29 * dayMs) {
          return false;
        }
        if (orderDatePreset === 'custom' && orderCustomDate) {
          const d = new Date(createdMs);
          const localYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
            2,
            '0'
          )}-${String(d.getDate()).padStart(2, '0')}`;
          if (localYmd !== orderCustomDate) return false;
        }
      }
      if (q) {
        const hay = `${order.orderId} ${order.itemId} ${order.itemName} ${order.customerName} ${order.customerPhone} ${order.ownerName} ${order.ownerEmail} ${order.targetUrlOrAccount} ${order.paymentReference}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    orders,
    orderSearch,
    orderStatusFilter,
    orderProductFilter,
    orderPaymentStatusFilter,
    orderDatePreset,
    orderCustomDate,
  ]);

  const stats = useMemo(() => {
    const publishedCount = items.filter(
      (i) => i.publicationStatus === 'published' && i.enabled
    ).length;
    const featuredCount = items.filter((i) => i.featured).length;
    const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
    const activeBannersCount = categories.filter(
      (c) => c.banner && c.banner.enabled && c.banner.imageUrl
    ).length;
    return {
      categoriesCount: categories.length,
      activeBannersCount,
      itemsCount: items.length,
      publishedCount,
      featuredCount,
      ordersCount: orders.length,
      pendingOrdersCount,
    };
  }, [categories, items, orders]);

  const openCreateItemModal = (defaultCatId?: string) => {
    setEditingItem(null);
    setItemForm({
      categoryId:
        defaultCatId && categories.some((c) => c.categoryId === defaultCatId)
          ? defaultCatId
          : categories[0]?.categoryId || 'flc-cat-digital-products',
      name: '',
      shortDescription: '',
      description: '',
      imageUrl: '',
      galleryUrls: [],
      regularPriceBdt: '',
      sellingPriceBdt: '',
      resellerPriceBdt: '',
      availabilityStatus: 'available',
      publicationStatus: 'published',
      enabled: true,
      featured: false,
      displayOrder: String(items.length + 1),
      deliveryNote: '',
      fulfillmentInstructions: '',
      packages: [],
      purchasePriceBdt: '0',
      supplierName: '',
      supplierCredentialsNote: '',
      internalFulfillmentNote: '',
    });
    setUploadProgress(null);
    setGalleryUploadProgress(null);
    setIsItemModalOpen(true);
  };

  const openEditItemModal = (item: FreelancingItem) => {
    setEditingItem(item);
    const secret = privateSecretsMap[item.itemId];
    setItemForm({
      categoryId: item.categoryId,
      name: item.name,
      shortDescription: item.shortDescription,
      description: item.description,
      imageUrl: item.imageUrl,
      galleryUrls: Array.isArray(item.galleryUrls) ? [...item.galleryUrls] : [],
      regularPriceBdt: String(item.regularPriceBdt),
      sellingPriceBdt: String(item.sellingPriceBdt ?? item.regularPriceBdt),
      resellerPriceBdt: String(item.resellerPriceBdt),
      availabilityStatus: item.availabilityStatus,
      publicationStatus: item.publicationStatus,
      enabled: item.enabled,
      featured: Boolean(item.featured),
      displayOrder: String(item.displayOrder ?? 0),
      deliveryNote: item.deliveryNote || '',
      fulfillmentInstructions: item.fulfillmentInstructions || '',
      packages: Array.isArray(item.packages) ? item.packages.map((p) => ({ ...p })) : [],
      purchasePriceBdt: secret ? String(secret.purchasePriceBdt) : '0',
      supplierName: secret?.supplierName || '',
      supplierCredentialsNote: secret?.supplierCredentialsNote || '',
      internalFulfillmentNote: secret?.internalFulfillmentNote || '',
    });
    setUploadProgress(null);
    setGalleryUploadProgress(null);
    setIsItemModalOpen(true);
  };

  const handleUploadItemImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadProgress(5);
      const url = await uploadAdminImageAsset({
        file,
        folder: 'products',
        targetId: editingItem?.itemId || `flc-${Date.now()}`,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setItemForm((prev) => ({ ...prev, imageUrl: url }));
      onFeedback('success', 'ফ্রিল্যান্সিং সার্ভিস/প্রোডাক্টের মূল ছবি সফলভাবে আপলোড হয়েছে।');
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ছবি আপলোড করতে ব্যর্থ হয়েছে।');
    } finally {
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleUploadGalleryImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (itemForm.galleryUrls.length >= 6) {
      onFeedback('error', 'সর্বোচ্চ ৬টি গ্যালারি ছবি যোগ করা যাবে।');
      return;
    }
    try {
      setGalleryUploadProgress(5);
      const url = await uploadAdminImageAsset({
        file,
        folder: 'products',
        targetId: `${editingItem?.itemId || 'flc'}-gallery-${Date.now()}`,
        onProgress: (pct) => setGalleryUploadProgress(pct),
      });
      setItemForm((prev) => ({
        ...prev,
        galleryUrls: [...prev.galleryUrls, url].slice(0, 6),
      }));
      onFeedback('success', 'গ্যালারি ছবি যোগ করা হয়েছে।');
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'গ্যালারি ছবি আপলোড ব্যর্থ।');
    } finally {
      setGalleryUploadProgress(null);
      e.target.value = '';
    }
  };

  const addPackageRow = () => {
    const nextPkg: FreelancingPackageOption = {
      packageId: `pkg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: '',
      durationLabel: '1 Month',
      regularPriceBdt: Number(itemForm.regularPriceBdt || 500),
      sellingPriceBdt: Number(itemForm.sellingPriceBdt || itemForm.regularPriceBdt || 500),
      resellerPriceBdt: Number(itemForm.resellerPriceBdt || 300),
      enabled: true,
    };
    setItemForm((prev) => ({
      ...prev,
      packages: [...prev.packages, nextPkg],
    }));
  };

  const updatePackageRow = (
    packageId: string,
    patch: Partial<FreelancingPackageOption>
  ) => {
    setItemForm((prev) => ({
      ...prev,
      packages: prev.packages.map((p) => (p.packageId === packageId ? { ...p, ...patch } : p)),
    }));
  };

  const removePackageRow = (packageId: string) => {
    setItemForm((prev) => ({
      ...prev,
      packages: prev.packages.filter((p) => p.packageId !== packageId),
    }));
  };

  const submitItemWithPublicationStatus = async (
    overrideStatus?: FreelancingPublicationStatus
  ) => {
    if (isSavingItem) return;
    const selectedCatId =
      itemForm.categoryId || categories[0]?.categoryId || 'flc-cat-digital-products';
    if (!selectedCatId) {
      onFeedback('error', 'অনুগ্রহ করে আগে একটি ক্যাটাগরি নির্বাচন বা তৈরি করুন।');
      return;
    }
    const cat = categoryNameMap.get(selectedCatId);
    const categoryName = cat
      ? `${cat.nameBn} (${cat.nameEn})`
      : editingItem?.categoryName || 'ডিজিটাল প্রোডাক্টস (Digital Products)';

    const effectivePubStatus = overrideStatus || itemForm.publicationStatus;

    setIsSavingItem(true);
    try {
      const savedItem = await adminSaveFreelancingItem({
        itemId: editingItem?.itemId,
        categoryId: selectedCatId,
        categoryName,
        name: itemForm.name,
        shortDescription: itemForm.shortDescription,
        description: itemForm.description,
        imageUrl: itemForm.imageUrl,
        galleryUrls: itemForm.galleryUrls,
        regularPriceBdt: Number(itemForm.regularPriceBdt || 0),
        sellingPriceBdt: Number(itemForm.sellingPriceBdt || itemForm.regularPriceBdt || 0),
        resellerPriceBdt: Number(itemForm.resellerPriceBdt || 0),
        availabilityStatus: itemForm.availabilityStatus,
        publicationStatus: effectivePubStatus,
        enabled: itemForm.enabled,
        featured: itemForm.featured,
        displayOrder: Number(itemForm.displayOrder || 0),
        deliveryNote: itemForm.deliveryNote,
        fulfillmentInstructions: itemForm.fulfillmentInstructions,
        packages: itemForm.packages.filter((p) => p.label.trim().length > 0),
      });

      setItems((prev) => {
        const without = prev.filter((i) => i.itemId !== savedItem.itemId);
        return [...without, savedItem].sort((a, b) => {
          const ordA = a.displayOrder ?? 9999;
          const ordB = b.displayOrder ?? 9999;
          if (ordA !== ordB) return ordA - ordB;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        });
      });

      const purchasePriceNum = Number(itemForm.purchasePriceBdt || 0);
      const hasSecretData =
        purchasePriceNum > 0 ||
        Boolean(itemForm.supplierName.trim()) ||
        Boolean(itemForm.supplierCredentialsNote.trim()) ||
        Boolean(itemForm.internalFulfillmentNote.trim()) ||
        Boolean(privateSecretsMap[savedItem.itemId]);

      if (hasSecretData) {
        const savedSecret = await adminSaveFreelancingPrivateSecret({
          itemId: savedItem.itemId,
          purchasePriceBdt: purchasePriceNum,
          supplierName: itemForm.supplierName,
          supplierCredentialsNote: itemForm.supplierCredentialsNote,
          internalFulfillmentNote: itemForm.internalFulfillmentNote,
        });
        setPrivateSecretsMap((prev) => ({
          ...prev,
          [savedItem.itemId]: savedSecret,
        }));
      }

      setIsItemModalOpen(false);
      onFeedback(
        'success',
        editingItem
          ? `ফ্রিল্যান্সিং হাব আইটেম "${savedItem.name}" সফলভাবে আপডেট হয়েছে।`
          : effectivePubStatus === 'published'
          ? `নতুন ফ্রিল্যান্সিং হাব আইটেম "${savedItem.name}" সফলভাবে প্রকাশিত (Published) হয়েছে।`
          : `ফ্রিল্যান্সিং হাব আইটেম "${savedItem.name}" ড্রাফট হিসেবে সংরক্ষিত হয়েছে।`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'আইটেম সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitItemWithPublicationStatus();
  };

  const openCreateCatModal = () => {
    setEditingCat(null);
    setCatForm({
      nameBn: '',
      nameEn: '',
      slug: '',
      description: '',
      orderIndex: String(categories.length + 1),
      enabled: true,
    });
    setIsCatModalOpen(true);
  };

  const openEditCatModal = (cat: FreelancingCategory) => {
    setEditingCat(cat);
    setCatForm({
      nameBn: cat.nameBn,
      nameEn: cat.nameEn,
      slug: cat.slug,
      description: cat.description,
      orderIndex: String(cat.orderIndex),
      enabled: cat.enabled,
    });
    setIsCatModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingCat(true);
    try {
      const savedCat = await adminSaveFreelancingCategory({
        categoryId: editingCat?.categoryId,
        nameBn: catForm.nameBn,
        nameEn: catForm.nameEn,
        slug: catForm.slug || sanitizeFranchisingSlug(catForm.nameEn),
        description: catForm.description,
        orderIndex: Number(catForm.orderIndex || 0),
        enabled: catForm.enabled,
        banner: editingCat?.banner ?? null,
      });
      setCategories((prev) =>
        mergeWithCoreFreelancingCategories(
          [...prev.filter((c) => c.categoryId !== savedCat.categoryId), savedCat],
          true
        )
      );
      if (isItemModalOpen && !editingCat) {
        setItemForm((prev) => ({ ...prev, categoryId: savedCat.categoryId }));
      }
      setIsCatModalOpen(false);
      onFeedback(
        'success',
        editingCat ? 'ক্যাটাগরি সফলভাবে আপডেট হয়েছে।' : 'নতুন ক্যাটাগরি তৈরি করা হয়েছে।'
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ক্যাটাগরি সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setIsSavingCat(false);
    }
  };

  // Independent Category Banner Modal Handlers
  const openBannerModal = (cat: FreelancingCategory) => {
    setBannerTargetCat(cat);
    const existing: FreelancingCategoryBanner | null | undefined = cat.banner;
    setBannerForm({
      imageUrl: existing?.imageUrl || '',
      enabled: existing ? Boolean(existing.enabled) : true,
      titleBn: existing?.titleBn || '',
      subtitleBn: existing?.subtitleBn || '',
      ctaLabelBn: existing?.ctaLabelBn || '',
      actionType: existing?.actionType || 'none',
      actionTarget: existing?.actionTarget || '',
    });
    setBannerUploadProgress(null);
    setBannerPreviewViewport('desktop');
  };

  const handleUploadCategoryBannerImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !bannerTargetCat) return;
    try {
      setBannerUploadProgress(5);
      const url = await uploadAdminImageAsset({
        file,
        folder: 'banners',
        targetId: `freelancing-cat-banner-${bannerTargetCat.categoryId}`,
        onProgress: (pct) => setBannerUploadProgress(pct),
      });
      setBannerForm((prev) => ({ ...prev, imageUrl: url }));
      onFeedback(
        'success',
        `"${bannerTargetCat.nameBn}" ক্যাটাগরির ব্যানার ছবি আপলোড হয়েছে। নিচে প্রিভিউ দেখে সংরক্ষণ করুন।`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ব্যানার ছবি আপলোড ব্যর্থ হয়েছে।');
    } finally {
      setBannerUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleSaveCategoryBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTargetCat) return;
    setIsSavingBanner(true);
    try {
      const savedBanner = await adminSaveFreelancingCategoryBanner(bannerTargetCat, {
        imageUrl: bannerForm.imageUrl,
        enabled: bannerForm.enabled,
        titleBn: bannerForm.titleBn,
        subtitleBn: bannerForm.subtitleBn,
        ctaLabelBn: bannerForm.ctaLabelBn,
        actionType: bannerForm.actionType,
        actionTarget: bannerForm.actionTarget,
      });
      const updatedCatId = bannerTargetCat.categoryId;
      setCategories((prev) =>
        prev.map((c) => (c.categoryId === updatedCatId ? { ...c, banner: savedBanner } : c))
      );
      onFeedback(
        'success',
        `"${bannerTargetCat.nameBn}" ক্যাটাগরির স্বতন্ত্র ব্যানার সফলভাবে সংরক্ষিত হয়েছে।`
      );
      setBannerTargetCat(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ক্যাটাগরি ব্যানার সংরক্ষণ ব্যর্থ।');
    } finally {
      setIsSavingBanner(false);
    }
  };

  const handleDeleteCategoryBanner = async () => {
    if (!bannerTargetCat) return;
    setIsDeletingBanner(true);
    try {
      await adminDeleteFreelancingCategoryBanner(bannerTargetCat);
      const updatedCatId = bannerTargetCat.categoryId;
      setCategories((prev) =>
        prev.map((c) => (c.categoryId === updatedCatId ? { ...c, banner: undefined } : c))
      );
      onFeedback(
        'success',
        `"${bannerTargetCat.nameBn}" ক্যাটাগরির ব্যানার মুছে ফেলা হয়েছে। অন্য ক্যাটাগরির ব্যানার অপরিবর্তিত রয়েছে।`
      );
      setBannerTargetCat(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ব্যানার মুছে ফেলা যায়নি।');
    } finally {
      setIsDeletingBanner(false);
    }
  };

  const handleSeedStarterCatalog = async () => {
    setIsSeeding(true);
    try {
      const result = await adminSeedStarterFreelancingCatalog();
      onFeedback(
        'success',
        `স্টার্টার ফ্রিল্যান্সিং হাব ক্যাটালগ লোড সম্পন্ন হয়েছে: নতুন ক্যাটাগরি ${result.categoriesCreated}টি, নতুন প্রোডাক্ট/সার্ভিস ${result.itemsCreated}টি।`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'স্টার্টার ক্যাটালগ লোড ব্যর্থ হয়েছে।');
    } finally {
      setIsSeeding(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.type === 'item') {
        const deletedId = deleteTarget.item.itemId;
        await adminDeleteFreelancingItem(deleteTarget.item);
        setItems((prev) => prev.filter((i) => i.itemId !== deletedId));
        onFeedback('success', `"${deleteTarget.item.name}" সফলভাবে ডিলিট করা হয়েছে।`);
      } else {
        const deletedCatId = deleteTarget.category.categoryId;
        await adminDeleteFreelancingCategory(deleteTarget.category);
        setCategories((prev) => prev.filter((c) => c.categoryId !== deletedCatId));
        onFeedback('success', `ক্যাটাগরি "${deleteTarget.category.nameBn}" ডিলিট করা হয়েছে।`);
      }
      setDeleteTarget(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ডিলিট করা যায়নি।');
    } finally {
      setIsDeleting(false);
    }
  };

  const openOrderModal = (order: FreelancingOrderRecord) => {
    setSelectedOrder(order);
    setOrderNextStatus(order.status);
    setOrderCustomerUpdateNote(order.customerUpdateNote || order.adminNote || '');
    setOrderCancelReason(order.cancelReason || '');
    setOrderInternalNoteInput('');
    setOrderFulfillmentRef(order.fulfillmentReference || '');
    setOrderFulfillmentVerified(Boolean(order.fulfillmentVerified));
  };

  const handleSaveInternalNoteOnly = async () => {
    if (!selectedOrder) return;
    if (!orderInternalNoteInput.trim()) {
      onFeedback('error', 'সংরক্ষণের আগে অনুগ্রহ করে অভ্যন্তরীণ অ্যাডমিন নোট লিখুন।');
      return;
    }
    setIsSavingInternalNoteOnly(true);
    try {
      const saved = await adminSaveFreelancingOrderInternalNote({
        orderId: selectedOrder.orderId,
        internalNote: orderInternalNoteInput.trim(),
      });
      setInternalOrderNotesMap((prev) => ({
        ...prev,
        [selectedOrder.orderId]: saved,
      }));
      setOrderInternalNoteInput('');
      onFeedback('success', 'অভ্যন্তরীণ অ্যাডমিন-অনলি নোট নিরাপদভাবে সংরক্ষিত হয়েছে।');
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'অভ্যন্তরীণ অ্যাডমিন নোট সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsSavingInternalNoteOnly(false);
    }
  };

  const handleUpdateOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;

    if (orderNextStatus === 'cancelled' && !orderCancelReason.trim() && !orderCustomerUpdateNote.trim()) {
      onFeedback(
        'error',
        'অর্ডার বাতিল (Cancelled) করার পূর্বে অনুগ্রহ করে বাতিলের কারণ (Cancellation Reason) উল্লেখ করুন।'
      );
      return;
    }

    if (orderNextStatus === 'completed') {
      if (!orderFulfillmentVerified) {
        onFeedback(
          'error',
          'অর্ডার Completed করার পূর্বে প্রকৃত সার্ভিস/প্রোডাক্ট ডেলিভারি সম্পন্ন হয়েছে মর্মে চেকবক্সে টিক দিন।'
        );
        return;
      }
      if (!orderFulfillmentRef.trim() && !orderCustomerUpdateNote.trim()) {
        onFeedback(
          'error',
          'অর্ডার Completed করার পূর্বে ডেলিভারি রেফারেন্স অথবা গ্রাহকের জন্য আপডেট নোট লিখুন।'
        );
        return;
      }
    }

    if (
      selectedOrder.status === 'cancelled' &&
      selectedOrder.paymentStatus === 'wallet_refunded' &&
      orderNextStatus !== 'cancelled'
    ) {
      onFeedback(
        'error',
        'এই অর্ডারটি ইতিমধ্যে বাতিল এবং ওয়ালেটে রিফান্ড করা হয়েছে। পুনরায় অন্য স্ট্যাটাসে পরিবর্তন করা যাবে না।'
      );
      return;
    }

    setIsUpdatingOrder(true);
    try {
      const res = await adminUpdateFreelancingOrderStatus({
        orderId: selectedOrder.orderId,
        status: orderNextStatus,
        adminNote: orderCustomerUpdateNote.trim(),
        customerUpdateNote: orderCustomerUpdateNote.trim() || undefined,
        reason: orderNextStatus === 'cancelled' ? orderCancelReason.trim() : undefined,
        internalAdminNote: orderInternalNoteInput.trim() || undefined,
        fulfillmentVerified: orderNextStatus === 'completed' ? true : orderFulfillmentVerified,
        fulfillmentReference: orderFulfillmentRef.trim(),
      });

      const patchOrder = (o: FreelancingOrderRecord): FreelancingOrderRecord => ({
        ...o,
        status: res.status,
        adminNote: res.adminNote,
        ...(res.customerUpdateNote ? { customerUpdateNote: res.customerUpdateNote } : {}),
        ...(res.cancelReason ? { cancelReason: res.cancelReason } : {}),
        paymentStatus: res.paymentStatus ?? o.paymentStatus,
        fulfillmentVerified: res.fulfillmentVerified ?? o.fulfillmentVerified,
        fulfillmentReference: res.fulfillmentReference ?? o.fulfillmentReference,
        statusHistory: res.statusHistory ?? o.statusHistory,
        updatedAt: res.updatedAt,
      });

      setSelectedOrder((prev) => (prev ? patchOrder(prev) : null));
      setOrders((prev) =>
        prev.map((o) => (o.orderId === selectedOrder.orderId ? patchOrder(o) : o))
      );
      if (res.internalNoteRecord) {
        setInternalOrderNotesMap((prev) => ({
          ...prev,
          [selectedOrder.orderId]: res.internalNoteRecord!,
        }));
        setOrderInternalNoteInput('');
      }
      onFeedback(
        'success',
        res.messageBn ||
          `ফ্রিল্যান্সিং অর্ডার #${selectedOrder.orderId} এর স্ট্যাটাস "${res.status}" এ আপডেট হয়েছে।`
      );
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'অর্ডার স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setIsUpdatingOrder(false);
    }
  };

  if (!isAuthorizedAdmin) {
    return null;
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#0B172A] via-[#13284C] to-[#1E3A8A] rounded-2xl p-6 text-white shadow-sm border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              Digital Product Marketplace Control (`/services/freelancing`)
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              ডিজিটাল প্রোডাক্ট — ডিজিটাল প্রোডাক্ট ও সার্ভিস মার্কেটপ্লেস ম্যানেজমেন্ট
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
              ইউজার ওয়েবসাইটের <strong>Digital Product</strong> (`/services/freelancing`) স্ক্রিনের ৪টি মূল ক্যাটাগরি (Digital Products, SMM Services, Page Design &amp; Creative Services, Other Digital Services), স্বতন্ত্র প্রোমোশনাল ব্যানার, প্রোডাক্ট ক্যাটালগ এবং অর্ডার এখান থেকে নিয়ন্ত্রণ করুন।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSeedStarterCatalog}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold transition-colors disabled:opacity-60"
            >
              {isSeeding ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Layers className="w-4 h-4 text-amber-300" />
              )}
              <span>স্টার্টার ক্যাটালগ সিঙ্ক করুন</span>
            </button>
            <button
              type="button"
              onClick={openCreateCatModal}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold transition-colors"
            >
              <FolderKanban className="w-4 h-4 text-sky-300" />
              <span>নতুন ক্যাটাগরি</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateItemModal()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন প্রোডাক্ট / সার্ভিস যোগ করুন</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 mt-5 pt-5 border-t border-white/10">
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">মোট ক্যাটাগরি</p>
            <p className="text-lg font-extrabold text-white mt-0.5">{stats.categoriesCount}টি</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">ক্যাটাগরি ব্যানার</p>
            <p className="text-lg font-extrabold text-sky-300 mt-0.5">
              {stats.activeBannersCount}/{stats.categoriesCount} সক্রিয়
            </p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">মোট আইটেম</p>
            <p className="text-lg font-extrabold text-white mt-0.5">{stats.itemsCount}টি</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">লাইভ (Published)</p>
            <p className="text-lg font-extrabold text-emerald-300 mt-0.5">
              {stats.publishedCount}টি
            </p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">Featured আইটেম</p>
            <p className="text-lg font-extrabold text-amber-300 mt-0.5">{stats.featuredCount}টি</p>
          </div>
          <div className="bg-white/5 rounded-xl p-3 border border-white/10">
            <p className="text-[11px] text-slate-300">ফ্রিল্যান্সিং অর্ডার</p>
            <p className="text-lg font-extrabold text-white mt-0.5">
              {stats.ordersCount}টি{' '}
              {stats.pendingOrdersCount > 0 && (
                <span className="text-xs font-bold text-amber-300">
                  ({stats.pendingOrdersCount} অপেক্ষমাণ)
                </span>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('items')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-extrabold transition-colors ${
              subTab === 'items'
                ? 'bg-[#0F2447] text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <ShoppingBag className="w-4 h-4" />
            <span>প্রোডাক্ট ও সার্ভিস ক্যাটালগ ({items.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('categories')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-extrabold transition-colors ${
              subTab === 'categories'
                ? 'bg-[#0F2447] text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <FolderKanban className="w-4 h-4" />
            <span>ক্যাটাগরি ও স্বতন্ত্র ব্যানার ({categories.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-extrabold transition-colors ${
              subTab === 'orders'
                ? 'bg-[#0F2447] text-white shadow-xs'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <PackageCheck className="w-4 h-4" />
            <span>ফ্রিল্যান্সিং অর্ডার সমূহ ({orders.length})</span>
          </button>
        </div>

        <a
          href="/services/freelancing"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-900 text-xs font-bold hover:bg-indigo-100"
        >
          <Eye className="w-3.5 h-3.5" />
          ইউজার ফ্রিল্যান্সিং হাব দেখুন
        </a>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-3 text-slate-600">
          <Loader2 className="w-7 h-7 animate-spin text-[#0F2447]" />
          <p className="text-xs font-semibold">ফ্রিল্যান্সিং হাব ডাটা লোড হচ্ছে...</p>
        </div>
      ) : (
        <>
          {/* SUBTAB 1: ITEMS CATALOG */}
          {subTab === 'items' && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="সার্ভিস বা প্রোডাক্টের নাম দিয়ে খুঁজুন (যেমন: ChatGPT Plus, Followers, Logo)..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#0F2447]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={itemCategoryFilter}
                    onChange={(e) => setItemCategoryFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                  >
                    <option value="all">সকল ক্যাটাগরি</option>
                    {categories.map((cat) => (
                      <option key={cat.categoryId} value={cat.categoryId}>
                        {cat.nameBn} ({cat.nameEn})
                      </option>
                    ))}
                  </select>
                  <select
                    value={itemPubFilter}
                    onChange={(e) =>
                      setItemPubFilter(
                        e.target.value as 'all' | 'published' | 'draft' | 'disabled' | 'featured'
                      )
                    }
                    className="px-3 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                  >
                    <option value="all">সকল স্ট্যাটাস</option>
                    <option value="published">Published ও সক্রিয়</option>
                    <option value="featured">Featured (ফিচার্ড)</option>
                    <option value="draft">Draft (অপ্রকাশিত)</option>
                    <option value="disabled">Disabled (নিষ্ক্রিয়)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => openCreateItemModal()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#0F2447] hover:bg-[#163263] text-white text-xs font-extrabold transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>নতুন প্রোডাক্ট / সার্ভিস যোগ করুন</span>
                  </button>
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
                  <Briefcase className="w-10 h-10 text-slate-400 mx-auto" />
                  <h3 className="text-sm font-bold text-slate-800">
                    কোনো ফ্রিল্যান্সিং প্রোডাক্ট বা সার্ভিস পাওয়া যায়নি
                  </h3>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => openCreateItemModal()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2447] text-white text-xs font-bold"
                    >
                      <Plus className="w-4 h-4" />
                      <span>নতুন আইটেম যোগ করুন</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredItems.map((item) => {
                    const availMeta =
                      AVAILABILITY_LABELS[item.availabilityStatus] || AVAILABILITY_LABELS.available;
                    const secret = privateSecretsMap[item.itemId];
                    const sellingPrice = item.sellingPriceBdt ?? item.regularPriceBdt;
                    const resellerMargin = Math.max(0, sellingPrice - item.resellerPriceBdt);
                    const adminProfit =
                      secret && secret.purchasePriceBdt > 0
                        ? item.resellerPriceBdt - secret.purchasePriceBdt
                        : null;

                    return (
                      <div
                        key={item.itemId}
                        className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col justify-between"
                      >
                        <div>
                          <div className="relative h-44 bg-slate-100 border-b border-slate-200 overflow-hidden">
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-400">
                                <ImageIcon className="w-10 h-10" />
                              </div>
                            )}
                            <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                                  item.publicationStatus === 'published' && item.enabled
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : 'bg-slate-800 text-slate-200 border-slate-700'
                                }`}
                              >
                                {item.publicationStatus === 'published' && item.enabled
                                  ? 'LIVE'
                                  : item.publicationStatus === 'draft'
                                  ? 'DRAFT'
                                  : 'DISABLED'}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${availMeta.className}`}
                              >
                                {availMeta.labelBn}
                              </span>
                              {item.featured && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-400 text-slate-950 border border-amber-500 inline-flex items-center gap-1">
                                  <Star className="w-3 h-3 fill-slate-950" /> Featured
                                </span>
                              )}
                            </div>
                            <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                              {item.packages && item.packages.length > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-900/85 text-amber-300 text-[10px] font-bold">
                                  {item.packages.length} প্যাকেজ
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-md bg-slate-900/85 text-white text-[10px] font-bold">
                                ক্রম #{item.displayOrder ?? 0}
                              </span>
                            </div>
                          </div>

                          <div className="p-4 space-y-2.5">
                            <div className="text-[11px] font-bold text-indigo-700">
                              {item.categoryName}
                            </div>
                            <h3 className="text-sm font-extrabold text-slate-900 line-clamp-2">
                              {item.name}
                            </h3>
                            <p className="text-xs text-slate-600 line-clamp-2">
                              {item.shortDescription || item.description}
                            </p>

                            {/* Pricing Breakdown */}
                            <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-center">
                              <div className="bg-slate-50 rounded-lg p-1.5 border border-slate-200/70">
                                <p className="text-[10px] text-slate-500">রেগুলার মূল্য</p>
                                <p className="text-xs font-bold text-slate-700 line-through">
                                  {formatBdtPrice(item.regularPriceBdt)}
                                </p>
                              </div>
                              <div className="bg-sky-50/70 rounded-lg p-1.5 border border-sky-200/70">
                                <p className="text-[10px] text-sky-800">বিক্রয় মূল্য</p>
                                <p className="text-xs font-extrabold text-sky-900">
                                  {formatBdtPrice(sellingPrice)}
                                </p>
                              </div>
                              <div className="bg-emerald-50/80 rounded-lg p-1.5 border border-emerald-200/80">
                                <p className="text-[10px] text-emerald-800">রিসেলার মূল্য</p>
                                <p className="text-xs font-extrabold text-emerald-900">
                                  {formatBdtPrice(item.resellerPriceBdt)}
                                </p>
                              </div>
                            </div>

                            {/* Admin-Only Private Financial Row */}
                            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-900 text-slate-200 text-[11px]">
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                                <Lock className="w-3 h-3" /> কেনা দাম:{' '}
                                {secret ? formatBdtPrice(secret.purchasePriceBdt) : '৳0'}
                              </span>
                              <span>রিসেলার লাভ: {formatBdtPrice(resellerMargin)}</span>
                              {adminProfit !== null && (
                                <span
                                  className={`font-bold ${
                                    adminProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                  }`}
                                >
                                  নিট: {formatBdtPrice(adminProfit)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Quick Actions Footer */}
                        <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditItemModal(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-[11px] font-bold"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                এডিট
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  adminToggleFreelancingItemPublication(
                                    item,
                                    item.publicationStatus === 'published' ? 'draft' : 'published'
                                  )
                                    .then(() =>
                                      onFeedback('success', 'প্রকাশনা স্ট্যাটাস আপডেট হয়েছে।')
                                    )
                                    .catch((err) => onFeedback('error', err.message))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold"
                              >
                                {item.publicationStatus === 'published' ? (
                                  <>
                                    <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                                    আনপাবলিশ
                                  </>
                                ) : (
                                  <>
                                    <Eye className="w-3.5 h-3.5 text-emerald-600" />
                                    পাবলিশ
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  adminToggleFreelancingItemFeatured(item, !item.featured)
                                    .then(() =>
                                      onFeedback(
                                        'success',
                                        !item.featured
                                          ? 'আইটেমটি Featured হিসেবে চিহ্নিত হয়েছে।'
                                          : 'Featured চিহ্ন সরানো হয়েছে।'
                                      )
                                    )
                                    .catch((err) => onFeedback('error', err.message))
                                }
                                className={`p-1.5 rounded-lg border text-[11px] font-bold ${
                                  item.featured
                                    ? 'bg-amber-100 border-amber-300 text-amber-900'
                                    : 'bg-white border-slate-300 text-slate-500'
                                }`}
                                title="Featured টগল করুন"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    item.featured ? 'fill-amber-500 text-amber-600' : ''
                                  }`}
                                />
                              </button>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                value={item.availabilityStatus}
                                onChange={(e) =>
                                  adminUpdateFreelancingItemAvailability(
                                    item,
                                    e.target.value as FreelancingItemAvailability
                                  )
                                    .then(() =>
                                      onFeedback('success', 'স্টক/প্রাপ্যতা স্ট্যাটাস আপডেট হয়েছে।')
                                    )
                                    .catch((err) => onFeedback('error', err.message))
                                }
                                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold"
                              >
                                <option value="available">Available</option>
                                <option value="limited">Limited</option>
                                <option value="unavailable">Unavailable</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  adminToggleFreelancingItemEnabled(item, !item.enabled)
                                    .then(() =>
                                      onFeedback(
                                        'success',
                                        !item.enabled
                                          ? 'আইটেম সক্রিয় করা হয়েছে।'
                                          : 'আইটেম নিষ্ক্রিয় করা হয়েছে।'
                                      )
                                    )
                                    .catch((err) => onFeedback('error', err.message))
                                }
                                className={`p-1.5 rounded-lg border ${
                                  item.enabled
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-slate-200 border-slate-300 text-slate-600'
                                }`}
                                title={item.enabled ? 'সক্রিয় আছে' : 'নিষ্ক্রিয় আছে'}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget({ type: 'item', item })}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                                title="ডিলিট করুন"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUBTAB 2: CATEGORIES & INDEPENDENT CATEGORY BANNERS */}
          {subTab === 'categories' && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    ফ্রিল্যান্সিং হাবের ৪টি মূল ক্যাটাগরি ও স্বতন্ত্র প্রোমোশনাল ব্যানার
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    প্রতিটি ক্যাটাগরির জন্য সম্পূর্ণ আলাদা ব্যানার ছবি, শিরোনাম এবং সাবটাইটেল সেট বা পরিবর্তন করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateCatModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2447] text-white text-xs font-extrabold self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন ক্যাটাগরি</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {categories.map((cat) => {
                  const catItemsCount = items.filter((i) => i.categoryId === cat.categoryId).length;
                  const hasBanner = Boolean(cat.banner?.imageUrl);
                  const isBannerActive = Boolean(cat.banner?.enabled && cat.banner?.imageUrl);

                  return (
                    <div
                      key={cat.categoryId}
                      className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col justify-between"
                    >
                      {/* Category Independent Banner Preview Strip */}
                      <div className="relative h-36 bg-slate-900 border-b border-slate-200 overflow-hidden">
                        {hasBanner ? (
                          <>
                            <img
                              src={cat.banner!.imageUrl}
                              alt={`${cat.nameBn} ব্যানার`}
                              className={`w-full h-full object-cover ${
                                isBannerActive ? 'opacity-90' : 'opacity-40 grayscale'
                              }`}
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-transparent p-3 flex flex-col justify-between">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                                    isBannerActive
                                      ? 'bg-emerald-500/90 text-white border-emerald-400'
                                      : 'bg-slate-800/90 text-slate-300 border-slate-600'
                                  }`}
                                >
                                  {isBannerActive
                                    ? 'স্বতন্ত্র ক্যাটাগরি ব্যানার সক্রিয়'
                                    : 'ব্যানার নিষ্ক্রিয় (Disabled)'}
                                </span>
                              </div>
                              <div>
                                {cat.banner?.titleBn && (
                                  <p className="text-xs font-extrabold text-white line-clamp-1">
                                    {cat.banner.titleBn}
                                  </p>
                                )}
                                {cat.banner?.subtitleBn && (
                                  <p className="text-[11px] text-slate-200 line-clamp-1">
                                    {cat.banner.subtitleBn}
                                  </p>
                                )}
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-4 text-center">
                            <ImageIcon className="w-7 h-7 mb-1 text-slate-500" />
                            <p className="text-xs font-bold text-slate-300">
                              এই ক্যাটাগরিতে কোনো ব্যানার সেট করা নেই
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Category Info & Controls */}
                      <div className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                cat.enabled
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {cat.enabled ? 'ক্যাটাগরি সক্রিয়' : 'ক্যাটাগরি নিষ্ক্রিয়'}
                            </span>
                            <h4 className="text-sm font-extrabold text-slate-900 mt-1.5">
                              {cat.nameBn}
                            </h4>
                            <p className="text-xs font-semibold text-slate-500">{cat.nameEn}</p>
                          </div>
                          <span className="text-[11px] font-bold text-slate-400">
                            ক্রম #{cat.orderIndex}
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 line-clamp-2">{cat.description}</p>

                        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-indigo-700">
                            মোট আইটেম: {catItemsCount}টি
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openBannerModal(cat)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-[11px] font-extrabold"
                            >
                              <ImagePlus className="w-3.5 h-3.5" />
                              ব্যানার সেটিংস
                            </button>
                            {hasBanner && (
                              <button
                                type="button"
                                onClick={() =>
                                  adminToggleFreelancingCategoryBannerEnabled(
                                    cat,
                                    !cat.banner?.enabled
                                  )
                                    .then(() =>
                                      onFeedback(
                                        'success',
                                        !cat.banner?.enabled
                                          ? `"${cat.nameBn}" ব্যানার সক্রিয় করা হয়েছে।`
                                          : `"${cat.nameBn}" ব্যানার নিষ্ক্রিয় করা হয়েছে।`
                                      )
                                    )
                                    .catch((err) => onFeedback('error', err.message))
                                }
                                className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                                  isBannerActive
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                }`}
                              >
                                {isBannerActive ? 'ব্যানার অফ' : 'ব্যানার অন'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditCatModal(cat)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              এডিট
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                adminToggleFreelancingCategoryEnabled(cat, !cat.enabled)
                                  .then(() =>
                                    onFeedback('success', 'ক্যাটাগরি স্ট্যাটাস আপডেট হয়েছে।')
                                  )
                                  .catch((err) => onFeedback('error', err.message))
                              }
                              className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ type: 'category', category: cat })}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUBTAB 3: ORDERS MANAGEMENT */}
          {subTab === 'orders' && (
            <div className="space-y-4">
              {/* Filter Bar: Search + Product + Date + Payment Status + Order Status */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col lg:flex-row gap-3 lg:items-center">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="অর্ডার আইডি, কাস্টমার নাম, মোবাইল, ইমেইল বা প্রোডাক্ট নাম দিয়ে খুঁজুন..."
                      className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-[#0F2447]"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <select
                      value={orderStatusFilter}
                      onChange={(e) =>
                        setOrderStatusFilter(e.target.value as 'all' | FreelancingOrderStatus)
                      }
                      aria-label="অর্ডার স্ট্যাটাস ফিল্টার"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                    >
                      <option value="all">সকল অর্ডার স্ট্যাটাস</option>
                      <option value="pending">Pending (পেন্ডিং)</option>
                      <option value="confirmed">Confirmed (নিশ্চিত)</option>
                      <option value="processing">Processing (প্রক্রিয়াধীন)</option>
                      <option value="completed">Completed (সম্পন্ন)</option>
                      <option value="cancelled">Cancelled (বাতিল)</option>
                    </select>

                    <select
                      value={orderPaymentStatusFilter}
                      onChange={(e) => setOrderPaymentStatusFilter(e.target.value)}
                      aria-label="পেমেন্ট স্ট্যাটাস ফিল্টার"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                    >
                      <option value="all">সকল পেমেন্ট স্ট্যাটাস</option>
                      <option value="pending_verification">যাচাই পেন্ডিং / ম্যানুয়াল</option>
                      <option value="wallet_reserved">ওয়ালেট সংরক্ষিত (Hold)</option>
                      <option value="wallet_finalized">ওয়ালেট পেইড (Finalized)</option>
                      <option value="wallet_refunded">ওয়ালেট রিফান্ডকৃত</option>
                    </select>

                    <select
                      value={orderProductFilter}
                      onChange={(e) => setOrderProductFilter(e.target.value)}
                      aria-label="প্রোডাক্ট ফিল্টার"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                    >
                      <option value="all">সকল ডিজিটাল প্রোডাক্ট</option>
                      {orderFilterProducts.map((p) => (
                        <option key={p.itemId} value={p.itemId}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={orderDatePreset}
                      onChange={(e) =>
                        setOrderDatePreset(
                          e.target.value as
                            | 'all'
                            | 'today'
                            | 'last_7_days'
                            | 'last_30_days'
                            | 'custom'
                        )
                      }
                      aria-label="তারিখ ফিল্টার"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white text-slate-800"
                    >
                      <option value="all">সকল তারিখ</option>
                      <option value="today">আজকের অর্ডার</option>
                      <option value="last_7_days">বিগত ৭ দিন</option>
                      <option value="last_30_days">বিগত ৩০ দিন</option>
                      <option value="custom">নির্দিষ্ট তারিখ</option>
                    </select>
                  </div>
                </div>

                {(orderDatePreset === 'custom' ||
                  orderSearch.trim() ||
                  orderStatusFilter !== 'all' ||
                  orderProductFilter !== 'all' ||
                  orderPaymentStatusFilter !== 'all' ||
                  orderDatePreset !== 'all') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div className="flex items-center gap-2">
                      {orderDatePreset === 'custom' && (
                        <input
                          type="date"
                          value={orderCustomDate}
                          onChange={(e) => setOrderCustomDate(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      )}
                      <span className="text-slate-500 font-semibold">
                        ফিল্টারকৃত অর্ডার: {filteredOrders.length}টি (মোট {orders.length}টি)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderSearch('');
                        setOrderStatusFilter('all');
                        setOrderProductFilter('all');
                        setOrderPaymentStatusFilter('all');
                        setOrderDatePreset('all');
                        setOrderCustomDate('');
                      }}
                      className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                    >
                      ফিল্টার রিসেট করুন
                    </button>
                  </div>
                )}
              </div>

              {filteredOrders.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                  কোনো ফ্রিল্যান্সিং অর্ডার পাওয়া যায়নি।
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                          <th className="p-3.5">প্রোডাক্ট (ছবি ও প্যাকেজ)</th>
                          <th className="p-3.5">অর্ডার আইডি ও সময়</th>
                          <th className="p-3.5">কাস্টমার (নাম, মোবাইল, ইমেইল)</th>
                          <th className="p-3.5">মূল্য ও পেমেন্ট</th>
                          <th className="p-3.5">অর্ডার স্ট্যাটাস</th>
                          <th className="p-3.5 text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredOrders.map((order) => {
                          const statusMeta =
                            ORDER_STATUS_LABELS[order.status] || ORDER_STATUS_LABELS.pending;
                          const thumbUrl = resolveFreelancingOrderProductImage(order, items);
                          const internalNoteRec = internalOrderNotesMap[order.orderId];
                          return (
                            <tr key={order.orderId} className="hover:bg-slate-50/80">
                              <td className="p-3.5 align-top">
                                <div className="flex items-start gap-2.5 min-w-[210px]">
                                  <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
                                    {thumbUrl ? (
                                      <img
                                        src={thumbUrl}
                                        alt={order.itemName}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <ImageIcon className="w-5 h-5 text-slate-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-900 line-clamp-2">
                                      {order.itemName}
                                    </p>
                                    <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                                      ID: {order.itemId} • Qty: {order.quantity}
                                    </p>
                                    <p className="text-[11px] text-indigo-700 font-medium">
                                      {order.categoryName}
                                    </p>
                                    {order.selectedPackageLabel && (
                                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-bold">
                                        প্যাকেজ: {order.selectedPackageLabel}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="p-3.5 align-top whitespace-nowrap">
                                <p className="font-extrabold font-mono text-slate-900">
                                  {order.orderId}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                  {formatFreelancingOrderDateTime(order.createdAt)}
                                </p>
                              </td>

                              <td className="p-3.5 align-top max-w-xs">
                                <p className="font-bold text-slate-900">
                                  {order.customerName}
                                </p>
                                <p className="text-[11px] font-mono text-slate-700">
                                  মোবাইল: {order.customerPhone}
                                </p>
                                {order.ownerEmail && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    ইমেইল: {order.ownerEmail}
                                  </p>
                                )}
                                <p className="text-[11px] text-slate-600 break-all mt-0.5">
                                  লিংক/অ্যাকাউন্ট: {order.targetUrlOrAccount}
                                </p>
                              </td>

                              <td className="p-3.5 align-top">
                                <p className="font-extrabold text-emerald-800 text-sm tabular-nums">
                                  {formatBdtPrice(order.totalAmountBdt)}
                                </p>
                                <span
                                  className={`inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                    order.paymentMethod === 'wallet'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                  }`}
                                >
                                  <Wallet className="w-3 h-3" />
                                  {order.paymentMethod === 'wallet'
                                    ? order.paymentStatus === 'wallet_refunded'
                                      ? 'ওয়ালেটে রিফান্ডকৃত'
                                      : order.paymentStatus === 'wallet_finalized'
                                      ? 'ওয়ালেট পেইড'
                                      : 'ওয়ালেট হোল্ড (Reserved)'
                                    : `ম্যানুয়াল / রেফারেন্স`}
                                </span>
                                {order.paymentReference && (
                                  <p className="text-[10px] font-mono text-slate-500 mt-1 break-all max-w-[160px]">
                                    Ref: {order.paymentReference}
                                  </p>
                                )}
                              </td>

                              <td className="p-3.5 align-top">
                                <span
                                  className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-bold border ${statusMeta.className}`}
                                >
                                  {statusMeta.labelBn}
                                </span>
                                {order.fulfillmentVerified && (
                                  <div className="text-[10px] text-emerald-700 font-semibold mt-1">
                                    ✓ ভেরিফায়েড ডেলিভারি
                                  </div>
                                )}
                                {internalNoteRec?.internalNote && (
                                  <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900 text-amber-200 text-[10px] font-bold">
                                    <Lock className="w-2.5 h-2.5" />
                                    <span>অভ্যন্তরীণ নোট</span>
                                  </div>
                                )}
                              </td>

                              <td className="p-3.5 align-top text-right">
                                <button
                                  type="button"
                                  onClick={() => openOrderModal(order)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F2447] hover:bg-[#163263] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                                >
                                  বিস্তারিত ও আপডেট
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* MODAL 1: CREATE / EDIT FREELANCING ITEM */}
      {isItemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingItem
                    ? 'ফ্রিল্যান্সিং প্রোডাক্ট / সার্ভিস এডিট করুন'
                    : 'ফ্রিল্যান্সিং হাবে নতুন প্রোডাক্ট / সার্ভিস যোগ করুন'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  ক্যাটাগরি, ছবি, গ্যালারি, প্যাকেজ/মেয়াদ এবং মূল্য নির্ধারণ করে সরাসরি ফ্রিল্যান্সিং হাবে প্রকাশ করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsItemModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-5">
              {/* Section 1: Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">ক্যাটাগরি *</label>
                    <button
                      type="button"
                      onClick={openCreateCatModal}
                      className="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-700 hover:text-indigo-900"
                    >
                      <Plus className="w-3.5 h-3.5" /> নতুন ক্যাটাগরি যোগ করুন
                    </button>
                  </div>
                  <select
                    value={itemForm.categoryId}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, categoryId: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    required
                  >
                    {categories.map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.nameBn} ({c.nameEn})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ডিসপ্লে ক্রম (Display Order)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.displayOrder}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, displayOrder: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    প্রোডাক্ট বা সার্ভিসের নাম *
                  </label>
                  <input
                    type="text"
                    value={itemForm.name}
                    onChange={(e) => setItemForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="যেমন: ChatGPT Plus (1 Month), Facebook Page Followers (1,000), Business Logo Design"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 font-semibold"
                    required
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    সংক্ষিপ্ত বিবরণ (Short Description)
                  </label>
                  <input
                    type="text"
                    value={itemForm.shortDescription}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, shortDescription: e.target.value }))
                    }
                    placeholder="কার্ডে প্রদর্শনের জন্য ১-২ লাইনের মূল আকর্ষণ..."
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    বিস্তারিত বিবরণ (Full Description) *
                  </label>
                  <textarea
                    rows={3}
                    value={itemForm.description}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                    placeholder="সার্ভিস বা প্রোডাক্টের বিস্তারিত ফিচার, মেয়াদ ও শর্তাবলী লিখুন..."
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                    required
                  />
                </div>
              </div>

              {/* Section 2: Pricing & Admin-Only Secret Cost */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-4">
                <h4 className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-emerald-700" />
                  <span>মূল্য নির্ধারণ (BDT ৳)</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      রেগুলার মূল্য (৳) *
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={itemForm.regularPriceBdt}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, regularPriceBdt: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-sky-900 mb-1">
                      কাস্টমার বিক্রয় মূল্য (৳) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={itemForm.sellingPriceBdt}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, sellingPriceBdt: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-sky-300 bg-white font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-emerald-900 mb-1">
                      রিসেলার মূল্য / অর্ডার চার্জ (৳) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={itemForm.resellerPriceBdt}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, resellerPriceBdt: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-emerald-300 bg-white font-extrabold"
                      required
                    />
                  </div>
                </div>

                {/* Admin-Only Private Purchase Cost & Supplier Vault */}
                <div className="bg-slate-900 text-white rounded-xl p-3.5 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-300">
                      <Lock className="w-3.5 h-3.5" />
                      অ্যাডমিন প্রাইভেট ভল্ট (ইউজার বা রিসেলার কখনোই দেখবে না)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        গোপন কেনা দাম (Purchase Cost ৳)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={itemForm.purchasePriceBdt}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, purchasePriceBdt: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        সাপ্লায়ার বা ভেন্ডর নাম
                      </label>
                      <input
                        type="text"
                        value={itemForm.supplierName}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, supplierName: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        সাপ্লায়ার অ্যাকাউন্ট / গোপন নোট
                      </label>
                      <input
                        type="text"
                        value={itemForm.supplierCredentialsNote}
                        onChange={(e) =>
                          setItemForm((prev) => ({
                            ...prev,
                            supplierCredentialsNote: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 3: Subscription Packages / Variants */}
              <div className="bg-amber-50/60 rounded-xl p-4 border border-amber-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-extrabold text-slate-900">
                      সাবস্ক্রিপশন মেয়াদ / প্যাকেজ অপশন (ঐচ্ছিক)
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      যেমন: ১ মাস / ৩ মাস / ১ বছর অথবা 1,000 Followers / 5,000 Followers প্যাকেজ যোগ করতে পারেন।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addPackageRow}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F2447] text-white text-[11px] font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" /> প্যাকেজ যোগ করুন
                  </button>
                </div>

                {itemForm.packages.length > 0 && (
                  <div className="space-y-2.5">
                    {itemForm.packages.map((pkg, idx) => (
                      <div
                        key={pkg.packageId}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-white p-2.5 rounded-lg border border-slate-200"
                      >
                        <div className="sm:col-span-4">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                            প্যাকেজ নাম #{idx + 1} *
                          </label>
                          <input
                            type="text"
                            value={pkg.label}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, { label: e.target.value })
                            }
                            placeholder="যেমন: ১ মাস (Shared) / 1,000 Followers"
                            className="w-full px-2.5 py-1.5 rounded border border-slate-300"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                            মেয়াদ/পরিমাণ
                          </label>
                          <input
                            type="text"
                            value={pkg.durationLabel || ''}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, { durationLabel: e.target.value })
                            }
                            placeholder="30 Days"
                            className="w-full px-2.5 py-1.5 rounded border border-slate-300"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                            রেগুলার (৳)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={pkg.regularPriceBdt}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, {
                                regularPriceBdt: Number(e.target.value || 0),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-slate-300"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-bold text-emerald-800 mb-0.5">
                            রিসেলার মূল্য (৳) *
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={pkg.resellerPriceBdt}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, {
                                resellerPriceBdt: Number(e.target.value || 0),
                                sellingPriceBdt: Number(e.target.value || 0),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-emerald-300 font-bold"
                          />
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removePackageRow(pkg.packageId)}
                            className="p-1.5 rounded bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 4: Primary Image & Multi-Image Gallery */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label className="block font-bold text-slate-800">
                  প্রোডাক্ট / সার্ভিসের মূল ছবি ও গ্যালারি (ফোন বা কম্পিউটার থেকে আপলোড)
                </label>
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                  <input
                    type="text"
                    value={itemForm.imageUrl}
                    onChange={(e) => setItemForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                    placeholder="ছবির URL পেস্ট করুন অথবা ডানপাশের বাটনে ক্লিক করে আপলোড করুন..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2447] text-white font-bold cursor-pointer hover:bg-[#163263]">
                    <ImagePlus className="w-4 h-4" />
                    <span>
                      {uploadProgress !== null ? `আপলোড হচ্ছে ${uploadProgress}%` : 'মূল ছবি আপলোড'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadItemImage}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold cursor-pointer hover:bg-slate-100">
                    <Plus className="w-4 h-4" />
                    <span>
                      {galleryUploadProgress !== null
                        ? `গ্যালারি ${galleryUploadProgress}%`
                        : 'গ্যালারি ছবি (+)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadGalleryImage}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {itemForm.imageUrl && (
                    <div className="relative h-20 w-28 rounded-lg overflow-hidden border-2 border-emerald-500 bg-white">
                      <img
                        src={itemForm.imageUrl}
                        alt="Primary Preview"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-emerald-600 text-white text-[9px] font-bold text-center py-0.5">
                        মূল ছবি
                      </span>
                    </div>
                  )}
                  {itemForm.galleryUrls.map((gUrl, idx) => (
                    <div
                      key={`${gUrl}-${idx}`}
                      className="relative h-20 w-24 rounded-lg overflow-hidden border border-slate-300 bg-white"
                    >
                      <img src={gUrl} alt="Gallery" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setItemForm((prev) => ({
                            ...prev,
                            galleryUrls: prev.galleryUrls.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute top-1 right-1 p-0.5 rounded-full bg-rose-600 text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 5: Status & Delivery Instructions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">প্রাপ্যতা স্ট্যাটাস</label>
                  <select
                    value={itemForm.availabilityStatus}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        availabilityStatus: e.target.value as FreelancingItemAvailability,
                      }))
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="available">Available (স্টকে আছে)</option>
                    <option value="limited">Limited (সীমিত)</option>
                    <option value="unavailable">Unavailable (স্টক আউট)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">প্রকাশনা স্ট্যাটাস</label>
                  <select
                    value={itemForm.publicationStatus}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        publicationStatus: e.target.value as FreelancingPublicationStatus,
                      }))
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="published">Published (প্রকাশিত)</option>
                    <option value="draft">Draft (খসড়া)</option>
                  </select>
                </div>

                <div className="flex flex-col justify-center gap-2 pt-2">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.enabled}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>ক্যাটালগে সক্রিয় (Enabled)</span>
                  </label>
                  <label className="inline-flex items-center gap-2 font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.featured}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, featured: e.target.checked }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>Featured প্রোডাক্ট হিসেবে হাইলাইট করুন</span>
                  </label>
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    ডেলিভারি সময় ও নোট (Delivery Note)
                  </label>
                  <input
                    type="text"
                    value={itemForm.deliveryNote}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, deliveryNote: e.target.value }))
                    }
                    placeholder="যেমন: পেমেন্ট নিশ্চিতের ৩০ মিনিট থেকে ২ ঘণ্টার মধ্যে ডেলিভারি।"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsItemModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold"
                >
                  বাতিল
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingItem}
                    onClick={() => void submitItemWithPublicationStatus('draft')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold disabled:opacity-60"
                  >
                    <span>ড্রাফট হিসেবে সংরক্ষণ</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingItem}
                    onClick={() => void submitItemWithPublicationStatus('published')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold shadow-xs disabled:opacity-60"
                  >
                    {isSavingItem ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>
                      {editingItem
                        ? 'আপডেট ও প্রকাশ করুন (Publish)'
                        : 'এখনই প্রকাশ করুন (Publish Now)'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CREATE / EDIT CATEGORY */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingCat ? 'ক্যাটাগরি এডিট করুন' : 'নতুন ফ্রিল্যান্সিং ক্যাটাগরি তৈরি করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-3.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ক্যাটাগরির নাম (বাংলা) *
                </label>
                <input
                  type="text"
                  value={catForm.nameBn}
                  onChange={(e) => setCatForm((prev) => ({ ...prev, nameBn: e.target.value }))}
                  placeholder="যেমন: ডিজিটাল প্রোডাক্টস"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  required
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ক্যাটাগরির নাম (ইংরেজি) *
                </label>
                <input
                  type="text"
                  value={catForm.nameEn}
                  onChange={(e) => setCatForm((prev) => ({ ...prev, nameEn: e.target.value }))}
                  placeholder="যেমন: Digital Products"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  required
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">বিবরণ</label>
                <textarea
                  rows={2}
                  value={catForm.description}
                  onChange={(e) => setCatForm((prev) => ({ ...prev, description: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ক্রম (Order Index)</label>
                  <input
                    type="number"
                    min="0"
                    value={catForm.orderIndex}
                    onChange={(e) =>
                      setCatForm((prev) => ({ ...prev, orderIndex: e.target.value }))
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catForm.enabled}
                      onChange={(e) =>
                        setCatForm((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>ক্যাটাগরি সক্রিয়</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingCat}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F2447] text-white font-extrabold disabled:opacity-60"
                >
                  {isSavingCat ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: INDEPENDENT CATEGORY BANNER MANAGEMENT */}
      {bannerTargetCat && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-5 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-extrabold text-[10px] border border-indigo-200">
                  স্বতন্ত্র ক্যাটাগরি ব্যানার কন্ট্রোল
                </span>
                <h3 className="text-base font-extrabold text-slate-900 mt-1">
                  {bannerTargetCat.nameBn} ({bannerTargetCat.nameEn}) — প্রোমোশনাল ব্যানার
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBannerTargetCat(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategoryBanner} className="space-y-4">
              {/* Image Upload */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <label className="block font-bold text-slate-800">
                  ব্যানার ছবি আপলোড বা ইমেজ URL *
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={bannerForm.imageUrl}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, imageUrl: e.target.value }))
                    }
                    placeholder="ব্যানার ছবির URL দিন অথবা ফোন/কম্পিউটার থেকে ছবি আপলোড করুন..."
                    className="flex-1 px-3 py-2.5 rounded-lg border border-slate-300 bg-white"
                    required
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0F2447] hover:bg-[#163263] text-white font-extrabold cursor-pointer">
                    <ImagePlus className="w-4 h-4" />
                    <span>
                      {bannerUploadProgress !== null
                        ? `আপলোড হচ্ছে ${bannerUploadProgress}%`
                        : 'ডিভাইস থেকে ব্যানার আপলোড'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCategoryBannerImage}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Live Responsive Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">ব্যানার প্রিভিউ</span>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100">
                    <button
                      type="button"
                      onClick={() => setBannerPreviewViewport('desktop')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                        bannerPreviewViewport === 'desktop'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerPreviewViewport('mobile')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold ${
                        bannerPreviewViewport === 'mobile'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Mobile
                    </button>
                  </div>
                </div>

                <div
                  className={`mx-auto rounded-2xl overflow-hidden border border-slate-300 bg-slate-900 relative ${
                    bannerPreviewViewport === 'mobile' ? 'max-w-[340px] h-44' : 'w-full h-48'
                  }`}
                >
                  {bannerForm.imageUrl ? (
                    <>
                      <img
                        src={bannerForm.imageUrl}
                        alt="Banner Preview"
                        className="w-full h-full object-cover opacity-85"
                      />
                      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/45 to-transparent p-4 flex flex-col justify-end text-white">
                        <span className="inline-block w-fit px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold mb-1">
                          {bannerTargetCat.nameBn}
                        </span>
                        {bannerForm.titleBn && (
                          <h4 className="text-sm sm:text-base font-extrabold leading-snug">
                            {bannerForm.titleBn}
                          </h4>
                        )}
                        {bannerForm.subtitleBn && (
                          <p className="text-[11px] text-slate-200 line-clamp-2 mt-0.5">
                            {bannerForm.subtitleBn}
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      ব্যানার ছবি নির্বাচন করলে এখানে প্রিভিউ দেখা যাবে
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Overlay Text & CTA */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    ব্যানার শিরোনাম (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={bannerForm.titleBn}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, titleBn: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    সাবটাইটেল / সংক্ষিপ্ত বার্তা (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={bannerForm.subtitleBn}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, subtitleBn: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2 pt-1">
                  <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bannerForm.enabled}
                      onChange={(e) =>
                        setBannerForm((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 rounded"
                    />
                    <span>এই ক্যাটাগরির প্রোমোশনাল ব্যানার সক্রিয় রাখুন (Enabled)</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                {bannerTargetCat.banner?.imageUrl ? (
                  <button
                    type="button"
                    onClick={handleDeleteCategoryBanner}
                    disabled={isDeletingBanner}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold"
                  >
                    {isDeletingBanner ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    <span>ব্যানার মুছে ফেলুন</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBannerTargetCat(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBanner}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F2447] hover:bg-[#163263] text-white font-extrabold disabled:opacity-60"
                  >
                    {isSavingBanner ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>ব্যানার সংরক্ষণ করুন</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: SAFE DELETE CONFIRMATION */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-xl">
            <h3 className="text-base font-extrabold text-rose-700">ডিলিট নিশ্চিতকরণ</h3>
            <p className="text-slate-700 leading-relaxed">
              আপনি কি নিশ্চিতভাবে{' '}
              <strong className="font-extrabold text-slate-900">
                {deleteTarget.type === 'item'
                  ? deleteTarget.item.name
                  : deleteTarget.category.nameBn}
              </strong>{' '}
              ডিলিট করতে চান?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold"
              >
                না, ফিরে যান
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold disabled:opacity-60"
              >
                {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>হ্যাঁ, ডিলিট করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: ADMIN ORDER DETAILS, STATUS & INTERNAL NOTES */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 text-xs shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-14 h-14 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center shrink-0">
                  {resolveFreelancingOrderProductImage(selectedOrder, items) ? (
                    <img
                      src={resolveFreelancingOrderProductImage(selectedOrder, items)}
                      alt={selectedOrder.itemName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900">
                    ফ্রিল্যান্সিং অর্ডার বিস্তারিত ও স্ট্যাটাস — #{selectedOrder.orderId}
                  </h3>
                  <p className="text-xs font-bold text-slate-700 mt-0.5 truncate">
                    {selectedOrder.itemName} (ID: {selectedOrder.itemId})
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    পরিমাণ: {selectedOrder.quantity}টি{' '}
                    {selectedOrder.selectedPackageLabel
                      ? `• প্যাকেজ: ${selectedOrder.selectedPackageLabel}`
                      : ''}{' '}
                    • মোট: <strong className="text-emerald-800">{formatBdtPrice(selectedOrder.totalAmountBdt)}</strong>
                    {' '}• {formatFreelancingOrderDateTime(selectedOrder.createdAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Customer & Fulfillment Account Info + Separate Payment Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-500 block">কাস্টমার / প্রাপক:</span>
                <span className="font-bold text-slate-900">
                  {selectedOrder.customerName} ({selectedOrder.customerPhone})
                </span>
                {selectedOrder.ownerEmail && (
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    অ্যাকাউন্ট ইমেইল: {selectedOrder.ownerEmail}
                  </span>
                )}
              </div>

              <div>
                <span className="text-slate-500 block">পেমেন্ট পদ্ধতি ও স্ট্যাটাস (আলাদা):</span>
                <span className="font-bold text-emerald-800 inline-flex items-center gap-1">
                  <Wallet className="w-3.5 h-3.5" />
                  {selectedOrder.paymentMethod === 'wallet'
                    ? selectedOrder.paymentStatus === 'wallet_refunded'
                      ? 'মেইন ওয়ালেট — রিফান্ড সম্পন্ন'
                      : selectedOrder.paymentStatus === 'wallet_finalized'
                      ? 'মেইন ওয়ালেট — পেমেন্ট সম্পন্ন'
                      : 'মেইন ওয়ালেট — সংরক্ষিত (Reserved)'
                    : `ম্যানুয়াল / PayStation রেফারেন্স`}
                </span>
                {selectedOrder.paymentReference && (
                  <span className="block text-[11px] font-mono text-slate-700 break-all mt-0.5">
                    রেফারেন্স/Txn: {selectedOrder.paymentReference}
                  </span>
                )}
              </div>

              <div className="sm:col-span-2">
                <span className="text-slate-500 block">প্রদত্ত লিংক / সাবস্ক্রিপশন ইমেইল / অ্যাকাউন্ট:</span>
                <span className="font-mono font-semibold text-slate-900 break-all">
                  {selectedOrder.targetUrlOrAccount}
                </span>
              </div>

              {selectedOrder.customerNotes && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500 block">কাস্টমারের নোট:</span>
                  <span className="text-slate-800 whitespace-pre-line">
                    {selectedOrder.customerNotes}
                  </span>
                </div>
              )}
            </div>

            {selectedOrder.status === 'cancelled' &&
              selectedOrder.paymentStatus === 'wallet_refunded' && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 font-semibold leading-relaxed">
                  এই অর্ডারটি ইতিমধ্যে বাতিল করা হয়েছে এবং {formatBdtPrice(selectedOrder.totalAmountBdt)}{' '}
                  রিসেলারের মেইন ওয়ালেটে রিফান্ড করা হয়েছে। ডুপ্লিকেট রিফান্ড সুরক্ষার জন্য এটি পুনরায় রিফান্ড বা পুনঃচালু হবে না।
                </div>
              )}

            {selectedOrder.status === 'cancelled' &&
              selectedOrder.paymentMethod === 'wallet' &&
              selectedOrder.paymentStatus === 'wallet_reserved' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 font-semibold leading-relaxed">
                  অর্ডারটি Cancelled অবস্থায় থাকলেও ওয়ালেট পেমেন্ট এখনো Reserved অবস্থায় রয়েছে। নিচে "Cancelled / Refund" রেখে "স্ট্যাটাস সংরক্ষণ করুন" ক্লিক করলে ওয়ালেটে স্বয়ংক্রিয় রিফান্ড সম্পন্ন হবে।
                </div>
              )}

            <form onSubmit={handleUpdateOrderStatus} className="space-y-3.5">
              {/* Quick 1-click Status Action Presets */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-700 mr-1">দ্রুত অ্যাকশন:</span>
                <button
                  type="button"
                  onClick={() => setOrderNextStatus('processing')}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                    orderNextStatus === 'processing'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  }`}
                >
                  প্রক্রিয়াধীন (Processing)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOrderNextStatus('completed');
                    setOrderFulfillmentVerified(true);
                  }}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                    orderNextStatus === 'completed'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}
                >
                  সম্পন্ন (Completed)
                </button>
                <button
                  type="button"
                  onClick={() => setOrderNextStatus('cancelled')}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                    orderNextStatus === 'cancelled'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  বাতিল (Cancel)
                </button>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">অর্ডার স্ট্যাটাস *</label>
                <select
                  value={orderNextStatus}
                  onChange={(e) => setOrderNextStatus(e.target.value as FreelancingOrderStatus)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white font-bold"
                >
                  <option value="pending">Pending (পেন্ডিং)</option>
                  <option value="confirmed">Confirmed (নিশ্চিত)</option>
                  <option value="processing">Processing (প্রক্রিয়াধীন)</option>
                  <option value="completed">Completed (সম্পন্ন ও ডেলিভারড)</option>
                  <option value="cancelled">
                    {selectedOrder.paymentMethod === 'wallet'
                      ? 'Cancelled / Refund (বাতিল ও ওয়ালেট রিফান্ড)'
                      : 'Cancelled (বাতিল)'}
                  </option>
                </select>
              </div>

              {orderNextStatus === 'cancelled' && (
                <div>
                  <label className="block font-bold text-rose-700 mb-1">
                    বাতিলের কারণ (Cancellation Reason) *
                  </label>
                  <input
                    type="text"
                    value={orderCancelReason}
                    onChange={(e) => setOrderCancelReason(e.target.value)}
                    placeholder="যেমন: ভুল অ্যাকাউন্ট লিংক / স্টক শেষ / গ্রাহকের অনুরোধে বাতিল..."
                    className="w-full px-3 py-2.5 rounded-lg border border-rose-300 bg-rose-50/40"
                    required
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ডেলিভারি রেফারেন্স / অ্যাক্সেস লিংক
                </label>
                <input
                  type="text"
                  value={orderFulfillmentRef}
                  onChange={(e) => setOrderFulfillmentRef(e.target.value)}
                  placeholder="যেমন: Invited to email / Delivered 1000 followers / Drive link..."
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  গ্রাহকের জন্য আপডেট বার্তা (Customer-Visible Update Note)
                </label>
                <textarea
                  rows={2}
                  value={orderCustomerUpdateNote}
                  onChange={(e) => setOrderCustomerUpdateNote(e.target.value)}
                  placeholder="এই বার্তাটি গ্রাহক My Orders -> বিস্তারিত মোডালে দেখতে পাবেন..."
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300"
                />
              </div>

              {/* Strictly Internal Admin-Only Note (Never shown to customer) */}
              <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 font-extrabold text-amber-300">
                    <Lock className="w-3.5 h-3.5" />
                    <span>অভ্যন্তরীণ অ্যাডমিন-অনলি নোট (শুধুমাত্র অ্যাডমিন দেখতে পাবেন)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleSaveInternalNoteOnly}
                    disabled={isSavingInternalNoteOnly || !orderInternalNoteInput.trim()}
                    className="px-2.5 py-1 rounded-md bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[10px] disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingInternalNoteOnly ? 'সংরক্ষণ হচ্ছে...' : 'শুধু অভ্যন্তরীণ নোট সেভ করুন'}
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={orderInternalNoteInput}
                  onChange={(e) => setOrderInternalNoteInput(e.target.value)}
                  placeholder="সাপ্লায়ার কস্ট, ইন্টারনাল ট্র্যাকিং বা স্টাফ নোট লিখুন (গ্রাহক কখনোই দেখবে না)..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-700 bg-slate-800 text-white placeholder:text-slate-400"
                />
                {internalOrderNotesMap[selectedOrder.orderId]?.notesHistory &&
                  internalOrderNotesMap[selectedOrder.orderId].notesHistory!.length > 0 && (
                    <div className="pt-2 border-t border-slate-700/80 space-y-1 max-h-28 overflow-y-auto">
                      <span className="text-[10px] text-slate-400 font-bold block">
                        পূর্ববর্তী অভ্যন্তরীণ নোটসমূহ:
                      </span>
                      {[...internalOrderNotesMap[selectedOrder.orderId].notesHistory!]
                        .reverse()
                        .map((item) => (
                          <div
                            key={item.noteId}
                            className="text-[11px] bg-slate-800/80 px-2.5 py-1.5 rounded border border-slate-700 flex items-start justify-between gap-2"
                          >
                            <span className="text-slate-100">{item.note}</span>
                            <span className="text-[10px] text-slate-400 whitespace-nowrap">
                              {item.updatedByEmail} •{' '}
                              {formatFreelancingOrderDateTime(item.updatedAt)}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={orderFulfillmentVerified}
                  onChange={(e) => setOrderFulfillmentVerified(e.target.checked)}
                  className="w-4 h-4 rounded mt-0.5"
                />
                <span className="text-[11px] font-bold text-emerald-950 leading-snug">
                  আমি যাচাই করেছি যে গ্রাহকের প্রদত্ত অ্যাকাউন্ট/লিংকে প্রকৃত সার্ভিস বা ডিজিটাল প্রোডাক্ট ডেলিভারি সম্পন্ন হয়েছে।
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingOrder}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F2447] hover:bg-[#163263] text-white font-extrabold disabled:opacity-60 cursor-pointer"
                >
                  {isUpdatingOrder ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>স্ট্যাটাস সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>

            {selectedOrder.statusHistory && selectedOrder.statusHistory.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="font-bold text-slate-700">অর্ডার স্ট্যাটাস হিস্ট্রি (বিস্তারিত)</div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {[...selectedOrder.statusHistory].reverse().map((ev, idx) => (
                    <div
                      key={ev.eventId || `${ev.updatedAt}-${idx}`}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.previousStatus && ev.previousStatus !== ev.status && (
                            <span className="text-[10px] font-bold text-slate-400 uppercase">
                              {ev.previousStatus} →
                            </span>
                          )}
                          <span className="font-bold text-slate-900 uppercase">{ev.status}</span>
                          {ev.updatedByEmail && (
                            <span className="text-[10px] text-slate-500 font-mono">
                              by {ev.updatedByEmail}
                            </span>
                          )}
                        </div>
                        {ev.note && <p className="text-slate-700">{ev.note}</p>}
                        {ev.reason && (
                          <p className="text-[11px] text-rose-700 font-semibold">
                            কারণ: {ev.reason}
                          </p>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 whitespace-nowrap tabular-nums">
                        {formatFreelancingOrderDateTime(ev.updatedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
