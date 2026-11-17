import { describe, expect, it } from 'vitest'
import { closestPreviousDate, maskDateTyping, monthGrid, parseVietnameseDate, toVietnameseDateText } from './date'

describe('closestPreviousDate', () => {
  it('lấy hôm qua khi hôm qua có dữ liệu', () => {
    expect(closestPreviousDate('2026-11-03',['2026-10-31','2026-11-02','2026-11-03'])).toBe('2026-11-02')
  })

  it('bỏ qua Chủ nhật không có dữ liệu và lấy ngày gần nhất', () => {
    expect(closestPreviousDate('2026-11-02',['2026-10-30','2026-10-31','2026-11-02'])).toBe('2026-10-31')
  })

  it('không lấy ngày hiện tại hoặc ngày sau đó', () => {
    expect(closestPreviousDate('2026-11-02',['2026-11-02','2026-11-03'])).toBeUndefined()
  })
})

describe('nhập ngày kiểu Việt Nam', () => {
  it('đọc dd/mm/yyyy và các cách gõ khác', () => {
    expect(parseVietnameseDate('05/11/2026')).toBe('2026-11-05')
    expect(parseVietnameseDate('5/1/2026')).toBe('2026-01-05')
    expect(parseVietnameseDate('05-11-26')).toBe('2026-11-05')
    expect(parseVietnameseDate('05.11.2026')).toBe('2026-11-05')
    expect(parseVietnameseDate('05112026')).toBe('2026-11-05')
  })

  it('từ chối ngày không có thật hoặc gõ dở', () => {
    expect(parseVietnameseDate('31/02/2026')).toBeNull()
    expect(parseVietnameseDate('05/11')).toBeNull()
    expect(parseVietnameseDate('')).toBeNull()
    expect(parseVietnameseDate('13/13/2026')).toBeNull()
  })

  it('tự chèn dấu / khi gõ số', () => {
    expect(maskDateTyping('05')).toBe('05')
    expect(maskDateTyping('0511')).toBe('05/11')
    expect(maskDateTyping('05112026')).toBe('05/11/2026')
    expect(maskDateTyping('05/11/20269')).toBe('05/11/2026')
  })

  it('đổi qua lại với yyyy-mm-dd', () => {
    expect(toVietnameseDateText('2026-11-05')).toBe('05/11/2026')
    expect(toVietnameseDateText('')).toBe('')
  })

  it('lưới tháng bắt đầu từ thứ Hai', () => {
    const grid = monthGrid(2026, 11)
    expect(grid.length % 7).toBe(0)
    expect(grid.indexOf('2026-11-01')).toBe(6)
    expect(grid.filter(Boolean)).toHaveLength(30)
  })
})
