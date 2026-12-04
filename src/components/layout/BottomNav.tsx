import React from 'react';
import { Headset, Home, LayoutDashboard, MessageSquareShare } from 'lucide-react';
import { KnownRoutePath } from '../../types/commerce';

interface BottomNavProps {
  currentPath: string;
  onNavigate: (path: KnownRoutePath) => void;
  onOpenMenuDrawer?: () => void;
  isDrawerOpen: boolean;
}

/**
 * Primary 4-Item Bottom Navigation
 * ------------------------------------------
 * Preserves the exact four items:
 *   1. Home (/)
 *   2. Posts (/posts)
 *   3. Reseller Dashboard (/reseller-dashboard)
 *   4. Support Center (/support) — Single dedicated support entry point
 */
export const BottomNav: React.FC<BottomNavProps> = ({
  currentPath,
  onNavigate,
  isDrawerOpen,
}) => {
  const navItems = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      isActive: currentPath === '/' && !isDrawerOpen,
      onClick: () => onNavigate('/'),
    },
    {
      id: 'posts',
      label: 'Posts',
      icon: MessageSquareShare,
      isActive: currentPath === '/posts' && !isDrawerOpen,
      onClick: () => onNavigate('/posts'),
    },
    {
      id: 'reseller-dashboard',
      label: 'Reseller Dashboard',
      icon: LayoutDashboard,
      isActive: currentPath === '/reseller-dashboard' && !isDrawerOpen,
      onClick: () => onNavigate('/reseller-dashboard'),
    },
    {
      id: 'support-center',
      label: 'Support Center',
      icon: Headset,
      isActive: currentPath === '/support' && !isDrawerOpen,
      onClick: () => onNavigate('/support'),
    },
  ];

  return (
    <nav
      aria-label="Primary bottom navigation"
      className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 pb-safe md:static md:bg-[#FFFBEB] md:border-t md:border-amber-200/80"
    >
      <div className="max-w-7xl mx-auto px-1.5 sm:px-6 h-14 flex items-center justify-around md:justify-center md:gap-6">
        {navItems.map((item) => {
          const IconComponent = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-current={item.isActive ? 'page' : undefined}
              className={`min-h-[46px] flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-2 px-2 py-1.5 md:px-4 md:py-2 rounded-lg transition-colors min-w-[68px] focus-visible:outline-2 focus-visible:outline-emerald-800 ${
                item.isActive
                  ? 'text-[#064E3B] md:bg-[#064E3B] md:text-[#FFFBEB] font-semibold'
                  : 'text-slate-600 hover:text-slate-900 md:hover:bg-amber-100/70 font-medium'
              }`}
            >
              <IconComponent
                className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${
                  item.isActive
                    ? 'text-orange-600 md:text-amber-300'
                    : 'text-slate-500'
                }`}
              />
              <span className="text-[10.5px] sm:text-xs whitespace-nowrap shrink-0 truncate max-w-[92px] sm:max-w-none">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
