import { describe, expect, it } from 'vitest'
import { allowedUnits, breakdownQuantity, lotEntryUnits, lotQuantity, lotQuantityInPacks, lotsTotal, lotsTotalText, storedUnits, normalizeProduct, packagingSummary, parsePackagingType, parseProductGroup, quantityBreakdownToPacks, quantityEntryUnits, validatePackaging } from './product'
import type { Product } from '../types'

describe('product packaging', () => {
  it('gán mặc định an toàn cho sản phẩm cũ', () => {
    const legacy = { id:'a', productCode:'A', productName:'A', vietnameseName:'A', aliases:[], active:true } as unknown as Product
    expect(normalizeProduct(legacy)).toMatchObject({ productGroup:'ambient', packaging:{ type:'carton-only', note:'' } })
  })
  it('giữ nguyên quy cách dù không khớp nhóm hàng cũ', () => {
    const product = { id:'b', productCode:'B', productName:'B', vietnameseName:'B', aliases:[], active:true, productGroup:'frozen', packaging:{ type:'box-pack', packsPerBox:12, note:'' } } as Product
    expect(normalizeProduct(product).packaging).toMatchObject({ type:'box-pack', packsPerBox:12 })
  })
  it('hiển thị quy cách nhiều cấp', () => {
    expect(packagingSummary({ packaging:{ type:'carton-bag-pack', bagsPerCarton:10, packsPerBag:5, note:'' } })).toBe('1 thùng = 10 túi · 1 túi = 5 gói')
  })
  it('kiểm tra số nguyên dương theo kiểu quy cách', () => {
    expect(validatePackaging({ type:'carton-pack', packsPerCarton:0, note:'' })).toHaveLength(1)
    expect(validatePackaging({ type:'carton-pack', note:'' })).toEqual([])
    expect(validatePackaging({ type:'basket-bag-pack', note:'' })).toEqual([])
    expect(validatePackaging({ type:'box-pack', note:'' })).toEqual([])
    expect(validatePackaging({ type:'carton-bag-pack', bagsPerCarton:4, packsPerBag:12, note:'' })).toEqual([])
    expect(validatePackaging({ type:'basket-bag-pack', bagsPerBasket:6, packsPerBag:10, note:'' })).toEqual([])
    expect(validatePackaging({ type:'box-bag-pack', bagsPerBox:4, packsPerBag:8, note:'' })).toEqual([])
    expect(validatePackaging({ type:'box-pack', packsPerBox:24, note:'' })).toEqual([])
  })
  it('đọc nhãn tiếng Việt từ file import', () => {
    expect(parseProductGroup('Hàng chill')).toBe('chilled')
    expect(parseProductGroup('Hàng đông lạnh')).toBe('frozen')
    expect(parsePackagingType('Thùng → túi → gói')).toBe('carton-bag-pack')
    expect(parsePackagingType('Rổ / túi')).toBe('basket-bag')
    expect(parsePackagingType('Rổ → túi → gói')).toBe('basket-bag-pack')
    expect(parsePackagingType('Hộp → túi → gói')).toBe('box-bag-pack')
    expect(parsePackagingType('Hộp → gói')).toBe('box-pack')
  })
  it('xác định đơn vị theo quy cách, không phụ thuộc nhóm hàng', () => {
    expect(allowedUnits({ packaging:{ type:'basket-bag-pack', note:'' } })).toEqual(['rổ','túi','gói'])
    expect(allowedUnits({ packaging:{ type:'box-pack', note:'' } })).toEqual(['hộp','gói'])
    expect(allowedUnits({ packaging:{ type:'carton-pack', note:'' } })).toEqual(['thùng','gói'])
    expect(allowedUnits({ packaging:{ type:'basket-bag', note:'' } })).toEqual(['rổ','túi','gói'])
  })
  it('quy đổi đồng thời nhiều đơn vị về gói', () => {
    const product = { packaging:{ type:'basket-bag-pack', bagsPerBasket:4, packsPerBag:6, note:'' } } as Product
    expect(quantityEntryUnits(product).map((unit)=>unit.label)).toEqual(['rổ','túi','gói'])
    expect(quantityBreakdownToPacks({ baskets:2, bags:3, packs:2 },product)).toBe(68)
    expect(lotQuantityInPacks({ lotId:'1', productionDate:'2026-01-01', quantity:2, unit:'rổ', datePercent:50, lotLabel:'' },product)).toBe(48)
  })
  it('cộng tổng các lô của một mã, báo rõ lô chưa quy đổi được', () => {
    const lot = { lotId:'1', productionDate:'2026-01-01', datePercent:50, lotLabel:'' }
    const lots = [{ ...lot, quantity:2, unit:'thùng' }, { ...lot, quantity:1215, unit:'gói', quantityBreakdown:{ cartons:0, packs:1215 } }]
    const total = lotsTotal(lots, { packaging:{ type:'carton-pack', packsPerCarton:10, note:'' } })
    expect(total).toEqual({ amounts:[{ value:1235, unit:'gói' }], unconverted:0 })
    expect(lotsTotalText(total)).toBe('1.235 gói')
    const partial = lotsTotal(lots, { packaging:{ type:'carton-pack', note:'' } })
    expect(partial).toEqual({ amounts:[{ value:1215, unit:'gói' }], unconverted:1 })
    expect(lotsTotalText(partial)).toBe('1.215 gói (thiếu 1 lô chưa quy đổi)')
    expect(lotsTotal([], undefined)).toEqual({ amounts:[], unconverted:0 })
  })
  it('mã chỉ thùng hoặc chỉ hộp giữ đơn vị của mình, không quy ra gói', () => {
    const lot = { lotId:'1', productionDate:'2026-01-01', datePercent:50, lotLabel:'', quantity:5 }
    const carton = { packaging:{ type:'carton-only' as const, note:'' } }, box = { packaging:{ type:'box-only' as const, note:'' } }
    expect(parsePackagingType('Chỉ hộp')).toBe('box-only')
    expect(packagingSummary(box)).toBe('Chỉ hộp')
    expect(validatePackaging(box.packaging)).toEqual([])
    expect([storedUnits(carton), storedUnits(box)]).toEqual([['thùng','gói'],['hộp','gói']])
    expect(breakdownQuantity({ cartons:5 },carton)).toEqual({ value:5, unit:'thùng' })
    expect(breakdownQuantity({ boxes:7, packs:0 },box)).toEqual({ value:7, unit:'hộp' })
    expect(breakdownQuantity({ cartons:-1 },carton)).toBeNull()
    expect(lotQuantity({ ...lot, unit:'thùng' },carton)).toEqual({ value:5, unit:'thùng' })
    expect(lotsTotalText(lotsTotal([{ ...lot, unit:'hộp' }, { ...lot, unit:'hộp' }],box))).toBe('10 hộp')
  })
  it('lô cũ đã nhập theo gói của mã chỉ thùng/chỉ hộp vẫn là gói, không cộng lẫn đơn vị', () => {
    const lot = { lotId:'1', productionDate:'2026-01-01', datePercent:50, lotLabel:'', quantity:20 }
    const carton = { packaging:{ type:'carton-only' as const, note:'' } }, box = { packaging:{ type:'box-only' as const, note:'' } }
    expect(lotQuantity({ ...lot, unit:'gói', quantityBreakdown:{ packs:20 } },box)).toEqual({ value:20, unit:'gói' })
    expect(lotEntryUnits(carton,{}).map((unit)=>unit.label)).toEqual(['thùng','gói'])
    expect(lotEntryUnits(box,{}).map((unit)=>unit.label)).toEqual(['hộp'])
    expect(lotEntryUnits(box,{ packs:20 }).map((unit)=>unit.label)).toEqual(['hộp','gói'])
    expect(breakdownQuantity({ cartons:2, packs:3 },carton)).toBeNull()
    expect(lotsTotalText(lotsTotal([{ ...lot, unit:'thùng' }, { ...lot, unit:'gói' }],carton))).toBe('20 thùng + 20 gói')
  })
})
