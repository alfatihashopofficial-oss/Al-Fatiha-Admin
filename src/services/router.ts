import { useCallback, useEffect, useState } from 'react';
import { KnownRoutePath } from '../types/commerce';

export const KNOWN_ROUTES: readonly KnownRoutePath[] = [
  '/',
  '/cart',
  '/ai-agents',
  '/favorites',
  '/products',
  '/posts',
  '/new-products',
  '/boosting-products',
  '/search-products',
  '/top-selling',
  '/customizable-products',
  '/sales-guide',
  '/learning-videos',
  '/services/freelancing',
  '/services/franchising',
  '/services/mobile-recharge',
  '/services/stg-regular',
  '/services/stg-monthly-bazar',
  '/services/stg-wholesale',
  '/services/ecommerce-website',
  '/services/passive-income',
  '/services/drive-offer',
  '/services/job-post',
  '/services/micro-job',
  '/active-orders',
  '/order-history',
  '/stock-out',
  '/reseller-dashboard',
  '/reviews',
  '/policies',
  '/about',
  '/my-network',
  '/support',
  '/login',
  '/register',
  '/profile',
  '/admin',
] as const;

export const ROUTE_PAGE_TITLES: Record<KnownRoutePath, string> = {
  '/': 'হোম পেজ — Al Fatiha Dropshipping Platform',
  '/cart': 'অর্ডার লিস্ট ও কার্ট — Al Fatiha Dropshipping Platform',
  '/ai-agents': 'AI Agent কিনুন — Al Fatiha Dropshipping Platform',
  '/favorites': 'ফেভারিট প্রোডাক্টস — Al Fatiha Dropshipping Platform',
  '/products': 'সকল প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/posts': 'পোস্ট ও আপডেট — Al Fatiha Dropshipping Platform',
  '/new-products': 'নতুন প্রোডাক্ট ফিড — Al Fatiha Dropshipping Platform',
  '/boosting-products': 'বুস্টিং প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/search-products': 'সার্চ প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/top-selling': 'টপ সেলিং প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/customizable-products': 'কাস্টমাইজ পিন প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/sales-guide': 'সেলস গাইড — Al Fatiha Dropshipping Platform',
  '/learning-videos': 'লার্নিং ভিডিও — Al Fatiha Dropshipping Platform',
  '/services/freelancing': 'Freelancing Hub — Digital Products & Services — Al Fatiha Dropshipping Platform',
  '/services/franchising': 'Franchising — Digital Products & Services — Al Fatiha Dropshipping Platform',
  '/services/mobile-recharge': 'Mobile Recharge — Al Fatiha Dropshipping Platform',
  '/services/stg-regular': 'STG Regular — Al Fatiha Dropshipping Platform',
  '/services/stg-monthly-bazar': 'STG মাসের বাজার — Al Fatiha Dropshipping Platform',
  '/services/stg-wholesale': 'STG Wholesale — Al Fatiha Dropshipping Platform',
  '/services/ecommerce-website': 'E-commerce Website — Al Fatiha Dropshipping Platform',
  '/services/passive-income': 'Passive Income — Al Fatiha Dropshipping Platform',
  '/services/drive-offer': 'Drive Offer — Al Fatiha Dropshipping Platform',
  '/services/job-post': 'Job Post — Al Fatiha Dropshipping Platform',
  '/services/micro-job': 'Micro Job — Al Fatiha Dropshipping Platform',
  '/active-orders': 'অ্যাক্টিভ অর্ডার — Al Fatiha Dropshipping Platform',
  '/order-history': 'অর্ডার লিস্ট — Al Fatiha Dropshipping Platform',
  '/stock-out': 'স্টক আউট প্রোডাক্ট — Al Fatiha Dropshipping Platform',
  '/reseller-dashboard': 'রিসেলার ড্যাশবোর্ড — Al Fatiha Dropshipping Platform',
  '/reviews': 'রিভিউ — Al Fatiha Dropshipping Platform',
  '/policies': 'নীতিমালা — Al Fatiha Dropshipping Platform',
  '/about': 'আমাদের সম্পর্কে — Al Fatiha Dropshipping Platform',
  '/my-network': 'মাই নেটওয়ার্ক (My Network) — Al Fatiha Dropshipping Platform',
  '/support': 'সাপোর্ট — Al Fatiha Dropshipping Platform',
  '/login': 'লগইন — Al Fatiha Dropshipping Platform',
  '/register': 'রেজিস্ট্রেশন — Al Fatiha Dropshipping Platform',
  '/profile': 'প্রোফাইল ও অ্যাকাউন্ট — Al Fatiha Dropshipping Platform',
  '/admin': 'Restricted Admin Route — Al Fatiha Dropshipping Platform',
};

export function normalizePathname(rawPathname: string): string {
  if (!rawPathname || rawPathname === '/') return '/';
  const trimmed = rawPathname.replace(/\/+$/, '');
  return trimmed || '/';
}

export function isKnownRoute(pathname: string): pathname is KnownRoutePath {
  return (KNOWN_ROUTES as readonly string[]).includes(pathname);
}

export function useAppRouter() {
  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizePathname(window.location.pathname)
  );
  const [isRouteTransitioning, setIsRouteTransitioning] = useState(false);

  const navigate = useCallback((targetPath: string) => {
    const normalized = normalizePathname(targetPath);
    const current = normalizePathname(window.location.pathname);

    if (normalized === current) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setIsRouteTransitioning(true);
    window.history.pushState({}, '', normalized);
    setCurrentPath(normalized);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    window.setTimeout(() => {
      setIsRouteTransitioning(false);
    }, 120);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizePathname(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (isKnownRoute(currentPath)) {
      document.title = ROUTE_PAGE_TITLES[currentPath];
    } else {
      document.title = 'পৃষ্ঠাটি পাওয়া যায়নি (404) — Al Fatiha Dropshipping Platform';
    }
  }, [currentPath]);

  return {
    currentPath,
    isKnown: isKnownRoute(currentPath),
    knownRoute: isKnownRoute(currentPath) ? currentPath : null,
    isRouteTransitioning,
    navigate,
  };
}
