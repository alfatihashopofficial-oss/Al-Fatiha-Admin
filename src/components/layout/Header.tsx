import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  Menu,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  NotificationItem,
  SiteContentRecord,
} from '../../types/commerce';
import { getCartItems, subscribeToCart } from '../../services/cartService';

interface HeaderProps {
  onOpenDrawer: () => void;
  onNavigate: (path: KnownRoutePath) => void;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
  onMarkNotificationRead: (id: string) => void;
  authSession: AuthSessionState;
  onSignOut: () => Promise<void>;
  siteContent?: SiteContentRecord;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenDrawer,
  onNavigate,
  notifications,
  onMarkAllRead,
  onMarkNotificationRead,
  siteContent,
}) => {
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [cartCount, setCartCount] = useState<number>(() => getCartItems().length);

  useEffect(() => {
    const unsub = subscribeToCart((items) => {
      setCartCount(items.length);
    });
    return unsub;
  }, []);

  const notifRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const brandName = (siteContent?.siteName || '').trim() || 'Al Fatiha Dropshipping Platform';
  const brandLogoUrl = (siteContent?.siteLogoUrl || '').trim() || '/assets/brand-logo.jpg';

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsNotifOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleOpenNotificationTarget = (item: NotificationItem) => {
    if (!item.read) {
      onMarkNotificationRead(item.id);
    }
    if (item.targetRoute) {
      const route = item.targetRoute.trim();
      if (route.startsWith('/')) {
        setIsNotifOpen(false);
        onNavigate(route as KnownRoutePath);
      }
    }
  };

  const handleQuickSearchJump = () => {
    const filterBar =
      document.getElementById('catalog-filter-bar') ||
      document.getElementById('catalog-section');
    if (filterBar) {
      filterBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const searchInput = filterBar.querySelector('input[type="search"]') as HTMLInputElement | null;
      if (searchInput) {
        setTimeout(() => searchInput.focus(), 250);
      }
    } else {
      onNavigate('/products');
    }
  };

  return (
    <header className="sticky top-0 z-30 h-14 sm:h-15 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto h-full px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Three-Line Hamburger Menu Button & Al Fatiha Brand */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="প্রধান মেনু খুলুন (Open navigation menu)"
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-50 hover:text-[#064E3B] active:scale-95 transition-all focus-visible:outline-2 focus-visible:outline-emerald-800 shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-1.5 sm:gap-2 text-left group focus-visible:outline-2 focus-visible:outline-emerald-800 rounded-md py-1 min-w-0"
          >
            {brandLogoUrl ? (
              <img
                src={brandLogoUrl}
                alt={brandName}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border border-emerald-700/30 shrink-0 shadow-xs"
              />
            ) : (
              <img
                src="/assets/brand-logo.jpg"
                alt={brandName}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full object-cover border border-emerald-700/30 shrink-0 shadow-xs"
              />
            )}
            <span className="font-display text-sm sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap truncate max-w-[140px] min-[375px]:max-w-[180px] sm:max-w-none">
              {brandName}
            </span>
          </button>
        </div>

        {/* Right: Quick Search, Order Cart, Notification Bell & User Profile Icon */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Quick Search Button */}
          <button
            type="button"
            onClick={handleQuickSearchJump}
            title="প্রোডাক্ট খুঁজুন (Search Products)"
            aria-label="প্রোডাক্ট খুঁজুন (Search Products)"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-700 hover:bg-emerald-50 hover:text-[#064E3B] transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800"
          >
            <Search className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          {/* Multi-Product Order Cart Button */}
          <button
            type="button"
            onClick={() => onNavigate('/cart')}
            title="অর্ডার লিস্ট (Order Cart)"
            aria-label={`অর্ডার লিস্ট (${cartCount}টি পণ্য)`}
            className="relative px-2 sm:px-2.5 h-10 rounded-lg flex items-center gap-1.5 text-slate-700 hover:bg-emerald-50 hover:text-[#064E3B] transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800"
          >
            <ShoppingBag className="w-5 h-5" />
            <span className="hidden md:inline text-xs font-bold">অর্ডার লিস্ট</span>
            {cartCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#064E3B] text-white font-mono-price text-[10px] font-bold flex items-center justify-center leading-none">
                {cartCount}
              </span>
            )}
          </button>

          {/* Notification Bell Container */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                setIsNotifOpen((prev) => !prev);
              }}
              aria-label={`নোটিফিকেশন (${unreadCount}টি অপঠিত)`}
              aria-expanded={isNotifOpen}
              className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                isNotifOpen
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white font-mono-price text-[10px] font-bold flex items-center justify-center leading-none">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Notification Panel Dropdown */}
            {isNotifOpen && (
              <div
                role="dialog"
                aria-label="নোটিফিকেশন প্যানেল (Notifications panel)"
                className="fixed inset-x-3 top-15 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 w-auto sm:w-96 max-w-[calc(100vw-1.5rem)] rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden z-40"
              >
                <div className="px-4 py-3 bg-[#FFFBEB] border-b border-amber-200/80 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      নোটিফিকেশন প্যানেল
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {unreadCount > 0
                        ? `${unreadCount}টি অপঠিত আপডেট রয়েছে`
                        : 'সকল নোটিফিকেশন পঠিত হয়েছে'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B] hover:text-emerald-950 px-2 py-1 rounded hover:bg-emerald-50 transition-colors"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>সব পঠিত (Mark All)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsNotifOpen(false)}
                      aria-label="Close notifications"
                      className="p-1 text-slate-400 hover:text-slate-700 rounded"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                  {notifications.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                      <p className="text-xs font-medium text-slate-600">
                        বর্তমানে কোনো নোটিফিকেশন নেই
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        অর্ডার, পেমেন্ট, উইথড্রয়াল বা সাপোর্ট আপডেট এখানে দেখা যাবে।
                      </p>
                    </div>
                  ) : (
                    notifications.map((item) => (
                      <div
                        key={item.id}
                        className={`px-4 py-3 transition-colors hover:bg-slate-50 flex flex-col gap-1.5 ${
                          !item.read ? 'bg-amber-50/45' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!item.read && (
                              <span
                                className="w-2 h-2 rounded-full bg-orange-600 shrink-0"
                                aria-label="Unread"
                              />
                            )}
                            <span className="text-xs font-semibold text-slate-900 leading-snug">
                              {item.title}
                            </span>
                          </div>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0">
                            {item.timestamp}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {item.message}
                        </p>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          {item.targetRoute && item.targetRoute.startsWith('/') ? (
                            <button
                              type="button"
                              onClick={() => handleOpenNotificationTarget(item)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#064E3B] hover:text-emerald-950 hover:underline"
                            >
                              <span>সংশ্লিষ্ট পেজ খুলুন</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">
                              {item.read ? 'পঠিত (Read)' : 'অপঠিত (Unread)'}
                            </span>
                          )}

                          {!item.read && (
                            <button
                              type="button"
                              onClick={() => onMarkNotificationRead(item.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 hover:text-orange-800 px-1.5 py-0.5 rounded hover:bg-orange-50 transition-colors"
                            >
                              <Check className="w-3 h-3" />
                              <span>পঠিত চিহ্নিত করুন</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
