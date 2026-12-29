import { describe, expect, it } from 'vitest'
import { selectedSaleOrders } from './saleOrderSelection'

const saleOrders = ['6150G74766', '2554A0586', '6150G74766']
const text = saleOrders.join('\n')

describe('selectedSaleOrders', () => {
  it('chọn hết thì lấy đủ, giữ SO trùng', () => {
    expect(selectedSaleOrders(saleOrders, 0, text.length)).toEqual(saleOrders)
  })

  it('SO bôi dở vẫn được lấy trọn', () => {
    expect(selectedSaleOrders(saleOrders, 7, 14)).toEqual(['6150G74766', '2554A0586'])
  })

  it('không lấy SO kế bên khi vùng chọn chỉ chạm dấu xuống dòng', () => {
    expect(selectedSaleOrders(saleOrders, 0, 11)).toEqual(['6150G74766'])
    expect(selectedSaleOrders(saleOrders, 10, 20)).toEqual(['2554A0586'])
    expect(selectedSaleOrders(saleOrders, 10, 11)).toEqual([])
  })

  it('chỉ đặt con trỏ thì chưa chọn gì', () => {
    expect(selectedSaleOrders(saleOrders, 5, 5)).toEqual([])
  })
})
