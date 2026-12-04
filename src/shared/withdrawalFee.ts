/**
 * Al Fatiha Dropshipping Platform — Unified Main Wallet Withdrawal Fee Rules
 *
 * Exact integer-poisha accounting (1 BDT = 100 poisha):
 * - Minimum withdrawal amount: ৳50 (5,000 poisha)
 * - Maximum withdrawal amount: Unlimited (bounded only by available Main Wallet balance and safe system bounds)
 * - Company withdrawal fee:
 *   - amount <= ৳5,000 (500,000 poisha) -> 2% fee (half-up rounded in integer poisha)
 *   - amount >  ৳5,000 (500,000 poisha) -> 0% fee (FREE)
 * - Applies uniformly to ALL Main Wallet funds regardless of earning source
 *   (Micro Job earnings, Product sales profits, Affiliate commissions, etc.).
 */

export const MAIN_WALLET_MIN_WITHDRAWAL_BDT = 50;
export const WITHDRAWAL_MIN_AMOUNT_BDT = MAIN_WALLET_MIN_WITHDRAWAL_BDT;
export const MAIN_WALLET_MIN_WITHDRAWAL_POISHA = MAIN_WALLET_MIN_WITHDRAWAL_BDT * 100; // 5,000 poisha
export const MAIN_WALLET_FEE_THRESHOLD_BDT = 5_000;
export const WITHDRAWAL_FEE_THRESHOLD_BDT = MAIN_WALLET_FEE_THRESHOLD_BDT;
export const MAIN_WALLET_FEE_THRESHOLD_POISHA = MAIN_WALLET_FEE_THRESHOLD_BDT * 100; // 500,000 poisha
export const MAIN_WALLET_FEE_PERCENT_UP_TO_THRESHOLD = 2;
export const MAIN_WALLET_SAFE_SYSTEM_MAX_BDT = 10_000_000; // Safe ledger ceiling matching Firestore numeric guard

export interface WithdrawalFeeBreakdown {
  ok: boolean;
  errorCode?:
    | 'INVALID_AMOUNT'
    | 'BELOW_MINIMUM_WITHDRAWAL'
    | 'EXCEEDS_SAFE_SYSTEM_LIMIT'
    | 'INSUFFICIENT_BALANCE'
    | 'INVALID_NET_AMOUNT';
  errorMessageBn?: string;
  errorMessageEn?: string;
  requestedAmountPoisha: number;
  feePoisha: number;
  netAmountPoisha: number;
  requestedAmountBdt: number;
  totalDeductedBdt: number;
  feeBdt: number;
  netAmountBdt: number;
  feePercent: 0 | 2;
  isFeeWaived: boolean;
  feeWaived: boolean;
}

export function parseWithdrawalBdtToPoisha(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const text =
    typeof raw === 'number'
      ? Number.isFinite(raw)
        ? raw.toString()
        : ''
      : String(raw);
  const cleaned = text.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = Number.parseInt(match[1], 10);
  const frac = Number.parseInt((match[2] || '').padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null;
  const poisha = whole * 100 + frac;
  return Number.isSafeInteger(poisha) ? poisha : null;
}

export function poishaToRoundedBdt(poisha: number): number {
  const safe = Math.trunc(Number(poisha) || 0);
  return Math.round(safe) / 100;
}

/**
 * Calculates the exact Main Wallet withdrawal fee and net payout in integer poisha.
 * Server-authoritative and safe for client preview as well.
 */
export function calculateWithdrawalFeeBreakdown(
  rawAmountBdt: number | string,
  options?: {
    availableBalanceBdt?: number;
  }
): WithdrawalFeeBreakdown {
  const requestedAmountPoisha = parseWithdrawalBdtToPoisha(rawAmountBdt);

  const fail = (
    errorCode: NonNullable<WithdrawalFeeBreakdown['errorCode']>,
    errorMessageBn: string,
    errorMessageEn: string,
    amountPoisha = 0
  ): WithdrawalFeeBreakdown => {
    const safeAmount = Math.max(0, Math.trunc(amountPoisha));
    const isWaived = safeAmount > MAIN_WALLET_FEE_THRESHOLD_POISHA;
    const feePercent: 0 | 2 = isWaived ? 0 : MAIN_WALLET_FEE_PERCENT_UP_TO_THRESHOLD;
    const feePoisha =
      safeAmount > 0 && !isWaived
        ? Math.floor((safeAmount * MAIN_WALLET_FEE_PERCENT_UP_TO_THRESHOLD + 50) / 100)
        : 0;
    const netAmountPoisha = Math.max(0, safeAmount - feePoisha);
    return {
      ok: false,
      errorCode,
      errorMessageBn,
      errorMessageEn,
      requestedAmountPoisha: safeAmount,
      feePoisha,
      netAmountPoisha,
      requestedAmountBdt: poishaToRoundedBdt(safeAmount),
      totalDeductedBdt: poishaToRoundedBdt(safeAmount),
      feeBdt: poishaToRoundedBdt(feePoisha),
      netAmountBdt: poishaToRoundedBdt(netAmountPoisha),
      feePercent,
      isFeeWaived: isWaived,
      feeWaived: isWaived,
    };
  };

  if (requestedAmountPoisha === null || requestedAmountPoisha <= 0) {
    return fail(
      'INVALID_AMOUNT',
      'অনুগ্রহ করে সঠিক ও ধনাত্মক উত্তোলনের পরিমাণ (৳) লিখুন।',
      'Please enter a valid positive withdrawal amount.'
    );
  }

  if (requestedAmountPoisha < MAIN_WALLET_MIN_WITHDRAWAL_POISHA) {
    return fail(
      'BELOW_MINIMUM_WITHDRAWAL',
      `সর্বনিম্ন উত্তোলনযোগ্য পরিমাণ হলো ৳${MAIN_WALLET_MIN_WITHDRAWAL_BDT}।`,
      `Minimum withdrawal amount is ৳${MAIN_WALLET_MIN_WITHDRAWAL_BDT}.`,
      requestedAmountPoisha
    );
  }

  if (requestedAmountPoisha > MAIN_WALLET_SAFE_SYSTEM_MAX_BDT * 100) {
    return fail(
      'EXCEEDS_SAFE_SYSTEM_LIMIT',
      `একক অনুরোধে সর্বোচ্চ নিরাপদ সীমা ৳${MAIN_WALLET_SAFE_SYSTEM_MAX_BDT.toLocaleString('en-US')}।`,
      `Single withdrawal request exceeds safe system limit of ৳${MAIN_WALLET_SAFE_SYSTEM_MAX_BDT.toLocaleString('en-US')}.`,
      requestedAmountPoisha
    );
  }

  if (
    typeof options?.availableBalanceBdt === 'number' &&
    Number.isFinite(options.availableBalanceBdt)
  ) {
    const availablePoisha = Math.round(Math.max(0, options.availableBalanceBdt) * 100);
    if (requestedAmountPoisha > availablePoisha) {
      return fail(
        'INSUFFICIENT_BALANCE',
        `আপনার মেইন ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই। বর্তমান ব্যালেন্স: ৳${poishaToRoundedBdt(availablePoisha).toFixed(2)}, অনুরোধকৃত: ৳${poishaToRoundedBdt(requestedAmountPoisha).toFixed(2)}।`,
        'Insufficient available balance in Main Wallet.',
        requestedAmountPoisha
      );
    }
  }

  const isFeeWaived = requestedAmountPoisha > MAIN_WALLET_FEE_THRESHOLD_POISHA;
  const feePercent: 0 | 2 = isFeeWaived ? 0 : MAIN_WALLET_FEE_PERCENT_UP_TO_THRESHOLD;
  const feePoisha = isFeeWaived
    ? 0
    : Math.floor((requestedAmountPoisha * MAIN_WALLET_FEE_PERCENT_UP_TO_THRESHOLD + 50) / 100);
  const netAmountPoisha = requestedAmountPoisha - feePoisha;

  if (netAmountPoisha <= 0) {
    return fail(
      'INVALID_NET_AMOUNT',
      'উত্তোলনের চূড়ান্ত প্রাপ্য পরিমাণ শূন্যের বেশি হতে হবে।',
      'Final net withdrawal amount must be greater than zero.',
      requestedAmountPoisha
    );
  }

  return {
    ok: true,
    requestedAmountPoisha,
    feePoisha,
    netAmountPoisha,
    requestedAmountBdt: poishaToRoundedBdt(requestedAmountPoisha),
    totalDeductedBdt: poishaToRoundedBdt(requestedAmountPoisha),
    feeBdt: poishaToRoundedBdt(feePoisha),
    netAmountBdt: poishaToRoundedBdt(netAmountPoisha),
    feePercent,
    isFeeWaived,
    feeWaived: isFeeWaived,
  };
}
