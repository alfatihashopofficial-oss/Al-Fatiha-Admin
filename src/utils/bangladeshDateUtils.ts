/**
 * Bangladesh Local Date & Time Handling Utilities (BST / UTC+6 / Asia/Dhaka)
 * --------------------------------------------------------------------------
 * Ensures consistent Bangladesh standard date and time evaluation across
 * order filtering, sales dashboards, and reporting without timezone skew.
 */

const BST_OFFSET_MS = 6 * 60 * 60 * 1000; // UTC + 6 hours (BST has no DST)

/**
 * Returns a Date object shifted into Bangladesh Standard Time (UTC+6).
 */
export function getBstShiftedDate(dateOrIso?: string | Date | number): Date {
  const base = dateOrIso ? new Date(dateOrIso) : new Date();
  if (isNaN(base.getTime())) {
    return new Date();
  }
  // Use UTC timestamp + 6 hours
  return new Date(base.getTime() + BST_OFFSET_MS);
}

/**
 * Returns 'YYYY-MM-DD' formatted date string in Bangladesh Standard Time.
 */
export function toBangladeshDateString(dateOrIso?: string | Date | number): string {
  try {
    const base = dateOrIso ? new Date(dateOrIso) : new Date();
    if (isNaN(base.getTime())) return '';
    // Format via Intl with Asia/Dhaka
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(base); // 'YYYY-MM-DD'
  } catch {
    // Pure mathematical fallback with UTC+6
    const bst = getBstShiftedDate(dateOrIso);
    const y = bst.getUTCFullYear();
    const m = String(bst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(bst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

/**
 * Today's date string in Bangladesh ('YYYY-MM-DD').
 */
export function getBangladeshTodayDateString(): string {
  return toBangladeshDateString(new Date());
}

/**
 * Yesterday's date string in Bangladesh ('YYYY-MM-DD').
 */
export function getBangladeshYesterdayDateString(): string {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  return toBangladeshDateString(yesterday);
}

/**
 * Returns 'YYYY-MM-DD' for N days ago in Bangladesh time.
 */
export function getBangladeshNDaysAgoDateString(daysAgo: number): string {
  const now = new Date();
  const past = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  return toBangladeshDateString(past);
}

/**
 * Returns the Bangladesh calendar year (e.g. 2026).
 */
export function getBangladeshYear(dateOrIso?: string | Date | number): number {
  const ymd = toBangladeshDateString(dateOrIso);
  const parts = ymd.split('-');
  return Number(parts[0]) || new Date().getFullYear();
}

/**
 * Returns the Bangladesh calendar month (1 to 12).
 */
export function getBangladeshMonth(dateOrIso?: string | Date | number): number {
  const ymd = toBangladeshDateString(dateOrIso);
  const parts = ymd.split('-');
  return Number(parts[1]) || new Date().getMonth() + 1;
}

/**
 * Returns 'YYYY-MM' in Bangladesh time.
 */
export function getBangladeshYearMonth(dateOrIso?: string | Date | number): string {
  const ymd = toBangladeshDateString(dateOrIso);
  const parts = ymd.split('-');
  return `${parts[0]}-${parts[1]}`;
}

/**
 * Checks whether an order's creation ISO string falls on a specific BST day ('YYYY-MM-DD').
 */
export function isOrderOnBstDay(orderIsoDate: string, targetDayYmd: string): boolean {
  if (!orderIsoDate || !targetDayYmd) return false;
  return toBangladeshDateString(orderIsoDate) === targetDayYmd;
}

/**
 * Checks whether an order's creation ISO string falls in a specific BST calendar month.
 */
export function isOrderInBstMonth(
  orderIsoDate: string,
  year: number,
  month: number
): boolean {
  if (!orderIsoDate) return false;
  const orderYear = getBangladeshYear(orderIsoDate);
  const orderMonth = getBangladeshMonth(orderIsoDate);
  return orderYear === year && orderMonth === month;
}

/**
 * Checks whether an order's creation ISO string falls in a specific BST calendar year.
 */
export function isOrderInBstYear(orderIsoDate: string, year: number): boolean {
  if (!orderIsoDate) return false;
  return getBangladeshYear(orderIsoDate) === year;
}

/**
 * Checks whether an order falls within a [startDateYmd, endDateYmd] range (inclusive).
 */
export function isOrderInBstDateRange(
  orderIsoDate: string,
  startDateYmd: string,
  endDateYmd: string
): boolean {
  if (!orderIsoDate) return false;
  const orderYmd = toBangladeshDateString(orderIsoDate);
  if (!orderYmd) return false;
  if (startDateYmd && orderYmd < startDateYmd) return false;
  if (endDateYmd && orderYmd > endDateYmd) return false;
  return true;
}

/**
 * Formats date-time in Bangladesh local format.
 */
export function formatBstDateTime(
  dateOrIso: string | Date | number,
  isBangla = true
): string {
  try {
    const base = new Date(dateOrIso);
    if (isNaN(base.getTime())) return String(dateOrIso || '');
    return base.toLocaleString(isBangla ? 'bn-BD' : 'en-US', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(dateOrIso || '');
  }
}

/**
 * Formats a short date in Bangladesh local format.
 */
export function formatBstDateShort(
  dateOrIso: string | Date | number,
  isBangla = true
): string {
  try {
    const base = new Date(dateOrIso);
    if (isNaN(base.getTime())) return String(dateOrIso || '');
    return base.toLocaleDateString(isBangla ? 'bn-BD' : 'en-US', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  } catch {
    return toBangladeshDateString(dateOrIso);
  }
}
