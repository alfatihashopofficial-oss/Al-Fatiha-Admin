import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Edit3,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { OrderRecord, PaymentGatewayConfig } from '../../types/commerce';
import {
  DEFAULT_PAYMENT_GATEWAYS,
  adminDeletePaymentGateway,
  adminSaveAndConnectProvider,
  adminSavePaymentGateway,
  adminTogglePaymentGateway,
  adminUpdateGatewayNumber,
  adminVerifyOrderDeliveryPayment,
  subscribeToPaymentGateways,
} from '../../services/orderSystemService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface PaymentGatewayAdminSectionProps {
  orders: OrderRecord[];
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export const PaymentGatewayAdminSection: React.FC<PaymentGatewayAdminSectionProps> = ({
  orders,
  onFeedback,
}) => {
  const [gateways, setGateways] = useState<PaymentGatewayConfig[]>(DEFAULT_PAYMENT_GATEWAYS);
  const [quickNumbers, setQuickNumbers] = useState<Record<string, string>>({});
  const [savingGatewayId, setSavingGatewayId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [verifyingOrderId, setVerifyingOrderId] = useState<string | null>(null);
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});
  const [apiSecrets, setApiSecrets] = useState<{
    storePassword: string;
    appKey: string;
    appSecret: string;
    username: string;
    password: string;
    publicKey: string;
    privateKey: string;
  }>({
    storePassword: '',
    appKey: '',
    appSecret: '',
    username: '',
    password: '',
    publicKey: '',
    privateKey: '',
  });

  const [form, setForm] = useState<{
    id: string;
    name: string;
    type: string;
    enabled: boolean;
    merchantNumber: string;
    merchantType: 'personal' | 'merchant' | 'agent';
    environment: 'sandbox' | 'live';
    merchantId: string;
    storeId: string;
    baseUrl: string;
    callbackUrl: string;
    instructionsBn: string;
  }>({
    id: '',
    name: '',
    type: 'bkash',
    enabled: true,
    merchantNumber: '',
    merchantType: 'personal',
    environment: 'live',
    merchantId: '',
    storeId: '',
    baseUrl: '',
    callbackUrl: '',
    instructionsBn: '',
  });

  useEffect(() => {
    const unsub = subscribeToPaymentGateways((list) => {
      setGateways(list);
    });
    return unsub;
  }, []);

  const resetForm = () => {
    setForm({
      id: '',
      name: '',
      type: 'bkash',
      enabled: true,
      merchantNumber: '',
      merchantType: 'personal',
      environment: 'live',
      merchantId: '',
      storeId: '',
      baseUrl: '',
      callbackUrl: '',
      instructionsBn: '',
    });
    setApiSecrets({
      storePassword: '',
      appKey: '',
      appSecret: '',
      username: '',
      password: '',
      publicKey: '',
      privateKey: '',
    });
  };

  const handleSaveGateway = async () => {
    if (!form.name.trim()) {
      onFeedback('error', 'পেমেন্ট গেটওয়ের নাম লিখুন (যেমন: bKash / Nagad / SSLCOMMERZ)।');
      return;
    }
    setIsSaving(true);
    try {
      const cleanType = form.type.trim().toLowerCase();
      let gatewayId = form.id.trim();
      if (!gatewayId) {
        if (cleanType === 'bkash') {
          gatewayId = 'gateway-bkash';
        } else if (cleanType === 'nagad') {
          gatewayId = 'gateway-nagad';
        } else if (cleanType === 'rocket') {
          gatewayId = 'gateway-rocket';
        } else if (cleanType === 'upay') {
          gatewayId = 'gateway-upay';
        } else {
          gatewayId = `gateway-${cleanType}-${Date.now().toString().slice(-4)}`;
        }
      } else {
        // Prevent accidental ID collision or overwriting the opposite gateway
        if (gatewayId === 'gateway-bkash' && cleanType !== 'bkash') {
          gatewayId = `gateway-${cleanType}-${Date.now().toString().slice(-4)}`;
        } else if (gatewayId === 'gateway-nagad' && cleanType !== 'nagad') {
          gatewayId = `gateway-${cleanType}-${Date.now().toString().slice(-4)}`;
        }
      }
      const nowIso = new Date().toISOString();

      await adminSavePaymentGateway({
        id: gatewayId,
        name: form.name.trim(),
        type: cleanType,
        enabled: form.enabled,
        merchantNumber: form.merchantNumber.trim(),
        merchantType: form.merchantType,
        environment: form.environment,
        merchantId: form.merchantId.trim(),
        storeId: form.storeId.trim(),
        baseUrl: form.baseUrl.trim(),
        callbackUrl: form.callbackUrl.trim(),
        instructionsBn: form.instructionsBn.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      // If admin also entered official API credentials, run the automated Save & Connect pipeline
      const credsToSave: Record<string, string> = {};
      if (cleanType === 'sslcommerz') {
        if (form.storeId.trim() || form.merchantId.trim()) {
          credsToSave.storeId = form.storeId.trim() || form.merchantId.trim();
        }
        if (apiSecrets.storePassword.trim()) {
          credsToSave.storePassword = apiSecrets.storePassword.trim();
        }
      } else if (cleanType === 'bkash') {
        if (apiSecrets.appKey.trim()) credsToSave.appKey = apiSecrets.appKey.trim();
        if (apiSecrets.appSecret.trim()) credsToSave.appSecret = apiSecrets.appSecret.trim();
        if (apiSecrets.username.trim()) credsToSave.username = apiSecrets.username.trim();
        if (apiSecrets.password.trim()) credsToSave.password = apiSecrets.password.trim();
        if (form.merchantNumber.trim()) credsToSave.merchantNumber = form.merchantNumber.trim();
      } else if (cleanType === 'nagad') {
        if (form.merchantId.trim()) credsToSave.merchantId = form.merchantId.trim();
        if (form.merchantNumber.trim()) credsToSave.merchantNumber = form.merchantNumber.trim();
        if (apiSecrets.publicKey.trim()) credsToSave.publicKey = apiSecrets.publicKey.trim();
        if (apiSecrets.privateKey.trim()) credsToSave.privateKey = apiSecrets.privateKey.trim();
      } else if (cleanType === 'rocket') {
        if (form.merchantId.trim()) credsToSave.merchantId = form.merchantId.trim();
        if (apiSecrets.storePassword.trim())
          credsToSave.merchantPassword = apiSecrets.storePassword.trim();
        if (form.merchantNumber.trim()) credsToSave.merchantNumber = form.merchantNumber.trim();
      }

      if (Object.keys(credsToSave).length >= 2) {
        const autoRes = await adminSaveAndConnectProvider({
          providerId: cleanType,
          category: 'payment',
          displayName: form.name.trim(),
          environment: form.environment,
          enabled: form.enabled,
          baseUrl: form.baseUrl.trim() || undefined,
          credentials: credsToSave,
        });
        onFeedback(autoRes.ok ? 'success' : 'error', autoRes.messageBn);
      } else {
        onFeedback('success', `"${form.name}" পেমেন্ট গেটওয়ে সফলভাবে সংরক্ষিত হয়েছে।`);
      }

      resetForm();
    } catch (err) {
      onFeedback(
        'error',
        err instanceof Error ? err.message : 'গেটওয়ে সংরক্ষণ করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Orders that have delivery charge payment transactions or pending verification
  const deliveryPaymentOrders = orders.filter(
    (o) =>
      Boolean(o.deliveryChargeTransactionId) ||
      o.deliveryChargePaymentStatus === 'pending_verification' ||
      o.deliveryChargePaymentStatus === 'verified'
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-[#064E3B]" />
          পেমেন্ট গেটওয়ে ম্যানেজমেন্ট ও ডেলিভারি চার্জ ভেরিফিকেশন
        </h2>
        <p className="text-xs text-slate-600 mt-0.5">
          বিকাশ (bKash), নগদ (Nagad), SSLCommerz বা অন্যান্য পেমেন্ট গেটওয়ে কনফিগার করুন এবং রিসেলারদের প্রথম ৩টি অর্ডারের ডেলিভারি চার্জ পেমেন্ট যাচাই করুন।
        </p>
      </div>

      {/* Configured Gateways List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {gateways.map((gw) => (
          <div
            key={gw.id}
            className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black text-slate-900">{gw.name}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 text-slate-700">
                    {gw.type}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      gw.environment === 'live'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {gw.environment}
                  </span>
                </div>
                <p className="text-slate-600 font-mono mt-1">
                  নম্বর: <b>{gw.merchantNumber || 'নির্ধারিত নয়'}</b> ({gw.merchantType || 'personal'})
                </p>
              </div>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gw.enabled !== false}
                  onChange={async (e) => {
                    try {
                      await adminTogglePaymentGateway(gw.id, e.target.checked);
                      onFeedback(
                        'success',
                        `${gw.name} ${e.target.checked ? 'সক্রিয় (Enabled)' : 'নিষ্ক্রিয় (Disabled)'} করা হয়েছে।`
                      );
                    } catch {
                      onFeedback('error', 'স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে।');
                    }
                  }}
                  className="w-4 h-4 text-[#064E3B] rounded"
                />
                <span className="font-bold text-slate-700">
                  {gw.enabled !== false ? 'Enabled' : 'Disabled'}
                </span>
              </label>
            </div>

            {gw.instructionsBn && (
              <p className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                {gw.instructionsBn}
              </p>
            )}

            {/* Independent Mobile/Payment Number Editor */}
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-slate-700">
                  {gw.type === 'bkash'
                    ? 'bKash মার্চেন্ট/পার্সোনাল নম্বর'
                    : gw.type === 'nagad'
                    ? 'Nagad মার্চেন্ট/পার্সোনাল নম্বর'
                    : 'পেমেন্ট নম্বর'}:
                </span>
                <span className="text-[10px] text-slate-500 font-medium">
                  (স্বতন্ত্রভাবে সংরক্ষিত হবে)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  value={
                    quickNumbers[gw.id] !== undefined
                      ? quickNumbers[gw.id]
                      : gw.merchantNumber || ''
                  }
                  onChange={(e) =>
                    setQuickNumbers({
                      ...quickNumbers,
                      [gw.id]: e.target.value,
                    })
                  }
                  placeholder="01XXXXXXXXX"
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#064E3B]"
                />
                <button
                  type="button"
                  disabled={savingGatewayId === gw.id}
                  onClick={async () => {
                    const targetNum = (
                      quickNumbers[gw.id] !== undefined
                        ? quickNumbers[gw.id]
                        : gw.merchantNumber || ''
                    ).trim();
                    setSavingGatewayId(gw.id);
                    try {
                      await adminUpdateGatewayNumber(gw.id, targetNum);
                      onFeedback(
                        'success',
                        `${gw.name}-এর নম্বর (${targetNum || 'খালি'}) সফলভাবে সংরক্ষিত হয়েছে। অন্য কোনো গেটওয়ে পরিবর্তিত হয়নি।`
                      );
                    } catch (err) {
                      onFeedback(
                        'error',
                        err instanceof Error ? err.message : 'নম্বর সংরক্ষণ ব্যর্থ হয়েছে।'
                      );
                    } finally {
                      setSavingGatewayId(null);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold text-xs inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingGatewayId === gw.id ? 'সেভ হচ্ছে...' : 'নম্বর সেভ'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() =>
                  setForm({
                    id: gw.id,
                    name: gw.name,
                    type: gw.type,
                    enabled: gw.enabled !== false,
                    merchantNumber: gw.merchantNumber || '',
                    merchantType: gw.merchantType || 'personal',
                    environment: gw.environment || 'live',
                    merchantId: gw.merchantId || '',
                    storeId: gw.storeId || '',
                    baseUrl: gw.baseUrl || '',
                    callbackUrl: gw.callbackUrl || '',
                    instructionsBn: gw.instructionsBn || '',
                  })
                }
                className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold inline-flex items-center gap-1"
              >
                <Edit3 className="w-3.5 h-3.5" />
                সম্পাদনা (Edit)
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await adminDeletePaymentGateway(gw.id);
                    onFeedback('success', 'পেমেন্ট গেটওয়ে মুছে ফেলা হয়েছে।');
                  } catch {
                    onFeedback('error', 'গেটওয়ে মুছে ফেলতে ব্যর্থ।');
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                ডিলিট
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Payment Gateway Form */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#064E3B]" />
            {form.id ? 'পেমেন্ট গেটওয়ে সম্পাদনা করুন' : 'নতুন পেমেন্ট গেটওয়ে যোগ / আপডেট করুন'}
          </h3>
          {form.id && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              ফর্ম রিসেট করুন
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              গেটওয়ে নাম (Gateway Name) *
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="যেমন: bKash (বিকাশ)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              গেটওয়ে ধরন (Gateway Type) *
            </label>
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
            >
              <option value="bkash">bKash (বিকাশ)</option>
              <option value="nagad">Nagad (নগদ)</option>
              <option value="rocket">Rocket (রকেট DBBL)</option>
              <option value="upay">Upay (উপায়)</option>
              <option value="sslcommerz">SSLCOMMERZ</option>
              <option value="manual">Manual / Custom</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              মার্চেন্ট / পার্সোনাল নম্বর (Payment Number)
            </label>
            <input
              type="tel"
              value={form.merchantNumber}
              onChange={(e) => setForm({ ...form, merchantNumber: e.target.value })}
              placeholder="018XXXXXXXX"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              নম্বরের ধরন (Account Type)
            </label>
            <select
              value={form.merchantType}
              onChange={(e) =>
                setForm({
                  ...form,
                  merchantType: e.target.value as 'personal' | 'merchant' | 'agent',
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="personal">1. Personal (পার্সোনাল)</option>
              <option value="agent">2. Agent (এজেন্ট)</option>
              <option value="merchant">3. Merchant / Payment (মার্চেন্ট / পেমেন্ট)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              মোড (Sandbox / Live Mode)
            </label>
            <select
              value={form.environment}
              onChange={(e) =>
                setForm({
                  ...form,
                  environment: e.target.value as 'sandbox' | 'live',
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-semibold"
            >
              <option value="live">Live Mode (প্রোডাকশন)</option>
              <option value="sandbox">Sandbox / Test Mode</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              মার্চেন্ট আইডি / Store ID (ঐচ্ছিক)
            </label>
            <input
              type="text"
              value={form.merchantId}
              onChange={(e) =>
                setForm({ ...form, merchantId: e.target.value, storeId: e.target.value })
              }
              placeholder="Store ID অথবা Merchant ID"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
            />
          </div>
        </div>

        {/* Optional Official Merchant API Credentials for Automated Save & Connect */}
        {(form.type === 'sslcommerz' ||
          form.type === 'bkash' ||
          form.type === 'nagad' ||
          form.type === 'rocket') && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p className="text-[11px] font-bold text-slate-800">
              অফিশিয়াল মার্চেন্ট API ক্রেডেনশিয়াল (প্রদান করলে সেভের সাথে সাথে সার্ভার ভল্টে সংরক্ষিত ও স্বয়ংক্রিয়ভাবে সংযুক্ত হবে):
            </p>
            {form.type === 'sslcommerz' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={form.storeId || form.merchantId}
                  onChange={(e) =>
                    setForm({ ...form, storeId: e.target.value, merchantId: e.target.value })
                  }
                  placeholder="SSLCOMMERZ Store ID"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="password"
                  value={apiSecrets.storePassword}
                  onChange={(e) =>
                    setApiSecrets({ ...apiSecrets, storePassword: e.target.value })
                  }
                  placeholder="SSLCOMMERZ Store Password"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
              </div>
            )}

            {form.type === 'bkash' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={apiSecrets.appKey}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, appKey: e.target.value })}
                  placeholder="bKash PGW App Key"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="password"
                  value={apiSecrets.appSecret}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, appSecret: e.target.value })}
                  placeholder="bKash PGW App Secret"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="text"
                  value={apiSecrets.username}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, username: e.target.value })}
                  placeholder="bKash PGW Username"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="password"
                  value={apiSecrets.password}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, password: e.target.value })}
                  placeholder="bKash PGW Password"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
              </div>
            )}

            {form.type === 'nagad' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  value={apiSecrets.publicKey}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, publicKey: e.target.value })}
                  placeholder="Nagad PGW Public Key (Base64/PEM)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="password"
                  value={apiSecrets.privateKey}
                  onChange={(e) => setApiSecrets({ ...apiSecrets, privateKey: e.target.value })}
                  placeholder="Merchant RSA Private Key (Base64/PEM)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
              </div>
            )}

            {form.type === 'rocket' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={form.merchantId}
                  onChange={(e) => setForm({ ...form, merchantId: e.target.value })}
                  placeholder="DBBL Rocket Sub-Merchant ID"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
                <input
                  type="password"
                  value={apiSecrets.storePassword}
                  onChange={(e) =>
                    setApiSecrets({ ...apiSecrets, storePassword: e.target.value })
                  }
                  placeholder="DBBL Rocket Secret / Password"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono"
                />
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block font-semibold text-slate-700 mb-1">
            রিসেলার পেমেন্ট নির্দেশনা (Payment Instructions in Bangla)
          </label>
          <textarea
            rows={2}
            value={form.instructionsBn}
            onChange={(e) => setForm({ ...form, instructionsBn: e.target.value })}
            placeholder="যেমন: বিকাশ অ্যাপ থেকে Send Money অপশন ব্যবহার করে নির্ধারিত ডেলিভারি চার্জ পাঠিয়ে Transaction ID লিখুন।"
            className="w-full px-3 py-2 rounded-lg border border-slate-200"
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            <span>এই পেমেন্ট গেটওয়েটি সক্রিয় (Enabled) রাখুন</span>
          </label>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveGateway}
            className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold inline-flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            <span>
              {isSaving
                ? 'সংরক্ষণ ও সংযোগ হচ্ছে...'
                : 'Save & Connect (পেমেন্ট গেটওয়ে সংরক্ষণ করুন)'}
            </span>
          </button>
        </div>
      </div>

      {/* Delivery Charge Payment Verification Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              ডেলিভারি চার্জ পেমেন্ট ভেরিফিকেশন তালিকা ({deliveryPaymentOrders.length}টি অর্ডার)
            </h3>
            <p className="text-[11px] text-slate-500">
              প্রথম ৩টি অর্ডারের ক্ষেত্রে রিসেলারদের প্রদত্ত বিকাশ/নগদ Transaction ID যাচাই করে অনুমোদন বা বাতিল করুন।
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">অর্ডার আইডি ও তারিখ</th>
                <th className="py-3 px-4">রিসেলার ও কাস্টমার</th>
                <th className="py-3 px-4">ডেলিভারি এরিয়া ও চার্জ</th>
                <th className="py-3 px-4">মাধ্যম ও Transaction ID</th>
                <th className="py-3 px-4">ভেরিফিকেশন স্ট্যাটাস</th>
                <th className="py-3 px-4 text-right">অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deliveryPaymentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    বর্তমানে কোনো ডেলিভারি চার্জ পেমেন্ট ভেরিফিকেশনের জন্য অপেক্ষমাণ নেই।
                  </td>
                </tr>
              ) : (
                deliveryPaymentOrders.map((order) => (
                  <tr key={order.orderId} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-900">{order.orderId}</div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(order.createdAt).toLocaleDateString('bn-BD')}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{order.customerFullName}</div>
                      <div className="text-[11px] text-slate-500">
                        রিসেলার: {order.ownerEmail} (ডেলিভারি স্কোর:{' '}
                        {order.resellerQualifyingDeliveredOrdersCount ?? 0}/৩)
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">
                        {formatBdtPrice(order.deliveryChargeBdt)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {order.deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে'} ({order.district})
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-slate-800 mr-1.5">
                        {order.deliveryChargePaymentMethod || 'bKash'}
                      </span>
                      <span className="font-mono font-black text-emerald-800">
                        {order.deliveryChargeTransactionId || 'N/A'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                          order.paymentVerificationStatus === 'verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : order.paymentVerificationStatus === 'rejected'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {order.paymentVerificationStatus === 'verified'
                          ? 'Verified (অনুমোদিত)'
                          : order.paymentVerificationStatus === 'rejected'
                          ? 'Rejected (বাতিল)'
                          : 'Pending Verification'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <input
                          type="text"
                          value={verifyNotes[order.orderId] || ''}
                          onChange={(e) =>
                            setVerifyNotes({
                              ...verifyNotes,
                              [order.orderId]: e.target.value,
                            })
                          }
                          placeholder="নোট (ঐচ্ছিক)"
                          className="w-28 px-2 py-1 rounded border border-slate-200 text-[11px]"
                        />
                        <button
                          type="button"
                          disabled={verifyingOrderId === order.orderId}
                          onClick={async () => {
                            setVerifyingOrderId(order.orderId);
                            try {
                              await adminVerifyOrderDeliveryPayment(
                                order.orderId,
                                true,
                                verifyNotes[order.orderId]
                              );
                              onFeedback(
                                'success',
                                `অর্ডার #${order.orderId}-এর ডেলিভারি চার্জ পেমেন্ট ভেরিফাই করা হয়েছে।`
                              );
                            } catch (err) {
                              onFeedback(
                                'error',
                                err instanceof Error ? err.message : 'ভেরিফিকেশন ব্যর্থ।'
                              );
                            } finally {
                              setVerifyingOrderId(null);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          ভেরিফাই
                        </button>
                        <button
                          type="button"
                          disabled={verifyingOrderId === order.orderId}
                          onClick={async () => {
                            setVerifyingOrderId(order.orderId);
                            try {
                              await adminVerifyOrderDeliveryPayment(
                                order.orderId,
                                false,
                                verifyNotes[order.orderId]
                              );
                              onFeedback(
                                'success',
                                `অর্ডার #${order.orderId}-এর ডেলিভারি চার্জ পেমেন্ট প্রত্যাখ্যাত করা হয়েছে।`
                              );
                            } catch (err) {
                              onFeedback(
                                'error',
                                err instanceof Error ? err.message : 'প্রত্যাখ্যান ব্যর্থ।'
                              );
                            } finally {
                              setVerifyingOrderId(null);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          বাতিল
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
