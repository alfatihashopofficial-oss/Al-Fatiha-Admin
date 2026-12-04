import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Signal,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { uploadAdminImageAsset } from '../../services/adminService';
import {
  DRIVE_OFFER_CATEGORIES,
  DRIVE_ORDER_STATUSES,
  DRIVE_ORDER_STATUS_LABELS_BN,
  DRIVE_SIM_TYPE_LABELS,
  type DriveManagementSummary,
  type DriveOfferCategory,
  type DriveOfferRecord,
  type DriveOfferSimType,
  type DriveOperatorRecord,
  type DriveOrderRecord,
  type DriveOrderStatus,
} from '../../types/driveOffer';
import {
  adminDeleteDriveOffer,
  adminDeleteDriveOperator,
  adminSaveDriveOffer,
  adminSaveDriveOperator,
  adminSeedDefaultDriveOperators,
  adminUpdateDriveOrderStatus,
  fetchAdminDriveOffersPage,
  fetchAdminDriveOperatorsCached,
  fetchAdminDriveOrdersPage,
  fetchAdminDriveSummaryCached,
  formatDrivePriceBdt,
} from '../../services/driveOfferService';
import { DriveOperatorLogo } from '../drive/DriveOperatorLogo';

const ADMIN_PAGE_SIZE = 15;

interface DriveManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback?: (type: 'success' | 'error', text: string) => void;
}

type DriveAdminSubTab = 'orders' | 'offers' | 'operators';

interface OperatorFormState {
  operatorId: string;
  name: string;
  nameBn: string;
  shortCode: string;
  slug: string;
  logoUrl: string;
  brandColor: string;
  isActive: boolean;
  sortOrder: string;
}

const INITIAL_OPERATOR_FORM: OperatorFormState = {
  operatorId: '',
  name: '',
  nameBn: '',
  shortCode: '',
  slug: '',
  logoUrl: '',
  brandColor: '#EA580C',
  isActive: true,
  sortOrder: '1',
};

interface OfferFormState {
  offerId: string;
  operatorId: string;
  category: DriveOfferCategory;
  offerName: string;
  internetAmount: string;
  minuteAmount: string;
  smsAmount: string;
  validity: string;
  cashbackText: string;
  packageCode: string;
  sellingPriceBdt: string;
  simType: DriveOfferSimType;
  description: string;
  isActive: boolean;
  sortOrder: string;
  isDuplicateMode?: boolean;
}

const INITIAL_OFFER_FORM: OfferFormState = {
  offerId: '',
  operatorId: 'robi',
  category: 'bundle',
  offerName: '',
  internetAmount: '',
  minuteAmount: '',
  smsAmount: '',
  validity: '',
  cashbackText: '',
  packageCode: '',
  sellingPriceBdt: '',
  simType: 'prepaid',
  description: '',
  isActive: true,
  sortOrder: '1',
};

const ORDER_STATUS_BADGE_CLASSES: Record<DriveOrderStatus, string> = {
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Processing: 'bg-sky-50 text-sky-800 border-sky-200',
  Completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Failed: 'bg-rose-50 text-rose-800 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-700 border-slate-300',
};

function formatDateTimeShort(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DriveManagementTab: React.FC<DriveManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const [subTab, setSubTab] = useState<DriveAdminSubTab>('orders');
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // KPI Summary (Firestore count() aggregation — cached 60s)
  const [summaryData, setSummaryData] = useState<DriveManagementSummary | null>(
    null
  );
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Operators state (small collection, cached 3m)
  const [operators, setOperators] = useState<DriveOperatorRecord[]>([]);
  const [operatorsLoading, setOperatorsLoading] = useState(true);
  const [operatorsError, setOperatorsError] = useState<string | null>(null);
  const [seedingOperators, setSeedingOperators] = useState(false);

  // Offers state (lazy-loaded on 'offers' sub-tab, cursor-paginated 15/page)
  const [offers, setOffers] = useState<DriveOfferRecord[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offersError, setOffersError] = useState<string | null>(null);
  const [offersCursorStack, setOffersCursorStack] = useState<Array<string | null>>([
    null,
  ]);
  const [offersPageIndex, setOffersPageIndex] = useState(0);
  const [offersNextCursor, setOffersNextCursor] = useState<string | null>(null);
  const [offersHasMore, setOffersHasMore] = useState(false);
  const [offerSearch, setOfferSearch] = useState('');
  const [debouncedOfferSearch, setDebouncedOfferSearch] = useState('');
  const [offerOperatorFilter, setOfferOperatorFilter] = useState('all');
  const [offerCategoryFilter, setOfferCategoryFilter] = useState<
    'all' | DriveOfferCategory
  >('all');
  const [offerStatusFilter, setOfferStatusFilter] = useState<
    'all' | 'active' | 'inactive'
  >('all');

  // Orders state (cursor-paginated 15/page)
  const [orders, setOrders] = useState<DriveOrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ordersCursorStack, setOrdersCursorStack] = useState<Array<string | null>>([
    null,
  ]);
  const [ordersPageIndex, setOrdersPageIndex] = useState(0);
  const [ordersNextCursor, setOrdersNextCursor] = useState<string | null>(null);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [debouncedOrderSearch, setDebouncedOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | DriveOrderStatus
  >('all');
  const [orderOperatorFilter, setOrderOperatorFilter] = useState('all');
  const [orderSortDir, setOrderSortDir] = useState<'newest' | 'oldest'>('newest');

  // 300ms Debounce for Search Inputs (prevents wasteful recalculation / future search storms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOrderSearch(orderSearch);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [orderSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOfferSearch(offerSearch);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [offerSearch]);

  // Operator Modal
  const [isOpModalOpen, setIsOpModalOpen] = useState(false);
  const [opForm, setOpForm] = useState<OperatorFormState>(INITIAL_OPERATOR_FORM);
  const [uploadingOpLogo, setUploadingOpLogo] = useState(false);
  const [savingOp, setSavingOp] = useState(false);
  const [opFormError, setOpFormError] = useState<string | null>(null);
  const [deleteTargetOp, setDeleteTargetOp] =
    useState<DriveOperatorRecord | null>(null);
  const [deletingOp, setDeletingOp] = useState(false);

  // Offer Modal
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [offerForm, setOfferForm] = useState<OfferFormState>(INITIAL_OFFER_FORM);
  const [savingOffer, setSavingOffer] = useState(false);
  const [offerFormError, setOfferFormError] = useState<string | null>(null);
  const [deleteTargetOffer, setDeleteTargetOffer] =
    useState<DriveOfferRecord | null>(null);
  const [deletingOffer, setDeletingOffer] = useState(false);

  // Order Details & Status Modal
  const [selectedOrder, setSelectedOrder] = useState<DriveOrderRecord | null>(
    null
  );
  const [editOrderStatus, setEditOrderStatus] =
    useState<DriveOrderStatus>('Pending');
  const [editAdminNote, setEditAdminNote] = useState('');
  const [updatingOrder, setUpdatingOrder] = useState(false);

  const notify = useCallback(
    (type: 'success' | 'error', message: string) => {
      onFeedback?.(type, message);
    },
    [onFeedback]
  );

  const loadSummary = useCallback(async (forceRefresh = false) => {
    if (!isAuthorizedAdmin) return;
    setSummaryLoading(true);
    try {
      const next = await fetchAdminDriveSummaryCached({ forceRefresh });
      if (!isMountedRef.current) return;
      setSummaryData(next);
    } catch {
      // Keep last known authoritative summary; errors surface in active sub-tab
    } finally {
      if (isMountedRef.current) setSummaryLoading(false);
    }
  }, [isAuthorizedAdmin]);

  const loadOperators = useCallback(async (forceRefresh = false) => {
    if (!isAuthorizedAdmin) return;
    setOperatorsLoading(true);
    try {
      const list = await fetchAdminDriveOperatorsCached({ forceRefresh });
      if (!isMountedRef.current) return;
      setOperators(list);
      setOperatorsError(null);
    } catch (err) {
      if (!isMountedRef.current) return;
      setOperatorsError(
        err instanceof Error ? err.message : 'অপারেটর তালিকা লোড করা যায়নি।'
      );
    } finally {
      if (isMountedRef.current) setOperatorsLoading(false);
    }
  }, [isAuthorizedAdmin]);

  const loadOrdersPage = useCallback(
    async (cursor: string | null, forceRefresh = false) => {
      if (!isAuthorizedAdmin) return;
      setOrdersLoading(true);
      try {
        const page = await fetchAdminDriveOrdersPage({
          pageSize: ADMIN_PAGE_SIZE,
          cursor,
          status: orderStatusFilter,
          operatorId: orderOperatorFilter,
          sortDir: orderSortDir,
          forceRefresh,
        });
        if (!isMountedRef.current) return;
        setOrders(page.items);
        setOrdersHasMore(page.hasMore);
        setOrdersNextCursor(page.nextCursor);
        setOrdersError(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        setOrdersError(
          err instanceof Error ? err.message : 'অর্ডার তালিকা লোড করা যায়নি।'
        );
      } finally {
        if (isMountedRef.current) setOrdersLoading(false);
      }
    },
    [isAuthorizedAdmin, orderStatusFilter, orderOperatorFilter, orderSortDir]
  );

  const loadOffersPage = useCallback(
    async (cursor: string | null, forceRefresh = false) => {
      if (!isAuthorizedAdmin) return;
      setOffersLoading(true);
      try {
        const page = await fetchAdminDriveOffersPage({
          pageSize: ADMIN_PAGE_SIZE,
          cursor,
          operatorId: offerOperatorFilter,
          category: offerCategoryFilter,
          status: offerStatusFilter,
          forceRefresh,
        });
        if (!isMountedRef.current) return;
        setOffers(page.items);
        setOffersHasMore(page.hasMore);
        setOffersNextCursor(page.nextCursor);
        setOffersError(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        setOffersError(
          err instanceof Error ? err.message : 'অফার তালিকা লোড করা যায়নি।'
        );
      } finally {
        if (isMountedRef.current) setOffersLoading(false);
      }
    },
    [isAuthorizedAdmin, offerOperatorFilter, offerCategoryFilter, offerStatusFilter]
  );

  // Initial mount: load lightweight aggregation KPIs + small operators list ONLY (no permanent listeners!)
  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    void Promise.allSettled([loadSummary(false), loadOperators(false)]);
  }, [isAuthorizedAdmin, loadSummary, loadOperators]);

  // Reset Orders pagination when filters/sort change
  useEffect(() => {
    setOrdersCursorStack([null]);
    setOrdersPageIndex(0);
    setOrdersNextCursor(null);
  }, [orderStatusFilter, orderOperatorFilter, orderSortDir]);

  // Lazy-load Orders page ONLY when 'orders' sub-tab is active
  const currentOrdersCursor = ordersCursorStack[ordersPageIndex] ?? null;
  useEffect(() => {
    if (!isAuthorizedAdmin || subTab !== 'orders') return;
    void loadOrdersPage(currentOrdersCursor, false);
  }, [isAuthorizedAdmin, subTab, currentOrdersCursor, loadOrdersPage]);

  // Reset Offers pagination when filters change
  useEffect(() => {
    setOffersCursorStack([null]);
    setOffersPageIndex(0);
    setOffersNextCursor(null);
  }, [offerOperatorFilter, offerCategoryFilter, offerStatusFilter]);

  // Lazy-load Offers page ONLY when 'offers' sub-tab is active
  const currentOffersCursor = offersCursorStack[offersPageIndex] ?? null;
  useEffect(() => {
    if (!isAuthorizedAdmin || subTab !== 'offers') return;
    void loadOffersPage(currentOffersCursor, false);
  }, [isAuthorizedAdmin, subTab, currentOffersCursor, loadOffersPage]);

  const handleManualRefresh = useCallback(async () => {
    if (refreshing || !isAuthorizedAdmin) return;
    setRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [loadSummary(true)];
      if (subTab === 'orders') {
        tasks.push(loadOrdersPage(currentOrdersCursor, true));
      } else if (subTab === 'offers') {
        tasks.push(loadOffersPage(currentOffersCursor, true));
      } else {
        tasks.push(loadOperators(true));
      }
      await Promise.allSettled(tasks);
    } finally {
      if (isMountedRef.current) setRefreshing(false);
    }
  }, [
    refreshing,
    isAuthorizedAdmin,
    subTab,
    loadSummary,
    loadOrdersPage,
    currentOrdersCursor,
    loadOffersPage,
    currentOffersCursor,
    loadOperators,
  ]);

  const handleNextOrdersPage = () => {
    if (!ordersHasMore || !ordersNextCursor || ordersLoading) return;
    const nextIndex = ordersPageIndex + 1;
    setOrdersCursorStack((prev) => {
      const next = prev.slice(0, nextIndex);
      next.push(ordersNextCursor);
      return next;
    });
    setOrdersPageIndex(nextIndex);
  };

  const handlePrevOrdersPage = () => {
    if (ordersPageIndex <= 0 || ordersLoading) return;
    setOrdersPageIndex((prev) => Math.max(0, prev - 1));
  };

  const handleNextOffersPage = () => {
    if (!offersHasMore || !offersNextCursor || offersLoading) return;
    const nextIndex = offersPageIndex + 1;
    setOffersCursorStack((prev) => {
      const next = prev.slice(0, nextIndex);
      next.push(offersNextCursor);
      return next;
    });
    setOffersPageIndex(nextIndex);
  };

  const handlePrevOffersPage = () => {
    if (offersPageIndex <= 0 || offersLoading) return;
    setOffersPageIndex((prev) => Math.max(0, prev - 1));
  };

  const operatorMap = useMemo(() => {
    const map = new Map<string, DriveOperatorRecord>();
    operators.forEach((op) => map.set(op.operatorId, op));
    return map;
  }, [operators]);

  // Filtered Offers (client search within current paginated slice, debounced 300ms)
  const filteredOffers = useMemo(() => {
    const q = debouncedOfferSearch.trim().toLowerCase();
    if (!q) return offers;
    return offers.filter((offer) => {
      const text = [
        offer.offerName,
        offer.packageCode,
        offer.internetAmount,
        offer.minuteAmount,
        offer.operatorNameSnapshot,
      ]
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [offers, debouncedOfferSearch]);

  // Filtered Orders (client search within current paginated slice, debounced 300ms)
  const filteredOrders = useMemo(() => {
    const q = debouncedOrderSearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((order) => {
      const text = [
        order.orderId,
        order.customerMobile,
        order.ownerUid,
        order.ownerName,
        order.ownerEmail,
        order.offerNameSnapshot,
        order.packageCodeSnapshot,
        order.operatorNameSnapshot,
      ]
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [orders, debouncedOrderSearch]);

  // Operator handlers
  const handleSeedDefaultOperators = async () => {
    if (seedingOperators) return;
    setSeedingOperators(true);
    try {
      const res = await adminSeedDefaultDriveOperators();
      if (res.ok) {
        setOperators(res.operators);
        notify('success', res.messageBn);
      } else {
        notify('error', res.messageBn);
      }
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'ডিফল্ট অপারেটর সিড করা যায়নি।'
      );
    } finally {
      setSeedingOperators(false);
    }
  };

  const openCreateOperatorModal = () => {
    setOpForm({
      ...INITIAL_OPERATOR_FORM,
      sortOrder: String(operators.length + 1),
    });
    setOpFormError(null);
    setIsOpModalOpen(true);
  };

  const openEditOperatorModal = (op: DriveOperatorRecord) => {
    setOpForm({
      operatorId: op.operatorId,
      name: op.name,
      nameBn: op.nameBn,
      shortCode: op.shortCode,
      slug: op.slug,
      logoUrl: op.logoUrl,
      brandColor: op.brandColor,
      isActive: op.isActive,
      sortOrder: String(op.sortOrder),
    });
    setOpFormError(null);
    setIsOpModalOpen(true);
  };

  const handleUploadOperatorLogo = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingOpLogo(true);
    setOpFormError(null);
    try {
      const uploadedUrl = await uploadAdminImageAsset({
        file,
        folder: 'site_branding',
        targetId: opForm.operatorId || opForm.slug || 'drive-operator',
      });
      setOpForm((prev) => ({ ...prev, logoUrl: uploadedUrl }));
      notify('success', 'অপারেটর লোগো সফলভাবে আপলোড হয়েছে।');
    } catch (err) {
      setOpFormError(
        err instanceof Error ? err.message : 'লোগো আপলোড করা যায়নি।'
      );
    } finally {
      setUploadingOpLogo(false);
      e.target.value = '';
    }
  };

  const handleSaveOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingOp) return;
    setSavingOp(true);
    setOpFormError(null);

    try {
      const res = await adminSaveDriveOperator({
        operatorId: opForm.operatorId || undefined,
        name: opForm.name.trim(),
        nameBn: opForm.nameBn.trim() || opForm.name.trim(),
        shortCode: opForm.shortCode.trim() || opForm.name.slice(0, 4),
        slug: opForm.slug.trim() || undefined,
        logoUrl: opForm.logoUrl.trim(),
        brandColor: opForm.brandColor,
        isActive: opForm.isActive,
        sortOrder: Number(opForm.sortOrder) || 0,
      });
      if (!res.ok || !res.operator) {
        setOpFormError(res.messageBn || 'অপারেটর সংরক্ষণ করা যায়নি।');
        return;
      }
      const savedOp = res.operator;
      setOperators((prev) => {
        const exists = prev.some((o) => o.operatorId === savedOp.operatorId);
        return exists
          ? prev.map((o) =>
              o.operatorId === savedOp.operatorId ? savedOp : o
            )
          : [...prev, savedOp];
      });
      setIsOpModalOpen(false);
      notify('success', res.messageBn || 'অপারেটর সংরক্ষিত হয়েছে।');
    } catch (err) {
      setOpFormError(
        err instanceof Error ? err.message : 'অপারেটর সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setSavingOp(false);
    }
  };

  const handleToggleOperatorStatus = async (op: DriveOperatorRecord) => {
    const res = await adminSaveDriveOperator({
      operatorId: op.operatorId,
      name: op.name,
      nameBn: op.nameBn,
      shortCode: op.shortCode,
      slug: op.slug,
      logoUrl: op.logoUrl,
      brandColor: op.brandColor,
      isActive: !op.isActive,
      sortOrder: op.sortOrder,
    });
    if (res.ok && res.operator) {
      const updatedOp = res.operator;
      setOperators((prev) =>
        prev.map((item) =>
          item.operatorId === updatedOp.operatorId ? updatedOp : item
        )
      );
      notify(
        'success',
        `${updatedOp.name} এখন ${updatedOp.isActive ? 'Active' : 'Inactive'} করা হয়েছে।`
      );
    } else {
      notify('error', res.messageBn || 'অপারেটর স্ট্যাটাস পরিবর্তন হয়নি।');
    }
  };

  const handleConfirmDeleteOperator = async () => {
    if (!deleteTargetOp || deletingOp) return;
    setDeletingOp(true);
    try {
      const res = await adminDeleteDriveOperator(deleteTargetOp.operatorId);
      if (res.ok) {
        setOperators((prev) =>
          prev.filter((o) => o.operatorId !== deleteTargetOp.operatorId)
        );
        setDeleteTargetOp(null);
        notify('success', res.messageBn);
      } else {
        notify('error', res.messageBn);
      }
    } finally {
      setDeletingOp(false);
    }
  };

  // Offer handlers
  const openCreateOfferModal = () => {
    const defaultOp = operators[0]?.operatorId || 'robi';
    setOfferForm({
      ...INITIAL_OFFER_FORM,
      operatorId: defaultOp,
      sortOrder: String(offers.length + 1),
      isDuplicateMode: false,
    });
    setOfferFormError(null);
    setIsOfferModalOpen(true);
  };

  const openEditOfferModal = (offer: DriveOfferRecord) => {
    setOfferForm({
      offerId: offer.offerId,
      operatorId: offer.operatorId,
      category: offer.category,
      offerName: offer.offerName,
      internetAmount: offer.internetAmount,
      minuteAmount: offer.minuteAmount,
      smsAmount: offer.smsAmount,
      validity: offer.validity,
      cashbackText: offer.cashbackText,
      packageCode: offer.packageCode,
      sellingPriceBdt: String(offer.sellingPriceBdt),
      simType: offer.simType,
      description: offer.description,
      isActive: offer.isActive,
      sortOrder: String(offer.sortOrder),
      isDuplicateMode: false,
    });
    setOfferFormError(null);
    setIsOfferModalOpen(true);
  };

  const openDuplicateOfferModal = (offer: DriveOfferRecord) => {
    setOfferForm({
      offerId: '',
      operatorId: offer.operatorId,
      category: offer.category,
      offerName: `${offer.offerName} (Copy)`,
      internetAmount: offer.internetAmount,
      minuteAmount: offer.minuteAmount,
      smsAmount: offer.smsAmount,
      validity: offer.validity,
      cashbackText: offer.cashbackText,
      packageCode: offer.packageCode ? `${offer.packageCode}-COPY` : '',
      sellingPriceBdt: String(offer.sellingPriceBdt),
      simType: offer.simType,
      description: offer.description,
      isActive: offer.isActive,
      sortOrder: String(offers.length + 1),
      isDuplicateMode: true,
    });
    setOfferFormError(null);
    setIsOfferModalOpen(true);
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingOffer) return;
    setSavingOffer(true);
    setOfferFormError(null);

    try {
      const priceNum = Number(offerForm.sellingPriceBdt);
      if (!Number.isFinite(priceNum) || priceNum <= 0) {
        setOfferFormError('বিক্রয়মূল্য শূন্যের চেয়ে বড় সঠিক সংখ্যা হতে হবে।');
        setSavingOffer(false);
        return;
      }

      const res = await adminSaveDriveOffer({
        offerId: offerForm.offerId || undefined,
        operatorId: offerForm.operatorId,
        category: offerForm.category,
        offerName: offerForm.offerName.trim(),
        internetAmount: offerForm.internetAmount.trim(),
        minuteAmount: offerForm.minuteAmount.trim(),
        smsAmount: offerForm.smsAmount.trim(),
        validity: offerForm.validity.trim(),
        cashbackText: offerForm.cashbackText.trim(),
        packageCode: offerForm.packageCode.trim(),
        sellingPriceBdt: priceNum,
        simType: offerForm.simType,
        description: offerForm.description.trim(),
        isActive: offerForm.isActive,
        sortOrder: Number(offerForm.sortOrder) || 0,
      });

      if (!res.ok || !res.offer) {
        setOfferFormError(res.messageBn || 'অফার সংরক্ষণ করা যায়নি।');
        return;
      }

      const saved = res.offer;
      setOffers((prev) => {
        const exists = prev.some((o) => o.offerId === saved.offerId);
        return exists
          ? prev.map((o) => (o.offerId === saved.offerId ? saved : o))
          : [saved, ...prev];
      });
      setIsOfferModalOpen(false);
      void loadSummary(true);
      notify('success', res.messageBn || 'ড্রাইভ অফার সংরক্ষিত হয়েছে।');
    } catch (err) {
      setOfferFormError(
        err instanceof Error ? err.message : 'অফার সংরক্ষণ করা যায়নি।'
      );
    } finally {
      setSavingOffer(false);
    }
  };

  const handleToggleOfferActive = async (offer: DriveOfferRecord) => {
    const res = await adminSaveDriveOffer({
      offerId: offer.offerId,
      operatorId: offer.operatorId,
      category: offer.category,
      offerName: offer.offerName,
      internetAmount: offer.internetAmount,
      minuteAmount: offer.minuteAmount,
      smsAmount: offer.smsAmount,
      validity: offer.validity,
      cashbackText: offer.cashbackText,
      packageCode: offer.packageCode,
      sellingPriceBdt: offer.sellingPriceBdt,
      simType: offer.simType,
      description: offer.description,
      isActive: !offer.isActive,
      sortOrder: offer.sortOrder,
    });
    if (res.ok && res.offer) {
      const updated = res.offer;
      setOffers((prev) =>
        prev.map((o) => (o.offerId === updated.offerId ? updated : o))
      );
      void loadSummary(true);
      notify(
        'success',
        `"${updated.offerName}" এখন ${updated.isActive ? 'সক্রিয় (Active)' : 'নিষ্ক্রিয় (Inactive)'}`
      );
    } else {
      notify('error', res.messageBn || 'অফার স্ট্যাটাস আপডেট হয়নি।');
    }
  };

  const handleConfirmDeleteOffer = async () => {
    if (!deleteTargetOffer || deletingOffer) return;
    setDeletingOffer(true);
    try {
      const res = await adminDeleteDriveOffer(deleteTargetOffer.offerId);
      if (res.ok) {
        setOffers((prev) =>
          prev.filter((o) => o.offerId !== deleteTargetOffer.offerId)
        );
        setDeleteTargetOffer(null);
        void loadSummary(true);
        notify('success', res.messageBn);
      } else {
        notify('error', res.messageBn);
      }
    } finally {
      setDeletingOffer(false);
    }
  };

  // Order Status handlers
  const openOrderModal = (order: DriveOrderRecord) => {
    setSelectedOrder(order);
    setEditOrderStatus(order.status);
    setEditAdminNote(order.adminNote || '');
  };

  const handleSaveOrderStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || updatingOrder) return;
    setUpdatingOrder(true);
    try {
      const res = await adminUpdateDriveOrderStatus({
        orderId: selectedOrder.orderId,
        status: editOrderStatus,
        adminNote: editAdminNote,
      });
      if (!res.ok || !res.order) {
        notify('error', res.messageBn || 'স্ট্যাটাস আপডেট করা যায়নি।');
        return;
      }
      const updated = res.order;
      setOrders((prev) =>
        prev.map((o) => (o.orderId === updated.orderId ? updated : o))
      );
      setSelectedOrder(updated);
      void loadSummary(true);
      notify('success', res.messageBn || 'অর্ডার স্ট্যাটাস আপডেট হয়েছে।');
    } finally {
      setUpdatingOrder(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-orange-50 text-[#F05A28] border border-orange-200 flex items-center justify-center shrink-0">
            <Signal className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Drive Management (ড্রাইভ অফার ও অর্ডার নিয়ন্ত্রণ)
            </h2>
            <p className="text-xs text-slate-500">
              টেলিকম অপারেটর, ড্রাইভ প্যাকেজ অফার এবং ব্যবহারকারীদের ড্রাইভ অর্ডার রিয়েল-টাইমে পরিচালনা করুন।
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleManualRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-xs font-bold text-slate-700 self-start sm:self-auto"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
          />
          {refreshing ? 'আপডেট হচ্ছে...' : 'রিফ্রেশ করুন'}
        </button>
      </div>

      {/* A. Dashboard Summary KPI Cards (Firestore count() aggregation — zero full-collection scan) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-semibold text-slate-500">মোট অফার</p>
          <p className="text-xl font-extrabold text-slate-900 mt-0.5">
            {summaryData ? summaryData.totalOffers : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3">
          <p className="text-[11px] font-semibold text-emerald-700">সক্রিয় অফার</p>
          <p className="text-xl font-extrabold text-emerald-800 mt-0.5">
            {summaryData ? summaryData.activeOffers : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-semibold text-slate-600">নিষ্ক্রিয় অফার</p>
          <p className="text-xl font-extrabold text-slate-800 mt-0.5">
            {summaryData ? summaryData.inactiveOffers : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-[11px] font-semibold text-slate-500">মোট অর্ডার</p>
          <p className="text-xl font-extrabold text-slate-900 mt-0.5">
            {summaryData ? summaryData.totalOrders : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-3">
          <p className="text-[11px] font-semibold text-amber-800">পেন্ডিং অর্ডার</p>
          <p className="text-xl font-extrabold text-amber-900 mt-0.5">
            {summaryData ? summaryData.pendingOrders : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-sky-50/70 rounded-xl border border-sky-200 p-3">
          <p className="text-[11px] font-semibold text-sky-800">প্রসেসিং অর্ডার</p>
          <p className="text-xl font-extrabold text-sky-900 mt-0.5">
            {summaryData ? summaryData.processingOrders : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3">
          <p className="text-[11px] font-semibold text-emerald-700">সম্পন্ন অর্ডার</p>
          <p className="text-xl font-extrabold text-emerald-800 mt-0.5">
            {summaryData ? summaryData.completedOrders : summaryLoading ? '…' : '—'}
          </p>
        </div>
        <div className="bg-rose-50/70 rounded-xl border border-rose-200 p-3">
          <p className="text-[11px] font-semibold text-rose-700">ব্যর্থ / বাতিল</p>
          <p className="text-xl font-extrabold text-rose-800 mt-0.5">
            {summaryData
              ? summaryData.failedOrders + summaryData.cancelledOrders
              : summaryLoading
                ? '…'
                : '—'}
          </p>
        </div>
      </div>

      {/* Sub-Navigation Pills */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors ${
            subTab === 'orders'
              ? 'bg-[#F05A28] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          ড্রাইভ অর্ডার ({summaryData ? summaryData.totalOrders : orders.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('offers')}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors ${
            subTab === 'offers'
              ? 'bg-[#F05A28] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Tag className="w-4 h-4" />
          অফার ম্যানেজমেন্ট ({summaryData ? summaryData.totalOffers : offers.length})
        </button>

        <button
          type="button"
          onClick={() => setSubTab('operators')}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors ${
            subTab === 'operators'
              ? 'bg-[#F05A28] text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Signal className="w-4 h-4" />
          অপারেটর ম্যানেজমেন্ট ({operators.length})
        </button>
      </div>

      {/* SUB-TAB 1: DRIVE ORDERS MANAGEMENT */}
      {subTab === 'orders' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Order ID, মোবাইল, ইউজার, অফার বা কোড দিয়ে সার্চ করুন..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <select
                value={orderStatusFilter}
                onChange={(e) =>
                  setOrderStatusFilter(
                    e.target.value as 'all' | DriveOrderStatus
                  )
                }
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="all">সকল স্ট্যাটাস</option>
                {DRIVE_ORDER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {DRIVE_ORDER_STATUS_LABELS_BN[st]} ({st})
                  </option>
                ))}
              </select>

              <select
                value={orderOperatorFilter}
                onChange={(e) => setOrderOperatorFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="all">সকল অপারেটর</option>
                {operators.map((op) => (
                  <option key={op.operatorId} value={op.operatorId}>
                    {op.name}
                  </option>
                ))}
              </select>

              <select
                value={orderSortDir}
                onChange={(e) =>
                  setOrderSortDir(e.target.value as 'newest' | 'oldest')
                }
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="newest">নতুন অর্ডার আগে</option>
                <option value="oldest">পুরাতন অর্ডার আগে</option>
              </select>
            </div>
          </div>

          {ordersLoading && orders.length === 0 ? (
            <div className="py-12 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#F05A28] mx-auto" />
              <p className="text-xs text-slate-500 mt-2">অর্ডার লোড হচ্ছে...</p>
            </div>
          ) : ordersError && orders.length === 0 ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {ordersError}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              এই ফিল্টারে কোনো ড্রাইভ অর্ডার পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-bold">
                    <th className="py-2.5 px-2">অর্ডার ও তারিখ</th>
                    <th className="py-2.5 px-2">ইউজার</th>
                    <th className="py-2.5 px-2">কাস্টমার নম্বর ও অপারেটর</th>
                    <th className="py-2.5 px-2">অফার ও মূল্য</th>
                    <th className="py-2.5 px-2">স্ট্যাটাস</th>
                    <th className="py-2.5 px-2 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((order) => (
                    <tr
                      key={order.orderId}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3 px-2 align-top">
                        <p className="font-mono font-bold text-slate-800">
                          #{order.orderId}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatDateTimeShort(order.createdAt)}
                        </p>
                      </td>
                      <td className="py-3 px-2 align-top">
                        <p className="font-semibold text-slate-800">
                          {order.ownerName || 'রিসেলার'}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono truncate max-w-36">
                          {order.ownerEmail || order.ownerUid}
                        </p>
                      </td>
                      <td className="py-3 px-2 align-top">
                        <p className="font-bold text-slate-900 font-mono">
                          {order.customerMobile}
                        </p>
                        <p className="text-[11px] text-slate-600">
                          {order.operatorNameSnapshot} •{' '}
                          <span className="uppercase">{order.simType}</span>
                        </p>
                      </td>
                      <td className="py-3 px-2 align-top max-w-xs">
                        <p className="font-semibold text-slate-800 line-clamp-2">
                          {order.offerNameSnapshot}
                        </p>
                        <p className="text-[11px] font-bold text-[#EA580C]">
                          {formatDrivePriceBdt(order.orderAmountBdt)}{' '}
                          {order.packageCodeSnapshot && (
                            <span className="font-mono text-slate-500">
                              ({order.packageCodeSnapshot})
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="py-3 px-2 align-top">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                            ORDER_STATUS_BADGE_CLASSES[order.status]
                          }`}
                        >
                          {DRIVE_ORDER_STATUS_LABELS_BN[order.status]}
                        </span>
                      </td>
                      <td className="py-3 px-2 align-top text-right">
                        <button
                          type="button"
                          onClick={() => openOrderModal(order)}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px]"
                        >
                          বিস্তারিত ও আপডেট
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Orders Cursor Pagination Bar (15/page) */}
          {(ordersPageIndex > 0 || ordersHasMore || orders.length > 0) && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                পৃষ্ঠা {ordersPageIndex + 1} • এই পেজে {filteredOrders.length}টি অর্ডার
                {ordersLoading && orders.length > 0 ? ' (লোড হচ্ছে...)' : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevOrdersPage}
                  disabled={ordersPageIndex <= 0 || ordersLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  পূর্ববর্তী
                </button>
                <button
                  type="button"
                  onClick={handleNextOrdersPage}
                  disabled={!ordersHasMore || !ordersNextCursor || ordersLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
                >
                  পরবর্তী ({ADMIN_PAGE_SIZE}টি)
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: DRIVE OFFERS MANAGEMENT */}
      {subTab === 'offers' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          {operators.length === 0 && !operatorsLoading && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-xs text-amber-900">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  কোনো অপারেটর এখনো ডাটাবেসে যুক্ত নেই। অফার তৈরি করার আগে অনুগ্রহ করে ডিফল্ট অপারেটরগুলো সিড করুন বা অপারেটর যোগ করুন।
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSeedDefaultOperators()}
                disabled={seedingOperators}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
              >
                {seedingOperators
                  ? 'সিড হচ্ছে...'
                  : '৫টি ডিফল্ট অপারেটর যোগ করুন'}
              </button>
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2 flex-1">
              <div className="relative flex-1 min-w-48">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={offerSearch}
                  onChange={(e) => setOfferSearch(e.target.value)}
                  placeholder="অফারের নাম বা কোড সার্চ করুন..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <select
                value={offerOperatorFilter}
                onChange={(e) => setOfferOperatorFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="all">সকল অপারেটর</option>
                {operators.map((op) => (
                  <option key={op.operatorId} value={op.operatorId}>
                    {op.name}
                  </option>
                ))}
              </select>
              <select
                value={offerCategoryFilter}
                onChange={(e) =>
                  setOfferCategoryFilter(
                    e.target.value as 'all' | DriveOfferCategory
                  )
                }
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="all">সকল ক্যাটাগরি</option>
                {DRIVE_OFFER_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.labelBn} ({c.labelEn})
                  </option>
                ))}
              </select>
              <select
                value={offerStatusFilter}
                onChange={(e) =>
                  setOfferStatusFilter(
                    e.target.value as 'all' | 'active' | 'inactive'
                  )
                }
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="all">সকল অবস্থা</option>
                <option value="active">শুধু Active</option>
                <option value="inactive">শুধু Inactive</option>
              </select>
            </div>

            <button
              type="button"
              onClick={openCreateOfferModal}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white text-xs font-bold shrink-0"
            >
              <Plus className="w-4 h-4" />
              নতুন ড্রাইভ অফার যুক্ত করুন
            </button>
          </div>

          {offersLoading && offers.length === 0 ? (
            <div className="py-12 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#F05A28] mx-auto" />
              <p className="text-xs text-slate-500 mt-2">অফার লোড হচ্ছে...</p>
            </div>
          ) : offersError && offers.length === 0 ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {offersError}
            </div>
          ) : filteredOffers.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-2">
              <p>এখনো কোনো ড্রাইভ অফার পাওয়া যায়নি।</p>
              <button
                type="button"
                onClick={openCreateOfferModal}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-orange-50 text-[#EA580C] font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                প্রথম অফার যোগ করুন
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOffers.map((offer) => {
                const opMeta = operatorMap.get(offer.operatorId);
                return (
                  <div
                    key={offer.offerId}
                    className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      offer.isActive
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200 bg-slate-50/80 opacity-85'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <DriveOperatorLogo
                        operatorId={offer.operatorId}
                        name={opMeta?.name || offer.operatorNameSnapshot}
                        shortCode={opMeta?.shortCode}
                        logoUrl={opMeta?.logoUrl || offer.operatorLogoSnapshot}
                        size="md"
                        className="border border-slate-200"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-orange-50 text-[#EA580C]">
                            {opMeta?.name || offer.operatorNameSnapshot}
                          </span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 uppercase">
                            {offer.category}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                              offer.isActive
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {offer.isActive ? 'Active' : 'Inactive'}
                          </span>
                          {offer.packageCode && (
                            <span className="font-mono text-[11px] text-slate-500">
                              {offer.packageCode}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm font-bold text-slate-900">
                          {offer.offerName}
                        </h4>
                        <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                          <span className="font-extrabold text-[#F05A28]">
                            {formatDrivePriceBdt(offer.sellingPriceBdt)}
                          </span>
                          <span>• {DRIVE_SIM_TYPE_LABELS[offer.simType]}</span>
                          {offer.internetAmount && (
                            <span>• {offer.internetAmount}</span>
                          )}
                          {offer.minuteAmount && (
                            <span>• {offer.minuteAmount}</span>
                          )}
                          {offer.validity && <span>• {offer.validity}</span>}
                          {offer.cashbackText && (
                            <span>• ক্যাশব্যাক: {offer.cashbackText}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleOfferActive(offer)}
                        title={
                          offer.isActive ? 'Inactive করুন' : 'Active করুন'
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 ${
                          offer.isActive
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {offer.isActive ? (
                          <>
                            <Eye className="w-3.5 h-3.5" /> চালু
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" /> বন্ধ
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openDuplicateOfferModal(offer)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" /> Duplicate
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditOfferModal(offer)}
                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTargetOffer(offer)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Offers Cursor Pagination Bar (15/page) */}
          {(offersPageIndex > 0 || offersHasMore || offers.length > 0) && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                পৃষ্ঠা {offersPageIndex + 1} • এই পেজে {filteredOffers.length}টি অফার
                {offersLoading && offers.length > 0 ? ' (লোড হচ্ছে...)' : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrevOffersPage}
                  disabled={offersPageIndex <= 0 || offersLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  পূর্ববর্তী
                </button>
                <button
                  type="button"
                  onClick={handleNextOffersPage}
                  disabled={!offersHasMore || !offersNextCursor || offersLoading}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold text-slate-700"
                >
                  পরবর্তী ({ADMIN_PAGE_SIZE}টি)
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: OPERATORS MANAGEMENT */}
      {subTab === 'operators' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                টেলিকম অপারেটর তালিকা (Dynamic Operators)
              </h3>
              <p className="text-xs text-slate-500">
                নতুন অপারেটর যুক্ত করুন, লোগো পরিবর্তন করুন বা সাময়িকভাবে চালু/বন্ধ রাখুন।
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSeedDefaultOperators()}
                disabled={seedingOperators}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#F05A28]" />
                {seedingOperators
                  ? 'সিড হচ্ছে...'
                  : 'ডিফল্ট ৫টি অপারেটর সিড করুন'}
              </button>
              <button
                type="button"
                onClick={openCreateOperatorModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                নতুন অপারেটর যুক্ত করুন
              </button>
            </div>
          </div>

          {operatorsLoading && operators.length === 0 ? (
            <div className="py-10 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#F05A28] mx-auto" />
            </div>
          ) : operatorsError && operators.length === 0 ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {operatorsError}
            </div>
          ) : operators.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              এখনো কোনো অপারেটর যুক্ত হয়নি। উপরের "ডিফল্ট ৫টি অপারেটর সিড করুন" বাটনে ক্লিক করুন।
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {operators.map((op) => (
                <div
                  key={op.operatorId}
                  className="rounded-xl border border-slate-200 p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <DriveOperatorLogo
                      operatorId={op.operatorId}
                      name={op.name}
                      shortCode={op.shortCode}
                      logoUrl={op.logoUrl}
                      brandColor={op.brandColor}
                      size="md"
                      className="border border-slate-200"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {op.name} ({op.nameBn})
                      </p>
                      <p className="text-[11px] font-mono text-slate-500">
                        {op.shortCode} • Order: {op.sortOrder}
                      </p>
                      <span
                        className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          op.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {op.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleOperatorStatus(op)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700"
                    >
                      {op.isActive ? 'বন্ধ করুন' : 'চালু করুন'}
                    </button>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => openEditOperatorModal(op)}
                        className="flex-1 px-2 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-bold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargetOp(op)}
                        className="flex-1 px-2 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold"
                      >
                        Del
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: OPERATOR CREATE/EDIT */}
      {isOpModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {opForm.operatorId ? 'অপারেটর এডিট করুন' : 'নতুন অপারেটর যুক্ত করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsOpModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOperator} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    নাম (English) *
                  </label>
                  <input
                    type="text"
                    value={opForm.name}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder="Robi"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    নাম (বাংলা)
                  </label>
                  <input
                    type="text"
                    value={opForm.nameBn}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, nameBn: e.target.value }))
                    }
                    placeholder="রবি"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Short Code *
                  </label>
                  <input
                    type="text"
                    value={opForm.shortCode}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, shortCode: e.target.value }))
                    }
                    placeholder="ROBI"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Brand Color
                  </label>
                  <input
                    type="color"
                    value={opForm.brandColor}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, brandColor: e.target.value }))
                    }
                    className="w-full h-9 rounded-xl border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    value={opForm.sortOrder}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, sortOrder: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  লোগো ইমেজ URL অথবা আপলোড (খালি রাখলে ডিফল্ট ব্র্যান্ড আইকন ব্যবহার হবে)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={opForm.logoUrl}
                    onChange={(e) =>
                      setOpForm((p) => ({ ...p, logoUrl: e.target.value }))
                    }
                    placeholder="https://..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300"
                  />
                  <label className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 cursor-pointer inline-flex items-center gap-1 shrink-0">
                    {uploadingOpLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    আপলোড
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadOperatorLogo}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2 font-bold text-slate-800 pt-1">
                <input
                  type="checkbox"
                  checked={opForm.isActive}
                  onChange={(e) =>
                    setOpForm((p) => ({ ...p, isActive: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                অপারেটরটি সক্রিয় (Active) রাখুন
              </label>

              {opFormError && (
                <p className="text-rose-600 font-semibold">{opFormError}</p>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsOpModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingOp}
                  className="flex-1 py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white font-bold"
                >
                  {savingOp ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: OFFER CREATE / EDIT / DUPLICATE */}
      {isOfferModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {offerForm.isDuplicateMode
                  ? 'ড্রাইভ অফার ডুপ্লিকেট করুন'
                  : offerForm.offerId
                    ? 'ড্রাইভ অফার এডিট করুন'
                    : 'নতুন ড্রাইভ অফার তৈরি করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsOfferModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOffer} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    অপারেটর *
                  </label>
                  <select
                    value={offerForm.operatorId}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, operatorId: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                    required
                  >
                    {operators.length === 0 ? (
                      <option value="">আগে অপারেটর যুক্ত করুন</option>
                    ) : (
                      operators.map((op) => (
                        <option key={op.operatorId} value={op.operatorId}>
                          {op.name} ({op.nameBn})
                          {!op.isActive ? ' [Inactive]' : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ক্যাটাগরি *
                  </label>
                  <select
                    value={offerForm.category}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        category: e.target.value as DriveOfferCategory,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                    required
                  >
                    {DRIVE_OFFER_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.labelBn} ({c.labelEn})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  অফারের নাম (Offer Name / Title) *
                </label>
                <input
                  type="text"
                  value={offerForm.offerName}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, offerName: e.target.value }))
                  }
                  placeholder="যেমন: Robi/Airtel 50 Gb + 500 minutes (১ মাস মেয়াদ)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  required
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ইন্টারনেট (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={offerForm.internetAmount}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        internetAmount: e.target.value,
                      }))
                    }
                    placeholder="50 GB"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    মিনিট (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={offerForm.minuteAmount}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        minuteAmount: e.target.value,
                      }))
                    }
                    placeholder="500 Min"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    SMS (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={offerForm.smsAmount}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, smsAmount: e.target.value }))
                    }
                    placeholder="100 SMS"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    মেয়াদ (Validity)
                  </label>
                  <input
                    type="text"
                    value={offerForm.validity}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, validity: e.target.value }))
                    }
                    placeholder="৩০ দিন"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    বিক্রয়মূল্য (৳ টাকা) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={offerForm.sellingPriceBdt}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        sellingPriceBdt: e.target.value,
                      }))
                    }
                    placeholder="799"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ক্যাশব্যাক (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={offerForm.cashbackText}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        cashbackText: e.target.value,
                      }))
                    }
                    placeholder="100 টাকা"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    প্যাকেজ কোড (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    value={offerForm.packageCode}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        packageCode: e.target.value,
                      }))
                    }
                    placeholder="Code-SI 03"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    সিমের ধরন *
                  </label>
                  <select
                    value={offerForm.simType}
                    onChange={(e) =>
                      setOfferForm((p) => ({
                        ...p,
                        simType: e.target.value as DriveOfferSimType,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                  >
                    <option value="prepaid">Prepaid</option>
                    <option value="postpaid">Postpaid</option>
                    <option value="both">Both (Prepaid & Postpaid)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ক্রম (Sort Order)
                  </label>
                  <input
                    type="number"
                    value={offerForm.sortOrder}
                    onChange={(e) =>
                      setOfferForm((p) => ({ ...p, sortOrder: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  বিবরণ / শর্তাবলি (সবুজ হাইলাইট নোট — ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  value={offerForm.description}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="যেমন: অফারটি চট্টগ্রাম সহ সারা বাংলাদেশের গ্রাহকেরা পাবে। ৯৯% নাম্বারে পাবে।"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <label className="flex items-center gap-2 font-bold text-slate-800 pt-1">
                <input
                  type="checkbox"
                  checked={offerForm.isActive}
                  onChange={(e) =>
                    setOfferForm((p) => ({ ...p, isActive: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                অফারটি সক্রিয় (Active) — শুধুমাত্র Active অফারগুলো ব্যবহারকারীর অ্যাপে অর্ডারযোগ্য হিসেবে দেখাবে
              </label>

              {offerFormError && (
                <p className="text-rose-600 font-semibold">{offerFormError}</p>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsOfferModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 font-bold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingOffer}
                  className="flex-[2] py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white font-bold"
                >
                  {savingOffer ? 'সংরক্ষণ হচ্ছে...' : 'অফার সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: ORDER DETAILS & STATUS UPDATE */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ড্রাইভ অর্ডার #{selectedOrder.orderId}
                </h3>
                <p className="text-slate-500">
                  তৈরির সময়: {formatDateTimeShort(selectedOrder.createdAt)}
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

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500 block">কাস্টমার মোবাইল:</span>
                  <span className="font-mono font-bold text-slate-900 text-sm">
                    {selectedOrder.customerMobile}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">অপারেটর ও সিম:</span>
                  <span className="font-bold text-slate-900">
                    {selectedOrder.operatorNameSnapshot} (
                    {selectedOrder.simType.toUpperCase()})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">অর্ডার মূল্য:</span>
                  <span className="font-extrabold text-[#F05A28] text-sm">
                    {formatDrivePriceBdt(selectedOrder.orderAmountBdt)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">রিসেলার / ইউজার:</span>
                  <span className="font-semibold text-slate-800">
                    {selectedOrder.ownerName} ({selectedOrder.ownerUid})
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200">
                <span className="text-slate-500 block">প্যাকেজ:</span>
                <p className="font-bold text-slate-900">
                  {selectedOrder.offerNameSnapshot}
                </p>
                {selectedOrder.paymentInfoSnapshot && (
                  <p className="text-slate-600 mt-1">
                    <span className="font-semibold">পেমেন্ট তথ্য: </span>
                    {selectedOrder.paymentInfoSnapshot}
                  </p>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveOrderStatus} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  অর্ডার স্ট্যাটাস আপডেট করুন *
                </label>
                <select
                  value={editOrderStatus}
                  onChange={(e) =>
                    setEditOrderStatus(e.target.value as DriveOrderStatus)
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                >
                  {DRIVE_ORDER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {DRIVE_ORDER_STATUS_LABELS_BN[st]} ({st})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  অ্যাডমিন নোট (ব্যবহারকারী দেখতে পারবে)
                </label>
                <textarea
                  rows={2}
                  value={editAdminNote}
                  onChange={(e) => setEditAdminNote(e.target.value)}
                  placeholder="যেমন: অফারটি সফলভাবে অ্যাক্টিভ করা হয়েছে অথবা নম্বরটি পোস্টপেইড হওয়ায় ব্যর্থ হয়েছে..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 font-bold text-slate-700"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="submit"
                  disabled={updatingOrder}
                  className="flex-[2] py-2.5 rounded-xl bg-[#F05A28] hover:bg-[#D94A1E] text-white font-bold inline-flex items-center justify-center gap-1.5"
                >
                  {updatingOrder ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  স্ট্যাটাস আপডেট করুন
                </button>
              </div>
            </form>

            {/* Order Status History Audit Trail */}
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <History className="w-4 h-4 text-[#F05A28]" />
                স্ট্যাটাস পরিবর্তনের ইতিহাস (Audit History)
              </div>
              {selectedOrder.statusHistory &&
              selectedOrder.statusHistory.length > 0 ? (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {selectedOrder.statusHistory.map((ev, idx) => (
                    <div
                      key={`${selectedOrder.orderId}-adm-hist-${idx}`}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {ev.previousStatus !== 'None'
                            ? `${ev.previousStatus} → ${ev.status}`
                            : ev.status}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {formatDateTimeShort(ev.changedAt)}
                        </span>
                      </div>
                      {ev.note && (
                        <p className="text-slate-600">{ev.note}</p>
                      )}
                      <p className="text-[10px] text-slate-400 font-mono">
                        By: {ev.changedByEmail || ev.changedByUid} ({ev.actorRole})
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">কোনো হিস্ট্রি রেকর্ড নেই।</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE OFFER MODAL */}
      {deleteTargetOffer && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              অফার ডিলিট নিশ্চিত করুন
            </h3>
            <p className="text-slate-600">
              আপনি কি নিশ্চিতভাবে{' '}
              <span className="font-bold text-slate-900">
                "{deleteTargetOffer.offerName}"
              </span>{' '}
              মুছে ফেলতে চান? (পূর্ববর্তী অর্ডার হিস্ট্রি অক্ষত থাকবে)
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetOffer(null)}
                className="flex-1 py-2 rounded-xl bg-slate-100 font-bold text-slate-700"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteOffer()}
                disabled={deletingOffer}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                {deletingOffer ? 'মুছছে...' : 'হ্যাঁ, মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE OPERATOR MODAL */}
      {deleteTargetOp && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 text-xs">
            <h3 className="text-base font-bold text-slate-900">
              অপারেটর ডিলিট নিশ্চিত করুন
            </h3>
            <p className="text-slate-600">
              আপনি কি নিশ্চিতভাবে{' '}
              <span className="font-bold text-slate-900">
                "{deleteTargetOp.name}"
              </span>{' '}
              মুছে ফেলতে চান?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetOp(null)}
                className="flex-1 py-2 rounded-xl bg-slate-100 font-bold text-slate-700"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteOperator()}
                disabled={deletingOp}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                {deletingOp ? 'মুছছে...' : 'হ্যাঁ, মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
