import { daysBetween } from '../lib/date'

/**
 * Reference % date the business uses: (HSD − days since production − 2) / HSD × 100,
 * counted on the day the near-date list is entered (the chat date).
 * The "− 2" matches the team's own figures: 1/12 NSX, 50 days, counted 1/12 → 96%; 1/11 NSX, 100 days, counted 1/12 → 68%.
 * Null when the product has no shelf life or the production date is not filled in yet.
 */
export function referenceDatePercent(productionDate: string, countedOn: string, shelfLifeDays?: number | null): number | null {
  if (!shelfLifeDays || !Number.isFinite(shelfLifeDays) || shelfLifeDays <= 0) return null
  const elapsed = daysBetween(productionDate, countedOn)
  if (!Number.isFinite(elapsed)) return null
  return Math.round(((shelfLifeDays - elapsed - 2) / shelfLifeDays) * 10_000) / 100
}

/** At most two decimals, Vietnamese comma: 68 → "68", 49.32 → "49,32". */
export function formatReferencePercent(value: number): string {
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}

/** Shelf life must be a whole number of days above 0; empty is allowed. */
export function validateShelfLifeDays(value?: number | null): string | undefined {
  if (value === undefined || value === null) return undefined
  return Number.isInteger(value) && value > 0 ? undefined : 'HSD phải là số ngày nguyên lớn hơn 0 hoặc để trống.'
}

/** Above this entered % the lot is too fresh: rounding the % by one point moves the estimate by weeks. */
export const ESTIMATE_MAX_PERCENT = 90
/** Entered % further than this from the reference % gets a warning. */
export const REFERENCE_TOLERANCE = 3

/**
 * Shelf life worked back from an entered % date: HSD = (days since production + 2) / (1 − % / 100), in whole days.
 * Null when the % is missing or above {@link ESTIMATE_MAX_PERCENT}, or the production date is missing or after the counted day.
 */
export function estimateShelfLifeDays(productionDate: string, countedOn: string, datePercent: number): number | null {
  if (!Number.isFinite(datePercent) || datePercent > ESTIMATE_MAX_PERCENT) return null
  const elapsed = daysBetween(productionDate, countedOn)
  if (!Number.isFinite(elapsed) || elapsed < 0) return null
  const days = Math.round((elapsed + 2) / (1 - datePercent / 100))
  return days > 0 ? days : null
}

/** Points between the entered % and the reference %, when it is more than {@link REFERENCE_TOLERANCE}; otherwise null. */
export function referenceDeviation(enteredPercent: number, referencePercent: number | null): number | null {
  if (referencePercent === null || !Number.isFinite(enteredPercent)) return null
  const deviation = Math.round(Math.abs(enteredPercent - referencePercent) * 100) / 100
  return deviation > REFERENCE_TOLERANCE ? deviation : null
}
