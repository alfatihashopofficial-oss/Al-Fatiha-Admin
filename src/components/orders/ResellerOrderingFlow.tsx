import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  CreditCard,
  DollarSign,
  Download,
  Flame,
  Loader2,
  Minus,
  Package,
  Palette,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  CourierCustomerHistoryReport,
  FreeDeliveryEligibilityStatus,
  KnownRoutePath,
  OrderCartItem,
  OrderPaymentType,
  OrderRecord,
  PaymentGatewayConfig,
  PendingOrderIntent,
  ProductItem,
  ResellerOrderType,
  StoreSettingsConfig,
  UserDeliveryProfile,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  ALL_BANGLADESH_DISTRICTS,
  getThanasForDistrict,
  getZoneForDistrict,
} from '../../services/bangladeshLocations';
import {
  SearchableDistrictSelector,
  SearchableUpazilaThanaSelector,
} from '../common/BangladeshAddressSelector';
import {
  calculateOrderPaymentBreakdown,
  calculateRealBestSellingProducts,
  checkCourierCustomerHistory,
  checkCustomerReport,
  DEFAULT_PAYMENT_GATEWAYS,
  FIXED_PARTIAL_PAYMENT_PERCENTAGE,
  getActivePaymentGateways,
  getResellerFreeDeliveryStatus,
  isValidBdPhoneNumber,
  normalizeBdPhoneNumber,
  submitUpgradedResellerOrder,
} from '../../services/orderSystemService';
import {
  addToCart,
  clearCart,
  getCartItems,
  removeFromCart,
  subscribeToCart,
  syncProductColorQuantitiesToCart,
  updateCartItemQuantity,
  updateCartItemVariant,
  upsertCartItem,
} from '../../services/cartService';
import {
  formatPaymentNumberTypeLabel,
  formatPaymentInstructionText,
  isGenuineAdminProduct,
} from '../../services/adminService';
import {
  getProductColorVariants,
  resolveProductColorVariantImage,
} from '../../utils/orderImageResolver';
import { SmartImage } from '../common/SmartImage';

export interface ResellerOrderingFlowProps {
  orderIntent: PendingOrderIntent | null;
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  storeSettings: StoreSettingsConfig;
  products?: ProductItem[];
  orders?: OrderRecord[];
  onClose: () => void;
  onRequireLogin: (intent: PendingOrderIntent) => void;
  onOrderCreated: (order: OrderRecord) => void;
  onNavigate: (path: KnownRoutePath) => void;
  onVerificationRefreshed?: (verified: boolean, profile: UserDeliveryProfile | null) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
  initialStep?: OrderFlowStep;
}

export type OrderFlowStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const ResellerOrderingFlow: React.FC<ResellerOrderingFlowProps> = ({
  orderIntent,
  authSession,
  userProfile,
  storeSettings,
  products = [],
  orders = [],
  onClose,
  onRequireLogin,
  onOrderCreated,
  onNavigate,
  onShowToast,
  initialStep,
}) => {
  const initialProduct = orderIntent?.product || null;

  // Determine starting step: if opened with a product, start at Step 1; if opened from Cart checkout without a product, start at Step 2
  const [currentStep, setCurrentStep] = useState<OrderFlowStep>(() => {
    if (initialStep) return initialStep;
    if (!initialProduct && getCartItems().length > 0) return 2;
    return 1;
  });

  // Shared Multi-Product Cart State
  const [cartItems, setCartItems] = useState<OrderCartItem[]>(() => getCartItems());

  useEffect(() => {
    const unsub = subscribeToCart((items) => {
      setCartItems(items);
    });
    return unsub;
  }, []);

  // Step 1: Active product selection state (Multi-Color & Independent Per-Color Quantities)
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(initialProduct);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [activeImageUrl, setActiveImageUrl] = useState<string>('');
  const [selectedColor, setSelectedColor] = useState('Default');
  const [selectedSize, setSelectedSize] = useState('Standard');
  const [quantity, setQuantity] = useState(1);
  const [colorQuantities, setColorQuantities] = useState<Record<string, number>>({});
  const [hasCustomizedMultiColor, setHasCustomizedMultiColor] = useState(false);
  const [sellingPricePerUnitBdt, setSellingPricePerUnitBdt] = useState<number>(0);

  // Step 3: Terms & conditions acceptance
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Step 4: Courier-Based Customer Order History Check (MUST START BLANK & REQUIRE VERIFICATION)
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [isCheckingReport, setIsCheckingReport] = useState(false);
  const [courierReport, setCourierReport] = useState<CourierCustomerHistoryReport | null>(null);
  const [verifiedReportPhone, setVerifiedReportPhone] = useState<string | null>(null);
  const [reportCheckError, setReportCheckError] = useState<string | null>(null);

  // Step 5: Customer Delivery Information (CRITICAL RULE: NEVER PREFILL RESELLER PROFILE)
  const [orderType, setOrderType] = useState<ResellerOrderType>('customer_resale');
  const [customerFullName, setCustomerFullName] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [thana, setThana] = useState('');
  const [villageArea, setVillageArea] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [customerDeliveryChargeCollected, setCustomerDeliveryChargeCollected] = useState<
    boolean | null
  >(null);
  const [orderNotes, setOrderNotes] = useState('');

  // Reseller qualification status (First 3 delivered orders require advance delivery fee; never free afterwards)
  const [eligibility, setEligibility] = useState<FreeDeliveryEligibilityStatus>({
    qualifyingDeliveredCount: 0,
    requiredOrdersCount: 3,
    isEligibleForFreeDelivery: false,
    isAdvancePaymentOptional: false,
    advanceDeliveryRequired: true,
    remainingOrdersNeeded: 3,
    policyEnabled: true,
  });

  // Payment Gateways & Advance Delivery Charge Payment State
  const [paymentGateways, setPaymentGateways] = useState<PaymentGatewayConfig[]>(DEFAULT_PAYMENT_GATEWAYS);
  const [paymentType, setPaymentType] = useState<OrderPaymentType>('delivery_advance_only');
  const [showDeliveryPaymentPopup, setShowDeliveryPaymentPopup] = useState(false);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('bkash');
  const [deliveryTransactionId, setDeliveryTransactionId] = useState('');
  const [paymentConfirmedCheckbox, setPaymentConfirmedCheckbox] = useState(false);
  const [paymentPopupError, setPaymentPopupError] = useState<string | null>(null);
  const [copiedMerchantNumber, setCopiedMerchantNumber] = useState(false);

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState(false);
  const [isGeneratingShareCard, setIsGeneratingShareCard] = useState(false);
  const [showDiscardCartConfirm, setShowDiscardCartConfirm] = useState(false);
  const isMountedRef = useRef(true);
  const submissionAbortRef = useRef(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const showDeliveryPaymentPopupRef = useRef(showDeliveryPaymentPopup);
  useEffect(() => {
    showDeliveryPaymentPopupRef.current = showDeliveryPaymentPopup;
  }, [showDeliveryPaymentPopup]);

  // PART 1: Centralized modal lifecycle — lock body scroll on mount, always restore normal
  // scrolling on unmount or close, and support Escape key + Android back button (popstate)
  // without losing cart items or leaving stale overflow locks.
  useEffect(() => {
    isMountedRef.current = true;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (showDeliveryPaymentPopupRef.current) {
          setShowDeliveryPaymentPopup(false);
        } else {
          submissionAbortRef.current = true;
          setIsSubmitting(false);
          document.body.style.overflow = '';
          onCloseRef.current();
        }
      }
    };

    const modalStateKey = 'alfatihaOrderModalOpen';
    try {
      if (!window.history.state || !window.history.state[modalStateKey]) {
        window.history.pushState(
          { ...(window.history.state || {}), [modalStateKey]: true },
          ''
        );
      }
    } catch {
      // Ignore history state errors in restricted iframes
    }

    const handlePopState = () => {
      if (showDeliveryPaymentPopupRef.current) {
        setShowDeliveryPaymentPopup(false);
        return;
      }
      submissionAbortRef.current = true;
      setIsSubmitting(false);
      document.body.style.overflow = '';
      onCloseRef.current();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);

    return () => {
      isMountedRef.current = false;
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleImmediateClose = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    submissionAbortRef.current = true;
    setIsSubmitting(false);
    setShowDeliveryPaymentPopup(false);
    setShowDiscardCartConfirm(false);
    document.body.style.overflow = '';
    onCloseRef.current();
  };

  // Color variants for the active product in Step 1 (grouped by parentProductId/productGroupId or within-document variants)
  const colorVariants = useMemo(() => {
    return getProductColorVariants(selectedProduct, products);
  }, [selectedProduct, products]);

  const activeVariantInfo = useMemo(() => {
    return (
      colorVariants.find(
        (v) => v.color.toLowerCase() === selectedColor.toLowerCase()
      ) || colorVariants[0]
    );
  }, [colorVariants, selectedColor]);

  const selectedColorEntries = useMemo(() => {
    const entries = colorVariants
      .map((v) => {
        const matchedKey = Object.keys(colorQuantities).find(
          (k) => k.trim().toLowerCase() === v.color.trim().toLowerCase()
        );
        const rawQty = matchedKey ? colorQuantities[matchedKey] : colorQuantities[v.color];
        return {
          ...v,
          qty: Math.max(0, Math.round(Number(rawQty) || 0)),
        };
      })
      .filter((v) => v.qty > 0);

    // Also include any custom positive color keys not in colorVariants
    for (const [k, val] of Object.entries(colorQuantities)) {
      const q = Math.max(0, Math.round(Number(val) || 0));
      if (
        q > 0 &&
        !entries.some((e) => e.color.trim().toLowerCase() === k.trim().toLowerCase())
      ) {
        entries.push({
          variantId: `${selectedProduct?.id || 'product'}__color_custom_${k}`,
          parentProductId:
            selectedProduct?.parentProductId ||
            selectedProduct?.productGroupId ||
            selectedProduct?.id ||
            'product',
          variantProductId: selectedProduct?.id || 'product',
          productName: selectedProduct?.name || '',
          productSku: selectedProduct?.sku || '',
          sku: selectedProduct?.sku || '',
          color: k,
          imageUrl:
            resolveProductColorVariantImage(selectedProduct, k, products) ||
            selectedProduct?.mainImage ||
            selectedProduct?.imageUrl ||
            '',
          galleryImages: [],
          index: entries.length,
          qty: q,
        });
      }
    }

    return entries;
  }, [colorVariants, colorQuantities, selectedProduct, products]);

  const totalSelectedPieces = useMemo(() => {
    return selectedColorEntries.reduce((acc, v) => acc + v.qty, 0);
  }, [selectedColorEntries]);

  // Keep `quantity` synced with totalSelectedPieces for Step 1 calculations
  useEffect(() => {
    if (totalSelectedPieces > 0) {
      setQuantity(totalSelectedPieces);
    }
  }, [totalSelectedPieces]);

  // Initialize product details when orderIntent changes
  useEffect(() => {
    if (initialProduct) {
      setSelectedProduct(initialProduct);
      setActiveImageIdx(0);

      const variants = getProductColorVariants(initialProduct, products);
      const firstVariant = variants[0];
      const requestedColor = orderIntent?.selectedColor;
      const matchedRequested = requestedColor
        ? variants.find((v) => v.color.trim().toLowerCase() === requestedColor.trim().toLowerCase())
        : undefined;
      const nextColor =
        matchedRequested?.color || firstVariant?.color || requestedColor || 'Default';
      setSelectedColor(nextColor);

      const matchedVariant =
        variants.find((v) => v.color.trim().toLowerCase() === nextColor.trim().toLowerCase()) ||
        firstVariant;
      setActiveImageUrl(
        orderIntent?.selectedVariantImage ||
          matchedVariant?.imageUrl ||
          initialProduct.mainImage ||
          initialProduct.imageUrl ||
          ''
      );

      const validSizes = (initialProduct.availableSizes || []).filter(Boolean);
      const hasRealSizes =
        validSizes.length > 0 &&
        !(
          validSizes.length === 1 &&
          (validSizes[0].toLowerCase() === 'default' ||
            validSizes[0].toLowerCase() === 'standard' ||
            validSizes[0].toLowerCase() === 'n/a')
        );
      const nextSize =
        orderIntent?.selectedSize || (hasRealSizes ? validSizes[0] : validSizes[0] || 'Standard');
      setSelectedSize(nextSize);

      // Build initial per-color quantity map from orderIntent or existing cart items
      const currentCart = getCartItems();
      const targetParentId =
        initialProduct.parentProductId ||
        initialProduct.productGroupId ||
        initialProduct.id;
      const variantProductIds = new Set(variants.map((v) => v.variantProductId));
      const sameGroupCartItems = currentCart.filter(
        (item) =>
          item.productId === initialProduct.id ||
          item.parentProductId === targetParentId ||
          variantProductIds.has(item.productId)
      );
      const existingProductItemsInCart =
        sameGroupCartItems.filter(
          (item) => item.selectedSize.trim().toLowerCase() === nextSize.trim().toLowerCase()
        ).length > 0
          ? sameGroupCartItems.filter(
              (item) => item.selectedSize.trim().toLowerCase() === nextSize.trim().toLowerCase()
            )
          : sameGroupCartItems;

      const initialQtyMap: Record<string, number> = {};
      if (
        orderIntent?.colorQuantities &&
        Object.keys(orderIntent.colorQuantities).length > 0
      ) {
        variants.forEach((v) => {
          const matchedKey = Object.keys(orderIntent.colorQuantities || {}).find(
            (k) => k.trim().toLowerCase() === v.color.trim().toLowerCase()
          );
          const rawVal = matchedKey
            ? orderIntent.colorQuantities?.[matchedKey]
            : orderIntent.colorQuantities?.[v.color];
          const q = Math.max(0, Math.round(Number(rawVal) || 0));
          initialQtyMap[v.color] = q;
        });
        const nonZeroCount = Object.values(initialQtyMap).filter((q) => q > 0).length;
        const totalFromIntent = Object.values(initialQtyMap).reduce((a, b) => a + b, 0);
        setHasCustomizedMultiColor(nonZeroCount > 1 || totalFromIntent > 1);
      } else if (existingProductItemsInCart.length > 0) {
        variants.forEach((v) => {
          const found = existingProductItemsInCart.find(
            (item) => item.selectedColor.trim().toLowerCase() === v.color.trim().toLowerCase()
          );
          initialQtyMap[v.color] = found ? found.quantity : 0;
        });
        setHasCustomizedMultiColor(
          existingProductItemsInCart.length > 1 ||
            (existingProductItemsInCart[0]?.quantity || 0) > 1
        );
      } else {
        variants.forEach((v, idx) => {
          if (v.color.trim().toLowerCase() === nextColor.trim().toLowerCase()) {
            initialQtyMap[v.color] = Math.max(1, orderIntent?.quantity || 1);
          } else if (idx === 0 && !orderIntent?.selectedColor) {
            initialQtyMap[v.color] = Math.max(1, orderIntent?.quantity || 1);
          } else {
            initialQtyMap[v.color] = 0;
          }
        });
        setHasCustomizedMultiColor(false);
      }

      // Guarantee that opening a product in Step 1 ALWAYS has at least 1 piece selected on a valid color variant
      const sumQty = Object.values(initialQtyMap).reduce(
        (acc, q) => acc + Math.max(0, q),
        0
      );
      if (sumQty <= 0) {
        const fallbackColorKey =
          matchedVariant?.color || firstVariant?.color || nextColor || 'Default';
        initialQtyMap[fallbackColorKey] = Math.max(1, orderIntent?.quantity || 1);
      }

      setColorQuantities(initialQtyMap);

      const totalInitQty = Object.values(initialQtyMap).reduce(
        (acc, q) => acc + Math.max(0, q),
        0
      );
      setQuantity(Math.max(1, totalInitQty || orderIntent?.quantity || 1));

      const existingInCart = existingProductItemsInCart[0];
      setSellingPricePerUnitBdt(
        existingInCart?.sellingPricePerUnitBdt ||
          initialProduct.suggestedCustomerPriceBdt ||
          initialProduct.resellerBasePriceBdt
      );
      if (!initialStep) {
        setCurrentStep(1);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProduct, orderIntent, initialStep]);

  // Load reseller's free delivery qualification & active payment gateways
  useEffect(() => {
    let isMounted = true;
    if (authSession.uid) {
      getResellerFreeDeliveryStatus(authSession.uid, storeSettings)
        .then((status) => {
          if (isMounted) setEligibility(status);
        })
        .catch((err) => console.warn('Failed to fetch free delivery status:', err));
    }

    getActivePaymentGateways()
      .then((list) => {
        if (isMounted && list.length > 0) {
          setPaymentGateways(list);
          setSelectedPaymentMethod(list[0].type || 'bkash');
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [authSession.uid, storeSettings]);

  // Dependent Thana list when District changes
  const availableThanas = useMemo(() => {
    return getThanasForDistrict(district);
  }, [district]);

  useEffect(() => {
    if (availableThanas.length > 0) {
      if (!thana || !availableThanas.includes(thana)) {
        setThana(availableThanas[0]);
      }
    }
  }, [district, availableThanas, thana]);

  // Catalog products map for size/color lookups & 10 Best-Selling Products (GENUINE ONLY)
  const catalogProducts = useMemo(() => {
    return (products || []).filter(isGenuineAdminProduct);
  }, [products]);

  const productByIdMap = useMemo(() => {
    const map = new Map<string, ProductItem>();
    catalogProducts.forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    if (selectedProduct?.id && isGenuineAdminProduct(selectedProduct)) {
      map.set(selectedProduct.id, selectedProduct);
    }
    return map;
  }, [catalogProducts, selectedProduct]);

  // PART 1: Top 10 Best-Selling Products based on actual sales data (only genuinely available in-stock products)
  const topBestSellingProducts = useMemo(() => {
    const availableOnly = catalogProducts.filter(
      (p) =>
        (!p.publicationStatus || p.publicationStatus === 'published') &&
        p.stockStatus !== 'out_of_stock' &&
        (typeof p.stockQuantity !== 'number' || p.stockQuantity > 0)
    );
    return calculateRealBestSellingProducts(availableOnly, orders, 10);
  }, [catalogProducts, orders]);

  // Real-time calculations for active product in Step 1 across all selected color quantities
  const step1Calculations = useMemo(() => {
    if (!selectedProduct) return null;
    const basePrice = selectedProduct.resellerBasePriceBdt;
    const sellingPrice = Math.max(
      basePrice,
      Number.isFinite(sellingPricePerUnitBdt) ? sellingPricePerUnitBdt : basePrice
    );
    const effectiveQty = Math.max(1, totalSelectedPieces || quantity || 1);
    const profitPerUnit = sellingPrice - basePrice;
    const totalSellingAmount = sellingPrice * effectiveQty;
    const totalProfit = profitPerUnit * effectiveQty;

    return {
      basePrice,
      sellingPrice,
      effectiveQty,
      profitPerUnit,
      totalSellingAmount,
      totalProfit,
      isPriceValid: sellingPrice >= basePrice,
    };
  }, [selectedProduct, sellingPricePerUnitBdt, totalSelectedPieces, quantity]);

  // Total cart calculations across all added items
  const cartSummary = useMemo(() => {
    let totalItemsCount = 0;
    let totalQuantity = 0;
    let rawSellingSubtotal = 0;
    let totalBaseCost = 0;
    let unavailableItemsCount = 0;

    cartItems.forEach((item) => {
      const catalogMatch =
        productByIdMap.get(item.productId) ||
        (item.variantProductId ? productByIdMap.get(item.variantProductId) : undefined) ||
        (item.parentProductId ? productByIdMap.get(item.parentProductId) : undefined);

      const isItemUnavailable = Boolean(
        item.isOutOfStock ||
          (catalogMatch &&
            (!isGenuineAdminProduct(catalogMatch) ||
              catalogMatch.stockStatus === 'out_of_stock' ||
              (typeof catalogMatch.stockQuantity === 'number' &&
                catalogMatch.stockQuantity < item.quantity)))
      );
      if (isItemUnavailable) {
        unavailableItemsCount++;
      }

      totalItemsCount++;
      totalQuantity += item.quantity;
      rawSellingSubtotal += item.sellingPricePerUnitBdt * item.quantity;
      totalBaseCost += item.basePricePerUnitBdt * item.quantity;
    });

    const totalSellingSubtotal = Math.max(totalBaseCost, rawSellingSubtotal);
    const totalProfit = Math.max(0, totalSellingSubtotal - totalBaseCost);
    const isScenarioAAdminPrice = totalSellingSubtotal <= totalBaseCost;

    const deliveryZone = getZoneForDistrict(district);
    const standardFee =
      deliveryZone === 'inside_dhaka'
        ? storeSettings.insideDhakaDeliveryFeeBdt || 80
        : storeSettings.outsideDhakaDeliveryFeeBdt || 130;

    const normalizedStandardFee =
      deliveryZone === 'inside_dhaka'
        ? standardFee === 60 || standardFee === 70 || standardFee <= 0
          ? 80
          : standardFee
        : standardFee === 120 || standardFee <= 0
          ? 130
          : standardFee;

    // Rule 1 & 7: Delivery charge must NEVER become free (always ৳80 Inside Dhaka / ৳130 Outside Dhaka)
    const isFreeDelivery = false;
    const isCodUnlockedAfterThreeOrders = Boolean(
      eligibility.isAdvancePaymentOptional || eligibility.qualifyingDeliveredCount >= 3
    );
    // Scenario A (Selling Price === Admin Price): Advance delivery charge payment is MANDATORY at checkout.
    // Scenario B (Selling Price > Admin Price): Advance delivery charge payment is NOT required at checkout.
    const isAdvanceOptional = !isScenarioAAdminPrice;
    const deliveryCharge = normalizedStandardFee;
    const waivedCharge = 0;

    const customerPayableTotal = isScenarioAAdminPrice
      ? totalBaseCost + deliveryCharge
      : customerDeliveryChargeCollected === true
        ? totalSellingSubtotal
        : totalSellingSubtotal + deliveryCharge;

    return {
      totalItemsCount,
      totalQuantity,
      totalSellingSubtotal,
      totalBaseCost,
      totalProfit,
      deliveryZone,
      standardFee: normalizedStandardFee,
      deliveryCharge,
      waivedCharge,
      customerPayableTotal,
      isFreeDelivery,
      isAdvanceOptional,
      isCodUnlockedAfterThreeOrders,
      isScenarioAAdminPrice,
      isPersonalUse: false,
      unavailableItemsCount,
    };
  }, [
    cartItems,
    district,
    storeSettings,
    eligibility,
    customerDeliveryChargeCollected,
    productByIdMap,
  ]);

  // Dynamic recalculation of 50% Partial vs 100% Full Payment whenever selling price or delivery charge changes
  const paymentBreakdown = useMemo(() => {
    return calculateOrderPaymentBreakdown({
      sellingPriceSubtotal: cartSummary.totalSellingSubtotal,
      deliveryCharge: cartSummary.deliveryCharge,
      paymentType,
    });
  }, [cartSummary.totalSellingSubtotal, cartSummary.deliveryCharge, paymentType]);

  // Handle selecting a color thumbnail in Step 1: immediately shows that exact color's image in the large frame
  // and if the user hasn't customized multi-color quantities yet, switches the active 1-piece selection to this variant
  const handleSelectColorVariantInStep1 = (variant: {
    variantId: string;
    color: string;
    imageUrl: string;
  }) => {
    setSelectedColor(variant.color);
    setActiveImageIdx(0);
    if (variant.imageUrl) {
      setActiveImageUrl(variant.imageUrl);
    }
    setColorQuantities((prev) => {
      const currentTotal = Object.values(prev).reduce(
        (acc, q) => acc + Math.max(0, Math.round(Number(q) || 0)),
        0
      );
      const activeCount = Object.values(prev).filter(
        (q) => Math.round(Number(q) || 0) > 0
      ).length;
      if (!hasCustomizedMultiColor && activeCount <= 1 && currentTotal <= 1) {
        const next: Record<string, number> = {};
        colorVariants.forEach((v) => {
          next[v.color] =
            v.color.toLowerCase() === variant.color.toLowerCase() ? 1 : 0;
        });
        return next;
      }
      if (currentTotal === 0) {
        return {
          ...prev,
          [variant.color]: 1,
        };
      }
      return prev;
    });
  };

  // Independent per-color quantity control in Step 1
  const handleAdjustColorQuantityInStep1 = (
    color: string,
    delta: number,
    imageUrl?: string
  ) => {
    const maxPerColor = Math.max(1, selectedProduct?.stockQuantity || 99);
    setHasCustomizedMultiColor(true);
    setColorQuantities((prev) => {
      const current = Math.max(0, Math.round(Number(prev[color]) || 0));
      const next = Math.max(0, Math.min(maxPerColor, current + delta));
      return {
        ...prev,
        [color]: next,
      };
    });
    setSelectedColor(color);
    if (imageUrl) {
      setActiveImageUrl(imageUrl);
    }
    if (submissionError) {
      setSubmissionError(null);
    }
  };

  // Remove a selected color before checkout in Step 1
  const handleRemoveSelectedColorInStep1 = (color: string) => {
    setHasCustomizedMultiColor(true);
    setColorQuantities((prev) => ({
      ...prev,
      [color]: 0,
    }));
  };

  // Synchronize all selected colors (qty > 0) of the active Step 1 product to the shared multi-product cart
  const syncActiveStep1ProductToCart = (ensureAtLeastOne = false): OrderCartItem[] => {
    if (!selectedProduct || selectedProduct.stockStatus === 'out_of_stock') {
      return getCartItems();
    }
    const basePrice = selectedProduct.resellerBasePriceBdt;
    const sellingPrice = Math.max(basePrice, sellingPricePerUnitBdt || basePrice);
    const cleanSize = selectedSize || selectedProduct.availableSizes?.[0] || 'Standard';

    let effectiveColorQuantities: Record<string, number> = { ...colorQuantities };
    const positiveSum = Object.values(effectiveColorQuantities).reduce(
      (acc, q) => acc + Math.max(0, Math.round(Number(q) || 0)),
      0
    );

    if (positiveSum <= 0) {
      if (!ensureAtLeastOne && getCartItems().length > 0) {
        return getCartItems();
      }
      const fallbackColor =
        selectedColor || colorVariants[0]?.color || selectedProduct.availableColors?.[0] || 'Default';
      const fallbackQty = Math.max(1, quantity || 1);
      effectiveColorQuantities = {
        ...effectiveColorQuantities,
        [fallbackColor]: fallbackQty,
      };
      setColorQuantities(effectiveColorQuantities);
    }

    const updated = syncProductColorQuantitiesToCart({
      product: selectedProduct,
      selectedSize: cleanSize,
      sellingPricePerUnitBdt: sellingPrice,
      colorQuantities: effectiveColorQuantities,
      catalogProducts: products,
    });
    setCartItems(updated);
    return updated;
  };

  // PART 1: Left Button "আরও প্রোডাক্ট যোগ করুন"
  // Preserves current product's selected color variants + all previous cart items, closes popup, and navigates to Home ('/')
  const handleAddMoreProductsAndNavigateHome = () => {
    if (selectedProduct) {
      syncActiveStep1ProductToCart(true);
    }

    onShowToast?.(
      'success',
      'নির্বাচিত রঙ ও পরিমাণ অর্ডার কার্টে সংরক্ষিত হয়েছে! হোম পেজ থেকে আরও প্রোডাক্ট যোগ করুন।'
    );
    handleImmediateClose();
    onNavigate('/');
  };

  // PART 2: Right Button "পরবর্তী ধাপে যান" from Step 1
  // Ensures active product's selected colors are saved to cart, validates at least 1 item in cart, and opens Step 2
  const handleProceedToNextStepFromStep1 = () => {
    if (!authSession.isAuthenticated && selectedProduct) {
      const updated = syncActiveStep1ProductToCart(true);
      const primaryColorEntry = selectedColorEntries[0];
      const fallbackColor =
        primaryColorEntry?.color ||
        selectedColor ||
        colorVariants[0]?.color ||
        selectedProduct.availableColors?.[0] ||
        'Default';
      onRequireLogin({
        product: selectedProduct,
        selectedColor: fallbackColor,
        selectedSize: selectedSize || selectedProduct.availableSizes?.[0] || 'Standard',
        selectedVariantImage:
          primaryColorEntry?.imageUrl ||
          activeImageUrl ||
          selectedProduct.mainImage ||
          selectedProduct.imageUrl ||
          '',
        quantity: Math.max(1, totalSelectedPieces || quantity || 1),
        colorQuantities:
          totalSelectedPieces > 0
            ? colorQuantities
            : { [fallbackColor]: Math.max(1, quantity || 1) },
        variantItems: updated,
      });
      return;
    }

    let updated = getCartItems();
    if (selectedProduct && selectedProduct.stockStatus !== 'out_of_stock') {
      updated = syncActiveStep1ProductToCart(true);
    }

    // Ultimate fallback if cart is still empty while a valid product is selected in Step 1
    if (updated.length === 0 && selectedProduct && selectedProduct.stockStatus !== 'out_of_stock') {
      const fallbackVariant = colorVariants[0];
      const fallbackColor =
        selectedColor ||
        fallbackVariant?.color ||
        selectedProduct.availableColors?.[0] ||
        'Default';
      const fallbackSize = selectedSize || selectedProduct.availableSizes?.[0] || 'Standard';
      const basePrice = selectedProduct.resellerBasePriceBdt;
      const sellingPrice = Math.max(basePrice, sellingPricePerUnitBdt || basePrice);
      const fallbackQty = Math.max(1, totalSelectedPieces || quantity || 1);
      const fallbackImage =
        activeImageUrl ||
        fallbackVariant?.imageUrl ||
        selectedProduct.mainImage ||
        selectedProduct.imageUrl ||
        '';
      const targetProdId = fallbackVariant?.variantProductId || selectedProduct.id;

      updated = upsertCartItem({
        productId: targetProdId,
        parentProductId:
          fallbackVariant?.parentProductId ||
          selectedProduct.parentProductId ||
          selectedProduct.productGroupId ||
          selectedProduct.id,
        variantProductId: targetProdId,
        variantId:
          fallbackVariant?.variantId || `${targetProdId}__${fallbackSize}__${fallbackColor}`,
        productName: selectedProduct.name,
        productSku: fallbackVariant?.productSku || selectedProduct.sku || 'AF-SKU',
        productSKU: fallbackVariant?.productSku || selectedProduct.sku || 'AF-SKU',
        mainImage: fallbackImage,
        productImageUrl: fallbackImage,
        colorImage: fallbackImage,
        selectedColor: fallbackColor,
        selectedSize: fallbackSize,
        selectedVariant: `Size: ${fallbackSize} | Color: ${fallbackColor}`,
        quantity: fallbackQty,
        unitPrice: sellingPrice,
        unitAdminPriceBdt: basePrice,
        resellerPrice: basePrice,
        sellingPrice,
        basePricePerUnitBdt: basePrice,
        sellingPricePerUnitBdt: sellingPrice,
        itemTotalBdt: fallbackQty * sellingPrice,
        lineTotalBdt: fallbackQty * sellingPrice,
        itemGrossMarginBdt: fallbackQty * (sellingPrice - basePrice),
        productCategorySnapshot: selectedProduct.category,
      });
      setCartItems(updated);
    }

    if (updated.length === 0) {
      setSubmissionError('অর্ডার করতে অন্তত ১টি প্রোডাক্ট ও রঙ নির্বাচন করুন।');
      return;
    }

    setSubmissionError(null);
    setCurrentStep(2);
  };

  // Add active product's selected colors to cart and stay in popup so reseller sees all items together
  const handleAddCurrentProductToCartInline = () => {
    if (!selectedProduct) {
      return;
    }
    const updated = syncActiveStep1ProductToCart(true);
    const activeCount = Math.max(1, selectedColorEntries.length);
    const activePieces = Math.max(1, totalSelectedPieces || quantity || 1);
    onShowToast?.(
      'success',
      `"${selectedProduct.name}" (${activeCount}টি রঙ, মোট ${activePieces} পিস) অর্ডার লিস্টে যুক্ত হয়েছে! (মোট আইটেম: ${updated.length})`
    );
  };

  // Select/Add a product from the 10 Best-Selling Products section without removing previous selections
  const handleQuickAddRecommendedProduct = (product: ProductItem) => {
    if (product.stockStatus === 'out_of_stock') return;

    const prodVariants = getProductColorVariants(product, products);
    const defaultVariant = prodVariants[0];
    const defaultColor = defaultVariant?.color || 'Default';
    const validSizes = (product.availableSizes || []).filter(Boolean);
    const defaultSize = validSizes.length > 0 ? validSizes[0] : 'Standard';
    const basePrice = product.resellerBasePriceBdt;
    const sellingPrice = Math.max(
      basePrice,
      product.suggestedCustomerPriceBdt || basePrice
    );
    const exactImage =
      defaultVariant?.imageUrl ||
      resolveProductColorVariantImage(product, defaultColor, products) ||
      product.mainImage ||
      product.imageUrl ||
      product.additionalImages?.[0] ||
      '';

    const newItem: OrderCartItem = {
      productId: defaultVariant?.variantProductId || product.id,
      parentProductId:
        defaultVariant?.parentProductId ||
        product.parentProductId ||
        product.productGroupId ||
        product.id,
      variantProductId: defaultVariant?.variantProductId || product.id,
      variantId:
        defaultVariant?.variantId || `${product.id}:${defaultColor}:${defaultSize}`,
      productName: product.name,
      productSku: defaultVariant?.sku || product.sku,
      productSKU: defaultVariant?.sku || product.sku,
      mainImage: exactImage,
      productImageUrl: exactImage,
      colorImage: exactImage,
      selectedColor: defaultColor,
      selectedSize: defaultSize,
      selectedVariant: `Size: ${defaultSize} | Color: ${defaultColor}`,
      quantity: 1,
      unitPrice: sellingPrice,
      unitAdminPriceBdt: basePrice,
      resellerPrice: basePrice,
      sellingPrice,
      basePricePerUnitBdt: basePrice,
      sellingPricePerUnitBdt: sellingPrice,
      itemTotalBdt: sellingPrice,
      lineTotalBdt: sellingPrice,
      itemGrossMarginBdt: sellingPrice - basePrice,
      productCategorySnapshot: product.category,
      ...(orderIntent?.sourceProject ? { sourceProject: orderIntent.sourceProject } : {}),
    };

    const updated = addToCart(newItem);
    setCartItems(updated);
    onShowToast?.(
      'success',
      `"${product.name}" (${defaultColor}) কার্টে যোগ হয়েছে! মোট পণ্য: ${updated.length}টি।`
    );
  };

  // Modify item quantity in cart
  const handleUpdateItemQuantity = (index: number, newQty: number) => {
    if (newQty < 1) return;
    const updated = updateCartItemQuantity(index, newQty);
    setCartItems(updated);
  };

  // Modify item selling price in cart
  const handleUpdateItemSellingPrice = (index: number, newPrice: number) => {
    const item = cartItems[index];
    if (!item) return;
    const validPrice = Math.max(item.basePricePerUnitBdt, newPrice);
    const catalogMatch =
      productByIdMap.get(item.productId) ||
      (item.parentProductId ? productByIdMap.get(item.parentProductId) : undefined);
    const updated = updateCartItemVariant(
      index,
      {
        sellingPricePerUnitBdt: validPrice,
      },
      catalogMatch,
      products
    );
    setCartItems(updated);
  };

  // Modify item size or color in cart (updates color variant image automatically)
  const handleUpdateItemSizeOrColor = (
    index: number,
    updates: { selectedSize?: string; selectedColor?: string }
  ) => {
    const item = cartItems[index];
    const catalogMatch = item
      ? productByIdMap.get(item.productId) ||
        (item.parentProductId ? productByIdMap.get(item.parentProductId) : undefined)
      : undefined;
    const updated = updateCartItemVariant(index, updates, catalogMatch, products);
    setCartItems(updated);
  };

  // Remove item from cart
  const handleRemoveCartItem = (index: number) => {
    const updated = removeFromCart(index);
    setCartItems(updated);
    if (updated.length === 0 && selectedProduct) {
      setCurrentStep(1);
    }
  };

  // PART 4: Handle checking customer mobile report using actual saved order records + courier history
  const handleCheckCourierReport = async () => {
    const normalized = normalizeBdPhoneNumber(customerPhoneInput);
    if (!isValidBdPhoneNumber(normalized)) {
      setReportCheckError(
        'অনুগ্রহ করে সঠিক ১১ সংখ্যার কাস্টমার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।'
      );
      setVerifiedReportPhone(null);
      return;
    }

    setSubmissionError(null);
    setReportCheckError(null);
    setIsCheckingReport(true);
    try {
      const [courierRep, savedCustomerRep] = await Promise.all([
        checkCourierCustomerHistory(normalized),
        checkCustomerReport(normalized, authSession.uid || undefined),
      ]);

      const mergedDelivered = Math.max(
        courierRep.totalDelivered || 0,
        savedCustomerRep.deliveredCount || 0
      );
      const mergedReturned = Math.max(
        courierRep.totalReturned || 0,
        savedCustomerRep.returnedCount || 0
      );
      const mergedCancelled = Math.max(
        courierRep.totalCancelled || 0,
        savedCustomerRep.cancelledCount || 0
      );
      const mergedTotalParcels = Math.max(
        courierRep.totalParcels || 0,
        savedCustomerRep.totalOrdersCount || 0,
        mergedDelivered + mergedReturned + mergedCancelled
      );
      const successDenominator = mergedDelivered + mergedReturned;
      const mergedSuccessRate =
        successDenominator > 0
          ? Math.round((mergedDelivered / successDenominator) * 100)
          : 100;

      const mergedReport: CourierCustomerHistoryReport = {
        ...courierRep,
        phone: normalized,
        totalParcels: mergedTotalParcels,
        totalDelivered: mergedDelivered,
        totalReturned: mergedReturned,
        totalCancelled: mergedCancelled,
        deliverySuccessRate: mergedSuccessRate,
        riskLevel:
          mergedReturned >= 2 && mergedReturned > mergedDelivered
            ? 'High'
            : mergedReturned >= 1
              ? 'Medium'
              : courierRep.riskLevel || savedCustomerRep.riskLevel || 'Low',
        warningMessageBn:
          mergedReturned > 0
            ? courierRep.warningMessageBn ||
              `সতর্কতা: এই কাস্টমারের পূর্বে ${mergedReturned}টি অর্ডার রিটার্ন হয়েছে। ফোনে নিশ্চিত হয়ে অর্ডার করুন।`
            : undefined,
      };

      setCourierReport(mergedReport);
      setVerifiedReportPhone(normalized);
    } catch (err) {
      setCourierReport(null);
      setVerifiedReportPhone(null);
      setReportCheckError(
        err instanceof Error
          ? err.message
          : 'কাস্টমার রিপোর্ট যাচাই করতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
      );
    } finally {
      setIsCheckingReport(false);
    }
  };

  // Proceed from Step 5 (Delivery Details) -> Either open Mandatory Payment Popup or go to Step 6
  const handleProceedFromDeliveryForm = () => {
    if (!customerFullName.trim()) {
      setSubmissionError('অনুগ্রহ করে কাস্টমারের পূর্ণ নাম লিখুন।');
      return;
    }
    const normalizedPhone = normalizeBdPhoneNumber(customerPhoneInput);
    if (!isValidBdPhoneNumber(normalizedPhone)) {
      setSubmissionError('অনুগ্রহ করে সঠিক ১১ সংখ্যার কাস্টমার মোবাইল নম্বর লিখুন।');
      return;
    }
    if (!district.trim() || !thana.trim()) {
      setSubmissionError('অনুগ্রহ করে জেলা এবং থানা/উপজেলা নির্বাচন করুন।');
      return;
    }
    if (!deliveryAddress.trim() || deliveryAddress.trim().length < 4) {
      setSubmissionError('অনুগ্রহ করে কাস্টমারের বিস্তারিত ডেলিভারি ঠিকানা লিখুন।');
      return;
    }

    if (typeof customerDeliveryChargeCollected !== 'boolean') {
      setSubmissionError(
        'অনুগ্রহ করে "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" প্রশ্নের উত্তর (হ্যাঁ — নিয়েছি অথবা না — নেইনি) নির্বাচন করুন।'
      );
      return;
    }

    setSubmissionError(null);
    // Scenario A (Selling Price === Admin Price): Must pay full applicable delivery charge before placing the order
    if (
      cartSummary.isScenarioAAdminPrice &&
      (!deliveryTransactionId.trim() || !paymentConfirmedCheckbox)
    ) {
      setPaymentType('delivery_advance_only');
      setShowDeliveryPaymentPopup(true);
      return;
    }
    setCurrentStep(6);
  };

  // Handle submitting the delivery charge payment popup
  const handleConfirmDeliveryChargePopup = () => {
    if (!selectedPaymentMethod) {
      setPaymentPopupError('অনুগ্রহ করে বিকাশ অথবা নগদ পেমেন্ট মাধ্যম নির্বাচন করুন।');
      return;
    }
    const cleanTrx = deliveryTransactionId.trim().toUpperCase();
    if (!cleanTrx || cleanTrx.length < 4) {
      setPaymentPopupError('অনুগ্রহ করে সঠিক Transaction ID (TrxID) লিখুন।');
      return;
    }
    if (!paymentConfirmedCheckbox) {
      setPaymentPopupError('অনুগ্রহ করে পেমেন্ট নিশ্চিতকরণ চেকবক্সে টিক দিন।');
      return;
    }

    setPaymentPopupError(null);
    setShowDeliveryPaymentPopup(false);
    setCurrentStep(6);
  };

  // Submit final order
  const handleConfirmOrder = async () => {
    if (isSubmitting) return;
    setSubmissionError(null);
    submissionAbortRef.current = false;

    if (!authSession.isAuthenticated || !authSession.uid) {
      const fallbackProd =
        selectedProduct ||
        (cartItems[0] ? productByIdMap.get(cartItems[0].productId) || null : null);
      if (fallbackProd) {
        onRequireLogin({
          product: fallbackProd,
          selectedColor: cartItems[0]?.selectedColor || selectedColor,
          selectedSize: cartItems[0]?.selectedSize || selectedSize,
          quantity: cartItems[0]?.quantity || quantity,
        });
      } else {
        handleImmediateClose();
        onNavigate('/login');
      }
      return;
    }

    if (cartItems.length === 0) {
      setSubmissionError('অর্ডার লিস্ট খালি। অনুগ্রহ করে পণ্য যুক্ত করুন।');
      return;
    }

    if (cartSummary.unavailableItemsCount > 0) {
      setSubmissionError(
        'আপনার কার্টে থাকা ১টি বা একাধিক পণ্য বর্তমানে স্টক আউট বা অপর্যাপ্ত স্টকে রয়েছে। অনুগ্রহ করে ধাপ ২ (অর্ডার লিস্ট) থেকে স্টক আউট পণ্যটি সরান।'
      );
      setCurrentStep(2);
      return;
    }

    if (!customerFullName.trim() || customerFullName.trim().length < 2) {
      setSubmissionError('কাস্টমারের পূর্ণ নাম দিন (কমপক্ষে ২ অক্ষর)।');
      setCurrentStep(5);
      return;
    }

    const normalizedPhone = normalizeBdPhoneNumber(customerPhoneInput);
    if (!isValidBdPhoneNumber(normalizedPhone)) {
      setSubmissionError('সঠিক ১১ সংখ্যার কাস্টমার মোবাইল নম্বর দিন।');
      setCurrentStep(5);
      return;
    }

    if (!district.trim() || !thana.trim()) {
      setSubmissionError('কাস্টমারের জেলা এবং থানা/উপজেলা নির্বাচন করুন।');
      setCurrentStep(5);
      return;
    }

    if (!deliveryAddress.trim() || deliveryAddress.trim().length < 3) {
      setSubmissionError('সম্পূর্ণ ডেলিভারি ঠিকানা দিন।');
      setCurrentStep(5);
      return;
    }

    if (typeof customerDeliveryChargeCollected !== 'boolean') {
      setSubmissionError(
        'অনুগ্রহ করে "আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন?" প্রশ্নের উত্তর (হ্যাঁ — নিয়েছি অথবা না — নেইনি) নির্বাচন করুন।'
      );
      setCurrentStep(5);
      return;
    }

    const hasCheckoutTrx =
      deliveryTransactionId.trim().length >= 3 && paymentConfirmedCheckbox;

    if (cartSummary.isScenarioAAdminPrice && !hasCheckoutTrx) {
      setPaymentType('delivery_advance_only');
      setShowDeliveryPaymentPopup(true);
      setPaymentPopupError(
        `নির্ধারিত মূল্যে (৳${cartSummary.totalBaseCost}) অর্ডার সাবমিট করার পূর্বে প্রযোজ্য ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) অগ্রিম পরিশোধ করা বাধ্যতামূলক। মোট অর্ডার মূল্য: ৳${cartSummary.totalBaseCost + cartSummary.deliveryCharge}।`
      );
      return;
    }

    const effectiveItems = cartItems;

    const idempotencyKey = [
      authSession.uid,
      'customer_resale',
      normalizedPhone,
      effectiveItems
        .map(
          (i) =>
            `${i.productId}_${i.selectedSize}_${i.selectedColor}_${i.quantity}_${i.sellingPricePerUnitBdt}`
        )
        .join('-'),
      deliveryTransactionId.trim().toUpperCase() || 'PENDING_DELIVERY_CHARGE',
    ]
      .join('_')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 110);

    const resellerDisplayName =
      userProfile?.name ||
      userProfile?.displayName ||
      authSession.displayName ||
      authSession.email?.split('@')[0] ||
      'রিসেলার সদস্য';

    setIsSubmitting(true);
    try {
      const fullAddressWithArea = villageArea.trim()
        ? `${villageArea.trim()}, ${deliveryAddress.trim()}`
        : deliveryAddress.trim();

      const created = await submitUpgradedResellerOrder({
        items: effectiveItems,
        orderType: 'customer_resale',
        customerFullName: customerFullName.trim(),
        customerMobile: normalizedPhone,
        deliveryAddress: fullAddressWithArea,
        district: district.trim(),
        thana: (thana || 'Sadar').trim(),
        villageArea: villageArea.trim(),
        deliveryInstructions: deliveryInstructions.trim() || orderNotes.trim(),
        customerDeliveryChargeCollected: Boolean(customerDeliveryChargeCollected),
        deliveryChargePayer:
          customerDeliveryChargeCollected === true ? 'reseller' : 'customer',
        orderNotes: deliveryInstructions.trim() || orderNotes.trim(),
        storeSettings,
        resellerEligibility: eligibility,
        resellerName: resellerDisplayName,
        idempotencyKey,
        paymentType,
        deliveryChargePaymentStatus: hasCheckoutTrx ? 'verified' : 'none',
        deliveryChargeTransactionId: hasCheckoutTrx
          ? deliveryTransactionId.trim().toUpperCase()
          : '',
        deliveryChargePaymentMethod: hasCheckoutTrx ? selectedPaymentMethod : 'none',
        paymentVerificationStatus: hasCheckoutTrx ? 'verified' : 'none',
        sourceProject:
          orderIntent?.sourceProject ||
          cartItems.find((ci) => ci.sourceProject)?.sourceProject ||
          'all_products',
        isCustomOrder: Boolean(orderIntent?.isCustomOrder),
        customText: orderIntent?.customText,
        customDesignDataUrl: orderIntent?.customDesignDataUrl,
      });

      if (submissionAbortRef.current || !isMountedRef.current) {
        return;
      }

      clearCart();
      setCompletedOrder(created);
      onOrderCreated(created);
      setCurrentStep(7);
      if (onShowToast) {
        onShowToast('success', 'অভিনন্দন! আপনার অর্ডার সফলভাবে কনফার্ম হয়েছে।');
      }
    } catch (err) {
      if (!submissionAbortRef.current && isMountedRef.current) {
        setSubmissionError(
          err instanceof Error
            ? err.message
            : 'অর্ডার সাবমিট করতে ব্যর্থ হয়েছে। আপনার কার্টের পণ্য সুরক্ষিত আছে, অনুগ্রহ করে আবার চেষ্টা করুন।'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  // Copy order id to clipboard
  const handleCopyOrderId = (orderId: string) => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(orderId).catch(() => {});
    }
    setCopiedOrderId(true);
    setTimeout(() => setCopiedOrderId(false), 2000);
  };

  // PART 6: Generate a clean shareable order confirmation image / summary
  // Strictly excludes private payment credentials (TrxID / merchant numbers) and internal reseller profit.
  const generateShareableOrderCanvasBlob = async (
    order: OrderRecord
  ): Promise<Blob | null> => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 520;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // Background
      ctx.fillStyle = '#064E3B';
      ctx.fillRect(0, 0, 800, 520);

      // Inner White Card
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(28, 28, 744, 464, 24);
      ctx.fill();

      // Header Banner
      ctx.fillStyle = '#ECFDF5';
      ctx.beginPath();
      ctx.roundRect(48, 48, 704, 86, 16);
      ctx.fill();

      ctx.fillStyle = '#064E3B';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText('অভিনন্দন! আপনার অর্ডার সফলভাবে কনফার্ম হয়েছে।', 72, 90);

      ctx.fillStyle = '#047857';
      ctx.font = '600 16px sans-serif';
      ctx.fillText('আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — অফিশিয়াল অর্ডার কনফার্মেশন কার্ড', 72, 118);

      // Order Details
      const itemsCount = order.cartItems?.length || 1;
      const lines = [
        `অর্ডার আইডি (Order ID): ${order.orderId}`,
        `অর্ডারের তারিখ: ${new Date(order.createdAt).toLocaleDateString('bn-BD')}`,
        `প্রোডাক্ট: ${order.productNameSnapshot}`,
        `মোট প্রোডাক্ট সংখ্যা: ${itemsCount}টি আইটেম (${order.quantity} পিস)`,
        `গ্রাহকের নাম: ${order.customerFullName}`,
        `ডেলিভারি এলাকা: ${order.district} (${order.area})`,
        `সর্বমোট প্রদেয় বিল: ৳${order.customerPayableTotalBdt}`,
      ];

      ctx.fillStyle = '#1E293B';
      ctx.font = '600 19px sans-serif';
      lines.forEach((line, idx) => {
        ctx.fillText(line, 64, 185 + idx * 40);
      });

      // Footer
      ctx.fillStyle = '#64748B';
      ctx.font = '500 14px sans-serif';
      ctx.fillText('ধন্যবাদান্তে — Al Fatiha Dropshipping Platform', 64, 468);

      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/png', 0.95)
      );
    } catch {
      return null;
    }
  };

  const handleShareOrder = async (order: OrderRecord) => {
    setIsGeneratingShareCard(true);
    try {
      const itemsListText =
        order.cartItems && order.cartItems.length > 0
          ? order.cartItems
              .map(
                (it, idx) =>
                  `${idx + 1}. ${it.productName} (সাইজ: ${it.selectedSize}, রঙ: ${it.selectedColor}) × ${it.quantity} পিস`
              )
              .join('\n')
          : `১. ${order.productNameSnapshot} × ${order.quantity} পিস`;

      // Public customer-safe share text (no private payment credentials or internal reseller profit)
      const shareText = [
        `✅ অভিনন্দন! আপনার অর্ডার সফলভাবে কনফার্ম হয়েছে।`,
        `অর্ডার আইডি: ${order.orderId}`,
        `তারিখ: ${new Date(order.createdAt).toLocaleDateString('bn-BD')}`,
        `গ্রাহক: ${order.customerFullName}`,
        `ডেলিভারি ঠিকানা: ${order.deliveryAddress}, ${order.district}`,
        `মোট প্রোডাক্ট: ${order.cartItems?.length || 1}টি (${order.quantity} পিস)`,
        `প্রোডাক্ট তালিকা:\n${itemsListText}`,
        `সর্বমোট প্রদেয় বিল: ৳${order.customerPayableTotalBdt}`,
        `ধন্যবাদান্তে — আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম`,
      ].join('\n');

      const imageBlob = await generateShareableOrderCanvasBlob(order);

      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          if (
            imageBlob &&
            typeof File !== 'undefined' &&
            navigator.canShare &&
            navigator.canShare({
              files: [
                new File([imageBlob], `order-${order.orderId}.png`, {
                  type: 'image/png',
                }),
              ],
            })
          ) {
            await navigator.share({
              title: `অর্ডার কনফার্মেশন #${order.orderId}`,
              text: shareText,
              files: [
                new File([imageBlob], `order-${order.orderId}.png`, {
                  type: 'image/png',
                }),
              ],
            });
            return;
          }

          await navigator.share({
            title: `অর্ডার কনফার্মেশন #${order.orderId}`,
            text: shareText,
          });
          return;
        } catch {
          // User cancelled or file share unsupported; fallback to download + clipboard
        }
      }

      if (imageBlob) {
        const url = URL.createObjectURL(imageBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `AlFatiha-Order-${order.orderId}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 3000);
      }

      await navigator.clipboard.writeText(shareText);
      onShowToast?.(
        'success',
        'অর্ডার কনফার্মেশন কার্ড ডাউনলোড ও টেক্সট কপি করা হয়েছে!'
      );
    } catch {
      onShowToast?.('info', `অর্ডার আইডি: ${order.orderId}`);
    } finally {
      setIsGeneratingShareCard(false);
    }
  };

  // Active gateway config for selected payment method
  const activeGateway = useMemo(() => {
    return (
      paymentGateways.find(
        (g) => g.type.toLowerCase() === selectedPaymentMethod.toLowerCase()
      ) ||
      paymentGateways[0] ||
      DEFAULT_PAYMENT_GATEWAYS[0]
    );
  }, [paymentGateways, selectedPaymentMethod]);

  // Gallery images of active product
  const galleryImages = useMemo(() => {
    if (!selectedProduct) return [];
    return [
      selectedProduct.mainImage || selectedProduct.imageUrl,
      ...(selectedProduct.additionalImages || []),
    ].filter(Boolean);
  }, [selectedProduct]);

  // PART 3: MINIMALIST ORDER SUCCESS POPUP
  // Centered popup with ONLY the circular product image in the center, attractive green checkmark badge below it,
  // small close (X) icon, and Android Back button support.
  // Strictly NO text, NO written messages, NO buttons, NO order ID or product titles inside this popup.
  if (currentStep === 7 && completedOrder) {
    const mainImg =
      completedOrder.mainImageSnapshot ||
      completedOrder.cartItems?.[0]?.mainImage ||
      selectedProduct?.mainImage ||
      '';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Order Placed Successfully"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200"
        onClick={(e) => handleImmediateClose(e)}
      >
        <div
          className="relative bg-white rounded-3xl p-8 sm:p-10 shadow-2xl flex flex-col items-center justify-center border border-emerald-100 max-w-xs sm:max-w-sm w-full mx-auto animate-in zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Small Close (X) icon */}
          <button
            type="button"
            onClick={(e) => handleImmediateClose(e)}
            className="absolute top-3.5 right-3.5 p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Centered Circular Product Image + Overlapping Green Checkmark Badge */}
          <div className="relative my-4 flex flex-col items-center">
            <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-full overflow-hidden border-4 border-white shadow-xl ring-4 ring-emerald-500/30 bg-slate-100 flex items-center justify-center">
              {mainImg ? (
                <SmartImage
                  src={mainImg}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package className="w-16 h-16 text-emerald-600" />
              )}
            </div>
            {/* Attractive Green Checkmark Badge below circular product image */}
            <div className="w-12 h-12 rounded-full bg-emerald-600 text-white border-4 border-white shadow-lg flex items-center justify-center -mt-6 relative z-10">
              <Check className="w-7 h-7 stroke-[3]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto"
      onClick={(e) => {
        if (showDeliveryPaymentPopup) {
          setShowDeliveryPaymentPopup(false);
          return;
        }
        handleImmediateClose(e);
      }}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full my-auto overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[94vh] relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with Title, Step Progress Indicator, and Working Close (X) Button */}
        <div className="bg-slate-900 text-white px-3.5 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                {currentStep === 7
                  ? 'অর্ডার কনফার্মেশন পপআপ'
                  : 'রিসেলার মাল্টি-প্রোডাক্ট অর্ডার সিস্টেম'}
              </h2>
              {currentStep < 7 &&
                (cartSummary.isAdvanceOptional ? (
                  <span className="bg-emerald-500 text-white text-[10.5px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    অগ্রিম ছাড়া অর্ডার সুবিধা সক্রিয় (ডেলিভারি চার্জ প্রযোজ্য)
                  </span>
                ) : (
                  <span className="bg-amber-400 text-slate-950 text-[10.5px] sm:text-[11px] px-2 sm:px-2.5 py-0.5 rounded-full font-bold">
                    অগ্রিম ছাড়া অর্ডার সুবিধা পেতে বাকি: {eligibility.remainingOrdersNeeded}টি ডেলিভারি
                  </span>
                ))}
            </div>
            {currentStep < 7 && (
              <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
                ধাপ {currentStep}/৬:{' '}
                {currentStep === 1
                  ? 'প্রোডাক্ট নির্বাচন ও কার্ট সংযোজন'
                  : currentStep === 2
                  ? 'অর্ডার লিস্ট (কার্ট সম্পাদনা ও ডেলিভারি হিসাব)'
                  : currentStep === 3
                  ? 'রিসেলার অর্ডার শর্তাবলি'
                  : currentStep === 4
                  ? 'কুরিয়ার ভিত্তিক কাস্টমার অর্ডার হিস্ট্রি যাচাই'
                  : currentStep === 5
                  ? 'কাস্টমার ডেলিভারি তথ্য ও ঠিকানা'
                  : 'চূড়ান্ত অর্ডার রিভিউ ও কনফার্মেশন'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => handleImmediateClose(e)}
            className="w-11 h-11 text-slate-200 hover:text-white bg-slate-800/90 hover:bg-rose-600 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 border border-slate-700"
            aria-label="পপআপ বন্ধ করুন"
            title="পপআপ বন্ধ করুন (Close)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Bar */}
        {currentStep < 7 && (
          <div className="w-full bg-slate-100 h-1.5 flex shrink-0">
            {[1, 2, 3, 4, 5, 6].map((s) => (
              <div
                key={s}
                className={`flex-1 transition-all duration-300 ${
                  currentStep >= s ? 'bg-orange-500' : 'bg-slate-200'
                }`}
              />
            ))}
          </div>
        )}

        {/* Scrollable Modal Content */}
        <div className="p-4 sm:p-6 overflow-y-auto grow space-y-6">
          {submissionError && (
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-rose-800 text-sm">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="grow">{submissionError}</div>
              <button
                type="button"
                onClick={() => setSubmissionError(null)}
                className="text-rose-500 hover:text-rose-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* STEP 1: Product Selection, Combined Cart Preview, and 10 Best-Selling Products */}
          {currentStep === 1 && (
            <div className="space-y-6">
              {/* Previously Selected Products + Newly Selected Product Together */}
              {cartItems.length > 0 && (
                <div className="p-3.5 sm:p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4 text-[#064E3B]" />
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900">
                        কার্টে সংরক্ষিত প্রোডাক্টসমূহ ({cartItems.length}টি প্রোডাক্ট, মোট{' '}
                        {cartSummary.totalQuantity} পিস)
                      </h4>
                    </div>
                    <span className="text-xs font-bold text-[#064E3B]">
                      সাবটোটাল: {formatBdtPrice(cartSummary.totalSellingSubtotal)}
                    </span>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {cartItems.map((item, idx) => (
                      <div
                        key={`${item.productId}-${item.selectedSize}-${item.selectedColor}-${idx}`}
                        className="p-2.5 rounded-xl bg-white border border-emerald-200/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 shrink-0 bg-slate-50">
                            <SmartImage
                              src={item.mainImage}
                              alt={item.productName}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">
                              {item.productName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              সাইজ: <b>{item.selectedSize}</b> • রঙ:{' '}
                              <b>{item.selectedColor}</b> • ৳{item.sellingPricePerUnitBdt} ×{' '}
                              {item.quantity}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpdateItemQuantity(idx, item.quantity - 1)}
                            className="w-6 h-6 rounded border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-6 text-center font-bold text-slate-900">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateItemQuantity(idx, item.quantity + 1)}
                            className="w-6 h-6 rounded border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveCartItem(idx)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded"
                            title="সরান"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Active Product Configuration */}
              {selectedProduct && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                    {/* Large Main Image Frame + All Available Color Thumbnails Underneath */}
                    <div className="space-y-3">
                      <div className="relative aspect-square w-full rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
                        <SmartImage
                          src={
                            activeImageUrl ||
                            activeVariantInfo?.imageUrl ||
                            colorVariants[0]?.imageUrl ||
                            selectedProduct.mainImage
                          }
                          alt={`${selectedProduct.name} - ${selectedColor}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5">
                          <span className="bg-slate-900/80 backdrop-blur-xs text-white text-xs px-2.5 py-1 rounded-lg font-mono">
                            SKU: {activeVariantInfo?.sku || selectedProduct.sku}
                          </span>
                          <span className="bg-emerald-900/85 backdrop-blur-xs text-white text-[11px] px-2.5 py-1 rounded-lg font-bold">
                            রঙ: {selectedColor}
                          </span>
                        </div>
                      </div>

                      {/* If the active variant itself has multiple gallery images, show a sub-gallery switcher */}
                      {activeVariantInfo?.galleryImages &&
                        activeVariantInfo.galleryImages.length > 1 && (
                          <div className="flex items-center gap-2 overflow-x-auto pb-1">
                            {activeVariantInfo.galleryImages.map((gImg, gIdx) => {
                              const isViewingImg = activeImageUrl === gImg;
                              return (
                                <button
                                  key={`${activeVariantInfo.variantId}-img-${gIdx}`}
                                  type="button"
                                  onClick={() => {
                                    setActiveImageIdx(gIdx);
                                    setActiveImageUrl(gImg);
                                  }}
                                  className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                                    isViewingImg
                                      ? 'border-emerald-600 ring-2 ring-emerald-200'
                                      : 'border-slate-200 opacity-80 hover:opacity-100'
                                  }`}
                                  title={`${selectedColor} - ছবি ${gIdx + 1}`}
                                >
                                  <SmartImage
                                    src={gImg}
                                    alt={`${selectedColor} view ${gIdx + 1}`}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}

                      {/* Responsive Horizontal Gallery of ALL Available Color Variants */}
                      {colorVariants.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs text-slate-700 font-bold">
                            <span className="flex items-center gap-1.5">
                              <Palette className="w-3.5 h-3.5 text-orange-600" />
                              <span>উপলব্ধ সব রঙের ভ্যারিয়েন্ট ({colorVariants.length}টি রঙ):</span>
                            </span>
                            <span className="text-[11px] text-orange-700 bg-orange-50 px-2.5 py-0.5 rounded-full border border-orange-200 font-bold">
                              নির্বাচিত রঙ: {selectedColor}
                            </span>
                          </div>

                          {/* Horizontal scrollable row ensuring all color options are displayed side-by-side with generous cards */}
                          <div className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-1 px-0.5 scrollbar-thin scrollbar-thumb-slate-300">
                            {colorVariants.map((variant) => {
                              const isCurrentPreview =
                                selectedColor.toLowerCase() ===
                                variant.color.toLowerCase();
                              const cQty = Math.max(
                                0,
                                Math.round(Number(colorQuantities[variant.color]) || 0)
                              );
                              return (
                                <button
                                  key={variant.variantId}
                                  type="button"
                                  onClick={() => handleSelectColorVariantInStep1(variant)}
                                  className={`group relative shrink-0 w-20 sm:w-24 rounded-xl overflow-hidden border-2 p-1.5 bg-white flex flex-col items-center gap-1.5 transition-all cursor-pointer text-left ${
                                    isCurrentPreview
                                      ? 'border-orange-500 ring-3 ring-orange-200/90 shadow-md scale-[1.02]'
                                      : cQty > 0
                                        ? 'border-emerald-500 bg-emerald-50/30 shadow-xs'
                                        : 'border-slate-200 hover:border-slate-400 hover:shadow-xs'
                                  }`}
                                  title={`রঙ: ${variant.color} (ক্লিক করে বড় ফ্রেমে দেখুন)`}
                                >
                                  <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-slate-50 border border-slate-100">
                                    <SmartImage
                                      src={variant.imageUrl || selectedProduct.mainImage}
                                      alt={variant.color}
                                      className="w-full h-full object-cover transition-transform group-hover:scale-105"
                                    />
                                    {cQty > 0 && (
                                      <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-emerald-600 text-white text-[9.5px] font-black shadow-xs">
                                        {cQty} পিস
                                      </span>
                                    )}
                                    {isCurrentPreview && (
                                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-orange-600 text-white text-[8.5px] font-bold shadow-xs">
                                        Active
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`text-[11px] font-bold truncate w-full text-center ${
                                      isCurrentPreview
                                        ? 'text-orange-700 font-black'
                                        : cQty > 0
                                          ? 'text-emerald-800'
                                          : 'text-slate-800'
                                    }`}
                                  >
                                    {variant.color}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Product details & multi-color selection form */}
                    <div className="space-y-4">
                      <div>
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            {selectedProduct.stockStatus === 'out_of_stock'
                              ? 'স্টক আউট'
                              : selectedProduct.stockStatus === 'low_stock'
                              ? 'স্টক সীমিত'
                              : `ইন স্টক (${selectedProduct.stockQuantity || 1}টি)`}
                          </span>
                          <span className="text-xs text-slate-500 font-medium">
                            {selectedProduct.category}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            ID: {selectedProduct.id}
                          </span>
                        </div>
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                          {selectedProduct.name}
                        </h3>
                      </div>

                      {/* Pricing info */}
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                        <div>
                          <span className="text-xs text-slate-500 font-medium block">
                            মূল্য
                          </span>
                          <span className="text-lg font-black text-slate-900">
                            {formatBdtPrice(selectedProduct.resellerBasePriceBdt)}
                          </span>
                        </div>
                        {selectedProduct.suggestedCustomerPriceBdt > 0 && (
                          <div className="text-right">
                            <span className="text-xs text-slate-500 font-medium block">
                              প্রস্তাবিত বিক্রয়মূল্য
                            </span>
                            <span className="text-sm font-semibold text-slate-700">
                              {formatBdtPrice(selectedProduct.suggestedCustomerPriceBdt)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Size options */}
                      {selectedProduct.availableSizes &&
                        selectedProduct.availableSizes.length > 0 && (
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-700 block">
                              সাইজ নির্বাচন করুন:
                            </label>
                            <div className="flex flex-wrap gap-2">
                              {selectedProduct.availableSizes.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => setSelectedSize(s)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                                    selectedSize === s
                                      ? 'bg-orange-500 text-white border-orange-500 shadow-xs'
                                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {s}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                      {/* Multiple Colors & Independent Per-Color Quantities */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700">
                            রঙ ও পরিমাণ নির্বাচন করুন (একাধিক রঙ নেওয়া যাবে):
                          </label>
                          <span className="text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                            মোট: {totalSelectedPieces} পিস
                          </span>
                        </div>

                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {colorVariants.map((variant) => {
                            const cQty = Math.max(
                              0,
                              Math.round(Number(colorQuantities[variant.color]) || 0)
                            );
                            const isPreviewed =
                              selectedColor.toLowerCase() ===
                              variant.color.toLowerCase();

                            return (
                              <div
                                key={variant.variantId}
                                onClick={() => handleSelectColorVariantInStep1(variant)}
                                className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                                  cQty > 0
                                    ? 'bg-emerald-50/50 border-emerald-300 shadow-2xs'
                                    : isPreviewed
                                      ? 'bg-orange-50/40 border-orange-300'
                                      : 'bg-white border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-11 h-11 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 shrink-0">
                                    <SmartImage
                                      src={variant.imageUrl || selectedProduct.mainImage}
                                      alt={variant.color}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-bold text-slate-900 truncate">
                                        {variant.color}
                                      </span>
                                      {isPreviewed && (
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800">
                                          প্রিভিউ
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-slate-500 block">
                                      {cQty > 0 ? (
                                        <b className="text-emerald-700">
                                          {cQty} পিস নির্বাচিত
                                        </b>
                                      ) : (
                                        'পরিমাণ ০ (অর্ডারে যুক্ত হবে না)'
                                      )}
                                    </span>
                                  </div>
                                </div>

                                <div
                                  className="flex items-center border border-slate-200 rounded-xl bg-white p-0.5 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAdjustColorQuantityInStep1(
                                        variant.color,
                                        -1,
                                        variant.imageUrl
                                      )
                                    }
                                    disabled={cQty <= 0}
                                    className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 disabled:opacity-40 cursor-pointer"
                                    aria-label={`Decrease ${variant.color} quantity`}
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="w-9 text-center font-black text-xs text-slate-900 font-mono">
                                    {cQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleAdjustColorQuantityInStep1(
                                        variant.color,
                                        1,
                                        variant.imageUrl
                                      )
                                    }
                                    className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center text-white cursor-pointer"
                                    aria-label={`Increase ${variant.color} quantity`}
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Selected colors summary strip + inline cart update button */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {selectedColorEntries.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {selectedColorEntries.map((entry) => (
                                <span
                                  key={entry.variantId}
                                  className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 font-bold inline-flex items-center gap-1.5"
                                >
                                  <span>
                                    {entry.color}: {entry.qty} পিস
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRemoveSelectedColorInStep1(entry.color)
                                    }
                                    className="text-emerald-700 hover:text-rose-600 transition-colors cursor-pointer"
                                    title={`${entry.color} সরান`}
                                    aria-label={`Remove ${entry.color}`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-rose-600">
                              অর্ডার করতে অন্তত একটি রঙের পরিমাণ (+) বাটনে ক্লিক করে বাড়ান।
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={handleAddCurrentProductToCartInline}
                            disabled={totalSelectedPieces <= 0}
                            className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#064E3B] font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            কার্টে আপডেট/যুক্ত করুন
                          </button>
                        </div>
                      </div>

                      {/* Reseller Selling Price Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700">
                            রিসেলার বিক্রয়মূল্য (প্রতি পিস ৳):
                          </label>
                          <span className="text-[11px] text-slate-500">
                            সর্বনিম্ন ৳{selectedProduct.resellerBasePriceBdt}
                          </span>
                        </div>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400">
                            ৳
                          </span>
                          <input
                            type="number"
                            min={selectedProduct.resellerBasePriceBdt}
                            value={sellingPricePerUnitBdt || ''}
                            onChange={(e) => setSellingPricePerUnitBdt(Number(e.target.value))}
                            className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-bold focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                            placeholder="বিক্রয়মূল্য লিখুন"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Real-Time Profit Calculation Card */}
                  {step1Calculations && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
                        <span className="flex items-center gap-1.5">
                          <DollarSign className="w-4 h-4 text-emerald-600" />
                          রিয়েল-টাইম লাভ হিসাব (Profit Breakdown)
                        </span>
                        <span className="text-emerald-700 font-mono">
                          {step1Calculations.effectiveQty} পিস @ ৳{step1Calculations.sellingPrice}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                        <div className="bg-white p-2.5 rounded-xl border border-emerald-100">
                          <span className="text-[11px] text-slate-500 block">মূল্য</span>
                          <span className="text-sm font-bold text-slate-800">
                            {formatBdtPrice(step1Calculations.basePrice)}
                          </span>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-emerald-100">
                          <span className="text-[11px] text-slate-500 block">বিক্রয় মূল্য</span>
                          <span className="text-sm font-bold text-slate-800">
                            {formatBdtPrice(step1Calculations.sellingPrice)}
                          </span>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-emerald-100">
                          <span className="text-[11px] text-slate-500 block">প্রতি পিসে লাভ</span>
                          <span className="text-sm font-bold text-emerald-600">
                            +{formatBdtPrice(step1Calculations.profitPerUnit)}
                          </span>
                        </div>
                        <div className="bg-emerald-600 text-white p-2.5 rounded-xl shadow-xs">
                          <span className="text-[11px] text-emerald-100 block font-medium">
                            মোট প্রত্যাশিত লাভ
                          </span>
                          <span className="text-base font-black">
                            +{formatBdtPrice(step1Calculations.totalProfit)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* PART 1 & PART 2 Requirement: Two Buttons Side by Side */}
              {/* LEFT: "আরও প্রোডাক্ট যোগ করুন" | RIGHT: "পরবর্তী ধাপে যান" */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleAddMoreProductsAndNavigateHome}
                  className="w-full py-3.5 px-5 rounded-xl border-2 border-[#064E3B] bg-white hover:bg-emerald-50 text-[#064E3B] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>আরও প্রোডাক্ট যোগ করুন</span>
                </button>

                <button
                  type="button"
                  onClick={handleProceedToNextStepFromStep1}
                  disabled={
                    selectedProduct
                      ? !step1Calculations?.isPriceValid ||
                        selectedProduct.stockStatus === 'out_of_stock'
                      : cartItems.length === 0
                  }
                  className="w-full py-3.5 px-6 rounded-xl bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span>পরবর্তী ধাপে যান</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* PART 1 Requirement: 10 Best-Selling Products Selection Section based on Actual Sales Data */}
              {topBestSellingProducts.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Flame className="w-4 h-4 text-orange-600" />
                      <h4 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        সেরা ১০টি বেস্ট-সেলিং প্রোডাক্ট (প্রকৃত অর্ডার তথ্যের ভিত্তিতে)
                      </h4>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      সরাসরি কার্টে যোগ করুন
                    </span>
                  </div>

                  <div className="mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-2.5">
                    {topBestSellingProducts.map(({ product, totalUnitsSold }, idx) => {
                      const inCartCount = cartItems
                        .filter((c) => c.productId === product.id)
                        .reduce((acc, c) => acc + c.quantity, 0);

                      return (
                        <div
                          key={product.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-2 flex flex-col justify-between gap-2 hover:border-emerald-300 transition-all"
                        >
                          <div className="space-y-1.5">
                            <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-white border border-slate-200/80">
                              <SmartImage
                                src={product.mainImage || product.imageUrl}
                                alt={product.name}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[9px] font-bold">
                                #{idx + 1}
                              </span>
                              {totalUnitsSold > 0 && (
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-emerald-700/90 text-white text-[9px] font-semibold">
                                  বিক্রি: {totalUnitsSold}টি
                                </span>
                              )}
                            </div>

                            <h5
                              className="text-[11px] font-bold text-slate-900 line-clamp-1"
                              title={product.name}
                            >
                              {product.name}
                            </h5>

                            <div className="flex items-center justify-between text-[10px]">
                              <span className="font-black text-[#064E3B]">
                                ৳{product.resellerBasePriceBdt}
                              </span>
                              <span className="text-slate-500">
                                স্টক: {product.stockQuantity ?? 0}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={product.stockStatus === 'out_of_stock'}
                            onClick={() => handleQuickAddRecommendedProduct(product)}
                            className={`w-full py-1.5 px-2 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                              inCartCount > 0
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'bg-[#064E3B] text-white hover:bg-[#04281E]'
                            } disabled:opacity-40`}
                          >
                            <Plus className="w-3 h-3" />
                            <span>
                              {inCartCount > 0
                                ? `যোগ হয়েছে (${inCartCount})`
                                : 'কার্টে যোগ করুন'}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: Order List / Cart Page (Edit Quantities, Sizes, Colors, Selling Prices, Remove Items) */}
          {currentStep === 2 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    আপনার অর্ডার লিস্ট ({cartSummary.totalItemsCount}টি প্রোডাক্ট, মোট{' '}
                    {cartSummary.totalQuantity} পিস)
                  </h3>
                  <p className="text-xs text-slate-500">
                    এখানে প্রতিটি প্রোডাক্টের পরিমাণ, সাইজ, রঙ ও বিক্রয়মূল্য পরিবর্তন বা প্রোডাক্ট বাদ দিতে পারবেন।
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      handleImmediateClose();
                      onNavigate('/');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 hover:bg-emerald-100 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    আরও প্রোডাক্ট যোগ করুন
                  </button>
                  {cartItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDiscardCartConfirm(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      সব মুছুন
                    </button>
                  )}
                </div>
              </div>

              {showDiscardCartConfirm && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="font-bold text-rose-900">
                    আপনি কি নিশ্চিতভাবে কার্টের সকল নির্বাচিত পণ্য মুছে ফেলতে চান?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowDiscardCartConfirm(false)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                    >
                      না, সংরক্ষিত রাখুন
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearCart();
                        setShowDiscardCartConfirm(false);
                        setCurrentStep(1);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                    >
                      হ্যাঁ, কার্ট খালি করুন
                    </button>
                  </div>
                </div>
              )}

              {/* Advance Delivery Policy Banner (Delivery charge is NEVER free) */}
              <div
                className={`p-3.5 rounded-2xl border ${
                  cartSummary.isAdvanceOptional
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {cartSummary.isAdvanceOptional ? (
                  <div className="flex items-center gap-2.5 text-xs font-bold text-emerald-800">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      আপনার ৩টি সফল ডেলিভারি সম্পন্ন হয়েছে! এখন অগ্রিম ডেলিভারি চার্জ ছাড়াই অর্ডার প্লেস করতে পারবেন (প্রযোজ্য কুরিয়ার চার্জ: ঢাকার ভেতরে ৳৮০, ঢাকার বাইরে ৳১৩০ — অগ্রিম না দিলে প্রফিট থেকে সমন্বয় হবে)।
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-900">
                      🚚 প্রথম ৩টি অর্ডারে ডেলিভারি চার্জ অগ্রিম প্রযোজ্য (বাকি: {eligibility.remainingOrdersNeeded}টি অর্ডার)
                    </span>
                    <span className="text-[11px] text-amber-800 bg-amber-100 px-2.5 py-1 rounded-lg font-semibold">
                      ঢাকার ভেতরে: ৳৮০ • ঢাকার বাইরে: ৳১৩০
                    </span>
                  </div>
                )}
              </div>

              {/* Stock Out Alert in Step 2 */}
              {cartSummary.unavailableItemsCount > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 space-y-1 text-xs">
                  <p className="font-black text-rose-900">
                    ⚠️ আপনার কার্টে থাকা {cartSummary.unavailableItemsCount}টি পণ্য বর্তমানে স্টক আউট বা অপর্যাপ্ত স্টকে রয়েছে!
                  </p>
                  <p className="text-rose-800">
                    পণ্যটি কার্টে সংরক্ষিত রাখা হয়েছে। চেকআউট চালিয়ে যেতে অনুগ্রহ করে স্টক আউট পণ্যটি ডিলিট (সরান) করুন অথবা স্টকে ফেরার অপেক্ষা করুন।
                  </p>
                </div>
              )}

              {/* Editable Cart Items List */}
              <div className="space-y-3">
                {cartItems.map((item, idx) => {
                  const catalogMatch =
                    productByIdMap.get(item.productId) ||
                    (item.variantProductId
                      ? productByIdMap.get(item.variantProductId)
                      : undefined) ||
                    (item.parentProductId
                      ? productByIdMap.get(item.parentProductId)
                      : undefined);
                  const isItemOutOfStock = Boolean(
                    item.isOutOfStock ||
                      (catalogMatch &&
                        (!isGenuineAdminProduct(catalogMatch) ||
                          catalogMatch.stockStatus === 'out_of_stock' ||
                          (typeof catalogMatch.stockQuantity === 'number' &&
                            catalogMatch.stockQuantity <= 0)))
                  );
                  const isExceedingStock = Boolean(
                    !isItemOutOfStock &&
                      catalogMatch &&
                      typeof catalogMatch.stockQuantity === 'number' &&
                      catalogMatch.stockQuantity > 0 &&
                      item.quantity > catalogMatch.stockQuantity
                  );
                  const sizeOptions = Array.from(
                    new Set([
                      item.selectedSize,
                      ...(catalogMatch?.availableSizes || ['Standard', 'M', 'L', 'XL', 'XXL']),
                    ])
                  ).filter(Boolean);
                  const colorOptions = Array.from(
                    new Set([
                      item.selectedColor,
                      ...(catalogMatch
                        ? getProductColorVariants(catalogMatch, products).map(
                            (v) => v.color
                          )
                        : ['Default']),
                    ])
                  ).filter(Boolean);

                  return (
                    <div
                      key={`${item.productId}-${item.selectedColor}-${item.selectedSize}-${idx}`}
                      className={`p-3.5 bg-white border rounded-2xl flex flex-col gap-3 shadow-xs ${
                        isItemOutOfStock || isExceedingStock
                          ? 'border-rose-300 bg-rose-50/30'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 bg-slate-50 shrink-0 relative">
                            <SmartImage
                              src={item.colorImage || item.productImageUrl || item.mainImage}
                              alt={`${item.productName} - ${item.selectedColor}`}
                              className="w-full h-full object-cover"
                            />
                            {isItemOutOfStock && (
                              <span className="absolute inset-x-0 bottom-0 bg-rose-600/95 text-white text-[8px] font-extrabold text-center py-0.5">
                                স্টক আউট
                              </span>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-slate-900 line-clamp-1">
                                {item.productName}
                              </h4>
                              {isItemOutOfStock && (
                                <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold">
                                  স্টক আউট — অর্ডার করা যাবে না
                                </span>
                              )}
                              {isExceedingStock && catalogMatch && (
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                  সর্বোচ্চ স্টক: {catalogMatch.stockQuantity} পিস
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                              <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-[11px]">
                                SKU: {item.productSku}
                              </span>
                              <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-[10px] text-slate-500">
                                ID: {item.productId}
                              </span>
                              <span>
                                মূল্য: <b>৳{item.basePricePerUnitBdt}</b>
                              </span>
                            </div>

                            {/* Editable Size, Color, and Selling Price */}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                                <span>সাইজ:</span>
                                <select
                                  value={item.selectedSize}
                                  onChange={(e) =>
                                    handleUpdateItemSizeOrColor(idx, {
                                      selectedSize: e.target.value,
                                    })
                                  }
                                  className="px-2 py-0.5 text-xs font-bold border border-slate-300 rounded bg-slate-50 text-slate-900"
                                >
                                  {sizeOptions.map((sz) => (
                                    <option key={sz} value={sz}>
                                      {sz}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                                <span>রঙ:</span>
                                <select
                                  value={item.selectedColor}
                                  onChange={(e) =>
                                    handleUpdateItemSizeOrColor(idx, {
                                      selectedColor: e.target.value,
                                    })
                                  }
                                  className="px-2 py-0.5 text-xs font-bold border border-slate-300 rounded bg-slate-50 text-slate-900"
                                >
                                  {colorOptions.map((clr) => (
                                    <option key={clr} value={clr}>
                                      {clr}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                                <span>বিক্রয়মূল্য (৳):</span>
                                <input
                                  type="number"
                                  min={item.basePricePerUnitBdt}
                                  value={item.sellingPricePerUnitBdt}
                                  onChange={(e) =>
                                    handleUpdateItemSellingPrice(idx, Number(e.target.value))
                                  }
                                  className="w-20 px-2 py-0.5 text-xs font-bold border border-slate-300 rounded bg-slate-50 text-slate-900"
                                />
                              </label>

                              <span className="text-[11px] text-emerald-700 font-semibold">
                                (লাভ: ৳
                                {(item.sellingPricePerUnitBdt - item.basePricePerUnitBdt) *
                                  item.quantity}
                                )
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-4 border-t sm:border-t-0 pt-2 sm:pt-0">
                          {/* Quantity controls */}
                          <div className="flex items-center border border-slate-200 rounded-lg bg-slate-50 p-0.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQuantity(idx, item.quantity - 1)}
                              className="w-7 h-7 rounded bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center font-bold text-xs text-slate-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateItemQuantity(idx, item.quantity + 1)}
                              className="w-7 h-7 rounded bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {/* Item Subtotal */}
                          <div className="text-right min-w-[85px]">
                            <span className="text-[11px] text-slate-400 block">সাবটোটাল</span>
                            <span className="text-sm font-bold text-slate-900">
                              {formatBdtPrice(item.itemTotalBdt)}
                            </span>
                          </div>

                          {/* Delete item button */}
                          <button
                            type="button"
                            onClick={() => handleRemoveCartItem(idx)}
                            className="text-slate-400 hover:text-rose-600 p-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                            title="পণ্যটি সরান"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Cart Summary Card */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>
                    মোট পণ্য ({cartSummary.totalItemsCount}টি আইটেম, {cartSummary.totalQuantity} পিস):
                  </span>
                  <span className="font-bold text-slate-900">
                    {formatBdtPrice(cartSummary.totalSellingSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>
                    ডেলিভারি চার্জ (
                    {cartSummary.deliveryZone === 'inside_dhaka'
                      ? 'ঢাকার ভেতরে'
                      : 'ঢাকার বাইরে'}
                    ):
                  </span>
                  <span className="font-bold text-slate-900">
                    ৳{cartSummary.deliveryCharge}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm">
                  <span className="font-bold text-slate-900">সর্বমোট অর্ডার মূল্য:</span>
                  <span className="text-lg font-black text-orange-600">
                    {formatBdtPrice(cartSummary.customerPayableTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700 font-bold pt-1">
                  <span>আপনার মোট সম্ভাব্য লাভ:</span>
                  <span>+{formatBdtPrice(cartSummary.totalProfit)}</span>
                </div>
              </div>

              {/* Bottom Action Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleImmediateClose();
                    onNavigate('/');
                  }}
                  className="py-3 px-4 rounded-xl border-2 border-[#064E3B] bg-white hover:bg-emerald-50 text-[#064E3B] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  আরও প্রোডাক্ট যোগ করুন
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (cartItems.length === 0) {
                      setSubmissionError('অর্ডার করতে অন্তত ১টি প্রোডাক্ট নির্বাচন করুন।');
                      return;
                    }
                    if (cartSummary.unavailableItemsCount > 0) {
                      setSubmissionError(
                        'আপনার কার্টে স্টক আউট বা অপর্যাপ্ত স্টকের পণ্য রয়েছে। পরবর্তী ধাপে যেতে অনুগ্রহ করে স্টক আউট পণ্যটি সরান।'
                      );
                      return;
                    }
                    setSubmissionError(null);
                    setCurrentStep(3);
                  }}
                  disabled={cartItems.length === 0 || cartSummary.unavailableItemsCount > 0}
                  className="py-3 px-6 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  পরবর্তী ধাপে যান
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Terms & Conditions (Matching Screenshot 1) */}
          {currentStep === 3 && (
            <div className="space-y-6 max-w-xl mx-auto py-2">
              {/* Pink / Magenta Title */}
              <div className="text-center space-y-3">
                <h3 className="text-2xl sm:text-3xl font-extrabold text-[#e11d48] tracking-tight">
                  ★ শর্ত সমূহ ★
                </h3>
                <p className="text-emerald-700 font-bold text-sm sm:text-base leading-snug max-w-lg mx-auto">
                  রিটার্ন কমাতে কাস্টমারের নাম্বারে অবশ্যই কল করে অর্ডার কনফার্ম করবেন। নাম্বার বন্ধ বা কল রিসিভ করে না ইস্যু বেড়ে চলেছে।
                </p>
              </div>

              {/* Numbered Conditions List */}
              <div className="space-y-4 text-xs sm:text-sm text-emerald-800 leading-relaxed font-semibold">
                <div className="flex items-start gap-2">
                  <span className="text-emerald-700 font-bold shrink-0">১ ▸</span>
                  <p>নির্ধারিত মূল্যে অর্ডারের ক্ষেত্রে ডেলিভারি চার্জ অগ্রিম পরিশোধ বাধ্যতামূলক। নির্ধারিত মূল্যের বেশি বিক্রয়মূল্যে অগ্রিম ডেলিভারি চার্জ ঐচ্ছিক (অগ্রিম না দিলে সফল ডেলিভারির পর লাভ থেকে সমন্বয় হবে) এবং ৩টি সফল ডেলিভারি পূর্ণ হলে COD সুবিধা আনলক হবে।</p>
                </div>

                <div className="flex items-start gap-2">
                  <span className="text-emerald-700 font-bold shrink-0">২ ▸</span>
                  <p>ডেলিভারি ম্যান দাঁড়িয়ে থাকা অবস্থায় প্রোডাক্টটি চেক করে নিতে হবে, প্রোডাক্ট এর কোন ত্রুটি বের হলে তখনই রিটার্ন করতে বলবেন।</p>
                </div>

                <div className="flex items-start gap-2">
                  <span className="text-emerald-700 font-bold shrink-0">৩ ▸</span>
                  <p>ডেলিভারি ম্যান চলে যাওয়ার পর প্রোডাক্টটি রিটার্ন অথবা পরিবর্তন করে নিতে চাইলে অতিরিক্ত ডেলিভারি চার্জ প্রদান করতে হবে।</p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-start gap-2">
                    <span className="text-emerald-700 font-bold shrink-0">৪ ▸</span>
                    <p>
                      নিচের উল্লেখিত ক্যাটাগরির প্রোডাক্টের জন্য অবশ্যই কাস্টমারের নিকট থেকে ডেলিভারি চার্জ অগ্রিম নিতে হবে এবং আমাদের পেমেন্ট করে অর্ডার প্লেস করতে হবে:
                    </p>
                  </div>
                  <p className="pl-6 font-normal text-slate-600">()</p>
                  <p className="text-rose-600 font-medium text-xs sm:text-sm pl-2">
                    কারণ: এই প্রোডাক্ট গুলো রিটার্ন হলে কাভার নষ্ট হয়ে যায়। পরবর্তীতে বিক্রয় উপযুক্ত থাকে না। চেষ্টা করবেন যেন রিটার্ন না আসে।
                  </p>
                </div>
              </div>

              {/* Prompt Note */}
              <div className="pt-2 text-center">
                <p className="text-emerald-700 font-bold text-xs sm:text-sm">
                  উপরোক্ত শর্তসমূহে রাজি থাকলে অর্ডার কনফার্ম করুন
                </p>
              </div>

              {/* Bottom Action Button (Green "✓ হ্যাঁ, রাজি আছি »") */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(2)}
                  className="py-2.5 px-4 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  পূর্ববর্তী ধাপ
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTermsAccepted(true);
                    setCurrentStep(4);
                  }}
                  className="py-3 px-6 rounded-xl bg-[#00c9a7] hover:bg-[#00b395] active:bg-[#009c82] text-white font-bold text-sm sm:text-base flex items-center gap-2 shadow-sm cursor-pointer transition-all ml-auto"
                >
                  <span>✓ হ্যাঁ, রাজি আছি »</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Customer Report Check (Mobile Number Report Verification Gate) */}
          {currentStep === 4 && (() => {
            const normalizedCurrentPhone = normalizeBdPhoneNumber(customerPhoneInput);
            const isReportVerifiedForCurrentPhone = Boolean(
              courierReport &&
                verifiedReportPhone &&
                verifiedReportPhone === normalizedCurrentPhone &&
                isValidBdPhoneNumber(normalizedCurrentPhone)
            );

            return (
              <div className="space-y-6 max-w-lg mx-auto py-2">
                {/* Pink / Magenta Title */}
                <div className="text-center sm:text-left space-y-3">
                  <h3 className="text-2xl sm:text-3xl font-extrabold text-[#e11d48] tracking-tight">
                    কাস্টমার রিপোর্ট
                  </h3>
                  <p className="text-emerald-700 font-medium text-xs sm:text-sm leading-relaxed text-left">
                    কাস্টমারটি অনলাইন থেকে কি পরিমান অর্ডার ডেলিভারি নিয়েছে এবং রিটার্ন করেছে সেই রিপোর্ট চেক করুন। কাস্টমার রিপোর্ট বিবেচনা করে দেখুন এই কাস্টমারকে প্রোডাক্ট পাঠালে রিটার্ন হওয়ার সম্ভবনা কতটুকু এবং ডেলিভারি চার্জ অগ্রিম না নিয়ে প্রোডাক্ট পাঠানো যাবে কি না? বিষয়টি বিবেচনা করে অর্ডার প্লেস করুন।
                  </p>
                </div>

                {/* Customer Mobile Input */}
                <div className="space-y-2">
                  <label className="text-xs sm:text-sm font-semibold text-slate-800 block">
                    কাস্টমারের মোবাইল নং (১১ সংখ্যা)
                  </label>
                  <input
                    type="tel"
                    value={customerPhoneInput}
                    onChange={(e) => {
                      setCustomerPhoneInput(e.target.value);
                      if (submissionError) setSubmissionError(null);
                      if (reportCheckError) setReportCheckError(null);
                    }}
                    placeholder="01845665488"
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-[#f8fafc] text-slate-900 font-mono text-base font-bold focus:ring-2 focus:ring-orange-500 focus:bg-white outline-none"
                  />
                </div>

                {/* Orange "কাস্টমারের রিপোর্ট চেক করুন" Button */}
                <button
                  type="button"
                  onClick={handleCheckCourierReport}
                  disabled={isCheckingReport || !customerPhoneInput.trim()}
                  className="w-full py-3.5 px-6 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] active:bg-[#9a3412] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 transition-all"
                >
                  {isCheckingReport ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>রিপোর্ট যাচাই হচ্ছে...</span>
                    </>
                  ) : (
                    <span>কাস্টমারের রিপোর্ট চেক করুন</span>
                  )}
                </button>

                {/* Error State with Safe Retry Button */}
                {reportCheckError && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3 text-xs sm:text-sm text-rose-900">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-bold text-rose-900">রিপোর্ট যাচাই করা যায়নি</p>
                        <p className="text-rose-700">{reportCheckError}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCheckCourierReport}
                      disabled={isCheckingReport}
                      className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>পুনরায় চেষ্টা করুন</span>
                    </button>
                  </div>
                )}

                {/* Verified Customer Report Data & Automatic Next Step Button */}
                {isReportVerifiedForCurrentPhone && courierReport ? (
                  <>
                    <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-3 text-xs sm:text-sm">
                      <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2">
                        <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          যাচাইকৃত কাস্টমার রিপোর্ট ({courierReport.phone})
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700">
                          সাফল্যের হার: {courierReport.deliverySuccessRate}%
                        </span>
                      </div>

                      <div className="flex items-center">
                        <span className="font-semibold text-slate-800">
                          কাস্টমারের অর্ডার লেভেল:
                        </span>
                        <span className="ml-3 px-3 py-1 rounded bg-[#fff7ed] border border-orange-200 text-[#ea580c] font-bold text-xs sm:text-sm">
                          {courierReport.riskLevel.toLowerCase()}
                        </span>
                      </div>

                      <div className="flex items-center">
                        <span className="font-semibold text-slate-800">ডেলিভারি অর্ডার:</span>
                        <span className="mx-2 px-3 py-0.5 rounded bg-[#14b8a6] text-white font-black text-xs sm:text-sm min-w-8 text-center">
                          {courierReport.totalDelivered}
                        </span>
                        <span className="font-semibold text-slate-800">টি।</span>
                      </div>

                      <div className="flex items-center">
                        <span className="font-semibold text-slate-800">রিটার্ন অর্ডার:</span>
                        <span className="mx-2 px-3 py-0.5 rounded bg-[#ea580c] text-white font-black text-xs sm:text-sm min-w-8 text-center">
                          {courierReport.totalReturned}
                        </span>
                        <span className="font-semibold text-slate-800">টি।</span>
                      </div>
                    </div>

                    {courierReport.warningMessageBn && (
                      <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800">
                        {courierReport.warningMessageBn}
                      </div>
                    )}

                    {/* Automatically Revealed Next-Order Button After Successful Verification */}
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSubmissionError(null);
                          setCurrentStep(5);
                        }}
                        className="w-full py-3.5 px-6 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] active:bg-[#9a3412] text-white font-black text-base flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all"
                      >
                        <span>পরবর্তী অর্ডার করুন »</span>
                      </button>
                    </div>
                  </>
                ) : (
                  !reportCheckError && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-semibold leading-relaxed">
                      পরবর্তী ধাপে যেতে উপরের বক্সে কাস্টমারের ১১ সংখ্যার মোবাইল নম্বর লিখে{' '}
                      <b>&quot;কাস্টমারের রিপোর্ট চেক করুন&quot;</b> বাটনে ক্লিক করুন। রিপোর্ট যাচাই সম্পন্ন হলে পরবর্তী অর্ডার বাটন স্বয়ংক্রিয়ভাবে নিচে প্রদর্শিত হবে।
                    </div>
                  )
                )}

                <div className="flex justify-start pt-1">
                  <button
                    type="button"
                    onClick={() => setCurrentStep(3)}
                    className="py-2 px-3 text-slate-600 hover:text-slate-900 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    পূর্ববর্তী ধাপ (শর্ত সমূহ)
                  </button>
                </div>
              </div>
            );
          })()}

          {/* STEP 5: Customer Delivery Information */}
          {currentStep === 5 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Truck className="w-5 h-5 text-orange-600" />
                  কাস্টমার ডেলিভারি তথ্য (Customer Delivery Information)
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  অনুগ্রহ করে শুধুমাত্র কাস্টমারের সঠিক নাম, মোবাইল নম্বর এবং সম্পূর্ণ ঠিকানা লিখুন।
                </p>
              </div>

              {/* Pricing Scenario Indicator (Scenario A vs Scenario B) */}
              <div
                className={`p-3.5 rounded-2xl border ${
                  cartSummary.isScenarioAAdminPrice
                    ? 'bg-orange-50 border-orange-300 text-orange-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                } space-y-1.5`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black">
                    {cartSummary.isScenarioAAdminPrice
                      ? 'প্রাইসিং মোড: নির্ধারিত মূল্যে অর্ডার'
                      : 'প্রাইসিং মোড: প্রফিটসহ রিসেল অর্ডার'}
                  </span>
                  <span className="text-xs font-black font-mono-price">
                    গ্রস লাভ: ৳{cartSummary.totalProfit}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  {cartSummary.isScenarioAAdminPrice
                    ? `আপনি নির্ধারিত মূল্যে (৳${cartSummary.totalBaseCost}) অর্ডার করছেন। এই ক্ষেত্রে অর্ডার সাবমিট করার পূর্বেই প্রযোজ্য ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) অগ্রিম পরিশোধ করা বাধ্যতামূলক। মোট অর্ডার মূল্য: ৳${cartSummary.totalBaseCost + cartSummary.deliveryCharge}।`
                    : `আপনার বিক্রয়মূল্য (৳${cartSummary.totalSellingSubtotal}) নির্ধারিত মূল্যের (৳${cartSummary.totalBaseCost}) চেয়ে বেশি। চেকআউটে ডেলিভারি চার্জ অগ্রিম পরিশোধ করা বাধ্যতামূলক নয় — অগ্রিম না দিলে ডেলিভারি সম্পন্ন হওয়ার পর আপনার গ্রস লাভ (৳${cartSummary.totalProfit}) থেকে ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) সমন্বয় করা হবে।`}
                </p>
              </div>

              {/* Delivery Charge & COD Qualification Policy Banner */}
              <div
                className={`p-4 rounded-2xl border ${
                  cartSummary.isCodUnlockedAfterThreeOrders
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {cartSummary.isCodUnlockedAfterThreeOrders ? (
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-emerald-900 leading-relaxed">
                        ৩টি সফল ডেলিভারি সম্পন্ন হয়েছে! এখন থেকে আপনি ক্যাশ অন ডেলিভারি (COD) সুবিধায় অর্ডার করতে পারবেন। প্রযোজ্য ডেলিভারি চার্জের দায়িত্ব আপনার থাকবে।
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-amber-600" />
                        COD সুবিধা পেতে বাকি: {eligibility.remainingOrdersNeeded}টি ডেলিভারি
                      </span>
                      <span className="text-xs font-bold text-amber-800">
                        সম্পন্ন: {eligibility.qualifyingDeliveredCount} / ৩টি
                      </span>
                    </div>
                    <div className="w-full bg-amber-200/60 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-amber-600 h-full transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            (eligibility.qualifyingDeliveredCount / 3) * 100
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-amber-800">
                      প্রথম ৩টি সফল ডেলিভারি সম্পন্ন হওয়ার পর ক্যাশ অন ডেলিভারি (COD) যোগ্যতা আনলক হবে। প্রযোজ্য ডেলিভারি চার্জ (ঢাকার ভেতরে ৳৮০, ঢাকার বাইরে ৳১৩০) কখনো ফ্রি হয় না।
                    </p>
                  </div>
                )}
              </div>

              {/* Blank Customer Delivery Fields */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      কাস্টমারের পূর্ণ নাম (Customer Full Name): *
                    </label>
                    <input
                      type="text"
                      value={customerFullName}
                      onChange={(e) => setCustomerFullName(e.target.value)}
                      placeholder="কাস্টমারের নাম লিখুন"
                      autoComplete="off"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 text-sm focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 block">
                      কাস্টমার মোবাইল নম্বর (Customer Mobile): *
                    </label>
                    <input
                      type="tel"
                      value={customerPhoneInput}
                      onChange={(e) => setCustomerPhoneInput(e.target.value)}
                      placeholder="017XXXXXXXX"
                      autoComplete="off"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 text-sm font-mono focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                    />
                  </div>
                </div>

                {/* 64 Districts & Upazilas / Thanas Searchable Selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <SearchableDistrictSelector
                    selectedDistrict={district}
                    onSelectDistrict={(d) => {
                      setDistrict(d);
                      const thanas = getThanasForDistrict(d);
                      if (thanas.length > 0) {
                        setThana(thanas[0]);
                      }
                    }}
                  />

                  <SearchableUpazilaThanaSelector
                    selectedDistrict={district}
                    selectedThana={thana}
                    onSelectThana={(t) => setThana(t)}
                  />
                </div>

                {/* Delivery Zone & Fee Indicator */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    ডেলিভারি এরিয়া:{' '}
                    <b>
                      {cartSummary.deliveryZone === 'inside_dhaka'
                        ? 'ঢাকার ভেতরে (Inside Dhaka)'
                        : 'ঢাকার বাইরে (Outside Dhaka)'}
                    </b>
                  </span>
                  <span className="font-bold text-slate-900">
                    ডেলিভারি চার্জ:{' '}
                    <span className="text-orange-600 font-black">৳{cartSummary.deliveryCharge}</span>
                  </span>
                </div>

                {/* Village / Area / Street */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    গ্রাম / এলাকা / রোড (Village / Area / Street):
                  </label>
                  <input
                    type="text"
                    value={villageArea}
                    onChange={(e) => setVillageArea(e.target.value)}
                    placeholder="যেমন: মিরপুর ১০, ব্লক সি, রোড ৫"
                    autoComplete="off"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 text-sm focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                  />
                </div>

                {/* Detailed Delivery Address */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    বিস্তারিত ডেলিভারি ঠিকানা (Detailed Delivery Address): *
                  </label>
                  <textarea
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="বাসা নং, ফ্ল্যাট, বাজার বা পরিচিত ল্যান্ডমার্ক লিখুন"
                    autoComplete="off"
                    className="w-full px-4 py-2 rounded-xl border border-slate-300 text-slate-900 text-sm focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                  />
                </div>

                {/* Optional Delivery Instructions */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    ডেলিভারি নির্দেশনা (Optional Delivery Instructions):
                  </label>
                  <input
                    type="text"
                    value={deliveryInstructions}
                    onChange={(e) => setDeliveryInstructions(e.target.value)}
                    placeholder="যেমন: ডেলিভারির আগে কাস্টমারকে কল দেবেন"
                    autoComplete="off"
                    className="w-full px-4 py-2 rounded-xl border border-slate-300 text-slate-900 text-sm focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none"
                  />
                </div>

                {/* REQUIREMENT 3: Customer Delivery Charge Collection Choice Immediately Below Delivery Address Fields */}
                <div className="p-4 rounded-2xl bg-orange-50/70 border-2 border-orange-200 space-y-3">
                  <div>
                    <label className="text-xs sm:text-sm font-black text-slate-900 block">
                      আপনি কি কাস্টমারের কাছ থেকে ডেলিভারি চার্জ নিয়েছেন? *
                    </label>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      ডেলিভারি চার্জ ({cartSummary.deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে ৳৮০' : 'ঢাকার বাইরে ৳১৩০'}) কাস্টমারের কাছ থেকে ইতিমধ্যে নিয়ে থাকলে &quot;হ্যাঁ — নিয়েছি&quot; এবং না নিয়ে থাকলে &quot;না — নেইনি&quot; নির্বাচন করুন।
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerDeliveryChargeCollected(true);
                        if (submissionError) setSubmissionError(null);
                      }}
                      className={`py-3 px-4 rounded-xl border-2 font-bold text-xs sm:text-sm flex items-center justify-between transition-all cursor-pointer ${
                        customerDeliveryChargeCollected === true
                          ? 'border-[#064E3B] bg-[#064E3B] text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-800 hover:border-emerald-600'
                      }`}
                    >
                      <span>হ্যাঁ — নিয়েছি</span>
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          customerDeliveryChargeCollected === true
                            ? 'border-white bg-emerald-500 text-white'
                            : 'border-slate-400'
                        }`}
                      >
                        {customerDeliveryChargeCollected === true && (
                          <Check className="w-3 h-3 stroke-[3]" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCustomerDeliveryChargeCollected(false);
                        if (submissionError) setSubmissionError(null);
                      }}
                      className={`py-3 px-4 rounded-xl border-2 font-bold text-xs sm:text-sm flex items-center justify-between transition-all cursor-pointer ${
                        customerDeliveryChargeCollected === false
                          ? 'border-orange-600 bg-orange-600 text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-800 hover:border-orange-500'
                      }`}
                    >
                      <span>না — নেইনি</span>
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          customerDeliveryChargeCollected === false
                            ? 'border-white bg-orange-500 text-white'
                            : 'border-slate-400'
                        }`}
                      >
                        {customerDeliveryChargeCollected === false && (
                          <Check className="w-3 h-3 stroke-[3]" />
                        )}
                      </span>
                    </button>
                  </div>

                  {customerDeliveryChargeCollected !== null && (
                    <div className="p-2.5 rounded-xl bg-white border border-orange-200/80 text-[11px] text-slate-700 leading-relaxed">
                      {cartSummary.isScenarioAAdminPrice ? (
                        <span>
                          ✓ আপনি নির্ধারিত মূল্যে (<b>৳{cartSummary.totalBaseCost}</b>) অর্ডার করছেন — অর্ডার সাবমিট করার পূর্বে প্রযোজ্য ডেলিভারি চার্জ (<b>৳{cartSummary.deliveryCharge}</b>) অগ্রিম পরিশোধ করা বাধ্যতামূলক। সর্বমোট অর্ডার অ্যামাউন্ট: <b>৳{cartSummary.totalBaseCost + cartSummary.deliveryCharge}</b>।
                        </span>
                      ) : customerDeliveryChargeCollected ? (
                        <span>
                          ✓ কাস্টমার থেকে আপনি ডেলিভারি চার্জ নিয়েছেন — কাস্টমারের ক্যাশ অন ডেলিভারি (COD) বিলে শুধুমাত্র পণ্যের বিক্রয়মূল্য (<b>৳{cartSummary.totalSellingSubtotal}</b>) যুক্ত হবে। আপনি স্টোরে ডেলিভারি চার্জ অগ্রিম পরিশোধ না করলে ডেলিভারির পর আপনার গ্রস লাভ থেকে ডেলিভারি চার্জ (<b>৳{cartSummary.deliveryCharge}</b>) সমন্বয় করা হবে।
                        </span>
                      ) : (
                        <span>
                          ✓ কাস্টমার থেকে আপনি ডেলিভারি চার্জ নেননি — কাস্টমারের প্রদেয় বিলে পণ্যের বিক্রয়মূল্য ও ডেলিভারি চার্জসহ মোট <b>৳{cartSummary.totalSellingSubtotal + cartSummary.deliveryCharge}</b> যুক্ত হয়েছে। আপনি স্টোরে ডেলিভারি চার্জ অগ্রিম পরিশোধ না করলে ডেলিভারির পর আপনার গ্রস লাভ থেকে ডেলিভারি চার্জ (<b>৳{cartSummary.deliveryCharge}</b>) সমন্বয় করা হবে।
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Navigation buttons */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(4)}
                  className="py-2.5 px-4 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-xs flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  পূর্ববর্তী ধাপ
                </button>

                <button
                  type="button"
                  onClick={handleProceedFromDeliveryForm}
                  className="py-3 px-6 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm flex items-center gap-2 shadow-xs cursor-pointer"
                >
                  {cartSummary.isScenarioAAdminPrice && (!deliveryTransactionId.trim() || !paymentConfirmedCheckbox)
                    ? `ডেলিভারি চার্জ পেমেন্ট করুন (৳${cartSummary.deliveryCharge})`
                    : 'পরবর্তী ধাপে যান (অর্ডার রিভিউ)'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 6: Final Order Summary & Confirmation */}
          {currentStep === 6 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  চূড়ান্ত অর্ডার পর্যালোচনা ও কনফার্মেশন
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  সকল পণ্য, কাস্টমারের ঠিকানা এবং পেমেন্ট তথ্য যাচাই করে &quot;অর্ডার কনফার্ম করুন&quot; বাটনে ক্লিক করুন।
                </p>
              </div>

              {/* Receipt Summary Card */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-xs">
                <div className="bg-slate-50 p-4 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    পণ্যসমূহ ({cartSummary.totalItemsCount}টি আইটেম, মোট {cartSummary.totalQuantity} পিস)
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    পণ্য সাবটোটাল: {formatBdtPrice(cartSummary.totalSellingSubtotal)}
                  </span>
                </div>

                {/* Items in summary */}
                <div className="p-4 space-y-3 divide-y divide-slate-100">
                  {cartItems.map((item, i) => (
                    <div key={i} className="flex items-center justify-between pt-2 first:pt-0 gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 shrink-0 border">
                          <SmartImage
                            src={item.colorImage || item.productImageUrl || item.mainImage}
                            alt={`${item.productName} - ${item.selectedColor}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <h5 className="text-xs font-bold text-slate-900 line-clamp-1">
                            {item.productName}
                          </h5>
                          <span className="text-[11px] text-slate-500 block">
                            রঙ: <b className="text-slate-800">{item.selectedColor}</b> • সাইজ:{' '}
                            <b className="text-slate-800">{item.selectedSize}</b> • পরিমাণ:{' '}
                            <b className="text-emerald-700">{item.quantity} পিস</b> × ৳
                            {item.sellingPricePerUnitBdt}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono block">
                            ID: {item.productId} • SKU: {item.productSku}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-slate-900 shrink-0">
                        {formatBdtPrice(item.itemTotalBdt)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Clean Order Pricing Breakdown (Never-Free Delivery Charge & Profit Settlement Policy) */}
                <div className="bg-slate-50 p-4 border-t border-slate-200 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>কাস্টমার থেকে ডেলিভারি চার্জ নেওয়া হয়েছে কি:</span>
                    <span className="font-bold text-slate-900">
                      {customerDeliveryChargeCollected ? 'হ্যাঁ — নিয়েছি' : 'না — নেইনি'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span>পণ্যের মোট মূল্য:</span>
                    <span className="font-bold text-slate-900 font-mono-price">
                      {formatBdtPrice(cartSummary.totalBaseCost)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span>পণ্যের মোট বিক্রয়মূল্য (Selling Price):</span>
                    <span className="font-bold text-slate-900 font-mono-price text-sm">
                      {formatBdtPrice(cartSummary.totalSellingSubtotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      কুরিয়ার ডেলিভারি চার্জ (
                      {cartSummary.deliveryZone === 'inside_dhaka'
                        ? 'ঢাকার ভেতরে'
                        : 'ঢাকার বাইরে'}
                      ):
                    </span>
                    <span className="font-semibold text-slate-900 font-mono-price">
                      ৳{cartSummary.deliveryCharge}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-sm">
                    <span className="font-bold text-slate-900">
                      {cartSummary.isScenarioAAdminPrice
                        ? 'সর্বমোট অর্ডার অ্যামাউন্ট (পণ্যের মূল্য + ডেলিভারি চার্জ):'
                        : 'সর্বমোট কাস্টমার প্রদেয় বিল (Cash on Delivery):'}
                    </span>
                    <span className="font-black text-lg text-slate-900 font-mono-price">
                      {formatBdtPrice(cartSummary.customerPayableTotal)}
                    </span>
                  </div>

                  {/* Advance Delivery Charge Payment Box */}
                  <div className="p-3.5 rounded-xl bg-orange-50/90 border border-orange-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-bold text-orange-950 block">
                          প্রযোজ্য ডেলিভারি চার্জ (Applicable Delivery Charge):
                        </span>
                        <span className="text-[11px] text-orange-700">
                          {cartSummary.isScenarioAAdminPrice
                            ? 'নির্ধারিত মূল্যে অর্ডারের ক্ষেত্রে অর্ডার সাবমিট করার পূর্বেই ডেলিভারি চার্জ পরিশোধ করা বাধ্যতামূলক।'
                            : 'প্রফিটসহ অর্ডারে অগ্রিম ডেলিভারি চার্জ পেমেন্ট ঐচ্ছিক (অগ্রিম না দিলে ডেলিভারির পর লাভ থেকে সমন্বয় হবে)।'}
                        </span>
                      </div>
                      <span className="text-base font-black text-orange-700 font-mono-price">
                        ৳{cartSummary.deliveryCharge}
                      </span>
                    </div>

                    {deliveryTransactionId && paymentConfirmedCheckbox && (
                      <div className="pt-2 border-t border-orange-200 flex flex-wrap items-center justify-between gap-1 text-[11px] text-orange-900">
                        <span>
                          পেমেন্ট মাধ্যম: <b className="uppercase">{selectedPaymentMethod}</b> (পরিশোধিত)
                        </span>
                        <span className="font-mono font-bold">
                          TrxID: {deliveryTransactionId.toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-emerald-100/70 text-emerald-900 rounded-xl space-y-1 text-xs mt-1">
                    <div className="flex items-center justify-between font-bold">
                      <span>আপনার গ্রস রিসেলার লাভ (Gross Profit):</span>
                      <span className="text-sm font-black text-emerald-700 font-mono-price">
                        +{formatBdtPrice(cartSummary.totalProfit)}
                      </span>
                    </div>
                    {cartSummary.isScenarioAAdminPrice ? (
                      <p className="text-[11px] text-emerald-800">
                        নির্ধারিত মূল্যে অর্ডারে গ্রস লাভ ৳০ (ওয়ালেটে ৳০ প্রফিট যুক্ত হবে)।
                      </p>
                    ) : (
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        {deliveryTransactionId && paymentConfirmedCheckbox
                          ? `ডেলিভারি চার্জ অগ্রিম পরিশোধিত থাকায় ডেলিভারি সম্পন্ন হলে সম্পূর্ণ গ্রস লাভ ৳${cartSummary.totalProfit} আপনার ওয়ালেটে যুক্ত হবে।`
                          : `ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) স্টোরে অগ্রিম পরিশোধ না করলে ডেলিভারি সম্পন্ন হওয়ার পর গ্রস লাভ (৳${cartSummary.totalProfit}) থেকে ৳${cartSummary.deliveryCharge} বাদ দিয়ে নিট লাভ ৳${Math.max(0, cartSummary.totalProfit - cartSummary.deliveryCharge)} ওয়ালেটে ক্রেডিট হবে।`}
                      </p>
                    )}
                  </div>
                </div>

                {/* Delivery Recipient Info Card */}
                <div className="p-4 border-t border-slate-200 bg-white space-y-1.5 text-xs">
                  <span className="text-slate-500 font-bold block mb-1">
                    কাস্টমার ডেলিভারি বিবরণ:
                  </span>
                  <div className="text-slate-800">
                    <b>নাম:</b> {customerFullName} • <b>মোবাইল:</b> {customerPhoneInput}
                  </div>
                  <div className="text-slate-800">
                    <b>ঠিকানা:</b> {villageArea ? `${villageArea}, ` : ''}
                    {deliveryAddress}, {thana}, {district}
                  </div>
                  {deliveryInstructions && (
                    <div className="text-slate-600 italic">
                      <b>নির্দেশনা:</b> &quot;{deliveryInstructions}&quot;
                    </div>
                  )}
                </div>
              </div>

              {/* Confirm Order Buttons */}
              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCurrentStep(5)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto py-3 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  সংশোধন করুন
                </button>

                <button
                  type="button"
                  onClick={() => setShowDeliveryPaymentPopup(true)}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto py-3 px-4 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  {deliveryTransactionId ? 'ডেলিভারি চার্জ পেমেন্ট পরিবর্তন' : 'ডেলিভারি চার্জ পেমেন্ট করুন'}
                </button>

                <button
                  type="button"
                  onClick={handleConfirmOrder}
                  disabled={isSubmitting || cartSummary.unavailableItemsCount > 0}
                  className="w-full sm:flex-1 py-3.5 px-6 rounded-xl bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-black text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      অর্ডার প্রসেস হচ্ছে...
                    </>
                  ) : (
                    <>
                      <Check className="w-5 h-5" />
                      অর্ডার কনফার্ম করুন
                    </>
                  )}
                </button>
              </div>
            </div>
          )}


        </div>

        {/* MANDATORY bKASH / NAGAD ADVANCE DELIVERY CHARGE PAYMENT POPUP */}
        {showDeliveryPaymentPopup && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs"
            onClick={(e) => {
              e.stopPropagation();
              setShowDeliveryPaymentPopup(false);
            }}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Popup Header */}
              <div className="bg-[#064E3B] text-white px-5 py-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-amber-300" />
                  <h3 className="text-base font-bold">
                    ডেলিভারি চার্জ অগ্রিম পরিশোধ
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowDeliveryPaymentPopup(false);
                  }}
                  className="text-white/90 hover:text-white hover:bg-white/15 p-1.5 rounded-lg cursor-pointer"
                  aria-label="পেমেন্ট পপআপ বন্ধ করুন"
                  title="বন্ধ করুন (Close)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
                {paymentPopupError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{paymentPopupError}</span>
                  </div>
                )}

                {/* Explanatory Policy Banner */}
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-amber-900">
                    <Truck className="w-4 h-4 text-amber-600" />
                    <span>ডেলিভারি চার্জ অগ্রিম পেমেন্ট</span>
                  </div>
                  <p className="leading-relaxed text-[11.5px]">
                    {cartSummary.isScenarioAAdminPrice
                      ? `নির্ধারিত মূল্যে (৳${cartSummary.totalBaseCost}) অর্ডার সাবমিট করার পূর্বে প্রযোজ্য ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) অগ্রিম পরিশোধ করা বাধ্যতামূলক। মোট অর্ডার মূল্য: ৳${cartSummary.totalBaseCost + cartSummary.deliveryCharge}।`
                      : `আপনি প্রযোজ্য ডেলিভারি চার্জ (৳${cartSummary.deliveryCharge}) এখন অগ্রিম পরিশোধ করলে ডেলিভারির পর আপনার গ্রস লাভ (৳${cartSummary.totalProfit}) থেকে কোনো ডেলিভারি চার্জ কাটা হবে না।`}
                  </p>
                </div>

                {/* Delivery Charge Fee Card */}
                <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-700">
                    <span>ডেলিভারি এলাকা:</span>
                    <span className="font-bold text-slate-900">
                      {district} ({cartSummary.deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে'})
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#064E3B] text-white flex items-center justify-between font-bold">
                    <span>অগ্রিম প্রদেয় ডেলিভারি চার্জ:</span>
                    <span className="text-lg font-black font-mono-price text-amber-300">
                      ৳{cartSummary.deliveryCharge}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-2">
                    পেমেন্ট মাধ্যম নির্বাচন করুন:
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {paymentGateways.map((gw) => {
                      const isSelected =
                        selectedPaymentMethod.toLowerCase() === gw.type.toLowerCase();
                      return (
                        <button
                          key={gw.id}
                          type="button"
                          onClick={() => setSelectedPaymentMethod(gw.type)}
                          className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center justify-between ${
                            isSelected
                              ? 'border-[#064E3B] bg-emerald-50/70 text-[#064E3B]'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <span className="text-xs font-black block">{gw.name}</span>
                            <span className="text-[10px] text-slate-500">
                              {gw.merchantType === 'personal'
                                ? 'পার্সোনাল'
                                : gw.merchantType === 'agent'
                                ? 'এজেন্ট'
                                : gw.merchantType === 'merchant'
                                ? 'মার্চেন্ট / পেমেন্ট'
                                : 'পেমেন্ট নম্বর'}
                            </span>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-[#064E3B]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-900 text-white space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2">
                    <span className="text-xs font-bold text-slate-300">
                      {formatPaymentNumberTypeLabel(activeGateway.type, activeGateway.merchantType)}:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-black text-base text-amber-300">
                        {activeGateway.merchantNumber || 'নম্বর শীঘ্রই দেওয়া হবে'}
                      </span>
                      {activeGateway.merchantNumber && (
                        <button
                          type="button"
                          onClick={() => {
                            if (navigator?.clipboard?.writeText) {
                              void navigator.clipboard
                                .writeText(activeGateway.merchantNumber || '')
                                .catch(() => {});
                            }
                            setCopiedMerchantNumber(true);
                            setTimeout(() => setCopiedMerchantNumber(false), 2000);
                          }}
                          className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          {copiedMerchantNumber ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              <span>কপি হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>কপি</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {formatPaymentInstructionText(activeGateway.type, activeGateway.merchantType)}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-800 block">
                    Transaction ID (TrxID) *
                  </label>
                  <input
                    type="text"
                    value={deliveryTransactionId}
                    onChange={(e) => setDeliveryTransactionId(e.target.value.toUpperCase())}
                    placeholder="যেমন: BKA8492XYZ"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-bold text-slate-900 uppercase focus:ring-2 focus:ring-emerald-600 outline-none"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paymentConfirmedCheckbox}
                    onChange={(e) => setPaymentConfirmedCheckbox(e.target.checked)}
                    className="w-4 h-4 mt-0.5 text-emerald-700 rounded border-slate-300"
                  />
                  <span className="text-xs font-semibold text-slate-800 leading-snug select-none">
                    আমি ৳{cartSummary.deliveryCharge} ডেলিভারি চার্জ পরিশোধ করেছি এবং সঠিক Transaction ID প্রদান করেছি।
                  </span>
                </label>

                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowDeliveryPaymentPopup(false)}
                    className="py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    বাতিল করুন
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeliveryChargePopup}
                    className="py-2.5 px-4 rounded-xl bg-[#064E3B] hover:bg-emerald-900 text-white font-bold text-xs cursor-pointer shadow-sm"
                  >
                    পেমেন্ট নিশ্চিত করুন
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
