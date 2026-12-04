import { UserRole } from '../types/commerce';

/**
 * Shared Firebase Backend & Multi-App Architecture Contract
 * ---------------------------------------------------------
 * Prepares Al Fatiha Dropshipping Platform for a unified Firebase project shared between:
 *   1. Customer & Reseller Storefront (this web application)
 *   2. Administrator Portal (initially inside this app in a later phase,
 *      extractable to a standalone admin application without changing database
 *      ownership or duplicating Firestore collections).
 *
 * SECURITY PRINCIPLES:
 * - Only public Firebase Web SDK configuration keys (VITE_FIREBASE_*) are read on the client.
 * - Never place Firebase Admin SDK service-account credentials or private keys in client code.
 * - Privileged mutations (role assignment, order status verification, payout approval)
 *   are reserved for trusted server-side endpoints (/api/*) or Cloud Functions + strict Firestore rules.
 */

export const FIRESTORE_COLLECTIONS = {
  BANNERS: 'banners',
  NOTICES: 'notices',
  PRODUCTS: 'products',
  ORDERS: 'orders',
  USERS: 'users',
  RESELLER_POSTS: 'reseller_posts',
  REVIEWS: 'reviews',
  SITE_POLICIES: 'site_policies',
} as const;

export const STORAGE_BUCKETS_PATHS = {
  HERO_BANNERS: 'public/banners',
  PRODUCT_GALLERY: 'public/products',
  RESELLER_ASSETS: 'resellers/posts',
} as const;

export interface SharedFirebasePublicConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export function getFirebaseClientReadiness(): {
  isConfigured: boolean;
  projectId: string | null;
  statusNote: string;
} {
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID || '';
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY || '';
  const isConfigured = Boolean(projectId && apiKey);

  return {
    isConfigured,
    projectId: isConfigured ? projectId : null,
    statusNote: isConfigured
      ? `Connected to Firebase project (${projectId})`
      : 'Phase 1 Foundation Mode — Shared Firebase backend contract ready for connection in upcoming phase.',
  };
}

/**
 * Role-Based Access Control (RBAC) Guard
 * Strictly prevents ordinary customers, guests, or resellers from seeing or accessing
 * administrator navigation links or privileged views.
 */
export function canAccessAdminPanel(role: UserRole, isAuthenticated: boolean): boolean {
  return isAuthenticated === true && role === 'admin';
}

/**
 * Formats a numeric price in Bangladeshi Taka (৳) using standard South Asian / Bangladeshi grouping.
 */
export function formatBdtPrice(amount: number): string {
  const num = Number(amount || 0);
  if (num < 0) {
    return `-৳${Math.abs(num).toLocaleString('en-IN')}`;
  }
  return `৳${num.toLocaleString('en-IN')}`;
}
