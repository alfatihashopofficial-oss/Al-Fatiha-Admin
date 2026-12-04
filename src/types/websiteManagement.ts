/**
 * Domain Contracts for the E-commerce Website Service Module inside Al Fatiha Dropshipping Platform
 *
 * Route: /services/ecommerce-website (Homepage Shortcut #14)
 * Admin Section: E-commerce Website Management (ecommerce_website_management)
 * Shared Authorized Firebase Project: imagined-garden-1ggh3
 * Firestore Database ID: ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f
 */

export type WebsitePackagePublicationStatus = 'published' | 'draft' | 'archived';

export type WebsiteOrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'In Progress'
  | 'Completed'
  | 'Cancelled';

export const WEBSITE_ORDER_STATUSES: readonly WebsiteOrderStatus[] = [
  'Pending',
  'Confirmed',
  'In Progress',
  'Completed',
  'Cancelled',
] as const;

export const WEBSITE_ORDER_STATUS_LABELS_BN: Record<WebsiteOrderStatus, string> = {
  Pending: 'অপেক্ষমাণ (Pending)',
  Confirmed: 'কনফার্মড (Confirmed)',
  'In Progress': 'কাজ চলছে (In Progress)',
  Completed: 'সম্পন্ন (Completed)',
  Cancelled: 'বাতিল (Cancelled)',
};

export interface WebsitePackageRecord {
  packageId: string;
  name: string;
  slug?: string;
  category?: string;
  shortDescription: string;
  description: string;
  features: string[];
  /** Authoritative BDT price set solely by Admin Panel */
  priceBdt: number;
  thumbnailImage: string;
  previewImages: string[];
  demoUrl?: string;
  deliveryEstimateText?: string;
  publicationStatus: WebsitePackagePublicationStatus;
  isEnabled: boolean;
  sortOrder: number;
  updatedByUid?: string;
  updatedByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteOrderRecord {
  /** Authoritatively generated Unique Order ID (e.g., WEB-20261118-A1B2C3) */
  orderId: string;
  ownerUid: string;
  ownerEmail: string;
  customerName: string;
  mobileNumber: string;
  email?: string;
  businessName: string;
  businessType: string;
  packageId: string;
  packageNameSnapshot: string;
  /** Locked authoritative price verified against websitePackages/{packageId}.priceBdt */
  packagePriceBdt: number;
  notes?: string;
  status: WebsiteOrderStatus;
  idempotencyKey: string;
  adminNote?: string;
  assignedDeveloperNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebsiteOrderCreateInput {
  customerName: string;
  mobileNumber: string;
  email?: string;
  businessName: string;
  businessType: string;
  /** Required description of website needs; merged with optional additional requirements into notes */
  websiteDescription?: string;
  packageId: string;
  /** Advisory snapshot shown to customer; server verifies against live DB priceBdt and rejects stale mismatches */
  expectedPriceBdt?: number;
  notes?: string;
  idempotencyKey: string;
}

export interface WebsiteOrderCreateResponse {
  ok: boolean;
  deduplicated?: boolean;
  errorCode?: string;
  latestPriceBdt?: number;
  messageBn: string;
  order?: WebsiteOrderRecord;
}

export interface WebsitePackagesListResponse {
  ok: boolean;
  packages: WebsitePackageRecord[];
  messageBn?: string;
}

export interface MyWebsiteOrdersResponse {
  ok: boolean;
  orders: WebsiteOrderRecord[];
  messageBn?: string;
}

export interface WebsitePackageSaveInput {
  packageId?: string;
  name: string;
  slug?: string;
  category?: string;
  shortDescription: string;
  description: string;
  features: string[];
  priceBdt: number;
  thumbnailImage: string;
  previewImages: string[];
  demoUrl?: string;
  deliveryEstimateText?: string;
  publicationStatus: WebsitePackagePublicationStatus;
  isEnabled: boolean;
  sortOrder?: number;
}

export interface WebsitePackageSaveResponse {
  ok: boolean;
  errorCode?: string;
  messageBn: string;
  package?: WebsitePackageRecord;
}

export interface WebsitePackageDeleteResponse {
  ok: boolean;
  errorCode?: string;
  messageBn: string;
  deletedPackageId?: string;
}

export interface WebsiteOrderStatusUpdateInput {
  orderId: string;
  status: WebsiteOrderStatus;
  adminNote?: string;
  assignedDeveloperNote?: string;
}

export interface WebsiteOrderStatusUpdateResponse {
  ok: boolean;
  errorCode?: string;
  messageBn: string;
  order?: WebsiteOrderRecord;
}
