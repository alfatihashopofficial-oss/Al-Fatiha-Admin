import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Phone,
  User as UserIcon,
  UserPlus,
} from 'lucide-react';
import type { AuthSessionState } from '../../types/commerce';
import {
  isValidWebsiteBdMobile,
  normalizeWebsiteMobileInput,
} from '../../services/websiteManagementService';
import {
  loginWithEmailPassword,
  registerWithEmailPassword,
  sendUserPasswordResetEmail,
  translateFirebaseAuthErrorBn,
  validatePasswordStrength,
} from '../../services/firebaseClient';

interface WebsiteAuthViewProps {
  mode: 'login' | 'register';
  authSession: AuthSessionState;
  hasPendingPackageOrder: boolean;
  onGoogleSignIn: () => Promise<void>;
  onAuthComplete: () => void;
  onSwitchMode: (mode: 'login' | 'register') => void;
  onBackHome: () => void;
}

export const WebsiteAuthView: React.FC<WebsiteAuthViewProps> = ({
  mode,
  authSession,
  hasPendingPackageOrder,
  onGoogleSignIn,
  onAuthComplete,
  onSwitchMode,
  onBackHome,
}) => {
  const [name, setName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (authSession.isAuthenticated && !authSession.isTemporaryDemoState) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 font-display">
            আপনি ইতিমধ্যে লগইন করেছেন
          </h1>
          <p className="text-sm text-slate-600">
            {authSession.displayName || authSession.email} হিসেবে আপনার সেশন সক্রিয় রয়েছে।
          </p>
          <button
            type="button"
            onClick={onAuthComplete}
            className="w-full min-h-[44px] rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
          >
            পরবর্তী ধাপে এগিয়ে যান
          </button>
        </div>
      </div>
    );
  }

  const handleGoogleClick = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setIsGoogleLoading(true);
    try {
      await onGoogleSignIn();
      onAuthComplete();
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setErrorMsg(translated.messageBn);
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg('অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }

    if (mode === 'register') {
      const cleanName = name.trim();
      if (cleanName.length < 2) {
        setErrorMsg('অনুগ্রহ করে আপনার নাম লিখুন (সর্বনিম্ন ২ অক্ষর)।');
        return;
      }
      if (!isValidWebsiteBdMobile(mobileNumber)) {
        setErrorMsg('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
        return;
      }
      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.valid) {
        setErrorMsg(pwCheck.messageBn);
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।');
        return;
      }
    } else if (password.length < 6) {
      setErrorMsg('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'register') {
        await registerWithEmailPassword({
          name: name.trim(),
          mobileNumber: normalizeWebsiteMobileInput(mobileNumber),
          email: cleanEmail,
          password,
        });
      } else {
        await loginWithEmailPassword({
          email: cleanEmail,
          password,
        });
      }
      onAuthComplete();
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setErrorMsg(translated.messageBn);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setErrorMsg('পাসওয়ার্ড রিসেট লিংক পেতে আগে আপনার ইমেইল ঠিকানাটি লিখুন।');
      return;
    }
    try {
      await sendUserPasswordResetEmail(cleanEmail);
      setInfoMsg(
        `আপনার ইমেইল (${cleanEmail})-এ পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে।`
      );
    } catch (err) {
      const translated = translateFirebaseAuthErrorBn(err);
      setErrorMsg(translated.messageBn);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-10 sm:py-14">
      <button
        type="button"
        onClick={onBackHome}
        className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        ওয়েবসাইট প্যাকেজ তালিকায় ফিরে যান
      </button>

      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display tracking-tight">
            {mode === 'login' ? 'অ্যাকাউন্টে লগইন করুন' : 'নতুন অ্যাকাউন্ট তৈরি করুন'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {hasPendingPackageOrder
              ? 'লগইন সম্পন্ন হলে আপনি আপনার নির্বাচিত ওয়েবসাইট প্যাকেজের অর্ডার ফর্মে ফিরে যাবেন।'
              : 'ওয়েবসাইট প্যাকেজ অর্ডার করতে ও অর্ডারের লাইভ স্ট্যাটাস দেখতে লগইন করুন।'}
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{infoMsg}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleClick}
          disabled={isGoogleLoading || isSubmitting}
          className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 cursor-pointer"
        >
          {isGoogleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
          ) : (
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
          )}
          <span>Google দিয়ে দ্রুত এগিয়ে যান</span>
        </button>

        <div className="relative flex items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="shrink mx-3 text-xs text-slate-400 font-medium">অথবা ইমেইল দিয়ে</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  আপনার পূর্ণ নাম
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="যেমন: মো. তানভীর হাসান"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  মোবাইল নম্বর
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm font-mono-price focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              ইমেইল ঠিকানা
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">পাসওয়ার্ড</label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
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
                placeholder="••••••••"
                className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((p) => !p)}
                aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                className="w-9 h-9 flex items-center justify-center text-slate-400 hover:text-slate-600 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                পাসওয়ার্ড নিশ্চিত করুন
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isGoogleLoading}
            className="w-full min-h-[46px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'login' ? (
              <LogIn className="w-4 h-4" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            <span>{mode === 'login' ? 'লগইন করুন' : 'অ্যাকাউন্ট তৈরি করুন'}</span>
          </button>
        </form>

        <div className="pt-2 border-t border-slate-100 text-center text-xs sm:text-sm text-slate-600">
          {mode === 'login' ? (
            <>
              নতুন ব্যবহারকারী?{' '}
              <button
                type="button"
                onClick={() => onSwitchMode('register')}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                অ্যাকাউন্ট তৈরি করুন
              </button>
            </>
          ) : (
            <>
              আগে থেকেই অ্যাকাউন্ট আছে?{' '}
              <button
                type="button"
                onClick={() => onSwitchMode('login')}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                লগইন করুন
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
