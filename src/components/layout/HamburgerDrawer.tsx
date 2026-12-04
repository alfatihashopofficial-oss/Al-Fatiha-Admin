import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Bot,
  Clock,
  FileText,
  Globe,
  Headphones,
  Heart,
  History,
  Home,
  Info,
  LayoutDashboard,
  LogIn,
  LogOut,
  MessageSquareShare,
  PackageSearch,
  Shield,
  ShoppingBag,
  Star,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthSessionState, KnownRoutePath, SiteContentRecord } from '../../types/commerce';

interface HamburgerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentPath: string;
  onNavigate: (path: KnownRoutePath) => void;
  authSession: AuthSessionState;
  onSignOut: () => Promise<void>;
  siteContent?: SiteContentRecord;
  favoritesCount?: number;
}

interface DrawerMenuItem {
  order: number;
  path: KnownRoutePath;
  labelBn: string;
  subtitleEn: string;
  icon: React.ComponentType<{ className?: string }>;
}

const LANGUAGE_STORAGE_KEY = 'alfatiha_lang_bn_enabled';

/**
 * Hamburger Drawer Navigation
 * ---------------------------
 * Implements the ordered navigation menu items plus the Admin Panel option
 * immediately below Login / Register:
 *   1. হোম পেজ / Home (/)
 *   2. AI Agent কিনুন / AI Agent Packages (/ai-agents)
 *   3. সকল প্রোডাক্ট / All Products (/products)
 *   4. পোস্ট / Posts Feed (/posts)
 *   5. অ্যাক্টিভ অর্ডার / Active Orders (/active-orders)
 *   6. অর্ডার লিস্ট / Order History (/order-history)
 *   7. রিসেলার ড্যাশবোর্ড / Reseller Dashboard (/reseller-dashboard)
 *   8. রিভিউ / Customer Reviews (/reviews)
 *   9. নীতিমালা / Store Policies (/policies)
 *  10. আমাদের সম্পর্কে / About Us (/about)
 *  11. সাপোর্ট / Help & Support (/support)
 *  12. লগইন / রেজিস্ট্রেশন / Login / Register (/login)
 *  13. অ্যাডমিন প্যানেল / Admin Panel (/admin)
 */
export const HamburgerDrawer: React.FC<HamburgerDrawerProps> = ({
  isOpen,
  onClose,
  currentPath,
  onNavigate,
  authSession,
  onSignOut,
  siteContent,
  favoritesCount = 0,
}) => {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const brandName = (siteContent?.siteName || '').trim() || 'Al Fatiha Dropshipping Platform';
  const brandLogoUrl = (siteContent?.siteLogoUrl || '').trim() || '/assets/brand-logo.jpg';
  const isLanguageToggleEnabled = siteContent?.enableLanguageToggle !== false;
  const siteDefaultBangla = siteContent?.defaultLanguage !== 'en';

  const [isBanglaEnabled, setIsBanglaEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      return saved === null ? siteDefaultBangla : saved === 'true';
    } catch {
      return siteDefaultBangla;
    }
  });

  // Sync default language if admin disables language toggle or user has not set a preference
  useEffect(() => {
    if (!isLanguageToggleEnabled) {
      setIsBanglaEnabled(siteDefaultBangla);
      return;
    }
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === null) {
        setIsBanglaEnabled(siteDefaultBangla);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isLanguageToggleEnabled, siteDefaultBangla]);

  const handleToggleLanguage = () => {
    setIsBanglaEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, String(next));
        window.dispatchEvent(new CustomEvent('alfatiha-language-change', { detail: next }));
      } catch {
        // Ignore localStorage write errors in restricted frames
      }
      return next;
    });
  };

  useEffect(() => {
    const onLangEvent = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setIsBanglaEnabled(custom.detail);
      }
    };
    window.addEventListener('alfatiha-language-change', onLangEvent);
    return () => window.removeEventListener('alfatiha-language-change', onLangEvent);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
      window.requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else {
      document.body.style.overflow = '';
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  const orderedMenuItems: DrawerMenuItem[] = [
    {
      order: 1,
      path: '/',
      labelBn: 'হোম পেজ',
      subtitleEn: 'Home',
      icon: Home,
    },
    {
      order: 2,
      path: '/profile',
      labelBn: 'প্রোফাইল (Profile)',
      subtitleEn: 'Profile',
      icon: UserCheck,
    },
    {
      order: 3,
      path: '/ai-agents',
      labelBn: 'AI Agent কিনুন',
      subtitleEn: 'AI Agent Packages',
      icon: Bot,
    },
    {
      order: 4,
      path: '/favorites',
      labelBn: 'ফেভারিট প্রোডাক্টস',
      subtitleEn: 'Favorites',
      icon: Heart,
    },
    {
      order: 5,
      path: '/products',
      labelBn: 'সকল প্রোডাক্ট',
      subtitleEn: 'All Products',
      icon: PackageSearch,
    },
    {
      order: 6,
      path: '/posts',
      labelBn: 'পোস্ট',
      subtitleEn: 'Posts Feed',
      icon: MessageSquareShare,
    },
    {
      order: 7,
      path: '/active-orders',
      labelBn: 'অ্যাক্টিভ অর্ডার',
      subtitleEn: 'Active Orders',
      icon: Clock,
    },
    {
      order: 8,
      path: '/order-history',
      labelBn: 'অর্ডার লিস্ট',
      subtitleEn: 'Order History',
      icon: History,
    },
    {
      order: 9,
      path: '/stock-out',
      labelBn: 'স্টক আউট',
      subtitleEn: 'Stock Out',
      icon: Ban,
    },
    {
      order: 10,
      path: '/reseller-dashboard',
      labelBn: 'রিসেলার ড্যাশবোর্ড',
      subtitleEn: 'Reseller Dashboard',
      icon: LayoutDashboard,
    },
    {
      order: 11,
      path: '/policies',
      labelBn: 'নীতিমালা',
      subtitleEn: 'Store Policies',
      icon: FileText,
    },
    {
      order: 12,
      path: '/about',
      labelBn: 'আমাদের সম্পর্কে',
      subtitleEn: 'About Us',
      icon: Info,
    },
    {
      order: 13,
      path: '/my-network',
      labelBn: 'মাই নেটওয়ার্ক (My Network)',
      subtitleEn: 'My Network',
      icon: Users,
    },
    {
      order: 14,
      path: '/support',
      labelBn: 'সাপোর্ট (Support)',
      subtitleEn: 'Support',
      icon: Headphones,
    },
  ];

  const handleSelectRoute = (path: KnownRoutePath) => {
    onNavigate(path);
    onClose();
  };

  const isAuthRouteActive = currentPath === '/login' || currentPath === '/register';
  const isAdminRouteActive = currentPath === '/admin';
  const isRealAuthenticated =
    authSession.isAuthenticated && !authSession.isTemporaryDemoState;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isBanglaEnabled ? 'প্রধান নেভিগেশন মেনু' : 'Main navigation menu'}
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 flex transition-visibility duration-200 ${
        isOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none'
      }`}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity duration-200 ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Left Slide-Over Drawer Panel constrained strictly within viewport height */}
      <aside
        className={`relative z-10 w-80 sm:w-84 md:w-88 max-w-[88vw] h-dvh max-h-dvh bg-[#FFFBEB] text-slate-900 shadow-2xl border-r border-amber-300/70 flex flex-col overflow-hidden transition-transform duration-200 ease-out pb-safe ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Top Brand Header (Dark Green, Orange & Gold Branding) */}
        <div className="px-4 py-3.5 bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={brandLogoUrl}
              alt={brandName}
              className="w-10 h-10 rounded-full object-cover border border-amber-300/60 shrink-0 shadow-xs"
            />
            <div className="min-w-0">
              <span className="block font-display text-base font-bold tracking-tight truncate">
                {brandName}
              </span>
              <span className="block text-[11px] text-amber-200/95 truncate">
                {isBanglaEnabled ? 'Your Business. Our Support.' : 'Your Business. Our Support.'}
              </span>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={isBanglaEnabled ? 'মেনু বন্ধ করুন' : 'Close navigation drawer'}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-amber-200 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-amber-400 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Language Setting Bar (ভাষা সেটিং টগল) */}
        {isLanguageToggleEnabled && (
          <div className="px-3.5 py-2 bg-amber-100/70 border-b border-amber-200/80 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 min-w-0">
              <Globe className="w-3.5 h-3.5 text-[#064E3B] shrink-0" />
              <span className="truncate">
                {isBanglaEnabled ? 'বাংলা ভাষা সেটিং: চালু' : 'Bangla Language: Off'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isBanglaEnabled}
              onClick={handleToggleLanguage}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer shrink-0 border ${
                isBanglaEnabled
                  ? 'bg-[#064E3B] text-[#FFFBEB] border-[#064E3B]'
                  : 'bg-white text-slate-800 border-amber-300 hover:bg-amber-50'
              }`}
            >
              {isBanglaEnabled ? 'বাংলা' : 'English'}
            </button>
          </div>
        )}

        {/* Scrollable Navigation List */}
        <nav
          aria-label={isBanglaEnabled ? 'প্রধান মেনু তালিকা' : 'Main menu list'}
          className="flex-1 overflow-y-auto overscroll-contain py-2.5 px-2.5 sm:px-3 space-y-1"
        >
          {orderedMenuItems.map((item) => {
            const IconComponent = item.icon;
            const isActive = currentPath === item.path;

            return (
              <button
                key={item.path}
                type="button"
                onClick={() => handleSelectRoute(item.path)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                  isActive
                    ? 'bg-[#064E3B] text-[#FFFBEB] font-semibold shadow-xs'
                    : 'text-slate-800 hover:bg-amber-100/75 hover:text-slate-950 font-medium'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? 'bg-orange-600 text-white'
                        : 'bg-white text-[#064E3B] border border-amber-200/80'
                    }`}
                  >
                    <IconComponent className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm leading-snug truncate">
                      {isBanglaEnabled ? item.labelBn : item.subtitleEn}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {item.path === '/favorites' && favoritesCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500 text-white leading-none">
                      {favoritesCount}
                    </span>
                  )}
                  <span
                    className={`font-mono-price text-[11px] ${
                      isActive ? 'text-amber-300 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {String(item.order).padStart(2, '0')}
                  </span>
                </div>
              </button>
            );
          })}

          <div className="my-2 border-t border-amber-200/80" />

          {/* Item 12: Login / Register (লগইন / রেজিস্ট্রেশন) or Logout (লগআউট) */}
          <div className="space-y-1.5">
            {isRealAuthenticated ? (
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await onSignOut();
                }}
                className="w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-2.5 text-rose-800 hover:bg-rose-50 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-rose-700"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <LogOut className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm leading-snug truncate">
                      {isBanglaEnabled ? 'লগআউট' : 'Logout'}
                    </span>
                  </div>
                </div>
                <span className="font-mono-price text-[11px] text-rose-400 shrink-0">12</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleSelectRoute('/login')}
                aria-current={isAuthRouteActive ? 'page' : undefined}
                className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                  isAuthRouteActive
                    ? 'bg-[#064E3B] text-[#FFFBEB] font-semibold shadow-xs'
                    : 'bg-orange-600 hover:bg-orange-700 text-white font-semibold shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-white/15 text-white flex items-center justify-center shrink-0">
                    <LogIn className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-sm leading-snug truncate">
                      {isBanglaEnabled ? 'লগইন / রেজিস্ট্রেশন' : 'Login / Register'}
                    </span>
                  </div>
                </div>
                <span className="font-mono-price text-[11px] text-amber-200 shrink-0">12</span>
              </button>
            )}

            {/* Item 13: Admin Panel (অ্যাডমিন প্যানেল / Admin Panel) shown strictly for verified Super Admin */}
            {isRealAuthenticated &&
              authSession.role === 'admin' &&
              Boolean(authSession.emailVerified) &&
              (authSession.email || '').trim().toLowerCase() === 'smhasibur01324@gmail.com' && (
                <button
                  type="button"
                  onClick={() => handleSelectRoute('/admin')}
                  aria-current={isAdminRouteActive ? 'page' : undefined}
                  className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                    isAdminRouteActive
                      ? 'bg-[#064E3B] text-[#FFFBEB] font-semibold shadow-xs'
                      : 'text-slate-800 hover:bg-amber-100/75 hover:text-slate-950 font-semibold border border-amber-300/80 bg-white/80'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isAdminRouteActive
                          ? 'bg-orange-600 text-white'
                          : 'bg-[#064E3B]/10 text-[#064E3B] border border-emerald-800/20'
                      }`}
                    >
                      <Shield className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-sm leading-snug truncate">
                        {isBanglaEnabled ? 'অ্যাডমিন প্যানেল' : 'Admin Panel'}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`font-mono-price text-[11px] shrink-0 ${
                      isAdminRouteActive ? 'text-amber-300 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    13
                  </span>
                </button>
              )}

            {/* Item 14: Customer Reviews (রিভিউ / Customer Reviews) placed at the very bottom */}
            <button
              type="button"
              onClick={() => handleSelectRoute('/reviews')}
              aria-current={currentPath === '/reviews' ? 'page' : undefined}
              className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                currentPath === '/reviews'
                  ? 'bg-[#064E3B] text-[#FFFBEB] font-semibold shadow-xs'
                  : 'text-slate-800 hover:bg-amber-100/75 hover:text-slate-950 font-medium'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    currentPath === '/reviews'
                      ? 'bg-orange-600 text-white'
                      : 'bg-white text-amber-500 border border-amber-200/80'
                  }`}
                >
                  <Star className="w-4 h-4 fill-amber-400" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm leading-snug truncate">
                    {isBanglaEnabled ? 'রিভিউ' : 'Customer Reviews'}
                  </span>
                </div>
              </div>

              <span
                className={`font-mono-price text-[11px] shrink-0 ${
                  currentPath === '/reviews' ? 'text-amber-300 font-semibold' : 'text-slate-400'
                }`}
              >
                14
              </span>
            </button>
          </div>
        </nav>

        {/* Drawer Footer: Transparent Session Status */}
        <div className="px-4 py-3 bg-[#04281E] text-[#FFFBEB] border-t border-amber-400/30 text-xs shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-amber-200 font-medium">
              {isBanglaEnabled ? 'অ্যাকাউন্ট স্ট্যাটাস' : 'Account Status'}
            </span>
            <span className="text-[11px] font-semibold text-orange-300">
              {isRealAuthenticated
                ? isBanglaEnabled
                  ? 'লগইনকৃত রিসেলার'
                  : 'Authenticated Reseller'
                : isBanglaEnabled
                  ? 'সাইন-আউট'
                  : 'Signed Out'}
            </span>
          </div>
          <p className="text-[11px] text-emerald-100/80 mt-0.5 leading-snug">
            {brandName}
          </p>
        </div>
      </aside>
    </div>
  );
};

