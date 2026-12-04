import { OrderRecord } from '../types/commerce';
import { calculateOrderProfitSettlementBreakdown } from '../services/orderSystemService';

export interface OrderFinancialSummary {
  isDelivered: boolean;
  isCancelled: boolean;
  isReturned: boolean;
  isCancelledOrReturned: boolean;
  isRunning: boolean;
  /** Actual settled net profit credited to wallet (strictly 0 for cancelled, returned, or un-delivered orders) */
  actualSettledProfitBdt: number;
  /** Estimated net profit after delivery charge deduction if currently in-flight order delivers successfully */
  expectedNetProfitBdt: number;
  /** Gross profit (selling price subtotal - base cost) */
  grossProfitBdt: number;
  /** Applicable unpaid delivery charge to deduct upon delivery settlement */
  deliveryChargeDeductionBdt: number;
  /** Company base cost total */
  orderBasePriceTotal: number;
  /** Reseller selling price total */
  orderSellingPriceTotal: number;
  /** Per-unit base price */
  unitBasePriceBdt: number;
  /** Per-unit selling price */
  unitSellingPriceBdt: number;
}

/**
 * Calculates verified reseller financial and profit settlement metrics for any order.
 * Strictly adheres to the rule that only delivered orders produce actual settled profit.
 */
export function getOrderFinancialSummary(order: OrderRecord): OrderFinancialSummary {
  const breakdown = calculateOrderProfitSettlementBreakdown(order);
  const isDelivered = order.status === 'delivered';
  const isCancelled = order.status === 'cancelled';
  const isReturned = order.status === 'returned';
  const isRunning = !isDelivered && !isCancelled && !isReturned;

  // Actual settled profit is strictly available ONLY for delivered orders
  const actualSettledProfitBdt = isDelivered
    ? typeof order.netProfitCreditedBdt === 'number'
      ? Math.max(0, Math.round(order.netProfitCreditedBdt))
      : breakdown.finalWalletCreditBdt
    : 0;

  // In-flight expected net profit if order delivers successfully
  const expectedNetProfitBdt = isRunning
    ? breakdown.profitAfterDeliveryDeductionBdt
    : 0;

  const grossProfitBdt = breakdown.grossProfitBdt;
  const deliveryChargeDeductionBdt = breakdown.deliveryChargeDeductionBdt;

  const qty = Math.max(1, Math.round(Number(order.quantity) || 1));
  const unitBasePriceBdt = Math.max(0, Math.round(Number(order.basePricePerUnitBdt) || 0));
  const unitSellingPriceBdt = Math.max(
    unitBasePriceBdt,
    Math.round(Number(order.sellingPricePerUnitBdt) || unitBasePriceBdt)
  );

  const orderBasePriceTotal =
    Number(order.productBaseCostBdt || 0) > 0
      ? Math.round(Number(order.productBaseCostBdt))
      : unitBasePriceBdt * qty;

  const orderSellingPriceTotal =
    Number(order.quantitySubtotalBdt || 0) > 0
      ? Math.round(Number(order.quantitySubtotalBdt))
      : unitSellingPriceBdt * qty;

  return {
    isDelivered,
    isCancelled,
    isReturned,
    isCancelledOrReturned: isCancelled || isReturned,
    isRunning,
    actualSettledProfitBdt,
    expectedNetProfitBdt,
    grossProfitBdt,
    deliveryChargeDeductionBdt,
    orderBasePriceTotal,
    orderSellingPriceTotal,
    unitBasePriceBdt,
    unitSellingPriceBdt,
  };
}
