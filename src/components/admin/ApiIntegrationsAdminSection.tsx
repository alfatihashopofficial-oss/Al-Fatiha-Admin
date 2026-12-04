import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  CreditCard,
  Truck,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  ExternalLink,
  Server,
  Lock,
  FlaskConical,
  Send,
  Search,
  Terminal,
  Loader2,
  Info,
  KeyRound,
  PackageCheck,
  Save,
  Trash2,
  Eye,
  EyeOff,
  Power,
  Plus,
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import { OrderRecord } from '../../types/commerce';
import {
  ApiIntegrationsStatusResponse,
  AutomatedProviderConnectionStatus,
  AutomatedProviderView,
  fetchApiIntegrationsStatus,
  fetchAutomatedProvidersConfig,
  adminSaveAndConnectProvider,
  adminTestAutomatedProvider,
  adminToggleAutomatedProvider,
  adminDeleteProviderCredentials,
  initiateSslCommerzPaymentSession,
  adminBookCourierParcelForOrder,
  adminSyncCourierTrackingForOrder,
} from '../../services/orderSystemService';

interface ApiIntegrationsAdminSectionProps {
  orders: OrderRecord[];
  onNotify?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onFeedback?: (type: 'success' | 'error', message: string) => void;
}

function getStatusBadgeClasses(status: AutomatedProviderConnectionStatus): string {
  switch (status) {
    case 'Live Connected':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'Sandbox Connected':
      return 'bg-teal-100 text-teal-900 border-teal-300';
    case 'Authenticating':
      return 'bg-sky-100 text-sky-900 border-sky-300 animate-pulse';
    case 'Manual Action Required':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'Permission Required':
      return 'bg-orange-100 text-orange-900 border-orange-300';
    case 'Credentials Saved':
      return 'bg-indigo-100 text-indigo-900 border-indigo-300';
    case 'Connection Failed':
      return 'bg-rose-100 text-rose-900 border-rose-300';
    case 'Disabled':
      return 'bg-slate-200 text-slate-700 border-slate-300';
    case 'Not Configured':
    default:
      return 'bg-slate-100 text-slate-600 border-slate-300';
  }
}

export const ApiIntegrationsAdminSection: React.FC<ApiIntegrationsAdminSectionProps> = ({
  orders,
  onNotify,
  onFeedback,
}) => {
  const notifyUser = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'info') => {
      onNotify?.(message, type);
      onFeedback?.(type === 'error' ? 'error' : 'success', message);
    },
    [onNotify, onFeedback]
  );
  const [statusData, setStatusData] = useState<ApiIntegrationsStatusResponse | null>(null);
  const [providers, setProviders] = useState<AutomatedProviderView[]>([]);
  const [firebaseProjectInfo, setFirebaseProjectInfo] = useState<{
    projectId: string;
    databaseId: string;
  }>({
    projectId: 'imagined-garden-1ggh3',
    databaseId: 'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f',
  });
  const [recentLogs, setRecentLogs] = useState<
    Array<{
      timestamp: string;
      provider: string;
      action: string;
      level: 'info' | 'warn' | 'error';
      message: string;
    }>
  >([]);

  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<
    'all' | 'payment' | 'courier'
  >('all');
  const [selectedProviderId, setSelectedProviderId] = useState<string>('sslcommerz');

  // Per-provider credential form state (inputs only hold newly typed values; saved secrets are never sent back in plaintext)
  const [credentialInputs, setCredentialInputs] = useState<
    Record<string, Record<string, string>>
  >({});
  const [environmentInputs, setEnvironmentInputs] = useState<
    Record<string, 'sandbox' | 'live'>
  >({});
  const [baseUrlInputs, setBaseUrlInputs] = useState<Record<string, string>>({});
  const [visibleSecretFields, setVisibleSecretFields] = useState<Record<string, boolean>>({});

  // Action loading states per provider
  const [savingProviderId, setSavingProviderId] = useState<string | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [deletingProviderId, setDeletingProviderId] = useState<string | null>(null);
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);

  // Add custom future provider modal/form
  const [showAddCustomProvider, setShowAddCustomProvider] = useState<boolean>(false);
  const [customProviderId, setCustomProviderId] = useState<string>('');
  const [customProviderName, setCustomProviderName] = useState<string>('');
  const [customProviderCategory, setCustomProviderCategory] = useState<'payment' | 'courier'>(
    'payment'
  );
  const [customProviderEnv, setCustomProviderEnv] = useState<'sandbox' | 'live'>('live');
  const [customProviderBaseUrl, setCustomProviderBaseUrl] = useState<string>('');
  const [customProviderApiKey, setCustomProviderApiKey] = useState<string>('');
  const [customProviderSecretKey, setCustomProviderSecretKey] = useState<string>('');

  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Sandbox Test Payment Session State
  const [selectedTestOrderId, setSelectedTestOrderId] = useState<string>('');
  const [testAmountBdt, setTestAmountBdt] = useState<string>('150');
  const [initiatingTestSession, setInitiatingTestSession] = useState<boolean>(false);
  const [testSessionInfo, setTestSessionInfo] = useState<{
    tranId: string;
    gatewayPageUrl: string;
    environment: 'sandbox' | 'live';
    messageBn: string;
  } | null>(null);

  // Multi-Courier Parcel Booking & Tracking State
  const [selectedCourierProvider, setSelectedCourierProvider] = useState<
    'steadfast' | 'pathao' | 'redx'
  >('steadfast');
  const [selectedCourierOrderId, setSelectedCourierOrderId] = useState<string>('');
  const [parcelNote, setParcelNote] = useState<string>('');
  const [bookingParcel, setBookingParcel] = useState<boolean>(false);
  const [syncingTracking, setSyncingTracking] = useState<boolean>(false);
  const [courierActionFeedback, setCourierActionFeedback] = useState<{
    ok: boolean;
    messageBn: string;
    consignmentId?: string;
    trackingCode?: string;
    courierStatus?: string;
  } | null>(null);

  const loadAllIntegrationsData = useCallback(async () => {
    setLoadingStatus(true);
    const [legacyStatus, automatedRes] = await Promise.all([
      fetchApiIntegrationsStatus(),
      fetchAutomatedProvidersConfig(),
    ]);

    if (legacyStatus) {
      setStatusData(legacyStatus);
    }

    if (automatedRes && automatedRes.providers) {
      setProviders(automatedRes.providers);
      setFirebaseProjectInfo({
        projectId: automatedRes.firebaseProjectId || 'imagined-garden-1ggh3',
        databaseId:
          automatedRes.firestoreDatabaseId ||
          'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f',
      });
      setRecentLogs(automatedRes.recentLogs || []);

      setEnvironmentInputs((prev) => {
        const next = { ...prev };
        for (const p of automatedRes.providers) {
          if (!next[p.providerId]) {
            next[p.providerId] = p.environment;
          }
        }
        return next;
      });

      setBaseUrlInputs((prev) => {
        const next = { ...prev };
        for (const p of automatedRes.providers) {
          if (next[p.providerId] === undefined) {
            next[p.providerId] = p.baseUrl || '';
          }
        }
        return next;
      });
    }
    setLoadingStatus(false);
  }, []);

  useEffect(() => {
    void loadAllIntegrationsData();
  }, [loadAllIntegrationsData]);

  useEffect(() => {
    if (!selectedCourierOrderId && orders.length > 0) {
      setSelectedCourierOrderId(orders[0].orderId);
    }
    if (!selectedTestOrderId && orders.length > 0) {
      setSelectedTestOrderId(orders[0].orderId);
    }
  }, [orders, selectedCourierOrderId, selectedTestOrderId]);

  const handleCopyText = (text: string, label: string) => {
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedField(label);
    notifyUser(`${label} কপি করা হয়েছে`, 'info');
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleCredentialChange = (providerId: string, fieldKey: string, value: string) => {
    setCredentialInputs((prev) => ({
      ...prev,
      [providerId]: {
        ...(prev[providerId] || {}),
        [fieldKey]: value,
      },
    }));
  };

  const handleSaveAndConnect = async (provider: AutomatedProviderView) => {
    const provId = provider.providerId;
    setSavingProviderId(provId);

    // Immediately reflect Authenticating status in UI
    setProviders((prev) =>
      prev.map((p) =>
        p.providerId === provId
          ? {
              ...p,
              connectionStatus: 'Authenticating',
              statusMessageBn:
                'ক্রেডেনশিয়াল সংরক্ষণ করে অফিশিয়াল এপিআই অথেনটিকেশন ও অটো-কনফিগারেশন চালানো হচ্ছে...',
            }
          : p
      )
    );

    const typedCreds = credentialInputs[provId] || {};
    const selectedEnv = environmentInputs[provId] || provider.environment;
    const customBaseUrl = baseUrlInputs[provId]?.trim() || undefined;

    const res = await adminSaveAndConnectProvider({
      providerId: provId,
      category: provider.category,
      displayName: provider.displayName,
      environment: selectedEnv,
      enabled: provider.enabled,
      baseUrl: customBaseUrl,
      credentials: typedCreds,
    });

    if (res.provider) {
      setProviders((prev) =>
        prev.map((p) => (p.providerId === provId ? res.provider! : p))
      );
      // Clear secret inputs from memory after saving so secrets are never left in DOM state
      setCredentialInputs((prev) => ({
        ...prev,
        [provId]: {},
      }));
    } else {
      await loadAllIntegrationsData();
    }

    notifyUser(
      res.messageBn,
      res.verifiedConnected ? 'success' : res.ok ? 'info' : 'error'
    );
    setSavingProviderId(null);
    void loadAllIntegrationsData();
  };

  const handleTestProvider = async (provider: AutomatedProviderView) => {
    const provId = provider.providerId;
    setTestingProviderId(provId);

    setProviders((prev) =>
      prev.map((p) =>
        p.providerId === provId
          ? {
              ...p,
              connectionStatus: 'Authenticating',
              statusMessageBn: 'সংরক্ষিত ক্রেডেনশিয়াল দিয়ে সংযোগ যাচাই করা হচ্ছে...',
            }
          : p
      )
    );

    const selectedEnv = environmentInputs[provId] || provider.environment;
    const res = await adminTestAutomatedProvider(provId, selectedEnv);

    if (res.provider) {
      setProviders((prev) =>
        prev.map((p) => (p.providerId === provId ? res.provider! : p))
      );
    }
    notifyUser(res.messageBn, res.ok ? 'success' : 'error');
    setTestingProviderId(null);
    void loadAllIntegrationsData();
  };

  const handleToggleProvider = async (provider: AutomatedProviderView) => {
    const provId = provider.providerId;
    setTogglingProviderId(provId);
    const nextEnabled = !provider.enabled;

    const res = await adminToggleAutomatedProvider(provId, nextEnabled);
    if (res.provider) {
      setProviders((prev) =>
        prev.map((p) => (p.providerId === provId ? res.provider! : p))
      );
    }
    notifyUser(res.messageBn, res.ok ? 'info' : 'error');
    setTogglingProviderId(null);
  };

  const handleDeleteCredentials = async (provider: AutomatedProviderView) => {
    const provId = provider.providerId;
    setDeletingProviderId(provId);

    const res = await adminDeleteProviderCredentials(provId);
    if (res.provider) {
      setProviders((prev) =>
        prev.map((p) => (p.providerId === provId ? res.provider! : p))
      );
      setCredentialInputs((prev) => ({
        ...prev,
        [provId]: {},
      }));
    }
    notifyUser(res.messageBn, res.ok ? 'info' : 'error');
    setDeletingProviderId(null);
    void loadAllIntegrationsData();
  };

  const handleCreateCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = customProviderId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    const cleanName = customProviderName.trim();
    if (!cleanId || !cleanName) {
      notifyUser('প্রোভাইডার আইডি এবং নাম লিখুন।', 'error');
      return;
    }

    setSavingProviderId(cleanId);
    const res = await adminSaveAndConnectProvider({
      providerId: cleanId,
      category: customProviderCategory,
      displayName: cleanName,
      environment: customProviderEnv,
      enabled: true,
      baseUrl: customProviderBaseUrl.trim() || undefined,
      credentials: {
        apiKey: customProviderApiKey.trim(),
        secretKey: customProviderSecretKey.trim(),
      },
    });

    setSavingProviderId(null);
    if (res.provider) {
      setShowAddCustomProvider(false);
      setCustomProviderId('');
      setCustomProviderName('');
      setCustomProviderBaseUrl('');
      setCustomProviderApiKey('');
      setCustomProviderSecretKey('');
      setSelectedProviderId(res.provider.providerId);
      await loadAllIntegrationsData();
    }
    notifyUser(res.messageBn, res.ok ? 'success' : 'error');
  };

  const handleStartSandboxTestSession = async () => {
    const targetOrder = orders.find((o) => o.orderId === selectedTestOrderId);
    const orderIdToUse = targetOrder?.orderId || `AF-TEST-${Date.now().toString().slice(-5)}`;
    const amountNum = Math.max(10, Number(testAmountBdt) || 150);

    setInitiatingTestSession(true);
    setTestSessionInfo(null);

    const res = await initiateSslCommerzPaymentSession({
      orderId: orderIdToUse,
      amountBdt: amountNum,
      customerName: targetOrder?.customerFullName || 'Sandbox Test Customer',
      customerPhone: targetOrder?.customerMobile || '01700000000',
      customerAddress: targetOrder?.deliveryAddress || 'Dhaka, Bangladesh',
      customerCity: targetOrder?.district || 'Dhaka',
      productName: targetOrder?.productNameSnapshot || 'Al Fatiha Sandbox Test Product',
      isTestMode: true,
    });

    if (res.ok && res.gatewayPageUrl && res.tranId) {
      setTestSessionInfo({
        tranId: res.tranId,
        gatewayPageUrl: res.gatewayPageUrl,
        environment: res.environment || 'sandbox',
        messageBn: res.messageBn,
      });
      notifyUser(res.messageBn, 'success');
    } else {
      notifyUser(res.messageBn, 'error');
    }
    setInitiatingTestSession(false);
    void loadAllIntegrationsData();
  };

  const selectedCourierOrder = orders.find((o) => o.orderId === selectedCourierOrderId) || null;

  const handleBookCourierParcel = async () => {
    if (!selectedCourierOrder) {
      notifyUser('অনুগ্রহ করে একটি অর্ডার নির্বাচন করুন।', 'error');
      return;
    }
    setBookingParcel(true);
    setCourierActionFeedback(null);

    const res = await adminBookCourierParcelForOrder(
      selectedCourierOrder,
      selectedCourierProvider,
      parcelNote.trim() || undefined
    );
    setCourierActionFeedback({
      ok: res.ok,
      messageBn: res.messageBn,
      consignmentId: res.consignmentId,
      trackingCode: res.trackingCode,
      courierStatus: res.courierStatus,
    });
    onNotify?.(res.messageBn, res.ok ? 'success' : 'error');
    setBookingParcel(false);
    void loadAllIntegrationsData();
  };

  const handleSyncCourierTracking = async () => {
    if (!selectedCourierOrder) {
      onNotify?.('অনুগ্রহ করে একটি অর্ডার নির্বাচন করুন।', 'error');
      return;
    }
    setSyncingTracking(true);
    setCourierActionFeedback(null);

    const res = await adminSyncCourierTrackingForOrder(
      selectedCourierOrder,
      selectedCourierProvider
    );
    setCourierActionFeedback({
      ok: res.ok,
      messageBn: res.messageBn,
      courierStatus: res.courierStatus,
    });
    onNotify?.(res.messageBn, res.ok ? 'success' : 'error');
    setSyncingTracking(false);
    void loadAllIntegrationsData();
  };

  const filteredProviders = providers.filter((p) =>
    activeCategoryFilter === 'all' ? true : p.category === activeCategoryFilter
  );

  const activeProvider =
    providers.find((p) => p.providerId === selectedProviderId) ||
    filteredProviders[0] ||
    providers[0] ||
    null;

  return (
    <div className="space-y-6">
      {/* Top Banner: Automated API Connection & Configuration Engine */}
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-950 via-slate-900 to-teal-950 p-5 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-teal-300 border border-white/15">
              <Sparkles className="h-3.5 w-3.5" />
              স্বয়ংক্রিয় এপিআই কানেকশন ও অটো-কনফিগারেশন সিস্টেম (Save &amp; Connect Engine)
            </div>
            <h2 className="text-lg md:text-xl font-bold tracking-tight">
              পেমেন্ট গেটওয়ে ও কুরিয়ার প্রোভাইডার স্বয়ংক্রিয় ইন্টিগ্রেশন হাব
            </h2>
            <p className="text-xs md:text-sm text-slate-300 max-w-3xl leading-relaxed">
              যেকোনো প্রোভাইডার থেকে API Credentials সংগ্রহ করে নিচের ফর্মে লিখুন এবং{' '}
              <strong className="text-amber-300">Save &amp; Connect</strong> বাটনে ক্লিক করুন।
              সার্ভার স্বয়ংক্রিয়ভাবে গোপন কী এনক্রিপ্টেড ভল্টে সংরক্ষণ করবে, অফিশিয়াল টোকেন জেনারেট করবে,
              Callback/IPN URL এবং Pickup Store স্বয়ংক্রিয়ভাবে কনফিগার করবে এবং সংযোগ পরীক্ষা করবে।
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-300 font-mono">
              <span>Firebase Project: {firebaseProjectInfo.projectId}</span>
              <span>•</span>
              <span>Secret Vault: AES-256-GCM + GCP Secret Manager Sync</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAddCustomProvider((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-xs font-bold text-white transition cursor-pointer shadow-sm"
            >
              <Plus className="h-4 w-4" />
              নতুন প্রোভাইডার যুক্ত করুন
            </button>
            <button
              type="button"
              onClick={() => void loadAllIntegrationsData()}
              disabled={loadingStatus}
              className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-semibold text-white border border-white/20 transition cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loadingStatus ? 'animate-spin' : ''}`} />
              স্ট্যাটাস রিফ্রেশ
            </button>
          </div>
        </div>
      </div>

      {/* Add Future / Custom Provider Form */}
      {showAddCustomProvider && (
        <form
          onSubmit={handleCreateCustomProvider}
          className="rounded-2xl border border-teal-300 bg-teal-50/60 p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-teal-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Plus className="h-4 w-4 text-teal-700" />
              নতুন বা ভবিষ্যৎ পেমেন্ট গেটওয়ে / কুরিয়ার প্রোভাইডার যুক্ত করুন
            </h3>
            <button
              type="button"
              onClick={() => setShowAddCustomProvider(false)}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              বন্ধ করুন ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                প্রোভাইডার আইডি (ইংরেজি ছোট হাতের) *
              </label>
              <input
                type="text"
                required
                value={customProviderId}
                onChange={(e) => setCustomProviderId(e.target.value)}
                placeholder="যেমন: upay, paperfly, ecourier"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">প্রদর্শনের নাম *</label>
              <input
                type="text"
                required
                value={customProviderName}
                onChange={(e) => setCustomProviderName(e.target.value)}
                placeholder="যেমন: Paperfly Courier API"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">ক্যাটাগরি *</label>
              <select
                value={customProviderCategory}
                onChange={(e) =>
                  setCustomProviderCategory(e.target.value as 'payment' | 'courier')
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
              >
                <option value="payment">Payment Gateway (পেমেন্ট গেটওয়ে)</option>
                <option value="courier">Courier Provider (কুরিয়ার সার্ভিস)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">এনভায়রনমেন্ট মোড</label>
              <select
                value={customProviderEnv}
                onChange={(e) => setCustomProviderEnv(e.target.value as 'sandbox' | 'live')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900"
              >
                <option value="sandbox">Sandbox (টেস্ট মোড)</option>
                <option value="live">Live (প্রোডাকশন)</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">API Base URL</label>
              <input
                type="url"
                value={customProviderBaseUrl}
                onChange={(e) => setCustomProviderBaseUrl(e.target.value)}
                placeholder="https://api.provider.com/v1"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">API Key / Client ID *</label>
              <input
                type="password"
                required
                value={customProviderApiKey}
                onChange={(e) => setCustomProviderApiKey(e.target.value)}
                placeholder="গোপন API Key"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">
                Secret Key / Access Token (ঐচ্ছিক)
              </label>
              <input
                type="password"
                value={customProviderSecretKey}
                onChange={(e) => setCustomProviderSecretKey(e.target.value)}
                placeholder="গোপন Secret Key বা Bearer Token"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 font-mono"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={Boolean(savingProviderId)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition"
              >
                <Save className="h-4 w-4" />
                Save &amp; Connect নতুন প্রোভাইডার
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Category Filter Tabs & Provider Selector Cards */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('all')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeCategoryFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              সকল প্রোভাইডার ({providers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('payment')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeCategoryFilter === 'payment'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              পেমেন্ট গেটওয়ে ({providers.filter((p) => p.category === 'payment').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveCategoryFilter('courier')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                activeCategoryFilter === 'courier'
                  ? 'bg-white text-teal-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              কুরিয়ার প্রোভাইডার ({providers.filter((p) => p.category === 'courier').length})
            </button>
          </div>

          <span className="text-xs text-slate-500">
            যেকোনো প্রোভাইডার কার্ডে ক্লিক করে ক্রেডেনশিয়াল সেভ ও স্বয়ংক্রিয় সেটআপ সম্পন্ন করুন
          </span>
        </div>

        {/* Grid of All Providers with Truthful Status Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {filteredProviders.map((prov) => {
            const isSelected = activeProvider?.providerId === prov.providerId;
            return (
              <button
                key={prov.providerId}
                type="button"
                onClick={() => setSelectedProviderId(prov.providerId)}
                className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-600/20 shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                        prov.category === 'payment'
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : 'bg-teal-50 text-teal-700 border-teal-200'
                      }`}
                    >
                      {prov.category === 'payment' ? (
                        <CreditCard className="h-4 w-4" />
                      ) : (
                        <Truck className="h-4 w-4" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 line-clamp-1">
                        {prov.displayName}
                      </h4>
                      <span className="text-[10px] font-mono uppercase text-slate-500">
                        {prov.category === 'payment' ? 'Payment Gateway' : 'Courier API'} •{' '}
                        {prov.environment}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                      prov.connectionStatus
                    )}`}
                  >
                    {prov.connectionStatus === 'Live Connected' ||
                    prov.connectionStatus === 'Sandbox Connected' ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : prov.connectionStatus === 'Connection Failed' ? (
                      <XCircle className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {prov.connectionStatus}
                  </span>

                  <span className="text-[10px] font-semibold text-indigo-600">
                    কনফিগার &rarr;
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Provider Automated Configuration & Connection Workspace */}
      {activeProvider && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          {/* Workspace Header */}
          <div className="border-b border-slate-200 bg-slate-50/80 p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                  activeProvider.category === 'payment'
                    ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                    : 'bg-teal-100 text-teal-800 border-teal-200'
                }`}
              >
                {activeProvider.category === 'payment' ? (
                  <CreditCard className="h-5 w-5" />
                ) : (
                  <Truck className="h-5 w-5" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">
                    {activeProvider.displayName}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getStatusBadgeClasses(
                      activeProvider.connectionStatus
                    )}`}
                  >
                    {activeProvider.connectionStatus}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  {activeProvider.statusMessageBn}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleProvider(activeProvider)}
                disabled={togglingProviderId === activeProvider.providerId}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                  activeProvider.enabled
                    ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                }`}
              >
                <Power className="h-3.5 w-3.5" />
                {activeProvider.enabled ? 'নিষ্ক্রিয় করুন (Disable)' : 'সক্রিয় করুন (Enable)'}
              </button>

              {activeProvider.hasSavedCredentials && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleTestProvider(activeProvider)}
                    disabled={testingProviderId === activeProvider.providerId}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 transition cursor-pointer"
                  >
                    {testingProviderId === activeProvider.providerId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    সংযোগ পরীক্ষা (Test Connection)
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteCredentials(activeProvider)}
                    disabled={deletingProviderId === activeProvider.providerId}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                  >
                    {deletingProviderId === activeProvider.providerId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    ক্রেডেনশিয়াল মুছুন
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Workspace Body: Left = Credential Form & Save Button, Right = Automated Setup Trace & Manual Actions */}
          <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Credential Input & Save & Connect */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  ১. প্রোভাইডার API ক্রেডেনশিয়াল ও এনভায়রনমেন্ট কনফিগারেশন
                </h4>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-0.5">
                  <Lock className="h-3 w-3" />
                  গোপন কী কখনোই পুনরায় প্রদর্শিত হয় না
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    এনভায়রনমেন্ট মোড (Sandbox / Live)
                  </label>
                  <select
                    value={
                      environmentInputs[activeProvider.providerId] ||
                      activeProvider.environment
                    }
                    onChange={(e) =>
                      setEnvironmentInputs((prev) => ({
                        ...prev,
                        [activeProvider.providerId]: e.target.value as 'sandbox' | 'live',
                      }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-900 focus:border-indigo-600 focus:outline-none"
                  >
                    <option value="sandbox">Sandbox Mode (টেস্টিং এনভায়রনমেন্ট)</option>
                    <option value="live">Live Mode (আসল প্রোডাকশন ট্রানজেকশন)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    কাস্টম API Base URL (ঐচ্ছিক — ফাঁকা রাখলে অফিশিয়াল ডিফল্ট ব্যবহৃত হবে)
                  </label>
                  <input
                    type="text"
                    value={baseUrlInputs[activeProvider.providerId] ?? activeProvider.baseUrl}
                    onChange={(e) =>
                      setBaseUrlInputs((prev) => ({
                        ...prev,
                        [activeProvider.providerId]: e.target.value,
                      }))
                    }
                    placeholder="অফিশিয়াল ডিফল্ট এন্ডপয়েন্ট স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono text-slate-800 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Dynamic Credential Fields for Active Provider */}
              <div className="space-y-3 pt-1">
                {activeProvider.fieldSchema.map((field) => {
                  const fieldUid = `${activeProvider.providerId}:${field.key}`;
                  const isSaved = Boolean(activeProvider.configuredFields?.[field.key]);
                  const maskedPreview = activeProvider.maskedPreviews?.[field.key] || '';
                  const currentInputVal =
                    credentialInputs[activeProvider.providerId]?.[field.key] ?? '';
                  const showPlain = Boolean(visibleSecretFields[fieldUid]);

                  return (
                    <div
                      key={field.key}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-800">
                          {field.labelBn}{' '}
                          {field.required ? (
                            <span className="text-rose-600">*</span>
                          ) : (
                            <span className="text-slate-400 font-normal">(ঐচ্ছিক)</span>
                          )}
                        </label>

                        {isSaved ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            সংরক্ষিত আছে ({maskedPreview})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            এখনো সেট করা হয়নি
                          </span>
                        )}
                      </div>

                      <div className="relative">
                        <input
                          type={field.isSecret && !showPlain ? 'password' : 'text'}
                          value={currentInputVal}
                          onChange={(e) =>
                            handleCredentialChange(
                              activeProvider.providerId,
                              field.key,
                              e.target.value
                            )
                          }
                          placeholder={
                            isSaved
                              ? `সংরক্ষিত মান (${maskedPreview}) অপরিবর্তিত রাখতে ফাঁকা রাখুন, অথবা নতুন মান লিখুন`
                              : field.placeholder || `${field.labelBn} লিখুন`
                          }
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 pr-10 text-xs font-mono text-slate-900 focus:border-indigo-600 focus:outline-none"
                        />
                        {field.isSecret && (
                          <button
                            type="button"
                            onClick={() =>
                              setVisibleSecretFields((prev) => ({
                                ...prev,
                                [fieldUid]: !prev[fieldUid],
                              }))
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                            title={showPlain ? 'গোপন করুন' : 'দেখুন'}
                          >
                            {showPlain ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Primary SAVE & CONNECT Action Button */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => void handleSaveAndConnect(activeProvider)}
                  disabled={savingProviderId === activeProvider.providerId}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 px-5 py-3 text-xs sm:text-sm font-bold text-white shadow-md transition cursor-pointer"
                >
                  {savingProviderId === activeProvider.providerId ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  SAVE &amp; CONNECT (সেভ ও স্বয়ংক্রিয় সেটআপ চালান)
                </button>

                <span className="text-[11px] text-slate-500">
                  সর্বশেষ আপডেট:{' '}
                  {activeProvider.lastSavedAt
                    ? new Date(activeProvider.lastSavedAt).toLocaleString('bn-BD')
                    : 'N/A'}
                </span>
              </div>

              {/* Auto-Discovered Configuration Summary (Callbacks, IPN, Webhooks, Pickup Stores, Balance) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <h5 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5 text-indigo-600" />
                  স্বয়ংক্রিয়ভাবে কনফিগারকৃত URL, পিকআপ স্টোর ও অ্যাকাউন্ট তথ্য:
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {typeof activeProvider.autoDiscovered?.currentBalanceBdt === 'number' && (
                    <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                      <span className="text-slate-500 block text-[11px]">
                        বর্তমান কুরিয়ার ব্যালেন্স:
                      </span>
                      <span className="font-bold text-emerald-700 text-sm">
                        ৳{activeProvider.autoDiscovered.currentBalanceBdt}
                      </span>
                    </div>
                  )}

                  {activeProvider.autoDiscovered?.storeId && (
                    <div className="rounded-lg bg-white p-2.5 border border-slate-200">
                      <span className="text-slate-500 block text-[11px]">
                        স্বয়ংক্রিয়ভাবে শনাক্তকৃত পিকআপ স্টোর:
                      </span>
                      <span className="font-bold text-slate-900">
                        {activeProvider.autoDiscovered.storeName || 'Default Store'} (ID:{' '}
                        <code className="font-mono text-indigo-700">
                          {activeProvider.autoDiscovered.storeId}
                        </code>
                        )
                      </span>
                    </div>
                  )}
                </div>

                {/* Auto-Configured Callback / IPN / Webhook URLs with Copy Buttons */}
                <div className="space-y-1.5 text-[11px]">
                  {Object.entries(activeProvider.autoDiscovered?.callbackUrls || {}).map(
                    ([key, urlVal]) => {
                      if (!urlVal) return null;
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-slate-200"
                        >
                          <div className="truncate">
                            <span className="font-semibold text-slate-600 uppercase mr-1.5">
                              {key}:
                            </span>
                            <code className="font-mono text-slate-800">{urlVal}</code>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(urlVal, `${activeProvider.displayName} ${key}`)
                            }
                            className="shrink-0 inline-flex items-center gap-1 rounded bg-slate-100 hover:bg-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700"
                          >
                            {copiedField === `${activeProvider.displayName} ${key}` ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            কপি
                          </button>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Automated Execution Steps & Manual Action Required Guide */}
            <div className="lg:col-span-5 space-y-4">
              {/* Automated Pipeline Execution Trace */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-600" />
                  ২. স্বয়ংক্রিয় ব্যাকএন্ড সেটআপ ও যাচাইকরণ ধাপসমূহ (Automated Pipeline)
                </h4>

                {!activeProvider.lastSetupSteps ||
                activeProvider.lastSetupSteps.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    ক্রেডেনশিয়াল লিখে <strong>SAVE &amp; CONNECT</strong> বাটনে ক্লিক করলে প্রতিটি
                    স্বয়ংক্রিয় সেটআপ ধাপের লাইভ ফলাফল এখানে প্রদর্শিত হবে।
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeProvider.lastSetupSteps.map((step) => (
                      <div
                        key={step.stepId}
                        className={`rounded-xl border p-3 text-xs ${
                          step.status === 'success'
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                            : step.status === 'error'
                              ? 'border-rose-200 bg-rose-50/70 text-rose-950'
                              : 'border-amber-200 bg-amber-50/70 text-amber-950'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span className="flex items-center gap-1.5">
                            {step.status === 'success' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                            ) : step.status === 'error' ? (
                              <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                            )}
                            {step.titleBn}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed opacity-90">
                          {step.detailBn}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Manual Action Detection & Guided Instructions */}
              {activeProvider.manualActions && activeProvider.manualActions.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-amber-950">
                    <HelpCircle className="h-4 w-4 text-amber-700 shrink-0" />
                    <h4 className="text-xs font-bold">
                      প্রোভাইডার ড্যাশবোর্ডে করণীয় নির্দেশিকা (Manual Action / Portal Guide)
                    </h4>
                  </div>

                  {activeProvider.manualActions.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-2 text-xs text-slate-700"
                    >
                      <p className="font-bold text-slate-900">{item.titleBn}</p>
                      <div className="space-y-1 text-[11px]">
                        <p>
                          <strong className="text-slate-900">কী প্রয়োজন:</strong>{' '}
                          {item.missingWhatBn}
                        </p>
                        <p>
                          <strong className="text-slate-900">কেন প্রয়োজন:</strong>{' '}
                          {item.whyRequiredBn}
                        </p>
                        <p>
                          <strong className="text-slate-900">কোথায় সম্পন্ন করবেন:</strong>{' '}
                          {item.whereToCompleteBn}
                        </p>
                        {item.contactSupportRequired && (
                          <p className="text-amber-900 font-semibold">
                            • প্রোভাইডার সাপোর্টে যোগাযোগ প্রয়োজন:{' '}
                            {item.supportContactInfo || 'হ্যাঁ'}
                          </p>
                        )}
                      </div>

                      {item.copyValue && (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 px-2.5 py-1.5 border border-slate-200 text-[11px]">
                          <code className="font-mono text-slate-800 truncate">
                            {item.copyValue}
                          </code>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                item.copyValue!,
                                item.copyValueLabel || 'URL'
                              )
                            }
                            className="shrink-0 inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] font-bold text-slate-800 border border-slate-300"
                          >
                            <Copy className="h-3 w-3" /> কপি
                          </button>
                        </div>
                      )}

                      <div className="pt-1">
                        <a
                          href={item.portalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white transition"
                        >
                          {item.portalName} খুলুন
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sandbox Payment Test Runner & Multi-Courier Parcel Booking Tools */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Sandbox Payment Test Runner */}
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 border border-amber-300">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  পেমেন্ট গেটওয়ে স্যান্ডবক্স টেস্ট রানার ([TEST] Transaction Runner)
                </h4>
                <span className="rounded bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  TEST ONLY
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                স্যান্ডবক্স ক্রেডেনশিয়াল দিয়ে পেমেন্ট সেশন ও Order Validation API পরীক্ষা করুন। টেস্ট
                ট্রানজেকশন সর্বদা <code className="font-mono font-bold text-amber-900">test_paid</code>{' '}
                হিসেবে চিহ্নিত থাকে এবং কখনোই আসল পেইড অর্ডারে রূপান্তরিত হয় না।
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                অর্ডার নির্বাচন করুন (ঐচ্ছিক)
              </label>
              <select
                value={selectedTestOrderId}
                onChange={(e) => setSelectedTestOrderId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">নতুন টেস্ট অর্ডার আইডি তৈরি করুন</option>
                {orders.slice(0, 30).map((ord) => (
                  <option key={ord.orderId} value={ord.orderId}>
                    #{ord.orderId} — {ord.customerFullName} (৳{ord.customerPayableTotalBdt})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                টেস্ট অ্যামাউন্ট (BDT)
              </label>
              <input
                type="number"
                min={10}
                value={testAmountBdt}
                onChange={(e) => setTestAmountBdt(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartSandboxTestSession}
            disabled={initiatingTestSession}
            className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60 transition cursor-pointer"
          >
            {initiatingTestSession ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FlaskConical className="h-4 w-4" />
            )}
            [TEST] স্যান্ডবক্স পেমেন্ট সেশন তৈরি করুন
          </button>

          {testSessionInfo && (
            <div className="rounded-xl border border-amber-300 bg-white p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-900">
                  টেস্ট ট্রানজেকশন আইডি:{' '}
                  <span className="font-mono">{testSessionInfo.tranId}</span>
                </span>
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 uppercase">
                  {testSessionInfo.environment}
                </span>
              </div>
              <p className="text-slate-600">{testSessionInfo.messageBn}</p>
              <a
                href={testSessionInfo.gatewayPageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                চেকআউট পেজ খুলুন
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {/* Multi-Courier Parcel Booking & Live Tracking Sync Tool */}
        <div className="rounded-2xl border border-teal-200 bg-teal-50/30 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-800 border border-teal-300">
              <PackageCheck className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                কুরিয়ার পার্সেল বুকিং ও লাইভ ট্র্যাকিং অটোমেশন (Steadfast / Pathao / REDX)
              </h4>
              <p className="text-xs text-slate-600 mt-1">
                যেকোনো সংযুক্ত কুরিয়ার সিলেক্ট করে অর্ডার পার্সেল বুক করুন অথবা লাইভ ডেলিভারি স্ট্যাটাস
                সিঙ্ক করুন। ডুপ্লিকেট পার্সেল বুকিং স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                কুরিয়ার প্রোভাইডার
              </label>
              <select
                value={selectedCourierProvider}
                onChange={(e) =>
                  setSelectedCourierProvider(
                    e.target.value as 'steadfast' | 'pathao' | 'redx'
                  )
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="steadfast">Steadfast Courier</option>
                <option value="pathao">Pathao Courier</option>
                <option value="redx">REDX Courier</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                অর্ডার নির্বাচন করুন
              </label>
              <select
                value={selectedCourierOrderId}
                onChange={(e) => {
                  setSelectedCourierOrderId(e.target.value);
                  setCourierActionFeedback(null);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                {orders.slice(0, 50).map((ord) => (
                  <option key={ord.orderId} value={ord.orderId}>
                    #{ord.orderId} — {ord.customerFullName} ({ord.customerMobile})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ডেলিভারি নোট (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={parcelNote}
                onChange={(e) => setParcelNote(e.target.value)}
                placeholder="যেমন: সাবধানে হ্যান্ডেল করবেন"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {selectedCourierOrder && (
            <div className="rounded-xl bg-white p-3 border border-slate-200 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <span className="text-slate-500 block">পেমেন্ট স্ট্যাটাস:</span>
                <span className="font-bold text-slate-800">
                  {selectedCourierOrder.paymentStatus}
                  {selectedCourierOrder.isTestPayment ? ' [TEST]' : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">কুরিয়ার / Consignment:</span>
                <span className="font-mono font-bold text-slate-800">
                  {selectedCourierOrder.consignmentId || 'বুক করা হয়নি'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Tracking Code:</span>
                <span className="font-mono font-bold text-teal-700">
                  {selectedCourierOrder.trackingCode ||
                    selectedCourierOrder.trackingNumber ||
                    '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">কুরিয়ার স্ট্যাটাস:</span>
                <span className="font-bold text-slate-800">
                  {selectedCourierOrder.courierStatus || 'N/A'}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleBookCourierParcel}
              disabled={bookingParcel || !selectedCourierOrder}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-800 disabled:opacity-60 transition cursor-pointer"
            >
              {bookingParcel ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Truck className="h-4 w-4" />
              )}
              {selectedCourierProvider.toUpperCase()}-এ পার্সেল বুক করুন
            </button>

            <button
              type="button"
              onClick={handleSyncCourierTracking}
              disabled={syncingTracking || !selectedCourierOrder}
              className="inline-flex items-center gap-2 rounded-xl border border-teal-700 bg-white px-4 py-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60 transition cursor-pointer"
            >
              {syncingTracking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              ট্র্যাকিং স্ট্যাটাস সিঙ্ক করুন
            </button>
          </div>

          {courierActionFeedback && (
            <div
              className={`rounded-xl p-3 text-xs border ${
                courierActionFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <p className="font-semibold">{courierActionFeedback.messageBn}</p>
              {(courierActionFeedback.consignmentId ||
                courierActionFeedback.trackingCode) && (
                <p className="mt-1 font-mono text-[11px]">
                  Consignment ID: {courierActionFeedback.consignmentId || '—'} | Tracking:{' '}
                  {courierActionFeedback.trackingCode || '—'} | Status:{' '}
                  {courierActionFeedback.courierStatus || '—'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Sanitized Server Integration Logs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-slate-700" />
            <h3 className="text-sm font-bold text-slate-900">
              সার্ভার ইন্টিগ্রেশন অডিট লগ (Sanitized — পাসওয়ার্ড ও গোপন কী মুক্ত)
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            সর্বশেষ {recentLogs.length || statusData?.recentLogs?.length || 0} টি ইভেন্ট
          </span>
        </div>

        {recentLogs.length === 0 && (!statusData?.recentLogs || statusData.recentLogs.length === 0) ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            এখনো কোনো সার্ভার ইন্টিগ্রেশন ইভেন্ট লগ হয়নি। উপরের &quot;Save &amp; Connect&quot; বা
            &quot;সংযোগ পরীক্ষা&quot; বাটনে ক্লিক করলে এখানে লগ দেখা যাবে।
          </p>
        ) : (
          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold">সময়</th>
                  <th className="py-2 px-3 font-semibold">প্রোভাইডার</th>
                  <th className="py-2 px-3 font-semibold">অ্যাকশন</th>
                  <th className="py-2 px-3 font-semibold">বিবরণ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(recentLogs.length > 0 ? recentLogs : statusData?.recentLogs || []).map(
                  (log, idx) => (
                    <tr key={`${log.timestamp}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleTimeString('bn-BD')}
                      </td>
                      <td className="py-2 px-3 uppercase font-bold text-[11px]">
                        <span className="rounded px-1.5 py-0.5 bg-slate-100 text-slate-800">
                          {log.provider}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-700">
                        {log.action}
                      </td>
                      <td className="py-2 px-3 text-slate-700">
                        <span
                          className={
                            log.level === 'error'
                              ? 'text-rose-600 font-medium'
                              : log.level === 'warn'
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-700'
                          }
                        >
                          {log.message}
                        </span>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
