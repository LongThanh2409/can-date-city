import { describe, expect, it } from 'vitest'
import { estimateShelfLifeDays, formatReferencePercent, referenceDatePercent, referenceDeviation, validateShelfLifeDays } from './shelfLife'

describe('referenceDatePercent', () => {
  it('khớp hai ví dụ do người dùng đưa ra', () => {
    expect(referenceDatePercent('2026-12-01', '2026-12-01', 50)).toBe(96)
    expect(referenceDatePercent('2026-11-01', '2026-12-01', 100)).toBe(68)
  })

  it('giữ tối đa 2 chữ số thập phân', () => {
    expect(referenceDatePercent('2026-06-01', '2026-12-01', 365)).toBe(49.32)
  })

  it('vẫn trả về số 0 hoặc âm khi đã hết date', () => {
    expect(referenceDatePercent('2026-11-03', '2026-12-01', 30)).toBe(0)
    expect(referenceDatePercent('2026-10-01', '2026-12-01', 30)).toBe(-110)
  })

  it('không tính khi thiếu HSD hoặc ngày sản xuất', () => {
    expect(referenceDatePercent('2026-11-01', '2026-12-01', undefined)).toBeNull()
    expect(referenceDatePercent('2026-11-01', '2026-12-01', null)).toBeNull()
    expect(referenceDatePercent('2026-11-01', '2026-12-01', 0)).toBeNull()
    expect(referenceDatePercent('', '2026-12-01', 100)).toBeNull()
  })
})

describe('formatReferencePercent', () => {
  it('dùng dấu phẩy thập phân và bỏ số 0 thừa', () => {
    expect(formatReferencePercent(68)).toBe('68')
    expect(formatReferencePercent(49.32)).toBe('49,32')
    expect(formatReferencePercent(-3.5)).toBe('-3,5')
  })
})

describe('validateShelfLifeDays', () => {
  it('cho phép để trống hoặc số nguyên dương', () => {
    expect(validateShelfLifeDays(undefined)).toBeUndefined()
    expect(validateShelfLifeDays(null)).toBeUndefined()
    expect(validateShelfLifeDays(180)).toBeUndefined()
    expect(validateShelfLifeDays(0)).toBeDefined()
    expect(validateShelfLifeDays(12.5)).toBeDefined()
  })
})

describe('estimateShelfLifeDays', () => {
  it('tính ngược ra đúng HSD từ ví dụ của người dùng', () => {
    expect(estimateShelfLifeDays('2026-11-01', '2026-12-01', 68)).toBe(100)
    expect(estimateShelfLifeDays('2026-06-01', '2026-12-01', 49.32)).toBe(365)
  })

  it('làm tròn ra số ngày nguyên', () => {
    expect(estimateShelfLifeDays('2026-11-01', '2026-12-01', 69)).toBe(103)
  })

  it('không ước tính khi hàng còn quá mới hoặc thiếu dữ liệu', () => {
    expect(estimateShelfLifeDays('2026-12-01', '2026-12-01', 96)).toBeNull()
    expect(estimateShelfLifeDays('2026-12-01', '2026-12-01', 100)).toBeNull()
    expect(estimateShelfLifeDays('2026-11-01', '2026-12-01', Number.NaN)).toBeNull()
    expect(estimateShelfLifeDays('', '2026-12-01', 68)).toBeNull()
    expect(estimateShelfLifeDays('2026-12-05', '2026-12-01', 68)).toBeNull()
  })

  it('vẫn ước tính được khi % đã về 0 hoặc âm', () => {
    expect(estimateShelfLifeDays('2026-11-03', '2026-12-01', 0)).toBe(30)
    expect(estimateShelfLifeDays('2026-10-01', '2026-12-01', -110)).toBe(30)
  })
})

describe('referenceDeviation', () => {
  it('chỉ báo khi lệch quá 3 điểm', () => {
    expect(referenceDeviation(68, 68)).toBeNull()
    expect(referenceDeviation(71, 68)).toBeNull()
    expect(referenceDeviation(75, 68)).toBe(7)
    expect(referenceDeviation(60.5, 64)).toBe(3.5)
  })

  it('không báo khi thiếu % nhập hoặc thiếu % tham khảo', () => {
    expect(referenceDeviation(Number.NaN, 68)).toBeNull()
    expect(referenceDeviation(68, null)).toBeNull()
  })
})
