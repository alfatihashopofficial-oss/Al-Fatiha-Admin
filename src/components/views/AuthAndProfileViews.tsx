import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  MailWarning,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  PreferredLanguage,
  UserDeliveryProfile,
} from '../../types/commerce';
import { BANGLADESH_DISTRICTS } from '../../services/demoCatalogData';
import {
  isValidBdMobileNumber,
  loginWithEmailPassword,
  normalizeBdMobileNumber,
  refreshCurrentUserState,
  registerWithEmailPassword,
  resendUserVerificationEmail,
  sendUserPasswordResetEmail,
  translateFirebaseAuthErrorBn,
  updateUserProfileFields,
  validatePasswordStrength,
} from '../../services/firebaseClient';
import {
  activateTrustedAdminSession,
  isAuthorizedAdminEmail,
} from '../../services/adminService';

interface EmailVerificationBannerProps {
  email: string | null;
  emailVerified: boolean;
  onVerificationRefreshed: (verified: boolean, profile: UserDeliveryProfile | null) => void;
}

export const EmailVerificationBanner: React.FC<EmailVerificationBannerProps> = ({
  email,
  emailVerified,
  onVerificationRefreshed,
}) => {
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  if (emailVerified) return null;

  const handleResend = async () => {
    if (isSending || cooldownSeconds > 0) return;
    setIsSending(true);
    setFeedback(null);
    try {
      await resendUserVerificationEmail();
      setCooldownSeconds(60);
      setFeedback({
        type: 'success',
        text: `ভেরিফিকেশন ইমেইল পুনরায় পাঠানো হয়েছে (${email || 'আপনার ইমেইলে'})। অনুগ্রহ করে Inbox এবং Spam/Junk ফোল্ডার চেক করুন।`,
      });
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setFeedback({
        type: 'error',
        text: translated.messageBn,
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleRefreshStatus = async () => {
    if (isChecking) return;
    setIsChecking(true);
    setFeedback(null);
    try {
      const result = await refreshCurrentUserState();
      onVerificationRefreshed(result.emailVerified, result.profile);
      if (result.emailVerified) {
        setFeedback({
          type: 'success',
          text: 'অভিনন্দন! আপনার ইমেইল সফলভাবে ভেরিফাইড হয়েছে। এখন আপনি অর্ডার প্লেসসহ সকল সুবিধা ব্যবহার করতে পারবেন।',
        });
      } else {
        setFeedback({
          type: 'info',
          text: 'ইমেইল এখনো ভেরিফাইড হিসেবে শনাক্ত হয়নি। আপনার ইমেইলে পাঠানো ভেরিফিকেশন লিংকে ক্লিক করার পর এই বাটনে পুনরায় চাপ দিন।',
        });
      }
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setFeedback({
        type: 'error',
        text: translated.messageBn,
      });
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#FFFBEB] border border-amber-300 p-4 sm:p-5 space-y-3 shadow-xs">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
          <MailWarning className="w-5 h-5" />
        </div>
        <div className="space-y-1 flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-bold text-orange-900 bg-orange-100 px-2 py-0.5 rounded">
              ইমেইল ভেরিফিকেশন বাকি (Unverified Email)
            </span>
            {email && (
              <span className="text-xs font-mono text-slate-700 truncate">
                {email}
              </span>
            )}
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            নিরাপদ অর্ডার প্লেসমেন্টের জন্য আপনার ইমেইল ভেরিফাই করুন
          </h3>
          <p className="text-xs text-slate-700 leading-relaxed">
            আপনার ইমেইল ঠিকানায় একটি ভেরিফিকেশন লিংক পাঠানো হয়েছে। ইমেইলের{' '}
            <strong>Inbox</strong> অথবা <strong>Spam / Promotions</strong> ফোল্ডার চেক করে লিংকটিতে ক্লিক করুন, তারপর নিচের{' '}
            <strong>"ভেরিফিকেশন স্ট্যাটাস রিফ্রেশ করুন"</strong> বাটনে চাপ দিন।
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs leading-relaxed border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-white border-amber-200 text-slate-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={handleRefreshStatus}
          disabled={isChecking}
          className="px-3.5 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
          <span>
            {isChecking
              ? 'যাচাই করা হচ্ছে...'
              : 'ভেরিফিকেশন স্ট্যাটাস রিফ্রেশ করুন'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleResend}
          disabled={isSending || cooldownSeconds > 0}
          className="px-3.5 py-2 rounded-lg border border-amber-400 bg-white hover:bg-amber-50 disabled:opacity-60 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        >
          <Mail className="w-3.5 h-3.5 text-orange-600" />
          <span>
            {isSending
              ? 'পাঠানো হচ্ছে...'
              : cooldownSeconds > 0
                ? `পুনরায় পাঠান (${cooldownSeconds} সেকেন্ড)`
                : 'ভেরিফিকেশন ইমেইল পুনরায় পাঠান'}
          </span>
        </button>
      </div>
    </div>
  );
};

interface AuthViewProps {
  mode: 'login' | 'register';
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  hasPendingOrder: boolean;
  intendedRouteAfterAuth: KnownRoutePath | null;
  onAuthSuccess: (profile: UserDeliveryProfile | null) => void;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onVerificationRefreshed: (verified: boolean, profile: UserDeliveryProfile | null) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  mode,
  authSession,
  userProfile,
  hasPendingOrder,
  intendedRouteAfterAuth,
  onAuthSuccess,
  onGoogleSignIn,
  onSignOut,
  onVerificationRefreshed,
  onNavigate,
}) => {
  const isLogin = mode === 'login';
  const isAuthenticated =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !!authSession.uid;

  // Registration & Login Form State
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [acceptedPolicies, setAcceptedPolicies] = useState(true);

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Password Reset Drawer/Section State
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(
    null
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{
    titleBn: string;
    messageBn: string;
    isProviderDisabled?: boolean;
  } | null>(null);
  const [registrationSuccessNote, setRegistrationSuccessNote] = useState<
    string | null
  >(null);

  const passwordStrength = validatePasswordStrength(password);

  const handleModeSwitch = (targetMode: 'login' | 'register') => {
    setErrorBanner(null);
    setIsResetMode(false);
    setResetSuccessMessage(null);
    onNavigate(targetMode === 'login' ? '/login' : '/register');
  };

  const handleEmailPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isGoogleLoading) return;
    setErrorBanner(null);
    setRegistrationSuccessNote(null);

    if (isLogin) {
      if (!email.trim() || !password) {
        setErrorBanner({
          titleBn: 'তথ্য অসম্পূর্ণ',
          messageBn: 'লগইন করতে আপনার ইমেইল এবং পাসওয়ার্ড উভয়ই লিখুন।',
        });
        return;
      }

      setIsSubmitting(true);
      try {
        const result = await loginWithEmailPassword(email, password);
        if (
          result.user.emailVerified &&
          isAuthorizedAdminEmail(result.user.email)
        ) {
          const verifiedState = await activateTrustedAdminSession(result.user.email || email);
          onAuthSuccess(result.profile);
          if (verifiedState.isAuthorizedAdmin) {
            onNavigate('/admin');
            return;
          }
        }
        onAuthSuccess(result.profile);
      } catch (err) {
        const translated = translateFirebaseAuthErrorBn(err);
        setErrorBanner(translated);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Registration validation
    if (fullName.trim().length < 2) {
      setErrorBanner({
        titleBn: 'পূর্ণ নাম আবশ্যক',
        messageBn: 'অনুগ্রহ করে আপনার পূর্ণ নাম (কমপক্ষে ২ অক্ষর) লিখুন।',
      });
      return;
    }

    const normalizedMobile = normalizeBdMobileNumber(mobileNumber);
    if (!isValidBdMobileNumber(normalizedMobile)) {
      setErrorBanner({
        titleBn: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন',
        messageBn:
          '১১ সংখ্যার বৈধ বাংলাদেশি মোবাইল নম্বর লিখুন (যেমন: 01712345678 অথবা +8801712345678)।',
      });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorBanner({
        titleBn: 'বৈধ ইমেইল ঠিকানা প্রয়োজন',
        messageBn: 'ভেরিফিকেশন ও অ্যাকাউন্ট রিকভারির জন্য সঠিক ইমেইল ঠিকানা দিন।',
      });
      return;
    }

    if (!passwordStrength.isValid) {
      setErrorBanner({
        titleBn: 'শক্তিশালী পাসওয়ার্ড প্রয়োজন',
        messageBn:
          passwordStrength.errorBn ||
          'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং অক্ষর ও সংখ্যা থাকতে হবে।',
      });
      return;
    }

    if (password !== confirmPassword) {
      setErrorBanner({
        titleBn: 'পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মেলেনি',
        messageBn: 'উভয় ঘরে একই পাসওয়ার্ড সঠিকভাবে লিখুন।',
      });
      return;
    }

    if (!acceptedPolicies) {
      setErrorBanner({
        titleBn: 'নীতিমালা ও শর্তাবলী সম্মতি প্রয়োজন',
        messageBn:
          'রেজিস্ট্রেশন সম্পন্ন করতে গোপনীয়তা নীতি ও ব্যবহারের শর্তাবলীতে টিক চিহ্ন দিন।',
      });
      return;
    }

    const normalizedAffiliateId = referralCodeInput.trim().toUpperCase();
    if (!normalizedAffiliateId) {
      setErrorBanner({
        titleBn: 'Affiliate ID দিন',
        messageBn: 'রেজিস্ট্রেশন সম্পন্ন করতে সঠিক Affiliate ID দিন।',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registerWithEmailPassword({
        name: fullName,
        mobileNumber: normalizedMobile,
        email,
        password,
        referralCode: normalizedAffiliateId,
      });
      setRegistrationSuccessNote(
        result.verificationEmailSent
          ? `আপনার রিসেলার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে এবং ${result.user.email} ঠিকানায় ভেরিফিকেশন ইমেইল পাঠানো হয়েছে।`
          : 'আপনার রিসেলার অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে। প্রোফাইল থেকে ভেরিফিকেশন ইমেইল পাঠিয়ে ইমেইল যাচাই করে নিন।'
      );
      onAuthSuccess(result.profile);
    } catch (err) {
      if (
        err instanceof Error &&
        !err.message.includes('auth/') &&
        !err.message.includes('Firebase:')
      ) {
        setErrorBanner({
          titleBn: 'রেজিস্ট্রেশন যাচাইকরণ বার্তা',
          messageBn: err.message,
        });
      } else {
        const translated = translateFirebaseAuthErrorBn(err);
        setErrorBanner(translated);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorBanner(null);
    setResetSuccessMessage(null);

    const targetEmail = (resetEmail || email).trim();
    if (!targetEmail) {
      setErrorBanner({
        titleBn: 'ইমেইল ঠিকানা লিখুন',
        messageBn:
          'পাসওয়ার্ড রিসেট লিংক পাঠানোর জন্য আপনার নিবন্ধিত ইমেইল ঠিকানাটি লিখুন।',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await sendUserPasswordResetEmail(targetEmail);
      setResetSuccessMessage(
        `পাসওয়ার্ড রিসেট ইমেইল পাঠানো হয়েছে (${targetEmail})। অনুগ্রহ করে আপনার ইমেইলের Inbox এবং Spam/Junk ফোল্ডার চেক করে নতুন পাসওয়ার্ড সেট করুন।`
      );
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setErrorBanner(translated);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    if (isGoogleLoading || isSubmitting) return;
    setErrorBanner(null);
    setIsGoogleLoading(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setErrorBanner(translated);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div>
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <img
              src="/assets/brand-logo.jpg"
              alt="Al Fatiha Dropshipping Platform"
              className="w-12 h-12 rounded-full object-cover border border-amber-300/60 shrink-0 shadow-sm"
            />
            <div>
              <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                <span>
                  Al Fatiha Dropshipping Platform · আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম
                </span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
                {isLogin
                  ? 'লগইন করুন (Login to Account)'
                  : 'ফ্রি রিসেলার ও কাস্টমার রেজিস্ট্রেশন'}
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                {isLogin
                  ? 'Email & Password অথবা Google অ্যাকাউন্ট দিয়ে নিরাপদে প্রবেশ করুন'
                  : 'রেজিস্ট্রেশন করলেই স্বয়ংক্রিয়ভাবে রিসেলার সুবিধা চালু — কোনো ফি বা অনুমোদনের অপেক্ষা নেই'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>হোম পেজ</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        {/* Automatic Reseller Policy Highlight */}
        <div className="rounded-2xl bg-[#FFFBEB] border border-amber-300/90 p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#064E3B] shrink-0 mt-0.5" />
          <div className="text-xs text-slate-700 leading-relaxed space-y-0.5">
            <p className="font-bold text-slate-900">
              সবার জন্য ফ্রি রিসেলার ও শপিং সুবিধা (Automatic Reseller Policy)
            </p>
            <p>
              আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে প্রতিটি নিবন্ধিত ব্যবহারকারী স্বয়ংক্রিয়ভাবে{' '}
              <strong className="text-[#064E3B]">সক্রিয় রিসেলার (Reseller)</strong>।
              কোনো মাসিক চার্জ, মেম্বারশিপ ফি বা ম্যানুয়াল অ্যাপ্রুভালের প্রয়োজন নেই।
            </p>
          </div>
        </div>

        {/* Context Redirect Notice */}
        {!isAuthenticated && (hasPendingOrder || intendedRouteAfterAuth) && (
          <div className="p-3.5 rounded-xl bg-orange-50 border border-orange-300 text-xs text-orange-950 leading-relaxed">
            <strong>লগইন পরবর্তী রিডাইরেক্ট প্রস্তুত:</strong>{' '}
            {hasPendingOrder
              ? 'লগইন বা রেজিস্ট্রেশন সম্পন্ন করার সাথে সাথেই আপনার নির্বাচিত পণ্যের অর্ডার ফর্মটি খুলে যাবে।'
              : `লগইন সম্পন্ন হলে আপনাকে সরাসরি আপনার কাঙ্ক্ষিত পেজে (${intendedRouteAfterAuth}) নিয়ে যাওয়া হবে।`}
          </div>
        )}

        {registrationSuccessNote && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-950 flex items-start gap-2.5 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 text-[#064E3B] shrink-0 mt-0.5" />
            <span>{registrationSuccessNote}</span>
          </div>
        )}

        {/* If already authenticated */}
        {isAuthenticated ? (
          <div className="space-y-4">
            <EmailVerificationBanner
              email={authSession.email || authSession.phoneOrEmail}
              emailVerified={authSession.emailVerified}
              onVerificationRefreshed={onVerificationRefreshed}
            />

            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#064E3B] text-white text-[11px] font-semibold">
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>সক্রিয় রিসেলার অ্যাকাউন্ট</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${
                        authSession.emailVerified
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {authSession.emailVerified
                        ? 'ইমেইল ভেরিফাইড'
                        : 'ইমেইল ভেরিফিকেশন বাকি'}
                    </span>
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 pt-1">
                    {userProfile?.name || authSession.displayName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    {userProfile?.email || authSession.phoneOrEmail}
                  </p>
                  {userProfile?.mobileNumber && (
                    <p className="text-xs font-mono-price font-semibold text-slate-800">
                      মোবাইল: {userProfile.mobileNumber}
                    </p>
                  )}
                </div>
              </div>

              {!userProfile?.mobileNumber && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-slate-800 flex items-center justify-between gap-3">
                  <span>
                    আপনার প্রোফাইলে এখনো বাংলাদেশি মোবাইল নম্বর যুক্ত করা হয়নি।
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/profile')}
                    className="px-3 py-1.5 rounded-lg bg-orange-600 text-white font-semibold shrink-0"
                  >
                    নম্বর যুক্ত করুন
                  </button>
                </div>
              )}

              {(authSession.role === 'admin' ||
                userProfile?.role === 'admin' ||
                isAuthorizedAdminEmail(authSession.email || userProfile?.email)) && (
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="w-full py-3 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>অ্যাডমিন প্যানেলে প্রবেশ করুন (Open Admin Panel)</span>
                </button>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('/profile')}
                  className="py-2.5 px-3 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
                >
                  প্রোফাইল দেখুন ও এডিট করুন
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/reseller-dashboard')}
                  className="py-2.5 px-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition-colors"
                >
                  রিসেলার ড্যাশবোর্ড
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/active-orders')}
                  className="py-2.5 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors"
                >
                  অ্যাক্টিভ অর্ডার
                </button>
              </div>

              <button
                type="button"
                onClick={() => onSignOut()}
                className="w-full py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>লগআউট করুন (Sign Out)</span>
              </button>
            </div>
          </div>
        ) : (
          /* Signed-Out Login / Registration Card */
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-xs space-y-5">
            {/* Mode Switch Tabs */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => handleModeSwitch('login')}
                className={`py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  isLogin
                    ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                লগইন (Login)
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('register')}
                className={`py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  !isLogin
                    ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                রেজিস্ট্রেশন (Register)
              </button>
            </div>

            {/* Error Banner */}
            {errorBanner && (
              <div
                role="alert"
                className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5 text-xs text-rose-950"
              >
                <div className="flex items-center gap-2 font-bold text-rose-900">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorBanner.titleBn}</span>
                </div>
                <p className="leading-relaxed text-rose-800">
                  {errorBanner.messageBn}
                </p>
              </div>
            )}

            {/* Password Reset Sub-View */}
            {isLogin && isResetMode ? (
              <form onSubmit={handlePasswordResetSubmit} className="space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                  <h2 className="font-bold text-slate-900">
                    পাসওয়ার্ড রিসেট করুন (Forgot Password)
                  </h2>
                  <p className="text-slate-600 leading-relaxed">
                    আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন। আমরা পাসওয়ার্ড রিসেট করার একটি নিরাপদ লিংক আপনার ইমেইলে পাঠিয়ে দেব (কোনো SMS চার্জ প্রযোজ্য নয়)।
                  </p>
                </div>

                {resetSuccessMessage && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
                    {resetSuccessMessage}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    নিবন্ধিত ইমেইল ঠিকানা (Email Address) *
                  </label>
                  <input
                    type="email"
                    required
                    value={resetEmail || email}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsResetMode(false);
                      setErrorBanner(null);
                      setResetSuccessMessage(null);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    লগইন ফর্মে ফিরে যান
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2"
                  >
                    {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>রিসেট ইমেইল পাঠান</span>
                  </button>
                </div>
              </form>
            ) : (
              /* Main Login / Registration Form */
              <form onSubmit={handleEmailPasswordSubmit} className="space-y-4">
                {!isLogin && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ১. পূর্ণ নাম (Full Name) *
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="আপনার পূর্ণ নাম লিখুন"
                          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ২. বাংলাদেশি মোবাইল নম্বর (Mobile Number) *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={mobileNumber}
                          onChange={(e) => setMobileNumber(e.target.value)}
                          placeholder="017XXXXXXXX"
                          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono-price text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        ১১ সংখ্যার বাংলাদেশি নম্বর (যেমন: 01712345678)। স্বয়ংক্রিয়ভাবে প্রোফাইলে যুক্ত হবে।
                      </p>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {!isLogin ? '৩. ' : ''}ইমেইল ঠিকানা (Email Address) *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="example@gmail.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      {!isLogin ? '৪. ' : ''}পাসওয়ার্ড (Password) *
                    </label>
                    {isLogin && (
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(email);
                          setIsResetMode(true);
                          setErrorBanner(null);
                        }}
                        className="text-xs font-semibold text-orange-700 hover:text-orange-800"
                      >
                        পাসওয়ার্ড ভুলে গেছেন?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isLogin
                          ? 'আপনার পাসওয়ার্ড দিন'
                          : 'কমপক্ষে ৮ অক্ষর (অক্ষর ও সংখ্যা সহ)'
                      }
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {!isLogin && password.length > 0 && (
                    <div className="mt-1.5 space-y-1">
                      <div className="flex gap-1 h-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`flex-1 rounded-full transition-colors ${
                              passwordStrength.score >= step
                                ? passwordStrength.score >= 3
                                  ? 'bg-[#064E3B]'
                                  : 'bg-orange-500'
                                : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <p
                        className={`text-[11px] font-medium ${
                          passwordStrength.isValid
                            ? 'text-[#064E3B]'
                            : 'text-orange-700'
                        }`}
                      >
                        {passwordStrength.labelBn}
                      </p>
                    </div>
                  )}
                </div>

                {!isLogin && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ৫. পাসওয়ার্ড নিশ্চিত করুন (Confirm Password) *
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          required
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="একই পাসওয়ার্ড পুনরায় লিখুন"
                          className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowConfirmPassword((prev) => !prev)
                          }
                          aria-label={
                            showConfirmPassword
                              ? 'Hide confirm password'
                              : 'Show confirm password'
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {confirmPassword.length > 0 &&
                        password !== confirmPassword && (
                          <p className="text-[11px] text-rose-600 mt-1 font-medium">
                            পাসওয়ার্ড দুটি মেলেনি।
                          </p>
                        )}
                    </div>

                    {/* Affiliate ID Field — strictly labeled "Affiliate ID দিন" */}
                    <div>
                      <label
                        htmlFor="register-affiliate-id"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Affiliate ID দিন
                      </label>
                      <div className="relative">
                        <Users className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          id="register-affiliate-id"
                          type="text"
                          inputMode="numeric"
                          required
                          value={referralCodeInput}
                          onChange={(e) =>
                            setReferralCodeInput(e.target.value.replace(/\s+/g, '').toUpperCase())
                          }
                          placeholder="যেমন: 10045821"
                          maxLength={12}
                          className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-xs sm:text-sm tracking-wider focus:outline-none focus:border-[#064E3B]"
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        আপনার স্পন্সরের ইউনিক সংখ্যাসূচক Affiliate ID লিখুন।
                      </p>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={acceptedPolicies}
                        onChange={(e) => setAcceptedPolicies(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#064E3B]"
                      />
                      <span className="leading-relaxed">
                        আমি আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের{' '}
                        <button
                          type="button"
                          onClick={() => onNavigate('/policies')}
                          className="font-semibold text-[#064E3B] underline hover:text-orange-700"
                        >
                          গোপনীয়তা নীতি ও ব্যবহারের শর্তাবলী
                        </button>{' '}
                        পড়েছি এবং সম্মতি প্রদান করছি।
                      </span>
                    </label>
                  </>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || isGoogleLoading}
                  className="w-full py-3 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {isLogin
                          ? 'লগইন যাচাই করা হচ্ছে...'
                          : 'অ্যাকাউন্ট তৈরি হচ্ছে...'}
                      </span>
                    </>
                  ) : isLogin ? (
                    <>
                      <LogIn className="w-4 h-4" />
                      <span>ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>রেজিস্ট্রেশন সম্পন্ন করুন (ফ্রি রিসেলার অ্যাকাউন্ট)</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Divider */}
            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="shrink mx-3 text-[11px] font-semibold text-slate-400 uppercase">
                অথবা (OR)
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            {/* Google Sign-In Button */}
            <button
              type="button"
              disabled={isGoogleLoading || isSubmitting}
              onClick={handleGoogleClick}
              className="w-full py-3 px-4 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5 shadow-sm transition-colors"
            >
              {isGoogleLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
                  <span>Google সাইন-ইন পপআপ খুলছে...</span>
                </>
              ) : (
                <>
                  <BadgeCheck className="w-4 h-4 text-amber-300" />
                  <span>
                    {isLogin
                      ? 'Google দিয়ে দ্রুত সাইন-ইন করুন'
                      : 'Google দিয়ে এক ক্লিকে রিসেলার অ্যাকাউন্ট খুলুন'}
                  </span>
                </>
              )}
            </button>

            {/* Bottom Switch Link */}
            <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-600 space-y-2.5">
              {isLogin ? (
                <p>
                  আপনার কি এখনো কোনো অ্যাকাউন্ট নেই?{' '}
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('register')}
                    className="font-bold text-orange-600 hover:underline"
                  >
                    এখানে নতুন রেজিস্ট্রেশন করুন
                  </button>
                </p>
              ) : (
                <p>
                  ইতিমধ্যে অ্যাকাউন্ট খোলা আছে?{' '}
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('login')}
                    className="font-bold text-[#064E3B] hover:underline"
                  >
                    এখানে লগইন করুন
                  </button>
                </p>
              )}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-[11px] transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                  <span>অ্যাডমিন প্যানেল লগইন (Admin Panel)</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface UserProfilePageProps {
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  onProfileUpdated: (updated: UserDeliveryProfile) => void;
  onVerificationRefreshed: (verified: boolean, profile: UserDeliveryProfile | null) => void;
  onSignOut: () => Promise<void>;
  onNavigate: (path: KnownRoutePath) => void;
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  authSession,
  userProfile,
  onProfileUpdated,
  onVerificationRefreshed,
  onSignOut,
  onNavigate,
}) => {
  const isAuthenticated =
    authSession.isAuthenticated &&
    !authSession.isTemporaryDemoState &&
    !!authSession.uid;

  const [name, setName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [pageName, setPageName] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [area, setArea] = useState('');
  const [address, setAddress] = useState('');
  const [preferredLanguage, setPreferredLanguage] =
    useState<PreferredLanguage>('bn');

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedReferralCode, setCopiedReferralCode] = useState(false);

  // Password Reset Trigger from Profile
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetStatusText, setResetStatusText] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile) {
      setName(userProfile.name || '');
      setMobileNumber(userProfile.mobileNumber || '');
      setPageName(userProfile.pageName || '');
      setDistrict(userProfile.district || 'Dhaka');
      setArea(userProfile.area || '');
      setAddress(userProfile.address || '');
      setPreferredLanguage(userProfile.preferredLanguage || 'bn');
    } else if (authSession.displayName) {
      setName(authSession.displayName);
    }
  }, [userProfile, authSession.displayName]);

  if (!isAuthenticated || !authSession.uid) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-amber-100 text-orange-700 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            প্রোফাইল দেখতে লগইন করুন
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            আপনার রিসেলার ও কাস্টমার প্রোফাইল, মোবাইল নম্বর এবং ডিফল্ট ডেলিভারি ঠিকানা পরিচালনা করতে আপনার অ্যাকাউন্টে প্রবেশ করুন।
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold"
            >
              লগইন পেজে যান
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/register')}
              className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold"
            >
              নতুন রেজিস্ট্রেশন করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleCopyOwnReferralCode = async () => {
    const code = userProfile?.referralCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedReferralCode(true);
      window.setTimeout(() => setCopiedReferralCode(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProfile || !authSession.uid) return;
    setProfileStatus(null);

    if (name.trim().length < 2) {
      setProfileStatus({
        type: 'error',
        text: 'অনুগ্রহ করে আপনার পূর্ণ নাম (কমপক্ষে ২ অক্ষর) লিখুন।',
      });
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await updateUserProfileFields(authSession.uid, {
        name,
        address,
        district,
        area,
        pageName,
        preferredLanguage,
      });
      onProfileUpdated(updated);
      setProfileStatus({
        type: 'success',
        text: 'আপনার প্রোফাইল তথ্য সফলভাবে সংরক্ষিত হয়েছে!',
      });
    } catch (err) {
      setProfileStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'প্রোফাইল আপডেট করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSendPasswordResetFromProfile = async () => {
    const targetEmail = userProfile?.email || authSession.email;
    if (!targetEmail || isSendingReset) return;
    setIsSendingReset(true);
    setResetStatusText(null);
    try {
      await sendUserPasswordResetEmail(targetEmail);
      setResetStatusText(
        `আপনার ইমেইলে (${targetEmail}) পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে। Inbox বা Spam ফোল্ডার চেক করুন।`
      );
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setResetStatusText(translated.messageBn);
    } finally {
      setIsSendingReset(false);
    }
  };

  return (
    <div>
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-orange-600 text-white border border-amber-300/60 flex items-center justify-center shrink-0 shadow-sm">
              <UserCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                <span>রিসেলার ও কাস্টমার প্রোফাইল · /profile</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
                আমার প্রোফাইল ও অ্যাকাউন্ট সেটিংস
              </h1>
              <p className="text-xs text-emerald-100/85 mt-0.5">
                ব্যক্তিগত তথ্য, বাংলাদেশি মোবাইল নম্বর, রিসেলার পেজের নাম এবং নিরাপত্তা ব্যবস্থাপনা
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onNavigate('/reseller-dashboard')}
              className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition-colors"
            >
              রিসেলার ড্যাশবোর্ড
            </button>
            <button
              type="button"
              onClick={() => onSignOut()}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>লগআউট</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Email Verification Banner (if unverified) */}
        <EmailVerificationBanner
          email={userProfile?.email || authSession.email}
          emailVerified={authSession.emailVerified}
          onVerificationRefreshed={onVerificationRefreshed}
        />

        {/* Reseller Unique Affiliate ID Card */}
        <div className="rounded-2xl bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border border-amber-400/50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <Users className="w-4 h-4" />
              <span>আপনার ইউনিক অ্যাফিলিয়েট আইডি (Your Affiliate ID)</span>
            </div>
            <p className="text-xs text-emerald-100/90 leading-relaxed">
              নতুন রিসেলার রেজিস্ট্রেশনের সময় আপনার এই ইউনিক Affiliate ID ব্যবহার করতে পারবেন।
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="px-4 py-2 rounded-xl bg-black/30 border border-amber-300/50 font-mono text-base sm:text-lg font-black tracking-widest text-amber-300">
              {userProfile?.referralCode || 'প্রস্তুত হচ্ছে...'}
            </div>
            {userProfile?.referralCode && (
              <button
                type="button"
                onClick={handleCopyOwnReferralCode}
                className="px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedReferralCode ? 'কপি হয়েছে ✓' : 'Affiliate ID কপি করুন'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/my-network')}
              className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-amber-300" />
              <span>মাই নেটওয়ার্ক (My Network)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left Column: Read-Only Account Identity & Protected System Fields */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs">
            <div className="flex items-center gap-3">
              {userProfile?.photoURL ? (
                <img
                  src={userProfile.photoURL}
                  alt={userProfile.name}
                  className="w-14 h-14 rounded-2xl object-cover border border-amber-300"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-[#064E3B] text-amber-300 flex items-center justify-center font-display text-xl font-bold">
                  {(userProfile?.name || authSession.displayName || 'U')
                    .charAt(0)
                    .toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {userProfile?.name || authSession.displayName}
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {userProfile?.email || authSession.email}
                </p>
                <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-emerald-100 text-[#064E3B] text-[11px] font-bold">
                  <BadgeCheck className="w-3.5 h-3.5" />
                  <span>অটোমেটিক রিসেলার (Active Reseller)</span>
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">অ্যাফিলিয়েট আইডি (Affiliate ID):</span>
                <span className="font-mono font-bold text-[#064E3B] bg-emerald-50 px-2 py-0.5 rounded">
                  {userProfile?.referralCode || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">অ্যাকাউন্ট টাইপ:</span>
                <span className="font-semibold text-slate-900 uppercase">
                  {userProfile?.accountType || 'reseller'} (ফ্রি মেম্বারশিপ)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">সিস্টেম রোল (Protected):</span>
                <span className="font-mono font-semibold text-[#064E3B] bg-emerald-50 px-2 py-0.5 rounded">
                  {userProfile?.role || 'user'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">অ্যাকাউন্ট স্ট্যাটাস:</span>
                <span className="font-semibold text-emerald-800">
                  {userProfile?.accountStatus === 'active'
                    ? 'সক্রিয় (Active)'
                    : userProfile?.accountStatus || 'Active'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">ইমেইল ভেরিফিকেশন:</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    authSession.emailVerified
                      ? 'text-emerald-700'
                      : 'text-orange-700'
                  }`}
                >
                  {authSession.emailVerified ? (
                    <>
                      <MailCheck className="w-3.5 h-3.5" />
                      <span>ভেরিফাইড (Verified)</span>
                    </>
                  ) : (
                    <span>অপেক্ষমাণ (Unverified)</span>
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">রেজিস্ট্রেশন মাধ্যম:</span>
                <span className="font-medium text-slate-800">
                  {userProfile?.registrationMethod === 'google'
                    ? 'Google Sign-In'
                    : 'Email & Password'}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100">
                <span className="block text-[11px] text-slate-400">
                  User UID (Immutable):
                </span>
                <code className="block text-[11px] font-mono text-slate-600 bg-slate-50 px-2 py-1 rounded mt-0.5 break-all">
                  {authSession.uid}
                </code>
              </div>
            </div>
          </div>

          {/* Right 2 Columns: Editable Profile Form & Security/Recovery Controls */}
          <div className="lg:col-span-2 space-y-6">
            {/* Editable Profile Form */}
            <form
              onSubmit={handleProfileSave}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs"
            >
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900">
                  ব্যক্তিগত ও রিসেলার প্রোফাইল সম্পাদনা করুন
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  আপনি আপনার নাম এবং ডিফল্ট ঠিকানা পরিবর্তন করতে পারবেন। মোবাইল নম্বর ও ইমেইল ঠিকানা শুধুমাত্র পঠনযোগ্য (Read-Only)।
                </p>
              </div>

              {profileStatus && (
                <div
                  className={`p-3.5 rounded-xl text-xs border ${
                    profileStatus.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {profileStatus.text}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    পূর্ণ নাম (Full Name) *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="আপনার পূর্ণ নাম"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বাংলাদেশি মোবাইল নম্বর (Mobile Number — Read-Only)
                  </label>
                  <input
                    type="tel"
                    readOnly
                    disabled
                    value={mobileNumber || userProfile?.mobileNumber || 'যুক্ত করা হয়নি'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-600 font-mono-price text-xs sm:text-sm cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ইমেইল ঠিকানা (Email Address — Read-Only)
                </label>
                <input
                  type="email"
                  readOnly
                  disabled
                  value={userProfile?.email || authSession.email || ''}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-600 text-xs sm:text-sm cursor-not-allowed"
                />
              </div>

              {/* Module D2 Mandatory Support Contact Instruction */}
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300/90 flex items-start justify-between gap-3 text-xs text-slate-800">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">
                    To change your mobile number or email address, please contact Support.
                  </p>
                  <p className="text-slate-700">
                    আপনার মোবাইল নম্বর বা ইমেইল ঠিকানা পরিবর্তন করতে অনুগ্রহ করে সাপোর্টে যোগাযোগ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/support')}
                  className="px-3 py-1.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold shrink-0 transition-colors cursor-pointer"
                >
                  সাপোর্টে যোগাযোগ
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    রিসেলার শপ / ফেসবুক পেজের নাম (ঐচ্ছিক)
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={pageName}
                      onChange={(e) => setPageName(e.target.value)}
                      placeholder="আপনার রিসেলিং পেজের নাম (যদি থাকে)"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    পছন্দের ভাষা (Preferred Language)
                  </label>
                  <select
                    value={preferredLanguage}
                    onChange={(e) =>
                      setPreferredLanguage(e.target.value as PreferredLanguage)
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  >
                    <option value="bn">বাংলা (Bengali — Default)</option>
                    <option value="en">English</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ডিফল্ট জেলা (District)
                  </label>
                  <select
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm"
                  >
                    {BANGLADESH_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    থানা / এরিয়া (Area / Thana)
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      placeholder="যেমন: মিরপুর-১০ / উত্তরা"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ডিফল্ট ডেলিভারি ঠিকানা (Default Delivery Address)
                </label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="বাসা/হোল্ডিং নম্বর, রোড, এলাকা"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  {isSavingProfile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>প্রোফাইল তথ্য সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>

            {/* Password Recovery & Account Security Card (Module D4) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900">
                  পাসওয়ার্ড রিসেট ও অ্যাকাউন্ট নিরাপত্তা (Account Security)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  নিরাপদ পাসওয়ার্ড রিসেট লিংক আপনার নিবন্ধিত ইমেইলে পাঠানো হবে
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-orange-600" />
                    <span>পাসওয়ার্ড রিসেট ও অ্যাকাউন্ট রিকভারি সহায়তা</span>
                  </p>
                  <p className="text-slate-600">
                    পাসওয়ার্ড পরিবর্তন করতে রিসেট ইমেইল নিন। মোবাইল নম্বর বা ইমেইল ঠিকানা পরিবর্তন করতে{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('/support')}
                      className="font-semibold text-[#064E3B] underline"
                    >
                      সাপোর্ট পেজে
                    </button>{' '}
                    যোগাযোগ করুন।
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSendingReset}
                  onClick={handleSendPasswordResetFromProfile}
                  className="px-4 py-2 rounded-xl border border-amber-400 bg-[#FFFBEB] hover:bg-amber-100 text-slate-900 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {isSendingReset
                    ? 'পাঠানো হচ্ছে...'
                    : 'পাসওয়ার্ড রিসেট ইমেইল পাঠান'}
                </button>
              </div>

              {resetStatusText && (
                <p className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                  {resetStatusText}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
