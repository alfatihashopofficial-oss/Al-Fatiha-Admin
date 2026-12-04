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
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  FranchisingCategory,
  FranchisingCategoryBanner,
  FranchisingCategoryBannerActionType,
  FranchisingItem,
  FranchisingItemAvailability,
  FranchisingOrderRecord,
  FranchisingOrderStatus,
  FranchisingPackageOption,
  FranchisingPrivateSecret,
  FranchisingPublicationStatus,
} from '../../types/commerce';
import {
  adminDeleteFranchisingCategory,
  adminDeleteFranchisingCategoryBanner,
  adminDeleteFranchisingItem,
  adminSaveFranchisingCategory,
  adminSaveFranchisingCategoryBanner,
  adminSaveFranchisingItem,
  adminSaveFranchisingPrivateSecret,
  adminSeedStarterFranchisingCatalog,
  adminToggleFranchisingCategoryBannerEnabled,
  adminToggleFranchisingCategoryEnabled,
  adminToggleFranchisingItemEnabled,
  adminToggleFranchisingItemFeatured,
  adminToggleFranchisingItemPublication,
  adminUpdateFranchisingItemAvailability,
  adminUpdateFranchisingItemDisplayOrder,
  adminUpdateFranchisingOrderStatus,
  mergeWithCoreFranchisingCategories,
  sanitizeFranchisingSlug,
  subscribeToAllFranchisingCategoriesForAdmin,
  subscribeToAllFranchisingItemsForAdmin,
  subscribeToAllFranchisingOrdersForAdmin,
  subscribeToAllFranchisingPrivateSecretsForAdmin,
} from '../../services/franchisingService';
import { uploadAdminImageAsset } from '../../services/adminService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface FranchisingManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

type FranchisingAdminSubTab = 'items' | 'categories' | 'orders';

const ORDER_STATUS_LABELS: Record<
  FranchisingOrderStatus,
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
  FranchisingItemAvailability,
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

export const FranchisingManagementTab: React.FC<FranchisingManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const [subTab, setSubTab] = useState<FranchisingAdminSubTab>('items');
  const [categories, setCategories] = useState<FranchisingCategory[]>(() =>
    mergeWithCoreFranchisingCategories([], true)
  );
  const [items, setItems] = useState<FranchisingItem[]>([]);
  const [orders, setOrders] = useState<FranchisingOrderRecord[]>([]);
  const [privateSecretsMap, setPrivateSecretsMap] = useState<Record<string, FranchisingPrivateSecret>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);

  // Filters
  const [itemSearch, setItemSearch] = useState('');
  const [itemCategoryFilter, setItemCategoryFilter] = useState<string>('all');
  const [itemPubFilter, setItemPubFilter] = useState<'all' | 'published' | 'draft' | 'disabled' | 'featured'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | FranchisingOrderStatus>('all');

  // Item Modal State
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FranchisingItem | null>(null);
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
    availabilityStatus: FranchisingItemAvailability;
    publicationStatus: FranchisingPublicationStatus;
    enabled: boolean;
    featured: boolean;
    displayOrder: string;
    deliveryNote: string;
    fulfillmentInstructions: string;
    packages: FranchisingPackageOption[];
    // Admin-only private secrets (never exposed to customers/resellers)
    purchasePriceBdt: string;
    supplierName: string;
    supplierCredentialsNote: string;
    internalFulfillmentNote: string;
  }>({
    categoryId: '',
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
  const [editingCat, setEditingCat] = useState<FranchisingCategory | null>(null);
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
  const [bannerTargetCat, setBannerTargetCat] = useState<FranchisingCategory | null>(null);
  const [bannerForm, setBannerForm] = useState<{
    imageUrl: string;
    enabled: boolean;
    titleBn: string;
    subtitleBn: string;
    ctaLabelBn: string;
    actionType: FranchisingCategoryBannerActionType;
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
  const [bannerPreviewViewport, setBannerPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');

  // Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'item'; item: FranchisingItem }
    | { type: 'category'; category: FranchisingCategory }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Order Status Modal State
  const [selectedOrder, setSelectedOrder] = useState<FranchisingOrderRecord | null>(null);
  const [orderNextStatus, setOrderNextStatus] = useState<FranchisingOrderStatus>('pending');
  const [orderAdminNote, setOrderAdminNote] = useState('');
  const [orderFulfillmentRef, setOrderFulfillmentRef] = useState('');
  const [orderFulfillmentVerified, setOrderFulfillmentVerified] = useState(false);
  const [isUpdatingOrder, setIsUpdatingOrder] = useState(false);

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

    const unsubCats = subscribeToAllFranchisingCategoriesForAdmin(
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

    const unsubItems = subscribeToAllFranchisingItemsForAdmin(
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

    const unsubOrders = subscribeToAllFranchisingOrdersForAdmin(
      (list) => {
        setOrders(list);
      },
      (err) => {
        onFeedbackRef.current('error', err.message);
      }
    );

    const unsubSecrets = subscribeToAllFranchisingPrivateSecretsForAdmin(
      (map) => {
        setPrivateSecretsMap(map);
      },
      () => {
        // Non-blocking if collection is empty
      }
    );

    return () => {
      unsubCats();
      unsubItems();
      unsubOrders();
      unsubSecrets();
    };
  }, [isAuthorizedAdmin]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, FranchisingCategory>();
    for (const c of categories) map.set(c.categoryId, c);
    return map;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (itemCategoryFilter !== 'all' && item.categoryId !== itemCategoryFilter) return false;
      if (itemPubFilter === 'published' && (item.publicationStatus !== 'published' || !item.enabled)) {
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

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((order) => {
      if (orderStatusFilter !== 'all' && order.status !== orderStatusFilter) return false;
      if (q) {
        const hay = `${order.orderId} ${order.itemName} ${order.customerName} ${order.customerPhone} ${order.ownerName} ${order.ownerEmail} ${order.targetUrlOrAccount}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, orderSearch, orderStatusFilter]);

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

  const openCreateItemModal = () => {
    setEditingItem(null);
    setItemForm({
      categoryId: categories[0]?.categoryId || 'cat-digital-products',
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

  const openEditItemModal = (item: FranchisingItem) => {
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
        targetId: editingItem?.itemId || `frn-${Date.now()}`,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setItemForm((prev) => ({ ...prev, imageUrl: url }));
      onFeedback('success', 'সার্ভিস/প্রোডাক্টের মূল ছবি সফলভাবে আপলোড হয়েছে।');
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
        targetId: `${editingItem?.itemId || 'frn'}-gallery-${Date.now()}`,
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
    const nextPkg: FranchisingPackageOption = {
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
    patch: Partial<FranchisingPackageOption>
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
    overrideStatus?: FranchisingPublicationStatus
  ) => {
    if (isSavingItem) return;
    const selectedCatId = itemForm.categoryId || categories[0]?.categoryId || 'cat-digital-products';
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
      const savedItem = await adminSaveFranchisingItem({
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

      // Save Admin-Only Private Purchase Price & Supplier Credentials in isolated admin collection
      const purchasePriceNum = Number(itemForm.purchasePriceBdt || 0);
      const hasSecretData =
        purchasePriceNum > 0 ||
        Boolean(itemForm.supplierName.trim()) ||
        Boolean(itemForm.supplierCredentialsNote.trim()) ||
        Boolean(itemForm.internalFulfillmentNote.trim()) ||
        Boolean(privateSecretsMap[savedItem.itemId]);

      if (hasSecretData) {
        const savedSecret = await adminSaveFranchisingPrivateSecret({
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
          ? `ফ্র্যাঞ্চাইজিং আইটেম "${savedItem.name}" সফলভাবে আপডেট হয়েছে।`
          : effectivePubStatus === 'published'
          ? `নতুন ফ্র্যাঞ্চাইজিং আইটেম "${savedItem.name}" সফলভাবে প্রকাশিত (Published) হয়েছে।`
          : `ফ্র্যাঞ্চাইজিং আইটেম "${savedItem.name}" ড্রাফট হিসেবে সংরক্ষিত হয়েছে।`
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

  const openEditCatModal = (cat: FranchisingCategory) => {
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
      const savedCat = await adminSaveFranchisingCategory({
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
        mergeWithCoreFranchisingCategories(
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
  const openBannerModal = (cat: FranchisingCategory) => {
    setBannerTargetCat(cat);
    const existing: FranchisingCategoryBanner | null | undefined = cat.banner;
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
        targetId: `franchising-cat-banner-${bannerTargetCat.categoryId}`,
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
      await adminSaveFranchisingCategoryBanner(bannerTargetCat, {
        imageUrl: bannerForm.imageUrl,
        enabled: bannerForm.enabled,
        titleBn: bannerForm.titleBn,
        subtitleBn: bannerForm.subtitleBn,
        ctaLabelBn: bannerForm.ctaLabelBn,
        actionType: bannerForm.actionType,
        actionTarget: bannerForm.actionTarget,
      });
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
      await adminDeleteFranchisingCategoryBanner(bannerTargetCat);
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
      const result = await adminSeedStarterFranchisingCatalog();
      onFeedback(
        'success',
        `স্টার্টার ফ্র্যাঞ্চাইজিং ক্যাটালগ লোড সম্পন্ন হয়েছে: নতুন ক্যাটাগরি ${result.categoriesCreated}টি, নতুন প্রোডাক্ট/সার্ভিস ${result.itemsCreated}টি।`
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
        await adminDeleteFranchisingItem(deleteTarget.item);
        onFeedback('success', `"${deleteTarget.item.name}" সফলভাবে ডিলিট করা হয়েছে।`);
      } else {
        await adminDeleteFranchisingCategory(deleteTarget.category);
        onFeedback('success', `ক্যাটাগরি "${deleteTarget.category.nameBn}" ডিলিট করা হয়েছে।`);
      }
      setDeleteTarget(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'ডিলিট করা যায়নি।');
    } finally {
      setIsDeleting(false);
    }
  };

  const openOrderModal = (order: FranchisingOrderRecord) => {
    setSelectedOrder(order);
    setOrderNextStatus(order.status);
    setOrderAdminNote(order.adminNote || '');
    setOrderFulfillmentRef(order.fulfillmentReference || '');
    setOrderFulfillmentVerified(Boolean(order.fulfillmentVerified));
  };

  const handleUpdateOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;

    if (orderNextStatus === 'completed') {
      if (!orderFulfillmentVerified) {
        onFeedback(
          'error',
          'অর্ডার Completed করার পূর্বে প্রকৃত সার্ভিস/প্রোডাক্ট ডেলিভারি সম্পন্ন হয়েছে মর্মে চেকবক্সে টিক দিন।'
        );
        return;
      }
      if (!orderFulfillmentRef.trim() && !orderAdminNote.trim()) {
        onFeedback(
          'error',
          'অর্ডার Completed করার পূর্বে ডেলিভারি রেফারেন্স অথবা অ্যাডমিন ডেলিভারি নোট লিখুন।'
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
      const res = await adminUpdateFranchisingOrderStatus({
        orderId: selectedOrder.orderId,
        status: orderNextStatus,
        adminNote: orderAdminNote,
        fulfillmentVerified: orderNextStatus === 'completed' ? true : orderFulfillmentVerified,
        fulfillmentReference: orderFulfillmentRef,
      });
      const patchOrder = (o: FranchisingOrderRecord): FranchisingOrderRecord => ({
        ...o,
        status: res.status,
        adminNote: res.adminNote,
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
      onFeedback(
        'success',
        res.messageBn ||
          `ফ্র্যাঞ্চাইজিং অর্ডার #${selectedOrder.orderId} এর স্ট্যাটাস "${res.status}" এ আপডেট হয়েছে।`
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
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#064E3B] text-[#FFFBEB] flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
              Franchising Management — ডিজিটাল প্রোডাক্ট ও অনলাইন সার্ভিস মার্কেটপ্লেস
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              ক্যাটাগরি ও স্বতন্ত্র ক্যাটাগরি ব্যানার, ডিজিটাল প্রোডাক্ট/সার্ভিস (প্যাকেজ, গোপন ক্রয়মূল্য, ফিচার্ড) এবং ভেরিফায়েড অর্ডার ডেলিভারি পরিচালনা করুন।
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSeeding}
            onClick={handleSeedStarterCatalog}
            className="px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isSeeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>৪টি কোর ক্যাটাগরি ও স্টার্টার ক্যাটালগ লোড</span>
          </button>
          <button
            type="button"
            onClick={openCreateCatModal}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span>+ নতুন ক্যাটাগরি</span>
          </button>
          <button
            type="button"
            onClick={openCreateItemModal}
            className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন প্রোডাক্ট / সার্ভিস যোগ করুন</span>
          </button>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">ক্যাটাগরি ও সক্রিয় ব্যানার</div>
          <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">
            {stats.categoriesCount} <span className="text-xs font-semibold text-emerald-700">({stats.activeBannersCount} ব্যানার)</span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">লাইভ প্রকাশিত সার্ভিস</div>
          <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">
            {stats.publishedCount} / {stats.itemsCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">ফিচার্ড সার্ভিস</div>
          <div className="text-xl font-bold text-amber-700 tabular-nums mt-1">{stats.featuredCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">মোট ফ্র্যাঞ্চাইজিং অর্ডার</div>
          <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">{stats.ordersCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-[11px] font-semibold text-slate-500">অপেক্ষমাণ অর্ডার (Pending)</div>
          <div className="text-xl font-bold text-amber-700 tabular-nums mt-1">{stats.pendingOrdersCount}</div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('items')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            subTab === 'items'
              ? 'bg-[#064E3B] text-[#FFFBEB]'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <PackageCheck className="w-4 h-4" />
          <span>প্রোডাক্ট ও সার্ভিস ({items.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('categories')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            subTab === 'categories'
              ? 'bg-[#064E3B] text-[#FFFBEB]'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>ক্যাটাগরি ও স্বতন্ত্র ব্যানার ({categories.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            subTab === 'orders'
              ? 'bg-[#064E3B] text-[#FFFBEB]'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>অর্ডার ও ডেলিভারি ভেরিফিকেশন ({orders.length})</span>
        </button>
      </div>

      {/* SUB-TAB 1: PRODUCTS & SERVICES */}
      {subTab === 'items' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="সার্ভিস বা প্রোডাক্টের নাম দিয়ে খুঁজুন..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <select
              value={itemCategoryFilter}
              onChange={(e) => setItemCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="all">সকল ক্যাটাগরি</option>
              {categories.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.nameBn} ({c.nameEn})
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
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="all">সকল স্ট্যাটাস</option>
              <option value="published">Published & Enabled</option>
              <option value="featured">Featured (ফিচার্ড)</option>
              <option value="draft">Unpublished (Draft)</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>

          {isLoading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-700" />
              ফ্র্যাঞ্চাইজিং ক্যাটালগ লোড হচ্ছে...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-800">
                এখনো কোনো ফ্র্যাঞ্চাইজিং প্রোডাক্ট বা সার্ভিস পাওয়া যায়নি।
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                আপনি "নতুন প্রোডাক্ট / সার্ভিস যোগ করুন" বাটনে ক্লিক করে নতুন আইটেম যোগ করতে পারেন অথবা "৪টি কোর ক্যাটাগরি ও স্টার্টার ক্যাটালগ লোড" ব্যবহার করে Digital Products, SMM, Page Design ও Other Digital Services শুরু করতে পারেন।
              </p>
              <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={openCreateItemModal}
                  className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন প্রোডাক্ট / সার্ভিস যোগ করুন</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredItems.map((item) => {
                const availInfo = AVAILABILITY_LABELS[item.availabilityStatus];
                const isLive = item.publicationStatus === 'published' && item.enabled;
                const secret = privateSecretsMap[item.itemId];
                const pkgCount = Array.isArray(item.packages)
                  ? item.packages.filter((p) => p.enabled).length
                  : 0;
                return (
                  <div
                    key={item.itemId}
                    className={`bg-white rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-shadow hover:shadow-sm ${
                      isLive ? 'border-slate-200' : 'border-amber-200 bg-amber-50/20'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start gap-3">
                        <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                          {item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Briefcase className="w-6 h-6 text-emerald-700/60" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold text-emerald-800 truncate">
                              {item.categoryName}
                            </span>
                            {item.featured && (
                              <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 shrink-0">
                                <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                Featured
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 line-clamp-2 mt-0.5">
                            {item.name}
                          </h3>
                          <div className="flex flex-wrap items-baseline gap-2 mt-1 tabular-nums">
                            <span className="text-sm font-extrabold text-[#064E3B]">
                              রিসেলার: {formatBdtPrice(item.resellerPriceBdt)}
                            </span>
                            <span className="text-xs text-slate-500">
                              বিক্রয়: {formatBdtPrice(item.sellingPriceBdt ?? item.regularPriceBdt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2">
                        {item.shortDescription || item.description}
                      </p>

                      {/* Metadata: Packages, Inline Display Order Stepper & Private Admin Cost */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5">
                        <div className="inline-flex items-center gap-2">
                          <span>
                            প্যাকেজ: <strong className="text-slate-800">{pkgCount > 0 ? `${pkgCount}টি` : 'স্ট্যান্ডার্ড'}</strong>
                          </span>
                          <span className="text-slate-300">•</span>
                          <label className="inline-flex items-center gap-1">
                            <span>ক্রম #</span>
                            <input
                              type="number"
                              min={0}
                              defaultValue={item.displayOrder ?? 0}
                              onBlur={async (e) => {
                                const nextOrder = Number(e.target.value || 0);
                                if (nextOrder === (item.displayOrder ?? 0)) return;
                                try {
                                  await adminUpdateFranchisingItemDisplayOrder(item, nextOrder);
                                  onFeedback(
                                    'success',
                                    `"${item.name}" এর ডিসপ্লে ক্রম #${nextOrder} এ আপডেট হয়েছে।`
                                  );
                                } catch (err) {
                                  onFeedback(
                                    'error',
                                    err instanceof Error ? err.message : 'ক্রম আপডেট ব্যর্থ'
                                  );
                                }
                              }}
                              className="w-12 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-slate-900 font-bold tabular-nums text-[11px]"
                            />
                          </label>
                        </div>
                        {secret && secret.purchasePriceBdt > 0 && (
                          <span className="text-slate-700 font-semibold inline-flex items-center gap-1" title="শুধুমাত্র অ্যাডমিন দেখতে পাচ্ছেন">
                            <Lock className="w-3 h-3 text-amber-700" />
                            ক্রয়মূল্য: {formatBdtPrice(secret.purchasePriceBdt)}
                          </span>
                        )}
                      </div>

                      {/* Status & Availability Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-md border font-semibold ${
                            isLive
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {item.publicationStatus === 'published' ? 'Published' : 'Draft'} •{' '}
                          {item.enabled ? 'Enabled' : 'Disabled'}
                        </span>

                        <select
                          aria-label="Availability"
                          value={item.availabilityStatus}
                          onChange={async (e) => {
                            try {
                              await adminUpdateFranchisingItemAvailability(
                                item,
                                e.target.value as FranchisingItemAvailability
                              );
                              onFeedback('success', `"${item.name}" এর অ্যাভেইলেবিলিটি আপডেট হয়েছে।`);
                            } catch (err) {
                              onFeedback(
                                'error',
                                err instanceof Error ? err.message : 'আপডেট ব্যর্থ'
                              );
                            }
                          }}
                          className={`px-2 py-0.5 rounded-md border font-semibold cursor-pointer ${availInfo.className}`}
                        >
                          <option value="available">Available</option>
                          <option value="limited">Limited</option>
                          <option value="unavailable">Unavailable</option>
                        </select>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 pt-2 border-t border-slate-100 text-[11px]">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleFranchisingItemPublication(
                              item,
                              item.publicationStatus === 'published' ? 'draft' : 'published'
                            );
                          } catch (err) {
                            onFeedback('error', err instanceof Error ? err.message : 'ত্রুটি');
                          }
                        }}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {item.publicationStatus === 'published' ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Draft</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Publish</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleFranchisingItemEnabled(item, !item.enabled);
                          } catch (err) {
                            onFeedback('error', err instanceof Error ? err.message : 'ত্রুটি');
                          }
                        }}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Power
                          className={`w-3.5 h-3.5 ${item.enabled ? 'text-emerald-700' : 'text-rose-600'}`}
                        />
                        <span>{item.enabled ? 'Disable' : 'Enable'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleFranchisingItemFeatured(item, !item.featured);
                          } catch (err) {
                            onFeedback('error', err instanceof Error ? err.message : 'ত্রুটি');
                          }
                        }}
                        className={`px-2 py-1.5 rounded-lg border font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                          item.featured
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${item.featured ? 'fill-amber-500 text-amber-500' : ''}`} />
                        <span>Feature</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditItemModal(item)}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ type: 'item', item })}
                        className="px-2 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 font-semibold text-rose-700 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: CATEGORY & INDEPENDENT CATEGORY BANNER MANAGEMENT */}
      {subTab === 'categories' && (
        <div className="space-y-4">
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="font-bold">স্বতন্ত্র ক্যাটাগরি ব্যানার সিস্টেম:</span> প্রতিটি ক্যাটাগরির জন্য আলাদা প্রমোশনাল ব্যানার আপলোড, প্রিভিউ, চালু/বন্ধ বা ডিলিট করতে পারবেন। এক ক্যাটাগরির ব্যানার পরিবর্তন করলে অন্য ক্যাটাগরির ব্যানার পরিবর্তন হবে না।
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">কোনো ফ্র্যাঞ্চাইজিং ক্যাটাগরি নেই</p>
              <p className="text-xs text-slate-500">
                উপরের "+ নতুন ক্যাটাগরি" অথবা "৪টি কোর ক্যাটাগরি ও স্টার্টার ক্যাটালগ লোড" বাটন ব্যবহার করুন।
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {categories.map((cat) => {
                const count = items.filter((i) => i.categoryId === cat.categoryId).length;
                const hasBanner = Boolean(cat.banner && cat.banner.imageUrl);
                const bannerEnabled = Boolean(cat.banner && cat.banner.enabled && cat.banner.imageUrl);
                return (
                  <div
                    key={cat.categoryId}
                    className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-slate-400">
                            ক্রম #{cat.orderIndex} • ID: {cat.categoryId}
                          </div>
                          <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                            {cat.nameBn}
                          </h3>
                          <div className="text-xs font-medium text-emerald-800">{cat.nameEn}</div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            cat.enabled
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {cat.enabled ? 'Enabled' : 'Disabled'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-2">
                        {cat.description || 'কোনো বিবরণ যুক্ত করা হয়নি।'}
                      </p>

                      {/* Independent Category Banner Preview Strip */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                            <ImageIcon className="w-3.5 h-3.5 text-emerald-700" />
                            ক্যাটাগরি প্রমোশনাল ব্যানার
                          </span>
                          {hasBanner ? (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                bannerEnabled
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {bannerEnabled ? 'ব্যানার চালু (Active)' : 'ব্যানার বন্ধ (Disabled)'}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-400">
                              ব্যানার সেট করা নেই
                            </span>
                          )}
                        </div>

                        {hasBanner && cat.banner ? (
                          <div className="space-y-2">
                            <div className="relative rounded-lg overflow-hidden aspect-[21/7] bg-slate-900 border border-slate-200">
                              <img
                                src={cat.banner.imageUrl}
                                alt={cat.banner.titleBn || cat.nameBn}
                                className="w-full h-full object-cover"
                              />
                              {(cat.banner.titleBn || cat.banner.subtitleBn) && (
                                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/75 via-slate-950/35 to-transparent flex flex-col justify-end p-2.5">
                                  {cat.banner.titleBn && (
                                    <div className="text-xs font-bold text-white line-clamp-1">
                                      {cat.banner.titleBn}
                                    </div>
                                  )}
                                  {cat.banner.subtitleBn && (
                                    <div className="text-[10px] text-slate-200 line-clamp-1">
                                      {cat.banner.subtitleBn}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await adminToggleFranchisingCategoryBannerEnabled(
                                      cat,
                                      !cat.banner?.enabled
                                    );
                                    onFeedback(
                                      'success',
                                      `"${cat.nameBn}" ক্যাটাগরির ব্যানার স্ট্যাটাস আপডেট হয়েছে।`
                                    );
                                  } catch (err) {
                                    onFeedback(
                                      'error',
                                      err instanceof Error ? err.message : 'ত্রুটি'
                                    );
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold text-slate-700 cursor-pointer"
                              >
                                {cat.banner.enabled ? 'ব্যানার Disable করুন' : 'ব্যানার Enable করুন'}
                              </button>

                              <button
                                type="button"
                                onClick={() => openBannerModal(cat)}
                                className="px-2.5 py-1 rounded-lg bg-[#064E3B] text-[#FFFBEB] font-semibold cursor-pointer"
                              >
                                ব্যানার পরিবর্তন / প্রিভিউ
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openBannerModal(cat)}
                            className="w-full py-2.5 rounded-lg border border-dashed border-emerald-400 bg-white hover:bg-emerald-50/50 text-emerald-900 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            <span>এই ক্যাটাগরির ব্যানার আপলোড / সেট করুন</span>
                          </button>
                        )}
                      </div>

                      <div className="text-[11px] font-semibold text-slate-500">
                        এই ক্যাটাগরিতে মোট প্রোডাক্ট/সার্ভিস: {count}টি
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await adminToggleFranchisingCategoryEnabled(cat, !cat.enabled);
                          } catch (err) {
                            onFeedback('error', err instanceof Error ? err.message : 'ত্রুটি');
                          }
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
                      >
                        {cat.enabled ? 'ক্যাটাগরি Disable' : 'ক্যাটাগরি Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCatModal(cat)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ type: 'category', category: cat })}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 font-semibold text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: ORDERS & ORDER STATUS MANAGEMENT */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Order ID, রিসেলার, কাস্টমার ফোন বা সার্ভিসের নাম..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <select
              value={orderStatusFilter}
              onChange={(e) =>
                setOrderStatusFilter(e.target.value as 'all' | FranchisingOrderStatus)
              }
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
            >
              <option value="all">সকল অর্ডার স্ট্যাটাস</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center text-xs text-slate-500">
              কোনো ফ্র্যাঞ্চাইজিং অর্ডার পাওয়া যায়নি।
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-bold">Order ID</th>
                      <th className="px-4 py-3 font-bold">প্রোডাক্ট / সার্ভিস ও প্যাকেজ</th>
                      <th className="px-4 py-3 font-bold">রিসেলার ও কাস্টমার</th>
                      <th className="px-4 py-3 font-bold">ডেলিভারি অ্যাকাউন্ট ও পেমেন্ট</th>
                      <th className="px-4 py-3 font-bold">মোট মূল্য</th>
                      <th className="px-4 py-3 font-bold">স্ট্যাটাস</th>
                      <th className="px-4 py-3 font-bold text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOrders.map((order) => {
                      const badge = ORDER_STATUS_LABELS[order.status];
                      const isWallet = order.paymentMethod === 'wallet';
                      return (
                        <tr key={order.orderId} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            #{order.orderId}
                            <div className="text-[10px] font-sans text-slate-400 font-normal">
                              {new Date(order.createdAt).toLocaleString('bn-BD')}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{order.itemName}</div>
                            {order.selectedPackageLabel && (
                              <div className="text-[11px] font-semibold text-emerald-800">
                                প্যাকেজ: {order.selectedPackageLabel}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-500">
                              {order.categoryName} • Qty: {order.quantity}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{order.customerName}</div>
                            <div className="text-[11px] text-slate-500">{order.customerPhone}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[180px]">
                              রিসেলার: {order.ownerEmail || order.ownerUid}
                            </div>
                          </td>
                          <td className="px-4 py-3 max-w-[220px]">
                            <div className="truncate font-medium text-slate-700" title={order.targetUrlOrAccount}>
                              {order.targetUrlOrAccount}
                            </div>
                            <div className="text-[10px] font-semibold text-emerald-800 mt-0.5">
                              {isWallet
                                ? `Main Reseller Wallet (${order.paymentStatus || 'reserved'})`
                                : `রেফারেন্স: ${order.paymentReference || 'N/A'}`}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-bold text-[#064E3B] tabular-nums whitespace-nowrap">
                            {formatBdtPrice(order.totalAmountBdt)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${badge.className}`}
                            >
                              {badge.labelBn}
                            </span>
                            {order.fulfillmentVerified && (
                              <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                                ✓ Verified Fulfilment
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openOrderModal(order)}
                              className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-semibold text-[11px] cursor-pointer"
                            >
                              পরিচালনা করুন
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

      {/* MODAL: INDEPENDENT CATEGORY BANNER MANAGER + LIVE PREVIEW */}
      {bannerTargetCat && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  স্বতন্ত্র ক্যাটাগরি ব্যানার — {bannerTargetCat.nameBn} ({bannerTargetCat.nameEn})
                </h3>
                <p className="text-slate-500 mt-0.5">
                  এই ব্যানারটি শুধুমাত্র "{bannerTargetCat.nameBn}" ক্যাটাগরি ওপেন করলে উপরে প্রদর্শিত হবে। অন্য কোনো ক্যাটাগরির ব্যানার পরিবর্তন হবে না।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBannerTargetCat(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategoryBanner} className="space-y-4">
              {/* Upload from phone/computer or paste URL */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      ব্যানার ইমেজ আপলোড করুন (মোবাইল বা কম্পিউটার থেকে)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      প্রস্তাবিত রেশিও: 21:7 বা 16:7 (PNG, JPG, WEBP)
                    </div>
                  </div>
                  <label className="px-3.5 py-2 rounded-xl bg-[#064E3B] text-[#FFFBEB] font-bold cursor-pointer inline-flex items-center gap-1.5">
                    <ImagePlus className="w-4 h-4" />
                    <span>
                      {bannerUploadProgress !== null
                        ? `আপলোড হচ্ছে ${bannerUploadProgress}%`
                        : bannerForm.imageUrl
                        ? 'ব্যানার ছবি পরিবর্তন (Replace)'
                        : 'ব্যানার ছবি আপলোড করুন'}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleUploadCategoryBannerImage}
                      className="hidden"
                    />
                  </label>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    অথবা সরাসরি ব্যানার ছবির URL দিন *
                  </label>
                  <input
                    type="text"
                    required
                    value={bannerForm.imageUrl}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, imageUrl: e.target.value }))
                    }
                    placeholder="https://... অথবা /assets/..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>
              </div>

              {/* Banner Headline, Subtitle & Click Action */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ব্যানার শিরোনাম (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={bannerForm.titleBn}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, titleBn: e.target.value }))
                    }
                    placeholder="যেমন: প্রিমিয়াম AI ও সফটওয়্যার সাবস্ক্রিপশন"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    সাবটাইটেল / অফার বার্তা (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={bannerForm.subtitleBn}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, subtitleBn: e.target.value }))
                    }
                    placeholder="যেমন: রিসেলার স্পেশাল রেটে ভেরিফায়েড ডেলিভারি"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ক্লিক অ্যাকশন টাইপ (Click Action)
                  </label>
                  <select
                    value={bannerForm.actionType}
                    onChange={(e) =>
                      setBannerForm((prev) => ({
                        ...prev,
                        actionType: e.target.value as FranchisingCategoryBannerActionType,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="none">None (শুধু ব্যানার প্রদর্শন)</option>
                    <option value="item">নির্দিষ্ট প্রোডাক্ট/সার্ভিস ওপেন করুন</option>
                    <option value="category">অন্য ক্যাটাগরিতে যান</option>
                    <option value="route">অ্যাপের অভ্যন্তরীণ পেইজ (Route)</option>
                    <option value="external_url">বাহ্যিক লিংক (External URL)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ক্লিক টার্গেট / গন্তব্য
                  </label>
                  {bannerForm.actionType === 'item' ? (
                    <select
                      value={bannerForm.actionTarget}
                      onChange={(e) =>
                        setBannerForm((prev) => ({ ...prev, actionTarget: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="">সার্ভিস নির্বাচন করুন</option>
                      {items
                        .filter((i) => i.categoryId === bannerTargetCat.categoryId)
                        .map((i) => (
                          <option key={i.itemId} value={i.itemId}>
                            {i.name}
                          </option>
                        ))}
                    </select>
                  ) : bannerForm.actionType === 'category' ? (
                    <select
                      value={bannerForm.actionTarget}
                      onChange={(e) =>
                        setBannerForm((prev) => ({ ...prev, actionTarget: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="">ক্যাটাগরি নির্বাচন করুন</option>
                      {categories.map((c) => (
                        <option key={c.categoryId} value={c.categoryId}>
                          {c.nameBn}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled={bannerForm.actionType === 'none'}
                      value={bannerForm.actionTarget}
                      onChange={(e) =>
                        setBannerForm((prev) => ({ ...prev, actionTarget: e.target.value }))
                      }
                      placeholder={
                        bannerForm.actionType === 'route'
                          ? '/services/franchising'
                          : 'https://...'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-100"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    বাটন টেক্সট (CTA Label)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={bannerForm.ctaLabelBn}
                    onChange={(e) =>
                      setBannerForm((prev) => ({ ...prev, ctaLabelBn: e.target.value }))
                    }
                    placeholder="যেমন: অফার দেখুন"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer bg-emerald-50/60 border border-emerald-200 rounded-xl px-3.5 py-2">
                <input
                  type="checkbox"
                  checked={bannerForm.enabled}
                  onChange={(e) =>
                    setBannerForm((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                />
                <span>ব্যানার সক্রিয় রাখুন (Enable Banner on {bannerTargetCat.nameBn})</span>
              </label>

              {/* LIVE PREVIEW BEFORE PUBLISHING (Desktop & Mobile Responsive Preview) */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    পাবলিশ করার পূর্বে লাইভ প্রিভিউ (Live Banner Preview)
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setBannerPreviewViewport('desktop')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                        bannerPreviewViewport === 'desktop'
                          ? 'bg-[#064E3B] text-[#FFFBEB]'
                          : 'text-slate-600'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerPreviewViewport('mobile')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                        bannerPreviewViewport === 'mobile'
                          ? 'bg-[#064E3B] text-[#FFFBEB]'
                          : 'text-slate-600'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      Mobile
                    </button>
                  </div>
                </div>

                {bannerForm.imageUrl ? (
                  <div
                    className={`mx-auto rounded-2xl overflow-hidden border border-slate-200 bg-slate-900 relative ${
                      bannerPreviewViewport === 'mobile'
                        ? 'max-w-[360px] aspect-[16/7]'
                        : 'w-full aspect-[21/7]'
                    }`}
                  >
                    <img
                      src={bannerForm.imageUrl}
                      alt="Banner Live Preview"
                      className="w-full h-full object-cover"
                    />
                    {(bannerForm.titleBn || bannerForm.subtitleBn || bannerForm.ctaLabelBn) && (
                      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/40 to-transparent flex flex-col justify-end p-4">
                        {bannerForm.titleBn && (
                          <div className="text-sm sm:text-base font-bold text-white">
                            {bannerForm.titleBn}
                          </div>
                        )}
                        {bannerForm.subtitleBn && (
                          <div className="text-xs text-slate-200 mt-0.5">
                            {bannerForm.subtitleBn}
                          </div>
                        )}
                        {bannerForm.ctaLabelBn && (
                          <div className="mt-2">
                            <span className="inline-block px-3 py-1 rounded-lg bg-[#D97706] text-white text-[11px] font-bold">
                              {bannerForm.ctaLabelBn}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-8 text-center text-slate-400">
                    প্রিভিউ দেখতে উপরে ব্যানার ছবি আপলোড করুন অথবা URL দিন।
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {bannerTargetCat.banner?.imageUrl ? (
                  <button
                    type="button"
                    disabled={isDeletingBanner}
                    onClick={handleDeleteCategoryBanner}
                    className="px-3.5 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {isDeletingBanner ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>ব্যানার মুছে ফেলুন (Delete Banner)</span>
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBannerTargetCat(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingBanner}
                    className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isSavingBanner && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>ব্যানার সংরক্ষণ ও প্রকাশ করুন</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT PRODUCT OR SERVICE */}
      {isItemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                {editingItem
                  ? `সার্ভিস/প্রোডাক্ট এডিট — ${editingItem.name}`
                  : 'নতুন ফ্র্যাঞ্চাইজিং প্রোডাক্ট বা সার্ভিস যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsItemModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">ক্যাটাগরি *</label>
                    <button
                      type="button"
                      onClick={openCreateCatModal}
                      className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                    >
                      + নতুন ক্যাটাগরি তৈরি করুন
                    </button>
                  </div>
                  <select
                    required
                    value={itemForm.categoryId}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, categoryId: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">ক্যাটাগরি নির্বাচন করুন</option>
                    {categories.map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.nameBn} ({c.nameEn})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    প্রোডাক্ট / সার্ভিসের নাম *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={240}
                    value={itemForm.name}
                    onChange={(e) => setItemForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="যেমন: ChatGPT Plus / Canva Pro / FB Page Followers"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              {/* Pricing Row */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Regular Price (৳) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    required
                    value={itemForm.regularPriceBdt}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, regularPriceBdt: e.target.value }))
                    }
                    placeholder="যেমন: 600"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Selling Price (৳)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={itemForm.sellingPriceBdt}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, sellingPriceBdt: e.target.value }))
                    }
                    placeholder="যেমন: 500"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Reseller Price (৳) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    required
                    value={itemForm.resellerPriceBdt}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, resellerPriceBdt: e.target.value }))
                    }
                    placeholder="যেমন: 250"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Availability *</label>
                  <select
                    value={itemForm.availabilityStatus}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        availabilityStatus: e.target.value as FranchisingItemAvailability,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="available">Available (চালু আছে)</option>
                    <option value="limited">Limited (সীমিত)</option>
                    <option value="unavailable">Unavailable (বন্ধ/শেষ)</option>
                  </select>
                </div>
              </div>

              {/* Visibility, Featured & Display Order */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Publication Status</label>
                  <select
                    value={itemForm.publicationStatus}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        publicationStatus: e.target.value as FranchisingPublicationStatus,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="published">Published (প্রকাশিত)</option>
                    <option value="draft">Draft (গোপন)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Display Order (ক্রম)</label>
                  <input
                    type="number"
                    min={0}
                    value={itemForm.displayOrder}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, displayOrder: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div className="flex items-end">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 w-full">
                    <input
                      type="checkbox"
                      checked={itemForm.enabled}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="rounded text-emerald-700"
                    />
                    <span>Enable Service</span>
                  </label>
                </div>

                <div className="flex items-end">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 w-full">
                    <input
                      type="checkbox"
                      checked={itemForm.featured}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, featured: e.target.checked }))
                      }
                      className="rounded text-amber-600"
                    />
                    <span>Featured (ফিচার্ড)</span>
                  </label>
                </div>
              </div>

              {/* Packages / Subscription Duration Builder */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-800">
                      প্যাকেজ বা সাবস্ক্রিপশন মেয়াদ অপশনসমূহ (Packages / Durations)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      যেমন: ১ মাস / ৬ মাস / ১ বছর অথবা 1,000 Followers / 5,000 Followers
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addPackageRow}
                    className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FFFBEB] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ প্যাকেজ যোগ করুন</span>
                  </button>
                </div>

                {itemForm.packages.length > 0 && (
                  <div className="space-y-2">
                    {itemForm.packages.map((pkg) => (
                      <div
                        key={pkg.packageId}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200"
                      >
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            value={pkg.label}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, { label: e.target.value })
                            }
                            placeholder="প্যাকেজ নাম (যেমন: ১ বছর প্রো)"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={pkg.durationLabel || ''}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, { durationLabel: e.target.value })
                            }
                            placeholder="মেয়াদ (1 Year)"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min={0}
                            value={pkg.regularPriceBdt}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, {
                                regularPriceBdt: Number(e.target.value || 0),
                                sellingPriceBdt: Number(e.target.value || 0),
                              })
                            }
                            placeholder="রেগুলার ৳"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <input
                            type="number"
                            min={1}
                            value={pkg.resellerPriceBdt}
                            onChange={(e) =>
                              updatePackageRow(pkg.packageId, {
                                resellerPriceBdt: Number(e.target.value || 0),
                              })
                            }
                            placeholder="রিসেলার ৳"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                          />
                        </div>
                        <div className="sm:col-span-2 flex items-center justify-end gap-2">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pkg.enabled}
                              onChange={(e) =>
                                updatePackageRow(pkg.packageId, { enabled: e.target.checked })
                              }
                            />
                            <span className="text-[11px]">চালু</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => removePackageRow(pkg.packageId)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  সংক্ষিপ্ত পরিচিতি (Short Description)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={itemForm.shortDescription}
                  onChange={(e) =>
                    setItemForm((prev) => ({ ...prev, shortDescription: e.target.value }))
                  }
                  placeholder="কার্ডে দেখানোর জন্য ১-২ লাইনের সংক্ষিপ্ত তথ্য"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  বিস্তারিত বিবরণ (Full Product / Service Description) *
                </label>
                <textarea
                  required
                  rows={3}
                  maxLength={8000}
                  value={itemForm.description}
                  onChange={(e) =>
                    setItemForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="সার্ভিসের বিস্তারিত নিয়মাবলি, মেয়াদ ও সুবিধাসমূহ লিখুন..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    কাস্টমার থেকে প্রয়োজনীয় তথ্য নির্দেশনা (Delivery Input Note)
                  </label>
                  <input
                    type="text"
                    maxLength={1000}
                    value={itemForm.deliveryNote}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, deliveryNote: e.target.value }))
                    }
                    placeholder="যেমন: গ্রাহকের সক্রিয় ইমেইল অথবা ফেসবুক পেইজ লিংক দিন"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ডেলিভারি সময় ও নির্দেশনা (Fulfilment Instructions)
                  </label>
                  <input
                    type="text"
                    maxLength={2000}
                    value={itemForm.fulfillmentInstructions}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        fulfillmentInstructions: e.target.value,
                      }))
                    }
                    placeholder="যেমন: অর্ডার নিশ্চিত হওয়ার ১৫-৬০ মিনিটের মধ্যে অ্যাক্টিভেশন"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              {/* Image & Multi-Image Gallery Upload */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    প্রোডাক্ট/সার্ভিস ছবি ও গ্যালারি (Primary Image + Gallery)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <label className="px-3 py-1.5 rounded-lg bg-[#064E3B] text-[#FFFBEB] font-semibold cursor-pointer inline-flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>
                        {uploadProgress !== null ? `আপলোড ${uploadProgress}%` : 'মূল ছবি আপলোড'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadItemImage}
                        className="hidden"
                      />
                    </label>
                    <label className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold cursor-pointer inline-flex items-center gap-1.5">
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>
                        {galleryUploadProgress !== null
                          ? `গ্যালারি ${galleryUploadProgress}%`
                          : '+ গ্যালারি ছবি'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadGalleryImage}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {itemForm.imageUrl && (
                    <div className="relative">
                      <img
                        src={itemForm.imageUrl}
                        alt="Primary Preview"
                        className="w-16 h-16 rounded-xl object-cover border-2 border-emerald-600 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setItemForm((prev) => ({ ...prev, imageUrl: '' }))}
                        className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {itemForm.galleryUrls.map((gUrl, idx) => (
                    <div key={`${gUrl}-${idx}`} className="relative">
                      <img
                        src={gUrl}
                        alt={`Gallery ${idx + 1}`}
                        className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setItemForm((prev) => ({
                            ...prev,
                            galleryUrls: prev.galleryUrls.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* ADMIN-ONLY PRIVATE PURCHASE PRICE & SUPPLIER CREDENTIALS */}
              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-amber-950 inline-flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-amber-700" />
                    <span>গোপন ক্রয়মূল্য ও সাপ্লায়ার তথ্য (Admin-Only Private Secrets)</span>
                  </div>
                  <span className="text-[10px] font-bold bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded">
                    রিসেলার বা কাস্টমার কখনোই দেখবে না
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-amber-950 mb-1">
                      গোপন ক্রয়মূল্য / Purchase Cost (৳)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={itemForm.purchasePriceBdt}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, purchasePriceBdt: e.target.value }))
                      }
                      placeholder="যেমন: 150"
                      className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-amber-950 mb-1">
                      সাপ্লায়ার / ভেন্ডরের নাম (গোপন)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={itemForm.supplierName}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, supplierName: e.target.value }))
                      }
                      placeholder="যেমন: Official Team Panel / SMM Vendor"
                      className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-amber-950 mb-1">
                      সাপ্লায়ার রেফারেন্স / ইন্টারনাল নোট (গোপন)
                    </label>
                    <input
                      type="text"
                      maxLength={2000}
                      value={itemForm.supplierCredentialsNote}
                      onChange={(e) =>
                        setItemForm((prev) => ({
                          ...prev,
                          supplierCredentialsNote: e.target.value,
                        }))
                      }
                      placeholder="অ্যাডমিন টিমের অভ্যন্তরীণ সাপ্লায়ার নোট"
                      className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-amber-950 mb-1">
                      ইন্টারনাল ফুলফিলমেন্ট গাইড (গোপন)
                    </label>
                    <input
                      type="text"
                      maxLength={2000}
                      value={itemForm.internalFulfillmentNote}
                      onChange={(e) =>
                        setItemForm((prev) => ({
                          ...prev,
                          internalFulfillmentNote: e.target.value,
                        }))
                      }
                      placeholder="অ্যাডমিন কিভাবে অর্ডারটি ডেলিভারি করবেন তার নোট"
                      className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsItemModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={isSavingItem}
                  onClick={() => void submitItemWithPublicationStatus('draft')}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isSavingItem && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>ড্রাফট হিসেবে সংরক্ষণ (Save Draft)</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingItem}
                  className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isSavingItem && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {editingItem
                      ? 'পরিবর্তন সংরক্ষণ করুন'
                      : 'প্রকাশ ও সংরক্ষণ করুন (Publish)'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT CATEGORY */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                {editingCat ? 'ক্যাটাগরি এডিট করুন' : 'নতুন ফ্র্যাঞ্চাইজিং ক্যাটাগরি'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ক্যাটাগরি নাম (বাংলা) *</label>
                <input
                  type="text"
                  required
                  value={catForm.nameBn}
                  onChange={(e) => setCatForm((prev) => ({ ...prev, nameBn: e.target.value }))}
                  placeholder="যেমন: ডিজিটাল প্রোডাক্টস"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Category Name (English) *</label>
                <input
                  type="text"
                  required
                  value={catForm.nameEn}
                  onChange={(e) =>
                    setCatForm((prev) => ({
                      ...prev,
                      nameEn: e.target.value,
                      slug: editingCat ? prev.slug : sanitizeFranchisingSlug(e.target.value),
                    }))
                  }
                  placeholder="e.g., Digital Products"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Slug</label>
                  <input
                    type="text"
                    value={catForm.slug}
                    onChange={(e) => setCatForm((prev) => ({ ...prev, slug: e.target.value }))}
                    placeholder="digital-products"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ক্রম (Order Index)</label>
                  <input
                    type="number"
                    min={0}
                    value={catForm.orderIndex}
                    onChange={(e) =>
                      setCatForm((prev) => ({ ...prev, orderIndex: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">সংক্ষিপ্ত বিবরণ</label>
                <textarea
                  rows={2}
                  value={catForm.description}
                  onChange={(e) =>
                    setCatForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catForm.enabled}
                  onChange={(e) => setCatForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                />
                <span>Enabled (রিসেলার ওয়েবসাইটে প্রদর্শিত হবে)</span>
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingCat}
                  className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingCat && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ORDER DETAILS & VERIFIED FULFILMENT STATUS MANAGEMENT */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ফ্র্যাঞ্চাইজিং অর্ডার ও ভেরিফায়েড ডেলিভারি — #{selectedOrder.orderId}
                </h3>
                <p className="text-slate-500">
                  {selectedOrder.itemName}
                  {selectedOrder.selectedPackageLabel
                    ? ` — ${selectedOrder.selectedPackageLabel}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-500">কাস্টমার / প্রাপক:</span>
                <div className="font-bold text-slate-900">{selectedOrder.customerName}</div>
                <div className="text-slate-700">{selectedOrder.customerPhone}</div>
              </div>
              <div>
                <span className="text-slate-500">রিসেলার তথ্য:</span>
                <div className="font-bold text-slate-900">{selectedOrder.ownerName}</div>
                <div className="text-slate-700">{selectedOrder.ownerEmail || selectedOrder.ownerUid}</div>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500">টার্গেট পেইজ / ডেলিভারি অ্যাকাউন্ট:</span>
                <div className="font-mono font-semibold text-slate-900 break-all mt-0.5">
                  {selectedOrder.targetUrlOrAccount}
                </div>
              </div>
              <div>
                <span className="text-slate-500">পেমেন্ট মাধ্যম ও স্ট্যাটাস:</span>
                <div className="font-bold text-emerald-800 inline-flex items-center gap-1 mt-0.5">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>
                    {selectedOrder.paymentMethod === 'wallet'
                      ? `Main Reseller Wallet (${selectedOrder.paymentStatus || 'wallet_reserved'})`
                      : `Manual Reference (${selectedOrder.paymentReference || 'N/A'})`}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-slate-500">সার্ভার-যাচাইকৃত মোট মূল্য:</span>
                <div className="text-sm font-extrabold text-[#064E3B] tabular-nums">
                  {selectedOrder.quantity} × {formatBdtPrice(selectedOrder.resellerUnitPriceBdt)} ={' '}
                  {formatBdtPrice(selectedOrder.totalAmountBdt)}
                </div>
              </div>
              {selectedOrder.customerNotes && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500">অর্ডার নোট:</span>
                  <div className="text-slate-800 whitespace-pre-line">{selectedOrder.customerNotes}</div>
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
                  অর্ডারটি Cancelled অবস্থায় থাকলেও ওয়ালেট পেমেন্ট এখনো Reserved অবস্থায় রয়েছে। নিচে "Cancelled / Refund" রেখে "স্ট্যাটাস আপডেট করুন" ক্লিক করলে ওয়ালেটে রিফান্ড সম্পন্ন হবে।
                </div>
              )}

            <form onSubmit={handleUpdateOrderStatus} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">অর্ডার স্ট্যাটাস পরিবর্তন করুন</label>
                <select
                  value={orderNextStatus}
                  onChange={(e) => setOrderNextStatus(e.target.value as FranchisingOrderStatus)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  <option value="pending">Pending (অপেক্ষমাণ)</option>
                  <option value="confirmed">Confirmed (নিশ্চিত)</option>
                  <option value="processing">Processing (কাজ চলছে)</option>
                  <option value="completed">Completed (সম্পন্ন — ভেরিফিকেশন আবশ্যক)</option>
                  <option value="cancelled">
                    Cancelled / Refund (বাতিল — ওয়ালেট পেমেন্ট হলে স্বয়ংক্রিয় রিফান্ড হবে)
                  </option>
                </select>
              </div>

              {/* Fulfilment Verification Gate */}
              <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                <div className="font-bold text-emerald-950 inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>ডেলিভারি / ফুলফিলমেন্ট ভেরিফিকেশন (Fulfilment Verification)</span>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ডেলিভারি কনফার্মেশন রেফারেন্স / অ্যাক্টিভেশন প্রুফ
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={orderFulfillmentRef}
                    onChange={(e) => setOrderFulfillmentRef(e.target.value)}
                    placeholder="যেমন: Invite Sent to Email / SMM Campaign ID #8821 / Design Drive Link"
                    className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white"
                  />
                </div>
                <label className="inline-flex items-start gap-2 cursor-pointer font-semibold text-emerald-950">
                  <input
                    type="checkbox"
                    checked={orderFulfillmentVerified}
                    onChange={(e) => setOrderFulfillmentVerified(e.target.checked)}
                    className="mt-0.5 rounded text-emerald-700"
                  />
                  <span>
                    আমি যাচাই করেছি যে গ্রাহকের একাউন্টে/লিংকে প্রকৃত ডিজিটাল প্রোডাক্ট বা সার্ভিস ডেলিভারি সম্পন্ন হয়েছে।
                  </span>
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  অ্যাডমিন নোট / ডেলিভারি বার্তা (রিসেলার দেখতে পারবেন)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={orderAdminNote}
                  onChange={(e) => setOrderAdminNote(e.target.value)}
                  placeholder="যেমন: সার্ভিস ডেলিভারি সম্পন্ন হয়েছে / ইনভাইট পাঠানো হয়েছে..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingOrder}
                  className="px-5 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-[#FFFBEB] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isUpdatingOrder ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>স্ট্যাটাস আপডেট করুন</span>
                </button>
              </div>
            </form>

            {selectedOrder.statusHistory.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="font-bold text-slate-700">অর্ডার স্ট্যাটাস হিস্ট্রি</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selectedOrder.statusHistory.map((ev) => (
                    <div
                      key={ev.eventId}
                      className="p-2 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-slate-800 uppercase">{ev.status}</span>
                        <span className="text-slate-600 ml-2">{ev.note}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 whitespace-nowrap">
                        {new Date(ev.updatedAt).toLocaleString('bn-BD')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: DELETE CONFIRMATION */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="text-base font-bold text-rose-800">ডিলিট নিশ্চিত করুন</h3>
            <p className="text-slate-700 leading-relaxed">
              আপনি কি নিশ্চিত যে আপনি{' '}
              <span className="font-bold">
                {deleteTarget.type === 'item'
                  ? deleteTarget.item.name
                  : deleteTarget.category.nameBn}
              </span>{' '}
              স্থায়ীভাবে ডিলিট করতে চান?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 font-semibold cursor-pointer"
              >
                না, রাখুন
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>হ্যাঁ, ডিলিট করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
