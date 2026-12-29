import { writeFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { createNearDateExcelBlob } from './excelExport'
import { prepareNearDateReport, type NearDateReportProduct } from './reportExport'
import type { ComparedProduct, Product } from '../types'

const base: NearDateReportProduct = { productCode: '', productName: '', vietnameseName: '', packaging: '1 thùng = 10 gói', productGroup: 'Hàng chill', saleNote: '', isNewDate: false, lots: [] }
const report: NearDateReportProduct[] = [
  { ...base, productCode: '00123', productName: 'Smoked sausage 500g family pack', vietnameseName: 'Xúc xích xông khói gói gia đình 500g', isNewDate: true, saleNote: 'BIGC ĐI DATE 52\n(6150G77061+77067)\nCÒN LẠI ĐI FIFO', adminNote: 'Kiểm tra kệ B, giữ 6150G88001', lots: [
    { productionDate: '2026-10-01', quantityPacks: 1200, datePercent: 28 }, { productionDate: '2026-10-05', quantityPacks: 35, datePercent: 52.25 },
  ] },
  { ...base, productCode: 'SP2', productName: 'Ham', vietnameseName: 'Giăm bông', saleNote: 'AEON, BIGC, WINMART ĐI DATE 66, các điểm sỉ còn lại đi FIFO theo thứ tự ngày sản xuất, không trộn date trong cùng một thùng', lots: [{ productionDate: '2026-10-02', quantityPacks: null, quantityText: '2 rổ + 3 túi', datePercent: 66 }] },
  { ...base, productCode: 'SP3', productName: 'Hidden', vietnameseName: 'Mã ẩn', productGroup: 'Hàng thường', hiddenFromSale: true, lots: [{ productionDate: '2026-10-03', quantityPacks: 5, datePercent: 70 }] },
]

async function open(items: NearDateReportProduct[]) {
  const buffer = await (await createNearDateExcelBlob(items, '2026-10-22')).arrayBuffer()
  if (process.env.EXCEL_SAMPLE) await writeFile(process.env.EXCEL_SAMPLE, Buffer.from(buffer))
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  return workbook
}
const headers = (sheet: ExcelJS.Worksheet, row: number) => (sheet.getRow(row).values as unknown[]).slice(1)

describe('createNearDateExcelBlob', () => {
  it('sheet lọc lặp đủ thông tin trên từng dòng NSX, giữ kiểu ngày, số và phần trăm', async () => {
    const sheet = (await open(report)).getWorksheet('Dữ liệu lọc')!
    expect(headers(sheet, 1)).toEqual(['Ngày chát', 'Nhóm hàng', 'Mã sản phẩm', 'Tên sản phẩm', 'Có mới?', 'NSX', 'Số lượng cận date (gói)', '% date', 'Ghi chú Sale', 'Ghi chú lưu ý', 'Hiển thị với Sale'])
    expect(sheet.rowCount).toBe(5)
    expect(headers(sheet, 3).slice(1)).toEqual(['Hàng chill', '00123', report[0].productName, 'MỚI', new Date('2026-10-05T00:00:00Z'), 35, 0.5225, report[0].saleNote, 'Kiểm tra kệ B, giữ 6150G88001', 'Hiện'])
    expect(sheet.getCell('G4').value).toBe('2 rổ + 3 túi')
    expect(sheet.getCell('K5').value).toBe('ẨN VỚI SALE')
    expect(sheet.autoFilter).toBeTruthy()
  })

  it('sheet trình bày gộp ô theo mã, tính tổng và tô đỏ SO', async () => {
    const sheet = (await open(report)).getWorksheet('Cận date')!
    expect(sheet.getCell('A4').value).toBe('HÀNG CHILL  (2 mã, 3 dòng NSX)')
    expect(sheet.getCell('B6').master.address).toBe('B5')
    expect(sheet.getCell('F6').value).toBe(35)
    expect(sheet.getCell('H5').value).toEqual({ formula: 'SUM(F5:F6)', result: 1235 })
    expect(sheet.getCell('H7').value).toBeNull()
    expect([sheet.getCell('D5').value, sheet.getCell('D7').value]).toEqual(['MỚI', 'KHÔNG MỚI'])
    const note = sheet.getCell('I5').value as ExcelJS.CellRichTextValue
    expect(note.richText.map((run) => run.text).join('')).toBe(report[0].saleNote)
    expect(note.richText.find((run) => run.font?.color?.argb === 'FFC00000')?.text).toBe('6150G77061+77067')
    const adminNote = sheet.getCell('J5').value as ExcelJS.CellRichTextValue
    expect(adminNote.richText.map((run) => [run.text, run.font?.bold, run.font?.color?.argb])).toEqual([['Kiểm tra kệ B, giữ ', true, 'FF0F172A'], ['6150G88001', true, 'FFC00000']])
  })

  it('cột mã đủ rộng cho mã dài nhất, mã thiếu tên thì hiện tên tiếng Việt', async () => {
    const productCode = '2654A05289-LONG-CODE-01'
    const workbook = await open([{ ...report[1], productCode, productName: '' }])
    expect(workbook.getWorksheet('Cận date')!.getColumn(2).width).toBeGreaterThan(productCode.length * 1.3)
    expect(workbook.getWorksheet('Dữ liệu lọc')!.getColumn(3).width).toBeGreaterThan(productCode.length * 1.3)
    expect(workbook.getWorksheet('Cận date')!.getCell('C5').value).toBe('Giăm bông')
  })

  it('không có cột ghi chú lưu ý và cột ẩn khi báo cáo không chứa chúng', async () => {
    const workbook = await open([{ ...report[1] }])
    expect(headers(workbook.getWorksheet('Dữ liệu lọc')!, 1).at(-1)).toBe('Ghi chú Sale')
    expect(headers(workbook.getWorksheet('Cận date')!, 3).slice(-2)).toEqual(['Tổng SL của mã (gói)', 'Ghi chú Sale'])
  })

  it('ghi cột Kho ngoài ở cả hai sheet, chỉ khi có mã còn cận date ở kho ngoài', async () => {
    const workbook = await open([{ ...report[0], outsideWarehouse: true }, report[1]])
    const view = workbook.getWorksheet('Cận date')!, data = workbook.getWorksheet('Dữ liệu lọc')!
    expect([view.getCell('I3').value, view.getCell('I5').value, view.getCell('I6').master.address, view.getCell('I7').value]).toEqual(['Kho ngoài', 'Còn cận date', 'I5', null])
    expect([1, 2, 3, 4].map((row) => data.getCell(`I${row}`).value)).toEqual(['Kho ngoài', 'Còn cận date', 'Còn cận date', null])
    expect(headers((await open(report)).getWorksheet('Cận date')!, 3)).not.toContain('Kho ngoài')
  })

  it('mã chỉ thùng/chỉ hộp vẫn là số kèm đơn vị, tính được tổng', async () => {
    const lots = [3, 4].map((value, index) => ({ productionDate: `2026-10-0${index + 1}`, quantityPacks: null, wholeQuantity: { value, unit: 'thùng' }, datePercent: 50 }))
    const workbook = await open([{ ...report[0], lots }, report[1]])
    const view = workbook.getWorksheet('Cận date')!, data = workbook.getWorksheet('Dữ liệu lọc')!
    expect([view.getCell('F5').value, view.getCell('F5').numFmt]).toEqual([3, '#,##0" thùng"'])
    expect([view.getCell('H5').value, view.getCell('H5').numFmt]).toEqual([{ formula: 'SUM(F5:F6)', result: 7 }, '#,##0" thùng"'])
    expect(headers(data, 1).slice(6, 8)).toEqual(['Số lượng cận date', 'Đơn vị'])
    expect([data.getCell('G2').value, data.getCell('H2').value]).toEqual([3, 'thùng'])
    const mixed = await open([{ ...report[0], lots: [lots[0], report[0].lots[0]] }])
    expect(mixed.getWorksheet('Cận date')!.getCell('H5').value).toBeNull()
  })

  it('giữ số lượng theo đơn vị đã nhập khi mã chưa quy đổi được ra gói', () => {
    const product: Product = { id: 'p', productCode: 'P', productName: '', vietnameseName: '', aliases: [], productGroup: 'chilled', active: true, packaging: { type: 'basket-bag', note: '' } }
    const lot = { productionDate: '2026-10-01', quantity: 2, unit: 'rổ', datePercent: 40 }
    const row: ComparedProduct = { key: 'p', productId: 'p', productCode: 'P', productName: '', vietnameseName: '', lots: [], status: 'current-only', current: { id: 'r', chatDate: '2026-10-22', productId: 'p', productCode: 'P', productName: '', vietnameseName: '', isNewDate: false, createdBy: '', updatedBy: '', lots: [{ ...lot, lotId: '1', lotLabel: 'A', quantityBreakdown: { baskets: 2, bags: 3 } }, { ...lot, lotId: '2', lotLabel: 'B' }] } }
    expect(prepareNearDateReport([row], [product])[0].lots).toEqual([{ productionDate: '2026-10-01', quantityPacks: null, datePercent: 40, quantityText: '2 rổ + 3 túi + 2 rổ' }])
  })
})
