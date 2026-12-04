import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Eye,
  FileText,
  Filter,
  Loader2,
  Phone,
  Save,
  Search,
  ShieldCheck,
  ToggleLeft,
  ToggleRight,
  User,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  DepositPaymentAccountType,
  DepositPaymentMethodConfig,
  OrderRecord,
  ResellerWalletRecord,
  WalletDepositRequestRecord,
  WalletDepositStatus,
  ZiniPayAdminConfig,
  ZiniPaySandboxTestReport,
  ZiniPaySupportedMethod,
} from '../../types/commerce';
import {
  DEFAULT_DEPOSIT_PAYMENT_METHODS,
  adminSaveDepositPaymentMethod,
  adminToggleDepositPaymentMethod,
  adminVerifyResellerOrderPaymentAtomically,
  adminVerifyWalletDepositAtomically,
  fetchAdminZiniPayConfig,
  runAdminZiniPaySandboxTests,
  saveAdminZiniPayConfig,
  subscribeToDepositPaymentSettings,
} from '../../services/adminService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface DepositManagementAdminSectionProps {
  walletDeposits: WalletDepositRequestRecord[];
  wallets: ResellerWalletRecord[];
  orders?: OrderRecord[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const ACCOUNT_TYPE_LABELS: Record<DepositPaymentAccountType, string> = {
  personal: 'Personal (পার্সোনাল)',
  agent: 'Agent (এজেন্ট)',
  merchant: 'Merchant / Payment (মার্চেন্ট / পেমেন্ট)',
};

export const DepositManagementAdminSection: React.FC<
  DepositManagementAdminSectionProps
> = ({ walletDeposits, wallets, orders = [], onNotify }) => {
  // 1. Real-time Deposit Payment Settings (bKash, Nagad & Bank)
  const [methods, setMethods] = useState<DepositPaymentMethodConfig[]>(
    DEFAULT_DEPOSIT_PAYMENT_METHODS
  );
  const [drafts, setDrafts] = useState<Record<string, DepositPaymentMethodConfig>>({});
  const [savingMethodId, setSavingMethodId] = useState<string | null>(null);
  const [togglingMethodId, setTogglingMethodId] = useState<string | null>(null);

  // 2. Deposit Requests Search, Filter, Action & Details Modal State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_verification' | 'verified' | 'rejected'
  >('all');
  const [adminNotesByDepositId, setAdminNotesByDepositId] = useState<
    Record<string, string>
  >({});
  const [processingDepositId, setProcessingDepositId] = useState<string | null>(null);
  const [selectedDepositDetails, setSelectedDepositDetails] =
    useState<WalletDepositRequestRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 3. Order Payment Verification State
  const [verifyingOrderId, setVerifyingOrderId] = useState<string | null>(null);
  const [orderVerifyNotes, setOrderVerifyNotes] = useState<Record<string, string>>({});

  // 4. ZiniPay Payment Gateway State
  const [ziniConfig, setZiniConfig] = useState<ZiniPayAdminConfig | null>(null);
  const [ziniLoading, setZiniLoading] = useState<boolean>(true);
  const [ziniSaving, setZiniSaving] = useState<boolean>(false);
  const [ziniEnabled, setZiniEnabled] = useState<boolean>(true);
  const [ziniMode, setZiniMode] = useState<'sandbox' | 'live'>('sandbox');
  const [ziniApiKeyInput, setZiniApiKeyInput] = useState<string>('');
  const [ziniEnabledMethods, setZiniEnabledMethods] = useState<ZiniPaySupportedMethod[]>([
    'bkash',
    'nagad',
    'rocket',
    'bangla_qr',
  ]);
  const [ziniRedirectUrl, setZiniRedirectUrl] = useState<string>('');
  const [ziniCancelUrl, setZiniCancelUrl] = useState<string>('');
  const [ziniWebhookUrl, setZiniWebhookUrl] = useState<string>('');
  const [ziniRunningTests, setZiniRunningTests] = useState<boolean>(false);
  const [ziniTestReport, setZiniTestReport] = useState<ZiniPaySandboxTestReport | null>(null);

  const loadZiniPayAdminState = async () => {
    setZiniLoading(true);
    try {
      const cfg = await fetchAdminZiniPayConfig();
      setZiniConfig(cfg);
      setZiniEnabled(cfg.enabled);
      setZiniMode(cfg.mode);
      setZiniEnabledMethods(cfg.enabledMethods);
      setZiniRedirectUrl(cfg.redirectUrl);
      setZiniCancelUrl(cfg.cancelUrl);
      setZiniWebhookUrl(cfg.webhookUrl);
    } catch {
      // Non-fatal fallback
    } finally {
      setZiniLoading(false);
    }
  };

  useEffect(() => {
    void loadZiniPayAdminState();
  }, []);

  const handleToggleZiniMethod = (method: ZiniPaySupportedMethod) => {
    setZiniEnabledMethods((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method]
    );
  };

  const handleSaveZiniPaySettings = async () => {
    if (ziniEnabledMethods.length === 0) {
      onNotify('error', 'কমপক্ষে একটি ZiniPay পেমেন্ট মেথড সক্রিয় রাখুন।');
      return;
    }
    setZiniSaving(true);
    try {
      const res = await saveAdminZiniPayConfig({
        enabled: ziniEnabled,
        mode: ziniMode,
        apiKey: ziniApiKeyInput.trim() || undefined,
        enabledMethods: ziniEnabledMethods,
        redirectUrl: ziniRedirectUrl.trim(),
        cancelUrl: ziniCancelUrl.trim(),
        webhookUrl: ziniWebhookUrl.trim(),
      });
      setZiniConfig(res.config);
      setZiniApiKeyInput('');
      onNotify('success', res.messageBn);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'ZiniPay কনফিগারেশন সংরক্ষণ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setZiniSaving(false);
    }
  };

  const handleRunZiniSandboxSuite = async () => {
    setZiniRunningTests(true);
    try {
      const report = await runAdminZiniPaySandboxTests();
      setZiniTestReport(report);
      onNotify(
        report.allPassed ? 'success' : 'info',
        `ZiniPay Sandbox Test Suite সম্পন্ন: ${report.passedCount}/${report.totalCount} টেস্ট পাস করেছে।`
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'ZiniPay Sandbox টেস্ট রান করতে সমস্যা হয়েছে।'
      );
    } finally {
      setZiniRunningTests(false);
    }
  };

  useEffect(() => {
    const unsub = subscribeToDepositPaymentSettings((loaded) => {
      setMethods(loaded);
      setDrafts((prev) => {
        const next: Record<string, DepositPaymentMethodConfig> = { ...prev };
        loaded.forEach((m) => {
          if (!next[m.id]) {
            next[m.id] = { ...m };
          } else {
            next[m.id] = {
              ...next[m.id],
              enabled: m.enabled,
              updatedAt: m.updatedAt,
              updatedBy: m.updatedBy,
              receivingNumber:
                next[m.id].receivingNumber === '' && m.receivingNumber
                  ? m.receivingNumber
                  : next[m.id].receivingNumber,
              bankName: m.bankName ?? next[m.id].bankName,
              bankBranch: m.bankBranch ?? next[m.id].bankBranch,
              bankAccountName: m.bankAccountName ?? next[m.id].bankAccountName,
              bankAccountNumber: m.bankAccountNumber ?? next[m.id].bankAccountNumber,
              bankRoutingNumber: m.bankRoutingNumber ?? next[m.id].bankRoutingNumber,
              apiStatus: m.apiStatus ?? next[m.id].apiStatus,
            };
          }
        });
        return next;
      });
    });
    return () => unsub();
  }, []);

  const walletByUid = useMemo(() => {
    const map = new Map<string, ResellerWalletRecord>();
    wallets.forEach((w) => map.set(w.resellerUid, w));
    return map;
  }, [wallets]);

  const activeConfiguredMethods = useMemo(
    () =>
      methods.filter(
        (m) =>
          m.enabled &&
          Boolean(
            (m.receivingNumber && m.receivingNumber.trim()) ||
              (m.bankAccountNumber && m.bankAccountNumber.trim())
          )
      ),
    [methods]
  );

  const handleCopyText = (text: string, key: string) => {
    if (!text) return;
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleUpdateDraft = (
    id: string,
    patch: Partial<DepositPaymentMethodConfig>
  ) => {
    setDrafts((prev) => {
      const current =
        prev[id] ||
        methods.find((m) => m.id === id) ||
        DEFAULT_DEPOSIT_PAYMENT_METHODS[0];
      return {
        ...prev,
        [id]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const handleSaveMethod = async (id: string) => {
    const draft = drafts[id] || methods.find((m) => m.id === id);
    if (!draft) return;

    setSavingMethodId(id);
    try {
      const saved = await adminSaveDepositPaymentMethod({
        id: draft.id,
        method: draft.method,
        name: draft.name,
        receivingNumber: draft.receivingNumber,
        accountType: draft.accountType || 'personal',
        enabled: draft.enabled,
        instructionsBn: draft.instructionsBn,
        bankName: draft.bankName,
        bankBranch: draft.bankBranch,
        bankAccountName: draft.bankAccountName,
        bankAccountNumber: draft.bankAccountNumber,
        bankRoutingNumber: draft.bankRoutingNumber,
        apiStatus: draft.apiStatus,
      });
      setDrafts((prev) => ({ ...prev, [id]: { ...saved } }));
      onNotify(
        'success',
        `${saved.name} ডিপোজিট পেমেন্ট সেটিংস সফলভাবে সংরক্ষণ করা হয়েছে।`
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : 'ডিপোজিট পেমেন্ট সেটিংস সংরক্ষণ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setSavingMethodId(null);
    }
  };

  const handleToggleMethod = async (method: DepositPaymentMethodConfig) => {
    const draft = drafts[method.id] || method;
    const nextEnabled = !draft.enabled;

    if (
      nextEnabled &&
      !draft.receivingNumber.trim() &&
      !draft.bankAccountNumber?.trim()
    ) {
      onNotify(
        'error',
        `${draft.name} সক্রিয় (Enable) করার পূর্বে প্রথমে টাকা গ্রহণের নম্বর বা ব্যাংক তথ্য লিখে সেভ করুন।`
      );
      return;
    }

    setTogglingMethodId(method.id);
    try {
      const saved = await adminSaveDepositPaymentMethod({
        id: draft.id,
        method: draft.method,
        name: draft.name,
        receivingNumber: draft.receivingNumber,
        accountType: draft.accountType || 'personal',
        enabled: nextEnabled,
        instructionsBn: draft.instructionsBn,
        bankName: draft.bankName,
        bankBranch: draft.bankBranch,
        bankAccountName: draft.bankAccountName,
        bankAccountNumber: draft.bankAccountNumber,
        bankRoutingNumber: draft.bankRoutingNumber,
        apiStatus: draft.apiStatus,
      });
      setDrafts((prev) => ({ ...prev, [method.id]: { ...saved } }));
      onNotify(
        'success',
        `${saved.name} ডিপোজিট মাধ্যম ${
          saved.enabled ? 'সক্রিয় (Enabled)' : 'নিষ্ক্রিয় (Disabled)'
        } করা হয়েছে।`
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'স্ট্যাটাস পরিবর্তন করতে সমস্যা হয়েছে।'
      );
    } finally {
      setTogglingMethodId(null);
    }
  };

  // Orders awaiting payment verification
  const pendingPaymentOrders = useMemo(() => {
    return orders.filter(
      (o) =>
        o.paymentVerificationStatus === 'pending_verification' ||
        o.deliveryChargePaymentStatus === 'pending_verification'
    );
  }, [orders]);

  const handleVerifyOrderPayment = async (
    orderId: string,
    decision: 'verified' | 'rejected'
  ) => {
    setVerifyingOrderId(orderId);
    try {
      const res = await adminVerifyResellerOrderPaymentAtomically({
        orderId,
        decision,
        adminNote: orderVerifyNotes[orderId] || undefined,
      });
      onNotify('success', res.messageBn);
      setOrderVerifyNotes((prev) => {
        const next = { ...prev };
        delete next[orderId];
        return next;
      });
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'অর্ডার পেমেন্ট ভেরিফিকেশন ব্যর্থ হয়েছে।'
      );
    } finally {
      setVerifyingOrderId(null);
    }
  };

  const handleProcessDeposit = async (
    deposit: WalletDepositRequestRecord,
    decision: 'verified' | 'rejected'
  ) => {
    const note = (adminNotesByDepositId[deposit.depositId] ?? '').trim();
    if (decision === 'rejected' && note.length < 3) {
      onNotify(
        'error',
        'ডিপোজিট প্রত্যাখ্যান (Reject) করার কারণ কমপক্ষে ৩ অক্ষরে নোটে লিখুন।'
      );
      return;
    }

    setProcessingDepositId(deposit.depositId);
    try {
      await adminVerifyWalletDepositAtomically({
        depositId: deposit.depositId,
        decision,
        adminNote:
          note ||
          (decision === 'verified'
            ? 'অ্যাডমিন কর্তৃক TrxID যাচাইকৃত ও ওয়ালেটে যুক্ত।'
            : 'ট্রানজেকশন আইডি মেলেনি।'),
      });
      onNotify(
        'success',
        decision === 'verified'
          ? `ডিপোজিট #${deposit.depositId} (৳${deposit.amountBdt}) ভেরিফাই করা হয়েছে এবং ওয়ালেটে যুক্ত হয়েছে।`
          : `ডিপোজিট #${deposit.depositId} প্রত্যাখ্যান (Rejected) করা হয়েছে।`
      );
      setAdminNotesByDepositId((prev) => {
        const next = { ...prev };
        delete next[deposit.depositId];
        return next;
      });
      if (selectedDepositDetails?.depositId === deposit.depositId) {
        setSelectedDepositDetails(null);
      }
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : 'ডিপোজিট রিকোয়েস্ট প্রসেস করতে ব্যর্থ হয়েছে।'
      );
    } finally {
      setProcessingDepositId(null);
    }
  };

  // Filtered Deposit Requests
  const filteredDeposits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return walletDeposits.filter((dep) => {
      if (statusFilter !== 'all' && dep.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        dep.depositId,
        dep.resellerName,
        dep.resellerEmail,
        dep.resellerUid,
        dep.senderMobile,
        dep.receivingNumber || '',
        dep.transactionId,
        dep.paymentMethod,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [walletDeposits, statusFilter, searchQuery]);

  // Summary metrics
  const stats = useMemo(() => {
    let pendingCount = 0;
    let pendingAmount = 0;
    let verifiedCount = 0;
    let verifiedAmount = 0;
    let rejectedCount = 0;

    walletDeposits.forEach((d) => {
      if (d.status === 'pending_verification') {
        pendingCount += 1;
        pendingAmount += Number(d.amountBdt || 0);
      } else if (d.status === 'verified') {
        verifiedCount += 1;
        verifiedAmount += Number(d.amountBdt || 0);
      } else if (d.status === 'rejected') {
        rejectedCount += 1;
      }
    });

    return {
      totalCount: walletDeposits.length,
      pendingCount,
      pendingAmount,
      verifiedCount,
      verifiedAmount,
      rejectedCount,
    };
  }, [walletDeposits]);

  const getDepositStatusBadge = (status: WalletDepositStatus) => {
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
          <CheckCircle2 className="w-3 h-3 text-emerald-700" />
          ভেরিফাইড (Verified)
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
          <XCircle className="w-3 h-3 text-rose-700" />
          প্রত্যাখ্যাত (Rejected)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
        <Clock className="w-3 h-3 text-amber-700" />
        পেন্ডিং (Pending)
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* ========================================================================= */}
      {/* SECTION 0: ZINIPAY AUTOMATED PAYMENT GATEWAY MANAGEMENT                   */}
      {/* ========================================================================= */}
      <div className="p-5 rounded-2xl bg-white border-2 border-emerald-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-[#064E3B] text-white text-[11px] font-black tracking-wider uppercase">
                ZiniPay Gateway
              </span>
              <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                ZiniPay অটোমেটেড পেমেন্ট গেটওয়ে (API & Webhook Management)
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Base URL: <code className="font-mono text-slate-700">https://api.zinipay.com</code> • Create: <code className="font-mono text-slate-700">POST /v1/payment/create</code> • Verify: <code className="font-mono text-slate-700">POST /v1/payment/verify</code> (শুধুমাত্র সার্ভার ভেরিফিকেশনে <code className="font-mono font-bold text-emerald-700">COMPLETED</code> হলেই পেমেন্ট সফল গণ্য হয়)।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                ziniConfig?.hasApiKeyConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-sky-50 text-sky-800 border-sky-300'
              }`}
            >
              {ziniConfig?.hasApiKeyConfigured
                ? `● API Key সংযুক্ত (${ziniMode.toUpperCase()})`
                : '● Sandbox Simulator প্রস্তুত'}
            </span>
            <button
              type="button"
              onClick={() => setZiniEnabled((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
                ziniEnabled
                  ? 'bg-emerald-600 text-white border-emerald-700'
                  : 'bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              {ziniEnabled ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
              {ziniEnabled ? 'ZiniPay সক্রিয় (Enabled)' : 'ZiniPay নিষ্ক্রিয় (Disabled)'}
            </button>
          </div>
        </div>

        {ziniLoading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
            <span>ZiniPay গেটওয়ে কনফিগারেশন লোড হচ্ছে...</span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Mode Selector */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  গেটওয়ে এনভায়রনমেন্ট মোড (Gateway Mode):
                </label>
                <select
                  value={ziniMode}
                  onChange={(e) => setZiniMode(e.target.value as 'sandbox' | 'live')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
                >
                  <option value="sandbox">Sandbox / Test Mode (স্যান্ডবক্স টেস্ট মোড)</option>
                  <option value="live">Live Production Mode (লাইভ মার্চেন্ট মোড)</option>
                </select>
                <p className="text-[11px] text-slate-500">
                  {ziniMode === 'live'
                    ? 'সতর্কতা: বৈধ ZiniPay মার্চেন্ট API Key ছাড়া Live মোড সক্রিয় হবে না।'
                    : 'Sandbox মোডে রিসেলার ও অ্যাডমিন নিরাপদে পেমেন্ট ফ্লো টেস্ট করতে পারবেন।'}
                </p>
              </div>

              {/* Secret API Key */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  ZiniPay Secret API Key (<code className="font-mono">zini-api-key</code>):
                </label>
                <input
                  type="password"
                  value={ziniApiKeyInput}
                  onChange={(e) => setZiniApiKeyInput(e.target.value)}
                  placeholder={
                    ziniConfig?.maskedApiKey
                      ? `সংরক্ষিত: ${ziniConfig.maskedApiKey} (পরিবর্তন করতে নতুন কী দিন)`
                      : 'আপনার ZiniPay Secret API Key লিখুন...'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-900"
                />
                <p className="text-[11px] text-slate-500">
                  নিরাপত্তা: API Key সার্ভারে AES-256 এনক্রিপ্টেড ভল্টে সংরক্ষিত থাকে, ব্রাউজারে কখনোই প্রকাশ পায় না।
                </p>
              </div>

              {/* Enabled ZiniPay Methods */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  সমর্থিত ZiniPay পেমেন্ট মেথডসমূহ:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'bkash', label: 'bKash (বিকাশ)' },
                      { id: 'nagad', label: 'Nagad (নগদ)' },
                      { id: 'rocket', label: 'Rocket (রকেট)' },
                      { id: 'bangla_qr', label: 'Bangla QR' },
                    ] as Array<{ id: ZiniPaySupportedMethod; label: string }>
                  ).map((item) => {
                    const checked = ziniEnabledMethods.includes(item.id);
                    return (
                      <label
                        key={item.id}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleZiniMethod(item.id)}
                          className="accent-emerald-600"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Callback & Webhook URLs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Success Redirect URL (<code className="font-mono">redirect_url</code>):
                </label>
                <input
                  type="text"
                  value={ziniRedirectUrl}
                  onChange={(e) => setZiniRedirectUrl(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Cancel URL (<code className="font-mono">cancel_url</code>):
                </label>
                <input
                  type="text"
                  value={ziniCancelUrl}
                  onChange={(e) => setZiniCancelUrl(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Webhook URL (<code className="font-mono">webhook_url</code>):
                </label>
                <input
                  type="text"
                  value={ziniWebhookUrl}
                  onChange={(e) => setZiniWebhookUrl(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <div className="text-xs text-slate-600 font-medium">
                {ziniConfig?.statusMessageBn || 'ZiniPay গেটওয়ে প্রস্তুত।'}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={ziniRunningTests}
                  onClick={handleRunZiniSandboxSuite}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {ziniRunningTests ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>১৫টি Sandbox টেস্ট কেস যাচাই করুন</span>
                </button>

                <button
                  type="button"
                  disabled={ziniSaving}
                  onClick={handleSaveZiniPaySettings}
                  className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {ziniSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>ZiniPay কনফিগারেশন সেভ করুন</span>
                </button>
              </div>
            </div>

            {/* Sandbox Test Report Viewer */}
            {ziniTestReport && (
              <div className="p-4 rounded-xl bg-slate-900 text-slate-100 space-y-3 border border-slate-700">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-emerald-400">
                    ZiniPay Sandbox Diagnostic Report — Passed: {ziniTestReport.passedCount}/{ziniTestReport.totalCount}
                  </div>
                  <button
                    type="button"
                    onClick={() => setZiniTestReport(null)}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    বন্ধ করুন ✕
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {ziniTestReport.results.map((r) => (
                    <div
                      key={r.id}
                      className={`p-2.5 rounded-lg border text-[11px] ${
                        r.passed
                          ? 'bg-emerald-950/50 border-emerald-700/60 text-emerald-100'
                          : 'bg-rose-950/50 border-rose-700/60 text-rose-100'
                      }`}
                    >
                      <div className="font-bold flex items-center justify-between gap-1">
                        <span>{r.scenario}</span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-600/30 text-emerald-300 font-black">
                          {r.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-300 mt-1 font-mono">{r.actual}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent ZiniPay Invoices Table */}
            {ziniConfig?.recentInvoices && ziniConfig.recentInvoices.length > 0 && (
              <div className="pt-2 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  সাম্প্রতিক ZiniPay ইনভয়েস ও ট্রানজেকশন রেকর্ড ({ziniConfig.recentInvoices.length}টি):
                </h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <th className="py-2 px-3 font-bold">Invoice ID</th>
                        <th className="py-2 px-3 font-bold">উদ্দেশ্য / রেফারেন্স</th>
                        <th className="py-2 px-3 font-bold">রিসেলার</th>
                        <th className="py-2 px-3 font-bold">পরিমাণ</th>
                        <th className="py-2 px-3 font-bold">মেথড ও TrxID</th>
                        <th className="py-2 px-3 font-bold">স্ট্যাটাস</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ziniConfig.recentInvoices.slice(0, 15).map((inv) => (
                        <tr key={inv.invoiceId} className="hover:bg-slate-50/80">
                          <td className="py-2 px-3 font-mono font-bold text-slate-900">
                            {inv.invoiceId}
                          </td>
                          <td className="py-2 px-3">
                            <span className="font-bold text-slate-800">{inv.purpose}</span>
                            {inv.orderId && (
                              <span className="block text-[10px] font-mono text-slate-500">
                                Order: #{inv.orderId}
                              </span>
                            )}
                            {inv.depositId && (
                              <span className="block text-[10px] font-mono text-slate-500">
                                Deposit: #{inv.depositId}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <span className="font-semibold text-slate-800">{inv.userName}</span>
                            <span className="block text-[10px] text-slate-500">{inv.userEmail}</span>
                          </td>
                          <td className="py-2 px-3 font-black text-emerald-800">
                            {formatBdtPrice(inv.amountBdt)}
                          </td>
                          <td className="py-2 px-3">
                            <span className="uppercase font-bold text-slate-800">
                              {inv.paymentMethod || inv.preferredMethod || 'N/A'}
                            </span>
                            {inv.transactionId && (
                              <span className="block text-[10px] font-mono text-emerald-700">
                                TrxID: {inv.transactionId}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                inv.status === 'COMPLETED'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : inv.status === 'PENDING'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-rose-100 text-rose-900'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION A: DEPOSIT PAYMENT SETTINGS (bKash, Nagad, Rocket & Bank)         */}
      {/* ========================================================================= */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-[#064E3B]" />
              ম্যানুয়াল পেমেন্ট ও ডিপোজিট সেটিংস (bKash, Nagad, Rocket & Bank)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              রিসেলার ওয়ালেট ডিপোজিট এবং অর্ডার পেমেন্টের জন্য বিকাশ, নগদ, রকেট ও ব্যাংক নম্বর কনফিগার করুন। এখানে সংরক্ষিত নম্বরগুলো স্বয়ংক্রিয়ভাবে সব পেমেন্ট স্ক্রিনে প্রদর্শিত হবে।
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                activeConfiguredMethods.length > 0
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              সক্রিয় ডিপোজিট মাধ্যম: {activeConfiguredMethods.length}টি
            </span>
          </div>
        </div>

        {/* Currently Active Payment Settings Banner */}
        <div
          className={`p-3.5 rounded-xl border text-xs ${
            activeConfiguredMethods.length > 0
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-amber-50/80 border-amber-200 text-amber-950'
          }`}
        >
          <div className="font-bold flex items-center gap-1.5 mb-1.5">
            <ShieldCheck className="w-4 h-4 text-[#064E3B] shrink-0" />
            <span>বর্তমানে রিসেলার অ্যাপে প্রদর্শিত সক্রিয় ডিপোজিট সেটিংস:</span>
          </div>
          {activeConfiguredMethods.length === 0 ? (
            <p className="text-amber-900 font-medium">
              বর্তমানে কোনো ম্যানুয়াল ডিপোজিট পেমেন্ট মাধ্যম সক্রিয় নেই। নিচের বিকাশ, নগদ, রকেট বা ব্যাংক কার্ডে তথ্য লিখে &quot;সক্রিয় (Enable)&quot; করে সেভ করুন।
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {activeConfiguredMethods.map((m) => (
                <div
                  key={m.id}
                  className="p-2.5 rounded-lg bg-white border border-emerald-200 flex items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-bold text-slate-900">{m.name}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                      {m.method === 'bank'
                        ? 'BANK'
                        : m.accountType === 'personal'
                        ? 'পার্সোনাল'
                        : m.accountType === 'agent'
                        ? 'এজেন্ট'
                        : m.accountType === 'merchant'
                        ? 'মার্চেন্ট / পেমেন্ট'
                        : 'পেমেন্ট নম্বর'}
                    </span>
                    <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                      {m.method === 'bank'
                        ? `${m.bankName || 'Bank'} · A/C: ${m.bankAccountNumber || m.receivingNumber}`
                        : m.instructionsBn}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono font-black text-sm text-[#064E3B] block">
                      {m.receivingNumber || m.bankAccountNumber}
                    </span>
                    <span className="text-[10px] text-emerald-700 font-bold">
                      ● সক্রিয় ({m.apiStatus === 'api_ready' ? 'API Ready' : 'Manual'})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Configuration Cards for bKash, Nagad, Rocket & Bank */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {methods.map((method) => {
            const draft = drafts[method.id] || method;
            const isBkash = method.method === 'bkash';
            const isNagad = method.method === 'nagad';
            const isRocket = method.method === 'rocket';
            const isBank = method.method === 'bank';
            const isSaving = savingMethodId === method.id;
            const isToggling = togglingMethodId === method.id;

            return (
              <div
                key={method.id}
                className={`p-4 sm:p-5 rounded-2xl border-2 transition-all space-y-4 ${
                  draft.enabled && (draft.receivingNumber?.trim() || draft.bankAccountNumber?.trim())
                    ? isBkash
                      ? 'border-pink-300 bg-pink-50/20'
                      : isNagad
                      ? 'border-orange-300 bg-orange-50/20'
                      : isRocket
                      ? 'border-purple-300 bg-purple-50/20'
                      : 'border-indigo-300 bg-indigo-50/20'
                    : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-black text-white ${
                        isBkash
                          ? 'bg-pink-600'
                          : isNagad
                          ? 'bg-orange-600'
                          : isRocket
                          ? 'bg-purple-700'
                          : 'bg-indigo-700'
                      }`}
                    >
                      {isBkash ? 'bKash' : isNagad ? 'Nagad' : isRocket ? 'Rocket' : 'Bank'}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        {draft.name}
                      </h4>
                      <span className="text-[11px] text-slate-500">
                        {draft.enabled && (draft.receivingNumber?.trim() || draft.bankAccountNumber?.trim())
                          ? `রিসেলার অ্যাপে সক্রিয় (${draft.receivingNumber || draft.bankAccountNumber})`
                          : 'রিসেলার অ্যাপে নিষ্ক্রিয় (Hidden)'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isToggling || isSaving}
                    onClick={() => handleToggleMethod(method)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                      draft.enabled && (draft.receivingNumber?.trim() || draft.bankAccountNumber?.trim())
                        ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {isToggling ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : draft.enabled && (draft.receivingNumber?.trim() || draft.bankAccountNumber?.trim()) ? (
                      <ToggleRight className="w-4 h-4" />
                    ) : (
                      <ToggleLeft className="w-4 h-4 text-slate-400" />
                    )}
                    <span>
                      {draft.enabled && (draft.receivingNumber?.trim() || draft.bankAccountNumber?.trim())
                        ? 'সক্রিয় (Enabled)'
                        : 'নিষ্ক্রিয় (Disabled)'}
                    </span>
                  </button>
                </div>

                {isBank ? (
                  /* Bank Transfer Fields */
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          ব্যাংকের নাম (Bank Name) *:
                        </label>
                        <input
                          type="text"
                          value={draft.bankName || ''}
                          onChange={(e) =>
                            handleUpdateDraft(method.id, { bankName: e.target.value })
                          }
                          placeholder="যেমন: Islami Bank / DBBL"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          শাখা (Branch):
                        </label>
                        <input
                          type="text"
                          value={draft.bankBranch || ''}
                          onChange={(e) =>
                            handleUpdateDraft(method.id, { bankBranch: e.target.value })
                          }
                          placeholder="যেমন: Dhanmondi Branch"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          হিসাবধারীর নাম (Account Name):
                        </label>
                        <input
                          type="text"
                          value={draft.bankAccountName || ''}
                          onChange={(e) =>
                            handleUpdateDraft(method.id, { bankAccountName: e.target.value })
                          }
                          placeholder="যেমন: Al Fatiha Enterprise"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          অ্যাকাউন্ট নম্বর (Account Number) *:
                        </label>
                        <input
                          type="text"
                          value={draft.bankAccountNumber || draft.receivingNumber || ''}
                          onChange={(e) =>
                            handleUpdateDraft(method.id, {
                              bankAccountNumber: e.target.value,
                              receivingNumber: e.target.value,
                            })
                          }
                          placeholder="2050XXXXXXXXXXXXX"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs font-bold"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        রাউটিং নম্বর (Routing Number):
                      </label>
                      <input
                        type="text"
                        value={draft.bankRoutingNumber || ''}
                        onChange={(e) =>
                          handleUpdateDraft(method.id, { bankRoutingNumber: e.target.value })
                        }
                        placeholder="যেমন: 125270..."
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-mono text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  /* bKash & Nagad Mobile Number Fields */
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        টাকা গ্রহণের মোবাইল নম্বর (Receiving Number):
                      </label>
                      <div className="relative">
                        <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          value={draft.receivingNumber}
                          onChange={(e) =>
                            handleUpdateDraft(method.id, {
                              receivingNumber: e.target.value,
                            })
                          }
                          placeholder="01XXXXXXXXX"
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        পেমেন্ট নম্বর টাইপ (Payment Number Type) *:
                      </label>
                      <select
                        value={draft.accountType || 'personal'}
                        onChange={(e) =>
                          handleUpdateDraft(method.id, {
                            accountType: e.target.value as DepositPaymentAccountType,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
                      >
                        <option value="personal">1. Personal (পার্সোনাল)</option>
                        <option value="agent">2. Agent (এজেন্ট)</option>
                        <option value="merchant">3. Merchant / Payment (মার্চেন্ট / পেমেন্ট)</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Future API Readiness Selector */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    গেটওয়ে ইন্টিগ্রেশন মোড (API Readiness Status):
                  </label>
                  <select
                    value={draft.apiStatus || 'manual'}
                    onChange={(e) =>
                      handleUpdateDraft(method.id, {
                        apiStatus: e.target.value as 'manual' | 'api_ready',
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                  >
                    <option value="manual">ম্যানুয়াল TrxID ভেরিফিকেশন (Manual Verification Mode)</option>
                    <option value="api_ready">স্বয়ংক্রিয় এপিআই গেটওয়ে রেডি (Automated API Gateway Mode)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    পেমেন্ট নির্দেশনা (বাংলায়):
                  </label>
                  <textarea
                    rows={2}
                    value={draft.instructionsBn}
                    onChange={(e) =>
                      handleUpdateDraft(method.id, {
                        instructionsBn: e.target.value,
                      })
                    }
                    placeholder="রিসেলারদের জন্য ডিপোজিট করার নির্দেশনা বাংলায় লিখুন..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.enabled)}
                      onChange={(e) =>
                        handleUpdateDraft(method.id, {
                          enabled: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>রিসেলার অ্যাপে এই পেমেন্ট মাধ্যমটি চালু রাখুন</span>
                  </label>

                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSaveMethod(method.id)}
                    className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>সেটিংস সেভ করুন</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION B: RESELLER ORDER PAYMENT VERIFICATION QUEUE                      */}
      {/* ========================================================================= */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#064E3B]" />
              অর্ডার পেমেন্ট ভেরিফিকেশন কিউ ({pendingPaymentOrders.length}টি অপেক্ষমাণ)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              রিসেলারদের অর্ডার পেমেন্ট (ডেলিভারি চার্জ, ৫০% আংশিক বা ১০০% সম্পূর্ণ পেমেন্ট)-এর TrxID ও প্রেরক নম্বর যাচাই করে অনুমোদন বা বাতিল করুন।
            </p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200">
            অপেক্ষমাণ: {pendingPaymentOrders.length}টি
          </span>
        </div>

        {pendingPaymentOrders.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            ✓ বর্তমানে কোনো অর্ডার পেমেন্ট ভেরিফিকেশনের জন্য অপেক্ষমাণ নেই। সকল পেমেন্ট অনুমোদিত।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3">অর্ডার আইডি</th>
                  <th className="py-2.5 px-3">কাস্টমার ও রিসেলার</th>
                  <th className="py-2.5 px-3">পেমেন্টের ধরন ও পরিমাণ</th>
                  <th className="py-2.5 px-3">মাধ্যম ও প্রেরক</th>
                  <th className="py-2.5 px-3">Transaction ID (TrxID)</th>
                  <th className="py-2.5 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingPaymentOrders.map((ord) => {
                  const isVerifying = verifyingOrderId === ord.orderId;
                  const paymentTypeBn =
                    ord.submittedPaymentType === 'full_100'
                      ? '১০০% সম্পূর্ণ পেমেন্ট'
                      : ord.submittedPaymentType === 'partial_50'
                      ? '৫০% আংশিক পেমেন্ট'
                      : 'ডেলিভারি চার্জ অগ্রিম';
                  const amount = ord.submittedPaymentAmountBdt || ord.deliveryChargeBdt;

                  return (
                    <tr key={ord.orderId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-mono font-bold text-slate-900">{ord.orderId}</div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(ord.createdAt).toLocaleDateString('bn-BD')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{ord.customerFullName}</div>
                        <div className="text-[10px] text-slate-500">{ord.ownerEmail || ord.resellerUid}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-[#064E3B] block">৳{amount}</span>
                        <span className="text-[10px] text-slate-600">{paymentTypeBn}</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold uppercase text-slate-800 block">
                          {ord.submittedPaymentMethod || ord.deliveryChargePaymentMethod || 'bKash'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          প্রেরক: {ord.submittedSenderMobile || 'N/A'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1 font-mono font-black text-emerald-800 text-xs">
                          <span>{ord.deliveryChargeTransactionId || 'N/A'}</span>
                          {ord.deliveryChargeTransactionId && (
                            <button
                              type="button"
                              onClick={() => handleCopyText(ord.deliveryChargeTransactionId!, ord.orderId)}
                              className="p-1 text-slate-400 hover:text-slate-700"
                            >
                              {copiedKey === ord.orderId ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <input
                            type="text"
                            value={orderVerifyNotes[ord.orderId] || ''}
                            onChange={(e) =>
                              setOrderVerifyNotes({
                                ...orderVerifyNotes,
                                [ord.orderId]: e.target.value,
                              })
                            }
                            placeholder="নোট (ঐচ্ছিক)"
                            className="w-24 px-2 py-1 rounded border border-slate-200 text-[11px]"
                          />
                          <button
                            type="button"
                            disabled={isVerifying}
                            onClick={() => handleVerifyOrderPayment(ord.orderId, 'verified')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {isVerifying ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={isVerifying}
                            onClick={() => handleVerifyOrderPayment(ord.orderId, 'rejected')}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3 h-3" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* SECTION C: ADMIN DEPOSIT REQUEST MANAGEMENT & HISTORY                     */}
      {/* ========================================================================= */}
      <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Wallet className="w-5 h-5 text-[#064E3B]" />
              রিসেলার ডিপোজিট রিকোয়েস্ট ও হিস্ট্রি ম্যানেজমেন্ট ({walletDeposits.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              রিসেলারদের পাঠানো ডিপোজিট রিকোয়েস্ট যাচাই (Approve / Reject) করুন। অনুমোদিত ডিপোজিট স্বয়ংক্রিয়ভাবে রিসেলারের মাইনাস ব্যালেন্স বা রিটার্ন বকেয়া সমন্বয় করে অবশিষ্ট টাকা ওয়ালেটে যোগ করবে।
            </p>
          </div>

          {/* Summary Pills */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">
              পেন্ডিং: {stats.pendingCount}টি ({formatBdtPrice(stats.pendingAmount)})
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold">
              ভেরিফাইড: {stats.verifiedCount}টি ({formatBdtPrice(stats.verifiedAmount)})
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 font-bold">
              প্রত্যাখ্যাত: {stats.rejectedCount}টি
            </span>
          </div>
        </div>

        {/* Search and Status Filter Controls */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="রিসেলারের নাম, ইমেইল, UID, প্রেরক নম্বর, গ্রহণ নম্বর, TrxID বা ডিপোজিট আইডি দিয়ে খুঁজুন..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-500 mr-1 hidden sm:inline" />
            {(
              [
                { id: 'all', label: `সব (${stats.totalCount})` },
                {
                  id: 'pending_verification',
                  label: `পেন্ডিং (${stats.pendingCount})`,
                },
                { id: 'verified', label: `ভেরিফাইড (${stats.verifiedCount})` },
                { id: 'rejected', label: `প্রত্যাখ্যাত (${stats.rejectedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#064E3B] text-white border-[#064E3B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Deposit Requests Table */}
        {filteredDeposits.length === 0 ? (
          <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
            কোনো ডিপোজিট রিকোয়েস্ট পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600 bg-slate-50">
                  <th className="py-2.5 px-3">ডিপোজিট আইডি ও তারিখ</th>
                  <th className="py-2.5 px-3">রিসেলার ও বর্তমান ওয়ালেট</th>
                  <th className="py-2.5 px-3">মাধ্যম ও গ্রহণ নম্বর</th>
                  <th className="py-2.5 px-3">প্রেরক নম্বর ও TrxID</th>
                  <th className="py-2.5 px-3 text-right">অ্যামাউন্ট</th>
                  <th className="py-2.5 px-3">স্ট্যাটাস ও প্রসেস তথ্য</th>
                  <th className="py-2.5 px-3 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredDeposits.map((dep) => {
                  const resellerWallet = walletByUid.get(dep.resellerUid);
                  const currentBal = resellerWallet?.availableBalanceBdt ?? 0;
                  const currentDebt = Math.max(
                    resellerWallet?.outstandingReturnChargesBdt ?? 0,
                    currentBal < 0 ? Math.abs(currentBal) : 0
                  );
                  const isPending = dep.status === 'pending_verification';
                  const isProcessing = processingDepositId === dep.depositId;

                  return (
                    <tr
                      key={dep.depositId}
                      className={`hover:bg-slate-50/90 ${
                        isPending ? 'bg-amber-50/20' : 'bg-white'
                      }`}
                    >
                      <td className="py-3 px-3 align-top">
                        <div className="font-mono font-bold text-slate-900">
                          {dep.depositId}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(dep.createdAt).toLocaleString('bn-BD')}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-bold text-slate-900">
                          {dep.resellerName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {dep.resellerEmail}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          UID: {dep.resellerUid}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono font-bold ${
                              currentBal < 0
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            ব্যালেন্স:{' '}
                            {currentBal < 0
                              ? `-৳${Math.abs(currentBal)}`
                              : `৳${currentBal}`}
                          </span>
                          {currentDebt > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-bold">
                              বকেয়া দায়: ৳{currentDebt}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            dep.paymentMethod === 'bkash'
                              ? 'bg-pink-100 text-pink-800'
                              : 'bg-orange-100 text-orange-800'
                          }`}
                        >
                          {dep.paymentMethod}
                          {dep.accountType ? ` (${dep.accountType})` : ''}
                        </span>
                        <div className="mt-1 text-[11px] text-slate-700">
                          গ্রহণ নম্বর:{' '}
                          <strong className="font-mono text-slate-900">
                            {dep.receivingNumber || 'উল্লেখ নেই'}
                          </strong>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="text-slate-800">
                          প্রেরক:{' '}
                          <strong className="font-mono">{dep.senderMobile}</strong>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono font-bold text-[#064E3B] bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            TrxID: {dep.transactionId}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                dep.transactionId,
                                `trx-${dep.depositId}`
                              )
                            }
                            className="p-1 rounded hover:bg-slate-200 text-slate-500 cursor-pointer"
                            title="TrxID কপি করুন"
                          >
                            {copiedKey === `trx-${dep.depositId}` ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                        {dep.note && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            রিসেলার নোট: {dep.note}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top text-right font-mono">
                        <div className="font-black text-sm text-slate-900">
                          {formatBdtPrice(dep.amountBdt)}
                        </div>
                        {dep.status === 'verified' && (
                          <div className="text-[10px] text-slate-600 space-y-0.5 mt-1">
                            {dep.debtOffsetAppliedBdt > 0 && (
                              <div className="text-amber-700 font-bold">
                                দায় সমন্বয়: -৳{dep.debtOffsetAppliedBdt}
                              </div>
                            )}
                            <div className="text-emerald-700 font-bold">
                              নিট যোগ: +৳{dep.netBalanceAddedBdt}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top space-y-1">
                        {getDepositStatusBadge(dep.status)}
                        {dep.adminNote && (
                          <div className="text-[11px] text-slate-600">
                            নোট: {dep.adminNote}
                          </div>
                        )}
                        {dep.verifiedOrRejectedAt && (
                          <div className="text-[10px] text-slate-400">
                            {new Date(dep.verifiedOrRejectedAt).toLocaleString(
                              'bn-BD'
                            )}
                            {dep.processedByEmail
                              ? ` • ${dep.processedByEmail}`
                              : dep.processedBy
                              ? ` • ${dep.processedBy.slice(0, 10)}`
                              : ''}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedDepositDetails(dep)}
                            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>বিস্তারিত</span>
                          </button>

                          {isPending && (
                            <div className="w-48 space-y-1.5 pt-1">
                              <input
                                type="text"
                                value={adminNotesByDepositId[dep.depositId] ?? ''}
                                onChange={(e) =>
                                  setAdminNotesByDepositId((prev) => ({
                                    ...prev,
                                    [dep.depositId]: e.target.value,
                                  }))
                                }
                                placeholder="ভেরিফিকেশন নোট..."
                                className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-[11px] text-slate-900"
                              />
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() =>
                                    handleProcessDeposit(dep, 'verified')
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                >
                                  {isProcessing ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  <span>অনুমোদন</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  onClick={() =>
                                    handleProcessDeposit(dep, 'rejected')
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>বাতিল</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* FULL DEPOSIT REQUEST DETAILS MODAL                                        */}
      {/* ========================================================================= */}
      {selectedDepositDetails && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          onClick={() => setSelectedDepositDetails(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-emerald-400" />
                <div>
                  <h4 className="text-sm font-bold">
                    ডিপোজিট রিকোয়েস্ট বিস্তারিত ({selectedDepositDetails.depositId})
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    জমার সময়:{' '}
                    {new Date(selectedDepositDetails.createdAt).toLocaleString(
                      'bn-BD'
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDepositDetails(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-slate-500 block">ডিপোজিট অ্যামাউন্ট:</span>
                  <strong className="font-mono text-lg font-black text-[#064E3B]">
                    {formatBdtPrice(selectedDepositDetails.amountBdt)}
                  </strong>
                </div>
                <div>{getDepositStatusBadge(selectedDepositDetails.status)}</div>
              </div>

              {/* Reseller Info & Current Wallet Liability Preview */}
              {(() => {
                const rw = walletByUid.get(selectedDepositDetails.resellerUid);
                const curBal = rw?.availableBalanceBdt ?? 0;
                const curDebt = Math.max(
                  rw?.outstandingReturnChargesBdt ?? 0,
                  curBal < 0 ? Math.abs(curBal) : 0
                );
                const previewOffset = Math.min(
                  selectedDepositDetails.amountBdt,
                  curDebt
                );
                const previewNetAdd = Math.max(
                  0,
                  selectedDepositDetails.amountBdt - previewOffset
                );

                return (
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-[#064E3B]" />
                      <span>রিসেলার ও ওয়ালেট হিসাব</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-slate-500 block">রিসেলারের নাম:</span>
                        <strong className="text-slate-900">
                          {selectedDepositDetails.resellerName}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">ইমেইল:</span>
                        <strong className="text-slate-900 break-all">
                          {selectedDepositDetails.resellerEmail}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">রিসেলার UID:</span>
                        <strong className="font-mono text-slate-800 break-all">
                          {selectedDepositDetails.resellerUid}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">
                          বর্তমান ওয়ালেট ব্যালেন্স:
                        </span>
                        <strong
                          className={`font-mono ${
                            curBal < 0 ? 'text-rose-700' : 'text-emerald-800'
                          }`}
                        >
                          {curBal < 0 ? `-৳${Math.abs(curBal)}` : `৳${curBal}`}
                        </strong>
                      </div>
                    </div>

                    {selectedDepositDetails.status === 'pending_verification' && (
                      <div className="pt-2 border-t border-emerald-200/80 text-[11px] text-slate-700">
                        <strong>অনুমোদন করলে হিসাব:</strong> বকেয়া রিটার্ন দায় সমন্বয় হবে{' '}
                        <b className="font-mono text-amber-800">৳{previewOffset}</b>{' '}
                        এবং ব্যালেন্সে যুক্ত হবে{' '}
                        <b className="font-mono text-emerald-800">
                          +৳{previewNetAdd}
                        </b>
                        ।
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Payment Transaction Info */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-2.5">
                <div>
                  <span className="text-slate-500 block">পেমেন্ট মাধ্যম:</span>
                  <strong className="uppercase text-slate-900">
                    {selectedDepositDetails.paymentMethod}{' '}
                    {selectedDepositDetails.accountType
                      ? `(${selectedDepositDetails.accountType})`
                      : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">
                    টাকা গ্রহণের নম্বর (Receiving):
                  </span>
                  <strong className="font-mono text-slate-900">
                    {selectedDepositDetails.receivingNumber || 'উল্লেখ নেই'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">
                    প্রেরক মোবাইল নম্বর (Sender):
                  </span>
                  <strong className="font-mono text-slate-900">
                    {selectedDepositDetails.senderMobile}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">
                    Transaction ID (TrxID):
                  </span>
                  <strong className="font-mono text-[#064E3B]">
                    {selectedDepositDetails.transactionId}
                  </strong>
                </div>
                {selectedDepositDetails.note && (
                  <div className="col-span-2">
                    <span className="text-slate-500 block">রিসেলারের নোট:</span>
                    <span className="text-slate-800">
                      {selectedDepositDetails.note}
                    </span>
                  </div>
                )}
              </div>

              {/* Processed Audit Info or Action Controls */}
              {selectedDepositDetails.status === 'pending_verification' ? (
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      অ্যাডমিন ভেরিফিকেশন নোট:
                    </label>
                    <input
                      type="text"
                      value={
                        adminNotesByDepositId[selectedDepositDetails.depositId] ??
                        ''
                      }
                      onChange={(e) =>
                        setAdminNotesByDepositId((prev) => ({
                          ...prev,
                          [selectedDepositDetails.depositId]: e.target.value,
                        }))
                      }
                      placeholder="ভেরিফিকেশন নোট বা বাতিলের কারণ লিখুন..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={
                        processingDepositId === selectedDepositDetails.depositId
                      }
                      onClick={() =>
                        handleProcessDeposit(selectedDepositDetails, 'rejected')
                      }
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>প্রত্যাখ্যান করুন (Reject)</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        processingDepositId === selectedDepositDetails.depositId
                      }
                      onClick={() =>
                        handleProcessDeposit(selectedDepositDetails, 'verified')
                      }
                      className="px-4 py-2 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {processingDepositId ===
                      selectedDepositDetails.depositId ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>ভেরিফাই ও ব্যালেন্স যোগ করুন</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-500">প্রসেসকারী অ্যাডমিন:</span>
                    <strong className="text-slate-900">
                      {selectedDepositDetails.processedByEmail ||
                        selectedDepositDetails.processedBy ||
                        'Admin'}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">প্রসেসের সময়:</span>
                    <strong className="text-slate-900">
                      {selectedDepositDetails.verifiedOrRejectedAt
                        ? new Date(
                            selectedDepositDetails.verifiedOrRejectedAt
                          ).toLocaleString('bn-BD')
                        : '—'}
                    </strong>
                  </div>
                  {selectedDepositDetails.ledgerTransactionId && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">লেজার ট্রানজেকশন আইডি:</span>
                      <strong className="font-mono text-slate-900">
                        {selectedDepositDetails.ledgerTransactionId}
                      </strong>
                    </div>
                  )}
                  {selectedDepositDetails.adminNote && (
                    <div>
                      <span className="text-slate-500 block">অ্যাডমিন নোট:</span>
                      <strong className="text-slate-800">
                        {selectedDepositDetails.adminNote}
                      </strong>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
