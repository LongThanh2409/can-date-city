import type { DateRecord, UserRole } from '../types'

/** Shown on the table and printed on the sheet next to a product an admin hid from Sale. */
export const HIDDEN_FROM_SALE_LABEL = 'ẨN VỚI SALE'

/** Sale accounts never see a record an admin hid from Sale; admins and viewers see everything. */
export function recordsVisibleTo<T extends Pick<DateRecord, 'hiddenFromSale'>>(records: T[], role: UserRole): T[] {
  return role === 'sale' ? records.filter((record) => !record.hiddenFromSale) : records
}
