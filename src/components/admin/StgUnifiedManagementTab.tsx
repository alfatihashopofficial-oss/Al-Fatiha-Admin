import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Boxes,
  CheckCircle2,
  Coins,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Filter,
  FolderOpen,
  Gift,
  Image as ImageIcon,
  Layers,
  Lock,
  Package,
  Plus,
  Power,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import {
  KnownRoutePath,
  StgBannerRecord,
  StgCategoryRecord,
  StgOrderRecord,
  StgOrderStatus,
  StgProductImageMeta,
  StgProductRecord,
  StgProjectControlConfig,
  StgProjectId,
  StgProjectToggleMap,
  StgWholesaleCommissionRecord,
} from '../../types/commerce';
import {
  adminDeleteStgBanner,
  adminDeleteStgCategory,
  adminDeleteStgProduct,
  adminSaveStgBanner,
  adminSaveStgCategory,
  adminSaveStgDeliveryCharge,
  adminSaveStgOrderCourierAndStatus,
  adminSaveStgProduct,
  adminSaveStgProjectControl,
  adminUpdateStgOrderStatus,
  adminUpdateStgWholesaleCommission,
  buildMergedWholesaleCommissionList,
  calculateStgProductPricing,
  canStgOrderMoveToProcessing,
  DEFAULT_STG_DELIVERY_CHARGE_BDT,
  DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
  DEFAULT_STG_MAINTENANCE_TITLE_BN,
  DEFAULT_STG_PROJECT_CONTROLS,
  formatStgAmount,
  getStgOrderMemoSerialNumber,
  getStgOrderTypeSystemLabel,
  normalizeStgImageUrl,
  normalizeStgProjectControls,
  resolveStgProductImages,
  STARTER_STG_BANNERS,
  STARTER_STG_CATEGORIES,
  STARTER_STG_PRODUCTS,
  STG_PROJECT_CONFIGS,
  STG_PROJECT_LIST,
  subscribeToAdminStgWholesaleCommissions,
  subscribeToAllStgOrdersForAdmin,
  subscribeToStgBanners,
  subscribeToStgCategories,
  subscribeToStgProducts,
  subscribeToStgSettings,
  toStgBanglaDigits,
  uploadStgBannerImageToStorage,
  uploadStgProductImagesToStorage,
  validateStgCourierTrackingUrl,
} from '../../services/stgService';
import {
  downloadStgOrderMemoPdf,
  printStgOrderMemo,
  StgOrderMemoSheet,
} from '../stg/StgOrderMemoSheet';
import { StgProductImage } from '../stg/StgProductImage';

type StgAdminSectionId =
  | 'stg_regular'
  | 'stg_monthly_bazar'
  | 'stg_wholesale'
  | 'shared_products'
  | 'categories'
  | 'orders'
  | 'wholesale_commissions'
  | 'stock'
  | 'banners'
  | 'sales_reports';

interface StgUnifiedManagementTabProps {
  onNavigate?: (path: KnownRoutePath) => void;
}

interface ProductFormState {
  productId?: string;
  name: string;
  images: string[];
  imageMetadata: StgProductImageMeta[];
  description: string;
  mainPriceBdt: number;
  regularDiscountPercent: number;
  monthlyDiscountPercent: number;
  retailPriceBdt: number;
  shopkeeperPriceBdt: number;
  wholesaleRateBdt: number;
  wholesaleCommissionPercent: number;
  categoryId: string;
  weightOrQuantity: string;
  stockQuantity: number;
  displayOrder: number;
  isActive: boolean;
  enabledProjects: StgProjectToggleMap;
  isStarterSeed?: boolean;
  createdAt?: string;
}

interface CategoryFormState {
  categoryId?: string;
  name: string;
  nameBn: string;
  imageUrl: string;
  borderColorHex: string;
  bgTintHex: string;
  displayOrder: number;
  isActive: boolean;
  enabledProjects: StgProjectToggleMap;
  isStarterSeed?: boolean;
  createdAt?: string;
}

interface ProjectBannerUploadDraft {
  selectedFile: File | null;
  previewObjectUrl: string | null;
  isUploading: boolean;
  uploadProgress: number;
  statusMsg: { type: 'success' | 'error'; text: string } | null;
}

export const StgUnifiedManagementTab: React.FC<StgUnifiedManagementTabProps> = ({
  onNavigate,
}) => {
  const [activeSection, setActiveSection] = useState<StgAdminSectionId>('shared_products');

  const [products, setProducts] = useState<StgProductRecord[]>(STARTER_STG_PRODUCTS);
  const [categories, setCategories] = useState<StgCategoryRecord[]>(STARTER_STG_CATEGORIES);
  const [banners, setBanners] = useState<StgBannerRecord[]>(STARTER_STG_BANNERS);
  const [orders, setOrders] = useState<StgOrderRecord[]>([]);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  // Global STG Delivery Charge Settings & Project Controls
  const [globalDeliveryChargeBdt, setGlobalDeliveryChargeBdt] = useState<number>(
    DEFAULT_STG_DELIVERY_CHARGE_BDT
  );
  const [deliveryChargeDraftText, setDeliveryChargeDraftText] = useState<string>(
    String(DEFAULT_STG_DELIVERY_CHARGE_BDT)
  );
  const [isSavingDeliverySetting, setIsSavingDeliverySetting] = useState<boolean>(false);

  const [projectControls, setProjectControls] = useState<
    Record<StgProjectId, StgProjectControlConfig>
  >(DEFAULT_STG_PROJECT_CONTROLS);
  const [controlDrafts, setControlDrafts] = useState<
    Record<StgProjectId, { maintenanceTitleBn: string; maintenanceMessageBn: string }>
  >({
    stg_regular: {
      maintenanceTitleBn: DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn: DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
    },
    stg_monthly_bazar: {
      maintenanceTitleBn: DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn: DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
    },
    stg_wholesale: {
      maintenanceTitleBn: DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn: DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
    },
  });
  const [isSavingControlProject, setIsSavingControlProject] = useState<StgProjectId | null>(null);

  // Wholesale Commissions (5% non-cash extra product)
  const [persistedWholesaleCommissions, setPersistedWholesaleCommissions] = useState<
    StgWholesaleCommissionRecord[]
  >([]);
  const [commissionStatusFilter, setCommissionStatusFilter] = useState<
    'all' | 'pending' | 'calculated' | 'fulfilled'
  >('all');
  const [commissionSearch, setCommissionSearch] = useState('');
  const [commissionNoteDrafts, setCommissionNoteDrafts] = useState<Record<string, string>>({});
  const [isUpdatingCommissionId, setIsUpdatingCommissionId] = useState<string | null>(null);

  // Filters
  const [productSearch, setProductSearch] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('all');
  const [orderProjectFilter, setOrderProjectFilter] = useState<'all' | StgProjectId>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | StgOrderStatus>('all');
  const [orderSearch, setOrderSearch] = useState('');

  // Stock inline edits
  const [stockDrafts, setStockDrafts] = useState<Record<string, number>>({});

  // Product Preview Modal state
  const [previewProduct, setPreviewProduct] = useState<StgProductRecord | null>(null);
  const [previewProductImgIdx, setPreviewProductImgIdx] = useState(0);

  // Product Add/Edit Modal & Multi-image Upload state
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isUploadingProductImages, setIsUploadingProductImages] = useState(false);
  const [productImageUploadProgress, setProductImageUploadProgress] = useState(0);
  const [productImageUploadError, setProductImageUploadError] = useState<string | null>(null);
  const [productForm, setProductForm] = useState<ProductFormState>({
    name: '',
    images: [],
    imageMetadata: [],
    description: '',
    mainPriceBdt: 510,
    regularDiscountPercent: 10,
    monthlyDiscountPercent: 14,
    retailPriceBdt: 510,
    shopkeeperPriceBdt: 460,
    wholesaleRateBdt: 430,
    wholesaleCommissionPercent: 5,
    categoryId: STARTER_STG_CATEGORIES[0].categoryId,
    weightOrQuantity: '1 কেজি',
    stockQuantity: 1000,
    displayOrder: 1,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
  });

  // Category Add/Edit Modal
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState<CategoryFormState>({
    name: '',
    nameBn: '',
    imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
    borderColorHex: '#2563eb',
    bgTintHex: '#dbeafe',
    displayOrder: 1,
    isActive: true,
    enabledProjects: {
      stg_regular: true,
      stg_monthly_bazar: true,
      stg_wholesale: true,
    },
  });

  // Per-project Banner Image Upload states (No text/heading input required)
  const [selectedBannerProjectFilter, setSelectedBannerProjectFilter] = useState<
    'all' | StgProjectId
  >('all');
  const [bannerDrafts, setBannerDrafts] = useState<
    Record<StgProjectId, ProjectBannerUploadDraft>
  >({
    stg_regular: {
      selectedFile: null,
      previewObjectUrl: null,
      isUploading: false,
      uploadProgress: 0,
      statusMsg: null,
    },
    stg_monthly_bazar: {
      selectedFile: null,
      previewObjectUrl: null,
      isUploading: false,
      uploadProgress: 0,
      statusMsg: null,
    },
    stg_wholesale: {
      selectedFile: null,
      previewObjectUrl: null,
      isUploading: false,
      uploadProgress: 0,
      statusMsg: null,
    },
  });

  useEffect(() => {
    const unsubCats = subscribeToStgCategories((cats) => setCategories(cats));
    const unsubProds = subscribeToStgProducts((prods) => setProducts(prods));
    const unsubBanners = subscribeToStgBanners((b) => setBanners(b));
    const unsubOrders = subscribeToAllStgOrdersForAdmin((o) => setOrders(o));
    const unsubWholesaleComm = subscribeToAdminStgWholesaleCommissions((comms) =>
      setPersistedWholesaleCommissions(comms)
    );
    const unsubSettings = subscribeToStgSettings((cfg) => {
      setGlobalDeliveryChargeBdt(cfg.deliveryChargeBdt);
      setDeliveryChargeDraftText(String(cfg.deliveryChargeBdt));
      const controls = normalizeStgProjectControls(cfg.projectControls);
      setProjectControls(controls);
      setControlDrafts({
        stg_regular: {
          maintenanceTitleBn: controls.stg_regular.maintenanceTitleBn,
          maintenanceMessageBn: controls.stg_regular.maintenanceMessageBn,
        },
        stg_monthly_bazar: {
          maintenanceTitleBn: controls.stg_monthly_bazar.maintenanceTitleBn,
          maintenanceMessageBn: controls.stg_monthly_bazar.maintenanceMessageBn,
        },
        stg_wholesale: {
          maintenanceTitleBn: controls.stg_wholesale.maintenanceTitleBn,
          maintenanceMessageBn: controls.stg_wholesale.maintenanceMessageBn,
        },
      });
    });

    return () => {
      unsubCats();
      unsubProds();
      unsubBanners();
      unsubOrders();
      unsubWholesaleComm();
      unsubSettings();
    };
  }, []);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 5000);
  };

  const handleSaveGlobalDeliveryCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = Number(deliveryChargeDraftText);
    if (!Number.isFinite(numericVal) || numericVal < 0 || numericVal > 10000) {
      showBanner('error', 'ডেলিভারি চার্জ ০ থেকে ১০,০০০ টাকার মধ্যে হতে হবে।');
      return;
    }
    setIsSavingDeliverySetting(true);
    try {
      const saved = await adminSaveStgDeliveryCharge(numericVal);
      setGlobalDeliveryChargeBdt(saved.deliveryChargeBdt);
      setDeliveryChargeDraftText(String(saved.deliveryChargeBdt));
      showBanner(
        'success',
        `STG তিনটি প্রজেক্টের গ্লোবাল ডেলিভারি চার্জ ৳${formatStgAmount(
          saved.deliveryChargeBdt
        )} সংরক্ষিত হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'ডেলিভারি চার্জ সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsSavingDeliverySetting(false);
    }
  };

  // Per-project statistics for Dashboard & Sales Reports
  const projectStats = useMemo(() => {
    const computeForProject = (projId: StgProjectId) => {
      const projOrders = orders.filter((o) => o.projectId === projId);
      const validOrders = projOrders.filter((o) => o.status !== 'cancelled');
      const deliveredOrders = projOrders.filter((o) => o.status === 'delivered');

      const totalMainPriceBdt = validOrders.reduce((s, o) => s + o.totalMainPriceBdt, 0);
      const totalDiscountBdt = validOrders.reduce((s, o) => s + o.discountAmountBdt, 0);
      const totalBonusProductBdt = validOrders.reduce(
        (s, o) => s + o.wholesaleBonusProductValueBdt,
        0
      );
      const totalPayableSalesBdt = validOrders.reduce(
        (s, o) => s + o.finalPayableAmountBdt,
        0
      );
      const totalReceivableProductBdt = validOrders.reduce(
        (s, o) => s + o.totalReceivableProductValueBdt,
        0
      );
      const activeProductsCount = products.filter(
        (p) => p.isActive && p.enabledProjects?.[projId]
      ).length;
      const activeCategoriesCount = categories.filter(
        (c) => c.isActive && c.enabledProjects?.[projId]
      ).length;

      return {
        projectId: projId,
        totalOrders: projOrders.length,
        validOrdersCount: validOrders.length,
        deliveredOrdersCount: deliveredOrders.length,
        pendingOrdersCount: projOrders.filter((o) => o.status === 'pending').length,
        totalMainPriceBdt,
        totalDiscountBdt,
        totalBonusProductBdt,
        totalPayableSalesBdt,
        totalReceivableProductBdt,
        activeProductsCount,
        activeCategoriesCount,
      };
    };

    return {
      stg_regular: computeForProject('stg_regular'),
      stg_monthly_bazar: computeForProject('stg_monthly_bazar'),
      stg_wholesale: computeForProject('stg_wholesale'),
    };
  }, [orders, products, categories]);

  // Merged Wholesale Commission rows & summary KPIs (strictly 5% non-cash extra product)
  const mergedWholesaleCommissions = useMemo(
    () =>
      buildMergedWholesaleCommissionList(
        persistedWholesaleCommissions,
        orders.filter((o) => o.projectId === 'stg_wholesale')
      ),
    [persistedWholesaleCommissions, orders]
  );

  const wholesaleCommissionSummary = useMemo(() => {
    const pendingOrdersCount = mergedWholesaleCommissions.filter(
      (c) => c.commissionStatus === 'pending'
    ).length;
    const eligibleCommissionCount = mergedWholesaleCommissions.filter(
      (c) => c.commissionStatus === 'calculated' || c.commissionStatus === 'eligible'
    ).length;
    const calculatedExtraProductValueBdt = mergedWholesaleCommissions
      .filter((c) => c.commissionStatus === 'calculated' || c.commissionStatus === 'eligible')
      .reduce((s, c) => s + Number(c.extraProductValueBdt || 0), 0);
    const fulfilledOrdersCount = mergedWholesaleCommissions.filter(
      (c) => c.commissionStatus === 'fulfilled' || c.fulfilmentStatus === 'fulfilled'
    ).length;
    const fulfilledExtraProductValueBdt = mergedWholesaleCommissions
      .filter((c) => c.commissionStatus === 'fulfilled' || c.fulfilmentStatus === 'fulfilled')
      .reduce((s, c) => s + Number(c.extraProductValueBdt || 0), 0);

    return {
      pendingOrdersCount,
      eligibleCommissionCount,
      calculatedExtraProductValueBdt,
      fulfilledOrdersCount,
      fulfilledExtraProductValueBdt,
      totalCalculatedPlusFulfilledBdt:
        calculatedExtraProductValueBdt + fulfilledExtraProductValueBdt,
    };
  }, [mergedWholesaleCommissions]);

  const filteredWholesaleCommissions = useMemo(() => {
    const q = commissionSearch.trim().toLowerCase();
    return mergedWholesaleCommissions.filter((c) => {
      if (commissionStatusFilter === 'pending' && c.commissionStatus !== 'pending') return false;
      if (
        commissionStatusFilter === 'calculated' &&
        c.commissionStatus !== 'calculated' &&
        c.commissionStatus !== 'eligible'
      ) {
        return false;
      }
      if (
        commissionStatusFilter === 'fulfilled' &&
        c.commissionStatus !== 'fulfilled' &&
        c.fulfilmentStatus !== 'fulfilled'
      ) {
        return false;
      }
      if (!q) return true;
      return `${c.orderId} ${c.memoSerialNumber || ''} ${c.resellerName} ${c.resellerPhone}`
        .toLowerCase()
        .includes(q);
    });
  }, [mergedWholesaleCommissions, commissionStatusFilter, commissionSearch]);

  // Live form price preview across all 3 projects
  const formPricingPreview = useMemo(() => {
    const mockProd: StgProductRecord = {
      productId: productForm.productId || 'preview',
      name: productForm.name || 'Preview',
      mainImage: productForm.images[0] || '',
      images: productForm.images,
      description: productForm.description,
      mainPriceBdt: Number(productForm.mainPriceBdt) || 0,
      regularDiscountPercent: Number(productForm.regularDiscountPercent ?? 10),
      monthlyDiscountPercent: Number(productForm.monthlyDiscountPercent ?? 14),
      retailPriceBdt: Number(productForm.retailPriceBdt) || Number(productForm.mainPriceBdt) || 0,
      shopkeeperPriceBdt:
        Number(productForm.shopkeeperPriceBdt) ||
        Math.round((Number(productForm.mainPriceBdt) || 0) * 0.9),
      wholesaleRateBdt: Number(productForm.wholesaleRateBdt) || Number(productForm.mainPriceBdt) || 0,
      wholesaleCommissionPercent: 5,
      categoryId: productForm.categoryId,
      categoryName: 'Foods',
      weightOrQuantity: productForm.weightOrQuantity,
      stockQuantity: productForm.stockQuantity,
      isActive: productForm.isActive,
      enabledProjects: productForm.enabledProjects,
      displayOrder: productForm.displayOrder,
      createdAt: '',
      updatedAt: '',
    };
    return {
      regular: calculateStgProductPricing(mockProd, 'stg_regular'),
      monthly: calculateStgProductPricing(mockProd, 'stg_monthly_bazar'),
      wholesale: calculateStgProductPricing(mockProd, 'stg_wholesale'),
    };
  }, [productForm]);

  const handleToggleProjectOnOff = async (
    projectId: StgProjectId,
    nextEnabled: boolean
  ) => {
    setIsSavingControlProject(projectId);
    try {
      const draft = controlDrafts[projectId];
      const saved = await adminSaveStgProjectControl(projectId, {
        enabled: nextEnabled,
        maintenanceTitleBn: draft?.maintenanceTitleBn || DEFAULT_STG_MAINTENANCE_TITLE_BN,
        maintenanceMessageBn: draft?.maintenanceMessageBn || DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
      });
      const nextControls = normalizeStgProjectControls(saved.projectControls);
      setProjectControls(nextControls);
      showBanner(
        'success',
        `${STG_PROJECT_CONFIGS[projectId].nameBn} প্রজেক্টটি এখন ${
          nextEnabled ? 'চালু (ON)' : 'বন্ধ (OFF / Coming Soon)'
        } অবস্থায় সংরক্ষিত হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'প্রজেক্ট অন/অফ পরিবর্তন করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsSavingControlProject(null);
    }
  };

  const handleSaveProjectMaintenanceMessage = async (projectId: StgProjectId) => {
    setIsSavingControlProject(projectId);
    try {
      const currentEnabled = projectControls[projectId]?.enabled ?? true;
      const draft = controlDrafts[projectId];
      const saved = await adminSaveStgProjectControl(projectId, {
        enabled: currentEnabled,
        maintenanceTitleBn: draft?.maintenanceTitleBn || DEFAULT_STG_MAINTENANCE_TITLE_BN,
        maintenanceMessageBn: draft?.maintenanceMessageBn || DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
      });
      setProjectControls(normalizeStgProjectControls(saved.projectControls));
      showBanner(
        'success',
        `${STG_PROJECT_CONFIGS[projectId].nameBn}-এর মেইনটেনেন্স বার্তা সংরক্ষিত হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'মেইনটেনেন্স বার্তা সংরক্ষণ ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsSavingControlProject(null);
    }
  };

  const handleUpdateWholesaleCommission = async (
    commission: StgWholesaleCommissionRecord,
    nextStatus: 'calculated' | 'fulfilled'
  ) => {
    setIsUpdatingCommissionId(commission.commissionId);
    try {
      const note =
        commissionNoteDrafts[commission.commissionId] ?? commission.adminNote ?? '';
      const updated = await adminUpdateStgWholesaleCommission({
        commission,
        status: nextStatus,
        adminNote: note,
      });
      setPersistedWholesaleCommissions((prev) => {
        const exists = prev.some((c) => c.commissionId === updated.commissionId);
        return exists
          ? prev.map((c) => (c.commissionId === updated.commissionId ? updated : c))
          : [updated, ...prev];
      });
      showBanner(
        'success',
        `অর্ডার ${commission.orderId}-এর ৫% অতিরিক্ত পণ্য কমিশন (৳${formatStgAmount(
          updated.extraProductValueBdt
        )}) "${nextStatus === 'fulfilled' ? 'Fulfilled (সরবরাহ সম্পন্ন)' : 'Calculated'}" হিসেবে আপডেট হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'হোলসেল কমিশন আপডেট ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsUpdatingCommissionId(null);
    }
  };

  // ============================================================================
  // PRODUCT & MULTI-IMAGE GALLERY UPLOAD HANDLERS
  // ============================================================================

  const openAddProductModal = (defaultProject?: StgProjectId) => {
    const nextOrder =
      products.length > 0 ? Math.max(...products.map((p) => p.displayOrder || 1)) + 1 : 1;
    setProductImageUploadError(null);
    setProductImageUploadProgress(0);
    setProductForm({
      productId: undefined,
      name: '',
      images: [],
      imageMetadata: [],
      description: '',
      mainPriceBdt: 510,
      regularDiscountPercent: 10,
      monthlyDiscountPercent: 14,
      retailPriceBdt: 510,
      shopkeeperPriceBdt: 460,
      wholesaleRateBdt: 430,
      wholesaleCommissionPercent: 5,
      categoryId: categories[0]?.categoryId || 'stg-cat-foods',
      weightOrQuantity: '1 কেজি',
      stockQuantity: 1000,
      displayOrder: nextOrder,
      isActive: true,
      enabledProjects: {
        stg_regular: defaultProject ? defaultProject === 'stg_regular' : true,
        stg_monthly_bazar: defaultProject ? defaultProject === 'stg_monthly_bazar' : true,
        stg_wholesale: defaultProject ? defaultProject === 'stg_wholesale' : true,
      },
    });
    setIsProductModalOpen(true);
  };

  const openEditProductModal = (prod: StgProductRecord) => {
    setProductImageUploadError(null);
    setProductImageUploadProgress(0);
    const mergedImgs = resolveStgProductImages(prod);
    const metaByUrl = new Map<string, StgProductImageMeta>(
      (prod.imageMetadata || []).map((m) => [normalizeStgImageUrl(m.url) || m.url, m])
    );
    const normalizedMeta: StgProductImageMeta[] = mergedImgs.map(
      (url) => metaByUrl.get(url) || { url }
    );

    setProductForm({
      productId: prod.productId,
      name: prod.name,
      images: mergedImgs,
      imageMetadata: normalizedMeta,
      description: prod.description,
      mainPriceBdt: prod.mainPriceBdt,
      regularDiscountPercent:
        typeof prod.regularDiscountPercent === 'number' ? prod.regularDiscountPercent : 10,
      monthlyDiscountPercent:
        typeof prod.monthlyDiscountPercent === 'number' ? prod.monthlyDiscountPercent : 14,
      retailPriceBdt:
        typeof prod.retailPriceBdt === 'number' && prod.retailPriceBdt > 0
          ? prod.retailPriceBdt
          : prod.mainPriceBdt,
      shopkeeperPriceBdt:
        typeof prod.shopkeeperPriceBdt === 'number' && prod.shopkeeperPriceBdt > 0
          ? prod.shopkeeperPriceBdt
          : Math.round(prod.mainPriceBdt * 0.9),
      wholesaleRateBdt:
        typeof prod.wholesaleRateBdt === 'number' && prod.wholesaleRateBdt > 0
          ? prod.wholesaleRateBdt
          : prod.mainPriceBdt,
      wholesaleCommissionPercent:
        typeof prod.wholesaleCommissionPercent === 'number'
          ? prod.wholesaleCommissionPercent
          : 5,
      categoryId: prod.categoryId,
      weightOrQuantity: prod.weightOrQuantity,
      stockQuantity: prod.stockQuantity,
      displayOrder: prod.displayOrder,
      isActive: prod.isActive,
      enabledProjects: { ...prod.enabledProjects },
      isStarterSeed: prod.isStarterSeed,
      createdAt: prod.createdAt,
    });
    setIsProductModalOpen(true);
  };

  const handleUploadProductGalleryFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (productForm.images.length + files.length > 10) {
      const msg = 'একটি পণ্যে সর্বোচ্চ ১০টি ছবি আপলোড করা যাবে।';
      setProductImageUploadError(msg);
      return;
    }

    setProductImageUploadError(null);
    setIsUploadingProductImages(true);
    setProductImageUploadProgress(10);
    try {
      const uploaded = await uploadStgProductImagesToStorage(
        files,
        productForm.productId || 'new-product',
        (pct) => setProductImageUploadProgress(pct)
      );
      setProductForm((prev) => {
        const seenUrls = new Set(prev.images);
        const newUnique = uploaded.filter((u) => {
          if (!u.url || seenUrls.has(u.url)) return false;
          seenUrls.add(u.url);
          return true;
        });
        const nextImgs = [...prev.images, ...newUnique.map((u) => u.url)].slice(0, 10);
        const nextMeta = [
          ...prev.imageMetadata,
          ...newUnique.map((u) => ({
            url: u.url,
            storagePath: u.storagePath,
            fileName: u.fileName,
            mimeType: u.mimeType,
            fileSize: u.fileSize,
          })),
        ].slice(0, 10);
        return {
          ...prev,
          images: nextImgs,
          imageMetadata: nextMeta,
        };
      });
    } catch (err) {
      setProductImageUploadError(
        err instanceof Error ? err.message : 'গ্যালারি ছবি আপলোড করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsUploadingProductImages(false);
    }
  };

  const handleReplaceSingleProductImage = async (index: number, fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setProductImageUploadError(null);
    setIsUploadingProductImages(true);
    setProductImageUploadProgress(10);
    try {
      const [uploaded] = await uploadStgProductImagesToStorage(
        [file],
        productForm.productId || 'replace-product',
        (pct) => setProductImageUploadProgress(pct)
      );
      if (!uploaded) return;
      setProductForm((prev) => {
        const nextImgs = [...prev.images];
        nextImgs[index] = uploaded.url;
        const nextMeta = [...prev.imageMetadata];
        nextMeta[index] = {
          url: uploaded.url,
          storagePath: uploaded.storagePath,
          fileName: uploaded.fileName,
          mimeType: uploaded.mimeType,
          fileSize: uploaded.fileSize,
        };
        return {
          ...prev,
          images: nextImgs,
          imageMetadata: nextMeta,
        };
      });
    } catch (err) {
      setProductImageUploadError(
        err instanceof Error ? err.message : 'ছবি পরিবর্তন করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsUploadingProductImages(false);
    }
  };

  const handleSetPrimaryProductImage = (index: number) => {
    if (index <= 0 || index >= productForm.images.length) return;
    setProductForm((prev) => {
      const nextImgs = [...prev.images];
      const [chosenImg] = nextImgs.splice(index, 1);
      nextImgs.unshift(chosenImg);

      const nextMeta = [...prev.imageMetadata];
      if (index < nextMeta.length) {
        const [chosenMeta] = nextMeta.splice(index, 1);
        nextMeta.unshift(chosenMeta);
      }
      return {
        ...prev,
        images: nextImgs,
        imageMetadata: nextMeta,
      };
    });
  };

  const handleRemoveProductImage = (index: number) => {
    setProductForm((prev) => {
      const nextImgs = prev.images.filter((_, i) => i !== index);
      const nextMeta = prev.imageMetadata.filter((_, i) => i !== index);
      return {
        ...prev,
        images: nextImgs,
        imageMetadata: nextMeta,
      };
    });
  };

  const handleSaveProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedCat = categories.find((c) => c.categoryId === productForm.categoryId);
    const allImages = resolveStgProductImages({ images: productForm.images });

    if (allImages.length === 0) {
      setProductImageUploadError('কমপক্ষে ১টি পণ্যের ছবি গ্যালারি থেকে আপলোড করুন।');
      showBanner('error', 'কমপক্ষে ১টি পণ্যের ছবি গ্যালারি থেকে আপলোড করুন।');
      return;
    }

    setIsBusy(true);
    try {
      const saved = await adminSaveStgProduct({
        productId: productForm.productId,
        name: productForm.name,
        mainImage: allImages[0],
        images: allImages,
        imageMetadata: productForm.imageMetadata,
        description: productForm.description,
        mainPriceBdt: Number(productForm.mainPriceBdt) || 100,
        regularDiscountPercent: Math.max(
          0,
          Math.min(99, Number(productForm.regularDiscountPercent ?? 10))
        ),
        monthlyDiscountPercent: Math.max(
          0,
          Math.min(99, Number(productForm.monthlyDiscountPercent ?? 14))
        ),
        retailPriceBdt:
          Number(productForm.retailPriceBdt) > 0
            ? Number(productForm.retailPriceBdt)
            : Number(productForm.mainPriceBdt),
        shopkeeperPriceBdt:
          Number(productForm.shopkeeperPriceBdt) > 0
            ? Number(productForm.shopkeeperPriceBdt)
            : undefined,
        wholesaleRateBdt:
          Number(productForm.wholesaleRateBdt) > 0
            ? Number(productForm.wholesaleRateBdt)
            : Number(productForm.mainPriceBdt),
        wholesaleCommissionPercent: 5,
        categoryId: productForm.categoryId,
        categoryName: matchedCat?.name || 'Foods',
        weightOrQuantity: productForm.weightOrQuantity,
        stockQuantity: Number(productForm.stockQuantity) || 0,
        displayOrder: Number(productForm.displayOrder) || 1,
        isActive: productForm.isActive,
        enabledProjects: productForm.enabledProjects,
        isStarterSeed: productForm.isStarterSeed,
        createdAt: productForm.createdAt,
      });

      setProducts((prev) => {
        const exists = prev.some((p) => p.productId === saved.productId);
        return exists
          ? prev.map((p) => (p.productId === saved.productId ? saved : p))
          : [...prev, saved];
      });
      setIsProductModalOpen(false);
      showBanner(
        'success',
        `পণ্য "${saved.name}" সংরক্ষিত হয়েছে এবং তিনটি প্রজেক্টে ডিসকাউন্ট ও হোলসেল রেট অনুযায়ী আপডেট হয়েছে।`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'পণ্য সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleProductProject = async (
    prod: StgProductRecord,
    projectId: StgProjectId
  ) => {
    const nextProjects: StgProjectToggleMap = {
      ...prod.enabledProjects,
      [projectId]: !prod.enabledProjects?.[projectId],
    };
    setIsBusy(true);
    try {
      const saved = await adminSaveStgProduct({
        ...prod,
        enabledProjects: nextProjects,
      });
      setProducts((prev) =>
        prev.map((p) => (p.productId === saved.productId ? saved : p))
      );
      showBanner(
        'success',
        `"${prod.name}" পণ্যটি ${STG_PROJECT_CONFIGS[projectId].nameBn}-এ ${
          nextProjects[projectId] ? 'সক্রিয় (Active)' : 'নিষ্ক্রিয় (Inactive)'
        } করা হয়েছে।`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'পরিবর্তন ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const handleQuickStockSave = async (prod: StgProductRecord, nextStock: number) => {
    setIsBusy(true);
    try {
      const saved = await adminSaveStgProduct({
        ...prod,
        stockQuantity: Math.max(0, Math.floor(nextStock)),
      });
      setProducts((prev) =>
        prev.map((p) => (p.productId === saved.productId ? saved : p))
      );
      showBanner('success', `"${prod.name}" এর স্টক (${saved.stockQuantity}) আপডেট করা হয়েছে।`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'স্টক আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteProduct = async (prod: StgProductRecord) => {
    setIsBusy(true);
    try {
      await adminDeleteStgProduct(prod);
      setProducts((prev) => prev.filter((p) => p.productId !== prod.productId));
      showBanner('success', `"${prod.name}" মুছে ফেলা হয়েছে।`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'মুছে ফেলতে ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  // ============================================================================
  // CATEGORY HANDLERS
  // ============================================================================

  const openAddCategoryModal = () => {
    const nextOrder =
      categories.length > 0
        ? Math.max(...categories.map((c) => c.displayOrder || 1)) + 1
        : 1;
    setCategoryForm({
      categoryId: undefined,
      name: '',
      nameBn: '',
      imageUrl: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png',
      borderColorHex: '#2563eb',
      bgTintHex: '#dbeafe',
      displayOrder: nextOrder,
      isActive: true,
      enabledProjects: {
        stg_regular: true,
        stg_monthly_bazar: true,
        stg_wholesale: true,
      },
    });
    setIsCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat: StgCategoryRecord) => {
    setCategoryForm({
      categoryId: cat.categoryId,
      name: cat.name,
      nameBn: cat.nameBn || cat.name,
      imageUrl: cat.imageUrl,
      borderColorHex: cat.borderColorHex || '#2563eb',
      bgTintHex: cat.bgTintHex || '#dbeafe',
      displayOrder: cat.displayOrder,
      isActive: cat.isActive,
      enabledProjects: { ...cat.enabledProjects },
      isStarterSeed: cat.isStarterSeed,
      createdAt: cat.createdAt,
    });
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsBusy(true);
    try {
      const saved = await adminSaveStgCategory({
        categoryId: categoryForm.categoryId,
        name: categoryForm.name,
        nameBn: categoryForm.nameBn || categoryForm.name,
        imageUrl: categoryForm.imageUrl,
        borderColorHex: categoryForm.borderColorHex,
        bgTintHex: categoryForm.bgTintHex,
        displayOrder: Number(categoryForm.displayOrder) || 1,
        isActive: categoryForm.isActive,
        enabledProjects: categoryForm.enabledProjects,
        isStarterSeed: categoryForm.isStarterSeed,
        createdAt: categoryForm.createdAt,
      });

      setCategories((prev) => {
        const exists = prev.some((c) => c.categoryId === saved.categoryId);
        return exists
          ? prev.map((c) => (c.categoryId === saved.categoryId ? saved : c))
          : [...prev, saved];
      });
      setIsCategoryModalOpen(false);
      showBanner('success', `ক্যাটাগরি "${saved.name}" সফলভাবে সংরক্ষিত হয়েছে।`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'ক্যাটাগরি সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleCategoryProject = async (
    cat: StgCategoryRecord,
    projectId: StgProjectId
  ) => {
    const nextProjects: StgProjectToggleMap = {
      ...cat.enabledProjects,
      [projectId]: !cat.enabledProjects?.[projectId],
    };
    setIsBusy(true);
    try {
      const saved = await adminSaveStgCategory({
        ...cat,
        enabledProjects: nextProjects,
      });
      setCategories((prev) =>
        prev.map((c) => (c.categoryId === saved.categoryId ? saved : c))
      );
      showBanner(
        'success',
        `ক্যাটাগরি "${cat.name}" ${STG_PROJECT_CONFIGS[projectId].nameBn}-এ ${
          nextProjects[projectId] ? 'সক্রিয়' : 'নিষ্ক্রিয়'
        } করা হয়েছে।`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteCategory = async (cat: StgCategoryRecord) => {
    setIsBusy(true);
    try {
      await adminDeleteStgCategory(cat);
      setCategories((prev) => prev.filter((c) => c.categoryId !== cat.categoryId));
      showBanner('success', `ক্যাটাগরি "${cat.name}" মুছে ফেলা হয়েছে।`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'মুছে ফেলতে ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  // ============================================================================
  // BANNER IMAGE UPLOAD, SAVE, CHANGE & DELETE HANDLERS (PER PROJECT ISOLATED)
  // ============================================================================

  const getCanonicalBannerForProject = (projId: StgProjectId): StgBannerRecord => {
    const existing = banners.find((b) => b.projectId === projId);
    if (existing) return existing;
    const starter = STARTER_STG_BANNERS.find((b) => b.projectId === projId);
    if (starter) return starter;
    return {
      bannerId:
        projId === 'stg_regular'
          ? 'stg-banner-regular-1'
          : projId === 'stg_monthly_bazar'
          ? 'stg-banner-monthly-1'
          : 'stg-banner-wholesale-1',
      projectId: projId,
      titleBn: STG_PROJECT_CONFIGS[projId].nameBn,
      subtitleBn: '',
      badgeTextBn: '',
      bulletLinesBn: [],
      themeStyle:
        projId === 'stg_wholesale'
          ? 'amber_wholesale'
          : projId === 'stg_regular'
          ? 'red_regular'
          : 'purple_monthly',
      displayOrder: 1,
      isActive: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  };

  const handleSelectProjectBannerFile = (
    projId: StgProjectId,
    fileList: FileList | null
  ) => {
    const file = fileList?.[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes((file.type || '').toLowerCase())) {
      const msg = 'শুধুমাত্র JPG, PNG অথবা WEBP ফরম্যাটের ব্যানার ছবি নির্বাচন করুন।';
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          ...prev[projId],
          statusMsg: { type: 'error', text: msg },
        },
      }));
      showBanner('error', msg);
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      const msg = 'ব্যানার ছবির সাইজ সর্বোচ্চ ১০ মেগাবাইট (10MB) হতে পারবে।';
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          ...prev[projId],
          statusMsg: { type: 'error', text: msg },
        },
      }));
      showBanner('error', msg);
      return;
    }

    const prevPreview = bannerDrafts[projId]?.previewObjectUrl;
    if (prevPreview) {
      URL.revokeObjectURL(prevPreview);
    }
    const nextPreviewUrl = URL.createObjectURL(file);

    setBannerDrafts((prev) => ({
      ...prev,
      [projId]: {
        selectedFile: file,
        previewObjectUrl: nextPreviewUrl,
        isUploading: false,
        uploadProgress: 0,
        statusMsg: {
          type: 'success',
          text: `"${file.name}" গ্যালারি থেকে নির্বাচন করা হয়েছে। এখন "Save ব্যানার" বাটনে ক্লিক করে সংরক্ষণ করুন।`,
        },
      },
    }));
  };

  const handleClearSelectedBannerDraft = (projId: StgProjectId) => {
    const prevPreview = bannerDrafts[projId]?.previewObjectUrl;
    if (prevPreview) {
      URL.revokeObjectURL(prevPreview);
    }
    setBannerDrafts((prev) => ({
      ...prev,
      [projId]: {
        selectedFile: null,
        previewObjectUrl: null,
        isUploading: false,
        uploadProgress: 0,
        statusMsg: null,
      },
    }));
  };

  const handleSaveProjectBannerImage = async (projId: StgProjectId) => {
    const draft = bannerDrafts[projId];
    const currentBanner = getCanonicalBannerForProject(projId);
    const projectLabel = STG_PROJECT_CONFIGS[projId].nameBn;

    if (!draft.selectedFile && !currentBanner.imageUrl) {
      const errMsg = `${projectLabel}-এর জন্য প্রথমে গ্যালারি থেকে একটি ব্যানার ছবি নির্বাচন করুন।`;
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          ...prev[projId],
          statusMsg: { type: 'error', text: errMsg },
        },
      }));
      showBanner('error', errMsg);
      return;
    }

    setIsBusy(true);
    setBannerDrafts((prev) => ({
      ...prev,
      [projId]: {
        ...prev[projId],
        isUploading: true,
        uploadProgress: 10,
        statusMsg: null,
      },
    }));

    try {
      let imageUrlToSave = currentBanner.imageUrl || '';
      let storagePathToSave = currentBanner.storagePath;
      let fileNameToSave = currentBanner.fileName;
      let fileSizeToSave = currentBanner.fileSize;
      let mimeTypeToSave = currentBanner.mimeType;

      if (draft.selectedFile) {
        const uploaded = await uploadStgBannerImageToStorage(
          draft.selectedFile,
          projId,
          (pct) => {
            setBannerDrafts((prev) => ({
              ...prev,
              [projId]: {
                ...prev[projId],
                uploadProgress: pct,
              },
            }));
          }
        );
        imageUrlToSave = uploaded.imageUrl;
        storagePathToSave = uploaded.storagePath;
        fileNameToSave = uploaded.fileName;
        fileSizeToSave = uploaded.fileSize;
        mimeTypeToSave = uploaded.mimeType;
      }

      const saved = await adminSaveStgBanner({
        bannerId: currentBanner.bannerId,
        projectId: projId,
        titleBn: projectLabel,
        subtitleBn: '',
        badgeTextBn: '',
        bulletLinesBn: [],
        imageUrl: imageUrlToSave,
        storagePath: storagePathToSave,
        fileName: fileNameToSave,
        fileSize: fileSizeToSave,
        mimeType: mimeTypeToSave,
        themeStyle: currentBanner.themeStyle,
        displayOrder: currentBanner.displayOrder || 1,
        isActive: true,
        isStarterSeed: currentBanner.isStarterSeed,
        createdAt: currentBanner.createdAt,
      });

      setBanners((prev) => {
        const exists = prev.some((b) => b.bannerId === saved.bannerId);
        return exists
          ? prev.map((b) => (b.bannerId === saved.bannerId ? saved : b))
          : [...prev, saved];
      });

      if (draft.previewObjectUrl) {
        URL.revokeObjectURL(draft.previewObjectUrl);
      }

      const successText = `${projectLabel}-এর ব্যানার ছবি সফলভাবে আপলোড ও সংরক্ষণ করা হয়েছে!`;
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          selectedFile: null,
          previewObjectUrl: null,
          isUploading: false,
          uploadProgress: 100,
          statusMsg: { type: 'success', text: successText },
        },
      }));
      showBanner('success', successText);
    } catch (err) {
      const errText =
        err instanceof Error ? err.message : 'ব্যানার ছবি আপলোড ও সংরক্ষণ করতে সমস্যা হয়েছে।';
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          ...prev[projId],
          isUploading: false,
          uploadProgress: 0,
          statusMsg: { type: 'error', text: errText },
        },
      }));
      showBanner('error', errText);
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteProjectBanner = async (projId: StgProjectId) => {
    const currentBanner = getCanonicalBannerForProject(projId);
    const projectLabel = STG_PROJECT_CONFIGS[projId].nameBn;

    setIsBusy(true);
    setBannerDrafts((prev) => ({
      ...prev,
      [projId]: {
        ...prev[projId],
        statusMsg: null,
      },
    }));

    try {
      await adminDeleteStgBanner(currentBanner);
      const updatedBanner: StgBannerRecord = {
        ...currentBanner,
        imageUrl: undefined,
        storagePath: undefined,
        fileName: undefined,
        fileSize: undefined,
        mimeType: undefined,
        bulletLinesBn: [],
        subtitleBn: '',
        badgeTextBn: '',
        isActive: false,
        updatedAt: new Date().toISOString(),
      };

      setBanners((prev) => {
        const exists = prev.some((b) => b.bannerId === updatedBanner.bannerId);
        return exists
          ? prev.map((b) => (b.bannerId === updatedBanner.bannerId ? updatedBanner : b))
          : [...prev, updatedBanner];
      });

      if (bannerDrafts[projId]?.previewObjectUrl) {
        URL.revokeObjectURL(bannerDrafts[projId].previewObjectUrl!);
      }

      const delMsg = `${projectLabel}-এর ব্যানার সফলভাবে মুছে ফেলা হয়েছে। অন্য দুই প্রজেক্টের ব্যানার অপরিবর্তিত রয়েছে।`;
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          selectedFile: null,
          previewObjectUrl: null,
          isUploading: false,
          uploadProgress: 0,
          statusMsg: { type: 'success', text: delMsg },
        },
      }));
      showBanner('success', delMsg);
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'ব্যানার মুছে ফেলতে ব্যর্থ হয়েছে।';
      setBannerDrafts((prev) => ({
        ...prev,
        [projId]: {
          ...prev[projId],
          statusMsg: { type: 'error', text: errMsg },
        },
      }));
      showBanner('error', errMsg);
    } finally {
      setIsBusy(false);
    }
  };

  interface OrderCourierDraft {
    status: StgOrderStatus;
    courierName: string;
    courierTrackingUrl: string;
    courierTrackingId: string;
    courierBookingDate: string;
    courierStatus: string;
    deliveryChargeBdt: number;
    adminNote: string;
  }

  const [orderCourierDrafts, setOrderCourierDrafts] = useState<
    Record<string, OrderCourierDraft>
  >({});

  const getOrderCourierDraft = (order: StgOrderRecord): OrderCourierDraft => {
    const existing = orderCourierDrafts[order.orderId];
    if (existing) return existing;
    return {
      status: order.status,
      courierName: order.courierName || '',
      courierTrackingUrl: order.courierTrackingUrl || '',
      courierTrackingId: order.courierTrackingId || '',
      courierBookingDate:
        order.courierBookingDate || new Date().toISOString().slice(0, 10),
      courierStatus: order.courierStatus || '',
      deliveryChargeBdt: Number(order.deliveryChargeBdt || 0),
      adminNote: order.adminNote || '',
    };
  };

  const updateOrderCourierDraft = (
    order: StgOrderRecord,
    patch: Partial<OrderCourierDraft>
  ) => {
    const base = getOrderCourierDraft(order);
    setOrderCourierDrafts((prev) => ({
      ...prev,
      [order.orderId]: {
        ...base,
        ...patch,
      },
    }));
  };

  const handleOrderStatusChange = async (
    order: StgOrderRecord,
    nextStatus: StgOrderStatus
  ) => {
    setIsBusy(true);
    try {
      const updated = await adminUpdateStgOrderStatus(order, nextStatus);
      setOrders((prev) =>
        prev.map((o) => (o.orderId === updated.orderId ? updated : o))
      );
      updateOrderCourierDraft(updated, { status: updated.status });
      showBanner(
        'success',
        `অর্ডার ${order.orderId} এর স্ট্যাটাস "${nextStatus.toUpperCase()}" এ আপডেট করা হয়েছে।`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveOrderMemoAndCourier = async (
    order: StgOrderRecord,
    overrideStatus?: StgOrderStatus
  ) => {
    const draft = getOrderCourierDraft(order);
    const nextStatus = overrideStatus ?? draft.status;

    const urlCheck = validateStgCourierTrackingUrl(draft.courierTrackingUrl);
    if (!urlCheck.valid) {
      showBanner(
        'error',
        urlCheck.errorBn ||
          'অনুগ্রহ করে একটি বৈধ কুরিয়ার ট্র্যাকিং লিংক (https:// বা http:// সহ) প্রদান করুন।'
      );
      return;
    }

    setIsBusy(true);
    try {
      const updated = await adminSaveStgOrderCourierAndStatus({
        order,
        status: nextStatus,
        courierName: draft.courierName,
        courierTrackingUrl: urlCheck.normalizedUrl,
        courierTrackingId: draft.courierTrackingId,
        courierBookingDate: draft.courierBookingDate,
        courierStatus: draft.courierStatus,
        deliveryChargeBdt: draft.deliveryChargeBdt,
        adminNote: draft.adminNote,
      });

      setOrders((prev) =>
        prev.map((o) => (o.orderId === updated.orderId ? updated : o))
      );
      setOrderCourierDrafts((prev) => ({
        ...prev,
        [updated.orderId]: {
          status: updated.status,
          courierName: updated.courierName || '',
          courierTrackingUrl: updated.courierTrackingUrl || '',
          courierTrackingId: updated.courierTrackingId || '',
          courierBookingDate:
            updated.courierBookingDate || new Date().toISOString().slice(0, 10),
          courierStatus: updated.courierStatus || '',
          deliveryChargeBdt: Number(updated.deliveryChargeBdt || 0),
          adminNote: updated.adminNote || '',
        },
      }));

      showBanner(
        'success',
        `অর্ডার মেমো (${getStgOrderMemoSerialNumber(updated)}) এবং কুরিয়ার ট্র্যাকিং তথ্য সফলভাবে সংরক্ষিত হয়েছে!`
      );
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error
          ? err.message
          : 'অর্ডার মেমো ও কুরিয়ার তথ্য সংরক্ষণ করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // Filtered products & orders
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (productCategoryFilter !== 'all' && p.categoryId !== productCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return `${p.name} ${p.categoryName} ${p.weightOrQuantity}`
        .toLowerCase()
        .includes(q);
    });
  }, [products, productSearch, productCategoryFilter]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderProjectFilter !== 'all' && o.projectId !== orderProjectFilter) {
        return false;
      }
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) {
        return false;
      }
      if (!q) return true;
      const memoSerial = getStgOrderMemoSerialNumber(o);
      return `${o.orderId} ${memoSerial} ${o.customerName} ${o.customerPhone} ${o.resellerName || ''} ${o.resellerPhone || ''} ${o.projectNameBn} ${o.courierName || ''} ${o.courierTrackingId || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [orders, orderProjectFilter, orderStatusFilter, orderSearch]);

  // Helper to toggle Show/Hide status of a project's banner without deleting its uploaded image
  const handleToggleBannerVisibility = async (projId: StgProjectId) => {
    const currentBanner = getCanonicalBannerForProject(projId);
    const nextActive = !currentBanner.isActive;
    setIsBusy(true);
    try {
      const saved = await adminSaveStgBanner({
        bannerId: currentBanner.bannerId,
        projectId: projId,
        titleBn: currentBanner.titleBn || STG_PROJECT_CONFIGS[projId].nameBn,
        subtitleBn: currentBanner.subtitleBn || '',
        badgeTextBn: currentBanner.badgeTextBn || '',
        bulletLinesBn: currentBanner.bulletLinesBn || [],
        imageUrl: currentBanner.imageUrl,
        storagePath: currentBanner.storagePath,
        fileName: currentBanner.fileName,
        fileSize: currentBanner.fileSize,
        mimeType: currentBanner.mimeType,
        themeStyle: currentBanner.themeStyle,
        displayOrder: currentBanner.displayOrder || 1,
        isActive: nextActive,
        isStarterSeed: currentBanner.isStarterSeed,
        createdAt: currentBanner.createdAt,
      });
      setBanners((prev) => {
        const exists = prev.some((b) => b.bannerId === saved.bannerId);
        return exists
          ? prev.map((b) => (b.bannerId === saved.bannerId ? saved : b))
          : [...prev, saved];
      });
      showBanner(
        'success',
        `${STG_PROJECT_CONFIGS[projId].nameBn}-এর ব্যানার এখন ${
          nextActive ? 'প্রদর্শিত (Visible)' : 'লুকানো (Hidden)'
        } করা হয়েছে।`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'ব্যানার স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setIsBusy(false);
    }
  };

  // Helper to render isolated Project Banner Editor Card (used inside both Individual Project Management & Banner Management)
  const renderProjectBannerEditorCard = (projId: StgProjectId, indexNumber = 1) => {
    const proj = STG_PROJECT_CONFIGS[projId];
    const currentBanner = getCanonicalBannerForProject(projId);
    const draft = bannerDrafts[projId];
    const hasActiveUploadedImage = Boolean(currentBanner.isActive && currentBanner.imageUrl);
    const hasSavedImage = Boolean(currentBanner.imageUrl);
    const hasAnyActiveBanner = Boolean(currentBanner.isActive);
    const previewImageSrc =
      draft.previewObjectUrl ||
      (currentBanner.imageUrl ? currentBanner.imageUrl : null);
    const fileInputId = `stg-banner-file-input-${projId}`;

    return (
      <div
        key={projId}
        className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col justify-between"
      >
        {/* Card Header */}
        <div className="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-[#c42100] text-white text-xs font-extrabold flex items-center justify-center shrink-0">
              {indexNumber}
            </span>
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">{proj.nameBn} ব্যানার</h4>
              <p className="text-[11px] text-slate-500">{proj.orderTypeShortBn}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {(hasSavedImage || hasAnyActiveBanner) && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleToggleBannerVisibility(projId)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border cursor-pointer ${
                  hasAnyActiveBanner
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-slate-100 border-slate-300 text-slate-600'
                }`}
              >
                {hasAnyActiveBanner ? (
                  <>
                    <Eye className="w-3 h-3" />
                    <span>Show হচ্ছে</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3 h-3" />
                    <span>Hide করা</span>
                  </>
                )}
              </button>
            )}
            <span
              className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold ${
                hasActiveUploadedImage
                  ? 'bg-emerald-100 text-emerald-800'
                  : hasAnyActiveBanner
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-200 text-slate-600'
              }`}
            >
              {hasActiveUploadedImage
                ? 'ইমেজ সক্রিয়'
                : hasAnyActiveBanner
                ? 'ডিফল্ট সক্রিয়'
                : 'ব্যানার বন্ধ'}
            </span>
          </div>
        </div>

        {/* Live Preview Area */}
        <div className="p-4 space-y-3 flex-1">
          <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 overflow-hidden min-h-[168px] flex flex-col items-center justify-center relative">
            {previewImageSrc ? (
              <div className="w-full">
                <img
                  src={previewImageSrc}
                  alt={proj.nameBn}
                  className={`w-full h-44 object-cover block ${
                    !hasAnyActiveBanner && !draft.previewObjectUrl ? 'opacity-45 grayscale' : ''
                  }`}
                  referrerPolicy="no-referrer"
                />
                <div className="px-3 py-2 bg-slate-900/85 text-white text-[11px] flex items-center justify-between gap-2">
                  <span className="font-bold truncate">
                    {draft.previewObjectUrl
                      ? `Live Preview: ${draft.selectedFile?.name || 'নতুন ছবি'}`
                      : !hasAnyActiveBanner
                      ? `লুকানো অবস্থায় সংরক্ষিত (${currentBanner.fileName || 'ব্যানার ইমেজ'})`
                      : `সক্রিয় ব্যানার (${currentBanner.fileName || 'সংরক্ষিত ইমেজ'})`}
                  </span>
                  {draft.previewObjectUrl && (
                    <button
                      type="button"
                      onClick={() => handleClearSelectedBannerDraft(projId)}
                      className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  )}
                </div>
              </div>
            ) : hasAnyActiveBanner ? (
              <div className="p-4 text-center space-y-1.5">
                <ImageIcon className="w-8 h-8 text-amber-600 mx-auto" />
                <p className="text-xs font-extrabold text-slate-800">
                  গ্যালারি থেকে পূর্ণাঙ্গ ব্যানার ইমেজ আপলোড করুন
                </p>
                <p className="text-[11px] text-slate-500">
                  নতুন ছবি আপলোড করলে তা সরাসরি {proj.nameBn} ওয়েবসাইটে ব্যানার হিসেবে প্রদর্শিত হবে।
                </p>
              </div>
            ) : (
              <div className="p-5 text-center space-y-1.5">
                <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-700">বর্তমানে কোনো ব্যানার সক্রিয় নেই</p>
                <p className="text-[11px] text-slate-500">
                  নিচের বাটনে ক্লিক করে গ্যালারি থেকে ব্যানার ছবি নির্বাচন করুন
                </p>
              </div>
            )}
          </div>

          {/* Upload Progress Bar */}
          {draft.isUploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-bold text-slate-700">
                <span>ব্যানার আপলোড হচ্ছে...</span>
                <span>{draft.uploadProgress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-[#c42100] transition-all duration-200"
                  style={{ width: `${draft.uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Per-project Status Message */}
          {draft.statusMsg && (
            <div
              className={`p-2.5 rounded-xl border text-xs font-bold flex items-start gap-2 ${
                draft.statusMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {draft.statusMsg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{draft.statusMsg.text}</span>
            </div>
          )}
        </div>

        {/* Card Footer Controls: Select/Change from Gallery, Save, Delete */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 space-y-2.5">
          <input
            id={fileInputId}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              handleSelectProjectBannerFile(projId, e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              htmlFor={fileInputId}
              className="w-full py-2 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-2xs"
            >
              <ImageIcon className="w-3.5 h-3.5 text-[#c42100]" />
              <span>{hasSavedImage ? 'ব্যানার পরিবর্তন করুন' : 'গ্যালারি থেকে ছবি নিন'}</span>
            </label>

            <button
              type="button"
              disabled={
                isBusy ||
                draft.isUploading ||
                (!draft.selectedFile && !currentBanner.imageUrl)
              }
              onClick={() => handleSaveProjectBannerImage(projId)}
              className="w-full py-2 px-3 rounded-xl bg-[#c42100] hover:bg-[#a61b00] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{draft.isUploading ? 'আপলোড হচ্ছে...' : 'Save ব্যানার'}</span>
            </button>
          </div>

          {(hasSavedImage || hasAnyActiveBanner) && (
            <button
              type="button"
              disabled={isBusy || draft.isUploading}
              onClick={() => handleDeleteProjectBanner(projId)}
              className="w-full py-2 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>ব্যানার Delete করুন</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  // Helper to render Individual Project Management View (STG Regular / মাসের বাজার / Wholesale)
  const renderSingleProjectManagement = (projectId: StgProjectId) => {
    const config = STG_PROJECT_CONFIGS[projectId];
    const stats = projectStats[projectId];
    const projProducts = products.filter((p) => p.enabledProjects?.[projectId]);
    const projOrders = orders.filter((o) => o.projectId === projectId);
    const control = projectControls[projectId] || {
      enabled: true,
      maintenanceTitleBn: DEFAULT_STG_MAINTENANCE_TITLE_BN,
      maintenanceMessageBn: DEFAULT_STG_MAINTENANCE_MESSAGE_BN,
    };
    const controlDraft = controlDrafts[projectId] || {
      maintenanceTitleBn: control.maintenanceTitleBn,
      maintenanceMessageBn: control.maintenanceMessageBn,
    };

    return (
      <div className="space-y-5">
        {/* Project Banner & Policy Card */}
        <div className="bg-slate-900 text-white rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-block px-2.5 py-0.5 rounded-md bg-orange-500/20 border border-orange-400/30 text-orange-300 text-xs font-bold">
                {config.orderTypeLabelBn}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-extrabold border ${
                  control.enabled
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                    : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                }`}
              >
                <Power className="w-3 h-3" />
                <span>{control.enabled ? 'প্রজেক্ট চালু (ON)' : 'বন্ধ / Maintenance (OFF)'}</span>
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold">{config.headerTitleBn}</h3>
            <p className="text-xs sm:text-sm text-slate-300">{config.policySummaryBn}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {projectId === 'stg_wholesale' && (
              <button
                type="button"
                onClick={() => setActiveSection('wholesale_commissions')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer"
              >
                <Gift className="w-4 h-4" />
                <span>৫% কমিশন ব্যবস্থাপনা ({wholesaleCommissionSummary.eligibleCommissionCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openAddProductModal(projectId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন পণ্য যোগ করুন</span>
            </button>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate(config.routePath)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-extrabold cursor-pointer"
              >
                <span>User Website প্রিভিউ</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Project ON/OFF Control & Separate Promotional Banner Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Project ON/OFF & Maintenance Message */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5 shadow-xs">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Power className="w-4 h-4 text-[#c42100]" />
                  <span>{config.nameBn} — প্রজেক্ট চালু / বন্ধ কন্ট্রোল (ON / OFF)</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  বন্ধ করলে ইউজার ওয়েবসাইটে &ldquo;শীঘ্রই চালু হচ্ছে!&rdquo; মেইনটেনেন্স স্ক্রিন দেখাবে এবং নতুন অর্ডার নেওয়া বন্ধ থাকবে।
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingControlProject === projectId}
                onClick={() => handleToggleProjectOnOff(projectId, !control.enabled)}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer shrink-0 ${
                  control.enabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                }`}
              >
                {isSavingControlProject === projectId
                  ? 'আপডেট হচ্ছে...'
                  : control.enabled
                  ? 'বর্তমান: ON (বন্ধ করুন)'
                  : 'বর্তমান: OFF (চালু করুন)'}
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  মেইনটেনেন্স শিরোনাম (বন্ধ থাকলে প্রদর্শিত হবে)
                </label>
                <input
                  type="text"
                  value={controlDraft.maintenanceTitleBn}
                  onChange={(e) =>
                    setControlDrafts((prev) => ({
                      ...prev,
                      [projectId]: {
                        ...controlDraft,
                        maintenanceTitleBn: e.target.value,
                      },
                    }))
                  }
                  placeholder="শীঘ্রই চালু হচ্ছে!"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  মেইনটেনেন্স বিস্তারিত বার্তা
                </label>
                <textarea
                  rows={2}
                  value={controlDraft.maintenanceMessageBn}
                  onChange={(e) =>
                    setControlDrafts((prev) => ({
                      ...prev,
                      [projectId]: {
                        ...controlDraft,
                        maintenanceMessageBn: e.target.value,
                      },
                    }))
                  }
                  placeholder="এই প্রজেক্টটি বর্তমানে সাময়িকভাবে বন্ধ রয়েছে..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-800"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500">
                  {control.enabled
                    ? 'বর্তমানে গ্রাহকরা পণ্য দেখা ও অর্ডার করতে পারবেন।'
                    : 'বর্তমানে নতুন অর্ডার বন্ধ — তবে পুরোনো অর্ডার হিস্ট্রি দেখা যাবে।'}
                </span>
                <button
                  type="button"
                  disabled={isSavingControlProject === projectId}
                  onClick={() => handleSaveProjectMaintenanceMessage(projectId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>মেসেজ সংরক্ষণ</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Dedicated Isolated Promotional Banner Card */}
          <div className="lg:col-span-6">
            {renderProjectBannerEditorCard(projectId, projectId === 'stg_regular' ? 1 : projectId === 'stg_monthly_bazar' ? 2 : 3)}
          </div>
        </div>

        {/* Project Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">সক্রিয় পণ্য</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {stats.activeProductsCount}টি
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              সক্রিয় ক্যাটাগরি: {stats.activeCategoriesCount}টি
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">মোট অর্ডার</div>
            <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-1">
              {stats.totalOrders}টি
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
              ডেলিভারড: {stats.deliveredOrdersCount} | পেন্ডিং: {stats.pendingOrdersCount}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">
              {projectId === 'stg_wholesale'
                ? '৫% অতিরিক্ত পণ্য কমিশন (অর্ডার সম্পন্ন)'
                : 'মোট ডিসকাউন্ট সাশ্রয় (গ্রাহক)'}
            </div>
            <div className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              ৳
              {formatStgAmount(
                projectId === 'stg_wholesale'
                  ? wholesaleCommissionSummary.totalCalculatedPlusFulfilledBdt
                  : stats.totalDiscountBdt
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {projectId === 'stg_wholesale'
                ? `সক্রিয়: ${wholesaleCommissionSummary.eligibleCommissionCount} • সম্পন্ন: ${wholesaleCommissionSummary.fulfilledOrdersCount}`
                : 'প্রতি পণ্যে নির্ধারিত % ছাড় অনুযায়ী'}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-500">মোট প্রদেয় বিক্রয় (Payable)</div>
            <div className="text-2xl font-extrabold text-[#c42100] tabular-nums mt-1">
              ৳{formatStgAmount(stats.totalPayableSalesBdt)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              সর্বনিম্ন অর্ডার: ৳{formatStgAmount(config.minimumOrderBdt)}
            </div>
          </div>
        </div>

        {/* Project Product Pricing Table */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">
              {config.nameBn}-এ যুক্ত পণ্য ও মূল্য তালিকা ({projProducts.length}টি সক্রিয়)
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-bold text-slate-600 uppercase">
                  <th className="py-2.5 px-3">পণ্য ({products.length})</th>
                  <th className="py-2.5 px-3">ক্যাটাগরি ও ওজন</th>
                  {projectId === 'stg_wholesale' ? (
                    <>
                      <th className="py-2.5 px-3">খুচরা মূল্য</th>
                      <th className="py-2.5 px-3">দোকানদার মূল্য</th>
                      <th className="py-2.5 px-3">৫% কমিশন (অতিরিক্ত পণ্য)</th>
                      <th className="py-2.5 px-3">হোলসেল রেট</th>
                    </>
                  ) : (
                    <>
                      <th className="py-2.5 px-3">Main Price</th>
                      <th className="py-2.5 px-3">নির্ধারিত ডিসকাউন্ট (%)</th>
                      <th className="py-2.5 px-3">Final Discount Price</th>
                    </>
                  )}
                  <th className="py-2.5 px-3">স্টক</th>
                  <th className="py-2.5 px-3 text-right">এই প্রজেক্টে স্ট্যাটাস / Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {products.map((prod) => {
                  const p = calculateStgProductPricing(prod, projectId);
                  const isEnabledHere = Boolean(prod.enabledProjects?.[projectId]);
                  return (
                    <tr key={prod.productId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-bold text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <StgProductImage
                            src={resolveStgProductImages(prod)[0]}
                            fallbackSrcs={resolveStgProductImages(prod)}
                            alt={prod.name}
                            containerClassName="w-10 h-10 rounded-lg border border-slate-200 shrink-0"
                            className="w-full h-full object-cover"
                            compactFallback
                          />
                          <div>
                            <div>{prod.name}</div>
                            {resolveStgProductImages(prod).length > 1 && (
                              <span className="text-[10px] text-slate-500 font-semibold">
                                +{resolveStgProductImages(prod).length - 1} গ্যালারি ছবি
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {prod.categoryName} • {prod.weightOrQuantity}
                      </td>

                      {projectId === 'stg_wholesale' ? (
                        <>
                          <td className="py-3 px-3 font-bold text-slate-700 tabular-nums">
                            ৳{formatStgAmount(p.retailPriceBdt)}
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-800 tabular-nums">
                            ৳{formatStgAmount(p.shopkeeperPriceBdt)}
                          </td>
                          <td className="py-3 px-3 font-bold text-amber-800 tabular-nums">
                            {p.wholesaleBonusRatePercent}% (+৳{formatStgAmount(p.wholesaleBonusProductValueBdt)} পণ্য)
                          </td>
                          <td className="py-3 px-3 font-extrabold text-[#c42100] tabular-nums">
                            ৳{formatStgAmount(p.wholesaleRateBdt)}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-3 px-3 font-bold text-slate-700 tabular-nums">
                            ৳{formatStgAmount(p.mainPriceBdt)}
                          </td>
                          <td className="py-3 px-3 font-bold text-emerald-700 tabular-nums">
                            {p.discountRatePercent > 0
                              ? `${p.discountRatePercent}% (−৳${formatStgAmount(p.discountAmountBdt)})`
                              : '০% (ডিসকাউন্ট নেই)'}
                          </td>
                          <td className="py-3 px-3 font-extrabold text-[#c42100] tabular-nums">
                            ৳{formatStgAmount(p.finalPayablePriceBdt)}
                          </td>
                        </>
                      )}

                      <td className="py-3 px-3 font-semibold tabular-nums">
                        {prod.stockQuantity}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewProduct(prod);
                              setPreviewProductImgIdx(0);
                            }}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="পণ্য প্রিভিউ ও ছবি দেখুন"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProductModal(prod)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            title="মূল্য ও ছবি সম্পাদনা"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleProductProject(prod, projectId)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                              isEnabledHere
                                ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                                : 'bg-slate-100 border border-slate-300 text-slate-600'
                            }`}
                          >
                            {isEnabledHere ? '✓ সক্রিয়' : 'নিষ্ক্রিয়'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Project Orders Preview */}
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-bold text-slate-900">
              {config.nameBn} — সাম্প্রতিক অর্ডার ({projOrders.length}টি)
            </h4>
            <button
              type="button"
              onClick={() => {
                setOrderProjectFilter(projectId);
                setActiveSection('orders');
              }}
              className="text-xs font-bold text-teal-700 hover:underline cursor-pointer"
            >
              সকল অর্ডার পরিচালনা করুন →
            </button>
          </div>
          {projOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              এই প্রজেক্টে এখনো কোনো অর্ডার জমা পড়েনি।
            </p>
          ) : (
            <div className="space-y-2">
              {projOrders.slice(0, 5).map((ord) => (
                <div
                  key={ord.orderId}
                  className="p-3 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#c42100]">{ord.orderId}</span> •{' '}
                    <span className="font-bold text-slate-900">{ord.customerName}</span> (
                    {ord.customerPhone})
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900 tabular-nums">
                      প্রদেয়: ৳{formatStgAmount(ord.finalPayableAmountBdt)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase">
                      {ord.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Unified Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#c42100] shrink-0">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                STG Management — তিনটি প্রজেক্টের একক কন্ট্রোল সেন্টার
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                STG Regular (নমনীয় % ছাড়, সর্বনিম্ন ৳৫০০) • STG মাসের বাজার (নমনীয় % ছাড়, সর্বনিম্ন ৳১,৫০০) • STG Wholesale (৪-স্তরের মূল্য ও +৫% অতিরিক্ত পণ্য কমিশন, সর্বনিম্ন ৳১০,০০০)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigate &&
              STG_PROJECT_LIST.map((proj) => (
                <button
                  key={proj.projectId}
                  type="button"
                  onClick={() => onNavigate(proj.routePath)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <span>{proj.nameBn}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#c42100]" />
                </button>
              ))}
          </div>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3 Project Status Summary Cards (ON/OFF, Total/Active Products, Banner Status, Total/Pending Orders) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {STG_PROJECT_LIST.map((proj) => {
          const st = projectStats[proj.projectId];
          const isCurrent = activeSection === proj.projectId;
          const ctrl = projectControls[proj.projectId];
          const bannerObj = getCanonicalBannerForProject(proj.projectId);
          const isBannerActive = Boolean(bannerObj.isActive);
          return (
            <div
              key={proj.projectId}
              onClick={() => setActiveSection(proj.projectId)}
              className={`rounded-xl border p-4 cursor-pointer transition-all ${
                isCurrent
                  ? 'bg-orange-50/70 border-[#c42100] ring-2 ring-[#c42100]/15'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-sm font-extrabold text-slate-900">{proj.nameBn}</span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                      ctrl?.enabled !== false
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-rose-50 border-rose-300 text-rose-800'
                    }`}
                  >
                    {ctrl?.enabled !== false ? 'ON' : 'OFF'}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-orange-100 text-[#c42100] text-[10px] font-extrabold tabular-nums">
                    মিন ৳{formatStgAmount(proj.minimumOrderBdt)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-600 mb-3">
                <span>
                  {proj.projectId === 'stg_wholesale'
                    ? '+৫% অতিরিক্ত পণ্য কমিশন'
                    : 'প্রতি পণ্যে নমনীয় % ছাড়'}
                </span>
                <span
                  className={`font-bold ${
                    isBannerActive ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                >
                  ব্যানার: {isBannerActive ? 'সক্রিয়' : 'বন্ধ'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-400 block text-[11px]">পণ্য (মোট/সক্রিয়)</span>
                  <span className="font-extrabold text-slate-900 tabular-nums">
                    {products.length}/{st.activeProductsCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">অর্ডার (পেন্ডিং)</span>
                  <span className="font-extrabold text-slate-900 tabular-nums">
                    {st.totalOrders} ({st.pendingOrdersCount})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">বিক্রয়</span>
                  <span className="font-extrabold text-[#c42100] tabular-nums">
                    ৳{formatStgAmount(st.totalPayableSalesBdt)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Wholesale Commission Summary Strip (Dashboard Overview) */}
      <div className="bg-amber-50/75 border border-amber-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-amber-950">
            <Award className="w-4 h-4 text-[#c42100]" />
            <span>STG Wholesale ৫% অতিরিক্ত পণ্য কমিশন সারাংশ (নগদ টাকা বা ওয়ালেট নয়)</span>
          </div>
          <p className="text-[11px] text-amber-900/90">
            হোলসেল অর্ডার শুধুমাত্র Delivered / Completed হলে মোট হোলসেল মূল্যের (ডেলিভারি ছাড়া) ৫% অতিরিক্ত পণ্য হিসেবে প্রযোজ্য হয়।
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs shrink-0">
          <div className="bg-white rounded-lg border border-amber-200 px-3 py-2">
            <span className="text-[10px] text-slate-500 font-bold block">অপেক্ষমাণ (Pending)</span>
            <span className="font-extrabold text-slate-900 tabular-nums">
              {wholesaleCommissionSummary.pendingOrdersCount}টি অর্ডার
            </span>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 px-3 py-2">
            <span className="text-[10px] text-slate-500 font-bold block">প্রাপ্য (Eligible)</span>
            <span className="font-extrabold text-emerald-700 tabular-nums">
              {wholesaleCommissionSummary.eligibleCommissionCount}টি অর্ডার
            </span>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 px-3 py-2">
            <span className="text-[10px] text-slate-500 font-bold block">হিসাবকৃত অতিরিক্ত পণ্যমূল্য</span>
            <span className="font-extrabold text-[#c42100] tabular-nums">
              ৳{formatStgAmount(wholesaleCommissionSummary.calculatedExtraProductValueBdt)}
            </span>
          </div>
          <div className="bg-white rounded-lg border border-amber-200 px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] text-slate-500 font-bold block">সরবরাহ সম্পন্ন</span>
              <span className="font-extrabold text-blue-800 tabular-nums">
                {wholesaleCommissionSummary.fulfilledOrdersCount}টি
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('wholesale_commissions')}
              className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-extrabold cursor-pointer"
            >
              পরিচালনা
            </button>
          </div>
        </div>
      </div>

      {/* 10-Tab Navigation Bar */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="border-b border-slate-200 px-3 sm:px-4 flex items-center gap-1 overflow-x-auto bg-slate-50">
          {(
            [
              {
                id: 'shared_products',
                label: `Shared Product Management (${products.length})`,
                icon: Package,
              },
              {
                id: 'categories',
                label: `Category Management (${categories.length})`,
                icon: FolderOpen,
              },
              {
                id: 'orders',
                label: `Order Management (${orders.length})`,
                icon: ShoppingBag,
              },
              {
                id: 'wholesale_commissions',
                label: `Wholesale Commission (৫% পণ্য)`,
                icon: Gift,
              },
              {
                id: 'stg_regular',
                label: 'STG Regular Management',
                icon: Store,
              },
              {
                id: 'stg_monthly_bazar',
                label: 'STG মাসের বাজার Management',
                icon: ShoppingCart,
              },
              {
                id: 'stg_wholesale',
                label: 'STG Wholesale Management',
                icon: Boxes,
              },
              {
                id: 'stock',
                label: 'Stock Management',
                icon: Layers,
              },
              {
                id: 'banners',
                label: 'Banner Management',
                icon: ImageIcon,
              },
              {
                id: 'sales_reports',
                label: 'Sales Reports',
                icon: BarChart3,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#c42100] text-[#c42100] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-6">
          {/* ================================================================
              1, 2, 3. INDIVIDUAL STG PROJECT MANAGEMENT TABS
             ================================================================ */}
          {(activeSection === 'stg_regular' ||
            activeSection === 'stg_monthly_bazar' ||
            activeSection === 'stg_wholesale') &&
            renderSingleProjectManagement(activeSection)}

          {/* ================================================================
              3B. WHOLESALE COMMISSION MANAGEMENT (5% NON-CASH EXTRA PRODUCT)
             ================================================================ */}
          {activeSection === 'wholesale_commissions' && (
            <div className="space-y-5">
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-base font-extrabold text-amber-950 flex items-center gap-2">
                    <Gift className="w-5 h-5 text-[#c42100]" />
                    <span>STG Wholesale ৫% অতিরিক্ত পণ্য কমিশন ব্যবস্থাপনা</span>
                  </h3>
                  <p className="text-xs text-amber-900">
                    ৫% কমিশন কখনোই নগদ টাকা বা ওয়ালেট ব্যালেন্সে যোগ হয় না—এটি কেবল Completed (Delivered) হোলসেল অর্ডারের পণ্যমূল্যের ওপর ৫% অতিরিক্ত পণ্য সরবরাহ সুবিধা।
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-extrabold shrink-0">
                  <span className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-amber-900 tabular-nums">
                    প্রাপ্য (Calculated): ৳{formatStgAmount(wholesaleCommissionSummary.calculatedExtraProductValueBdt)}
                  </span>
                  <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 tabular-nums">
                    সরবরাহ সম্পন্ন: ৳{formatStgAmount(wholesaleCommissionSummary.fulfilledExtraProductValueBdt)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={commissionSearch}
                    onChange={(e) => setCommissionSearch(e.target.value)}
                    placeholder="Order ID, রিসেলারের নাম বা মোবাইল নাম্বার দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                  />
                </div>
                <div className="sm:col-span-5">
                  <select
                    value={commissionStatusFilter}
                    onChange={(e) =>
                      setCommissionStatusFilter(
                        e.target.value as 'all' | 'pending' | 'calculated' | 'fulfilled'
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-bold bg-white"
                  >
                    <option value="all">সকল রেকর্ড ({mergedWholesaleCommissions.length})</option>
                    <option value="pending">
                      Pending Orders (অপেক্ষমাণ — {wholesaleCommissionSummary.pendingOrdersCount})
                    </option>
                    <option value="calculated">
                      Eligible / Calculated (সরবরাহ বাকি — {wholesaleCommissionSummary.eligibleCommissionCount})
                    </option>
                    <option value="fulfilled">
                      Fulfilled (সরবরাহ সম্পন্ন — {wholesaleCommissionSummary.fulfilledOrdersCount})
                    </option>
                  </select>
                </div>
              </div>

              {filteredWholesaleCommissions.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-500">
                  এই ফিল্টারে কোনো STG Wholesale কমিশন রেকর্ড পাওয়া যায়নি।
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                        <th className="py-3 px-3">অর্ডার ও তারিখ</th>
                        <th className="py-3 px-3">রিসেলার</th>
                        <th className="py-3 px-3">হোলসেল মূল্য (ডেলিভারি ছাড়া)</th>
                        <th className="py-3 px-3">৫% অতিরিক্ত পণ্যমূল্য</th>
                        <th className="py-3 px-3">কমিশন ও সরবরাহ স্ট্যাটাস</th>
                        <th className="py-3 px-3">অ্যাডমিন নোট</th>
                        <th className="py-3 px-3 text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredWholesaleCommissions.map((comm) => {
                        const noteValue =
                          commissionNoteDrafts[comm.commissionId] ?? comm.adminNote ?? '';
                        const isPendingOrder = comm.commissionStatus === 'pending';
                        const isFulfilled =
                          comm.commissionStatus === 'fulfilled' ||
                          comm.fulfilmentStatus === 'fulfilled';

                        return (
                          <tr key={comm.commissionId} className="hover:bg-slate-50/70">
                            <td className="py-3 px-3">
                              <div className="font-mono font-bold text-[#c42100]">
                                {comm.orderId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                অর্ডার: {comm.orderDate?.slice(0, 10)}
                                {comm.orderCompletedAt
                                  ? ` • সম্পন্ন: ${comm.orderCompletedAt.slice(0, 10)}`
                                  : ''}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-slate-900">{comm.resellerName}</div>
                              <div className="text-[11px] text-slate-500">{comm.resellerPhone}</div>
                            </td>
                            <td className="py-3 px-3 font-bold text-slate-900 tabular-nums">
                              ৳{formatStgAmount(comm.wholesaleSubtotalBdt)}
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              {isPendingOrder ? (
                                <span className="text-xs text-slate-400 font-semibold">
                                  ৳0 (অর্ডার সম্পন্ন হলে যুক্ত হবে)
                                </span>
                              ) : (
                                <span className="font-extrabold text-emerald-700">
                                  +৳{formatStgAmount(comm.extraProductValueBdt)} মূল্যের পণ্য
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold border ${
                                  isFulfilled
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    : isPendingOrder
                                    ? 'bg-slate-100 border-slate-300 text-slate-600'
                                    : 'bg-amber-50 border-amber-300 text-amber-900'
                                }`}
                              >
                                {isFulfilled
                                  ? 'Fulfilled (সরবরাহ সম্পন্ন)'
                                  : isPendingOrder
                                  ? 'অপেক্ষমাণ (Pending Order)'
                                  : 'Calculated (সরবরাহযোগ্য)'}
                              </span>
                            </td>
                            <td className="py-3 px-3 min-w-[180px]">
                              <input
                                type="text"
                                disabled={isPendingOrder}
                                value={noteValue}
                                onChange={(e) =>
                                  setCommissionNoteDrafts((prev) => ({
                                    ...prev,
                                    [comm.commissionId]: e.target.value,
                                  }))
                                }
                                placeholder={
                                  isPendingOrder
                                    ? 'অর্ডার Delivered হলে নোট লিখুন'
                                    : 'অতিরিক্ত পণ্যের নোট...'
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white disabled:bg-slate-100"
                              />
                            </td>
                            <td className="py-3 px-3 text-right">
                              {isPendingOrder ? (
                                <span className="text-[11px] font-bold text-slate-400">
                                  Delivered প্রয়োজন
                                </span>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  {!isFulfilled && (
                                    <button
                                      type="button"
                                      disabled={isUpdatingCommissionId === comm.commissionId}
                                      onClick={() =>
                                        handleUpdateWholesaleCommission(comm, 'fulfilled')
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                                    >
                                      {isUpdatingCommissionId === comm.commissionId
                                        ? '...'
                                        : 'Mark Fulfilled'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isUpdatingCommissionId === comm.commissionId}
                                    onClick={() =>
                                      handleUpdateWholesaleCommission(
                                        comm,
                                        isFulfilled ? 'fulfilled' : 'calculated'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    নোট সেভ
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              4. SHARED PRODUCT MANAGEMENT
             ================================================================ */}
          {activeSection === 'shared_products' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    কেন্দ্রীয় প্রোডাক্ট ম্যানেজমেন্ট (Shared Product Catalog)
                  </h3>
                  <p className="text-xs text-slate-500">
                    একাধিক গ্যালারি ছবি আপলোড করুন এবং প্রতিটি প্রোডাক্টে Regular ডিসকাউন্ট (%), মাসের বাজার ডিসকাউন্ট (%) এবং Wholesale ৪-স্তরের মূল্য নির্ধারণ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openAddProductModal()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#c42100] hover:bg-[#a81c00] text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন পণ্য যুক্ত করুন</span>
                </button>
              </div>

              {/* Search & Category Filter */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="পণ্যের নাম, ওজন বা ক্যাটাগরি দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm"
                  />
                </div>
                <div className="sm:col-span-5">
                  <select
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm bg-white"
                  >
                    <option value="all">সকল ক্যাটাগরি ({categories.length})</option>
                    {categories.map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Shared Products Table */}
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3 px-3">পণ্য ও ওজন</th>
                      <th className="py-3 px-3">Main Price</th>
                      <th className="py-3 px-3">Regular ডিসকাউন্ট</th>
                      <th className="py-3 px-3">মাসের বাজার ডিসকাউন্ট</th>
                      <th className="py-3 px-3">Wholesale (হোলসেল ও ৫% পণ্য)</th>
                      <th className="py-3 px-3">স্টক</th>
                      <th className="py-3 px-3">প্রজেক্ট সক্রিয়করণ</th>
                      <th className="py-3 px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredProducts.map((prod) => {
                      const reg = calculateStgProductPricing(prod, 'stg_regular');
                      const mon = calculateStgProductPricing(prod, 'stg_monthly_bazar');
                      const whl = calculateStgProductPricing(prod, 'stg_wholesale');

                      return (
                        <tr key={prod.productId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2.5">
                              <StgProductImage
                                src={resolveStgProductImages(prod)[0]}
                                fallbackSrcs={resolveStgProductImages(prod)}
                                alt={prod.name}
                                containerClassName="w-11 h-11 rounded-lg border border-slate-200 shrink-0"
                                className="w-full h-full object-cover"
                                compactFallback
                              />
                              <div>
                                <div className="font-bold text-slate-900">{prod.name}</div>
                                <div className="text-[11px] text-slate-500">
                                  {prod.categoryName} • {prod.weightOrQuantity}
                                  {resolveStgProductImages(prod).length > 1
                                    ? ` • ${resolveStgProductImages(prod).length} ছবি`
                                    : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 font-extrabold text-slate-900 tabular-nums">
                            ৳{formatStgAmount(prod.mainPriceBdt)}
                          </td>

                          <td className="py-3 px-3 tabular-nums">
                            <div className="font-extrabold text-[#c42100]">
                              ৳{formatStgAmount(reg.finalPayablePriceBdt)}
                            </div>
                            <div className="text-[11px] text-emerald-700">
                              {reg.discountRatePercent > 0
                                ? `${reg.discountRatePercent}% (ছাড় ৳${formatStgAmount(reg.discountAmountBdt)})`
                                : '০% ছাড় (মূল দাম)'}
                            </div>
                          </td>

                          <td className="py-3 px-3 tabular-nums">
                            <div className="font-extrabold text-purple-800">
                              ৳{formatStgAmount(mon.finalPayablePriceBdt)}
                            </div>
                            <div className="text-[11px] text-emerald-700">
                              {mon.discountRatePercent > 0
                                ? `${mon.discountRatePercent}% (ছাড় ৳${formatStgAmount(mon.discountAmountBdt)})`
                                : '০% ছাড় (মূল দাম)'}
                            </div>
                          </td>

                          <td className="py-3 px-3 tabular-nums">
                            <div className="font-extrabold text-blue-900">
                              রেট: ৳{formatStgAmount(whl.wholesaleRateBdt)}
                            </div>
                            <div className="text-[11px] text-amber-800 font-semibold">
                              খুচরা ৳{formatStgAmount(whl.retailPriceBdt)} • +৫% পণ্য ৳{formatStgAmount(whl.wholesaleBonusProductValueBdt)}
                            </div>
                          </td>

                          <td className="py-3 px-3 font-bold tabular-nums">
                            {prod.stockQuantity}
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { id: 'stg_regular', label: 'Regular' },
                                  { id: 'stg_monthly_bazar', label: 'মাসের বাজার' },
                                  { id: 'stg_wholesale', label: 'Wholesale' },
                                ] as const
                              ).map((pItem) => {
                                const on = Boolean(prod.enabledProjects?.[pItem.id]);
                                return (
                                  <button
                                    key={pItem.id}
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleToggleProductProject(prod, pItem.id)}
                                    className={`px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer border ${
                                      on
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                        : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                                    }`}
                                  >
                                    {pItem.label}
                                  </button>
                                );
                              })}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewProduct(prod);
                                  setPreviewProductImgIdx(0);
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                title="প্রিভিউ ও ছবি"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditProductModal(prod)}
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                title="Edit"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(prod)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================
              5. CATEGORY MANAGEMENT
             ================================================================ */}
          {activeSection === 'categories' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    কেন্দ্রীয় ক্যাটাগরি ম্যানেজমেন্ট (Foods, Toiletries, Cosmetics, Tools)
                  </h3>
                  <p className="text-xs text-slate-500">
                    ক্যাটাগরি তৈরি, Edit, Delete, Image পরিবর্তন, Order এবং তিনটি প্রজেক্টে আলাদাভাবে Active/Inactive করুন
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddCategoryModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#c42100] text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>নতুন ক্যাটাগরি তৈরি করুন</span>
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3 px-3 w-20">ক্রম</th>
                      <th className="py-3 px-3">ক্যাটাগরি আইকন ও নাম</th>
                      <th className="py-3 px-3">তিনটি প্রজেক্টে সক্রিয়করণ</th>
                      <th className="py-3 px-3">গ্লোবাল স্ট্যাটাস</th>
                      <th className="py-3 px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {categories.map((cat) => (
                      <tr key={cat.categoryId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3 font-bold tabular-nums">
                          #{cat.displayOrder}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3">
                            <div
                              style={{ borderColor: cat.borderColorHex || '#2563eb' }}
                              className="w-12 h-10 rounded-2xl border-2 flex items-center justify-center p-1 bg-white overflow-hidden"
                            >
                              <StgProductImage
                                src={cat.imageUrl}
                                alt={cat.name}
                                containerClassName="w-7 h-7"
                                className="w-full h-full object-contain"
                                compactFallback
                              />
                            </div>
                            <div>
                              <div className="font-bold text-slate-900">{cat.name}</div>
                              {cat.nameBn && (
                                <div className="text-xs text-slate-500">{cat.nameBn}</div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: 'stg_regular', label: 'STG Regular' },
                                { id: 'stg_monthly_bazar', label: 'STG মাসের বাজার' },
                                { id: 'stg_wholesale', label: 'STG Wholesale' },
                              ] as const
                            ).map((proj) => {
                              const on = Boolean(cat.enabledProjects?.[proj.id]);
                              return (
                                <button
                                  key={proj.id}
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleCategoryProject(cat, proj.id)}
                                  className={`px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer ${
                                    on
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                                  }`}
                                >
                                  {proj.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                              cat.isActive
                                ? 'bg-emerald-50 text-emerald-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {cat.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCategoryModal(cat)}
                              className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(cat)}
                              className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================
              6. CENTRAL ORDER MEMO & COURIER TRACKING MANAGEMENT
             ================================================================ */}
          {activeSection === 'orders' && (
            <div className="space-y-5">
              {/* Header Banner */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-950 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-[#c42100]" />
                    <span>
                      STG কেন্দ্রীয় অর্ডার মেমো ও কুরিয়ার ট্র্যাকিং ম্যানেজমেন্ট (
                      {toStgBanglaDigits(filteredOrders.length)}টি মেমো)
                    </span>
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    তিনটি STG প্রজেক্টের সকল অর্ডার এখানে দোকানের সাদা মেমো খাতার মতো সিরিয়াল অনুযায়ী সাজানো রয়েছে। প্রতিটি অর্ডারের স্ট্যাটাস, কুরিয়ার ট্র্যাকিং লিংক, প্রিন্ট এবং PDF ডাউনলোড এক জায়গা থেকে পরিচালনা করুন।
                  </p>
                </div>

                {/* Quick Status Summary Badges */}
                <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200">
                    Pending: {toStgBanglaDigits(orders.filter((o) => o.status === 'pending').length)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-900 border border-blue-200">
                    Processing:{' '}
                    {toStgBanglaDigits(
                      orders.filter(
                        (o) => o.status === 'processing' || o.status === 'confirmed'
                      ).length
                    )}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-900 border border-purple-200">
                    Shipped: {toStgBanglaDigits(orders.filter((o) => o.status === 'shipped').length)}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200">
                    Completed:{' '}
                    {toStgBanglaDigits(orders.filter((o) => o.status === 'delivered').length)}
                  </span>
                </div>
              </div>

              {/* STG Global Delivery Charge Settings Card */}
              <form
                onSubmit={handleSaveGlobalDeliveryCharge}
                className="bg-white border border-orange-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
              >
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-sm font-extrabold text-slate-950 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#c42100]" />
                    <span>STG গ্লোবাল ডেলিভারি চার্জ সেটিংস</span>
                    <span className="px-2 py-0.5 rounded-md bg-orange-50 text-[#c42100] border border-orange-200 text-[11px] font-extrabold tabular-nums">
                      বর্তমান: ৳{formatStgAmount(globalDeliveryChargeBdt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    STG Regular, STG মাসের বাজার ও STG Wholesale—তিনটি প্রজেক্টের নতুন অর্ডারেই এই একক ডেলিভারি চার্জ (ডিফল্ট ৳৫০) যুক্ত হবে।
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative w-32">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-500">
                      ৳
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      step="1"
                      value={deliveryChargeDraftText}
                      onChange={(e) => setDeliveryChargeDraftText(e.target.value)}
                      className="w-full pl-7 pr-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSavingDeliverySetting}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#c42100] hover:bg-[#a61b00] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingDeliverySetting ? 'সংরক্ষণ হচ্ছে...' : 'চার্জ সেভ করুন'}</span>
                  </button>
                </div>
              </form>

              {/* Project Order Type Filter Tabs (All, 1. STG Regular Order, 2. STG মাসের বাজার Order, 3. STG Wholesale Order) */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    {
                      id: 'all',
                      label: `সকল অর্ডার মেমো (${toStgBanglaDigits(orders.length)})`,
                    },
                    {
                      id: 'stg_regular',
                      label: `1. STG Regular Order (${toStgBanglaDigits(
                        projectStats.stg_regular.totalOrders
                      )})`,
                    },
                    {
                      id: 'stg_monthly_bazar',
                      label: `2. STG মাসের বাজার Order (${toStgBanglaDigits(
                        projectStats.stg_monthly_bazar.totalOrders
                      )})`,
                    },
                    {
                      id: 'stg_wholesale',
                      label: `3. STG Wholesale Order (${toStgBanglaDigits(
                        projectStats.stg_wholesale.totalOrders
                      )})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOrderProjectFilter(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                      orderProjectFilter === tab.id
                        ? 'bg-[#c42100] text-white shadow-2xs'
                        : 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search & Status Filter */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Memo Serial, Order ID, রিসেলার নাম, মোবাইল নাম্বার, গ্রাহকের নাম বা Tracking ID দিয়ে খুঁজুন..."
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium"
                  />
                </div>
                <div className="sm:col-span-4">
                  <select
                    value={orderStatusFilter}
                    onChange={(e) =>
                      setOrderStatusFilter(e.target.value as 'all' | StgOrderStatus)
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold bg-white cursor-pointer"
                  >
                    <option value="all">সকল স্ট্যাটাস (All Status)</option>
                    <option value="pending">1. Pending (পেন্ডিং)</option>
                    <option value="processing">2. Processing (প্রক্রিয়াধীন / প্যাকেজিং)</option>
                    <option value="confirmed">Confirmed (অর্ডার গৃহীত)</option>
                    <option value="shipped">3. Shipped (কুরিয়ারে পাঠানো হয়েছে)</option>
                    <option value="delivered">4. Delivered / Completed (সম্পন্ন)</option>
                    <option value="cancelled">Cancelled (বাতিল)</option>
                  </select>
                </div>
              </div>

              {/* Order Memos List */}
              {filteredOrders.length === 0 ? (
                <div className="py-14 text-center border-2 border-dashed border-slate-300 rounded-2xl bg-white text-slate-500 text-sm font-bold">
                  এই ফিল্টারে কোনো অর্ডার মেমো পাওয়া যায়নি।
                </div>
              ) : (
                <div className="space-y-6">
                  {filteredOrders.map((ord, idx) => {
                    const draft = getOrderCourierDraft(ord);
                    const urlValidation = validateStgCourierTrackingUrl(
                      draft.courierTrackingUrl
                    );
                    const serialIndex = Math.max(1, filteredOrders.length - idx);

                    return (
                      <StgOrderMemoSheet
                        key={ord.orderId}
                        order={ord}
                        serialIndex={serialIndex}
                        isAdminView={true}
                      >
                        {/* ====================================================
                            ADMIN ORDER STATUS & COURIER TRACKING CONTROL PANEL
                           ==================================================== */}
                        <div className="bg-slate-50 rounded-xl border border-slate-300 p-4 space-y-4">
                          {/* 1. Order Processing Status Quick Lifecycle Bar */}
                          {(() => {
                            const processingGuard = canStgOrderMoveToProcessing(ord);
                            return (
                              <div className="space-y-2.5 pb-3.5 border-b border-slate-200">
                                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                  <div>
                                    <h5 className="text-xs sm:text-sm font-extrabold text-slate-950">
                                      ৩. অর্ডার প্রসেসিং স্ট্যাটাস পরিবর্তন (Order Processing Status)
                                    </h5>
                                    <p className="text-[11px] text-slate-600">
                                      স্ট্যাটাস পরিবর্তন করলে রিসেলারের User Website Order History-তে সাথে সাথে স্বয়ংক্রিয়ভাবে আপডেট হবে।
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {(
                                      [
                                        {
                                          status: 'pending' as StgOrderStatus,
                                          label: 'Pending (পেন্ডিং)',
                                          activeClass:
                                            'bg-amber-600 text-white border-amber-700',
                                          requiresPaid: false,
                                        },
                                        {
                                          status: 'processing' as StgOrderStatus,
                                          label: 'Processing (প্রক্রিয়াধীন)',
                                          activeClass:
                                            'bg-blue-600 text-white border-blue-700',
                                          requiresPaid: true,
                                        },
                                        {
                                          status: 'shipped' as StgOrderStatus,
                                          label: 'Shipped (কুরিয়ারে প্রেরিত)',
                                          activeClass:
                                            'bg-purple-600 text-white border-purple-700',
                                          requiresPaid: true,
                                        },
                                        {
                                          status: 'delivered' as StgOrderStatus,
                                          label: 'Delivered / Completed (সম্পন্ন)',
                                          activeClass:
                                            'bg-emerald-600 text-white border-emerald-700',
                                          requiresPaid: true,
                                        },
                                        {
                                          status: 'cancelled' as StgOrderStatus,
                                          label: 'Cancelled (বাতিল)',
                                          activeClass:
                                            'bg-rose-600 text-white border-rose-700',
                                          requiresPaid: false,
                                        },
                                      ] as const
                                    ).map((btn) => {
                                      const isCurrent =
                                        ord.status === btn.status ||
                                        (btn.status === 'processing' &&
                                          ord.status === 'confirmed');
                                      const blockedByPaymentGuard =
                                        btn.requiresPaid && !processingGuard.allowed;

                                      return (
                                        <button
                                          key={btn.status}
                                          type="button"
                                          disabled={isBusy || blockedByPaymentGuard}
                                          title={
                                            blockedByPaymentGuard
                                              ? processingGuard.reasonBn
                                              : undefined
                                          }
                                          onClick={() => {
                                            updateOrderCourierDraft(ord, {
                                              status: btn.status,
                                            });
                                            handleOrderStatusChange(ord, btn.status);
                                          }}
                                          className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-all ${
                                            isCurrent
                                              ? `${btn.activeClass} shadow-2xs cursor-pointer`
                                              : blockedByPaymentGuard
                                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed opacity-70'
                                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 cursor-pointer'
                                          }`}
                                        >
                                          {btn.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>

                                {!processingGuard.allowed && processingGuard.reasonBn && (
                                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-[11px] sm:text-xs font-bold flex items-center gap-2">
                                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                                    <span>{processingGuard.reasonBn}</span>
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* 2. Courier Management Section */}
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <h5 className="text-xs sm:text-sm font-extrabold text-slate-950 flex items-center gap-1.5">
                                  <Truck className="w-4 h-4 text-[#c42100]" />
                                  <span>
                                    ৪. কুরিয়ার ট্র্যাকিং ম্যানেজমেন্ট (Courier Management Section)
                                  </span>
                                </h5>
                                <p className="text-[11px] text-slate-600">
                                  এই অর্ডারের জন্য কুরিয়ার কোম্পানির নাম এবং বৈধ Tracking URL যুক্ত করুন। রিসেলার তার Order History-তে শুধু নিজের অর্ডারের ট্র্যাকিং লিংক দেখতে পাবে।
                                </p>
                              </div>

                              {/* Quick Courier Name Presets */}
                              <div className="flex flex-wrap items-center gap-1">
                                {[
                                  'Steadfast Courier',
                                  'Pathao Courier',
                                  'RedX',
                                  'Sundarban Courier',
                                  'SA Paribahan',
                                  'Paperfly',
                                  'Karatoa Courier',
                                ].map((presetName) => (
                                  <button
                                    key={presetName}
                                    type="button"
                                    onClick={() =>
                                      updateOrderCourierDraft(ord, {
                                        courierName: presetName,
                                      })
                                    }
                                    className={`px-2 py-1 rounded text-[11px] font-bold border cursor-pointer transition-colors ${
                                      draft.courierName === presetName
                                        ? 'bg-slate-900 text-white border-slate-900'
                                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                    }`}
                                  >
                                    {presetName}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                              {/* Courier Company Name */}
                              <div className="md:col-span-4 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Courier Company Name
                                </label>
                                <input
                                  type="text"
                                  value={draft.courierName}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      courierName: e.target.value,
                                    })
                                  }
                                  placeholder="যেমন: Steadfast Courier / Pathao / RedX"
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-semibold"
                                />
                              </div>

                              {/* Courier Tracking URL */}
                              <div className="md:col-span-8 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Courier Tracking URL (বৈধ https:// বা http:// লিংক)
                                </label>
                                <input
                                  type="url"
                                  value={draft.courierTrackingUrl}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      courierTrackingUrl: e.target.value,
                                    })
                                  }
                                  placeholder="https://steadfast.com.bd/t/... অথবা কুরিয়ারের ট্র্যাকিং পেজ লিংক"
                                  className={`w-full px-3 py-2 rounded-lg border bg-white font-mono text-slate-900 ${
                                    draft.courierTrackingUrl && !urlValidation.valid
                                      ? 'border-rose-500 ring-1 ring-rose-500'
                                      : 'border-slate-300'
                                  }`}
                                />
                                {draft.courierTrackingUrl && !urlValidation.valid && (
                                  <p className="text-[11px] font-bold text-rose-600">
                                    {urlValidation.errorBn}
                                  </p>
                                )}
                              </div>

                              {/* Tracking ID / Consignment ID */}
                              <div className="md:col-span-3 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Tracking ID / Consignment ID (ঐচ্ছিক)
                                </label>
                                <input
                                  type="text"
                                  value={draft.courierTrackingId}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      courierTrackingId: e.target.value,
                                    })
                                  }
                                  placeholder="যেমন: CN-8492014"
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-slate-900"
                                />
                              </div>

                              {/* Courier Booking Date */}
                              <div className="md:col-span-3 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Courier Booking Date
                                </label>
                                <input
                                  type="date"
                                  value={draft.courierBookingDate}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      courierBookingDate: e.target.value,
                                    })
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                                />
                              </div>

                              {/* Courier Status */}
                              <div className="md:col-span-3 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Courier Status
                                </label>
                                <select
                                  value={draft.courierStatus}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      courierStatus: e.target.value,
                                    })
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900 cursor-pointer"
                                >
                                  <option value="">নির্ধারণ করুন...</option>
                                  <option value="Booked (বুকিং সম্পন্ন)">
                                    Booked (বুকিং সম্পন্ন)
                                  </option>
                                  <option value="Picked Up (পিকআপ সম্পন্ন)">
                                    Picked Up (পিকআপ সম্পন্ন)
                                  </option>
                                  <option value="In Transit (পথে রয়েছে)">
                                    In Transit (পথে রয়েছে)
                                  </option>
                                  <option value="Out for Delivery (ডেলিভারির পথে)">
                                    Out for Delivery (ডেলিভারির পথে)
                                  </option>
                                  <option value="Delivered (ডেলিভারি সম্পন্ন)">
                                    Delivered (ডেলিভারি সম্পন্ন)
                                  </option>
                                  <option value="Returned / Hold (হোল্ড / রিটার্ন)">
                                    Returned / Hold (হোল্ড / রিটার্ন)
                                  </option>
                                </select>
                              </div>

                              {/* Delivery Charge */}
                              <div className="md:col-span-3 space-y-1">
                                <label className="block font-extrabold text-slate-800">
                                  Delivery Charge (৳) (যদি থাকে)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={draft.deliveryChargeBdt}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      deliveryChargeBdt: Math.max(
                                        0,
                                        Number(e.target.value) || 0
                                      ),
                                    })
                                  }
                                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900"
                                />
                              </div>

                              {/* Admin Note (Strictly Admin-Only) */}
                              <div className="md:col-span-8 space-y-1">
                                <label className="block font-extrabold text-amber-900 flex items-center gap-1.5">
                                  <Lock className="w-3.5 h-3.5 text-amber-700" />
                                  <span>
                                    Admin Note (শুধু অ্যাডমিনের জন্য — সাধারণ রিসেলার কখনো দেখতে পাবে না)
                                  </span>
                                </label>
                                <input
                                  type="text"
                                  value={draft.adminNote}
                                  onChange={(e) =>
                                    updateOrderCourierDraft(ord, {
                                      adminNote: e.target.value,
                                    })
                                  }
                                  placeholder="অভ্যন্তরীণ অ্যাডমিন নোট বা প্যাকিং নির্দেশনা লিখুন..."
                                  className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-amber-50/50 text-slate-900"
                                />
                              </div>

                              {/* Save Courier & Order Memo Actions */}
                              <div className="md:col-span-4 flex items-end gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSaveOrderMemoAndCourier(ord)}
                                  className="w-full py-2.5 px-4 rounded-lg bg-[#c42100] hover:bg-[#a61c00] disabled:opacity-60 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                                >
                                  <Save className="w-4 h-4" />
                                  <span>কুরিয়ার ও মেমো সংরক্ষণ করুন</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </StgOrderMemoSheet>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              7. STOCK MANAGEMENT
             ================================================================ */}
          {activeSection === 'stock' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  কেন্দ্রীয় স্টক ম্যানেজমেন্ট (Stock Management)
                </h3>
                <p className="text-xs text-slate-500">
                  তিনটি প্রজেক্টের পণ্যের কেন্দ্রীয় মজুদ (Stock) এখান থেকে সরাসরি আপডেট করুন
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3 px-3">পণ্য</th>
                      <th className="py-3 px-3">ওজন / পরিমাণ</th>
                      <th className="py-3 px-3">বর্তমান স্টক</th>
                      <th className="py-3 px-3">নতুন স্টক নির্ধারণ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {products.map((prod) => {
                      const draftVal =
                        stockDrafts[prod.productId] !== undefined
                          ? stockDrafts[prod.productId]
                          : prod.stockQuantity;
                      return (
                        <tr key={prod.productId}>
                          <td className="py-3 px-3 font-bold text-slate-900">{prod.name}</td>
                          <td className="py-3 px-3 text-slate-600">
                            {prod.weightOrQuantity}
                          </td>
                          <td className="py-3 px-3 font-extrabold text-emerald-700 tabular-nums">
                            {prod.stockQuantity} pcs
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2 max-w-xs">
                              <input
                                type="number"
                                min={0}
                                value={draftVal}
                                onChange={(e) =>
                                  setStockDrafts((p) => ({
                                    ...p,
                                    [prod.productId]: Math.max(
                                      0,
                                      Math.floor(Number(e.target.value) || 0)
                                    ),
                                  }))
                                }
                                className="w-28 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleQuickStockSave(prod, draftVal)}
                                className="px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold cursor-pointer"
                              >
                                আপডেট
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================
              8. BANNER MANAGEMENT (GALLERY IMAGE UPLOAD PER STG PROJECT)
             ================================================================ */}
          {activeSection === 'banners' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    প্রজেক্ট ব্যানার ইমেজ আপলোড ও ম্যানেজমেন্ট (Banner Management)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    গ্যালারি থেকে প্রস্তুত করা পূর্ণাঙ্গ ব্যানার ছবি (JPG, PNG, WEBP) সরাসরি আপলোড করুন। কোনো আলাদা লেখা বা শিরোনাম লেখার প্রয়োজন নেই।
                  </p>
                </div>

                {/* Project Filter Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'সকল প্রজেক্ট (৩টি)' },
                      { id: 'stg_regular', label: '1. STG Regular' },
                      { id: 'stg_monthly_bazar', label: '2. STG মাসের বাজার' },
                      { id: 'stg_wholesale', label: '3. STG Wholesale' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSelectedBannerProjectFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
                        selectedBannerProjectFilter === tab.id
                          ? 'bg-[#c42100] text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className={`grid grid-cols-1 ${
                  selectedBannerProjectFilter === 'all' ? 'lg:grid-cols-3' : 'max-w-2xl'
                } gap-5`}
              >
                {STG_PROJECT_LIST.filter(
                  (proj) =>
                    selectedBannerProjectFilter === 'all' ||
                    proj.projectId === selectedBannerProjectFilter
                ).map((proj, index) => renderProjectBannerEditorCard(proj.projectId, index + 1))}
              </div>
            </div>
          )}

          {/* ================================================================
              9. SALES REPORTS (SEPARATE PER PROJECT ACCOUNTING)
             ================================================================ */}
          {activeSection === 'sales_reports' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  তিনটি প্রজেক্টের পৃথক বিক্রয় ও হিসাব রিপোর্ট (Sales Reports)
                </h3>
                <p className="text-xs text-slate-500">
                  প্রতিটি প্রজেক্টের অর্ডার, ছাড়, ৫% বোনাস পণ্যমূল্য ও প্রদেয় বিক্রয় হিসাব আলাদাভাবে নিচে দেওয়া হলো
                </p>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                      <th className="py-3 px-3">প্রজেক্টের নাম</th>
                      <th className="py-3 px-3">মূল্যনীতি ও সর্বনিম্ন অর্ডার</th>
                      <th className="py-3 px-3">মোট অর্ডার</th>
                      <th className="py-3 px-3">Main Price মোট</th>
                      <th className="py-3 px-3">ডিসকাউন্ট ছাড় (১০% / ১৪%)</th>
                      <th className="py-3 px-3">Wholesale +৫% বোনাস পণ্য</th>
                      <th className="py-3 px-3">মোট সরবরাহকৃত পণ্যমূল্য</th>
                      <th className="py-3 px-3">Final Payable বিক্রয়</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {STG_PROJECT_LIST.map((proj) => {
                      const st = projectStats[proj.projectId];
                      return (
                        <tr key={proj.projectId} className="hover:bg-slate-50">
                          <td className="py-3.5 px-3 font-extrabold text-slate-900">
                            {proj.nameBn}
                          </td>
                          <td className="py-3.5 px-3 text-xs text-slate-600">
                            সর্বনিম্ন ৳{formatStgAmount(proj.minimumOrderBdt)} •{' '}
                            {proj.projectId === 'stg_wholesale'
                              ? '+৫% বোনাস পণ্য'
                              : `${proj.discountRatePercent}% ছাড়`}
                          </td>
                          <td className="py-3.5 px-3 font-bold tabular-nums">
                            {st.totalOrders}টি (ডেলিভারড: {st.deliveredOrdersCount})
                          </td>
                          <td className="py-3.5 px-3 font-bold tabular-nums">
                            ৳{formatStgAmount(st.totalMainPriceBdt)}
                          </td>
                          <td className="py-3.5 px-3 font-bold text-emerald-700 tabular-nums">
                            {proj.projectId === 'stg_wholesale'
                              ? '—'
                              : `−৳${formatStgAmount(st.totalDiscountBdt)}`}
                          </td>
                          <td className="py-3.5 px-3 font-bold text-amber-800 tabular-nums">
                            {proj.projectId === 'stg_wholesale'
                              ? `+৳${formatStgAmount(st.totalBonusProductBdt)} (পণ্যমূল্য)`
                              : '—'}
                          </td>
                          <td className="py-3.5 px-3 font-extrabold text-blue-900 tabular-nums">
                            ৳{formatStgAmount(st.totalReceivableProductBdt)}
                          </td>
                          <td className="py-3.5 px-3 font-extrabold text-[#c42100] tabular-nums">
                            ৳{formatStgAmount(st.totalPayableSalesBdt)}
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
      </div>

      {/* ====================================================================
          MODAL 1: ADD / EDIT SHARED PRODUCT (GALLERY UPLOAD + FLEXIBLE DISCOUNTS + WHOLESALE 4-TIER PRICES)
         ==================================================================== */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full overflow-hidden shadow-2xl my-8">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-base font-extrabold">
                {productForm.productId
                  ? 'STG পণ্য সম্পাদনা করুন (Edit Product)'
                  : 'নতুন STG পণ্য যুক্ত করুন (Add Product)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="p-1 rounded-lg bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveProductSubmit}
              className="p-5 space-y-5 max-h-[84vh] overflow-y-auto"
            >
              {/* Basic Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Product Name (পণ্যের নাম) *
                  </label>
                  <input
                    type="text"
                    required
                    value={productForm.name}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder="যেমন: এসটিজি হলুদ গুড়া"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Category (ক্যাটাগরি) *
                  </label>
                  <select
                    value={productForm.categoryId}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, categoryId: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Main Price (৳) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={productForm.mainPriceBdt}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setProductForm((p) => ({
                        ...p,
                        mainPriceBdt: val,
                        retailPriceBdt:
                          !p.productId || p.retailPriceBdt === p.mainPriceBdt
                            ? val
                            : p.retailPriceBdt,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-extrabold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Weight / Quantity (ওজন/পরিমাণ) *
                  </label>
                  <input
                    type="text"
                    required
                    value={productForm.weightOrQuantity}
                    onChange={(e) =>
                      setProductForm((p) => ({
                        ...p,
                        weightOrQuantity: e.target.value,
                      }))
                    }
                    placeholder="যেমন: 1 কেজি বা 18 গ্রাম"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Stock (মজুদ সংখ্যা) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={productForm.stockQuantity}
                    onChange={(e) =>
                      setProductForm((p) => ({
                        ...p,
                        stockQuantity: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              {/* Multi-Image Product Gallery Upload Section (NO URL-only, NO Base64) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/75 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-[#c42100]" />
                      <span>পণ্যের ছবি গ্যালারি (একাধিক ছবি আপলোড করুন — সর্বোচ্চ ১০টি) *</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      গ্যালারি থেকে JPG, PNG বা WEBP ছবি নির্বাচন করুন। প্রথম ছবিটি প্রধান ছবি (Primary) হিসেবে দেখাবে।
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>গ্যালারি থেকে ছবি যুক্ত করুন</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        handleUploadProductGalleryFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                {isUploadingProductImages && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-bold text-slate-700">
                      <span>গ্যালারি থেকে ছবি আপলোড হচ্ছে...</span>
                      <span>{productImageUploadProgress}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full bg-[#c42100] transition-all duration-200"
                        style={{ width: `${productImageUploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {productImageUploadError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{productImageUploadError}</span>
                  </div>
                )}

                {productForm.images.length === 0 ? (
                  <div className="py-8 text-center rounded-xl border-2 border-dashed border-slate-300 bg-white text-xs text-slate-500 font-semibold">
                    এখনো কোনো ছবি আপলোড করা হয়নি। উপরের &ldquo;গ্যালারি থেকে ছবি যুক্ত করুন&rdquo; বাটনে ক্লিক করে ১ বা একাধিক ছবি নিন।
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {productForm.images.map((imgUrl, idx) => (
                      <div
                        key={`${imgUrl}-${idx}`}
                        className={`rounded-xl border bg-white overflow-hidden flex flex-col ${
                          idx === 0 ? 'border-[#c42100] ring-2 ring-[#c42100]/15' : 'border-slate-200'
                        }`}
                      >
                        <div className="relative h-24 bg-slate-100">
                          <StgProductImage
                            src={imgUrl}
                            alt={`Product ${idx + 1}`}
                            containerClassName="w-full h-full"
                            className="w-full h-full object-cover"
                            fallbackLabelBn="লোড ব্যর্থ — পরিবর্তন করুন"
                          />
                          {idx === 0 && (
                            <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-[#c42100] text-white text-[10px] font-extrabold">
                              Primary
                            </span>
                          )}
                        </div>
                        <div className="p-1.5 flex items-center justify-between gap-1 bg-slate-50 border-t border-slate-100">
                          {idx !== 0 ? (
                            <button
                              type="button"
                              onClick={() => handleSetPrimaryProductImage(idx)}
                              className="px-1.5 py-1 rounded bg-white border border-slate-200 hover:bg-orange-50 text-[10px] font-bold text-slate-700 inline-flex items-center gap-0.5 cursor-pointer"
                              title="প্রধান ছবি বানান"
                            >
                              <Star className="w-3 h-3 text-amber-500" />
                              <span>প্রধান</span>
                            </button>
                          ) : (
                            <span className="text-[10px] font-extrabold text-[#c42100] px-1">
                              মূল ছবি
                            </span>
                          )}
                          <div className="flex items-center gap-1">
                            <label
                              className="p-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="ছবি পরিবর্তন করুন"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                onChange={(e) => {
                                  handleReplaceSingleProductImage(idx, e.target.files);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveProductImage(idx)}
                              className="p-1 rounded bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 cursor-pointer"
                              title="মুছে ফেলুন"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Project-Specific Flexible Discounts & Wholesale 4-Price Setup */}
              <div className="p-4 rounded-xl bg-orange-50/75 border border-orange-200 space-y-4">
                <div className="text-xs font-extrabold text-slate-900">
                  প্রজেক্টভিত্তিক নমনীয় ডিসকাউন্ট ও হোলসেল ৪-স্তরের মূল্য নির্ধারণ
                </div>

                {/* Regular & Monthly Flexible Discounts */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-slate-900">
                        ১. STG Regular Discount (%)
                      </label>
                      <span className="text-[11px] font-bold text-[#c42100] tabular-nums">
                        Final: ৳{formatStgAmount(formPricingPreview.regular.finalPayablePriceBdt)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      step="0.5"
                      value={productForm.regularDiscountPercent}
                      onChange={(e) =>
                        setProductForm((p) => ({
                          ...p,
                          regularDiscountPercent: Math.max(
                            0,
                            Math.min(99, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-extrabold tabular-nums"
                    />
                    <div className="text-[11px] text-emerald-700">
                      {formPricingPreview.regular.discountRatePercent > 0
                        ? `সাশ্রয়: ৳${formatStgAmount(formPricingPreview.regular.discountAmountBdt)} (${formPricingPreview.regular.discountRatePercent}% ছাড়)`
                        : '০% সেট করায় কোনো ডিসকাউন্ট ব্যাজ দেখাবে না (মূল দাম প্রযোজ্য)'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold text-purple-900">
                        ২. STG মাসের বাজার Discount (%)
                      </label>
                      <span className="text-[11px] font-bold text-purple-800 tabular-nums">
                        Final: ৳{formatStgAmount(formPricingPreview.monthly.finalPayablePriceBdt)}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      step="0.5"
                      value={productForm.monthlyDiscountPercent}
                      onChange={(e) =>
                        setProductForm((p) => ({
                          ...p,
                          monthlyDiscountPercent: Math.max(
                            0,
                            Math.min(99, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm font-extrabold tabular-nums"
                    />
                    <div className="text-[11px] text-emerald-700">
                      {formPricingPreview.monthly.discountRatePercent > 0
                        ? `সাশ্রয়: ৳${formatStgAmount(formPricingPreview.monthly.discountAmountBdt)} (${formPricingPreview.monthly.discountRatePercent}% ছাড়)`
                        : '০% সেট করায় কোনো ডিসকাউন্ট ব্যাজ দেখাবে না (মূল দাম প্রযোজ্য)'}
                    </div>
                  </div>
                </div>

                {/* Wholesale 4-Price Structure */}
                <div className="p-3.5 rounded-xl bg-white border border-amber-300 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-amber-950">
                      ৩. STG Wholesale ৪-স্তরের মূল্য (খুচরা • দোকানদার • ৫% অতিরিক্ত পণ্য • হোলসেল রেট)
                    </span>
                    <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                      ৫% অতিরিক্ত পণ্যমূল্য: +৳
                      {formatStgAmount(formPricingPreview.wholesale.wholesaleBonusProductValueBdt)}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        খুচরা মূল্য (৳)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={productForm.retailPriceBdt}
                        onChange={(e) =>
                          setProductForm((p) => ({
                            ...p,
                            retailPriceBdt: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        দোকানদার মূল্য (৳)
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={productForm.shopkeeperPriceBdt}
                        onChange={(e) =>
                          setProductForm((p) => ({
                            ...p,
                            shopkeeperPriceBdt: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-amber-900 mb-1">
                        হোলসেল রেট (চেকআউট দাম) *
                      </label>
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        value={productForm.wholesaleRateBdt}
                        onChange={(e) =>
                          setProductForm((p) => ({
                            ...p,
                            wholesaleRateBdt: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-400 bg-amber-50/40 text-xs font-extrabold tabular-nums text-[#c42100]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        কমিশন (অতিরিক্ত পণ্য)
                      </label>
                      <div className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-extrabold text-emerald-700">
                        ৫% (+৳{formatStgAmount(formPricingPreview.wholesale.wholesaleBonusProductValueBdt)})
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Description (পণ্যের বিবরণ)
                </label>
                <textarea
                  rows={2}
                  value={productForm.description}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, description: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              {/* Per-project visibility checkboxes */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  কোন কোন STG প্রজেক্টে পণ্যটি দেখাবে?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'stg_regular', label: 'STG Regular' },
                      { id: 'stg_monthly_bazar', label: 'STG মাসের বাজার' },
                      { id: 'stg_wholesale', label: 'STG Wholesale' },
                    ] as const
                  ).map((proj) => (
                    <label
                      key={proj.id}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-bold cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={productForm.enabledProjects[proj.id]}
                        onChange={(e) =>
                          setProductForm((p) => ({
                            ...p,
                            enabledProjects: {
                              ...p.enabledProjects,
                              [proj.id]: e.target.checked,
                            },
                          }))
                        }
                      />
                      <span>{proj.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isBusy || isUploadingProductImages}
                  className="px-5 py-2 rounded-lg bg-[#c42100] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                >
                  {isBusy ? 'সংরক্ষণ হচ্ছে...' : 'পণ্য সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: ADD / EDIT CATEGORY
         ==================================================================== */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-base font-extrabold">
                {categoryForm.categoryId ? 'ক্যাটাগরি Edit করুন' : 'নতুন ক্যাটাগরি তৈরি করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="p-1 rounded-lg bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategorySubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Category Name (যেমন: Foods) *
                  </label>
                  <input
                    type="text"
                    required
                    value={categoryForm.name}
                    onChange={(e) =>
                      setCategoryForm((p) => ({ ...p, name: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    প্রদর্শনের ক্রম (Order)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={categoryForm.displayOrder}
                    onChange={(e) =>
                      setCategoryForm((p) => ({
                        ...p,
                        displayOrder: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Category Icon / Image URL *
                </label>
                <input
                  type="url"
                  required
                  value={categoryForm.imageUrl}
                  onChange={(e) =>
                    setCategoryForm((p) => ({ ...p, imageUrl: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  কোন কোন প্রজেক্টে এই ক্যাটাগরি সক্রিয় থাকবে?
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'stg_regular', label: 'Regular' },
                      { id: 'stg_monthly_bazar', label: 'মাসের বাজার' },
                      { id: 'stg_wholesale', label: 'Wholesale' },
                    ] as const
                  ).map((proj) => (
                    <label
                      key={proj.id}
                      className="flex items-center gap-2 p-2 rounded-lg border border-slate-300 text-xs font-bold cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={categoryForm.enabledProjects[proj.id]}
                        onChange={(e) =>
                          setCategoryForm((p) => ({
                            ...p,
                            enabledProjects: {
                              ...p.enabledProjects,
                              [proj.id]: e.target.checked,
                            },
                          }))
                        }
                      />
                      <span>{proj.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="px-5 py-2 rounded-lg bg-[#c42100] text-white text-xs font-extrabold cursor-pointer"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ================================================================
          MODAL: ADMIN PRODUCT PREVIEW (MAIN & GALLERY IMAGES + 3-PROJECT PRICING)
         ================================================================ */}
      {previewProduct && (() => {
        const previewImgs = resolveStgProductImages(previewProduct);
        const safePreviewIdx =
          previewProductImgIdx >= 0 && previewProductImgIdx < previewImgs.length
            ? previewProductImgIdx
            : 0;
        const activePreviewImg = previewImgs[safePreviewIdx] || previewProduct.mainImage;
        const regPricing = calculateStgProductPricing(previewProduct, 'stg_regular');
        const monPricing = calculateStgProductPricing(previewProduct, 'stg_monthly_bazar');
        const whlPricing = calculateStgProductPricing(previewProduct, 'stg_wholesale');

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/65 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                    পণ্য প্রিভিউ — {previewProduct.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {previewProduct.categoryName} • {previewProduct.weightOrQuantity} • স্টক: {previewProduct.stockQuantity}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewProduct(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="relative h-60 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                  <StgProductImage
                    src={activePreviewImg}
                    fallbackSrcs={previewImgs}
                    alt={previewProduct.name}
                    containerClassName="w-full h-full"
                    className="w-full h-full object-contain p-2"
                    fallbackLabelBn="ছবি লোড হয়নি — Edit থেকে পুনরায় আপলোড করুন"
                  />
                  {previewImgs.length > 0 && (
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-bold tabular-nums">
                      ছবি {toStgBanglaDigits(safePreviewIdx + 1)} / {toStgBanglaDigits(previewImgs.length)}
                    </span>
                  )}
                </div>

                {previewImgs.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {previewImgs.map((imgUrl, idx) => (
                      <button
                        key={`${imgUrl}-${idx}`}
                        type="button"
                        onClick={() => setPreviewProductImgIdx(idx)}
                        className={`w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer ${
                          idx === safePreviewIdx
                            ? 'border-[#c42100] ring-2 ring-[#c42100]/25'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <StgProductImage
                          src={imgUrl}
                          alt={`${previewProduct.name} ${idx + 1}`}
                          containerClassName="w-full h-full"
                          className="w-full h-full object-cover"
                          compactFallback
                        />
                      </button>
                    ))}
                  </div>
                )}

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                  <div className="font-bold text-slate-700">সংরক্ষিত Primary Image URL:</div>
                  <div className="font-mono text-slate-600 break-all">{activePreviewImg || 'নেই'}</div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200">
                    <div className="text-[10px] font-bold text-slate-600">STG Regular</div>
                    <div className="font-extrabold text-[#c42100] tabular-nums">
                      ৳{formatStgAmount(regPricing.finalPayablePriceBdt)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200">
                    <div className="text-[10px] font-bold text-slate-600">মাসের বাজার</div>
                    <div className="font-extrabold text-purple-800 tabular-nums">
                      ৳{formatStgAmount(monPricing.finalPayablePriceBdt)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <div className="text-[10px] font-bold text-slate-600">Wholesale</div>
                    <div className="font-extrabold text-amber-900 tabular-nums">
                      ৳{formatStgAmount(whlPricing.wholesaleRateBdt)}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      const target = previewProduct;
                      setPreviewProduct(null);
                      openEditProductModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#c42100] text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>সম্পাদনা করুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewProduct(null)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
