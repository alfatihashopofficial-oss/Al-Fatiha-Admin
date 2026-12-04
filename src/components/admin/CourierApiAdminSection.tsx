import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  CourierCustomerHistoryReport,
  CourierIntegrationConfig,
} from '../../types/commerce';
import {
  adminDeleteCourierSetting,
  adminSaveAndConnectProvider,
  adminSaveCourierSetting,
  adminToggleCourierSetting,
  checkCourierCustomerHistory,
  CourierEnvStatusMap,
  DEFAULT_COURIER_INTEGRATIONS,
  fetchCourierEnvStatus,
  subscribeToCourierSettings,
  testCourierApiConnection,
} from '../../services/orderSystemService';

const DEFAULT_BASE_URLS: Record<string, string> = {
  steadfast: 'https://portal.packzy.com/api/v1',
  redx: 'https://openapi.redx.com.bd/v1.0.0-beta',
  pathao: 'https://api-hermes.pathao.com',
  other: 'https://api.example.com/v1',
};

export const CourierApiAdminSection: React.FC = () => {
  const [couriers, setCouriers] = useState<CourierIntegrationConfig[]>(
    DEFAULT_COURIER_INTEGRATIONS
  );
  const [envStatus, setEnvStatus] = useState<CourierEnvStatusMap | null>(null);
  const [editingCourier, setEditingCourier] =
    useState<Partial<CourierIntegrationConfig> | null>(null);
  const [courierSecrets, setCourierSecrets] = useState<{
    apiKey: string;
    secretKey: string;
    accessToken: string;
    clientId: string;
    clientSecret: string;
    username: string;
    password: string;
  }>({
    apiKey: '',
    secretKey: '',
    accessToken: '',
    clientId: '',
    clientSecret: '',
    username: '',
    password: '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Admin live courier lookup test tool
  const [testPhone, setTestPhone] = useState('');
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  const [testPhoneReport, setTestPhoneReport] =
    useState<CourierCustomerHistoryReport | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToCourierSettings((list) => {
      setCouriers(list);
    });
    fetchCourierEnvStatus().then((status) => {
      if (status) setEnvStatus(status);
    });
    return () => unsubscribe();
  }, []);

  const showStatus = (type: 'success' | 'error', text: string) => {
    setStatusMessage({ type, text });
    setTimeout(() => setStatusMessage(null), 7000);
  };

  const resetSecretsForm = () => {
    setCourierSecrets({
      apiKey: '',
      secretKey: '',
      accessToken: '',
      clientId: '',
      clientSecret: '',
      username: '',
      password: '',
    });
  };

  const handleOpenAdd = () => {
    resetSecretsForm();
    setEditingCourier({
      id: `courier-${Date.now()}`,
      name: '',
      provider: 'steadfast',
      enabled: true,
      merchantId: '',
      storeId: '',
      baseUrl: DEFAULT_BASE_URLS.steadfast,
      environment: 'live',
      notesBn: '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCourier || !editingCourier.name?.trim()) {
      showStatus('error', 'অনুগ্রহ করে কুরিয়ার সার্ভিসের নাম লিখুন।');
      return;
    }

    setIsSaving(true);
    try {
      const prov = editingCourier.provider || 'steadfast';
      const envMode = editingCourier.environment || 'live';
      const baseUrlVal =
        editingCourier.baseUrl?.trim() || DEFAULT_BASE_URLS[prov];

      // Build credentials map if admin entered any secret fields
      const credsToSave: Record<string, string> = {};
      if (prov === 'steadfast') {
        if (courierSecrets.apiKey.trim()) credsToSave.apiKey = courierSecrets.apiKey.trim();
        if (courierSecrets.secretKey.trim())
          credsToSave.secretKey = courierSecrets.secretKey.trim();
      } else if (prov === 'redx') {
        if (courierSecrets.accessToken.trim())
          credsToSave.accessToken = courierSecrets.accessToken.trim();
        if (editingCourier.storeId?.trim())
          credsToSave.storeId = editingCourier.storeId.trim();
      } else if (prov === 'pathao') {
        if (courierSecrets.clientId.trim())
          credsToSave.clientId = courierSecrets.clientId.trim();
        if (courierSecrets.clientSecret.trim())
          credsToSave.clientSecret = courierSecrets.clientSecret.trim();
        if (courierSecrets.username.trim())
          credsToSave.username = courierSecrets.username.trim();
        if (courierSecrets.password.trim())
          credsToSave.password = courierSecrets.password.trim();
        if (editingCourier.storeId?.trim())
          credsToSave.storeId = editingCourier.storeId.trim();
      } else {
        if (courierSecrets.apiKey.trim()) credsToSave.apiKey = courierSecrets.apiKey.trim();
        if (courierSecrets.secretKey.trim())
          credsToSave.secretKey = courierSecrets.secretKey.trim();
      }

      let discoveredStoreId = editingCourier.storeId?.trim() || '';
      let autoConnectMsg = 'কুরিয়ার এপিআই কনফিগারেশন সফলভাবে সংরক্ষিত হয়েছে!';

      if (Object.keys(credsToSave).length > 0) {
        const autoRes = await adminSaveAndConnectProvider({
          providerId: prov,
          category: 'courier',
          displayName: editingCourier.name.trim(),
          environment: envMode,
          enabled: editingCourier.enabled ?? true,
          baseUrl: baseUrlVal,
          credentials: credsToSave,
        });
        if (autoRes.provider?.autoDiscovered?.storeId && !discoveredStoreId) {
          discoveredStoreId = autoRes.provider.autoDiscovered.storeId;
        }
        autoConnectMsg = autoRes.messageBn;
      }

      await adminSaveCourierSetting({
        id: editingCourier.id || `courier-${Date.now()}`,
        name: editingCourier.name.trim(),
        provider: prov,
        enabled: editingCourier.enabled ?? true,
        merchantId: editingCourier.merchantId?.trim() || '',
        storeId: discoveredStoreId,
        baseUrl: baseUrlVal,
        environment: envMode,
        notesBn: editingCourier.notesBn?.trim() || '',
        lastTestedAt: new Date().toISOString(),
        lastTestMessage: autoConnectMsg,
      });

      const updatedEnv = await fetchCourierEnvStatus();
      if (updatedEnv) setEnvStatus(updatedEnv);

      resetSecretsForm();
      setEditingCourier(null);
      showStatus('success', autoConnectMsg);
    } catch {
      showStatus('error', 'কুরিয়ার সেটিংস সংরক্ষণে ত্রুটি হয়েছে।');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (courier: CourierIntegrationConfig) => {
    try {
      await adminToggleCourierSetting(courier.id, !courier.enabled);
      showStatus(
        'success',
        `${courier.name} ${!courier.enabled ? 'সক্রিয় (Enabled)' : 'নিষ্ক্রিয় (Disabled)'} করা হয়েছে।`
      );
    } catch {
      showStatus('error', 'স্ট্যাটাস পরিবর্তনে সমস্যা হয়েছে।');
    }
  };

  const handleDelete = async (courier: CourierIntegrationConfig) => {
    try {
      await adminDeleteCourierSetting(courier.id);
      showStatus('success', `${courier.name} মুছে ফেলা হয়েছে।`);
    } catch {
      showStatus('error', 'কুরিয়ার মুছে ফেলতে সমস্যা হয়েছে।');
    }
  };

  const handleTestConnectivity = async (courier: CourierIntegrationConfig) => {
    setTestingId(courier.id);
    try {
      const result = await testCourierApiConnection(courier);
      showStatus(result.ok ? 'success' : 'error', `${courier.name}: ${result.messageBn}`);
      const updatedEnv = await fetchCourierEnvStatus();
      if (updatedEnv) setEnvStatus(updatedEnv);
    } finally {
      setTestingId(null);
    }
  };

  const handleTestPhoneLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) return;
    setIsCheckingPhone(true);
    setTestPhoneReport(null);
    try {
      const report = await checkCourierCustomerHistory(testPhone);
      setTestPhoneReport(report);
    } catch (err) {
      showStatus(
        'error',
        err instanceof Error
          ? err.message
          : 'কুরিয়ার রিপোর্ট যাচাই করতে সমস্যা হয়েছে।'
      );
    } finally {
      setIsCheckingPhone(false);
    }
  };

  const isProviderEnvConfigured = (provider: string): boolean => {
    if (!envStatus) return false;
    if (provider === 'steadfast') return envStatus.steadfast?.configured;
    if (provider === 'redx') return envStatus.redx?.configured;
    if (provider === 'pathao') return envStatus.pathao?.configured;
    return false;
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5 mt-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#064E3B] shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
              কুরিয়ার এপিআই সেটিংস ও গ্রাহক পার্সেল ভেরিফিকেশন (Courier API Settings)
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Steadfast Courier, REDX, Pathao এবং অন্যান্য মার্চেন্ট কুরিয়ার সার্ভিস সংযুক্ত করুন। রিসেলাররা চেকআউটের সময় গ্রাহকের মোবাইল নম্বর দিয়ে কুরিয়ার পার্সেল হিস্ট্রি যাচাই করতে পারবেন।
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleOpenAdd}
          className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>নতুন কুরিয়ার সংযুক্ত করুন</span>
        </button>
      </div>

      {/* Security & Server Environment Notice */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-3">
        <Server className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 space-y-1">
          <p className="font-semibold text-slate-800">
            সার্ভার-সাইড সিকিউরিটি সুরক্ষা (Server-Side API Proxy):
          </p>
          <p>
            নিরাপত্তার স্বার্থে কুরিয়ার API Secret Key ও Token ব্রাউজারে প্রদর্শন বা সংরক্ষণ করা হয় না। সার্ভার এনভায়রনমেন্ট ভেরিয়েবল (<code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-[11px]">STEADFAST_API_KEY</code>, <code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-[11px]">REDX_ACCESS_TOKEN</code>, <code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-[11px]">PATHAO_CLIENT_ID</code>) এর মাধ্যমে সকল কুরিয়ার রিকোয়েস্ট নিরাপদভাবে ব্যাকএন্ড প্রক্সি (<code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-[11px]">/api/couriers/*</code>) থেকে পরিচালিত হয়।
          </p>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2.5 text-xs font-semibold ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Courier Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {couriers.map((courier) => {
          const envReady = isProviderEnvConfigured(courier.provider);
          return (
            <div
              key={courier.id}
              className={`rounded-xl border p-4 flex flex-col justify-between transition-all ${
                courier.enabled
                  ? 'border-emerald-200 bg-emerald-50/20'
                  : 'border-slate-200 bg-slate-50/60 opacity-80'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display font-bold text-sm text-slate-900">
                        {courier.name}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-200/80 text-slate-700">
                        {courier.environment}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Provider: <strong className="uppercase">{courier.provider}</strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggle(courier)}
                    className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg transition-colors ${
                      courier.enabled
                        ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                        : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                    }`}
                  >
                    {courier.enabled ? (
                      <>
                        <ToggleRight className="w-4 h-4 text-emerald-700" />
                        <span>সক্রিয়</span>
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="w-4 h-4 text-slate-500" />
                        <span>বন্ধ</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="space-y-1.5 text-xs bg-white p-3 rounded-lg border border-slate-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Merchant ID:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {courier.merchantId || 'ডিফল্ট অ্যাকাউন্ট'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Store ID:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {courier.storeId || 'ডিফল্ট স্টোর'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">API Endpoint:</span>
                    <span
                      className="font-mono text-[11px] text-slate-700 truncate max-w-[160px]"
                      title={courier.baseUrl}
                    >
                      {courier.baseUrl || DEFAULT_BASE_URLS[courier.provider]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="text-slate-500">Server API Key:</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold text-[11px] ${
                        envReady ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {envReady ? 'সার্ভারে সংযুক্ত' : 'কনফিগার করা নেই'}
                    </span>
                  </div>
                </div>

                {courier.lastTestMessage && (
                  <div
                    className={`p-2.5 rounded-lg text-[11px] border ${
                      courier.lastTestStatus === 'connected'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}
                  >
                    <p className="font-semibold">{courier.lastTestMessage}</p>
                    {courier.lastTestedAt && (
                      <p className="text-[10px] opacity-75 mt-0.5">
                        সর্বশেষ টেস্ট:{' '}
                        {new Date(courier.lastTestedAt).toLocaleString('bn-BD')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-3 mt-3 border-t border-slate-200/70">
                <button
                  type="button"
                  disabled={testingId === courier.id}
                  onClick={() => handleTestConnectivity(courier)}
                  className="flex-1 py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {testingId === courier.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>সংযোগ যাচাই</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCourier(courier)}
                  className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  title="সম্পাদনা করুন"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(courier)}
                  className="p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                  title="মুছে ফেলুন"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Courier Modal Form */}
      {editingCourier && (
        <form
          onSubmit={handleSave}
          className="p-4 sm:p-5 rounded-xl border-2 border-[#064E3B]/20 bg-emerald-50/30 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-emerald-200/60 pb-3">
            <h4 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#064E3B]" />
              <span>কুরিয়ার সার্ভিস কনফিগারেশন সম্পাদনা</span>
            </h4>
            <button
              type="button"
              onClick={() => setEditingCourier(null)}
              className="p-1 rounded-lg hover:bg-slate-200/60 text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                কুরিয়ার সার্ভিসের নাম *
              </label>
              <input
                type="text"
                required
                value={editingCourier.name || ''}
                onChange={(e) =>
                  setEditingCourier({ ...editingCourier, name: e.target.value })
                }
                placeholder="যেমন: Steadfast Courier"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                কুরিয়ার প্রোভাইডার *
              </label>
              <select
                value={editingCourier.provider || 'steadfast'}
                onChange={(e) => {
                  const provider = e.target.value as CourierIntegrationConfig['provider'];
                  setEditingCourier({
                    ...editingCourier,
                    provider,
                    baseUrl: DEFAULT_BASE_URLS[provider] || editingCourier.baseUrl,
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="steadfast">Steadfast Courier</option>
                <option value="redx">REDX Courier</option>
                <option value="pathao">Pathao Courier</option>
                <option value="other">Other Custom Courier</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                এনভায়রনমেন্ট (Environment)
              </label>
              <select
                value={editingCourier.environment || 'live'}
                onChange={(e) =>
                  setEditingCourier({
                    ...editingCourier,
                    environment: e.target.value as 'sandbox' | 'live',
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
              >
                <option value="live">Live (Production)</option>
                <option value="sandbox">Sandbox (Testing)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Merchant ID (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={editingCourier.merchantId || ''}
                onChange={(e) =>
                  setEditingCourier({
                    ...editingCourier,
                    merchantId: e.target.value,
                  })
                }
                placeholder="যেমন: M-10492"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Store ID (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={editingCourier.storeId || ''}
                onChange={(e) =>
                  setEditingCourier({
                    ...editingCourier,
                    storeId: e.target.value,
                  })
                }
                placeholder="যেমন: S-8821"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                API Base URL *
              </label>
              <input
                type="url"
                required
                value={editingCourier.baseUrl || ''}
                onChange={(e) =>
                  setEditingCourier({
                    ...editingCourier,
                    baseUrl: e.target.value,
                  })
                }
                placeholder="https://portal.packzy.com/api/v1"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
              />
            </div>
          </div>

          {/* Provider-Specific Secret Credentials Input (Encrypted Server Vault) */}
          <div className="p-3.5 rounded-xl bg-white border border-emerald-200 space-y-3">
            <p className="text-xs font-bold text-slate-800">
              অফিশিয়াল এপিআই ক্রেডেনশিয়াল (সেভ করলে স্বয়ংক্রিয়ভাবে সার্ভার ভল্টে সংরক্ষিত ও যাচাই হবে):
            </p>
            {editingCourier.provider === 'steadfast' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Steadfast Api-Key
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.apiKey}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, apiKey: e.target.value })
                    }
                    placeholder="নতুন Api-Key লিখুন (অপরিবর্তিত রাখতে ফাঁকা রাখুন)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Steadfast Secret-Key
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.secretKey}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, secretKey: e.target.value })
                    }
                    placeholder="নতুন Secret-Key লিখুন (অপরিবর্তিত রাখতে ফাঁকা রাখুন)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {editingCourier.provider === 'redx' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  REDX JWT Access Token (Bearer Token)
                </label>
                <input
                  type="password"
                  value={courierSecrets.accessToken}
                  onChange={(e) =>
                    setCourierSecrets({ ...courierSecrets, accessToken: e.target.value })
                  }
                  placeholder="REDX OpenAPI Access Token লিখুন"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                />
              </div>
            )}

            {editingCourier.provider === 'pathao' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pathao Client ID
                  </label>
                  <input
                    type="text"
                    value={courierSecrets.clientId}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, clientId: e.target.value })
                    }
                    placeholder="Pathao Client ID"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pathao Client Secret
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.clientSecret}
                    onChange={(e) =>
                      setCourierSecrets({
                        ...courierSecrets,
                        clientSecret: e.target.value,
                      })
                    }
                    placeholder="Pathao Client Secret"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pathao Merchant Email / Username
                  </label>
                  <input
                    type="text"
                    value={courierSecrets.username}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, username: e.target.value })
                    }
                    placeholder="merchant@example.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pathao Merchant Password
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.password}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, password: e.target.value })
                    }
                    placeholder="Pathao Password"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {editingCourier.provider === 'other' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    API Key
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.apiKey}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, apiKey: e.target.value })
                    }
                    placeholder="API Key"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Secret Key / Token
                  </label>
                  <input
                    type="password"
                    value={courierSecrets.secretKey}
                    onChange={(e) =>
                      setCourierSecrets({ ...courierSecrets, secretKey: e.target.value })
                    }
                    placeholder="Secret Key"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={editingCourier.enabled !== false}
                onChange={(e) =>
                  setEditingCourier({
                    ...editingCourier,
                    enabled: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-[#064E3B] focus:ring-[#064E3B]"
              />
              <span>চেকআউট কুরিয়ার ভেরিফিকেশনের জন্য এই কুরিয়ার সক্রিয় রাখুন</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingCourier(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {isSaving
                    ? 'সংরক্ষণ ও যাচাই হচ্ছে...'
                    : 'Save & Connect (সংরক্ষণ ও স্বয়ংক্রিয় সংযোগ)'}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Live Courier Customer History Test Utility for Admin */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <h4 className="font-display text-xs sm:text-sm font-bold text-slate-800">
          গ্রাহকের মোবাইল নম্বর দিয়ে কুরিয়ার রিপোর্ট টেস্ট করুন:
        </h4>
        <form
          onSubmit={handleTestPhoneLookup}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="tel"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="গ্রাহকের ১১ ডিজিটের মোবাইল নম্বর লিখুন (017XXXXXXXX)"
            className="flex-1 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm"
          />
          <button
            type="submit"
            disabled={isCheckingPhone}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            {isCheckingPhone ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>কুরিয়ার রিপোর্ট চেক করুন</span>
          </button>
        </form>

        {testPhoneReport && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-slate-900">
                  মোবাইল নম্বর: {testPhoneReport.phone}
                </span>
                <span className="ml-2 text-slate-500">
                  (সোর্স: {testPhoneReport.sourceSummary})
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                সংগ্রহের সময়:{' '}
                {new Date(testPhoneReport.retrievedAt).toLocaleString('bn-BD')}
              </span>
            </div>

            {!testPhoneReport.hasRecords ? (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                {testPhoneReport.noRecordsMessageBn ||
                  'এই নম্বরে সংযুক্ত কুরিয়ার অ্যাকাউন্টে কোনো পূর্ববর্তী পার্সেল তথ্য পাওয়া যায়নি।'}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                  <p className="text-[11px] text-slate-500">মোট পার্সেল</p>
                  <p className="text-base font-bold text-slate-900">
                    {testPhoneReport.totalParcels}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <p className="text-[11px] text-emerald-700">ডেলিভারড</p>
                  <p className="text-base font-bold text-emerald-800">
                    {testPhoneReport.totalDelivered}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <p className="text-[11px] text-amber-700">ক্যানসেলড/ব্যর্থ</p>
                  <p className="text-base font-bold text-amber-800">
                    {testPhoneReport.totalCancelled}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                  <p className="text-[11px] text-rose-700">রিটার্নড</p>
                  <p className="text-base font-bold text-rose-800">
                    {testPhoneReport.totalReturned}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
