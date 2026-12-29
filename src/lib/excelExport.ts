import type { Borders, Cell, Fill, RichText, Worksheet } from 'exceljs'
import { adminNoteRuns } from '../domain/noteEmphasis'
import { HIDDEN_FROM_SALE_LABEL } from '../domain/saleVisibility'
import { formatDate } from './date'
import { loadExcelJS } from './io'
import { fileDate, reportAutoEmphasis, reportGroupLabel, saleNoteRuns, SALE_ORDER_INK, triggerDownload, type NearDateReportLot, type NearDateReportProduct } from './reportExport'

const VIEW_SHEET = 'Cận date'
const DATA_SHEET = 'Dữ liệu lọc'
const FONT = 'Arial'
const BRAND = 'FF115E59'
const GROUP_FILL = 'FFCCFBF1'
const TOTAL_FILL = 'FFF1F5F9'
const NOTE_FILL = 'FFFFF7D6'
const HIDDEN_FILL = 'FFEDE9FE'
const HIDDEN_INK = 'FF5B21B6'
const INK = 'FF0F172A'
const OUTSIDE_FILL = 'FFFFEDD5'
const OUTSIDE_INK = 'FFC2410C'
const BORDER = 'FF94A3B8'
/** Same threshold as the "Cần chú ý hôm nay" list. */
const LOW_PERCENT = 0.3
const LINE_HEIGHT = 14.5
const MAX_ROW_HEIGHT = 400
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type Column = { key: string; header: string; width: number; align?: 'center' | 'right' }

const solid = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const line = { style: 'thin' as const, color: { argb: BORDER } }
const BOX: Partial<Borders> = { top: line, left: line, bottom: line, right: line }
const emptyLot: NearDateReportLot = { productionDate: '', quantityPacks: null, datePercent: Number.NaN }

// A real Excel date, at UTC midnight as exceljs expects, so it sorts and filters by day.
function excelDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null
}

// Wide enough for the longest code in bold on one line, plus the cell padding.
function codeColumnWidth(report: NearDateReportProduct[]) {
  return Math.min(60, Math.max(16, ...report.map((item) => Math.ceil(item.productCode.length * 1.35) + 4)))
}

const OUTSIDE_TEXT = 'Còn cận date'
const hasOutsideWarehouse = (report: NearDateReportProduct[]) => report.some((item) => item.outsideWarehouse)
const newLabel = (item: NearDateReportProduct) => item.isNewDate ? 'MỚI' : 'KHÔNG MỚI'
// Only one name column: a product without a product name still shows its Vietnamese name instead of a blank cell.
const nameText = (item: NearDateReportProduct) => item.productName || item.vietnameseName

function wrappedLines(text: string, width: number) {
  const perLine = Math.max(1, Math.floor((width - 2) * 0.9))
  return text.split('\n').reduce((sum, part) => sum + Math.max(1, Math.ceil(part.length / perLine)), 0)
}

function richText(runs: { text: string; bold: boolean; saleOrder?: boolean }[]): { richText: RichText[] } {
  return { richText: runs.map(({ text, bold, saleOrder }) => ({ text, font: { name: FONT, size: 10, bold, color: { argb: saleOrder ? `FF${SALE_ORDER_INK}` : INK } } })) }
}

const lotNumber = (lot: NearDateReportLot) => lot.wholeQuantity?.value ?? lot.quantityPacks
const lotUnit = (lot: NearDateReportLot) => lot.wholeQuantity?.unit ?? (lot.quantityPacks === null ? '' : 'gói')

/** Whole cartons and boxes stay numbers; their unit is part of the number format where there is no unit column. */
function quantityFormat(lots: NearDateReportLot[], withUnit: boolean) {
  const number = lots.every((lot) => Number.isInteger(lotNumber(lot) ?? 0)) ? '#,##0' : '#,##0.##'
  return withUnit && lots[0]?.wholeQuantity ? `${number}" ${lotUnit(lots[0])}"` : number
}

function writeQuantity(cell: Cell, lot: NearDateReportLot, withUnit: boolean) {
  // Without a pack conversion the entered units are written as text rather than dropped.
  cell.value = lotNumber(lot) ?? lot.quantityText ?? null
  cell.numFmt = quantityFormat([lot], withUnit)
}

function writePercent(cell: Cell, lot: NearDateReportLot) {
  if (!Number.isFinite(lot.datePercent)) return
  cell.value = Math.round(lot.datePercent * 100) / 10_000
  cell.numFmt = Number.isInteger(lot.datePercent) ? '0%' : '0.00%'
}

function markOutsideWarehouse(cell: Cell) {
  cell.value = OUTSIDE_TEXT
  cell.font = { name: FONT, size: 10, bold: true, color: { argb: OUTSIDE_INK } }
  cell.fill = solid(OUTSIDE_FILL)
}

function styleHeader(sheet: Worksheet, rowNumber: number, columns: Column[]) {
  const row = sheet.getRow(rowNumber)
  row.height = 32
  columns.forEach((column, index) => {
    const cell = row.getCell(index + 1)
    cell.value = column.header
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = solid(BRAND)
    cell.border = BOX
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
  })
}

function highlightLowPercent(sheet: Worksheet, column: number, from: number, to: number) {
  if (to < from) return
  const letter = sheet.getColumn(column).letter
  sheet.addConditionalFormatting({
    ref: `${letter}${from}:${letter}${to}`,
    rules: [{ type: 'expression', priority: 1, formulae: [`AND(ISNUMBER(${letter}${from}),${letter}${from}<=${LOW_PERCENT})`], style: { font: { bold: true, color: { argb: 'FF9C0006' } }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFC7CE' } } } }],
  })
}

function setupPage(sheet: Worksheet, headerRow: number) {
  sheet.pageSetup = { ...sheet.pageSetup, paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, printTitlesRow: `${headerRow}:${headerRow}`, margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.45, header: 0.2, footer: 0.2 } }
  sheet.headerFooter.oddFooter = '&RTrang &P/&N'
}

/** Presentation sheet: one block per product, product cells merged over its NSX rows, one band per group. */
function fillViewSheet(sheet: Worksheet, report: NearDateReportProduct[], date: string, withAdminNote: boolean) {
  const columns: Column[] = [
    { key: 'index', header: 'STT', width: 6, align: 'center' },
    { key: 'code', header: 'Mã sản phẩm', width: codeColumnWidth(report), align: 'center' },
    { key: 'name', header: 'Tên sản phẩm', width: 40 },
    { key: 'isNew', header: 'Có mới?', width: 14, align: 'center' },
    { key: 'productionDate', header: 'NSX', width: 12, align: 'center' },
    { key: 'quantity', header: 'Số lượng cận date (gói)', width: 14, align: 'right' },
    { key: 'percent', header: '% date', width: 9, align: 'center' },
    { key: 'total', header: 'Tổng SL của mã (gói)', width: 14, align: 'right' },
    ...(hasOutsideWarehouse(report) ? [{ key: 'outside', header: 'Kho ngoài', width: 14, align: 'center' as const }] : []),
    { key: 'saleNote', header: 'Ghi chú Sale', width: 46 },
    ...(withAdminNote ? [{ key: 'adminNote', header: 'Ghi chú lưu ý', width: 30 }] : []),
  ]
  const at = (key: string) => columns.findIndex((column) => column.key === key) + 1
  const lotKeys = new Set(['productionDate', 'quantity', 'percent'])
  const emphasis = reportAutoEmphasis(report)
  const quantityLetter = sheet.getColumn(at('quantity')).letter
  columns.forEach((column, index) => { sheet.getColumn(index + 1).width = column.width })

  const lotCount = report.reduce((sum, item) => sum + item.lots.length, 0)
  const hiddenCount = report.filter((item) => item.hiddenFromSale).length
  sheet.mergeCells(1, 1, 1, columns.length)
  sheet.getCell(1, 1).value = `DANH SÁCH HÀNG CẬN DATE  •  ${formatDate(date)}`
  sheet.getCell(1, 1).font = { name: FONT, size: 16, bold: true, color: { argb: BRAND } }
  sheet.getCell(1, 1).alignment = { vertical: 'middle', horizontal: 'center' }
  sheet.getRow(1).height = 30
  sheet.mergeCells(2, 1, 2, columns.length)
  sheet.getCell(2, 1).value = `${report.length} mã  •  ${lotCount} dòng NSX${hiddenCount ? `  •  ${hiddenCount} mã ẩn với Sale (cuối bảng)` : ''}  •  Ô đỏ: còn từ 30% date trở xuống`
  sheet.getCell(2, 1).font = { name: FONT, size: 10, color: { argb: 'FF475569' } }
  sheet.getCell(2, 1).alignment = { vertical: 'middle', horizontal: 'center' }
  sheet.getRow(2).height = 18
  const headerRow = 3
  styleHeader(sheet, headerRow, columns)

  let rowNumber = headerRow + 1
  let previousGroup: string | undefined
  report.forEach((item, itemIndex) => {
    const group = reportGroupLabel(item)
    if (group !== previousGroup) {
      previousGroup = group
      const members = report.filter((other) => reportGroupLabel(other) === group)
      sheet.mergeCells(rowNumber, 1, rowNumber, columns.length)
      const band = sheet.getCell(rowNumber, 1)
      band.value = `${group.replace('\n', ' · ').toLocaleUpperCase('vi')}  (${members.length} mã, ${members.reduce((sum, other) => sum + other.lots.length, 0)} dòng NSX)`
      band.font = { name: FONT, size: 11, bold: true, color: { argb: item.hiddenFromSale ? HIDDEN_INK : BRAND } }
      band.fill = solid(item.hiddenFromSale ? HIDDEN_FILL : GROUP_FILL)
      band.border = BOX
      band.alignment = { vertical: 'middle', indent: 1 }
      sheet.getRow(rowNumber).height = 21
      rowNumber += 1
    }

    const lots = item.lots.length ? item.lots : [emptyLot]
    const first = rowNumber
    const last = first + lots.length - 1
    const texts: Record<string, string> = { name: nameText(item), saleNote: item.saleNote, adminNote: item.adminNote ?? '' }
    // Excel does not auto-fit merged cells, so the height the longest text needs is spread over the lot rows.
    const lines = Math.max(...columns.map((column) => texts[column.key] ? wrappedLines(texts[column.key], column.width) : 1))
    const height = Math.min(MAX_ROW_HEIGHT, Math.max(20, (lines * LINE_HEIGHT + 6) / lots.length))
    lots.forEach((lot, lotIndex) => {
      const row = sheet.getRow(first + lotIndex)
      row.height = height
      columns.forEach((column, index) => {
        const cell = row.getCell(index + 1)
        cell.font = { name: FONT, size: 10, bold: ['code', 'quantity', 'percent', 'total'].includes(column.key), color: { argb: INK } }
        cell.border = BOX
        cell.alignment = { horizontal: column.align ?? 'left', vertical: 'middle', wrapText: true, indent: column.align === 'center' ? 0 : 1 }
        if (item.hiddenFromSale) cell.fill = solid(HIDDEN_FILL)
      })
      row.getCell(at('productionDate')).value = excelDate(lot.productionDate)
      row.getCell(at('productionDate')).numFmt = 'dd/mm/yyyy'
      writeQuantity(row.getCell(at('quantity')), lot, true)
      writePercent(row.getCell(at('percent')), lot)
    })

    const row = sheet.getRow(first)
    row.getCell(at('index')).value = itemIndex + 1
    row.getCell(at('code')).value = item.productCode
    row.getCell(at('code')).numFmt = '@'
    row.getCell(at('name')).value = nameText(item)
    row.getCell(at('isNew')).value = newLabel(item)
    row.getCell(at('isNew')).font = { name: FONT, size: 10, bold: item.isNewDate, color: { argb: item.isNewDate ? BRAND : INK } }
    const total = row.getCell(at('total'))
    // A partial sum would look complete, so a product with an unconverted lot or with mixed units has no total.
    if (lots.every((lot) => lotNumber(lot) !== null && lotUnit(lot) === lotUnit(lots[0]))) {
      total.value = { formula: `SUM(${quantityLetter}${first}:${quantityLetter}${last})`, result: lots.reduce((sum, lot) => sum + lotNumber(lot)!, 0) }
      total.numFmt = quantityFormat(lots, true)
    }
    if (!item.hiddenFromSale) total.fill = solid(TOTAL_FILL)
    if (item.outsideWarehouse) markOutsideWarehouse(row.getCell(at('outside')))
    if (item.saleNote) {
      row.getCell(at('saleNote')).value = richText(saleNoteRuns(emphasis, item))
      if (!item.hiddenFromSale) row.getCell(at('saleNote')).fill = solid(NOTE_FILL)
    }
    if (item.adminNote) row.getCell(at('adminNote')).value = richText(adminNoteRuns(item.adminNote))
    if (lots.length > 1) columns.forEach((column, index) => { if (!lotKeys.has(column.key)) sheet.mergeCells(first, index + 1, last, index + 1) })
    rowNumber = last + 1
  })

  highlightLowPercent(sheet, at('percent'), headerRow + 1, rowNumber - 1)
  sheet.views = [{ state: 'frozen', xSplit: 2, ySplit: headerRow, showGridLines: false }]
  setupPage(sheet, headerRow)
}

/** Flat sheet: every NSX row carries all product details and nothing is merged, so filter, sort and pivot all work. */
function fillDataSheet(sheet: Worksheet, report: NearDateReportProduct[], date: string, withAdminNote: boolean) {
  const withHidden = report.some((item) => item.hiddenFromSale)
  // Cartons and boxes next to packs need their own unit column, so a filter or a pivot can keep them apart.
  const withUnits = report.some((item) => item.lots.some((lot) => lot.wholeQuantity))
  const columns: Column[] = [
    { key: 'date', header: 'Ngày chát', width: 13, align: 'center' },
    { key: 'group', header: 'Nhóm hàng', width: 20 },
    { key: 'code', header: 'Mã sản phẩm', width: codeColumnWidth(report) },
    { key: 'name', header: 'Tên sản phẩm', width: 40 },
    { key: 'isNew', header: 'Có mới?', width: 15, align: 'center' },
    { key: 'productionDate', header: 'NSX', width: 13, align: 'center' },
    { key: 'quantity', header: withUnits ? 'Số lượng cận date' : 'Số lượng cận date (gói)', width: 17, align: 'right' },
    ...(withUnits ? [{ key: 'unit', header: 'Đơn vị', width: 10, align: 'center' as const }] : []),
    { key: 'percent', header: '% date', width: 11, align: 'center' },
    ...(hasOutsideWarehouse(report) ? [{ key: 'outside', header: 'Kho ngoài', width: 15, align: 'center' as const }] : []),
    { key: 'saleNote', header: 'Ghi chú Sale', width: 50 },
    ...(withAdminNote ? [{ key: 'adminNote', header: 'Ghi chú lưu ý', width: 34 }] : []),
    ...(withHidden ? [{ key: 'hidden', header: 'Hiển thị với Sale', width: 16, align: 'center' as const }] : []),
  ]
  const at = (key: string) => columns.findIndex((column) => column.key === key) + 1
  columns.forEach((column, index) => { sheet.getColumn(index + 1).width = column.width })
  styleHeader(sheet, 1, columns)
  let rowNumber = 2
  report.forEach((item) => (item.lots.length ? item.lots : [emptyLot]).forEach((lot) => {
    const row = sheet.getRow(rowNumber)
    const values: Record<string, string | Date | null> = {
      date: excelDate(date), group: item.productGroup, code: item.productCode, name: nameText(item),
      isNew: newLabel(item), productionDate: excelDate(lot.productionDate), unit: lotUnit(lot), saleNote: item.saleNote, adminNote: item.adminNote ?? '', hidden: item.hiddenFromSale ? HIDDEN_FROM_SALE_LABEL : 'Hiện',
    }
    columns.forEach((column, index) => {
      const cell = row.getCell(index + 1)
      cell.value = values[column.key] || null
      cell.font = { name: FONT, size: 10, color: { argb: INK } }
      cell.border = BOX
      cell.alignment = { horizontal: column.align ?? 'left', vertical: 'middle', wrapText: true, indent: column.align === 'center' ? 0 : 1 }
      if (item.hiddenFromSale) cell.fill = solid(HIDDEN_FILL)
    })
    if (item.outsideWarehouse) markOutsideWarehouse(row.getCell(at('outside')))
    row.getCell(at('code')).numFmt = '@'
    row.getCell(at('date')).numFmt = 'dd/mm/yyyy'
    row.getCell(at('productionDate')).numFmt = 'dd/mm/yyyy'
    writeQuantity(row.getCell(at('quantity')), lot, !withUnits)
    writePercent(row.getCell(at('percent')), lot)
    const lines = Math.max(...columns.map((column) => { const value = values[column.key]; return typeof value === 'string' && value ? wrappedLines(value, column.width) : 1 }))
    row.height = Math.min(MAX_ROW_HEIGHT, Math.max(18, lines * LINE_HEIGHT + 4))
    rowNumber += 1
  }))
  highlightLowPercent(sheet, at('percent'), 2, rowNumber - 1)
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, rowNumber - 1), column: columns.length } }
  sheet.views = [{ state: 'frozen', xSplit: 3, ySplit: 1 }]
  setupPage(sheet, 1)
}

/** `report` comes from prepareNearDateReport, so filters, order and hidden notes match the Word and PDF sheets. */
export async function createNearDateExcelBlob(report: NearDateReportProduct[], date: string): Promise<Blob> {
  const ExcelJS = await loadExcelJS()
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Chat Cận Date'
  workbook.created = new Date()
  const withAdminNote = report.some((item) => item.adminNote)
  fillViewSheet(workbook.addWorksheet(VIEW_SHEET), report, date, withAdminNote)
  fillDataSheet(workbook.addWorksheet(DATA_SHEET), report, date, withAdminNote)
  return new Blob([await workbook.xlsx.writeBuffer()], { type: XLSX_TYPE })
}

export async function exportNearDateExcel(report: NearDateReportProduct[], date: string) {
  triggerDownload(await createNearDateExcelBlob(report, date), `can-date-${fileDate(date)}.xlsx`)
}
