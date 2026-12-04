import React, { useState } from 'react';
import {
  ClipboardList,
  LogIn,
  LogOut,
  Menu,
  Package,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { AuthSessionState } from '../../types/commerce';

export type WebsiteRoutePath =
  | '/'
  | '/packages'
  | '/my-orders'
  | '/login'
  | '/register';

interface WebsiteUserHeaderProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onScrollToPackages: () => void;
  authSession: AuthSessionState;
  onSignOut: () => Promise<void>;
}

export const WebsiteUserHeader: React.FC<WebsiteUserHeaderProps> = ({
  currentPath,
  onNavigate,
  onScrollToPackages,
  authSession,
  onSignOut,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isSignedIn =
    authSession.isAuthenticated && !authSession.isTemporaryDemoState;

  const handleNavClick = (path: string) => {
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  const handleBuyClick = () => {
    setMobileMenuOpen(false);
    onScrollToPackages();
  };

  const handleSignOutClick = async () => {
    setMobileMenuOpen(false);
    await onSignOut();
  };

  return (
    <header className="sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
        {/* Zone 1 (Left): Clean Brand Wordmark (no floating stat pills or subtext clutter) */}
        <button
          type="button"
          onClick={() => handleNavClick('/')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-700 rounded-lg py-1 cursor-pointer shrink-0"
        >
          <span className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-sm tracking-tight">
            SB
          </span>
          <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 font-display">
            ShopBuild Studio
          </span>
        </button>

        {/* Zone 2 (Center): 3 Concise Navigation Links on Desktop */}
        <nav
          aria-label="প্রধান নেভিগেশন"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => handleNavClick('/')}
            className={`py-2 transition-colors cursor-pointer ${
              currentPath === '/'
                ? 'text-blue-700 font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            হোম
          </button>
          <button
            type="button"
            onClick={handleBuyClick}
            className={`py-2 transition-colors cursor-pointer ${
              currentPath.startsWith('/packages')
                ? 'text-blue-700 font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ওয়েবসাইট প্যাকেজ
          </button>
          <button
            type="button"
            onClick={() => handleNavClick('/my-orders')}
            className={`py-2 transition-colors cursor-pointer ${
              currentPath === '/my-orders'
                ? 'text-blue-700 font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            আমার অর্ডার
          </button>
        </nav>

        {/* Zone 3 (Right): Account Actions + Primary CTA */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          {isSignedIn ? (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleNavClick('/my-orders')}
                className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                title={authSession.email || authSession.displayName || 'অ্যাকাউন্ট'}
              >
                <UserIcon className="w-4 h-4 text-slate-600" />
                <span className="max-w-[130px] truncate">
                  {authSession.displayName || authSession.email || 'অ্যাকাউন্ট'}
                </span>
              </button>
              <button
                type="button"
                onClick={handleSignOutClick}
                aria-label="লগআউট"
                className="h-10 px-3 rounded-lg text-slate-600 hover:text-rose-700 hover:bg-rose-50 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>লগআউট</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => handleNavClick('/login')}
              className="h-10 px-3.5 rounded-lg border border-slate-200 hover:border-slate-300 text-slate-700 hover:text-slate-900 text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>লগইন</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleBuyClick}
            className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors shadow-xs cursor-pointer"
          >
            ওয়েবসাইট কিনুন
          </button>
        </div>

        {/* Mobile Menu Trigger (44x44px touch target) */}
        <div className="flex md:hidden items-center gap-2">
          <button
            type="button"
            onClick={handleBuyClick}
            className="h-10 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
          >
            ওয়েবসাইট কিনুন
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'মেনু বন্ধ করুন' : 'মেনু খুলুন'}
            className="w-11 h-11 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-slate-200 shadow-lg px-4 py-4 space-y-2">
          <button
            type="button"
            onClick={() => handleNavClick('/')}
            className={`w-full min-h-[44px] px-3.5 rounded-lg text-left text-sm font-semibold flex items-center gap-2.5 ${
              currentPath === '/' ? 'bg-blue-50 text-blue-800' : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Package className="w-4 h-4" />
            হোম ও প্যাকেজসমূহ
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('/my-orders')}
            className={`w-full min-h-[44px] px-3.5 rounded-lg text-left text-sm font-semibold flex items-center gap-2.5 ${
              currentPath === '/my-orders'
                ? 'bg-blue-50 text-blue-800'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            আমার অর্ডার স্ট্যাটাস
          </button>

          <div className="pt-2 border-t border-slate-100">
            {isSignedIn ? (
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-slate-600 truncate px-2">
                  লগইনকৃত: <strong className="text-slate-900">{authSession.displayName || authSession.email}</strong>
                </div>
                <button
                  type="button"
                  onClick={handleSignOutClick}
                  className="min-h-[44px] px-3.5 rounded-lg bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  লগআউট
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleNavClick('/login')}
                className="w-full min-h-[44px] px-3.5 rounded-lg bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <LogIn className="w-4 h-4" />
                লগইন / অ্যাকাউন্ট খুলুন
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
