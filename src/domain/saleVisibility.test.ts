import { describe, expect, it } from 'vitest'
import { recordsVisibleTo } from './saleVisibility'

describe('recordsVisibleTo', () => {
  const records = [{ id:'a' }, { id:'b', hiddenFromSale:true }, { id:'c', hiddenFromSale:false }]

  it('ẩn mã đã bật "Ẩn với Sale" khỏi tài khoản Sale', () => {
    expect(recordsVisibleTo(records,'sale').map((record) => record.id)).toEqual(['a','c'])
  })

  it('admin và người xem vẫn thấy đủ', () => {
    expect(recordsVisibleTo(records,'admin')).toHaveLength(3)
    expect(recordsVisibleTo(records,'user')).toHaveLength(3)
  })
})
