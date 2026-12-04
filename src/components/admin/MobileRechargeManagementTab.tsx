import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Gift,
  History,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Percent,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  MobileRechargeApiPublicMetadata,
  MobileRechargeAuditLogRecord,
  MobileRechargeAuthType,
  MobileRechargeOfferRecord,
  MobileRechargeOperatingMode,
  MobileRechargeOperatorConfig,
  MobileRechargeOperatorId,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargePromotionalBanner,
  MobileRechargeSettingsRecord,
  MobileRechargeType,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
  adminDeleteRechargeOffer,
  adminReconcileRechargeOrder,
  adminSaveRechargeApiConfig,
  adminSaveRechargeBanner,
  adminSaveRechargeOffer,
  adminTestRechargeApiConnection,
  adminUpdateRechargeCommission,
  adminUpdateRechargeOperatingMode,
  adminUpdateRechargeOperators,
  fetchAdminMobileRechargeOverview,
  formatExactRechargeBdt,
} from '../../services/mobileRechargeService';

interface MobileRechargeManagementTabProps {
  isAuthorizedAdmin: boolean;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

type RechargeAdminSubTab =
  | 'orders'
  | 'operators'
  | 'banner_offers'
  | 'commission'
  | 'api_config'
  | 'audit_logs';
type OrderQueueFilter = 'pending' | 'processing' | 'completed_group' | 'failed_cancelled' | 'refunded' | 'all';

const OPERATOR_IDS: MobileRechargeOperatorId[] = [
  'gp',
  'robi',
  'airtel',
  'banglalink',
  'teletalk',
];

const STATUS_BADGE_CLS: Record<MobileRechargeOrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-sky-50 text-sky-800 border-sky-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  successful: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  failed: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-700 border-slate-300',
  refunded: 'bg-purple-50 text-purple-800 border-purple-200',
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

export const MobileRechargeManagementTab: React.FC<MobileRechargeManagementTabProps> = ({
  isAuthorizedAdmin,
  onFeedback,
}) => {
  const [subTab, setSubTab] = useState<RechargeAdminSubTab>('orders');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);

  const [settings, setSettings] = useState<MobileRechargeSettingsRecord | null>(null);
  const [apiMetadata, setApiMetadata] = useState<MobileRechargeApiPublicMetadata | null>(null);
  const [offers, setOffers] = useState<MobileRechargeOfferRecord[]>([]);
  const [orders, setOrders] = useState<MobileRechargeOrderRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<MobileRechargeAuditLogRecord[]>([]);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [dataSource, setDataSource] = useState<'live_firestore' | 'cached_snapshot'>('live_firestore');
  const [isStaleSnapshot, setIsStaleSnapshot] = useState(false);
  const [firestoreStatus, setFirestoreStatus] = useState<'connected' | 'quota_exceeded' | 'unavailable'>('connected');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [firestoreWarningBn, setFirestoreWarningBn] = useState<string>('');

  // Promotional Banner editor draft
  const [bannerDraft, setBannerDraft] = useState<MobileRechargePromotionalBanner>({
    enabled: true,
    titleBn: 'দ্রুত ও নিরাপদ মোবাইল রিচার্জ',
    subtitleBn: 'প্রতিটি সফল রিচার্জে তাৎক্ষণিক রিসেলার ক্যাশব্যাক ও কমিশন পান',
    badgeBn: 'অফিসিয়াল রিচার্জ সেবা',
    imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
    useGradient: false,
    updatedAt: '',
  });
  const [savingBanner, setSavingBanner] = useState(false);

  // Regular Offer editor draft
  const [editingOfferId, setEditingOfferId] = useState<string>('');
  const [offerTitle, setOfferTitle] = useState('');
  const [offerOperatorId, setOfferOperatorId] = useState<'all' | MobileRechargeOperatorId>('all');
  const [offerAmountInput, setOfferAmountInput] = useState('');
  const [offerMinInput, setOfferMinInput] = useState('');
  const [offerMaxInput, setOfferMaxInput] = useState('');
  const [offerBenefit, setOfferBenefit] = useState('');
  const [offerValidity, setOfferValidity] = useState('');
  const [offerExpiresAt, setOfferExpiresAt] = useState('');
  const [offerImageUrl, setOfferImageUrl] = useState('');
  const [offerStatus, setOfferStatus] = useState<'active' | 'expired'>('active');
  const [offerPubStatus, setOfferPubStatus] = useState<'published' | 'draft'>('published');
  const [savingOffer, setSavingOffer] = useState(false);

  // Operator editor draft
  const [operatorsDraft, setOperatorsDraft] = useState<
    Record<MobileRechargeOperatorId, MobileRechargeOperatorConfig> | null
  >(null);
  const [savingOperators, setSavingOperators] = useState(false);

  // Commission editor draft
  const [commissionEnabled, setCommissionEnabled] = useState(true);
  const [commissionPercentInput, setCommissionPercentInput] = useState('2');
  const [commissionAllOperators, setCommissionAllOperators] = useState(true);
  const [savingCommission, setSavingCommission] = useState(false);

  // API config editor draft (credentials write-only; never populated with raw secrets)
  const [providerName, setProviderName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [endpointPath, setEndpointPath] = useState('');
  const [apiVersion, setApiVersion] = useState('v1');
  const [apiMode, setApiMode] = useState<'sandbox' | 'live'>('sandbox');
  const [authType, setAuthType] = useState<MobileRechargeAuthType>('header_key');
  const [authHeaderName, setAuthHeaderName] = useState('');
  const [apiEnabled, setApiEnabled] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [showSecretsInput, setShowSecretsInput] = useState(false);
  const [operatorMappingsDraft, setOperatorMappingsDraft] = useState<
    Record<MobileRechargeOperatorId, { apiOperatorCode: string; endpointPathOverride: string }>
  >({
    gp: { apiOperatorCode: 'GP', endpointPathOverride: '' },
    robi: { apiOperatorCode: 'ROBI', endpointPathOverride: '' },
    airtel: { apiOperatorCode: 'AIRTEL', endpointPathOverride: '' },
    banglalink: { apiOperatorCode: 'BANGLALINK', endpointPathOverride: '' },
    teletalk: { apiOperatorCode: 'TELETALK', endpointPathOverride: '' },
  });
  const [savingApi, setSavingApi] = useState(false);
  const [testingApi, setTestingApi] = useState(false);

  // Order filters
  const [queueFilter, setQueueFilter] = useState<OrderQueueFilter>('pending');
  const [filterOrderId, setFilterOrderId] = useState('');
  const [filterReseller, setFilterReseller] = useState('');
  const [filterMobile, setFilterMobile] = useState('');
  const [filterOperator, setFilterOperator] = useState<'all' | MobileRechargeOperatorId>('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Order details & action modal
  const [selectedOrderModal, setSelectedOrderModal] = useState<MobileRechargeOrderRecord | null>(null);
  const [reconcileRefId, setReconcileRefId] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconcilingOrder, setReconcilingOrder] = useState(false);

  const hydrateFromOverview = (data: Awaited<ReturnType<typeof fetchAdminMobileRechargeOverview>>) => {
    setLoadError(null);
    setIsSuperAdmin(data.isSuperAdmin);
    setSettings(data.settings);
    setApiMetadata(data.apiMetadata);
    setOffers(data.offers || []);
    setOrders(data.orders);
    setAuditLogs(data.auditLogs);
    setDataSource(data.dataSource === 'cached_snapshot' ? 'cached_snapshot' : 'live_firestore');
    setIsStaleSnapshot(Boolean(data.isStaleSnapshot || data.dataSource === 'cached_snapshot'));
    setFirestoreStatus(
      data.firestoreStatus === 'quota_exceeded' || data.firestoreStatus === 'unavailable'
        ? data.firestoreStatus
        : 'connected'
    );
    setLastSyncedAt(data.lastSyncedAt || '');
    setFirestoreWarningBn(data.firestoreWarningBn || '');

    if (data.settings.banner) {
      setBannerDraft({ ...data.settings.banner });
    }
    setOperatorsDraft({ ...data.settings.operators });
    setCommissionEnabled(data.settings.commission.enabled);
    setCommissionPercentInput(String(data.settings.commission.defaultPercentage));
    setCommissionAllOperators(data.settings.commission.appliesToAllEnabledOperators);

    setProviderName(data.apiMetadata.providerName || '');
    setBaseUrl(data.apiMetadata.baseUrl || '');
    setEndpointPath(data.apiMetadata.endpointPath || '');
    setApiVersion(data.apiMetadata.apiVersion || 'v1');
    setApiMode(data.apiMetadata.mode || 'sandbox');
    setAuthType(data.apiMetadata.authType || 'header_key');
    setAuthHeaderName(data.apiMetadata.authHeaderName || '');
    setApiEnabled(Boolean(data.apiMetadata.enabled));
    setOperatorMappingsDraft({ ...data.apiMetadata.operatorMappings });
    setApiKeyInput('');
    setApiSecretInput('');
    setUsernameInput('');
  };

  const loadOverview = async () => {
    if (!isAuthorizedAdmin) return;
    setLoading(true);
    setLoadError(null);
    try {
      const overview = await fetchAdminMobileRechargeOverview();
      hydrateFromOverview(overview);
    } catch (err: any) {
      const msg = err?.message || 'মোবাইল রিচার্জ ম্যানেজমেন্ট ডেটা লোড করা যায়নি।';
      setLoadError(msg);
      onFeedback('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthorizedAdmin) {
      void loadOverview();
    }
  }, [isAuthorizedAdmin]);

  const handleSwitchMode = async (nextMode: MobileRechargeOperatingMode) => {
    if (settings?.operationMode === nextMode) return;
    setSwitchingMode(true);
    try {
      const res = await adminUpdateRechargeOperatingMode(nextMode);
      setSettings(res.settings);
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'রিচার্জ মোড পরিবর্তন করা যায়নি।');
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleSaveOperators = async () => {
    if (!operatorsDraft) return;
    setSavingOperators(true);
    try {
      const res = await adminUpdateRechargeOperators(operatorsDraft);
      setSettings(res.settings);
      setOperatorsDraft({ ...res.settings.operators });
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'অপারেটর সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingOperators(false);
    }
  };

  const resetOfferForm = () => {
    setEditingOfferId('');
    setOfferTitle('');
    setOfferOperatorId('all');
    setOfferAmountInput('');
    setOfferMinInput('');
    setOfferMaxInput('');
    setOfferBenefit('');
    setOfferValidity('');
    setOfferExpiresAt('');
    setOfferImageUrl('');
    setOfferStatus('active');
    setOfferPubStatus('published');
  };

  const handleEditOffer = (offer: MobileRechargeOfferRecord) => {
    setEditingOfferId(offer.offerId);
    setOfferTitle(offer.title);
    setOfferOperatorId(offer.operatorId);
    setOfferAmountInput(offer.amountBdt != null ? String(offer.amountBdt) : '');
    setOfferMinInput(offer.minAmountBdt != null ? String(offer.minAmountBdt) : '');
    setOfferMaxInput(offer.maxAmountBdt != null ? String(offer.maxAmountBdt) : '');
    setOfferBenefit(offer.benefitDescription);
    setOfferValidity(offer.validityText);
    setOfferExpiresAt(offer.expiresAt ? offer.expiresAt.slice(0, 16) : '');
    setOfferImageUrl(offer.imageUrl || '');
    setOfferStatus(offer.status);
    setOfferPubStatus(offer.publicationStatus);
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBanner(true);
    try {
      const res = await adminSaveRechargeBanner({
        enabled: bannerDraft.enabled,
        titleBn: bannerDraft.titleBn,
        subtitleBn: bannerDraft.subtitleBn,
        badgeBn: bannerDraft.badgeBn,
        imageUrl: bannerDraft.imageUrl,
        useGradient: bannerDraft.useGradient,
      });
      setSettings(res.settings);
      setBannerDraft(res.banner);
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'প্রোমোশনাল ব্যানার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingBanner(false);
    }
  };

  const handleSaveOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOffer(true);
    try {
      const res = await adminSaveRechargeOffer({
        offerId: editingOfferId || undefined,
        title: offerTitle,
        operatorId: offerOperatorId,
        amountBdt: offerAmountInput.trim() ? Number(offerAmountInput) : null,
        minAmountBdt: offerMinInput.trim() ? Number(offerMinInput) : null,
        maxAmountBdt: offerMaxInput.trim() ? Number(offerMaxInput) : null,
        benefitDescription: offerBenefit,
        validityText: offerValidity,
        expiresAt: offerExpiresAt ? new Date(offerExpiresAt).toISOString() : '',
        imageUrl: offerImageUrl,
        status: offerStatus,
        publicationStatus: offerPubStatus,
      });
      setOffers(res.offers);
      resetOfferForm();
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'অফার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleToggleOfferPublication = async (offer: MobileRechargeOfferRecord) => {
    try {
      const res = await adminSaveRechargeOffer({
        offerId: offer.offerId,
        title: offer.title,
        operatorId: offer.operatorId,
        amountBdt: offer.amountBdt,
        minAmountBdt: offer.minAmountBdt,
        maxAmountBdt: offer.maxAmountBdt,
        benefitDescription: offer.benefitDescription,
        validityText: offer.validityText,
        expiresAt: offer.expiresAt,
        imageUrl: offer.imageUrl,
        status: offer.status,
        publicationStatus: offer.publicationStatus === 'published' ? 'draft' : 'published',
      });
      setOffers(res.offers);
      onFeedback('success', res.messageBn);
    } catch (err: any) {
      onFeedback('error', err?.message || 'অফার স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteOffer = async (offerId: string) => {
    try {
      const res = await adminDeleteRechargeOffer(offerId);
      setOffers(res.offers);
      if (editingOfferId === offerId) resetOfferForm();
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'অফার মুছে ফেলা যায়নি।');
    }
  };

  const handleSaveCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(commissionPercentInput);
    if (!Number.isFinite(pct) || pct < 0 || pct > 25) {
      onFeedback('error', 'কমিশন হার ০% থেকে ২৫% এর মধ্যে হতে হবে।');
      return;
    }
    setSavingCommission(true);
    try {
      const res = await adminUpdateRechargeCommission({
        enabled: commissionEnabled,
        defaultPercentage: pct,
        appliesToAllEnabledOperators: commissionAllOperators,
      });
      setSettings(res.settings);
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'কমিশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingCommission(false);
    }
  };

  const handleSaveApiConfig = async (overrideEnabled?: boolean) => {
    const nextEnabled = typeof overrideEnabled === 'boolean' ? overrideEnabled : apiEnabled;
    const hasBaseUrl = /^https?:\/\/.+/i.test(baseUrl.trim());
    const hasAnyCredential = Boolean(
      apiKeyInput.trim() ||
        apiSecretInput.trim() ||
        usernameInput.trim() ||
        apiMetadata?.hasApiKey ||
        apiMetadata?.hasApiSecret ||
        apiMetadata?.hasUsername
    );
    if (nextEnabled && (!hasBaseUrl || !hasAnyCredential)) {
      onFeedback(
        'error',
        'API Connect/Enable করার আগে বৈধ API Base URL (https://...) এবং অন্তত একটি API Key অথবা Username/Secret লিখুন। খালি তথ্য দিয়ে API সক্রিয় করা যাবে না।'
      );
      return;
    }

    setSavingApi(true);
    try {
      const res = await adminSaveRechargeApiConfig({
        providerName,
        baseUrl,
        endpointPath,
        apiVersion,
        mode: apiMode,
        authType,
        authHeaderName,
        enabled: nextEnabled,
        apiKey: isSuperAdmin ? apiKeyInput : undefined,
        apiSecret: isSuperAdmin ? apiSecretInput : undefined,
        username: isSuperAdmin ? usernameInput : undefined,
        operatorMappings: operatorMappingsDraft,
      });
      setSettings(res.settings);
      setApiMetadata(res.apiMetadata);
      setApiEnabled(res.apiMetadata.enabled);
      setApiKeyInput('');
      setApiSecretInput('');
      setUsernameInput('');
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'API কনফিগারেশন সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingApi(false);
    }
  };

  const handleClearCredentials = async () => {
    if (!isSuperAdmin) return;
    setSavingApi(true);
    try {
      const res = await adminSaveRechargeApiConfig({
        providerName,
        baseUrl,
        endpointPath,
        apiVersion,
        mode: apiMode,
        authType,
        authHeaderName,
        enabled: false,
        clearCredentials: true,
        operatorMappings: operatorMappingsDraft,
      });
      setSettings(res.settings);
      setApiMetadata(res.apiMetadata);
      setApiEnabled(false);
      onFeedback('success', 'API ক্রেডেনশিয়াল নিরাপদে মুছে ফেলা হয়েছে এবং Manual Mode সক্রিয় রাখা হয়েছে।');
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'ক্রেডেনশিয়াল মুছতে সমস্যা হয়েছে।');
    } finally {
      setSavingApi(false);
    }
  };

  const handleTestApiConnection = async () => {
    setTestingApi(true);
    try {
      const res = await adminTestRechargeApiConnection();
      setApiMetadata(res.apiMetadata);
      setSettings(res.settings);
      onFeedback(res.ok ? 'success' : 'error', res.message);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'API কানেকশন টেস্ট ব্যর্থ হয়েছে।');
    } finally {
      setTestingApi(false);
    }
  };

  const handleUpdateOrderStatus = async (
    targetStatus: MobileRechargeOrderStatus,
    allowManualFallback = false
  ) => {
    if (!selectedOrderModal) return;
    if (
      (targetStatus === 'failed' || targetStatus === 'cancelled') &&
      !reconcileNote.trim()
    ) {
      onFeedback('error', 'Failed বা Cancelled করার আগে কারণ (Reason/Note) লিখুন।');
      return;
    }
    if (allowManualFallback && !reconcileNote.trim()) {
      onFeedback(
        'error',
        'Manual Processing Fallback দিয়ে অর্ডার Completed করতে অবশ্যই অ্যাডমিন নোট/কারণ লিখুন।'
      );
      return;
    }
    setReconcilingOrder(true);
    try {
      const res = await adminReconcileRechargeOrder({
        orderId: selectedOrderModal.orderId,
        status: targetStatus,
        providerTransactionId: reconcileRefId.trim() || undefined,
        allowManualFallback,
        adminNote: reconcileNote.trim(),
      });
      setOrders((prev) =>
        prev.map((o) => (o.orderId === res.order.orderId ? res.order : o))
      );
      setSelectedOrderModal(res.order);
      setReconcileRefId(res.order.providerTransactionId || '');
      onFeedback('success', res.messageBn);
      void loadOverview();
    } catch (err: any) {
      onFeedback('error', err?.message || 'অর্ডার আপডেট করা যায়নি।');
    } finally {
      setReconcilingOrder(false);
    }
  };

  const queueCounts = useMemo(() => {
    const counts = {
      pending: 0,
      processing: 0,
      completed_group: 0,
      failed_cancelled: 0,
      refunded: 0,
      all: orders.length,
    };
    for (const o of orders) {
      if (o.status === 'pending') counts.pending++;
      else if (o.status === 'processing') counts.processing++;
      else if (o.status === 'completed' || o.status === 'successful') counts.completed_group++;
      else if (o.status === 'failed' || o.status === 'cancelled') counts.failed_cancelled++;
      else if (o.status === 'refunded') counts.refunded++;
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const qId = filterOrderId.trim().toLowerCase();
    const qReseller = filterReseller.trim().toLowerCase();
    const qMobile = filterMobile.trim().toLowerCase();
    const fromMs = filterDateFrom ? new Date(`${filterDateFrom}T00:00:00`).getTime() : null;
    const toMs = filterDateTo ? new Date(`${filterDateTo}T23:59:59.999`).getTime() : null;

    return orders.filter((ord) => {
      if (queueFilter === 'pending' && ord.status !== 'pending') return false;
      if (queueFilter === 'processing' && ord.status !== 'processing') return false;
      if (
        queueFilter === 'completed_group' &&
        ord.status !== 'completed' &&
        ord.status !== 'successful'
      ) {
        return false;
      }
      if (
        queueFilter === 'failed_cancelled' &&
        ord.status !== 'failed' &&
        ord.status !== 'cancelled'
      ) {
        return false;
      }
      if (queueFilter === 'refunded' && ord.status !== 'refunded') return false;

      if (qId && !ord.orderId.toLowerCase().includes(qId)) return false;
      if (
        qReseller &&
        !`${ord.ownerName} ${ord.ownerEmail} ${ord.ownerUid}`.toLowerCase().includes(qReseller)
      ) {
        return false;
      }
      if (
        qMobile &&
        !`${ord.mobileNumber} ${ord.maskedMobileNumber}`.toLowerCase().includes(qMobile)
      ) {
        return false;
      }
      if (filterOperator !== 'all' && ord.operatorId !== filterOperator) return false;
      const createdMs = new Date(ord.createdAt).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && createdMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(toMs) && createdMs > toMs) return false;
      return true;
    });
  }, [
    orders,
    queueFilter,
    filterOrderId,
    filterReseller,
    filterMobile,
    filterOperator,
    filterDateFrom,
    filterDateTo,
  ]);

  const parsedPct = Math.max(0, Math.min(25, Number(commissionPercentInput) || 0));

  if (loading && !settings) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
        <Loader2 className="w-7 h-7 animate-spin text-[#064E3B] mx-auto" />
        <p className="text-sm font-semibold text-slate-600">
          Mobile Recharge Management লোড হচ্ছে...
        </p>
      </div>
    );
  }

  if (!loading && loadError && !settings) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4">
        <ShieldAlert className="w-8 h-8 text-rose-600 mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-extrabold text-slate-900">
            Mobile Recharge Management লোড করা যায়নি
          </h3>
          <p className="text-xs sm:text-sm text-rose-700 font-medium max-w-xl mx-auto">
            {loadError}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#064E3B] text-white text-xs sm:text-sm font-bold hover:bg-emerald-900 transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          পুনরায় চেষ্টা করুন (Refresh)
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-800">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="font-semibold">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-xs font-bold text-rose-800 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      )}
      {/* Firestore Quota / Connection Warning Banner (When Degraded / Cached Snapshot) */}
      {(isStaleSnapshot || firestoreStatus !== 'connected') && (
        <div
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            firestoreStatus === 'quota_exceeded'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                firestoreStatus === 'quota_exceeded' ? 'text-amber-700' : 'text-rose-700'
              }`}
            />
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-extrabold text-sm">
                  Firestore Quota/Connection Warning ({firestoreStatus === 'quota_exceeded' ? '429 RESOURCE_EXHAUSTED' : 'Connection Degraded'})
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-200/80 text-amber-950 font-mono font-bold text-[10px]">
                  Cached Snapshot (Stale — Read-Only)
                </span>
              </div>
              <p className="font-medium leading-relaxed">
                {firestoreWarningBn ||
                  'সতর্কতা: ফায়ারস্টোর কোটা বা সংযোগ সাময়িকভাবে বিঘ্নিত হওয়ায় লোকাল ক্যাশড স্ন্যাপশট (Stale Data) দেখানো হচ্ছে। ফায়ারস্টোর কোটা পুনরুদ্ধার না হওয়া পর্যন্ত নতুন রিচার্জ, ওয়ালেট হোল্ড, রিফান্ড ও কমিশন সেটেলমেন্ট নিরাপদে বন্ধ (Fail-Closed) রাখা হয়েছে।'}
              </p>
              <p className="font-mono text-[11px] opacity-85">
                Data Last Updated (Last Live Firestore Sync): {lastSyncedAt ? formatDateTimeShort(lastSyncedAt) : 'Not yet synced in this instance'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-400 bg-white hover:bg-amber-100 text-xs font-bold text-slate-900 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Check Firestore Recovery
          </button>
        </div>
      )}

      {/* Header Summary Strip + Dual Operating Mode Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-[#064E3B] flex items-center justify-center shrink-0">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Mobile Recharge Management (মোবাইল রিচার্জ ম্যানেজমেন্ট)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Manual ও Automatic API মোড নির্বাচন, পেন্ডিং রিচার্জ সম্পাদন, অপারেটর লিমিট, ২% কমিশন ও API কনফিগারেশন নিয়ন্ত্রণ করুন।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div
              className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                !isStaleSnapshot && dataSource === 'live_firestore'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
              title={
                !isStaleSnapshot && dataSource === 'live_firestore'
                  ? 'Authoritative Live Firestore Data'
                  : 'Non-authoritative Stale Local Snapshot (Read-Only)'
              }
            >
              {!isStaleSnapshot && dataSource === 'live_firestore' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Live Firestore Data</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                  <span>Cached Snapshot (Stale)</span>
                </>
              )}
            </div>
            <div className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] font-semibold text-slate-700">
              Data Last Updated: {lastSyncedAt ? formatDateTimeShort(lastSyncedAt) : formatDateTimeShort(settings?.updatedAt)}
            </div>
            <div className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono font-bold text-slate-800">
              Active Mode: {(settings?.operationMode || 'manual').toUpperCase()}
            </div>
            <div
              className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                settings?.apiConfigured && settings?.apiEnabled
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {settings?.apiConfigured && settings?.apiEnabled
                ? `API Ready (${apiMetadata?.connectionStatus || 'connected'})`
                : 'No API (Manual Mode Active)'}
            </div>
            <div className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono font-bold text-slate-800">
              Commission: {settings?.commission?.enabled ? `${settings.commission.defaultPercentage}%` : 'Disabled'}
            </div>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Operating Mode Switcher Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-xs">
          <button
            type="button"
            disabled={switchingMode}
            onClick={() => void handleSwitchMode('manual')}
            className={`text-left p-4 rounded-xl border-2 transition-all ${
              (settings?.operationMode || 'manual') === 'manual'
                ? 'border-[#064E3B] bg-emerald-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-sm text-slate-900">
                Mode A — Manual Recharge (Available Now)
              </span>
              <span
                className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                  (settings?.operationMode || 'manual') === 'manual'
                    ? 'bg-[#064E3B] text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {(settings?.operationMode || 'manual') === 'manual' ? 'ACTIVE' : 'Select'}
              </span>
            </div>
            <p className="text-slate-600 mt-1">
              কোনো API ছাড়াই রিসেলার রিচার্জ অনুরোধ Pending হিসেবে জমা হবে। অ্যাডমিন বাইরে থেকে রিচার্জ করে Completed করলে ২% কমিশন মূল ওয়ালেটে ক্রেডিট হবে।
            </p>
          </button>

          <button
            type="button"
            disabled={switchingMode}
            onClick={() => void handleSwitchMode('automatic')}
            className={`text-left p-4 rounded-xl border-2 transition-all ${
              settings?.operationMode === 'automatic'
                ? 'border-[#064E3B] bg-emerald-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-sm text-slate-900">
                Mode B — Automatic API Recharge (Future / API Required)
              </span>
              <span
                className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                  settings?.operationMode === 'automatic'
                    ? 'bg-[#064E3B] text-white'
                    : settings?.apiConfigured && settings?.apiEnabled
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-700'
                }`}
              >
                {settings?.operationMode === 'automatic'
                  ? 'ACTIVE'
                  : settings?.apiConfigured && settings?.apiEnabled
                    ? 'API Ready — Select'
                    : 'API Setup Pending'}
              </span>
            </div>
            <p className="text-slate-600 mt-1">
              ভবিষ্যতে Super Admin কর্তৃক API ক্রেডেনশিয়াল সংযুক্ত, Test ও Enable করার পর অটোমেটিক রিচার্জ চালু হবে। API কনফিগারেশন খালি বা নিষ্ক্রিয় থাকলে সিস্টেম স্বয়ংক্রিয়ভাবে Manual মোডে থাকবে।
            </p>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'orders', label: `Recharge Orders (${orders.length})`, icon: History },
            { id: 'operators', label: 'Operator Management', icon: Sliders },
            { id: 'banner_offers', label: `Banner & Offers (${offers.length})`, icon: Gift },
            { id: 'commission', label: 'Commission Settings', icon: Percent },
            { id: 'api_config', label: 'Recharge API Configuration', icon: Server },
            { id: 'audit_logs', label: `Admin Audit Logs (${auditLogs.length})`, icon: ShieldCheck },
          ] as Array<{ id: RechargeAdminSubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold border transition-colors ${
                active
                  ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: OPERATOR MANAGEMENT */}
      {subTab === 'operators' && operatorsDraft && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Operator Availability & Min/Max Limits
              </h3>
              <p className="text-xs text-slate-500">
                প্রতিটি অপারেটর আলাদাভাবে Enable/Disable, Availability, ন্যূনতম/সর্বোচ্চ টাকা ও Prepaid/Postpaid নিয়ন্ত্রণ করুন।
              </p>
            </div>
            <button
              type="button"
              disabled={savingOperators}
              onClick={() => void handleSaveOperators()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs font-bold disabled:opacity-60"
            >
              {savingOperators ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Operator Settings
            </button>
          </div>

          <div className="space-y-4">
            {OPERATOR_IDS.map((opId) => {
              const op = operatorsDraft[opId];
              return (
                <div
                  key={opId}
                  className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 grid grid-cols-1 md:grid-cols-12 gap-4 items-center"
                >
                  <div className="md:col-span-3 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-white font-mono text-[10px] font-bold">
                        {op.shortCode}
                      </span>
                      <input
                        type="text"
                        value={op.nameEn}
                        onChange={(e) =>
                          setOperatorsDraft((prev) =>
                            prev
                              ? { ...prev, [opId]: { ...prev[opId], nameEn: e.target.value } }
                              : prev
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900"
                      />
                    </div>
                    <div className="text-[11px] text-slate-500">{op.nameBn}</div>
                  </div>

                  <div className="md:col-span-2 flex flex-col gap-1.5 text-xs">
                    <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={op.enabled}
                        onChange={(e) =>
                          setOperatorsDraft((prev) =>
                            prev
                              ? { ...prev, [opId]: { ...prev[opId], enabled: e.target.checked } }
                              : prev
                          )
                        }
                        className="rounded text-[#064E3B]"
                      />
                      Enabled
                    </label>
                    <select
                      value={op.availabilityStatus}
                      onChange={(e) =>
                        setOperatorsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                [opId]: {
                                  ...prev[opId],
                                  availabilityStatus: e.target.value as 'available' | 'unavailable',
                                },
                              }
                            : prev
                        )
                      }
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                    >
                      <option value="available">Available</option>
                      <option value="unavailable">Unavailable</option>
                    </select>
                  </div>

                  <div className="md:col-span-3 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Min Amount (৳)
                      </span>
                      <input
                        type="number"
                        min={20}
                        value={op.minAmountBdt}
                        onChange={(e) =>
                          setOperatorsDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  [opId]: {
                                    ...prev[opId],
                                    minAmountBdt: Number(e.target.value) || 20,
                                  },
                                }
                              : prev
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums font-bold"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        Max Amount (৳, Optional)
                      </span>
                      <input
                        type="number"
                        min={20}
                        placeholder="No fixed limit"
                        value={op.maxAmountBdt ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          setOperatorsDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  [opId]: {
                                    ...prev[opId],
                                    maxAmountBdt: raw === '' ? null : Number(raw),
                                  },
                                }
                              : prev
                          );
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums font-bold placeholder:font-sans placeholder:font-normal placeholder:text-[11px]"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-2 flex flex-col gap-1 text-xs">
                    <span className="text-[10px] font-bold text-slate-500">Supported Types</span>
                    {(['prepaid', 'postpaid'] as MobileRechargeType[]).map((type) => {
                      const checked = op.supportedTypes.includes(type);
                      return (
                        <label key={type} className="inline-flex items-center gap-1.5 font-semibold cursor-pointer capitalize">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setOperatorsDraft((prev) => {
                                if (!prev) return prev;
                                const curr = prev[opId].supportedTypes;
                                const next = e.target.checked
                                  ? Array.from(new Set([...curr, type]))
                                  : curr.filter((t) => t !== type);
                                return {
                                  ...prev,
                                  [opId]: { ...prev[opId], supportedTypes: next },
                                };
                              })
                            }
                          />
                          {type}
                        </label>
                      );
                    })}
                  </div>

                  <div className="md:col-span-2 text-xs">
                    <span className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      Operator API Code
                    </span>
                    <input
                      type="text"
                      value={op.apiOperatorCode}
                      onChange={(e) =>
                        setOperatorsDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                [opId]: { ...prev[opId], apiOperatorCode: e.target.value },
                              }
                            : prev
                        )
                      }
                      placeholder={op.shortCode}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 1B: PROMOTIONAL BANNER & REGULAR OFFERS */}
      {subTab === 'banner_offers' && (
        <div className="space-y-6">
          {/* Promotional Banner Settings */}
          <form
            onSubmit={handleSaveBanner}
            className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-[#064E3B]" />
                  Mobile Recharge Promotional Banner
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  মোবাইল রিচার্জ পেজের উপরের ব্যানারের শিরোনাম, বিবরণ, গ্রেডিয়েন্ট অথবা কাস্টম ইমেজ নিয়ন্ত্রণ করুন।
                </p>
              </div>
              <button
                type="submit"
                disabled={savingBanner}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs font-bold disabled:opacity-60"
              >
                {savingBanner ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Banner
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-bold text-slate-900">Show Promotional Banner</span>
                <input
                  type="checkbox"
                  checked={bannerDraft.enabled}
                  onChange={(e) => setBannerDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
                  className="w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-bold text-slate-900">Use Orange-Yellow Gradient Banner</span>
                <input
                  type="checkbox"
                  checked={bannerDraft.useGradient}
                  onChange={(e) =>
                    setBannerDraft((prev) => ({ ...prev, useGradient: e.target.checked }))
                  }
                  className="w-4 h-4"
                />
              </label>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Banner Title (Bangla)</label>
                <input
                  type="text"
                  value={bannerDraft.titleBn}
                  onChange={(e) => setBannerDraft((prev) => ({ ...prev, titleBn: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Badge Label (Optional)</label>
                <input
                  type="text"
                  value={bannerDraft.badgeBn}
                  onChange={(e) => setBannerDraft((prev) => ({ ...prev, badgeBn: e.target.value }))}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">Subtitle / Description</label>
                <input
                  type="text"
                  value={bannerDraft.subtitleBn}
                  onChange={(e) =>
                    setBannerDraft((prev) => ({ ...prev, subtitleBn: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white"
                />
              </div>

              <div className="md:col-span-2 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block font-bold text-slate-700">
                    Promotional Banner Image URL or Local Asset Path (used when Gradient toggle is off)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setBannerDraft((prev) => ({
                        ...prev,
                        enabled: true,
                        imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
                        useGradient: false,
                      }))
                    }
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#064E3B] font-bold"
                  >
                    Use Official Uploaded Banner
                  </button>
                </div>
                <input
                  type="text"
                  value={bannerDraft.imageUrl}
                  onChange={(e) =>
                    setBannerDraft((prev) => ({ ...prev, imageUrl: e.target.value }))
                  }
                  placeholder="/assets/aistudio/1794561035957_9bf7fb3c.jpg or https://..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono"
                />
                {bannerDraft.imageUrl && !bannerDraft.useGradient && (
                  <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50 max-w-lg">
                    <img
                      src={bannerDraft.imageUrl}
                      alt="Promotional Banner Preview"
                      className="w-full h-auto block"
                    />
                  </div>
                )}
              </div>
            </div>
          </form>

          {/* Regular Offers Management */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
            <div className="border-b border-slate-100 pb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Gift className="w-4 h-4 text-[#064E3B]" />
                  Regular Offers Management (নিয়মিত অফার)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  শুধুমাত্র অ্যাডমিন কর্তৃক Published করা অফারগুলো রিসেলারদের “নিয়মিত অফার” ট্যাবে প্রদর্শিত হবে।
                </p>
              </div>
              {editingOfferId && (
                <button
                  type="button"
                  onClick={resetOfferForm}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700"
                >
                  Cancel Edit / New Offer
                </button>
              )}
            </div>

            <form onSubmit={handleSaveOffer} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4 text-xs">
              <div className="font-bold text-slate-900">
                {editingOfferId ? `Editing Offer: ${editingOfferId}` : 'Add New Regular Offer'}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">Offer Title *</label>
                  <input
                    type="text"
                    required
                    value={offerTitle}
                    onChange={(e) => setOfferTitle(e.target.value)}
                    placeholder="যেমন: ২০০ টাকা রিচার্জে বিশেষ ক্যাশব্যাক"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Operator *</label>
                  <select
                    value={offerOperatorId}
                    onChange={(e) => setOfferOperatorId(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="all">All Operators (সকল অপারেটর)</option>
                    {OPERATOR_IDS.map((id) => (
                      <option key={id} value={id}>
                        {settings?.operators?.[id]?.nameEn || id}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Exact Amount (৳, Optional)</label>
                  <input
                    type="number"
                    min={20}
                    value={offerAmountInput}
                    onChange={(e) => setOfferAmountInput(e.target.value)}
                    placeholder="e.g. 200"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Min Eligible (৳, Optional)</label>
                  <input
                    type="number"
                    min={20}
                    value={offerMinInput}
                    onChange={(e) => setOfferMinInput(e.target.value)}
                    placeholder="e.g. 100"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Max Eligible (৳, Optional)</label>
                  <input
                    type="number"
                    min={20}
                    value={offerMaxInput}
                    onChange={(e) => setOfferMaxInput(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">
                    Cashback / Benefit Description *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={offerBenefit}
                    onChange={(e) => setOfferBenefit(e.target.value)}
                    placeholder="অফারের সুবিধা ও শর্তাবলি লিখুন..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Validity Period Text *</label>
                  <input
                    type="text"
                    required
                    value={offerValidity}
                    onChange={(e) => setOfferValidity(e.target.value)}
                    placeholder="যেমন: ৩০ দিন মেয়াদ"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Expires At (Optional)</label>
                  <input
                    type="datetime-local"
                    value={offerExpiresAt}
                    onChange={(e) => setOfferExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Offer Image URL (Optional)</label>
                  <input
                    type="url"
                    value={offerImageUrl}
                    onChange={(e) => setOfferImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Offer Status</label>
                  <select
                    value={offerStatus}
                    onChange={(e) => setOfferStatus(e.target.value as 'active' | 'expired')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="active">Active</option>
                    <option value="expired">Expired</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Publication Status</label>
                  <select
                    value={offerPubStatus}
                    onChange={(e) => setOfferPubStatus(e.target.value as 'published' | 'draft')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="published">Published (Visible to Resellers)</option>
                    <option value="draft">Draft (Hidden / Unpublished)</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={savingOffer}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white font-bold disabled:opacity-60"
                  >
                    {savingOffer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    {editingOfferId ? 'Update Offer' : 'Save Offer'}
                  </button>
                </div>
              </div>
            </form>

            {offers.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                এখনো কোনো নিয়মিত অফার তৈরি করা হয়নি।
              </div>
            ) : (
              <div className="space-y-3">
                {offers.map((offer) => (
                  <div
                    key={offer.offerId}
                    className="rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900">{offer.title}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-slate-700">
                          {offer.operatorId.toUpperCase()}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold border ${
                            offer.publicationStatus === 'published'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {offer.publicationStatus.toUpperCase()}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold border ${
                            offer.status === 'active'
                              ? 'bg-sky-50 text-sky-800 border-sky-200'
                              : 'bg-slate-100 text-slate-600 border-slate-300'
                          }`}
                        >
                          {offer.status.toUpperCase()}
                        </span>
                      </div>
                      <p className="text-slate-600">{offer.benefitDescription}</p>
                      <div className="text-[11px] text-slate-500">
                        Validity: {offer.validityText}
                        {offer.amountBdt != null ? ` · Amount: ${formatExactRechargeBdt(offer.amountBdt)}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleOfferPublication(offer)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-800"
                      >
                        {offer.publicationStatus === 'published' ? 'Unpublish' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditOffer(offer)}
                        className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
                        title="Edit Offer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteOffer(offer.offerId)}
                        className="p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                        title="Delete Offer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: COMMISSION SETTINGS */}
      {subTab === 'commission' && (
        <form
          onSubmit={handleSaveCommission}
          className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-6 max-w-3xl"
        >
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-base font-bold text-slate-900">
              Reseller Mobile Recharge Commission Settings
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ডিফল্ট রিসেলার কমিশন ২% (প্রতি ৳১,০০০ রিচার্জে ৳২০)। এখানে পরিবর্তন করলে শুধুমাত্র ভবিষ্যতের নতুন রিচার্জ অর্ডারে প্রযোজ্য হবে।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs sm:text-sm">
            <label className="flex items-center justify-between p-4 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <div>
                <span className="font-bold text-slate-900 block">Enable Recharge Commission</span>
                <span className="text-xs text-slate-500">সফল রিচার্জে মূল ওয়ালেটে কমিশন ক্রেডিট চালু রাখুন</span>
              </div>
              <input
                type="checkbox"
                checked={commissionEnabled}
                onChange={(e) => setCommissionEnabled(e.target.checked)}
                className="w-5 h-5 rounded text-[#064E3B]"
              />
            </label>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
              <label htmlFor="admin-recharge-commission-pct" className="font-bold text-slate-900 block">
                Commission Percentage (%)
              </label>
              <input
                id="admin-recharge-commission-pct"
                type="number"
                min={0}
                max={25}
                step="0.1"
                value={commissionPercentInput}
                onChange={(e) => setCommissionPercentInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono tabular-nums font-bold text-slate-900"
              />
              <span className="text-[11px] text-slate-500 block">অনুমোদিত সীমা: ০% থেকে ২৫%</span>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={commissionAllOperators}
              onChange={(e) => setCommissionAllOperators(e.target.checked)}
            />
            Apply uniformly across all enabled operators (সকল সক্রিয় অপারেটরে প্রযোজ্য)
          </label>

          {/* Commission Preview Examples */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#064E3B]">
              Live Commission Calculation Preview ({commissionEnabled ? `${parsedPct}%` : 'Disabled'})
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              {[20, 50, 100, 500, 1000].map((sample) => {
                const earned = commissionEnabled
                  ? Math.round(((sample * parsedPct) / 100) * 100) / 100
                  : 0;
                return (
                  <div key={sample} className="bg-white rounded-lg border border-emerald-200 p-2.5">
                    <div className="text-slate-500 font-mono">৳{sample} Recharge</div>
                    <div className="font-mono font-extrabold text-[#064E3B] mt-0.5">
                      +{formatExactRechargeBdt(earned)}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-emerald-900">
              Historical Policy: Commission rate updates apply strictly to NEW eligible orders. Previously settled or credited commissions remain immutable in the ledger.
            </p>
          </div>

          <button
            type="submit"
            disabled={savingCommission}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs sm:text-sm font-bold disabled:opacity-60"
          >
            {savingCommission ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Commission Settings
          </button>
        </form>
      )}

      {/* SUB-TAB 3: RECHARGE API CONFIGURATION */}
      {subTab === 'api_config' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#064E3B]" />
                  Mobile Recharge API Gateway Configuration
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ক্রেডেনশিয়াল শুধুমাত্র সার্ভার-সাইড AES-256-GCM এনক্রিপ্টেড ভল্টে সংরক্ষিত থাকে এবং ব্রাউজার বা পাবলিক ডাটাবেসে কখনোই উন্মুক্ত হয় না।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={testingApi}
                  onClick={() => void handleTestApiConnection()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 disabled:opacity-60"
                >
                  {testingApi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5 text-[#064E3B]" />}
                  Test Connection
                </button>
                <button
                  type="button"
                  disabled={savingApi}
                  onClick={() => void handleSaveApiConfig(!apiEnabled)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border ${
                    apiEnabled
                      ? 'bg-rose-50 border-rose-200 text-rose-800 hover:bg-rose-100'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  {apiEnabled ? 'Disable API' : 'Connect / Enable API'}
                </button>
              </div>
            </div>

            {(!apiMetadata || apiMetadata.connectionStatus === 'not_configured') && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-start gap-2.5 text-xs text-slate-700">
                <Server className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900">API এখনো সংযুক্ত করা হয়নি:</strong> সিস্টেম বর্তমানে নিরাপদভাবে <strong>Manual Recharge Mode</strong>-এ চালু আছে। ভবিষ্যতে রিচার্জ API পেলে নিচের ফর্মে আসল Provider তথ্য ও Credentials বসিয়ে <strong>Save</strong> ও <strong>Test Connection</strong> করে Automatic Mode চালু করতে পারবেন।
                </span>
              </div>
            )}

            {!isSuperAdmin && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Super Admin Credential Protection:</strong> আপনি অনুমোদিত অ্যাডমিন হিসেবে কানেকশন স্ট্যাটাস ও সেটিংস দেখতে পারবেন, তবে সংবেদনশীল API Key / API Secret / Username পরিবর্তন বা সংরক্ষণ শুধুমাত্র অফিসিয়াল Super Admin করতে পারবেন।
                </span>
              </div>
            )}

            {/* Status Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Connection Status</span>
                <span className="font-mono font-bold text-slate-900 mt-0.5 block">
                  {apiMetadata?.connectionStatus || 'not_configured'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Last Connection Test</span>
                <span className="font-mono font-semibold text-slate-900 mt-0.5 block">
                  {apiMetadata?.lastConnectionTestAt
                    ? formatDateTimeShort(apiMetadata.lastConnectionTestAt)
                    : 'Not tested yet'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Last Test Result</span>
                <span className="font-medium text-slate-800 mt-0.5 block line-clamp-2">
                  {apiMetadata?.lastConnectionTestMessage || 'No API configured yet (Manual Mode Active)'}
                </span>
              </div>
            </div>

            {/* Form Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">API Provider Name</label>
                <input
                  type="text"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  placeholder="Enter Recharge API Provider Name"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">API Base URL</label>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.your-recharge-provider.example"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">API Endpoint / Path</label>
                <input
                  type="text"
                  value={endpointPath}
                  onChange={(e) => setEndpointPath(e.target.value)}
                  placeholder="/api/v1/recharge"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">API Version</label>
                  <input
                    type="text"
                    value={apiVersion}
                    onChange={(e) => setApiVersion(e.target.value)}
                    placeholder="v1"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Environment Mode</label>
                  <select
                    value={apiMode}
                    onChange={(e) => setApiMode(e.target.value as 'sandbox' | 'live')}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-bold text-slate-900"
                  >
                    <option value="sandbox">Sandbox</option>
                    <option value="live">Live</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Authentication Method (Auth Type)</label>
                <select
                  value={authType}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setAuthType(e.target.value as MobileRechargeAuthType)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-900 disabled:bg-slate-100"
                >
                  <option value="header_key">Header API Key + Secret (X-API-Key / X-API-Secret)</option>
                  <option value="bearer_token">Bearer Token (Authorization: Bearer &lt;API Key&gt;)</option>
                  <option value="basic_auth">HTTP Basic Auth (Username + Secret/Key)</option>
                  <option value="body_credentials">JSON Body Credentials (apiKey / apiSecret / username)</option>
                </select>
              </div>

              {authType === 'header_key' ? (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Custom Auth Header Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={authHeaderName}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setAuthHeaderName(e.target.value)}
                    placeholder="X-API-Key (ফাঁকা রাখলে X-API-Key ব্যবহৃত হবে)"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-slate-900 disabled:bg-slate-100"
                  />
                </div>
              ) : (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Provider Callback / Webhook URL (HMAC Verified)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/mobile-recharge/callback`}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-700"
                  />
                </div>
              )}
            </div>

            {authType === 'header_key' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-800 block">
                    Provider Webhook Callback URL (ভবিষ্যৎ Automatic API-এর জন্য):
                  </span>
                  <span className="text-[11px] text-slate-500">
                    HMAC-SHA256 সিগনেচার (X-Recharge-Signature / API Secret) সহ অটোমেটিক স্ট্যাটাস আপডেট গ্রহণ করে।
                  </span>
                </div>
                <code className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] text-slate-800 select-all shrink-0">
                  {`${typeof window !== 'undefined' ? window.location.origin : ''}/api/mobile-recharge/callback`}
                </code>
              </div>
            )}

            {/* Credentials Section (Write-only, Masked Preview) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#064E3B]" />
                  Encrypted Credentials (Write-only — Masked Preview Only)
                </span>
                <button
                  type="button"
                  onClick={() => setShowSecretsInput((s) => !s)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  {showSecretsInput ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showSecretsInput ? 'Hide Input' : 'Show Input'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    API Key{' '}
                    {apiMetadata?.hasApiKey && (
                      <span className="font-mono text-emerald-700">
                        ({apiMetadata.maskedApiKey})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecretsInput ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      apiMetadata?.hasApiKey ? 'নতুন API Key দিন (অপরিবর্তিত রাখতে খালি রাখুন)' : 'Enter API Key'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    API Secret{' '}
                    {apiMetadata?.hasApiSecret && (
                      <span className="font-mono text-emerald-700">
                        ({apiMetadata.maskedApiSecret})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecretsInput ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={apiSecretInput}
                    onChange={(e) => setApiSecretInput(e.target.value)}
                    placeholder={
                      apiMetadata?.hasApiSecret
                        ? 'নতুন API Secret দিন (অপরিবর্তিত রাখতে খালি রাখুন)'
                        : 'Enter API Secret'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Username / Account ID{' '}
                    {apiMetadata?.hasUsername && (
                      <span className="font-mono text-emerald-700">
                        ({apiMetadata.maskedUsername})
                      </span>
                    )}
                  </label>
                  <input
                    type={showSecretsInput ? 'text' : 'password'}
                    disabled={!isSuperAdmin}
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder={
                      apiMetadata?.hasUsername ? 'নতুন Username দিন' : 'Enter Username / Account ID'
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono disabled:bg-slate-100"
                  />
                </div>
              </div>
            </div>

            {/* Operator API Code / Endpoint Mapping */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-900">
                Operator-Specific API Code & Endpoint Mapping (GP, Robi, Airtel, Banglalink, Teletalk)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {OPERATOR_IDS.map((opId) => {
                  const mapping = operatorMappingsDraft[opId];
                  const opLabel = settings?.operators?.[opId]?.nameEn || opId.toUpperCase();
                  return (
                    <div key={opId} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                      <div className="font-bold text-slate-900">{opLabel}</div>
                      <input
                        type="text"
                        value={mapping.apiOperatorCode}
                        onChange={(e) =>
                          setOperatorMappingsDraft((prev) => ({
                            ...prev,
                            [opId]: { ...prev[opId], apiOperatorCode: e.target.value },
                          }))
                        }
                        placeholder="Operator API Code"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                      />
                      <input
                        type="text"
                        value={mapping.endpointPathOverride}
                        onChange={(e) =>
                          setOperatorMappingsDraft((prev) => ({
                            ...prev,
                            [opId]: { ...prev[opId], endpointPathOverride: e.target.value },
                          }))
                        }
                        placeholder="Optional endpoint override"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={apiEnabled}
                  onChange={(e) => setApiEnabled(e.target.checked)}
                />
                API Enabled for Live/Sandbox Recharge Submissions
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {isSuperAdmin && (apiMetadata?.hasApiKey || apiMetadata?.hasApiSecret) && (
                  <button
                    type="button"
                    disabled={savingApi}
                    onClick={() => void handleClearCredentials()}
                    className="px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold"
                  >
                    Clear Stored Credentials
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingApi}
                  onClick={() => void handleSaveApiConfig()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs sm:text-sm font-bold disabled:opacity-60"
                >
                  {savingApi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Configuration
                </button>
              </div>
            </div>
          </div>

          {/* Audit Trail */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h4 className="text-sm font-bold text-slate-900">
              Recent Mobile Recharge Configuration & Order Audit Logs
            </h4>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500">এখনো কোনো অডিট লগ রেকর্ড হয়নি।</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {auditLogs.slice(0, 15).map((log) => (
                  <div key={log.logId} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <span className="font-mono font-bold text-slate-800">{log.actionType}</span>
                      <span className="text-slate-600 ml-2">{log.summary}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 shrink-0">
                      {log.actorEmail} · {formatDateTimeShort(log.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: RECHARGE ORDER MANAGEMENT */}
      {subTab === 'orders' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
          <div className="border-b border-slate-100 pb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Recharge Orders Management (পেন্ডিং, প্রসেসিং, সম্পন্ন ও বাতিলকৃত অনুরোধ)
              </h3>
              <p className="text-xs text-slate-500">
                অর্ডারটি ওপেন করে বাইরে থেকে রিচার্জ সম্পন্ন করার পর <strong>Completed</strong> মার্ক করুন — কমিশন স্বয়ংক্রিয়ভাবে Main Reseller Wallet-এ যুক্ত হবে।
              </p>
            </div>
          </div>

          {/* Queue Status Filter Tabs */}
          <div className="flex flex-wrap gap-2 text-xs">
            {(
              [
                { id: 'pending', label: `Pending (${queueCounts.pending})` },
                { id: 'processing', label: `Processing (${queueCounts.processing})` },
                { id: 'completed_group', label: `Completed (${queueCounts.completed_group})` },
                { id: 'failed_cancelled', label: `Failed & Cancelled (${queueCounts.failed_cancelled})` },
                { id: 'refunded', label: `Refunded (${queueCounts.refunded})` },
                { id: 'all', label: `All Orders (${queueCounts.all})` },
              ] as Array<{ id: OrderQueueFilter; label: string }>
            ).map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setQueueFilter(q.id)}
                className={`px-3 py-1.5 rounded-lg font-bold border transition-colors ${
                  queueFilter === q.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>

          {/* Search & Date Filter Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterOrderId}
                onChange={(e) => setFilterOrderId(e.target.value)}
                placeholder="Order ID..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <input
              type="text"
              value={filterReseller}
              onChange={(e) => setFilterReseller(e.target.value)}
              placeholder="Reseller name / email..."
              className="px-3 py-2 rounded-lg border border-slate-300"
            />
            <input
              type="text"
              value={filterMobile}
              onChange={(e) => setFilterMobile(e.target.value)}
              placeholder="Mobile number..."
              className="px-3 py-2 rounded-lg border border-slate-300 font-mono"
            />
            <select
              value={filterOperator}
              onChange={(e) => setFilterOperator(e.target.value as any)}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All Operators</option>
              {OPERATOR_IDS.map((id) => (
                <option key={id} value={id}>
                  {settings?.operators?.[id]?.nameEn || id}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1">
              <input
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="px-2 py-2 rounded-lg border border-slate-300 text-[11px]"
              />
              <input
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="px-2 py-2 rounded-lg border border-slate-300 text-[11px]"
              />
            </div>
          </div>

          {/* Orders Table */}
          {filteredOrders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              নির্বাচিত ফিল্টারে কোনো মোবাইল রিচার্জ অর্ডার পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-[11px] uppercase">
                    <th className="py-3 px-3">Order & Mode</th>
                    <th className="py-3 px-3">Reseller</th>
                    <th className="py-3 px-3">Operator & Number</th>
                    <th className="py-3 px-3 text-right">Amount / Comm.</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Ref / Txn ID</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((ord) => (
                    <tr key={ord.orderId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 align-top">
                        <div className="font-mono font-bold text-slate-900">{ord.orderId}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {formatDateTimeShort(ord.createdAt)} · {(ord.fulfillmentMode || 'manual').toUpperCase()}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-slate-900">{ord.ownerName}</div>
                        <div className="text-[11px] text-slate-500">{ord.ownerEmail}</div>
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-bold text-slate-900">
                          {ord.operatorNameEn} ({ord.rechargeType})
                        </div>
                        <div className="font-mono text-slate-700">{ord.mobileNumber}</div>
                      </td>
                      <td className="py-3 px-3 align-top text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-900">{formatExactRechargeBdt(ord.amountBdt)}</div>
                        <div className="text-[11px] text-[#064E3B] font-semibold">
                          Comm: {formatExactRechargeBdt(ord.commissionAmountBdt)} ({ord.commissionRatePercentSnapshot}%)
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {ord.commissionReversed
                            ? 'Reversed'
                            : ord.commissionCredited
                              ? 'Credited to Wallet'
                              : 'Not Credited'}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-bold uppercase ${
                            STATUS_BADGE_CLS[ord.status]
                          }`}
                        >
                          {ord.status}
                        </span>
                        <div className="text-[11px] text-slate-600">
                          {ord.providerResponseStatus || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top font-mono text-[11px] text-slate-700">
                        {ord.providerTransactionId || '—'}
                      </td>
                      <td className="py-3 px-3 align-top text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrderModal(ord);
                            setReconcileRefId(ord.providerTransactionId || '');
                            setReconcileNote(ord.adminNote || '');
                          }}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-800"
                        >
                          Open / Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 5: DEDICATED ADMIN AUDIT LOGS */}
      {subTab === 'audit_logs' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              Mobile Recharge Admin Audit Logs
            </h3>
            <p className="text-xs text-slate-500">
              প্রতিটি অর্ডার কমপ্লিশন, বাতিলকরণ, মোড পরিবর্তন, কমিশন ও API কনফিগারেশন কার্যক্রমের Admin UID ও সময়সূচি।
            </p>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">এখনো কোনো অডিট লগ রেকর্ড হয়নি।</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {auditLogs.map((log) => (
                <div key={log.logId} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-slate-800 text-[11px]">
                        {log.actionType}
                      </span>
                      <span className="font-semibold text-slate-900">{log.summary}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      Admin UID: {log.actorUid} · Email: {log.actorEmail} · Target: {log.targetId}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 shrink-0">
                    {formatDateTimeShort(log.createdAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Order Details & Manual Completion / Reconciliation Modal (Read-only on open) */}
      {selectedOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  Recharge Order Details & Manual Fulfillment
                </h4>
                <p className="font-mono text-slate-500">
                  {selectedOrderModal.orderId} · Mode: {(selectedOrderModal.fulfillmentMode || 'manual').toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-slate-500 block">Reseller Details</span>
                <span className="font-bold text-slate-900 block">{selectedOrderModal.ownerName}</span>
                <span className="text-[11px] text-slate-600 font-mono">
                  {selectedOrderModal.ownerEmail} ({selectedOrderModal.ownerUid})
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Operator / Number / Type</span>
                <span className="font-bold text-slate-900 block">
                  {selectedOrderModal.operatorNameEn} ({selectedOrderModal.rechargeType.toUpperCase()})
                </span>
                <span className="font-mono font-extrabold text-sm text-[#064E3B]">
                  {selectedOrderModal.mobileNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Recharge Amount & Commission</span>
                <span className="font-mono font-extrabold text-sm text-slate-900">
                  {formatExactRechargeBdt(selectedOrderModal.amountBdt)}
                </span>{' '}
                ·{' '}
                <span className="font-mono font-bold text-[#064E3B]">
                  Comm: +{formatExactRechargeBdt(selectedOrderModal.commissionAmountBdt)} (
                  {selectedOrderModal.commissionRatePercentSnapshot}%)
                </span>
                <div className="text-[11px] text-slate-600 mt-1">
                  Wallet Payment:{' '}
                  <strong className="font-mono uppercase">
                    {selectedOrderModal.walletPaymentStatus || 'reserved'}
                  </strong>
                  {selectedOrderModal.walletHoldTxnId ? ` · Hold: ${selectedOrderModal.walletHoldTxnId}` : ''}
                  {selectedOrderModal.walletFinalizeTxnId ? ` · Finalize: ${selectedOrderModal.walletFinalizeTxnId}` : ''}
                  {selectedOrderModal.walletRefundTxnId ? ` · Refund: ${selectedOrderModal.walletRefundTxnId}` : ''}
                </div>
              </div>
              <div>
                <span className="text-slate-500 block">Submitted Time & Current Status</span>
                <span className="font-mono text-slate-800 block">
                  {formatDateTimeShort(selectedOrderModal.createdAt)}
                </span>
                <span
                  className={`inline-block mt-1 px-2 py-0.5 rounded border text-[11px] font-bold uppercase ${
                    STATUS_BADGE_CLS[selectedOrderModal.status]
                  }`}
                >
                  {selectedOrderModal.status}
                </span>
              </div>
            </div>

            {selectedOrderModal.failureOrCancelReason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                <strong>Failure / Cancellation Reason:</strong> {selectedOrderModal.failureOrCancelReason}
              </div>
            )}

            {/* Status History */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <div className="font-bold text-slate-900">Status History</div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {(selectedOrderModal.statusHistory || []).map((ev) => (
                  <div key={ev.eventId} className="flex items-start justify-between gap-2 text-[11px] border-b border-slate-100 pb-1 last:border-b-0">
                    <div>
                      <span className="font-mono font-bold uppercase text-slate-800">{ev.status}</span>
                      <span className="text-slate-600 ml-1.5">{ev.note}</span>
                    </div>
                    <span className="font-mono text-slate-400 shrink-0">
                      {formatDateTimeShort(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Wallet & Admin Completion Notice */}
            {selectedOrderModal.commissionCredited && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-start gap-2 text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
                <span>
                  Commission <strong>{formatExactRechargeBdt(selectedOrderModal.commissionAmountBdt)}</strong> credited once to Main Reseller Wallet (Ledger: <code>{selectedOrderModal.commissionWalletTxnId}</code>
                  {selectedOrderModal.completedByAdminEmail ? ` · Completed by ${selectedOrderModal.completedByAdminEmail}` : ''}).
                </span>
              </div>
            )}

            {(selectedOrderModal.fulfillmentMode || 'manual') === 'automatic' &&
              !selectedOrderModal.providerResponseVerified && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex items-start gap-2 text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="block">
                      এটি Automatic API অর্ডার এবং প্রোভাইডার API থেকে চূড়ান্ত কনফার্মেশন এখনো আসেনি।
                      {selectedOrderModal.providerResponseStatus
                        ? ` (${selectedOrderModal.providerResponseStatus}${selectedOrderModal.providerResponseMessage ? ` — ${selectedOrderModal.providerResponseMessage}` : ''})`
                        : ''}
                    </span>
                    {(selectedOrderModal.status === 'pending' ||
                      selectedOrderModal.status === 'processing') && (
                      <span className="block text-[11px] text-amber-800">
                        যদি API কল ব্যর্থ বা আটকে যায়, তবে আপনি চাইলে নিচে কারণ/নোট লিখে{' '}
                        <strong>Manual Processing Fallback</strong> দিয়ে অর্ডারটি Completed করতে পারেন অথবা Failed/Cancelled করে টাকা রিফান্ড করতে পারেন।
                      </span>
                    )}
                  </div>
                </div>
              )}

            {/* Action Inputs */}
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Optional Provider / Manual Transaction Reference ID
                </label>
                <input
                  type="text"
                  value={reconcileRefId}
                  onChange={(e) => setReconcileRefId(e.target.value)}
                  placeholder="যেমন: BKASH-98123 / GP-TXN-4455 (ঐচ্ছিক)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Internal Admin Note / Failure or Cancellation Reason
                </label>
                <textarea
                  rows={2}
                  value={reconcileNote}
                  onChange={(e) => setReconcileNote(e.target.value)}
                  placeholder="রিচার্জ সম্পন্ন করার নোট অথবা ব্যর্থ/বাতিল করার কারণ লিখুন..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                />
              </div>
            </div>

            {(isStaleSnapshot || firestoreStatus !== 'connected') && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-start gap-2 text-amber-950 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Financial Write Protection Active:</strong> ফায়ারস্টোর কোটা বা সংযোগ বিঘ্নিত থাকায় (Cached Snapshot Mode) অর্ডার Completed, Failed বা Refund করা সাময়িকভাবে ব্লক করা হয়েছে। ফায়ারস্টোর কোটা স্বাভাবিক হলে পুনরায় চেষ্টা করুন।
                </span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap gap-2">
                {((selectedOrderModal.fulfillmentMode || 'manual') === 'manual' ||
                  selectedOrderModal.providerResponseVerified) &&
                  selectedOrderModal.status !== 'completed' &&
                  selectedOrderModal.status !== 'successful' &&
                  selectedOrderModal.status !== 'failed' &&
                  selectedOrderModal.status !== 'cancelled' &&
                  selectedOrderModal.status !== 'refunded' && (
                    <button
                      type="button"
                      disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                      onClick={() => void handleUpdateOrderStatus('completed')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white font-bold disabled:opacity-60"
                    >
                      {reconcilingOrder ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Mark Completed (+{formatExactRechargeBdt(selectedOrderModal.commissionAmountBdt)})
                    </button>
                  )}

                {(selectedOrderModal.fulfillmentMode || 'manual') === 'automatic' &&
                  !selectedOrderModal.providerResponseVerified &&
                  (selectedOrderModal.status === 'pending' ||
                    selectedOrderModal.status === 'processing') && (
                    <button
                      type="button"
                      disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                      onClick={() => void handleUpdateOrderStatus('completed', true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-60"
                    >
                      {reconcilingOrder ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Complete via Manual Processing Fallback (+
                      {formatExactRechargeBdt(selectedOrderModal.commissionAmountBdt)})
                    </button>
                  )}

                {selectedOrderModal.status === 'pending' && (
                  <button
                    type="button"
                    disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                    onClick={() => void handleUpdateOrderStatus('processing')}
                    className="px-3.5 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 font-bold disabled:opacity-60"
                  >
                    Mark Processing
                  </button>
                )}

                {(selectedOrderModal.status === 'pending' || selectedOrderModal.status === 'processing') && (
                  <>
                    <button
                      type="button"
                      disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                      onClick={() => void handleUpdateOrderStatus('failed')}
                      className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold disabled:opacity-60"
                    >
                      Mark Failed
                    </button>
                    <button
                      type="button"
                      disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                      onClick={() => void handleUpdateOrderStatus('cancelled')}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold disabled:opacity-60"
                    >
                      Cancel Order
                    </button>
                  </>
                )}

                {(selectedOrderModal.status === 'completed' || selectedOrderModal.status === 'successful') &&
                  !selectedOrderModal.commissionReversed && (
                    <button
                      type="button"
                      disabled={reconcilingOrder || isStaleSnapshot || firestoreStatus !== 'connected'}
                      onClick={() => void handleUpdateOrderStatus('refunded')}
                      className="px-3.5 py-2 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-900 font-bold disabled:opacity-60"
                    >
                      Refund & Reverse Commission
                    </button>
                  )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedOrderModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
